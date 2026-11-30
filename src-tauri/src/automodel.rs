//! The models the user's auto-model mod may pick, for every Claude session
//! (Settings > Agents; Tauri only).
//!
//! The mod keeps its files in `<Claude Code's folder>\auto-model`. Its
//! `settings.json` there holds the choice, `{"models":[...],"at":<ms>}`, which
//! the mod reads again by itself. `at` is when it was chosen: the mod lets the
//! newer of this and a session's own choice count, so a change here reaches
//! every session. Without that folder the mod was never used: nothing is shown
//! and nothing is written. Only the four model names ever go in.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

use crate::{claude, statusline};

/// Weakest first, as the mod orders them.
pub const MODELS: [&str; 4] = ["haiku", "sonnet", "opus", "fable"];
/// What the mod uses until someone chooses.
const DEFAULT: [&str; 3] = ["haiku", "sonnet", "opus"];

/// The mod's folder, when the mod was ever used here.
pub fn dir() -> Option<PathBuf> {
    claude::home()
        .map(|h| h.join("auto-model"))
        .filter(|d| d.is_dir())
}

fn in_order(names: &[&str]) -> Vec<String> {
    MODELS
        .iter()
        .filter(|m| names.contains(m))
        .map(|m| m.to_string())
        .collect()
}

/// The saved choice in `dir`; the mod's default without one, or when the file
/// is not one.
pub fn read(dir: &Path) -> Vec<String> {
    let saved = std::fs::read_to_string(dir.join("settings.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let names: Vec<&str> = saved
        .as_ref()
        .and_then(|v| v.get("models"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let models = in_order(&names);
    if models.is_empty() {
        in_order(&DEFAULT)
    } else {
        models
    }
}

/// Saves the choice in `dir`, as made now. At least one model, and only models.
pub fn write(dir: &Path, models: &[String]) -> Result<Vec<String>, String> {
    let names: Vec<&str> = models.iter().map(String::as_str).collect();
    if names.is_empty() || !names.iter().all(|n| MODELS.contains(n)) {
        return Err("not a choice of models".into());
    }
    let models = in_order(&names);
    let at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64);
    let text = json!({ "models": models, "at": at }).to_string();
    statusline::write_whole(&dir.join("settings.json"), &text)?;
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_choice_roundtrips_in_order_and_says_when() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(read(d.path()), ["haiku", "sonnet", "opus"]);
        let want = ["fable", "haiku", "fable"].map(String::from);
        assert_eq!(write(d.path(), &want).unwrap(), ["haiku", "fable"]);
        assert_eq!(read(d.path()), ["haiku", "fable"]);
        let text = std::fs::read_to_string(d.path().join("settings.json")).unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert!(v["at"].as_u64().unwrap() > 1_700_000_000_000);
        assert_eq!(v.as_object().unwrap().len(), 2);
    }

    #[test]
    fn only_models_and_at_least_one() {
        let d = tempfile::tempdir().unwrap();
        assert!(write(d.path(), &[]).is_err());
        assert!(write(d.path(), &["opus".into(), "../x".into()]).is_err());
        assert!(!d.path().join("settings.json").exists());
        // a file that is not a choice counts as none
        for bad in ["{", "null", "{\"models\":[]}", "{\"models\":[\"gpt\",3]}"] {
            std::fs::write(d.path().join("settings.json"), bad).unwrap();
            assert_eq!(read(d.path()), ["haiku", "sonnet", "opus"], "{bad}");
        }
    }
}
