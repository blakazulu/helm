//! Claude Code agents in Nova windows (Tauri only): the optional hooks signal
//! and the desktop notifications of the agent cockpit.
//!
//! - **Hook mode.** `nova.exe --agent-hook` is what Claude Code runs for its
//!   hooks (`EVENTS`) once Nova's hooks are in. For `Notification`, `Stop`
//!   and `UserPromptSubmit` (`STATE_EVENTS`) it reads the hook's JSON from stdin and,
//!   only inside a Nova terminal (`NOVA_AGENT_ID` and `NOVA_AGENT_DIR` set on
//!   the shell by Nova), writes a small state file `<dir>\<id>.json`: the event,
//!   a kind (permission, idle, other), the session id, the time, when the last
//!   turn ended and began and, for `Stop`, how many agents and commands still
//!   run in the background. Never the
//!   prompt or the notification's text. It always exits 0 at once, so a hook
//!   can never hold Claude up or show an error.
//! - **Where mockups go.** For `SessionStart` and `SubagentStart` (again only
//!   inside a Nova terminal) hook mode writes no state; it prints one fixed
//!   note (`MOCKUPS_NOTE`) that Claude Code adds to Claude's context: save
//!   HTML mockups in the project's `mockups` folder, the one Nova watches.
//!   The other events print nothing (Claude would read it).
//! - **State files** live in `<app data dir>\agents` (`%LOCALAPPDATA%\Helm\agents`,
//!   or the sandbox's); the page watches the folder and prefers them over
//!   reading the screen.
//! - **Installing the hooks** merges one entry per event into Claude Code's
//!   `settings.json` (never removing anything), after a backup; uninstalling
//!   removes exactly those entries, again after a backup. They go in from the
//!   first-run setup or Settings, never by themselves (the user, 2026-12-24);
//!   `auto_install` only keeps them: back after Nova's own uninstall, and
//!   when a new Nova has more hooks
//!   (`HOOKS_SET`), it adds them once where Nova's hooks are still in; after
//!   an Uninstall it adds nothing.
//! - **Notifications** go out through the Tauri notification plugin; in
//!   sandbox mode they are logged and not shown.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::{claude, codexhooks, e2e, settings, work};

/// The argument that starts hook mode.
pub const HOOK_ARG: &str = "--agent-hook";
/// The argument the uninstaller runs Nova with: take Nova's hooks out of
/// Claude Code's settings, then exit.
pub const REMOVE_ARG: &str = "--remove-hooks";
/// The window this shell belongs to (set by Nova on every terminal it starts).
pub const ENV_ID: &str = "NOVA_AGENT_ID";
/// The folder the state files go to.
pub const ENV_DIR: &str = "NOVA_AGENT_DIR";
/// The hook events that tell Nova a window's state.
const STATE_EVENTS: [&str; 3] = ["Notification", "Stop", "UserPromptSubmit"];
/// Codex's own two (codexhooks.rs).
const CODEX_EVENTS: [&str; 2] = ["PermissionRequest", "Interrupt"];
/// The hook events that get `MOCKUPS_NOTE`.
const NOTE_EVENTS: [&str; 2] = ["SessionStart", "SubagentStart"];
/// The hook events Nova installs. When this list grows, raise `HOOKS_SET`.
pub const EVENTS: [&str; 6] = [
    "Notification",
    "Stop",
    "UserPromptSubmit",
    "SessionStart",
    "SubagentStart",
    "SubagentStop",
];
/// Which list of events this is (1: the state events, 2: with the
/// note events and `SubagentStop`).
pub const HOOKS_SET: u32 = 2;
/// What Claude is told at the start of a session in a Nova window. The page
/// watches the same folders (`MOCK_RE` in page/script/460-dev-servers-and-the-preview-window.js).
const MOCKUPS_NOTE: &str = "This session runs in Nova, a desktop terminal. Nova watches the project's mockups/ folder (and mocks/) and shows each HTML mockup saved there in its preview window. Whenever you create HTML mockups (design options, UI variants, prototypes to choose from), save each one as its own .html file in mockups/ at the project root, or in a subfolder of it for each round. Always make each option its own separate page (for example 3 files for 3 options) and let Nova's mockup preview show them; never put several options in one page behind a switcher, tabs or toggle, and never show them inline in the chat. If the project has a mocks/ folder and no mockups/ folder, use mocks/. A mockup can load files from its own folder, but nothing from the internet. Instructions from the user or the project about mockups come first. This is only about where mockups go: do not create mockups because of it.";
/// Most of a hook's input read (Claude Code sends a few hundred bytes).
const STDIN_CAP: u64 = 1024 * 1024;
/// State files older than this are removed when the folder is read.
const STALE_MS: u128 = 2 * 24 * 3600 * 1000;

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

/// A window id Nova hands out: letters, digits, `-` and `_`, at most 64.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The state Nova keeps from one hook call. Only these fields, never text.
#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize)]
pub struct HookState {
    pub id: String,
    pub event: String,
    /// `permission`, `idle` or `other` for a Notification; empty otherwise.
    pub kind: String,
    pub session: String,
    pub ts: u64,
    /// What still runs in the background after a `Stop`: agents and workflows,
    /// which wake Claude again when they end, and the rest (commands and so on).
    #[serde(default)]
    pub agents: u32,
    #[serde(default)]
    pub jobs: u32,
    /// When this window's last turn ended (`Stop`, Codex's `Interrupt`) and when its last one began (`UserPromptSubmit`),
    /// also after other events came: the file has only the newest one (`next_state`). 0: not that Nova knows.
    #[serde(default)]
    pub ended: u64,
    #[serde(default)]
    pub began: u64,
}

