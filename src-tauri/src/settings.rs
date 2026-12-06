//! Helm's own settings file, `<app data dir>\settings.json`.
//!
//! It holds what must be known before the window opens (the page's own
//! settings stay in its localStorage): **Start as administrator**, and whether
//! Helm has already put its Claude Code hooks in once.
//! The folder comes from `e2e::app_data_dir()`, so the end-to-end tests use a
//! file inside their sandbox and never the user's.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{agents, e2e};

/// The settings. A missing file, or a missing field, means the default.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    /// Start Helm elevated (one UAC prompt at launch). On by default.
    pub start_admin: bool,
    /// Helm put its Claude Code hooks in once (or found them there), on its
    /// first start; it never does again, so an Uninstall stays uninstalled.
    pub hooks_auto: bool,
    /// The set of hooks (`agents::HOOKS_SET`) Helm last put in or left out on
    /// purpose; 0 before sets were counted. A newer Helm with more hooks adds
    /// them once, unless the user took Helm's hooks out.
    pub hooks_set: u32,
    /// Ask GitHub for a newer Helm at start (update.rs). On by default; Settings > About switches it.
    pub update_check: bool,
    /// Nova's Google AI keys, in failover order: only an id and a label. The
    /// secret itself lives in Windows Credential Manager (nova.rs), never here.
    pub nova_keys: Vec<NovaKey>,
    /// Nova's voice and personality (Settings > Nova); nova.rs checks them.
    pub nova_prefs: NovaPrefs,
}

/// Nova's voice and personality. A missing field means its default.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct NovaPrefs {
    /// A Google voice id, such as `charon`.
    pub voice: String,
    /// `plain`, `wise`, `butler`, `coach` or `custom`.
    pub persona: String,
    /// 0 (no jokes) to 3 (merciless).
    pub humor: u8,
    /// The user's own description of how Nova talks (persona `custom`), at most 1000 characters.
    pub custom: String,
}

impl Default for NovaPrefs {
    fn default() -> Self {
        NovaPrefs { voice: "charon".into(), persona: "plain".into(), humor: 1, custom: String::new() }
    }
}

/// One of Nova's keys as listed in the settings file (no secret).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NovaKey {
    pub id: String,
    pub label: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        AppSettings {
            start_admin: true,
            hooks_auto: false,
            hooks_set: 0,
            update_check: true,
            nova_keys: Vec::new(),
            nova_prefs: NovaPrefs::default(),
        }
    }
}

/// `<app data dir>\settings.json`.
pub fn path() -> PathBuf {
    e2e::app_data_dir().join("settings.json")
}

/// The settings from `file`; the defaults when it is missing or unreadable.
pub fn load_from(file: &Path) -> AppSettings {
    match std::fs::read_to_string(file) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_else(|e| {
            tracing::warn!(
                area = "settings",
                path = file.to_string_lossy().as_ref(),
                reason = e.to_string().as_str(),
                "settings file is not valid; using the defaults"
            );
            AppSettings::default()
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => AppSettings::default(),
        Err(e) => {
            tracing::warn!(
                area = "settings",
                path = file.to_string_lossy().as_ref(),
                reason = e.to_string().as_str(),
                "could not read the settings file; using the defaults"
            );
            AppSettings::default()
        }
    }
}

/// Writes `s` to `file` (creating its folder).
pub fn save_to(file: &Path, s: &AppSettings) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    }
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    // Write a side file, then swap it in, so a crash never leaves half a file.
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, text + "\n")
        .map_err(|e| format!("could not write {}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("could not write {}: {e}", file.display())
    })
}

/// Settings > Agents Install or Uninstall: the user chose, so Helm never puts
/// this set of hooks in by itself again (`hooks_auto`, `hooks_set`). The other
/// settings stay.
pub fn mark_hooks_chosen_at(file: &Path) -> Result<(), String> {
    let mut s = load_from(file);
    if s.hooks_auto && s.hooks_set >= agents::HOOKS_SET {
        return Ok(());
    }
    s.hooks_auto = true;
    s.hooks_set = agents::HOOKS_SET;
    save_to(file, &s)
}

