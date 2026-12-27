//! Nova's own settings file, `<app data dir>\settings.json`.
//!
//! It holds what must be known before the window opens (the page's own
//! settings stay in its localStorage): **Start as administrator**, and whether
//! Nova has already put its Claude Code hooks in once.
//! The folder comes from `e2e::app_data_dir()`, so the end-to-end tests use a
//! file inside their sandbox and never the user's.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::{agents, e2e};

/// The settings. A missing file, or a missing field, means the default.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    /// Start Nova elevated (one UAC prompt at launch). On by default.
    pub start_admin: bool,
    /// Nova put its Claude Code hooks in once (or found them there), on its
    /// first start; it never does again, so an Uninstall stays uninstalled.
    pub hooks_auto: bool,
    /// The set of hooks (`agents::HOOKS_SET`) Nova last put in or left out on
    /// purpose; 0 before sets were counted. A newer Nova with more hooks adds
    /// them once, unless the user took Nova's hooks out.
    pub hooks_set: u32,
    /// Nova's Claude Code mods were on when an uninstall took them out: the next Nova puts them back (mods.rs).
    pub mods_back: bool,
    /// The same for Nova's hooks in Claude Code (agents.rs) and in Codex (codexhooks.rs).
    pub hooks_back: bool,
    pub codex_hooks_back: bool,
    /// The hooks a Helm (this app's name until 2026-12-27) had put in were looked at once (`agents::from_helm`).
    pub from_helm: bool,
    /// The first-run setup was opened on this PC: what it did not put in stays out.
    pub setup_seen: bool,
    /// Ask GitHub for a newer Nova at start (update.rs). On by default; Settings > About and logs switches it.
    pub update_check: bool,
    /// Nova AI's Google AI keys, in failover order: only an id and a label. The
    /// secret itself lives in Windows Credential Manager (nova.rs), never here.
    pub nova_keys: Vec<NovaKey>,
    /// Nova AI's voice and personality (Settings > Nova AI); nova.rs checks them.
    pub nova_prefs: NovaPrefs,
    /// "Hey Nova" (Settings > Nova AI's switch; nova_wake.rs checks the numbers).
    pub nova_wake: NovaWake,
    /// Nova AI's Tavily key for web search (one at a time): only an id and the label `Tavily`.
    /// The secret lives in Windows Credential Manager (nova.rs), never here.
    #[serde(default)]
    pub nova_search_key: Option<NovaKey>,
    /// Whether each Google AI key can search the web, by key id, as its last search check said
    /// (nova.rs `key_search`; round 71 A). Never a key.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub nova_key_search: BTreeMap<String, bool>,
    /// Nova AI's memory (nova_memory.rs): on or off, and the vault folder.
    pub nova_memory: MemorySettings,
}

/// Nova AI's memory. A missing field means its default: on, in the default folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct MemorySettings {
    /// Off: no profile in talks, no memory tools; the files stay.
    pub on: bool,
    /// The vault folder the user chose; `None` = `Documents\Helm\Memory` (nova_memory.rs).
    pub dir: Option<String>,
    /// The "About you" form was shown once (saved or skipped), so it never shows by itself again.
    pub asked: bool,
}

impl Default for MemorySettings {
    fn default() -> Self {
        MemorySettings { on: true, dir: None, asked: false }
    }
}

/// The wake word. A missing field means its default. Only `on` has a control in Settings; the
/// numbers are changed here, in the file, and count from the listener's next start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct NovaWake {
    /// Listen for "Hey Nova" while Nova runs. Counts only once the user chose (`chosen`): until
    /// then it is on (the user, 2026-12-07; `is_on`).
    pub on: bool,
    /// The user turned the switch on or off (Settings > Nova AI, Nova AI's `nova_settings`). A file
    /// from before this field has none, so a saved `on: false` the user never chose counts as
    /// never chosen, and the wake word is on.
    pub chosen: bool,
    /// The score, in percent (5 to 99), an 80 ms frame needs to count.
    pub threshold: u8,
    /// How many frames in a row must reach it (1 to 10).
    pub patience: u8,
    /// No second wake within this long, in milliseconds (500 to 10000).
    pub refractory_ms: u32,
    /// File only, like `threshold` and `patience` (no Settings control): keeps the last 2.5 s
    /// of what the listener heard before each wake as a WAV in `<app data>\wake\heard`, the
    /// newest 20; for checking false wakes; off by default.
    pub keep_sound: bool,
}

