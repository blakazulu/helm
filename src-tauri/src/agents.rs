//! Claude Code agents in Helm windows (Tauri only): the optional hooks signal
//! and the desktop notifications of the agent cockpit.
//!
//! - **Hook mode.** `helm.exe --agent-hook` is what Claude Code runs for its
//!   `Notification`, `Stop` and `UserPromptSubmit` hooks once the user installs
//!   Helm's hooks (Settings > Agents). It reads the hook's JSON from stdin and,
//!   only inside a Helm terminal (`HELM_AGENT_ID` and `HELM_AGENT_DIR` set on
//!   the shell by Helm), writes a small state file `<dir>\<id>.json`: the event,
//!   a kind (permission, idle, other), the session id and the time. Never the
//!   prompt or the notification's text. It always exits 0 at once, so a hook
//!   can never hold Claude up or show an error.
//! - **State files** live in `<app data dir>\agents` (`%LOCALAPPDATA%\Helm\agents`,
//!   or the sandbox's); the page watches the folder and prefers them over
//!   reading the screen.
//! - **Installing the hooks** merges three entries into Claude Code's
//!   `settings.json` (never removing anything), after a backup; uninstalling
//!   removes exactly those entries, again after a backup. Nothing is changed
//!   unless the user clicks Install or Uninstall.
//! - **Notifications** go out through the Tauri notification plugin; in
//!   sandbox mode they are logged and not shown.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::{claude, e2e};

/// The argument that starts hook mode.
pub const HOOK_ARG: &str = "--agent-hook";
/// The window this shell belongs to (set by Helm on every terminal it starts).
pub const ENV_ID: &str = "HELM_AGENT_ID";
/// The folder the state files go to.
pub const ENV_DIR: &str = "HELM_AGENT_DIR";
/// The hook events Helm installs.
pub const EVENTS: [&str; 3] = ["Notification", "Stop", "UserPromptSubmit"];
/// Most of a hook's input read (Claude Code sends a few hundred bytes).
const STDIN_CAP: u64 = 1024 * 1024;
/// State files older than this are removed when the folder is read.
const STALE_MS: u128 = 2 * 24 * 3600 * 1000;

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

/// A window id Helm hands out: letters, digits, `-` and `_`, at most 64.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The state Helm keeps from one hook call. Only these fields, never text.
#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize)]
pub struct HookState {
    pub id: String,
    pub event: String,
    /// `permission`, `idle` or `other` for a Notification; empty otherwise.
    pub kind: String,
    pub session: String,
    pub ts: u64,
}