/// `mark_hooks_chosen_at` on Helm's settings file.
pub fn mark_hooks_chosen() -> Result<(), String> {
    mark_hooks_chosen_at(&path())
}

/// The settings from Helm's settings file.
pub fn load() -> AppSettings {
    load_from(&path())
}

/// Writes Helm's settings file.
pub fn save(s: &AppSettings) -> Result<(), String> {
    save_to(&path(), s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hooks_choice_is_remembered_and_keeps_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        std::fs::write(&f, r#"{ "start_admin": false }"#).unwrap();
        mark_hooks_chosen_at(&f).unwrap();
        let s = load_from(&f);
        assert!(s.hooks_auto && !s.start_admin);
        assert_eq!(s.hooks_set, agents::HOOKS_SET);
        // a missing file gets the defaults plus the choice
        let g = dir.path().join("new").join("settings.json");
        mark_hooks_chosen_at(&g).unwrap();
        assert!(load_from(&g).hooks_auto && load_from(&g).start_admin);
    }

    #[test]
    fn hooks_auto_defaults_to_false_and_round_trips() {
        assert!(!AppSettings::default().hooks_auto);
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        std::fs::write(&f, r#"{ "start_admin": false }"#).unwrap();
        assert!(!load_from(&f).hooks_auto);
        let s = AppSettings {
            hooks_auto: true,
            ..load_from(&f)
        };
        save_to(&f, &s).unwrap();
        let back = load_from(&f);
        assert!(back.hooks_auto && !back.start_admin);
    }

    #[test]
    fn settings_default_is_start_admin_true() {
        assert!(AppSettings::default().start_admin);
        let dir = tempfile::tempdir().unwrap();
        // No file yet.
        assert!(load_from(&dir.path().join("settings.json")).start_admin);
        // A file without the field.
        let f = dir.path().join("empty.json");
        std::fs::write(&f, "{}").unwrap();
        assert!(load_from(&f).start_admin);
        // A broken file.
        let f = dir.path().join("broken.json");
        std::fs::write(&f, "{not json").unwrap();
        assert!(load_from(&f).start_admin);
    }

    #[test]
    fn settings_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        // The folder does not exist yet: save creates it.
        let f = dir.path().join("Helm").join("settings.json");
        let off = AppSettings {
            start_admin: false,
            ..Default::default()
        };
        save_to(&f, &off).unwrap();
        assert_eq!(load_from(&f), off);
        let on = AppSettings {
            start_admin: true,
            ..Default::default()
        };
        save_to(&f, &on).unwrap();
        assert_eq!(load_from(&f), on);
        // Plain JSON the user could read.
        let text = std::fs::read_to_string(&f).unwrap();
        assert!(text.contains("\"start_admin\": true"), "{text}");
    }

    #[test]
    fn nova_keys_default_empty_and_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        std::fs::write(&f, r#"{ "start_admin": false }"#).unwrap();
        assert!(load_from(&f).nova_keys.is_empty());
        let mut s = load_from(&f);
        s.nova_keys.push(NovaKey { id: "a1".into(), label: "Main".into() });
        save_to(&f, &s).unwrap();
        assert_eq!(load_from(&f).nova_keys, s.nova_keys);
        assert!(!load_from(&f).start_admin);
    }

    #[test]
    fn update_check_defaults_on_and_survives_old_files() {
        assert!(AppSettings::default().update_check);
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        std::fs::write(&f, r#"{ "start_admin": false }"#).unwrap();
        assert!(load_from(&f).update_check, "an old file without the field means on");
        std::fs::write(&f, r#"{ "update_check": false }"#).unwrap();
        assert!(!load_from(&f).update_check);
        let mut s = load_from(&f);
        s.update_check = true;
        save_to(&f, &s).unwrap();
        assert!(load_from(&f).update_check);
        assert!(load_from(&f).start_admin, "the other settings keep their defaults");
    }
}
