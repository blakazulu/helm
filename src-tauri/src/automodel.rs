//! The models the user's auto-model mod may pick and the highest effort of
//! each, for every Claude session (Settings > Agents; Tauri only).
//!
//! The mod keeps its files in `<Claude Code's folder>\auto-model`. Its
//! `settings.json` there holds the choice,
//! `{"models":[...],"efforts":{"opus":"high"},"at":<ms>}`, which the mod reads
//! again by itself. `at` is when it was chosen: the mod lets the newer of this
//! and a session's own choice count, so a change here reaches every session.
//! Its `models.json` lists the current models (the mod asks Anthropic once a
//! day); Helm only reads it. Without that folder the mod was never used:
//! nothing is shown and nothing is written. Only model names and effort levels
//! ever go in.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Value, json};

use crate::{claude, statusline};

/// Weakest first, as the mod orders them: the models without a list.
const MODELS: [&str; 4] = ["haiku", "sonnet", "opus", "fable"];
/// What the mod uses until someone chooses.
const DEFAULT: [&str; 3] = ["haiku", "sonnet", "opus"];
const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
/// The highest effort of a model nobody set one for.
const DEFAULT_EFFORT: &str = "high";

/// A model and its newest version ("" when it is not known).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Line {
    pub line: String,
    pub version: String,
}

/// The choice for every session: the models that are on, the highest effort of
/// every model, and the models there are.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub models: Vec<String>,
    pub efforts: BTreeMap<String, String>,
    pub list: Vec<Line>,
}

/// A model name as the mod takes it. It ends up in the mod's command, so it is
/// one plain word, and none of the command's own.
pub fn is_line(s: &str) -> bool {
    s.len() <= 24
        && s.starts_with(|c: char| c.is_ascii_lowercase())
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && s != "all"
        && s != "reset"
}

/// Whether every entry is a model with an effort level.
pub fn are_efforts(efforts: &BTreeMap<String, String>) -> bool {
    efforts
        .iter()
        .all(|(l, e)| is_line(l) && EFFORTS.contains(&e.as_str()))
}

