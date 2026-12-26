//! The model and effort Codex starts with (Settings > Agents > Codex). The list is Codex's own (`models_cache.json`,
//! which Codex keeps up to date); the choice is two lines of its `config.toml`. Written only on the user's change:
//! every other line, comment and order stays, and a copy is kept from before Helm's first change and its last one.

use std::path::Path;

use serde::Serialize;
use serde_json::Value;
use toml_edit::{DocumentMut, Item};

const MODEL: &str = "model";
const EFFORT: &str = "model_reasoning_effort";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Model {
    pub id: String,
    pub name: String,
    pub about: String,
    pub efforts: Vec<String>,
    pub base: String,
    /// How much it can hold, in tokens; 0 when the list does not say.
    pub window: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Look {
    pub list: Vec<Model>,
    pub model: Option<String>,
    pub effort: Option<String>,
}

/// A model id or level as it may go into the page and the file.
fn plain(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._:/".contains(&b))
}

fn models(text: &str) -> Vec<Model> {
    let v: Value = serde_json::from_str(text).unwrap_or_default();
    let s = |m: &Value, k: &str| m[k].as_str().unwrap_or_default().trim().to_string();
    let all = v["models"].as_array().into_iter().flatten().filter(|m| m["visibility"] == "list");
    all.filter_map(|m| {
        let levels = m["supported_reasoning_levels"].as_array().into_iter().flatten();
        let efforts: Vec<String> = levels.map(|l| s(l, "effort")).filter(|e| plain(e)).collect();
        let (id, name, base) = (s(m, "slug"), s(m, "display_name"), s(m, "default_reasoning_level"));
        plain(&id).then(|| Model { name: if name.is_empty() { id.clone() } else { name }, id, about: s(m, "description"), efforts, base, window: m["context_window"].as_u64().unwrap_or(0) })
    })
    .take(40)
    .collect()
}

fn read(path: &Path) -> Result<String, String> {
    match std::fs::read_to_string(path) {
        Ok(t) => Ok(t),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("could not read Codex's settings: {e}")),
    }
}

fn parse(text: &str) -> Result<DocumentMut, String> {
    // the parser's own words would quote the file
    text.trim_start_matches('\u{feff}').parse().map_err(|_| "Codex's config.toml cannot be read; Helm leaves it alone".to_string())
}

pub fn look(home: &Path) -> Result<Look, String> {
    let doc = parse(&read(&home.join("config.toml"))?)?;
    let get = |k: &str| doc.get(k).and_then(Item::as_str).map(str::to_string);
    let list = models(&std::fs::read_to_string(home.join("models_cache.json")).unwrap_or_default());
    Ok(Look { list, model: get(MODEL), effort: get(EFFORT) })
}

/// Whether Codex's own sandbox for Windows is on: "on", "off" or "unknown". While it is off, Codex turns the write access
/// of `-s workspace-write` into read-only, so a builder could change nothing. `home`: Codex's folder, `system`: the
/// folder with this PC's defaults, `top`: the project. Read only, and nothing else in these files is looked at.
pub fn sandbox(home: &Path, system: Option<&Path>, top: &Path) -> &'static str {
    let user = said(&home.join("config.toml")).or_else(|| said(&system?.join("config.toml"))).unwrap_or("off");
    // the project's own file comes first in Codex, but only once Codex trusts the project
    match said(&top.join(".codex").join("config.toml")) {
        Some(s) if s != user => "unknown",
        _ => user,
    }
}

/// What one of Codex's files says about it: "on", "unknown", or nothing. The keys and what they do were seen with
/// `codex doctor` of 0.180.0, which names the sandbox it would use.
fn said(file: &Path) -> Option<&'static str> {
    let Ok(doc) = read(file).and_then(|t| parse(&t)) else {
        return Some("unknown");
    };
    let get = |table: &str, key: &str| doc.get(table).and_then(|t| t.get(key));
    let on = |table: &str, key: &str| get(table, key).and_then(Item::as_bool);
    if let Some(v) = get("windows", "sandbox") {
        return Some(match v.as_str() {
            Some("elevated" | "unelevated") => "on",
            Some("mxc") if on("windows", "allow_mxc") != Some(false) => "on",
            // Codex refuses the file
            _ => "unknown",
        });
    }
    // the older switches still count
    if ["elevated_windows_sandbox", "experimental_windows_sandbox"].iter().any(|k| on("features", k) == Some(true)) {
        return Some("on");
    }
    // taken where this PC has it
    (on("features", "prefer_mxc") == Some(true)).then_some("unknown")
}