impl Default for NovaWake {
    /// The numbers the model's evaluation picked (2026-12-07): 0.5 for three frames in a row,
    /// about one false wake in two hours of other audio.
    fn default() -> Self {
        NovaWake { on: true, chosen: false, threshold: 50, patience: 3, refractory_ms: 2000, keep_sound: false }
    }
}

impl NovaWake {
    /// The switch as it counts: what the user chose, on until they chose.
    pub fn is_on(&self) -> bool {
        !self.chosen || self.on
    }
}

/// Nova AI's voice and personality. A missing field means its default.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct NovaPrefs {
    /// A Google voice id, such as `charon`.
    pub voice: String,
    /// `plain`, `wise`, `butler`, `coach` or `custom`.
    pub persona: String,
    /// 0 (no jokes) to 3 (merciless).
    pub humor: u8,
    /// The user's own description of how Nova AI talks (persona `custom`), at most 1000 characters.
    pub custom: String,
    /// The microphone Nova AI listens with, by name; `None` = the Windows default.
    pub mic: Option<String>,
    /// The speaker Nova AI talks through, by name; `None` = the Windows default.
    pub speaker: Option<String>,
}

impl Default for NovaPrefs {
    fn default() -> Self {
        NovaPrefs {
            voice: "charon".into(),
            persona: "plain".into(),
            humor: 1,
            custom: String::new(),
            mic: None,
            speaker: None,
        }
    }
}

/// One of Nova AI's keys as listed in the settings file (no secret).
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
            mods_back: false,
            hooks_back: false,
            codex_hooks_back: false,
            from_helm: false,
            setup_seen: false,
            update_check: true,
            nova_keys: Vec::new(),
            nova_prefs: NovaPrefs::default(),
            nova_wake: NovaWake::default(),
            nova_search_key: None,
            nova_key_search: BTreeMap::new(),
            nova_memory: MemorySettings::default(),
        }
    }
}

/// `<app data dir>\settings.json`.
pub fn path() -> PathBuf {
    e2e::app_data_dir().join("settings.json")
}

/// The settings from `file`: the defaults when it is not there, an error when it is there
/// but cannot be read or is not valid (the reason never holds the file's text).
pub fn try_load_from(file: &Path) -> Result<AppSettings, String> {
    match std::fs::read_to_string(file) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("EIO: Nova's settings file is not valid ({e})")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(AppSettings::default()),
        Err(e) => Err(format!("EIO: could not read Nova's settings file ({e})")),
    }
}

/// The settings from `file`; the defaults when it is missing or unreadable. For reading
/// only: every change goes through `update_at`, which refuses to save over a file it could
/// not read.
pub fn load_from(file: &Path) -> AppSettings {
    try_load_from(file).unwrap_or_else(|e| {
        tracing::warn!(area = "settings", reason = e.as_str(), "using the default settings");
        AppSettings::default()
    })
}

/// Writes `s` to `file` (creating its folder), through a side file of this process that
/// is then swapped in, so a crash never leaves half a file. Only `update_at` calls it
/// outside the tests.
fn save_to(file: &Path, s: &AppSettings) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("EIO: could not create the settings folder ({e})"))?;
    }
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    let tmp = file.with_extension(format!("json.{}.tmp", std::process::id()));
    std::fs::write(&tmp, text + "
")
        .map_err(|e| format!("EIO: could not write the settings file ({e})"))?;
    std::fs::rename(&tmp, file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("EIO: could not write the settings file ({e})")
    })
}

/// Serializes every change of the settings file in this process (read, change, write).
static LOCK: Mutex<()> = Mutex::new(());

