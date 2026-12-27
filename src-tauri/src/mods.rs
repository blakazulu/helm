//! The two Claude Code mods Nova brings: auto-model (picks the model and effort of each task) and watch (tells
//! Nova what runs under a Claude window). They ship inside Nova (`src-tauri/mods`), go into
//! `<Claude Code's folder>\mods\<name>` only when the user asks, and are named in `CLAUDE_CODE_PLUGIN_DIRS` in the
//! `env` of Claude Code's settings, so they load in every session. A folder Nova writes holds a marker
//! (`.helm.json`: a hash of each file). A mod folder without it is the user's own and is never written, listed or
//! removed, and neither is a file changed since. Logs states and counts only.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::{agents, settings};

const ENV: &str = "CLAUDE_CODE_PLUGIN_DIRS";
/// Helm's name for it, so the mods a Helm put in are still known and updated.
const MARKER: &str = ".helm.json";

type Files = &'static [(&'static str, &'static str)];

macro_rules! files {
    ($m:literal: $($f:literal),+) => { &[$(($f, include_str!(concat!("../mods/", $m, "/", $f)))),+] };
}

const MODS: [(&str, Files); 2] = [
    ("auto-model", files!("auto-model": ".claude-plugin/plugin.json", "hooks/hooks.json", "hooks/list.ts", "hooks/models.ts", "hooks/pick.ts", "hooks/register.ts", "types/index.d.ts")),
    ("watch", files!("watch": ".claude-plugin/plugin.json", "hooks/hooks.json", "hooks/nova.ts", "hooks/look.ts", "hooks/poll.ts", "hooks/register.tsx", "hooks/state.ts", "hooks/waiting.ts", "types/index.d.ts")),
];

/// `on`: Nova's copy, in use. `own`: the user's own copy. `off`: neither.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    On,
    Own,
    Off,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Mod {
    pub name: &'static str,
    pub state: State,
}

fn hash(b: &[u8]) -> String {
    Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect()
}

/// The files Nova wrote into a mod's folder, with their hashes; `None` when the folder is not Nova's.
fn marker(dir: &Path) -> Option<BTreeMap<String, String>> {
    serde_json::from_str(&std::fs::read_to_string(dir.join(MARKER)).ok()?).ok()
}

/// Whether every file Nova wrote is still as it was (a missing one counts as unchanged).
fn clean(dir: &Path, m: &BTreeMap<String, String>) -> bool {
    m.iter().all(|(f, h)| std::fs::read(dir.join(f)).map_or(true, |b| hash(&b) == *h))
}