/// The state file's content for a hook's stdin, or `None` for an event Helm
/// does not track or input that is not a hook's.
pub fn state_from_input(id: &str, input: &str, ts: u64) -> Option<HookState> {
    let v: Value = serde_json::from_str(input).ok()?;
    let event = v.get("hook_event_name")?.as_str()?;
    if !EVENTS.contains(&event) {
        return None;
    }
    let kind = if event == "Notification" {
        let ty = v
            .get("notification_type")
            .and_then(Value::as_str)
            .unwrap_or("");
        let msg = v
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_lowercase();
        if ty.contains("permission") || msg.contains("permission") {
            "permission"
        } else if ty.contains("idle") || msg.contains("waiting for your input") {
            "idle"
        } else {
            "other"
        }
    } else {
        ""
    };
    let session: String = v
        .get("session_id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(64)
        .collect();
    Some(HookState {
        id: id.to_string(),
        event: event.to_string(),
        kind: kind.to_string(),
        session,
        ts,
    })
}

/// Writes `state` to `<dir>\<id>.json` through a side file, so the page never
/// reads half a file.
pub fn write_state(dir: &Path, state: &HookState) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{}.json", state.id));
    let tmp = dir.join(format!("{}.json.tmp", state.id));
    let text = serde_json::to_string(state).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

/// Hook mode: `Some(exit code)` when Helm was started as Claude Code's hook
/// (the caller exits with it), `None` for a normal launch.
pub fn hook_main() -> Option<i32> {
    if std::env::args().nth(1).as_deref() != Some(HOOK_ARG) {
        return None;
    }
    let (Some(id), Some(dir)) = (std::env::var(ENV_ID).ok(), std::env::var_os(ENV_DIR)) else {
        // Claude Code outside Helm: nothing to tell.
        return Some(0);
    };
    if !valid_id(&id) || dir.is_empty() {
        return Some(0);
    }
    let mut input = String::new();
    let _ = std::io::stdin().take(STDIN_CAP).read_to_string(&mut input);
    if let Some(state) = state_from_input(&id, &input, now_ms() as u64) {
        let _ = write_state(Path::new(&dir), &state);
    }
    Some(0)
}

/// `<app data dir>\agents`.
pub fn dir() -> PathBuf {
    e2e::app_data_dir().join("agents")
}

/// Every state file in `dir` (stale ones are removed). Unreadable files are skipped.
pub fn read_states(dir: &Path) -> Vec<HookState> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let now = now_ms();
    let mut out = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("json") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&p) else {
            continue;
        };
        if text.len() > 64 * 1024 {
            continue;
        }
        match serde_json::from_str::<HookState>(&text) {
            Ok(s) if now.saturating_sub(u128::from(s.ts)) > STALE_MS => {
                let _ = std::fs::remove_file(&p);
            }
            Ok(s) if valid_id(&s.id) => out.push(s),
            _ => {}
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

/// Removes a window's state file (its window closed).
pub fn forget(dir: &Path, id: &str) {
    if valid_id(id) {
        let _ = std::fs::remove_file(dir.join(format!("{id}.json")));
    }
}

// ---- installing the hooks in Claude Code's settings.json --------------------

/// Claude Code's user settings file (in sandbox mode the sandbox's, never the user's).
pub fn claude_settings() -> Option<PathBuf> {
    claude::home().map(|h| h.join("settings.json"))
}

/// The hook command for this Helm: its own exe, quoted, with forward slashes
/// so it reads the same in cmd.exe and in bash.
pub fn hook_command(exe: &Path) -> String {
    format!(
        "\"{}\" {HOOK_ARG}",
        exe.to_string_lossy().replace('\\', "/")
    )
}

/// True for a hook command Helm installed (any Helm build or path).
fn is_ours(cmd: &str) -> bool {
    cmd.trim_end().ends_with(HOOK_ARG) && cmd.to_lowercase().contains("helm")
}

fn entry(cmd: &str) -> Value {
    json!({ "hooks": [ { "type": "command", "command": cmd, "timeout": 10 } ] })
}

/// What Install adds, as Claude Code's own JSON (shown to the user first).
pub fn additions(cmd: &str) -> Value {
    let mut m = Map::new();
    for ev in EVENTS {
        m.insert(ev.to_string(), json!([entry(cmd)]));
    }
    json!({ "hooks": Value::Object(m) })
}

/// Whether `settings` has Helm's hook for `event`.
fn has_ours(settings: &Value, event: &str) -> bool {
    settings
        .get("hooks")
        .and_then(|h| h.get(event))
        .and_then(Value::as_array)
        .is_some_and(|groups| {
            groups.iter().any(|g| {
                g.get("hooks").and_then(Value::as_array).is_some_and(|hs| {
                    hs.iter().any(|h| {
                        h.get("command")
                            .and_then(Value::as_str)
                            .is_some_and(is_ours)
                    })
                })
            })
        })
}

/// `settings` with Helm's hooks added where missing; everything else stays.
pub fn merge(mut settings: Value, cmd: &str) -> Result<Value, String> {
    let root = settings
        .as_object_mut()
        .ok_or("settings.json is not a JSON object")?;
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()));
    let hooks = hooks
        .as_object_mut()
        .ok_or("\"hooks\" in settings.json is not an object")?;
    for ev in EVENTS {
        let list = hooks
            .entry(ev.to_string())
            .or_insert_with(|| Value::Array(Vec::new()));
        let list = list
            .as_array_mut()
            .ok_or_else(|| format!("\"hooks.{ev}\" in settings.json is not a list"))?;
        let present = list.iter().any(|g| {
            g.get("hooks").and_then(Value::as_array).is_some_and(|hs| {
                hs.iter().any(|h| {
                    h.get("command")
                        .and_then(Value::as_str)
                        .is_some_and(is_ours)
                })
            })
        });
        if !present {
            list.push(entry(cmd));
        }
    }
    Ok(settings)
}

