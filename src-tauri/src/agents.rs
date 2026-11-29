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
//!   removes exactly those entries, again after a backup. Helm installs them
//!   by itself once, on its first start (`auto_install`); after that only
//!   Install and Uninstall in Settings > Agents change anything.
//! - **Notifications** go out through the Tauri notification plugin; in
//!   sandbox mode they are logged and not shown.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::{claude, e2e, settings};

/// The argument that starts hook mode.
pub const HOOK_ARG: &str = "--agent-hook";
/// The argument the uninstaller runs Helm with: take Helm's hooks out of
/// Claude Code's settings, then exit.
pub const REMOVE_ARG: &str = "--remove-hooks";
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

/// Helm's hook commands found for `event` (any Helm path).
fn ours_for(settings: &Value, event: &str) -> Vec<String> {
    let mut out = Vec::new();
    for g in settings
        .get("hooks")
        .and_then(|h| h.get(event))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        for h in g
            .get("hooks")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if let Some(c) = h
                .get("command")
                .and_then(Value::as_str)
                .filter(|c| is_ours(c))
            {
                out.push(c.to_string());
            }
        }
    }
    out
}

/// Removes Helm's hook entries from one event's groups (`keep_first`: all but
/// the first). Returns whether a group was emptied by that, after dropping it.
fn drop_ours(list: &mut Vec<Value>, keep_first: bool) -> bool {
    let mut seen = false;
    let mut emptied = vec![false; list.len()];
    for (i, g) in list.iter_mut().enumerate() {
        if let Some(hs) = g.get_mut("hooks").and_then(Value::as_array_mut) {
            let before = hs.len();
            hs.retain(|h| {
                let ours = h
                    .get("command")
                    .and_then(Value::as_str)
                    .is_some_and(is_ours);
                if ours && keep_first && !seen {
                    seen = true;
                    return true;
                }
                !ours
            });
            emptied[i] = hs.len() < before && hs.is_empty();
        }
    }
    let any = emptied.iter().any(|e| *e);
    let mut i = 0;
    list.retain(|_| {
        let keep = !emptied[i];
        i += 1;
        keep
    });
    any
}

/// `settings` with Helm's hooks for `cmd`: added where missing; every entry
/// Helm left (for any Helm path) is pointed at this one, and duplicates go.
/// Everything else stays. Also returns the events whose list Helm created, so
/// Uninstall removes only those lists.
pub fn merge(mut settings: Value, cmd: &str) -> Result<(Value, Vec<String>), String> {
    let root = settings
        .as_object_mut()
        .ok_or("settings.json is not a JSON object")?;
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()));
    let hooks = hooks
        .as_object_mut()
        .ok_or("\"hooks\" in settings.json is not an object")?;
    let mut created = Vec::new();
    for ev in EVENTS {
        if !hooks.contains_key(ev) {
            created.push(ev.to_string());
        }
        let list = hooks
            .entry(ev.to_string())
            .or_insert_with(|| Value::Array(Vec::new()));
        let list = list
            .as_array_mut()
            .ok_or_else(|| format!("\"hooks.{ev}\" in settings.json is not a list"))?;
        drop_ours(list, true);
        let mut present = false;
        for h in list
            .iter_mut()
            .filter_map(|g| g.get_mut("hooks").and_then(Value::as_array_mut))
            .flatten()
        {
            if h.get("command")
                .and_then(Value::as_str)
                .is_some_and(is_ours)
            {
                h["command"] = Value::String(cmd.to_string());
                present = true;
            }
        }
        if !present {
            list.push(entry(cmd));
        }
    }
    Ok((settings, created))
}

/// `settings` without Helm's hooks: only those entries go, a group Helm's
/// removal left empty goes with them, and an event list only when Helm
/// created it (`created`) and it is now empty. A user's own empty lists and
/// groups, and the `hooks` object, stay.
pub fn unmerge(mut settings: Value, created: &[String]) -> Value {
    let Some(hooks) = settings.get_mut("hooks").and_then(Value::as_object_mut) else {
        return settings;
    };
    for ev in EVENTS {
        let drop_ev = match hooks.get_mut(ev).and_then(Value::as_array_mut) {
            Some(list) => {
                drop_ours(list, false);
                list.is_empty() && created.iter().any(|c| c == ev)
            }
            None => false,
        };
        if drop_ev {
            hooks.remove(ev);
        }
    }
    settings
}
/// What the Settings row shows.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HooksPlan {
    pub path: String,
    pub exists: bool,
    /// Helm's hook, for this Helm, is there for every event.
    pub installed: bool,
    /// Some events have it (an old or partly edited install).
    pub partial: bool,
    /// Helm's hooks are there but call another Helm program (a moved or
    /// older install): its command. Install points them at this Helm.
    pub other: Option<String>,
    pub command: String,
    /// What Install adds, pretty JSON.
    pub adds: String,
}