/// The one way to change the settings file: under one process-wide lock, reads it (the
/// defaults when it is not there), lets `change` edit it, and writes it back when it
/// changed. A file that is there but cannot be read or parsed is never written over (that
/// would drop every other setting, such as the list of Nova AI's keys whose secrets are in
/// Credential Manager): the error comes back and `change` never runs. An error from
/// `change` saves nothing.
pub fn update_at<T>(
    file: &Path,
    change: impl FnOnce(&mut AppSettings) -> Result<T, String>,
) -> Result<T, String> {
    let _g = LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let mut s = try_load_from(file)?;
    let before = s.clone();
    let out = change(&mut s)?;
    if s != before {
        save_to(file, &s)?;
    }
    Ok(out)
}

/// `update_at` on Nova's settings file.
pub fn update<T>(change: impl FnOnce(&mut AppSettings) -> Result<T, String>) -> Result<T, String> {
    update_at(&path(), change)
}

/// Reads Nova's settings file under the same lock as `update` (the defaults when it cannot
/// be read), so what `look` checks next to it (Nova AI's secrets) matches the list it sees.
pub fn view<T>(look: impl FnOnce(&AppSettings) -> T) -> T {
    let _g = LOCK.lock().unwrap_or_else(|p| p.into_inner());
    look(&load_from(&path()))
}

/// Settings > Agents Install or Uninstall: the user chose, so Nova never puts
/// this set of hooks in by itself again (`hooks_auto`, `hooks_set`). The other
/// settings stay.
pub fn mark_hooks_chosen_at(file: &Path) -> Result<(), String> {
    update_at(file, |s| {
        s.hooks_auto = true;
        s.hooks_set = s.hooks_set.max(agents::HOOKS_SET);
        Ok(())
    })
}

/// `mark_hooks_chosen_at` on Nova's settings file.
pub fn mark_hooks_chosen() -> Result<(), String> {
    mark_hooks_chosen_at(&path())
}