/// The mod's folder, when the mod was ever used here.
pub fn dir() -> Option<PathBuf> {
    claude::home()
        .map(|h| h.join("auto-model"))
        .filter(|d| d.is_dir())
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// The models there are, in the mod's order; the four known ones without a list.
fn lines(dir: &Path) -> Vec<Line> {
    let mut out: Vec<Line> = Vec::new();
    let saved = read_json(&dir.join("models.json"));
    let models = saved.as_ref().and_then(|v| v.get("models")?.as_array());
    for m in models.into_iter().flatten() {
        let text = |k: &str| m.get(k).and_then(Value::as_str).unwrap_or("");
        let line = text("line");
        if is_line(line) && !out.iter().any(|l| l.line == line) {
            let version = text("version").chars().take(12).collect();
            out.push(Line {
                line: line.into(),
                version,
            });
        }
    }
    if out.is_empty() {
        let known = |m: &&str| Line {
            line: m.to_string(),
            version: String::new(),
        };
        out = MODELS.iter().map(known).collect();
    }
    out
}

/// The saved choice in `dir`; the mod's default without one, or when the file
/// is not one.
pub fn read(dir: &Path) -> Choice {
    let list = lines(dir);
    let saved = read_json(&dir.join("settings.json")).unwrap_or(Value::Null);
    let pick = |on: &dyn Fn(&str) -> bool| -> Vec<String> {
        let names = list.iter().map(|l| l.line.clone());
        names.filter(|l| on(l)).collect()
    };
    let names = saved.get("models").and_then(Value::as_array);
    let mut models = pick(&|l| names.is_some_and(|n| n.iter().any(|m| m == l)));
    if models.is_empty() {
        models = pick(&|l| DEFAULT.contains(&l));
    }
    if models.is_empty() {
        models = pick(&|_| true);
    }
    let effort = |l: &str| {
        let e = saved.get("efforts").and_then(|e| e.get(l)?.as_str());
        e.filter(|e| EFFORTS.contains(e)).unwrap_or(DEFAULT_EFFORT)
    };
    let efforts = list
        .iter()
        .map(|l| (l.line.clone(), effort(&l.line).to_string()))
        .collect();
    Choice {
        models,
        efforts,
        list,
    }
}

/// Saves the choice in `dir`, as made now. At least one model, and only models
/// there are and effort levels.
pub fn write(
    dir: &Path,
    models: &[String],
    efforts: &BTreeMap<String, String>,
) -> Result<Choice, String> {
    let list = lines(dir);
    let known = |m: &String| MODELS.contains(&m.as_str()) || list.iter().any(|l| l.line == *m);
    if models.is_empty() || !models.iter().all(known) || !are_efforts(efforts) {
        return Err("not a choice of models".into());
    }
    let on: Vec<&String> = list
        .iter()
        .map(|l| &l.line)
        .filter(|l| models.contains(l))
        .collect();
    if on.is_empty() {
        return Err("none of these models is there now".into());
    }
    let at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64);
    let text = json!({ "models": on, "efforts": efforts, "at": at }).to_string();
    statusline::write_whole(&dir.join("settings.json"), &text)?;
    Ok(read(dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn efforts(list: &[(&str, &str)]) -> BTreeMap<String, String> {
        list.iter()
            .map(|(l, e)| (l.to_string(), e.to_string()))
            .collect()
    }
    fn put(d: &tempfile::TempDir, name: &str, text: &str) {
        std::fs::write(d.path().join(name), text).unwrap();
    }

    #[test]
    fn the_choice_roundtrips_in_order_and_says_when() {
        let d = tempfile::tempdir().unwrap();
        let first = read(d.path());
        assert_eq!(first.models, ["haiku", "sonnet", "opus"]);
        assert_eq!(first.efforts.len(), 4);
        assert!(first.efforts.values().all(|e| e == "high"));
        let want = ["fable", "haiku", "fable"].map(String::from);
        let limits = efforts(&[("haiku", "medium"), ("opus", "max")]);
        let saved = write(d.path(), &want, &limits).unwrap();
        assert_eq!(saved.models, ["haiku", "fable"]);
        assert_eq!(saved.efforts["opus"], "max");
        assert_eq!(saved.efforts["fable"], "high");
        assert_eq!(read(d.path()), saved);
        let v = read_json(&d.path().join("settings.json")).unwrap();
        assert!(v["at"].as_u64().unwrap() > 1_700_000_000_000);
        assert_eq!(v["efforts"], json!({ "haiku": "medium", "opus": "max" }));
        assert_eq!(v.as_object().unwrap().len(), 3);
        // a file from before the limits
        put(&d, "settings.json", r#"{"models":["opus"],"at":5}"#);
        assert_eq!(read(d.path()).models, ["opus"]);
        assert_eq!(read(d.path()).efforts["opus"], "high");
    }

    #[test]
    fn only_models_and_levels_and_at_least_one() {
        let d = tempfile::tempdir().unwrap();
        let none = efforts(&[]);
        assert!(write(d.path(), &[], &none).is_err());
        assert!(write(d.path(), &["opus".into(), "../x".into()], &none).is_err());
        assert!(write(d.path(), &["lyra".into()], &none).is_err());
        for bad in [("opus", "huge"), ("off; rm", "low"), ("all", "low")] {
            assert!(write(d.path(), &["opus".into()], &efforts(&[bad])).is_err());
        }
        assert!(!d.path().join("settings.json").exists());
        // a file that is not a choice counts as none
        for bad in ["{", "null", "{\"models\":[]}", "{\"models\":[\"gpt\",3]}"] {
            put(&d, "settings.json", bad);
            assert_eq!(read(d.path()).models, ["haiku", "sonnet", "opus"], "{bad}");
        }
        put(
            &d,
            "settings.json",
            r#"{"models":["opus"],"efforts":{"opus":"huge"}}"#,
        );
        assert_eq!(read(d.path()).efforts["opus"], "high");
    }

    #[test]
    fn the_models_there_are_come_from_the_mods_list() {
        let d = tempfile::tempdir().unwrap();
        for bad in ["{\"at\":1", "[]", "{\"models\":[{\"line\":\"a b\"}]}"] {
            put(&d, "models.json", bad);
            let list = read(d.path()).list;
            assert_eq!(list.len(), 4, "{bad}");
            assert!(list.iter().all(|l| l.version.is_empty()));
        }
        put(
            &d,
            "models.json",
            r#"{"at":1,"models":[{"line":"opus","version":"5.6"},{"line":"lyra","version":"1"},{"line":"opus","version":"4"}]}"#,
        );
        let c = read(d.path());
        assert_eq!(c.models, ["opus"]);
        let list: Vec<_> = c.list.iter().map(|l| (&*l.line, &*l.version)).collect();
        assert_eq!(list, [("opus", "5.6"), ("lyra", "1")]);
        let saved = write(d.path(), &["lyra".into()], &efforts(&[("lyra", "low")])).unwrap();
        assert_eq!(saved.models, ["lyra"]);
        // a model that is gone cannot be the only one on
        assert!(write(d.path(), &["fable".into()], &efforts(&[])).is_err());
    }
}