/// The text of a settings file, without a UTF-8 byte order mark.
fn read_settings(path: &Path) -> Result<(Value, bool), String> {
    match std::fs::read_to_string(path) {
        Ok(t) => {
            let t = t.strip_prefix('\u{feff}').unwrap_or(&t);
            if t.trim().is_empty() {
                return Ok((json!({}), true));
            }
            serde_json::from_str(t).map(|v| (v, true)).map_err(|e| {
                format!(
                    "{} is not valid JSON ({e}); Helm leaves it alone",
                    path.display()
                )
            })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((json!({}), false)),
        Err(e) => Err(format!("could not read {}: {e}", path.display())),
    }
}

pub fn plan(path: &Path, exe: &Path) -> Result<HooksPlan, String> {
    let (v, exists) = read_settings(path)?;
    let cmd = hook_command(exe);
    let found: Vec<Vec<String>> = EVENTS.iter().map(|e| ours_for(&v, e)).collect();
    let mine = found.iter().filter(|f| f.contains(&cmd)).count();
    let any = found.iter().filter(|f| !f.is_empty()).count();
    let other = found.iter().flatten().find(|c| **c != cmd).cloned();
    Ok(HooksPlan {
        path: path.to_string_lossy().into_owned(),
        exists,
        installed: mine == EVENTS.len() && other.is_none(),
        partial: any > 0 && (any < EVENTS.len() || mine < EVENTS.len()),
        other,
        adds: serde_json::to_string_pretty(&additions(&cmd)).unwrap_or_default(),
        command: cmd,
    })
}

/// How many backups Helm keeps of Claude Code's settings.
const BACKUPS: usize = 3;

/// Copies `path` into `dir` as `claude-settings-<ms>.json`, keeps the newest
/// `BACKUPS` there, and returns the backup's path (`None` with no file).
fn backup(path: &Path, dir: &Path) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    let b = dir.join(format!("claude-settings-{}.json", now_ms()));
    std::fs::copy(path, &b).map_err(|e| format!("could not back up {}: {e}", path.display()))?;
    let mut old: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with("claude-settings-") && n.ends_with(".json"))
                })
                .collect()
        })
        .unwrap_or_default();
    old.sort();
    while old.len() > BACKUPS {
        let _ = std::fs::remove_file(old.remove(0));
    }
    Ok(Some(b.to_string_lossy().into_owned()))
}

/// Where the settings really are: a symlinked settings.json is written
/// through to its target, so the link stays a link.
fn real_target(path: &Path) -> PathBuf {
    match std::fs::symlink_metadata(path) {
        Ok(m) if m.file_type().is_symlink() => match std::fs::read_link(path) {
            Ok(t) if t.is_absolute() => t,
            Ok(t) => path.parent().map_or(t.clone(), |p| p.join(t)),
            Err(_) => path.to_path_buf(),
        },
        _ => path.to_path_buf(),
    }
}

