//! Claude Code's status line in Helm's own row (Tauri only).
//!
//! Claude Code gives the model, the context and the account's limits only to
//! its status line command. A Claude window that Helm opens starts with
//! `claude --settings <agents dir>\settings\window.json`; that file holds one
//! setting, a status line command that is this Helm (`--status-line`). The
//! user's own Claude Code settings are never changed, and Claude Code outside
//! these windows keeps its own status line.
//!
//! - **Status line mode** reads the session's JSON from stdin, writes the few
//!   numbers the row shows to `<agents dir>\<id>.status`, and prints nothing,
//!   so Claude Code shows no status line. It keeps the model, the context,
//!   the limits, the cache time and the effort level (one of `EFFORTS`, else
//!   nothing). It never keeps a path, the transcript's place or the cost.
//! - **The user's own command** still runs, with the same input, the way
//!   Claude Code would run it: it may do more than draw (save the limits for
//!   another program). Its output goes nowhere. It ends with this process
//!   (Claude Code stops a status line that is out of date), and after
//!   `USER_TIMEOUT` at the latest.

use std::io::{Read, Write};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

use crate::{agents, claude, job};

/// The argument that starts status line mode.
pub const ARG: &str = "--status-line";
/// Most of the input read (Claude Code sends a few kilobytes).
const STDIN_CAP: u64 = 1024 * 1024;
/// The longest the user's own status line command may run.
const USER_TIMEOUT: Duration = Duration::from_secs(10);
/// Status files older than this are removed when the folder is read.
const STALE_MS: u64 = 2 * 24 * 3600 * 1000;

/// The effort levels Helm keeps (exact, lower case); any other word is dropped.
pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

/// One of the account's limits: how much is used (0 to 100), and when it
/// starts over (Unix seconds).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Limit {
    pub pct: f64,
    pub at: u64,
}

/// What Helm keeps from one status line call.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Status {
    pub id: String,
    pub ts: u64,
    pub model: String,
    /// Tokens in the context, the context's size, and how full it is (0 to 100).
    pub used: u64,
    pub size: u64,
    pub pct: f64,
    /// When the prompt cache goes cold (Unix seconds), while it is warm.
    #[serde(default)]
    pub cache: Option<u64>,
    /// The 5-hour and the 7-day limit, when Claude Code knows them.
    pub five: Option<Limit>,
    pub seven: Option<Limit>,
    /// The effort level, one of `EFFORTS`, when Claude Code gives it.
    #[serde(default)]
    pub effort: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn limit(v: Option<&Value>) -> Option<Limit> {
    let v = v?;
    Some(Limit {
        pct: v.get("used_percentage")?.as_f64()?.clamp(0.0, 100.0),
        at: v.get("resets_at").and_then(Value::as_u64).unwrap_or(0),
    })
}

/// The row's numbers from Claude Code's input, or `None` when it is not a
/// status line's.
pub fn status_from_input(id: &str, input: &str, ts: u64) -> Option<Status> {
    let v: Value = serde_json::from_str(input).ok()?;
    let model: String = v
        .get("model")?
        .get("display_name")?
        .as_str()?
        .chars()
        .filter(|c| !c.is_control())
        .take(40)
        .collect();
    let ctx = v.get("context_window");
    let num = |k: &str| ctx.and_then(|c| c.get(k)).and_then(Value::as_u64);
    let used = num("total_input_tokens").unwrap_or(0);
    let size = num("context_window_size").unwrap_or(0);
    let pct = ctx
        .and_then(|c| c.get("used_percentage"))
        .and_then(Value::as_f64)
        .unwrap_or(if size == 0 {
            0.0
        } else {
            used as f64 / size as f64 * 100.0
        })
        .clamp(0.0, 100.0);
    let limits = v.get("rate_limits");
    Some(Status {
        id: id.to_string(),
        ts,
        model,
        used,
        size,
        pct,
        cache: v
            .get("prompt_cache")
            .filter(|c| c.get("warm").and_then(Value::as_bool) == Some(true))
            .and_then(|c| c.get("expires_at"))
            .and_then(Value::as_u64),
        five: limit(limits.and_then(|l| l.get("five_hour"))),
        seven: limit(limits.and_then(|l| l.get("seven_day"))),
        effort: v
            .get("effort")
            .and_then(|e| e.get("level"))
            .and_then(Value::as_str)
            .filter(|l| EFFORTS.contains(l))
            .map(str::to_string),
    })
}