/// One top-level line gets a new value; what stands around it (a comment, spaces) stays.
fn put(doc: &mut DocumentMut, key: &str, val: &str) {
    let mut v = toml_edit::Value::from(val);
    if let Some(old) = doc.get(key).and_then(Item::as_value) {
        *v.decor_mut() = old.decor().clone();
    }
    doc[key] = Item::Value(v);
}

pub fn set(home: &Path, backups: &Path, model: &str, effort: &str) -> Result<Look, String> {
    let now = look(home)?;
    let m = now.list.iter().find(|m| m.id == model).ok_or("Codex does not list that model")?;
    if !m.efforts.iter().any(|e| e == effort) {
        return Err("that model does not have this effort".into());
    }
    if now.model.as_deref() == Some(model) && now.effort.as_deref() == Some(effort) {
        return Ok(now);
    }
    let path = home.join("config.toml");
    let text = read(&path)?;
    let mut doc = parse(&text)?;
    put(&mut doc, MODEL, model);
    put(&mut doc, EFFORT, effort);
    let mut out = doc.to_string().replace("\r\n", "\n");
    if text.contains("\r\n") {
        out = out.replace('\n', "\r\n");
    }
    let fail = |e: std::io::Error| format!("could not save Codex's settings: {e}");
    let real = std::fs::canonicalize(&path).unwrap_or(path);
    if real.exists() {
        std::fs::create_dir_all(backups).map_err(fail)?;
        let first = backups.join("codex-config-before-helm.toml");
        if !first.exists() {
            std::fs::copy(&real, first).map_err(fail)?;
        }
        std::fs::copy(&real, backups.join("codex-config-last.toml")).map_err(fail)?;
    }
    let tmp = real.with_extension("toml.helm-tmp");
    std::fs::write(&tmp, out).map_err(fail)?;
    std::fs::rename(&tmp, &real).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        fail(e)
    })?;
    look(home)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CACHE: &str = r#"{"models":[
        {"slug":"gpt-6.3-astra","display_name":"GPT-6.3-Astra","description":"Most capable.","visibility":"list","default_reasoning_level":"low","supported_reasoning_levels":[{"effort":"low"},{"effort":"persistent"}]},
        {"slug":"gpt-6-luna","display_name":"GPT-6-Luna","visibility":"list","default_reasoning_level":"medium","supported_reasoning_levels":[{"effort":"low"},{"effort":"medium"}]},
        {"slug":"gpt-reserve","visibility":"hide"},{"slug":"<b>","visibility":"list"}]}"#;

    fn home(config: &str) -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("models_cache.json"), CACHE).unwrap();
        std::fs::write(t.path().join("config.toml"), config).unwrap();
        t
    }

    #[test]
    fn only_the_two_lines_change() {
        let was = "# mine\r\nmodel = \"gpt-6.3-astra\" # the big one\r\nmodel_reasoning_effort = \"low\"\r\n\r\nnotify = [ 'a',  'b' ]\r\n[projects.'c:\\x']\r\nmodel = \"kept\"\r\n";
        let t = home(was);
        let l = look(t.path()).unwrap();
        assert_eq!(l.list.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["gpt-6.3-astra", "gpt-6-luna"]);
        assert_eq!((l.model.as_deref(), l.effort.as_deref()), (Some("gpt-6.3-astra"), Some("low")));
        let bk = t.path().join("bk");
        let l = set(t.path(), &bk, "gpt-6-luna", "medium").unwrap();
        assert_eq!((l.model.as_deref(), l.effort.as_deref()), (Some("gpt-6-luna"), Some("medium")));
        let now = std::fs::read_to_string(t.path().join("config.toml")).unwrap();
        assert_eq!(now, was.replacen("gpt-6.3-astra", "gpt-6-luna", 1).replacen("\"low\"", "\"medium\"", 1));
        set(t.path(), &bk, "gpt-6-luna", "low").unwrap();
        assert_eq!(std::fs::read_to_string(bk.join("codex-config-before-helm.toml")).unwrap(), was);
        assert_eq!(std::fs::read_to_string(bk.join("codex-config-last.toml")).unwrap(), now);
    }

    /// Each file as `codex doctor` of 0.180.0 read it.
    #[test]
    fn the_windows_sandbox_as_codex_reads_it() {
        let (sys, top) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for (config, is) in [
            ("", "off"),
            ("model = \"x\"\nsandbox_mode = \"workspace-write\"\n", "off"),
            ("[windows]\n", "off"),
            ("\u{feff}[windows]\nsandbox = \"unelevated\"\n", "on"),
            ("windows.sandbox = \"elevated\"\n", "on"),
            ("windows = { sandbox = \"mxc\" }\n", "on"),
            ("[features]\nelevated_windows_sandbox = true\n", "on"),
            ("[features]\nexperimental_windows_sandbox = true\n", "on"),
            ("[features]\nelevated_windows_sandbox = false\n", "off"),
            // used where this PC has it
            ("[features]\nprefer_mxc = true\n", "unknown"),
            // Codex does not start with these
            ("[windows]\nsandbox = \"yes\"\n", "unknown"),
            ("[windows]\nsandbox = \"mxc\"\nallow_mxc = false\n", "unknown"),
            ("windows = [nope", "unknown"),
        ] {
            let t = home(config);
            assert_eq!(sandbox(t.path(), Some(sys.path()), top.path()), is, "{config}");
            assert_eq!(std::fs::read_to_string(t.path().join("config.toml")).unwrap(), config);
        }
        // no file at all
        assert_eq!(sandbox(&sys.path().join("none"), None, top.path()), "off");
    }

    #[test]
    fn the_windows_sandbox_from_the_pc_and_from_the_project() {
        let (sys, top) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let on = "[windows]\nsandbox = \"elevated\"\n";
        std::fs::write(sys.path().join("config.toml"), on).unwrap();
        assert_eq!(sandbox(home("model = \"x\"\n").path(), Some(sys.path()), top.path()), "on");
        // the project's counts once Codex trusts the project, which Helm does not look up
        std::fs::create_dir(top.path().join(".codex")).unwrap();
        std::fs::write(top.path().join(".codex/config.toml"), on).unwrap();
        assert_eq!(sandbox(home("").path(), None, top.path()), "unknown");
        assert_eq!(sandbox(home(on).path(), None, top.path()), "on");
        std::fs::write(top.path().join(".codex/config.toml"), "model = \"x\"\n").unwrap();
        assert_eq!(sandbox(home("").path(), None, top.path()), "off");
    }

    #[test]
    fn new_lines_go_above_the_tables() {
        let t = home("[projects.x]\ntrust_level = \"trusted\"\n");
        set(t.path(), &t.path().join("bk"), "gpt-6-luna", "low").unwrap();
        let l = look(t.path()).unwrap();
        assert_eq!((l.model.as_deref(), l.effort.as_deref()), (Some("gpt-6-luna"), Some("low")));
        assert!(std::fs::read_to_string(t.path().join("config.toml")).unwrap().contains("[projects.x]\ntrust_level = \"trusted\""));
    }

    #[test]
    fn what_codex_does_not_offer_and_a_broken_file_change_nothing() {
        let t = home("model = \"gpt-6-luna\"\n");
        let bk = t.path().join("bk");
        assert!(set(t.path(), &bk, "gpt-6-luna", "persistent").is_err());
        assert!(set(t.path(), &bk, "gpt-9", "low").is_err());
        std::fs::write(t.path().join("config.toml"), "model = [nope").unwrap();
        assert!(set(t.path(), &bk, "gpt-6-luna", "low").is_err());
        assert_eq!(std::fs::read_to_string(t.path().join("config.toml")).unwrap(), "model = [nope");
        assert!(!bk.exists());
        // no Codex files at all: nothing to choose from
        let e = tempfile::tempdir().unwrap();
        assert_eq!(look(e.path()).unwrap(), Look { list: vec![], model: None, effort: None });
    }
}