/// `settings` without Helm's hooks: only those entries go, and groups, events
/// and the `hooks` object left empty by that go too.
pub fn unmerge(mut settings: Value) -> Value {
    let Some(root) = settings.as_object_mut() else {
        return settings;
    };
    let mut drop_hooks = false;
    if let Some(hooks) = root.get_mut("hooks").and_then(Value::as_object_mut) {
        for ev in EVENTS {
            let mut drop_ev = false;
            if let Some(list) = hooks.get_mut(ev).and_then(Value::as_array_mut) {
                let before = list.len();
                for g in list.iter_mut() {
                    if let Some(hs) = g.get_mut("hooks").and_then(Value::as_array_mut) {
                        hs.retain(|h| {
                            !h.get("command")
                                .and_then(Value::as_str)
                                .is_some_and(is_ours)
                        });
                    }
                }
                list.retain(|g| {
                    g.get("hooks")
                        .and_then(Value::as_array)
                        .is_none_or(|hs| !hs.is_empty())
                });
                drop_ev = list.is_empty() && before > 0;
            }
            if drop_ev {
                hooks.remove(ev);
            }
        }
        drop_hooks = hooks.is_empty();
    }
    if drop_hooks {
        root.remove("hooks");
    }
    settings
}

/// What the Settings row shows.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HooksPlan {
    pub path: String,
    pub exists: bool,
    /// Helm's hook is there for every event.
    pub installed: bool,
    /// Some events have it (an old or partly edited install).
    pub partial: bool,
    pub command: String,
    /// What Install adds, pretty JSON.
    pub adds: String,
}