fn status_file(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.status"))
}

/// Writes `text` to `file` through a side file of this process, so a reader
/// never sees half of it (several windows may write at once).
pub fn write_whole(file: &Path, text: &str) -> Result<(), String> {
    if let Some(d) = file.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = file.with_extension(format!("tmp{}", std::process::id()));
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

/// Writes `s` to `<dir>\<id>.status`.
pub fn write_status(dir: &Path, s: &Status) -> Result<(), String> {
    let text = serde_json::to_string(s).map_err(|e| e.to_string())?;
    write_whole(&status_file(dir, &s.id), &text)
}

/// Every status file in `dir` (stale ones are removed). Unreadable files are skipped.
pub fn read_all(dir: &Path) -> Vec<Status> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let now = now_ms();
    let mut out = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("status")
            || e.metadata().is_ok_and(|m| m.len() > 64 * 1024)
        {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&p) else {
            continue;
        };
        match serde_json::from_str::<Status>(&text) {
            Ok(s) if now.saturating_sub(s.ts) > STALE_MS => {
                let _ = std::fs::remove_file(&p);
            }
            Ok(s) if agents::valid_id(&s.id) => out.push(s),
            _ => {}
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

/// Removes a window's status file (its window closed).
pub fn forget(dir: &Path, id: &str) {
    if agents::valid_id(id) {
        let _ = std::fs::remove_file(status_file(dir, id));
    }
}

/// `settings`' own status line command, if it has one. Never Helm's, so Helm
/// cannot end up running itself.
fn user_command(settings: &Value) -> Option<String> {
    let s = settings.get("statusLine")?;
    if s.get("type").and_then(Value::as_str) != Some("command") {
        return None;
    }
    let cmd = s.get("command")?.as_str()?.trim();
    (!cmd.is_empty() && !cmd.contains(ARG)).then(|| cmd.to_string())
}

/// Claude Code's user settings (in sandbox mode the sandbox's).
fn user_settings() -> Option<Value> {
    let text = std::fs::read_to_string(claude::home()?.join("settings.json")).ok()?;
    serde_json::from_str(text.strip_prefix('\u{feff}').unwrap_or(&text)).ok()
}

/// What a Claude window of Helm starts with, for this Helm's `exe`. The user's
/// `refreshInterval` stays, so their own command runs as often as before.
fn window_settings(exe: &Path, user: Option<&Value>) -> Value {
    let cmd = format!("\"{}\" {ARG}", exe.to_string_lossy().replace('\\', "/"));
    let mut line = json!({ "type": "command", "command": cmd });
    if let Some(n) = user
        .and_then(|u| u.get("statusLine"))
        .and_then(|s| s.get("refreshInterval"))
        .filter(|n| n.is_number())
    {
        line["refreshInterval"] = n.clone();
    }
    /* voice dictation on, in tap mode, for Helm's mic button: Space on an empty prompt starts and stops it.
       Only this window's settings; the user's own voice choices (auto submit) stay. */
    let mut voice = user
        .and_then(|u| u.get("voice"))
        .filter(|v| v.is_object())
        .cloned()
        .unwrap_or_else(|| json!({}));
    voice["enabled"] = json!(true);
    voice["mode"] = json!("tap");
    json!({ "statusLine": line, "voice": voice, "hooks": guard_hooks(exe) })
}

/// The team's guard (team_guard.rs): before each shell command, only a builder's or reviewer's window denies a commit
/// or a push; every other window passes it. This window's file only, never the user's own hooks.
fn guard_hooks(exe: &Path) -> Value {
    let guard = format!("\"{}\" {}", exe.to_string_lossy().replace('\\', "/"), crate::team_guard::ARG);
    json!({ "PreToolUse": [ { "matcher": "Bash|PowerShell", "hooks": [ { "type": "command", "command": guard } ] } ] })
}

/// Writes `<dir>\settings\window.json` for this Helm and returns its path, and
/// beside it `window-light.json`: the same with Claude Code's light theme, for a
/// light terminal (the page picks, `slCmd`). The user's own theme stays theirs.
/// `window-team.json` has only the team's guard, for a team's window when the
/// status row is off.
pub fn write_window_settings(dir: &Path, exe: &Path) -> Result<PathBuf, String> {
    let file = dir.join("settings").join("window.json");
    let mut v = window_settings(exe, user_settings().as_ref());
    write_whole(&file, &v.to_string())?;
    v["theme"] = json!("light");
    write_whole(&file.with_file_name("window-light.json"), &v.to_string())?;
    let team = json!({ "hooks": guard_hooks(exe) });
    write_whole(&file.with_file_name("window-team.json"), &team.to_string())?;
    Ok(file)
}

/// Git Bash, which Claude Code runs commands with when it is there.
fn git_bash() -> Option<PathBuf> {
    let var = |k: &str| {
        std::env::var_os(k)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    let mut at: Vec<PathBuf> = var("CLAUDE_CODE_GIT_BASH_PATH").into_iter().collect();
    at.extend(var("ProgramFiles").map(|p| p.join(r"Git\bin\bash.exe")));
    at.extend(var("LOCALAPPDATA").map(|p| p.join(r"Programs\Git\bin\bash.exe")));
    for d in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()) {
        if d.join("git.exe").is_file()
            && let Some(git) = d.parent()
        {
            at.push(git.join(r"bin\bash.exe"));
        }
    }
    at.into_iter().find(|p| p.is_file())
}

/// Runs the user's own command with `input`, without a console window, and
/// waits for it (at most `timeout`; then it and what it started end).
fn run_quietly(cmd: &str, input: &str, timeout: Duration) -> Result<(), String> {
    let mut c = match git_bash() {
        Some(bash) => {
            let mut c = Command::new(bash);
            c.args(["-c", cmd]);
            c
        }
        None => {
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", cmd]);
            c
        }
    };
    let mut child = c
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW.0)
        .spawn()
        .map_err(|e| e.to_string())?;
    let _ = job::global().assign(child.as_raw_handle());
    if let Some(mut pipe) = child.stdin.take() {
        let text = input.to_string();
        // On its own thread: a command that never reads must not hold us up.
        std::thread::spawn(move || {
            let _ = pipe.write_all(text.as_bytes());
        });
    }
    let until = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return Ok(()),
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(15)),
            // Still running: it ends with the job when this process does.
            Ok(None) => return Err("timed out".into()),
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Status line mode: `Some(exit code)` when Claude Code started Helm for its
/// status line (the caller exits with it), `None` for a normal launch. It
/// prints nothing and always exits 0.
pub fn main() -> Option<i32> {
    if std::env::args().nth(1).as_deref() != Some(ARG) {
        return None;
    }
    let mut input = String::new();
    let _ = std::io::stdin().take(STDIN_CAP).read_to_string(&mut input);
    if let (Ok(id), Some(dir)) = (
        std::env::var(agents::ENV_ID),
        std::env::var_os(agents::ENV_DIR),
    ) && agents::valid_id(&id)
        && !dir.is_empty()
        && let Some(s) = status_from_input(&id, &input, now_ms())
    {
        let _ = write_status(Path::new(&dir), &s);
    }
    if let Some(cmd) = user_settings().as_ref().and_then(user_command) {
        let _ = run_quietly(&cmd, &input, USER_TIMEOUT);
    }
    Some(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const INPUT: &str = r#"{
        "session_id": "s", "transcript_path": "C:/secret/t.jsonl", "cwd": "C:/secret",
        "model": { "id": "claude-opus-5-5", "display_name": "Opus 5.5" },
        "cost": { "total_cost_usd": 12.5 },
        "effort": { "level": "high" },
        "prompt_cache": { "warm": true, "ttl": "1h", "expires_at": 1796030000, "hit_ratio": 0.9 },
        "context_window": { "total_input_tokens": 120000, "context_window_size": 1000000, "used_percentage": 12 },
        "rate_limits": { "five_hour": { "used_percentage": 2.5, "resets_at": 1796040000 },
                         "seven_day": { "used_percentage": 170, "resets_at": 1796518800 } }
    }"#;

    #[test]
    fn only_the_rows_numbers_are_kept() {
        let s = status_from_input("w-1", INPUT, 5).unwrap();
        assert_eq!(
            (s.model.as_str(), s.used, s.size),
            ("Opus 5.5", 120_000, 1_000_000)
        );
        assert_eq!((s.pct, s.ts), (12.0, 5));
        assert_eq!(
            s.five,
            Some(Limit {
                pct: 2.5,
                at: 1_796_040_000
            })
        );
        assert_eq!(s.seven.as_ref().unwrap().pct, 100.0);
        assert_eq!(s.cache, Some(1_796_030_000));
        assert_eq!(s.effort.as_deref(), Some("high"));
        // a cold cache has no time left
        let cold = INPUT.replace("\"warm\": true", "\"warm\": false");
        assert_eq!(status_from_input("w", &cold, 1).unwrap().cache, None);
        let text = serde_json::to_string(&s).unwrap();
        assert!(!text.contains("secret") && !text.contains("12.5") && !text.contains("cost"));
    }

    #[test]
    fn effort_is_one_of_five_words() {
        let with = |e: &str| {
            let input = format!(r#"{{"model":{{"display_name":"X"}}{e}}}"#);
            status_from_input("w", &input, 1).unwrap().effort
        };
        assert_eq!(
            with(r#","effort":{"level":"xhigh"}"#).as_deref(),
            Some("xhigh")
        );
        for bad in [
            r#","effort":{"level":"High"}"#,
            r#","effort":{"level":"ultra"}"#,
            r#","effort":{"level":"hi\u001bgh"}"#,
            r#","effort":{"level":3}"#,
            "",
        ] {
            assert_eq!(with(bad), None, "{bad}");
        }
    }

    #[test]
    fn an_older_status_file_reads_without_effort() {
        let s = status_from_input("w", INPUT, 5).unwrap();
        let mut v = serde_json::to_value(&s).unwrap();
        v.as_object_mut().unwrap().remove("effort");
        let old: Status = serde_json::from_value(v).unwrap();
        assert_eq!(old.effort, None);
    }

    // A new session: no limits, and null for what is not known yet.
    #[test]
    fn a_new_session_has_no_limits_and_an_empty_context() {
        let s = status_from_input(
            "w",
            r#"{"model":{"display_name":"Fable\u001b 5.2"},"context_window":{"total_input_tokens":0,"context_window_size":200000,"used_percentage":null}}"#,
            1,
        )
        .unwrap();
        assert_eq!(
            (s.model.as_str(), s.pct, s.size),
            ("Fable 5.2", 0.0, 200_000)
        );
        assert!(s.five.is_none() && s.seven.is_none() && s.cache.is_none());
        // no percentage: counted from the tokens
        let s = status_from_input(
            "w",
            r#"{"model":{"display_name":"X"},"context_window":{"total_input_tokens":50,"context_window_size":200}}"#,
            1,
        )
        .unwrap();
        assert_eq!(s.pct, 25.0);
        assert!(status_from_input("w", "{}", 1).is_none());
        assert!(status_from_input("w", "not json", 1).is_none());
    }

    #[test]
    fn status_files_roundtrip_go_stale_and_are_no_hook_states() {
        let dir = tempfile::tempdir().unwrap();
        let s = status_from_input("abc", INPUT, now_ms()).unwrap();
        write_status(dir.path(), &s).unwrap();
        let old = Status {
            id: "old".into(),
            ts: 1,
            ..s.clone()
        };
        write_status(dir.path(), &old).unwrap();
        std::fs::write(dir.path().join("bad.status"), "{").unwrap();
        assert!(agents::read_states(dir.path()).is_empty());
        assert_eq!(read_all(dir.path()), vec![s]);
        assert!(!dir.path().join("old.status").exists());
        forget(dir.path(), "abc");
        assert!(read_all(dir.path()).is_empty());
    }

    #[test]
    fn the_users_command_is_found_but_never_helms_own() {
        let with = |cmd: &str| json!({ "statusLine": { "type": "command", "command": cmd } });
        assert_eq!(
            user_command(&with(" node x.js ")).as_deref(),
            Some("node x.js")
        );
        assert_eq!(
            user_command(&with("\"C:/Helm/helm.exe\" --status-line")),
            None
        );
        assert_eq!(user_command(&with("  ")), None);
        assert_eq!(user_command(&json!({})), None);
    }

    #[test]
    fn a_window_gets_helms_status_line_and_the_users_refresh() {
        let exe = Path::new(r"C:\Users\me\AppData\Local\Helm\helm.exe");
        let v = window_settings(exe, None);
        let want = "\"C:/Users/me/AppData/Local/Helm/helm.exe\" --status-line";
        assert_eq!(
            v,
            json!({
                "statusLine": { "type": "command", "command": want },
                "voice": { "enabled": true, "mode": "tap" },
                "hooks": { "PreToolUse": [ { "matcher": "Bash|PowerShell", "hooks": [ { "type": "command",
                    "command": "\"C:/Users/me/AppData/Local/Helm/helm.exe\" --team-guard" } ] } ] }
            })
        );
        let mine = json!({ "voice": { "enabled": false, "mode": "hold", "autoSubmit": true } });
        assert_eq!(
            window_settings(exe, Some(&mine))["voice"],
            json!({ "enabled": true, "mode": "tap", "autoSubmit": true })
        );
        let user = json!({ "statusLine": { "command": "x", "refreshInterval": 30 } });
        assert_eq!(
            window_settings(exe, Some(&user))["statusLine"]["refreshInterval"],
            30
        );
    }

    #[test]
    fn a_light_terminal_gets_its_own_settings_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = write_window_settings(dir.path(), Path::new(r"C:\Helm\helm.exe")).unwrap();
        let read = |p: &Path| -> Value {
            serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
        };
        let (dark, mut light) = (read(&file), read(&file.with_file_name("window-light.json")));
        assert_eq!(light["theme"], "light");
        assert!(dark.get("theme").is_none());
        light.as_object_mut().unwrap().remove("theme");
        assert_eq!(light, dark);
    }

    #[test]
    fn a_teams_window_without_the_status_row_gets_the_guard_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let file = write_window_settings(dir.path(), Path::new(r"C:\Helm\helm.exe")).unwrap();
        let read = |p: &Path| -> Value { serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap() };
        let team = read(&file.with_file_name("window-team.json"));
        assert_eq!(team, json!({ "hooks": read(&file)["hooks"] }));
        assert_eq!(team["hooks"]["PreToolUse"][0]["hooks"][0]["command"], "\"C:/Helm/helm.exe\" --team-guard");
    }

    #[test]
    fn the_users_command_gets_the_input_and_cannot_hang() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("got.txt");
        let to = out.to_string_lossy().replace('\\', "/");
        let (copy, hang) = if git_bash().is_some() {
            (format!("cat > \"{to}\""), "sleep 30")
        } else {
            (
                format!("$input | Set-Content -NoNewline '{to}'"),
                "Start-Sleep 30",
            )
        };
        run_quietly(&copy, "{\"a\":1}", Duration::from_secs(20)).unwrap();
        assert_eq!(std::fs::read_to_string(&out).unwrap().trim(), "{\"a\":1}");
        let t0 = Instant::now();
        assert!(run_quietly(hang, "", Duration::from_millis(300)).is_err());
        assert!(t0.elapsed() < Duration::from_secs(5));
    }
}