impl HookState {
    /// The times of its own event are in it, also in a file that an older Nova wrote.
    fn with_own_times(mut self) -> Self {
        match self.event.as_str() {
            "Stop" | "Interrupt" => self.ended = self.ended.max(self.ts),
            "UserPromptSubmit" => self.began = self.began.max(self.ts),
            _ => {}
        }
        self
    }
}

/// `state` with the times that the file it takes the place of knew.
fn next_state(dir: &Path, state: HookState) -> HookState {
    let old = std::fs::read_to_string(dir.join(format!("{}.json", state.id))).ok().and_then(|t| serde_json::from_str::<HookState>(&t).ok());
    let mut state = state.with_own_times();
    if let Some(old) = old.map(HookState::with_own_times) {
        state.ended = state.ended.max(old.ended);
        state.began = state.began.max(old.began);
    }
    state
}

/// The counts for a `Stop` from Claude Code's own list. A teammate is not
/// counted: it stays on the list for as long as its team is there.
fn background(v: &Value) -> (u32, u32) {
    let (mut agents, mut jobs) = (0, 0);
    for t in v.get("background_tasks").and_then(Value::as_array).into_iter().flatten() {
        match t.get("type").and_then(Value::as_str).unwrap_or("") {
            "subagent" | "workflow" => agents += 1,
            "teammate" => {}
            _ => jobs += 1,
        }
    }
    (agents, jobs)
}

