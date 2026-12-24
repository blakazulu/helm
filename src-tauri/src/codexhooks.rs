//! Live status of Codex windows: Codex runs `helm.exe --codex-hook` for a few of its events, and that writes the
//! window's state file as Claude Code's hooks do (agents.rs: never a prompt or an answer). The hooks go into Codex's
//! own `hooks.json` only on the user's click, next to what is there and after a backup. Codex asks the user once
//! whether it may run them. A window Helm opened with Codex has `HELM_AI=codex`: a Codex that Claude started, or the
//! other way round, says nothing about the window it runs in.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::{agents, codex, settings};

pub const ARG: &str = "--codex-hook";
const EVENTS: [&str; 6] = ["UserPromptSubmit", "PermissionRequest", "Stop", "Interrupt", "SessionStart", "SubagentStart"];
const CREATED: &str = "codex-hooks-created.json";

pub fn file() -> Option<PathBuf> {
    codex::home().map(|h| h.join("hooks.json"))
}

/// Codex runs a hook in PowerShell on Windows, where a quoted program needs `&` before it.
fn entry(exe: &Path) -> Value {
    let cmd = format!("& \"{}\" {ARG}", exe.to_string_lossy().replace('\\', "/"));
    json!({ "hooks": [{ "type": "command", "command": cmd, "timeout": 3, "statusMessage": "Helm live status" }] })
}

/// In for every event, for this Helm.
pub fn on(path: &Path, exe: &Path) -> Result<bool, String> {
    let (v, _) = agents::read_settings(path)?;
    let want = &entry(exe)["hooks"][0]["command"];
    Ok(EVENTS.iter().all(|e| agents::ours_for(&v, e).iter().any(|c| Some(c.as_str()) == want.as_str())))
}

pub fn install(path: &Path, exe: &Path, backups: &Path) -> Result<(), String> {
    if on(path, exe)? {
        return Ok(());
    }
    let (v, _) = agents::read_settings(path)?;
    let (merged, created) = agents::merge_for(v, &EVENTS, &entry(exe))?;
    agents::backup_as(path, backups, "codex-hooks-")?;
    agents::note_created(&backups.join(CREATED), created)?;
    agents::write_settings(path, &merged)
}

pub fn remove(path: &Path, backups: &Path) -> Result<bool, String> {
    let (v, _) = agents::read_settings(path)?;
    if EVENTS.iter().all(|e| agents::ours_for(&v, e).is_empty()) {
        return Ok(false);
    }
    let note = backups.join(CREATED);
    agents::backup_as(path, backups, "codex-hooks-")?;
    agents::write_settings(path, &agents::unmerge_for(v, &EVENTS, &agents::read_created(&note)))?;
    let _ = std::fs::remove_file(note);
    Ok(true)
}

/// Helm itself goes: its hooks go too, and `app` notes it, so the next Helm puts them back.
pub fn remove_with_helm(path: &Path, backups: &Path, app: &mut settings::AppSettings) {
    if remove(path, backups) == Ok(true) {
        app.codex_hooks_back = true;
    }
}

pub fn keep(path: &Path, exe: &Path, backups: &Path, app: &mut settings::AppSettings) -> Result<(), String> {
    if app.codex_hooks_back {
        install(path, exe, backups)?;
        app.codex_hooks_back = false;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goes_in_beside_the_users_hooks_and_out_again() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Helm\helm.exe"));
        let mine = json!({"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}});
        std::fs::write(&path, mine.to_string()).unwrap();
        assert!(!on(&path, exe).unwrap());
        install(&path, exe, &bk).unwrap();
        install(&path, exe, &bk).unwrap();
        assert!(on(&path, exe).unwrap());
        let (v, _) = agents::read_settings(&path).unwrap();
        assert_eq!(v["hooks"]["Stop"].as_array().unwrap().len(), 2);
        assert_eq!(v["hooks"]["PermissionRequest"][0]["hooks"][0]["command"], "& \"C:/Helm/helm.exe\" --codex-hook");
        assert_eq!(std::fs::read_dir(&bk).unwrap().count(), 2, "one backup and the note");
        // Helm goes and comes back, then the user takes them out
        let mut app = settings::AppSettings::default();
        remove_with_helm(&path, &bk, &mut app);
        assert!(app.codex_hooks_back && !on(&path, exe).unwrap());
        keep(&path, exe, &bk, &mut app).unwrap();
        assert!(!app.codex_hooks_back && on(&path, exe).unwrap());
        assert!(remove(&path, &bk).unwrap() && !remove(&path, &bk).unwrap());
        assert_eq!(agents::read_settings(&path).unwrap().0, mine);
        keep(&path, exe, &bk, &mut app).unwrap();
        assert!(!on(&path, exe).unwrap());
    }

    #[test]
    fn a_file_helm_cannot_read_stays() {
        let t = tempfile::tempdir().unwrap();
        let path = t.path().join("hooks.json");
        std::fs::write(&path, "{ nope").unwrap();
        assert!(install(&path, Path::new("helm.exe"), t.path()).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ nope");
    }
}