fn write_settings(path: &Path, v: &Value) -> Result<(), String> {
    let path = real_target(path);
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())? + "\n";
    let tmp = path.with_extension("json.helm-tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("could not write {}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("could not write {}: {e}", path.display())
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HooksDone {
    pub backup: Option<String>,
}

/// Helm's backups of Claude Code's settings: `<app data dir>\backups`.
pub fn backups_dir() -> PathBuf {
    e2e::app_data_dir().join("backups")
}

/// The event lists Install created, kept with the backups so Uninstall removes
/// only those (`hooks-created.json`).
fn created_file(backups: &Path) -> PathBuf {
    backups.join("hooks-created.json")
}

fn read_created(backups: &Path) -> Vec<String> {
    std::fs::read_to_string(created_file(backups))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn install(path: &Path, exe: &Path, backups: &Path) -> Result<HooksDone, String> {
    let (v, _) = read_settings(path)?;
    let (merged, created) = merge(v, &hook_command(exe))?;
    let backup = backup(path, backups)?;
    write_settings(path, &merged)?;
    let mut all = read_created(backups);
    for c in created {
        if !all.contains(&c) {
            all.push(c);
        }
    }
    std::fs::create_dir_all(backups).map_err(|e| e.to_string())?;
    std::fs::write(
        created_file(backups),
        serde_json::to_string(&all).unwrap_or_default(),
    )
    .map_err(|e| format!("could not note what Install added: {e}"))?;
    Ok(HooksDone { backup })
}

/// Helm puts its hooks in by itself once (the user's choice, 2026-11-29).
/// `app.hooks_auto` remembers that it did, or found them there, so an
/// Uninstall in Settings > Agents stays uninstalled. A settings file Helm
/// cannot read is left alone, and the next start tries again.
pub fn auto_install(
    path: &Path,
    exe: &Path,
    backups: &Path,
    app: &mut settings::AppSettings,
) -> Result<Option<HooksDone>, String> {
    if app.hooks_auto {
        return Ok(None);
    }
    if plan(path, exe)?.installed {
        app.hooks_auto = true;
        return Ok(None);
    }
    let done = install(path, exe, backups)?;
    app.hooks_auto = true;
    Ok(Some(done))
}

/// Auto-install runs in a release build (an installed Helm), or when an
/// end-to-end test asks for it. Never in a debug build otherwise: `cargo tauri
/// dev` shares Helm's settings and Claude Code's with the installed app and
/// would point every hook at the debug exe.
fn auto_allowed(sandbox: bool, debug: bool, asked: bool) -> bool {
    asked || (!sandbox && !debug)
}

/// At startup, on its own thread: `auto_install` for this Helm, then Helm's
/// settings file notes it. Skipped while Claude Code's folder does not exist
/// (it runs again on a later start), in debug builds, and in sandbox mode,
/// unless `HELM_E2E_HOOKS_AUTO` is set (the other tests start with no hooks).
pub fn auto_install_at_start() {
    let asked = std::env::var_os("HELM_E2E_HOOKS_AUTO").is_some();
    if !auto_allowed(e2e::active(), cfg!(debug_assertions), asked) {
        return;
    }
    let (Some(path), Ok(exe)) = (claude_settings(), std::env::current_exe()) else {
        return;
    };
    if !path.parent().is_some_and(Path::is_dir) {
        return;
    }
    let mut app = settings::load();
    let was = app.hooks_auto;
    match auto_install(&path, &exe, &backups_dir(), &mut app) {
        Ok(done) => {
            if app.hooks_auto != was
                && let Err(e) = settings::save(&app)
            {
                tracing::warn!(
                    area = "agents",
                    reason = e.as_str(),
                    "could not note the hooks in Helm's settings"
                );
            }
            if let Some(d) = done {
                tracing::info!(
                    area = "agents",
                    backup = d.backup.is_some(),
                    "hooks auto-installed"
                );
            }
        }
        Err(e) => tracing::warn!(
            area = "agents",
            reason = e.as_str(),
            "hooks auto-install failed"
        ),
    }
}

/// True for `helm.exe --remove-hooks`.
pub fn wants_remove_hooks(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().nth(1).as_deref() == Some(REMOVE_ARG)
}

/// `helm.exe --remove-hooks`, run by the uninstaller before Helm's files go:
/// removes exactly Helm's hooks (after a backup), so Claude Code never runs a
/// program that is gone. Always exits 0, so it never stops an uninstall.
pub fn remove_hooks_main() -> Option<i32> {
    if !wants_remove_hooks(std::env::args()) {
        return None;
    }
    if let Some(path) = claude_settings() {
        let _ = uninstall(&path, &backups_dir());
    }
    Some(0)
}

pub fn uninstall(path: &Path, backups: &Path) -> Result<HooksDone, String> {
    let (v, exists) = read_settings(path)?;
    if !exists {
        return Ok(HooksDone { backup: None });
    }
    let backup = backup(path, backups)?;
    write_settings(path, &unmerge(v, &read_created(backups)))?;
    let _ = std::fs::remove_file(created_file(backups));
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

    fn auto_setup(dir: &Path) -> (PathBuf, PathBuf, &'static Path) {
        let path = dir.join("settings.json");
        std::fs::write(
            &path,
            r#"{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "echo mine" } ] } ] } }"#,
        )
        .unwrap();
        (path, dir.join("backups"), Path::new(r"C:\Helm\helm.exe"))
    }

    #[test]
    fn auto_install_runs_only_in_release_builds_or_when_a_test_asks() {
        // a normal installed Helm
        assert!(auto_allowed(false, false, false));
        // cargo tauri dev, or a test build started by hand: never the real Claude settings
        assert!(!auto_allowed(false, true, false));
        // sandbox mode without the test's flag
        assert!(!auto_allowed(true, true, false));
        assert!(!auto_allowed(true, false, false));
        // the e2e test that asks for it
        assert!(auto_allowed(true, true, true));
    }

    #[test]
    fn remove_hooks_is_its_own_argument() {
        assert!(wants_remove_hooks(
            ["helm.exe", "--remove-hooks"].map(String::from)
        ));
        assert!(!wants_remove_hooks(["helm.exe"].map(String::from)));
        assert!(!wants_remove_hooks(
            ["helm.exe", "--agent-hook"].map(String::from)
        ));
    }

    #[test]
    fn auto_install_puts_the_hooks_in_once() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let mut app = crate::settings::AppSettings::default();
        let done = auto_install(&path, exe, &bk, &mut app).unwrap();
        assert!(done.unwrap().backup.is_some());
        assert!(app.hooks_auto);
        assert!(plan(&path, exe).unwrap().installed);
        assert!(
            std::fs::read_to_string(&path)
                .unwrap()
                .contains("echo mine")
        );
        // already done: nothing more
        assert!(auto_install(&path, exe, &bk, &mut app).unwrap().is_none());
    }

    #[test]
    fn auto_install_respects_an_uninstall() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let mut app = crate::settings::AppSettings::default();
        auto_install(&path, exe, &bk, &mut app).unwrap();
        uninstall(&path, &bk).unwrap();
        assert!(auto_install(&path, exe, &bk, &mut app).unwrap().is_none());
        assert!(!plan(&path, exe).unwrap().installed);
    }

    #[test]
    fn auto_install_marks_hooks_already_there() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        install(&path, exe, &bk).unwrap();
        let before = std::fs::read_to_string(&path).unwrap();
        let mut app = crate::settings::AppSettings::default();
        assert!(auto_install(&path, exe, &bk, &mut app).unwrap().is_none());
        assert!(app.hooks_auto);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
    }

    #[test]
    fn auto_install_leaves_a_broken_file_alone() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        std::fs::write(&path, "{not json").unwrap();
        let mut app = crate::settings::AppSettings::default();
        assert!(auto_install(&path, exe, &bk, &mut app).is_err());
        assert!(!app.hooks_auto);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{not json");
    }

    #[test]
    fn install_merges_and_uninstall_restores() {
        let dir = tempfile::tempdir().unwrap();
        let bk = dir.path().join("backups");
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
        assert!(!p.installed && p.exists && p.other.is_none());
        assert_eq!(
            p.command,
            "\"C:/Users/me/AppData/Local/Helm/helm.exe\" --agent-hook"
        );
        let done = install(&path, exe, &bk).unwrap();
        let b = done.backup.unwrap();
        // the backup sits with Helm's data, never next to Claude Code's settings
        assert!(Path::new(&b).starts_with(&bk));
        assert_eq!(std::fs::read_to_string(&b).unwrap(), original);
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let stop = v["hooks"]["Stop"].as_array().unwrap();
        assert_eq!(stop.len(), 2);
        assert_eq!(stop[0]["hooks"][0]["command"], "echo mine");
        assert_eq!(v["hooks"]["PreToolUse"][0]["matcher"], "Bash");
        let keys: Vec<_> = v.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["model", "hooks", "permissions"]);
        assert!(plan(&path, exe).unwrap().installed);
        install(&path, exe, &bk).unwrap();
        let again: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(again, v);
        uninstall(&path, &bk).unwrap();
        let back: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let want: Value = serde_json::from_str(original).unwrap();
        assert_eq!(back, want);
        // at most 3 backups are kept
        for _ in 0..4 {
            install(&path, exe, &bk).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        let kept = std::fs::read_dir(&bk)
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with("claude-settings-")
            })
            .count();
        assert_eq!(kept, 3);
        assert!(std::fs::read_dir(dir.path()).unwrap().all(|e| {
            !e.unwrap()
                .file_name()
                .to_string_lossy()
                .contains("helm-backup")
        }));
    }

    // Hooks installed by a Helm somewhere else: the plan says so, Install points them here.
    #[test]
    fn another_helm_path_is_reported_and_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let bk = dir.path().join("backups");
        let path = dir.path().join("settings.json");
        let old = Path::new(r"D:\Old\Helm\helm.exe");
        let new = Path::new(r"C:\New\Helm\helm.exe");
        install(&path, old, &bk).unwrap();
        let p = plan(&path, new).unwrap();
        assert!(!p.installed);
        assert_eq!(
            p.other.as_deref(),
            Some("\"D:/Old/Helm/helm.exe\" --agent-hook")
        );
        install(&path, new, &bk).unwrap();
        let p = plan(&path, new).unwrap();
        assert!(p.installed && p.other.is_none());
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        for ev in EVENTS {
            assert_eq!(ours_for(&v, ev), vec![hook_command(new)], "{ev}");
        }
    }

    #[test]
    fn install_into_a_missing_file_and_uninstall_leaves_an_empty_hooks_object() {
        let dir = tempfile::tempdir().unwrap();
        let bk = dir.path().join("backups");
        let path = dir.path().join("sub").join("settings.json");
        let exe = Path::new(r"C:\Helm\helm.exe");
        assert!(install(&path, exe, &bk).unwrap().backup.is_none());
        assert!(plan(&path, exe).unwrap().installed);
        uninstall(&path, &bk).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v, json!({ "hooks": {} }));
    }

    // What the user had empty stays empty (an empty "Stop": [] list too); only
    // what Helm emptied and created goes.
    #[test]
    fn uninstall_leaves_the_users_empty_lists_and_groups_alone() {
        let cmd = "\"C:/Helm/helm.exe\" --agent-hook";
        let had = json!({ "hooks": { "Stop": [], "Notification": [ { "hooks": [] } ] } });
        let (merged, created) = merge(had.clone(), cmd).unwrap();
        assert_eq!(created, ["UserPromptSubmit"]);
        assert_eq!(unmerge(merged, &created), had);
        let empty = json!({ "hooks": {} });
        let (m, c) = merge(empty.clone(), cmd).unwrap();
        assert_eq!(unmerge(m, &c), empty);
    }

    // Several Helm entries in one event (old installs, other paths): one is
    // left, pointing at this Helm; Uninstall removes them all.
    #[test]
    fn every_helm_entry_is_repointed_or_removed() {
        let old = "\"D:/Old/helm.exe\" --agent-hook";
        let older = "\"E:/Older/Helm/helm.exe\" --agent-hook";
        let had = json!({ "hooks": { "Stop": [
            { "hooks": [ { "type": "command", "command": old } ] },
            { "hooks": [ { "type": "command", "command": "echo mine" }, { "type": "command", "command": older } ] }
        ] } });
        let cmd = "\"C:/Helm/helm.exe\" --agent-hook";
        let (m, c) = merge(had, cmd).unwrap();
        for ev in EVENTS {
            assert_eq!(ours_for(&m, ev), vec![cmd.to_string()], "{ev}");
        }
        assert_eq!(m["hooks"]["Stop"][1]["hooks"][0]["command"], "echo mine");
        let back = unmerge(m, &c);
        assert_eq!(
            back,
            json!({ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "echo mine" } ] } ] } })
        );
    }
    #[test]
    fn a_byte_order_mark_is_read_and_a_symlink_written_through() {
        let dir = tempfile::tempdir().unwrap();
        let bk = dir.path().join("backups");
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "\u{feff}{\"model\":\"opus\"}").unwrap();
        install(&path, Path::new(r"C:\Helm\helm.exe"), &bk).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v["model"], "opus");
        // a link (needs Developer Mode or admin on Windows; skipped without)
        let real = dir.path().join("real.json");
        std::fs::write(&real, "{}").unwrap();
        let link = dir.path().join("link.json");
        if std::os::windows::fs::symlink_file(&real, &link).is_ok() {
            install(&link, Path::new(r"C:\Helm\helm.exe"), &bk).unwrap();
            assert!(
                std::fs::symlink_metadata(&link)
                    .unwrap()
                    .file_type()
                    .is_symlink()
            );
            assert!(
                std::fs::read_to_string(&real)
                    .unwrap()
                    .contains("--agent-hook")
            );
        }
    }

    #[test]
    fn broken_settings_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{ not json").unwrap();
        assert!(install(&path, Path::new("C:/h/helm.exe"), &dir.path().join("b")).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
    }
}