fn norm(p: &str) -> String {
    p.trim().trim_matches('"').replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

fn listed(v: &Value) -> Vec<String> {
    v["env"][ENV].as_str().unwrap_or_default().split(';').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect()
}

fn state(home: &Path, v: &Value, name: &str) -> State {
    let dir = home.join("mods").join(name);
    let here = norm(&dir.to_string_lossy());
    let list = listed(v);
    let elsewhere = list.iter().map(|p| norm(p)).any(|p| p != here && p.rsplit('\\').next() == Some(name));
    match (marker(&dir), list.iter().any(|p| norm(p) == here)) {
        _ if elsewhere => State::Own,
        (Some(_), true) => State::On,
        (None, _) if dir.exists() => State::Own,
        _ => State::Off,
    }
}

pub fn look(home: &Path) -> Result<Vec<Mod>, String> {
    let (v, _) = agents::read_settings(&home.join("settings.json"))?;
    Ok(MODS.iter().map(|(name, _)| Mod { name, state: state(home, &v, name) }).collect())
}

/// Writes a mod's files and the marker. A file Nova wrote before and no longer ships goes.
fn write(dir: &Path, files: Files) -> Result<(), String> {
    let io = |e: std::io::Error| format!("could not write the mod: {e}");
    let old = marker(dir).unwrap_or_default();
    for (f, text) in files {
        let p = dir.join(f);
        std::fs::create_dir_all(p.parent().unwrap_or(dir)).map_err(io)?;
        std::fs::write(&p, text).map_err(io)?;
    }
    for f in old.keys().filter(|f| !files.iter().any(|(n, _)| n == f)) {
        let _ = std::fs::remove_file(dir.join(f));
    }
    let m: BTreeMap<_, _> = files.iter().map(|(f, t)| (*f, hash(t.as_bytes()))).collect();
    std::fs::write(dir.join(MARKER), serde_json::to_string_pretty(&m).unwrap_or_default()).map_err(io)
}

/// Sets the list of folders; an empty one leaves no key, and no `env` Nova would have had to make.
fn set_list(v: &mut Value, list: &[String]) -> Result<(), String> {
    let root = v.as_object_mut().ok_or("Claude Code's settings are not an object; Nova leaves them alone")?;
    if list.is_empty() {
        if let Some(env) = root.get_mut("env").and_then(Value::as_object_mut) {
            env.remove(ENV);
            if env.is_empty() {
                root.remove("env");
            }
        }
        return Ok(());
    }
    let env = root.entry("env").or_insert_with(|| json!({})).as_object_mut();
    env.ok_or("\"env\" in Claude Code's settings is not an object; Nova leaves it alone")?.insert(ENV.into(), json!(list.join(";")));
    Ok(())
}

/// Puts in the mods that are off. The settings are checked before any file is written.
pub fn install(home: &Path, backups: &Path) -> Result<Vec<Mod>, String> {
    let path = home.join("settings.json");
    let (mut v, _) = agents::read_settings(&path)?;
    let off: Vec<_> = MODS.iter().filter(|(n, _)| state(home, &v, n) == State::Off).collect();
    if !off.is_empty() {
        let mut list = listed(&v);
        for (name, _) in &off {
            let dir = home.join("mods").join(name).to_string_lossy().into_owned();
            if !list.iter().any(|p| norm(p) == norm(&dir)) {
                list.push(dir);
            }
        }
        set_list(&mut v, &list)?;
        for (name, files) in &off {
            let dir = home.join("mods").join(name);
            if marker(&dir).is_none_or(|m| clean(&dir, &m)) {
                write(&dir, files)?;
            }
        }
        agents::backup(&path, backups)?;
        agents::write_settings(&path, &v)?;
    }
    look(home)
}

/// Takes Nova's copies out of the list, then deletes the files Nova wrote (not where one was changed).
pub fn remove(home: &Path, backups: &Path) -> Result<Vec<Mod>, String> {
    let path = home.join("settings.json");
    let (mut v, _) = agents::read_settings(&path)?;
    let on: Vec<PathBuf> = MODS.iter().filter(|(n, _)| state(home, &v, n) == State::On).map(|(n, _)| home.join("mods").join(n)).collect();
    if !on.is_empty() {
        let gone: Vec<String> = on.iter().map(|d| norm(&d.to_string_lossy())).collect();
        let list: Vec<String> = listed(&v).into_iter().filter(|p| !gone.contains(&norm(p))).collect();
        set_list(&mut v, &list)?;
        agents::backup(&path, backups)?;
        agents::write_settings(&path, &v)?;
        for dir in &on {
            erase(dir);
        }
    }
    look(home)
}

fn erase(dir: &Path) {
    let Some(m) = marker(dir).filter(|m| clean(dir, m)) else { return };
    for f in m.keys() {
        let _ = std::fs::remove_file(dir.join(f));
    }
    let _ = std::fs::remove_file(dir.join(MARKER));
    // Claude Code writes its own type files there; a folder that still holds anything else stays
    let _ = std::fs::remove_dir_all(dir.join(".claude-plugin").join("types"));
    for d in [".claude-plugin", "hooks", "types", ""] {
        let _ = std::fs::remove_dir(dir.join(d));
    }
}

/// A newer Nova brings newer mods: Nova's own unchanged copies in use follow it. Returns how many did.
pub fn refresh(home: &Path) -> Result<usize, String> {
    let (v, _) = agents::read_settings(&home.join("settings.json"))?;
    let mut n = 0;
    for (name, files) in MODS {
        let dir = home.join("mods").join(name);
        let Some(m) = marker(&dir).filter(|m| state(home, &v, name) == State::On && clean(&dir, m)) else { continue };
        if files.len() != m.len() || files.iter().any(|(f, t)| m.get(*f) != Some(&hash(t.as_bytes())) || !dir.join(f).exists()) {
            write(&dir, files)?;
            n += 1;
        }
    }
    Ok(n)
}

/// Nova itself goes: its mods go too, and `app` notes it, so the next Nova puts them back.
pub fn remove_with_nova(home: &Path, backups: &Path, app: &mut settings::AppSettings) {
    let had = look(home).is_ok_and(|l| l.iter().any(|m| m.state == State::On));
    if had && remove(home, backups).is_ok() {
        app.mods_back = true;
    }
}

/// At a start and after an install: puts back what an uninstall took out, and refreshes what is in use.
pub fn keep(home: &Path, backups: &Path, app: &mut settings::AppSettings) -> Result<usize, String> {
    if app.mods_back {
        install(home, backups)?;
        app.mods_back = false;
    }
    refresh(home)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(home: &Path) -> Value {
        serde_json::from_str(&std::fs::read_to_string(home.join("settings.json")).unwrap()).unwrap()
    }
    fn states(l: &[Mod]) -> [State; 2] {
        [l[0].state, l[1].state]
    }

    #[test]
    fn a_new_pc_gets_both_and_remove_leaves_no_trace() {
        let t = tempfile::tempdir().unwrap();
        let (home, bk) = (t.path().join(".claude"), t.path().join("bk"));
        std::fs::create_dir_all(&home).unwrap();
        std::fs::write(home.join("settings.json"), r#"{"model":"opus"}"#).unwrap();
        assert_eq!(states(&look(&home).unwrap()), [State::Off, State::Off]);
        assert_eq!(states(&install(&home, &bk).unwrap()), [State::On, State::On]);
        assert_eq!(listed(&read(&home)).len(), 2);
        assert!(home.join("mods/watch/hooks/register.tsx").exists() && bk.exists());
        // a second install changes nothing; Claude Code's own type files do not stop a removal
        install(&home, &bk).unwrap();
        assert_eq!(listed(&read(&home)).len(), 2);
        std::fs::create_dir_all(home.join("mods/watch/.claude-plugin/types/x")).unwrap();
        assert_eq!(states(&remove(&home, &bk).unwrap()), [State::Off, State::Off]);
        assert_eq!(read(&home), json!({"model": "opus"}));
        assert!(!home.join("mods/watch").exists() && !home.join("mods/auto-model").exists());
    }

    #[test]
    fn the_users_own_copies_are_never_touched() {
        let t = tempfile::tempdir().unwrap();
        let (home, bk) = (t.path().join(".claude"), t.path().join("bk"));
        std::fs::create_dir_all(home.join("mods/auto-model")).unwrap();
        std::fs::write(home.join("mods/auto-model/mine.ts"), "mine").unwrap();
        let text = r#"{"env":{"A":"1","CLAUDE_CODE_PLUGIN_DIRS":"~/dev/watch;C:\\m\\hebrew"}}"#;
        std::fs::write(home.join("settings.json"), text).unwrap();
        for f in [install, remove] {
            assert_eq!(states(&f(&home, &bk).unwrap()), [State::Own, State::Own]);
            assert_eq!(std::fs::read_to_string(home.join("settings.json")).unwrap(), text);
        }
        assert_eq!(std::fs::read_dir(home.join("mods/auto-model")).unwrap().count(), 1);
        assert!(!home.join("mods/watch").exists());
    }

    #[test]
    fn a_newer_nova_updates_its_copy_but_not_an_edited_one() {
        let t = tempfile::tempdir().unwrap();
        let (home, bk) = (t.path().join(".claude"), t.path().join("bk"));
        std::fs::create_dir_all(&home).unwrap();
        install(&home, &bk).unwrap();
        assert_eq!(refresh(&home).unwrap(), 0);
        // an older Nova's file, noted as it was written, and one it no longer ships
        let dir = home.join("mods/watch");
        let mut m = marker(&dir).unwrap();
        for (f, t) in [("hooks/look.ts", "old"), ("hooks/gone.ts", "gone")] {
            std::fs::write(dir.join(f), t).unwrap();
            m.insert(f.into(), hash(t.as_bytes()));
        }
        std::fs::write(dir.join(MARKER), serde_json::to_string(&m).unwrap()).unwrap();
        assert_eq!(refresh(&home).unwrap(), 1);
        assert!(std::fs::read_to_string(dir.join("hooks/look.ts")).unwrap().len() > 100 && !dir.join("hooks/gone.ts").exists());
        // the user's edit stays, through an update and a removal
        std::fs::write(dir.join("hooks/look.ts"), "my edit").unwrap();
        assert_eq!(refresh(&home).unwrap(), 0);
        remove(&home, &bk).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("hooks/look.ts")).unwrap(), "my edit");
    }

    #[test]
    fn an_uninstall_takes_them_out_and_the_next_nova_puts_them_back() {
        let t = tempfile::tempdir().unwrap();
        let (home, bk) = (t.path().join(".claude"), t.path().join("bk"));
        std::fs::create_dir_all(&home).unwrap();
        let mut app = settings::AppSettings::default();
        remove_with_nova(&home, &bk, &mut app);
        keep(&home, &bk, &mut app).unwrap();
        assert_eq!(states(&look(&home).unwrap()), [State::Off, State::Off], "never by itself");
        install(&home, &bk).unwrap();
        remove_with_nova(&home, &bk, &mut app);
        assert!(app.mods_back && states(&look(&home).unwrap()) == [State::Off, State::Off]);
        keep(&home, &bk, &mut app).unwrap();
        assert!(!app.mods_back && states(&look(&home).unwrap()) == [State::On, State::On]);
    }

    #[test]
    fn settings_nova_cannot_read_stop_it_before_any_file() {
        let t = tempfile::tempdir().unwrap();
        for bad in ["{ nope", "[]", r#"{"env":"x"}"#] {
            std::fs::write(t.path().join("settings.json"), bad).unwrap();
            assert!(install(t.path(), t.path()).is_err(), "{bad}");
            assert!(!t.path().join("mods").exists());
            assert_eq!(std::fs::read_to_string(t.path().join("settings.json")).unwrap(), bad);
        }
    }
}