/// The settings from Nova's settings file.
pub fn load() -> AppSettings {
    load_from(&path())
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
    fn nova_search_key_defaults_to_none_and_round_trips() {
        assert_eq!(AppSettings::default().nova_search_key, None);
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        // a file from before the field
        std::fs::write(&f, r#"{ "start_admin": false, "nova_keys": [] }"#).unwrap();
        assert_eq!(load_from(&f).nova_search_key, None);
        update_at(&f, |s| {
            s.nova_search_key = Some(NovaKey { id: "w1".into(), label: "Tavily".into() });
            Ok(())
        })
        .unwrap();
        let back = load_from(&f);
        assert_eq!(back.nova_search_key, Some(NovaKey { id: "w1".into(), label: "Tavily".into() }));
        assert!(!back.start_admin);
        let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(v["nova_search_key"], serde_json::json!({ "id": "w1", "label": "Tavily" }));
    }

    #[test]
    fn update_after_a_corrupt_file_refuses_and_leaves_it() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        std::fs::write(&f, "{not json").unwrap();
        let mut ran = false;
        let r = update_at(&f, |s| {
            ran = true;
            s.nova_keys.clear();
            s.start_admin = false;
            Ok(())
        });
        let e = r.unwrap_err();
        assert!(e.starts_with("EIO"), "{e}");
        assert!(!ran, "nothing is changed from defaults that stand in for a file that could not be read");
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "{not json");
    }

    #[test]
    fn two_updates_in_sequence_both_land() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        update_at(&f, |s| {
            s.start_admin = false;
            Ok(())
        })
        .unwrap();
        update_at(&f, |s| {
            s.nova_keys.push(NovaKey { id: "a1".into(), label: "Main".into() });
            Ok(())
        })
        .unwrap();
        let s = load_from(&f);
        assert!(!s.start_admin);
        assert_eq!(s.nova_keys.len(), 1);
    }

    #[test]
    fn updates_from_many_threads_all_land() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        let hs: Vec<_> = (0..8)
            .map(|i| {
                let f = f.clone();
                std::thread::spawn(move || {
                    update_at(&f, |s| {
                        s.nova_keys.push(NovaKey { id: format!("k{i}"), label: String::new() });
                        Ok(())
                    })
                    .unwrap();
                })
            })
            .collect();
        for h in hs {
            h.join().unwrap();
        }
        assert_eq!(load_from(&f).nova_keys.len(), 8);
    }

    #[test]
    fn update_on_a_missing_file_starts_from_the_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("new").join("settings.json");
        let got = update_at(&f, |s| {
            s.update_check = false;
            Ok(s.start_admin)
        })
        .unwrap();
        assert!(got, "the defaults stood in for the missing file");
        let s = load_from(&f);
        assert!(!s.update_check && s.start_admin && s.nova_keys.is_empty());
        // an error from the change itself saves nothing
        let e = update_at(&f, |s| -> Result<(), String> {
            s.start_admin = false;
            Err("no".into())
        });
        assert!(e.is_err());
        assert!(load_from(&f).start_admin);
    }

    #[test]
    fn the_wake_word_is_on_until_the_user_chooses_and_keeps_its_numbers() {
        assert_eq!(
            AppSettings::default().nova_wake,
            NovaWake { on: true, chosen: false, threshold: 50, patience: 3, refractory_ms: 2000, keep_sound: false }
        );
        assert!(AppSettings::default().nova_wake.is_on());
        assert!(!AppSettings::default().nova_wake.keep_sound);
        assert!(!serde_json::from_str::<AppSettings>(r#"{ "nova_wake": { "on": true } }"#).unwrap().nova_wake.keep_sound);
        assert!(serde_json::from_str::<AppSettings>(r#"{ "nova_wake": { "keep_sound": true } }"#).unwrap().nova_wake.keep_sound);
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        // an old file without it, and one that names only the switch
        std::fs::write(&f, r#"{ "start_admin": false }"#).unwrap();
        assert!(load_from(&f).nova_wake.is_on());
        std::fs::write(&f, r#"{ "nova_wake": { "on": true } }"#).unwrap();
        assert_eq!(load_from(&f).nova_wake, NovaWake { on: true, ..NovaWake::default() });
        // a saved off from before the user could choose (the old default): on
        std::fs::write(&f, r#"{ "nova_wake": { "on": false, "threshold": 50, "patience": 3, "refractory_ms": 2000 } }"#).unwrap();
        assert!(load_from(&f).nova_wake.is_on());
        // an off the user chose stays off across a reload, and numbers the user wrote stay
        std::fs::write(&f, r#"{ "nova_wake": { "on": true, "threshold": 80, "patience": 2 } }"#).unwrap();
        update_at(&f, |s| {
            s.nova_wake.on = false;
            s.nova_wake.chosen = true;
            Ok(())
        })
        .unwrap();
        let w = load_from(&f).nova_wake;
        assert_eq!(w, NovaWake { on: false, chosen: true, threshold: 80, patience: 2, refractory_ms: 2000, keep_sound: false });
        assert!(!w.is_on());
        // and an on the user chose is on
        update_at(&f, |s| {
            s.nova_wake.on = true;
            Ok(())
        })
        .unwrap();
        assert!(load_from(&f).nova_wake.is_on());
    }

    #[test]
    fn nova_memory_is_on_by_default_and_round_trips() {
        assert_eq!(AppSettings::default().nova_memory, MemorySettings { on: true, dir: None, asked: false });
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("settings.json");
        // a file from before the field, and one that names only the folder
        std::fs::write(&f, r#"{ "start_admin": false }"#).unwrap();
        assert_eq!(load_from(&f).nova_memory, MemorySettings::default());
        std::fs::write(&f, r#"{ "nova_memory": { "dir": "D:\\Notes" } }"#).unwrap();
        assert_eq!(load_from(&f).nova_memory, MemorySettings { on: true, dir: Some(r"D:\Notes".into()), asked: false });
        update_at(&f, |s| {
            s.nova_memory.on = false;
            Ok(())
        })
        .unwrap();
        let back = load_from(&f).nova_memory;
        assert_eq!(back, MemorySettings { on: false, dir: Some(r"D:\Notes".into()), asked: false });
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