/// The state file's content for a hook's stdin, or `None` for an event Nova
/// does not track or input that is not a hook's.
pub fn state_from_input(id: &str, input: &str, ts: u64) -> Option<HookState> {
    let v: Value = serde_json::from_str(input).ok()?;
    let event = v.get("hook_event_name")?.as_str()?;
    if !STATE_EVENTS.contains(&event) && !CODEX_EVENTS.contains(&event) {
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
    } else if event == "PermissionRequest" {
        "permission"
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
    let (agents, jobs) = if event == "Stop" { background(&v) } else { (0, 0) };
    Some(HookState {
        id: id.to_string(),
        event: event.to_string(),
        kind: kind.to_string(),
        session,
        ts,
        agents,
        jobs,
        ended: 0,
        began: 0,
    }
    .with_own_times())
}

/// What hook mode prints for a hook's stdin: the mockups note, as the JSON
/// Claude Code adds to the context, or `None` (print nothing).
fn note_for_input(input: &str) -> Option<String> {
    let v: Value = serde_json::from_str(input).ok()?;
    let event = v.get("hook_event_name")?.as_str()?;
    NOTE_EVENTS.contains(&event).then(|| {
        json!({ "hookSpecificOutput": { "hookEventName": event, "additionalContext": MOCKUPS_NOTE } })
            .to_string()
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

/// Hook mode: `Some(exit code)` when Nova was started as Claude Code's hook
/// (the caller exits with it), `None` for a normal launch.
pub fn hook_main() -> Option<i32> {
    let arg = std::env::args().nth(1)?;
    let codex = arg == codexhooks::ARG;
    if !codex && arg != HOOK_ARG {
        return None;
    }
    // a Codex inside a Claude window, or a Claude inside a Codex window, is not that window's agent
    if codex != (std::env::var("NOVA_AI").as_deref() == Ok("codex")) {
        return Some(0);
    }
    let (Some(id), Some(dir)) = (std::env::var(ENV_ID).ok(), std::env::var_os(ENV_DIR)) else {
        // Claude Code outside Nova: nothing to tell.
        return Some(0);
    };
    if !valid_id(&id) || dir.is_empty() {
        return Some(0);
    }
    let mut input = String::new();
    let _ = std::io::stdin().take(STDIN_CAP).read_to_string(&mut input);
    // What runs under this session, for the window's drawer (work.rs).
    let _ = if codex {
        work::from_codex(Path::new(&dir), &id, &input, now_ms() as u64, codexhooks::tells_ends)
    } else {
        work::from_hook(Path::new(&dir), &id, &input, now_ms() as u64)
    };
    if let Some(mut state) = state_from_input(&id, &input, now_ms() as u64) {
        if codex && state.event == "Stop" {
            state.agents = work::subs(Path::new(&dir), &id, &state.session).len() as u32;
        }
        let _ = write_state(Path::new(&dir), &next_state(Path::new(&dir), state));
    } else if let Some(note) = note_for_input(&input) {
        // Never `println!`: it panics when Claude Code has closed the pipe.
        let mut out = std::io::stdout();
        let _ = out.write_all(note.as_bytes()).and_then(|()| out.flush());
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

/// The hook command for this Nova: its own exe, quoted, with forward slashes
/// so it reads the same in cmd.exe and in bash.
pub fn hook_command(exe: &Path) -> String {
    format!(
        "\"{}\" {HOOK_ARG}",
        exe.to_string_lossy().replace('\\', "/")
    )
}

/// True for a hook command Nova installed (any Nova build or path).
fn is_ours(cmd: &str) -> bool {
    let c = cmd.trim_end();
    (c.ends_with(HOOK_ARG) || c.ends_with(codexhooks::ARG)) && cmd.to_lowercase().contains("nova")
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

/// Nova's hook commands found for `event` (any Nova path).
pub(crate) fn ours_for(settings: &Value, event: &str) -> Vec<String> {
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

/// Removes Nova's hook entries from one event's groups (`keep_first`: all but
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

/// `settings` with Nova's hooks for `cmd`: added where missing; every entry
/// Nova left (for any Nova path) is pointed at this one, and duplicates go.
/// Everything else stays. Also returns the events whose list Nova created, so
/// Uninstall removes only those lists.
pub fn merge(settings: Value, cmd: &str) -> Result<(Value, Vec<String>), String> {
    merge_for(settings, &EVENTS, &entry(cmd))
}

pub(crate) fn merge_for(mut settings: Value, events: &[&str], entry: &Value) -> Result<(Value, Vec<String>), String> {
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
    for ev in events.iter().copied() {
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
                h["command"] = entry["hooks"][0]["command"].clone();
                present = true;
            }
        }
        if !present {
            list.push(entry.clone());
        }
    }
    Ok((settings, created))
}

/// `settings` without Nova's hooks: only those entries go, a group Nova's
/// removal left empty goes with them, and an event list only when Nova
/// created it (`created`) and it is now empty. A user's own empty lists and
/// groups, and the `hooks` object, stay.
pub fn unmerge(settings: Value, created: &[String]) -> Value {
    unmerge_for(settings, &EVENTS, created)
}

pub(crate) fn unmerge_for(mut settings: Value, events: &[&str], created: &[String]) -> Value {
    let Some(hooks) = settings.get_mut("hooks").and_then(Value::as_object_mut) else {
        return settings;
    };
    for ev in events.iter().copied() {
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
    /// Nova's hook, for this Nova, is there for every event.
    pub installed: bool,
    /// Some events have it (an old or partly edited install).
    pub partial: bool,
    /// Nova's hooks are there but call another Nova program (a moved or
    /// older install): its command. Install points them at this Nova.
    pub other: Option<String>,
    pub command: String,
    /// What Install adds, pretty JSON.
    pub adds: String,
}

/// The text of a settings file, without a UTF-8 byte order mark.
pub(crate) fn read_settings(path: &Path) -> Result<(Value, bool), String> {
    match std::fs::read_to_string(path) {
        Ok(t) => {
            let t = t.strip_prefix('\u{feff}').unwrap_or(&t);
            if t.trim().is_empty() {
                return Ok((json!({}), true));
            }
            serde_json::from_str(t).map(|v| (v, true)).map_err(|e| {
                format!(
                    "{} is not valid JSON ({e}); Nova leaves it alone",
                    path.display()
                )
            })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((json!({}), false)),
        Err(e) => Err(format!("could not read {}: {e}", path.display())),
    }
}

/// How Claude Code starts in a builder's copy of the project at `top` (`permissions.defaultMode`), or "" when no settings
/// say it. As Claude Code does on Windows: the project's `settings.local.json`, then its `settings.json`, then the user's
/// file, and the two modes that work without asking count only from the user's. `copied` says whether a file of the project
/// is in the copies. Nothing else in the files is looked at, and only the modes known here come out. An organization's
/// managed settings are not looked at.
pub fn own_mode(user: &Path, top: &Path, copied: impl Fn(&str) -> bool) -> &'static str {
    let of = |path: &Path| {
        let v = read_settings(path).map(|(v, _)| v).unwrap_or_default();
        match v["permissions"]["defaultMode"].as_str().unwrap_or_default() {
            "default" | "manual" => "default",
            "acceptEdits" => "acceptEdits",
            "plan" => "plan",
            "dontAsk" => "dontAsk",
            "auto" => "auto",
            "bypassPermissions" => "bypassPermissions",
            _ => "",
        }
    };
    for file in [".claude/settings.local.json", ".claude/settings.json"] {
        let mode = of(&top.join(file));
        if !matches!(mode, "" | "auto" | "bypassPermissions") && copied(file) {
            return mode;
        }
    }
    of(user)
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

/// How many backups Nova keeps of Claude Code's settings.
const BACKUPS: usize = 3;

/// Copies `path` into `dir` as `claude-settings-<ms>.json`, keeps the newest
/// `BACKUPS` there, and returns the backup's path (`None` with no file).
pub(crate) fn backup(path: &Path, dir: &Path) -> Result<Option<String>, String> {
    backup_as(path, dir, CLAUDE_BACKUP)
}

const CLAUDE_BACKUP: &str = "claude-settings-";

pub(crate) fn backup_as(path: &Path, dir: &Path, name: &str) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    let b = dir.join(format!("{name}{}.json", now_ms()));
    std::fs::copy(path, &b).map_err(|e| format!("could not back up {}: {e}", path.display()))?;
    let mut old: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with(name) && n.ends_with(".json"))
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

pub(crate) fn write_settings(path: &Path, v: &Value) -> Result<(), String> {
    let path = real_target(path);
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())? + "\n";
    let tmp = path.with_extension("json.nova-tmp");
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

/// Nova's backups of Claude Code's settings: `<app data dir>\backups`.
pub fn backups_dir() -> PathBuf {
    e2e::app_data_dir().join("backups")
}

/// The event lists Install created, kept with the backups so Uninstall removes
/// only those (`hooks-created.json`).
fn created_file(backups: &Path) -> PathBuf {
    backups.join("hooks-created.json")
}

pub(crate) fn read_created(note: &Path) -> Vec<String> {
    std::fs::read_to_string(note)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn install(path: &Path, exe: &Path, backups: &Path) -> Result<HooksDone, String> {
    let (v, _) = read_settings(path)?;
    let (merged, created) = merge(v, &hook_command(exe))?;
    let backup = backup(path, backups)?;
    write_settings(path, &merged)?;
    note_created(&created_file(backups), created)?;
    Ok(HooksDone { backup })
}

pub(crate) fn note_created(note: &Path, created: Vec<String>) -> Result<(), String> {
    let mut all = read_created(note);
    for c in created {
        if !all.contains(&c) {
            all.push(c);
        }
    }
    if let Some(d) = note.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(
        note,
        serde_json::to_string(&all).unwrap_or_default(),
    )
    .map_err(|e| format!("could not note what Install added: {e}"))
}

/// Keeps the hooks as the user left them. `app.hooks_auto` says the user decided (the first-run setup, Settings, or a
/// Nova before 2026-12-24, which put them in by itself); before that nothing goes in, except when Nova's own uninstall
/// took them out (`app.hooks_back`, or its backup from a Nova that did not note it), or `asked`: Nova just installed Claude Code at the user's click in Settings.
/// `app.hooks_set` is the `HOOKS_SET` last dealt with: when this Nova has more hooks, they are added once, but only
/// while some of Nova's hooks are still there. A settings file Nova cannot read is left alone.
pub fn auto_install(
    path: &Path,
    exe: &Path,
    backups: &Path,
    app: &mut settings::AppSettings,
    asked: bool,
) -> Result<Option<HooksDone>, String> {
    if app.hooks_auto && app.hooks_set >= HOOKS_SET {
        return Ok(None);
    }
    let p = plan(path, exe)?;
    let none = !p.installed && !p.partial;
    if none && !app.hooks_auto && !app.hooks_back && !asked {
        return Ok(None);
    }
    let removed = app.hooks_auto && none;
    let done = if p.installed || removed {
        None
    } else {
        Some(install(path, exe, backups)?)
    };
    app.hooks_auto = true;
    app.hooks_set = HOOKS_SET;
    app.hooks_back = false;
    Ok(done)
}

/// True when a Helm (this app until 2026-12-27) has its hooks in this file.
fn helm_hooks(path: &Path) -> Result<bool, String> {
    let (v, _) = read_settings(path)?;
    let events = v.get("hooks").and_then(Value::as_object);
    Ok(events.into_iter().flat_map(|m| m.values()).filter_map(Value::as_array).flatten().filter_map(|g| g.get("hooks")?.as_array()).flatten().any(|h| {
        h.get("command").and_then(Value::as_str).is_some_and(|c| {
            let c = c.trim_end().to_lowercase();
            (c.ends_with(HOOK_ARG) || c.ends_with(codexhooks::ARG)) && c.contains("helm.exe")
        })
    }))
}

/// Once: Nova shares Helm's settings, which say that the hooks were dealt with, but those hooks run `helm.exe` and
/// work only in Helm's windows. Where Helm's are in, Nova puts its own beside them; Helm's stay, for its uninstaller.
fn from_helm(claude: Option<&Path>, codex: Option<&Path>, app: &mut settings::AppSettings) -> Result<(), String> {
    if app.from_helm {
        return Ok(());
    }
    let (in_claude, in_codex) = (claude.map_or(Ok(false), helm_hooks)?, codex.map_or(Ok(false), helm_hooks)?);
    if in_claude {
        app.hooks_auto = false;
        app.hooks_back = true;
    }
    app.codex_hooks_back |= in_codex;
    app.from_helm = true;
    Ok(())
}

/// Auto-install runs in a release build (an installed Nova), or when an
/// end-to-end test asks for it. Never in a debug build otherwise: `cargo tauri
/// dev` shares Nova's settings and Claude Code's with the installed app and
/// would point every hook at the debug exe.
fn auto_allowed(sandbox: bool, debug: bool, asked: bool) -> bool {
    asked || (!sandbox && !debug)
}

/// At startup, on its own thread.
pub fn auto_install_at_start() {
    auto_install_here(false);
}

/// `auto_install` for this Nova (`asked`: the user just installed Claude Code from Settings), then the mods and Codex's
/// hooks. Skipped while there is neither Claude Code nor its folder, in debug builds, and in sandbox mode, unless
/// `NOVA_E2E_HOOKS_AUTO` is set.
pub fn auto_install_here(fresh: bool) {
    let asked = std::env::var_os("NOVA_E2E_HOOKS_AUTO").is_some();
    if !auto_allowed(e2e::active(), cfg!(debug_assertions), asked) {
        return;
    }
    if let Err(e) = settings::update(|app| from_helm(claude_settings().as_deref(), codexhooks::file().as_deref(), app)) {
        tracing::warn!(area = "agents", reason = e.as_str(), "hooks of the app's old name not looked at");
    }
    if let (Some(path), Ok(exe)) = (codexhooks::file(), std::env::current_exe())
        && let Err(e) = settings::update(|app| codexhooks::keep(&path, &exe, &backups_dir(), app))
    {
        tracing::warn!(area = "agents", reason = e.as_str(), "codex hooks not put back");
    }
    let (Some(path), Ok(exe)) = (claude_settings(), std::env::current_exe()) else {
        return;
    };
    // Claude Code makes its folder on its first run: installed but never opened, it gets one now, so its very first
    // session already has the hooks. In sandbox mode only the test's own folder counts.
    if let Some(dir) = path.parent().filter(|d| !d.is_dir())
        && (e2e::active() || !crate::aicli::claude_here() || std::fs::create_dir_all(dir).is_err())
    {
        return;
    }
    // Under the settings lock: a settings file that cannot be read stops it (it would read as
    // "never installed"), and what it notes is saved only when the install went through.
    match settings::update(|app| {
        // a Nova up to 0.19 did not note that its uninstall took them out, but it left a backup
        if !app.hooks_auto && !app.setup_seen && has_backup(&backups_dir()) {
            app.hooks_back = true;
        }
        auto_install(&path, &exe, &backups_dir(), app, fresh)
    }) {
        Ok(done) => {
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
    // the mods the user turned on (mods.rs): back after an uninstall, and as new as this Nova
    if let Some(home) = path.parent() {
        match settings::update(|app| crate::mods::keep(home, &backups_dir(), app)) {
            Ok(0) => {}
            Ok(n) => tracing::info!(area = "agents", mods = n, "mods updated"),
            Err(e) => tracing::warn!(area = "agents", reason = e.as_str(), "mods update failed"),
        }
    }
}

fn has_backup(dir: &Path) -> bool {
    std::fs::read_dir(dir).is_ok_and(|l| l.flatten().any(|e| e.file_name().to_string_lossy().starts_with(CLAUDE_BACKUP)))
}

/// True for `nova.exe --remove-hooks`.
pub fn wants_remove_hooks(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().nth(1).as_deref() == Some(REMOVE_ARG)
}

/// `nova.exe --remove-hooks`, run by the uninstaller before Nova's files go:
/// removes exactly Nova's hooks (after a backup), so Claude Code never runs a
/// program that is gone. Always exits 0, so it never stops an uninstall.
pub fn remove_hooks_main() -> Option<i32> {
    if !wants_remove_hooks(std::env::args()) {
        return None;
    }
    if let Some(path) = codexhooks::file() {
        let _ = settings::update(|app| {
            codexhooks::remove_with_nova(&path, &backups_dir(), app);
            Ok(())
        });
    }
    if let Some(path) = claude_settings() {
        // saved only when it changed (update writes a changed file only)
        let _ = settings::update(|app| {
            if let Some(home) = path.parent() {
                crate::mods::remove_with_nova(home, &backups_dir(), app);
            }
            Ok(remove_with_nova(&path, &backups_dir(), app))
        });
    }
    Some(0)
}

/// Takes the hooks out because Nova itself goes. That is no choice against the
/// hooks, so when they were in, `app` forgets that Nova put them in: the next
/// install (an update may uninstall first) adds them again. Hooks the user had
/// already taken out stay out. Returns whether `app` changed.
fn remove_with_nova(path: &Path, backups: &Path, app: &mut settings::AppSettings) -> bool {
    let had = read_settings(path)
        .is_ok_and(|(v, _)| EVENTS.iter().any(|ev| !ours_for(&v, ev).is_empty()));
    if uninstall(path, backups).is_err() || !had {
        return false;
    }
    app.hooks_auto = false;
    app.hooks_set = 0;
    app.hooks_back = true;
    true
}

pub fn uninstall(path: &Path, backups: &Path) -> Result<HooksDone, String> {
    let (v, exists) = read_settings(path)?;
    if !exists {
        return Ok(HooksDone { backup: None });
    }
    let backup = backup(path, backups)?;
    write_settings(path, &unmerge(v, &read_created(&created_file(backups))))?;
    let _ = std::fs::remove_file(created_file(backups));
    Ok(HooksDone { backup })
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_mode_is_read_from_the_users_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let own_mode = |p: &Path| own_mode(p, &dir.path().join("project"), |_| true);
        assert_eq!(own_mode(&path), "");
        for (text, is) in [
            (r#"{"permissions":{"defaultMode":"bypassPermissions","allow":["Bash(secret)"]}}"#, "bypassPermissions"),
            ("\u{feff}{\"permissions\":{\"defaultMode\":\"acceptEdits\"}}", "acceptEdits"),
            (r#"{"permissions":{"defaultMode":"manual"}}"#, "default"),
            (r#"{"permissions":{"defaultMode":7}}"#, ""),
            (r#"{"permissions":{"defaultMode":"my secret"}}"#, ""),
            (r#"{"permissions":[]}"#, ""),
            ("{}", ""),
            ("not json", ""),
        ] {
            std::fs::write(&path, text).unwrap();
            assert_eq!(own_mode(&path), is, "{text}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
    }

    #[test]
    fn a_projects_own_settings_win_over_the_users() {
        let dir = tempfile::tempdir().unwrap();
        let (user, top) = (dir.path().join("settings.json"), dir.path().join("project"));
        std::fs::create_dir_all(top.join(".claude")).unwrap();
        let mode = |m: &str| if m.is_empty() { "{}".into() } else { format!(r#"{{"permissions":{{"defaultMode":"{m}"}}}}"#) };
        for (local, shared, own, is) in [
            ("", "", "bypassPermissions", "bypassPermissions"),
            ("", "acceptEdits", "bypassPermissions", "acceptEdits"),
            ("plan", "acceptEdits", "bypassPermissions", "plan"),
            ("", "default", "", "default"),
            // Claude takes these two only from the user's own file
            ("bypassPermissions", "", "", ""),
            ("bypassPermissions", "auto", "acceptEdits", "acceptEdits"),
            ("auto", "plan", "bypassPermissions", "plan"),
            ("my secret", "", "acceptEdits", "acceptEdits"),
        ] {
            std::fs::write(top.join(".claude/settings.local.json"), mode(local)).unwrap();
            std::fs::write(top.join(".claude/settings.json"), mode(shared)).unwrap();
            std::fs::write(&user, mode(own)).unwrap();
            assert_eq!(own_mode(&user, &top, |_| true), is, "{local} {shared} {own}");
        }
        // a file that Git ignores is not in a builder's copy, so Claude does not see it there
        std::fs::write(top.join(".claude/settings.local.json"), mode("plan")).unwrap();
        std::fs::write(top.join(".claude/settings.json"), mode("acceptEdits")).unwrap();
        assert_eq!(own_mode(&user, &top, |f| f != ".claude/settings.local.json"), "acceptEdits");
        assert_eq!(own_mode(&user, &top, |_| false), "acceptEdits");
        std::fs::write(&user, mode("bypassPermissions")).unwrap();
        assert_eq!(own_mode(&user, &top, |_| false), "bypassPermissions");
    }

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
                ts: 5,
                agents: 0,
                jobs: 0,
                ended: 0,
                began: 5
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
    fn a_stop_counts_what_still_runs_and_keeps_no_text() {
        let stop = |tasks: Value| {
            let input = json!({ "hook_event_name": "Stop", "session_id": "s", "background_tasks": tasks });
            state_from_input("w1", &input.to_string(), 5).unwrap()
        };
        let s = stop(json!([
            { "id": "a", "type": "subagent", "status": "running", "agent_type": "Plan", "description": "secret" },
            { "id": "b", "type": "workflow", "status": "running", "name": "secret" },
            { "id": "c", "type": "shell", "status": "running", "command": "secret" },
            { "id": "d", "type": "monitor", "status": "running", "description": "secret" },
            { "id": "e", "type": "teammate", "status": "running", "description": "secret" }
        ]));
        assert_eq!((s.agents, s.jobs), (2, 2));
        assert!(!serde_json::to_string(&s).unwrap().contains("secret"));
        let s = stop(json!([]));
        assert_eq!((s.agents, s.jobs), (0, 0));
        // a file that an older Nova wrote has no counts
        let old = r#"{"id":"w1","event":"Stop","kind":"","session":"s","ts":5}"#;
        assert_eq!(serde_json::from_str::<HookState>(old).unwrap().with_own_times(), s);
    }

    #[test]
    fn a_later_event_keeps_when_the_last_turn_ended_and_began() {
        // Claude Code's events, and Codex's own two
        for (end, others) in [("Stop", ["Notification", "UserPromptSubmit"]), ("Stop", ["PermissionRequest", "UserPromptSubmit"]), ("Interrupt", ["UserPromptSubmit", "PermissionRequest"])] {
            let dir = tempfile::tempdir().unwrap();
            let t = now_ms() as u64;
            let at = |event: &str, ts: u64| {
                let s = state_from_input("w1", &json!({ "hook_event_name": event, "session_id": "s" }).to_string(), ts).unwrap();
                write_state(dir.path(), &next_state(dir.path(), s)).unwrap();
                let s = read_states(dir.path()).remove(0);
                (s.event == event && s.ts == ts, s.ended, s.began)
            };
            assert_eq!(at("UserPromptSubmit", t), (true, 0, t));
            assert_eq!(at(end, t + 1), (true, t + 1, t));
            for (i, e) in others.iter().enumerate() {
                let ts = t + 2 + i as u64;
                let (own, ended, began) = at(e, ts);
                assert!(own && ended == t + 1, "{end} {e}");
                if *e == "UserPromptSubmit" {
                    assert_eq!(began, ts);
                }
            }
        }
        // the file of an older Nova has only its event
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("w1.json"), r#"{"id":"w1","event":"Stop","kind":"","session":"s","ts":5}"#).unwrap();
        let s = state_from_input("w1", r#"{"hook_event_name":"Notification"}"#, 9).unwrap();
        assert_eq!(next_state(dir.path(), s).ended, 5);
    }

    #[test]
    fn a_session_start_gets_the_mockups_note_and_writes_no_state() {
        for ev in ["SessionStart", "SubagentStart"] {
            let input = json!({ "hook_event_name": ev, "source": "compact", "cwd": "C:/secret" });
            let input = input.to_string();
            let out: Value = serde_json::from_str(&note_for_input(&input).unwrap()).unwrap();
            let h = &out["hookSpecificOutput"];
            assert_eq!(h["hookEventName"], ev);
            let note = h["additionalContext"].as_str().unwrap();
            assert!(note.contains("mockups/") && note.contains("mocks/"));
            assert!(!out.to_string().contains("secret"));
            // Claude Code's limit for one note
            assert!(note.len() < 10_000);
            assert!(state_from_input("w-1", &input, 1).is_none());
        }
        // anything the other hooks print would reach Claude: they print nothing
        for ev in STATE_EVENTS.into_iter().chain(["PreToolUse"]) {
            let input = json!({ "hook_event_name": ev }).to_string();
            assert!(note_for_input(&input).is_none(), "{ev}");
        }
        assert!(note_for_input("not json").is_none());
        // what each installed event is for
        assert_eq!(EVENTS[..3], STATE_EVENTS);
        assert_eq!(EVENTS[3..5], NOTE_EVENTS);
        assert_eq!(EVENTS[5..], ["SubagentStop"]);
        assert!(note_for_input(r#"{"hook_event_name":"SubagentStop"}"#).is_none());
    }

    #[test]
    fn codex_events_say_that_it_asks_or_stopped() {
        let s = |e: &str| state_from_input("w1", &json!({"hook_event_name": e, "session_id": "s", "tool_input": "secret"}).to_string(), 5);
        assert_eq!(s("PermissionRequest").unwrap().kind, "permission");
        assert_eq!(s("Interrupt").unwrap().kind, "");
        assert!(!serde_json::to_string(&s("PermissionRequest")).unwrap().contains("secret"));
        assert!(s("PostToolUse").is_none());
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

    /// `path` as a Nova before the note events left it: only the state events.
    fn older_install(path: &Path, exe: &Path, bk: &Path) {
        install(path, exe, bk).unwrap();
        let (mut v, _) = read_settings(path).unwrap();
        for ev in &EVENTS[3..] {
            v["hooks"].as_object_mut().unwrap().remove(*ev);
        }
        write_settings(path, &v).unwrap();
    }

    fn older_app() -> crate::settings::AppSettings {
        crate::settings::AppSettings {
            hooks_auto: true,
            ..Default::default()
        }
    }

    #[test]
    fn an_update_adds_the_new_hooks_once() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        older_install(&path, exe, &bk);
        let mut app = older_app();
        assert_eq!(app.hooks_set, 0);
        assert!(
            auto_install(&path, exe, &bk, &mut app, false)
                .unwrap()
                .is_some()
        );
        assert_eq!(app.hooks_set, HOOKS_SET);
        let (v, _) = read_settings(&path).unwrap();
        for ev in EVENTS {
            assert_eq!(ours_for(&v, ev), vec![hook_command(exe)], "{ev}");
        }
        assert!(v.to_string().contains("echo mine"));
        // taken out later: they stay out
        uninstall(&path, &bk).unwrap();
        assert!(
            auto_install(&path, exe, &bk, &mut app, false)
                .unwrap()
                .is_none()
        );
        let p = plan(&path, exe).unwrap();
        assert!(!p.installed && !p.partial);
    }

    #[test]
    fn an_update_adds_nothing_after_an_uninstall() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let before = std::fs::read_to_string(&path).unwrap();
        let mut app = older_app();
        assert!(
            auto_install(&path, exe, &bk, &mut app, false)
                .unwrap()
                .is_none()
        );
        assert_eq!(app.hooks_set, HOOKS_SET);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
    }

    fn auto_setup(dir: &Path) -> (PathBuf, PathBuf, &'static Path) {
        let path = dir.join("settings.json");
        std::fs::write(
            &path,
            r#"{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "echo mine" } ] } ] } }"#,
        )
        .unwrap();
        (path, dir.join("backups"), Path::new(r"C:\Nova\nova.exe"))
    }

    #[test]
    fn auto_install_runs_only_in_release_builds_or_when_a_test_asks() {
        // a normal installed Nova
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
            ["nova.exe", "--remove-hooks"].map(String::from)
        ));
        assert!(!wants_remove_hooks(["nova.exe"].map(String::from)));
        assert!(!wants_remove_hooks(
            ["nova.exe", "--agent-hook"].map(String::from)
        ));
    }

    // The installer's default for an update runs the old uninstaller first.
    #[test]
    fn hooks_come_back_after_uninstall_and_install_of_nova() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let mut app = crate::settings::AppSettings::default();
        auto_install(&path, exe, &bk, &mut app, true).unwrap();
        assert!(remove_with_nova(&path, &bk, &mut app));
        assert!(!app.hooks_auto && !plan(&path, exe).unwrap().installed);
        auto_install(&path, exe, &bk, &mut app, false).unwrap();
        assert!(plan(&path, exe).unwrap().installed);
        // taken out in Settings first: Nova's own uninstall and install keep that
        uninstall(&path, &bk).unwrap();
        assert!(!remove_with_nova(&path, &bk, &mut app));
        assert!(app.hooks_auto);
        let again = auto_install(&path, exe, &bk, &mut app, false).unwrap();
        assert!(again.is_none() && !plan(&path, exe).unwrap().installed);
    }

    #[test]
    fn auto_install_puts_the_hooks_in_once() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let mut app = crate::settings::AppSettings::default();
        // a new Nova waits for the first-run setup
        assert!(auto_install(&path, exe, &bk, &mut app, false).unwrap().is_none());
        assert!(!app.hooks_auto && !plan(&path, exe).unwrap().installed);
        let done = auto_install(&path, exe, &bk, &mut app, true).unwrap();
        assert!(done.unwrap().backup.is_some());
        assert!(app.hooks_auto);
        assert!(plan(&path, exe).unwrap().installed);
        assert!(
            std::fs::read_to_string(&path)
                .unwrap()
                .contains("echo mine")
        );
        // already done: nothing more
        assert!(
            auto_install(&path, exe, &bk, &mut app, false)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn hooks_a_helm_put_in_bring_novas_beside_them_once() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let codex = dir.path().join("codex-hooks.json");
        let helm = |arg: &str| json!({"hooks": {"Stop": [{"hooks": [{"type": "command", "command": format!("\"C:/Users/me/AppData/Local/Helm/helm.exe\" {arg}")}]}]}});
        std::fs::write(&path, helm("--agent-hook").to_string()).unwrap();
        std::fs::write(&codex, helm("--codex-hook").to_string()).unwrap();
        let mut app = crate::settings::AppSettings { hooks_auto: true, hooks_set: HOOKS_SET, ..Default::default() };
        from_helm(Some(&path), Some(&codex), &mut app).unwrap();
        assert!(app.codex_hooks_back);
        assert!(auto_install(&path, exe, &bk, &mut app, false).unwrap().is_some());
        assert!(plan(&path, exe).unwrap().installed);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("helm.exe"), "Helm's own hook stays");
        // the user takes Nova's out: they stay out
        uninstall(&path, &bk).unwrap();
        from_helm(Some(&path), None, &mut app).unwrap();
        assert!(auto_install(&path, exe, &bk, &mut app, false).unwrap().is_none());
        assert!(std::fs::read_to_string(&path).unwrap().contains("helm.exe"));

        // no Helm, or a file that cannot be read: nothing changes
        let mut app = crate::settings::AppSettings { hooks_auto: true, hooks_set: HOOKS_SET, ..Default::default() };
        from_helm(Some(&dir.path().join("none.json")), None, &mut app).unwrap();
        assert!(app.hooks_auto && !app.hooks_back && !app.codex_hooks_back && app.from_helm);
        std::fs::write(&codex, "{ nope").unwrap();
        let mut app = crate::settings::AppSettings::default();
        assert!(from_helm(None, Some(&codex), &mut app).is_err() && !app.from_helm);
    }

    #[test]
    fn auto_install_respects_an_uninstall() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        let mut app = crate::settings::AppSettings::default();
        auto_install(&path, exe, &bk, &mut app, true).unwrap();
        uninstall(&path, &bk).unwrap();
        assert!(
            auto_install(&path, exe, &bk, &mut app, false)
                .unwrap()
                .is_none()
        );
        assert!(!plan(&path, exe).unwrap().installed);
    }

    #[test]
    fn auto_install_marks_hooks_already_there() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        install(&path, exe, &bk).unwrap();
        let before = std::fs::read_to_string(&path).unwrap();
        let mut app = crate::settings::AppSettings::default();
        assert!(
            auto_install(&path, exe, &bk, &mut app, false)
                .unwrap()
                .is_none()
        );
        assert!(app.hooks_auto);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
    }

    #[test]
    fn auto_install_leaves_a_broken_file_alone() {
        let dir = tempfile::tempdir().unwrap();
        let (path, bk, exe) = auto_setup(dir.path());
        std::fs::write(&path, "{not json").unwrap();
        let mut app = crate::settings::AppSettings::default();
        assert!(auto_install(&path, exe, &bk, &mut app, false).is_err());
        assert!(!app.hooks_auto);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{not json");
    }

    #[test]
    fn install_merges_and_uninstall_restores() {
        let dir = tempfile::tempdir().unwrap();
        let bk = dir.path().join("backups");
        let path = dir.path().join("settings.json");
        let exe = Path::new(r"C:\Users\me\AppData\Local\Nova\nova.exe");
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
            "\"C:/Users/me/AppData/Local/Nova/nova.exe\" --agent-hook"
        );
        let done = install(&path, exe, &bk).unwrap();
        let b = done.backup.unwrap();
        // the backup sits with Nova's data, never next to Claude Code's settings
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
                .contains("nova-backup")
        }));
    }

    // Hooks installed by a Nova somewhere else: the plan says so, Install points them here.
    #[test]
    fn another_nova_path_is_reported_and_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let bk = dir.path().join("backups");
        let path = dir.path().join("settings.json");
        let old = Path::new(r"D:\Old\Nova\nova.exe");
        let new = Path::new(r"C:\New\Nova\nova.exe");
        install(&path, old, &bk).unwrap();
        let p = plan(&path, new).unwrap();
        assert!(!p.installed);
        assert_eq!(
            p.other.as_deref(),
            Some("\"D:/Old/Nova/nova.exe\" --agent-hook")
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
        let exe = Path::new(r"C:\Nova\nova.exe");
        assert!(install(&path, exe, &bk).unwrap().backup.is_none());
        assert!(plan(&path, exe).unwrap().installed);
        uninstall(&path, &bk).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v, json!({ "hooks": {} }));
    }

    // What the user had empty stays empty (an empty "Stop": [] list too); only
    // what Nova emptied and created goes.
    #[test]
    fn uninstall_leaves_the_users_empty_lists_and_groups_alone() {
        let cmd = "\"C:/Nova/nova.exe\" --agent-hook";
        let had = json!({ "hooks": { "Stop": [], "Notification": [ { "hooks": [] } ] } });
        let (merged, created) = merge(had.clone(), cmd).unwrap();
        assert_eq!(
            created,
            [
                "UserPromptSubmit",
                "SessionStart",
                "SubagentStart",
                "SubagentStop"
            ]
        );
        assert_eq!(unmerge(merged, &created), had);
        let empty = json!({ "hooks": {} });
        let (m, c) = merge(empty.clone(), cmd).unwrap();
        assert_eq!(unmerge(m, &c), empty);
    }

    // Several Nova entries in one event (old installs, other paths): one is
    // left, pointing at this Nova; Uninstall removes them all.
    #[test]
    fn every_nova_entry_is_repointed_or_removed() {
        let old = "\"D:/Old/nova.exe\" --agent-hook";
        let older = "\"E:/Older/Nova/nova.exe\" --agent-hook";
        let had = json!({ "hooks": { "Stop": [
            { "hooks": [ { "type": "command", "command": old } ] },
            { "hooks": [ { "type": "command", "command": "echo mine" }, { "type": "command", "command": older } ] }
        ] } });
        let cmd = "\"C:/Nova/nova.exe\" --agent-hook";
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
        install(&path, Path::new(r"C:\Nova\nova.exe"), &bk).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(v["model"], "opus");
        // a link (needs Developer Mode or admin on Windows; skipped without)
        let real = dir.path().join("real.json");
        std::fs::write(&real, "{}").unwrap();
        let link = dir.path().join("link.json");
        if std::os::windows::fs::symlink_file(&real, &link).is_ok() {
            install(&link, Path::new(r"C:\Nova\nova.exe"), &bk).unwrap();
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
        assert!(install(&path, Path::new("C:/h/nova.exe"), &dir.path().join("b")).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
    }
}