fn read_settings(path: &Path) -> Result<(Value, bool), String> {
    match std::fs::read_to_string(path) {
        Ok(t) if t.trim().is_empty() => Ok((json!({}), true)),
        Ok(t) => serde_json::from_str(&t).map(|v| (v, true)).map_err(|e| {
            format!(
                "{} is not valid JSON ({e}); Helm leaves it alone",
                path.display()
            )
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((json!({}), false)),
        Err(e) => Err(format!("could not read {}: {e}", path.display())),
    }
}

pub fn plan(path: &Path, exe: &Path) -> Result<HooksPlan, String> {
    let (v, exists) = read_settings(path)?;
    let cmd = hook_command(exe);
    let n = EVENTS.iter().filter(|e| has_ours(&v, e)).count();
    Ok(HooksPlan {
        path: path.to_string_lossy().into_owned(),
        exists,
        installed: n == EVENTS.len(),
        partial: n > 0 && n < EVENTS.len(),
        adds: serde_json::to_string_pretty(&additions(&cmd)).unwrap_or_default(),
        command: cmd,
    })
}

/// Copies `path` to `<path>.helm-backup-<ms>` and returns the backup's path
/// (`None` when there was no file).
fn backup(path: &Path) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let b = PathBuf::from(format!("{}.helm-backup-{}", path.display(), now_ms()));
    std::fs::copy(path, &b).map_err(|e| format!("could not back up {}: {e}", path.display()))?;
    Ok(Some(b.to_string_lossy().into_owned()))
}

fn write_settings(path: &Path, v: &Value) -> Result<(), String> {
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())? + "\n";
    let tmp = path.with_extension("json.helm-tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("could not write {}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("could not write {}: {e}", path.display())
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HooksDone {
    pub backup: Option<String>,
}

pub fn install(path: &Path, exe: &Path) -> Result<HooksDone, String> {
    let (v, _) = read_settings(path)?;
    let merged = merge(v, &hook_command(exe))?;
    let backup = backup(path)?;
    write_settings(path, &merged)?;
    Ok(HooksDone { backup })
}

pub fn uninstall(path: &Path) -> Result<HooksDone, String> {
    let (v, exists) = read_settings(path)?;
    if !exists {
        return Ok(HooksDone { backup: None });
    }
    let backup = backup(path)?;
    write_settings(path, &unmerge(v))?;
    Ok(HooksDone { backup })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hook_input_keeps_no_text() {
        let s = state_from_input(
            "w-1",
            r#"{"hook_event_name":"UserPromptSubmit","session_id":"abc-123","prompt":"my secret plan","cwd":"C:\\x"}"#,
            5,
        )
        .unwrap();
        assert_eq!(
            s,
            HookState {
                id: "w-1".into(),
                event: "UserPromptSubmit".into(),
                kind: String::new(),
                session: "abc-123".into(),
                ts: 5
            }
        );
        let text = serde_json::to_string(&s).unwrap();
        assert!(!text.contains("secret") && !text.contains("C:"));
        let n = state_from_input(
            "w-1",
            r#"{"hook_event_name":"Notification","message":"Claude needs your permission to use Bash"}"#,
            1,
        )
        .unwrap();
        assert_eq!(n.kind, "permission");
        assert!(!serde_json::to_string(&n).unwrap().contains("Bash"));
        let n = state_from_input(
            "w-1",
            r#"{"hook_event_name":"Notification","notification_type":"idle_prompt","message":"x"}"#,
            1,
        )
        .unwrap();
        assert_eq!(n.kind, "idle");
        assert!(state_from_input("w-1", r#"{"hook_event_name":"PreToolUse"}"#, 1).is_none());
        assert!(state_from_input("w-1", "not json", 1).is_none());
    }

    #[test]
    fn state_files_roundtrip_and_go_stale() {
        let dir = tempfile::tempdir().unwrap();
        let s = state_from_input("abc", r#"{"hook_event_name":"Stop"}"#, now_ms() as u64).unwrap();
        write_state(dir.path(), &s).unwrap();
        let old = HookState {
            id: "old".into(),
            ts: 1,
            ..s.clone()
        };
        write_state(dir.path(), &old).unwrap();
        assert_eq!(read_states(dir.path()), vec![s]);
        assert!(!dir.path().join("old.json").exists());
        forget(dir.path(), "abc");
        assert!(read_states(dir.path()).is_empty());
        assert!(!valid_id("../x") && !valid_id("") && valid_id("w-17_a"));
    }

    #[test]
    fn install_merges_and_uninstall_restores() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let exe = Path::new(r"C:\Users\me\AppData\Local\Helm\helm.exe");
        let original = r#"{
  "model": "opus",
  "hooks": {
    "Stop": [ { "hooks": [ { "type": "command", "command": "echo mine" } ] } ],
    "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "x" } ] } ]
  },
  "permissions": { "allow": ["Bash(git status)"] }
}"#;
        std::fs::write(&path, original).unwrap();
        let p = plan(&path, exe).unwrap();
        assert!(!p.installed && p.exists);
        assert_eq!(
            p.command,
            "\"C:/Users/me/AppData/Local/Helm/helm.exe\" --agent-hook"
        );
        let done = install(&path, exe).unwrap();
        let b = done.backup.unwrap();
        assert_eq!(std::fs::read_to_string(&b).unwrap(), original);
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        // the user's own Stop hook stays, Helm's comes after it
        let stop = v["hooks"]["Stop"].as_array().unwrap();
        assert_eq!(stop.len(), 2);
        assert_eq!(stop[0]["hooks"][0]["command"], "echo mine");
        assert_eq!(v["hooks"]["PreToolUse"][0]["matcher"], "Bash");
        assert_eq!(v["model"], "opus");
        // keys keep their order
        let keys: Vec<_> = v.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["model", "hooks", "permissions"]);
        assert!(plan(&path, exe).unwrap().installed);
        // installing again adds nothing
        install(&path, exe).unwrap();
        let again: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(again, v);
        uninstall(&path).unwrap();
        let back: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let want: Value = serde_json::from_str(original).unwrap();
        assert_eq!(back, want);
    }

    #[test]
    fn install_into_a_missing_file_and_uninstall_leaves_no_hooks_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub").join("settings.json");
        let exe = Path::new(r"C:\Helm\helm.exe");
        assert!(install(&path, exe).unwrap().backup.is_none());
        assert!(plan(&path, exe).unwrap().installed);
        uninstall(&path).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v, json!({}));
    }

    #[test]
    fn broken_settings_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{ not json").unwrap();
        assert!(install(&path, Path::new("C:/h/helm.exe")).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
    }
}
