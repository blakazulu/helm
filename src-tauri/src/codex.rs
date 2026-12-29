//! Codex's own limits, for the usage pill in the top bar. Codex writes each reading into its session files
//! (`sessions\<year>\<month>\<day>\rollout-*.jsonl`, a `token_count` event with `rate_limits`). Only the numbers are
//! kept: nothing else in those files leaves this module, and none of it is logged.
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use serde::Serialize;
use serde_json::Value;

use crate::e2e;
use crate::remote::parse_time;
use crate::statusline::Limit;

/// The newest session files looked at, and how much of each one's end is read.
const FILES: usize = 6;
const TAIL: u64 = 1024 * 1024;

/// The newest reading. `ts` is Codex's own time (RFC 3339, UTC).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Limits {
    pub ts: String,
    pub five: Option<Limit>,
    pub seven: Option<Limit>,
}

/// Codex's folder: `CODEX_HOME` when set, else `%USERPROFILE%\.codex`. In sandbox mode never the user's.
pub(crate) fn home() -> Option<PathBuf> {
    if let Some(sb) = e2e::sandbox() {
        return Some(sb.root().join(".codex"));
    }
    if let Some(dir) = std::env::var_os("CODEX_HOME").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .filter(|v| !v.is_empty())
        .map(|h| PathBuf::from(h).join(".codex"))
}

fn limits_from_line(line: &str) -> Option<Limits> {
    if !line.contains("\"rate_limits\"") {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    let p = v.get("payload")?;
    if p.get("type")?.as_str()? != "token_count" {
        return None;
    }
    let r = p.get("rate_limits")?;
    // a limit of one model only has another id
    if r.get("limit_id").and_then(Value::as_str).is_some_and(|id| id != "codex") {
        return None;
    }
    let ts = v.get("timestamp")?.as_str()?;
    if ts.len() > 40 || !ts.ends_with('Z') || !ts.is_ascii() {
        return None;
    }
    let mut out = Limits { ts: ts.into(), five: None, seven: None };
    for w in ["primary", "secondary"].iter().filter_map(|k| r.get(k)) {
        let Some(pct) = w.get("used_percent").and_then(Value::as_f64) else {
            continue;
        };
        let l = Limit {
            pct: pct.clamp(0.0, 100.0),
            at: w.get("resets_at").and_then(Value::as_u64).unwrap_or(0),
        };
        // which one it is goes by its length: a plan can have the weekly one alone
        match w.get("window_minutes").and_then(Value::as_u64) {
            Some(240..=360) => out.five = Some(l),
            Some(9000..=11000) => out.seven = Some(l),
            _ => {}
        }
    }
    (out.five.is_some() || out.seven.is_some()).then_some(out)
}

/// The last reading in the end of a session file.
fn last_in(path: &Path) -> Option<Limits> {
    let mut f = File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    f.seek(SeekFrom::Start(len.saturating_sub(TAIL))).ok()?;
    let mut buf = Vec::new();
    f.take(TAIL).read_to_end(&mut buf).ok()?;
    String::from_utf8_lossy(&buf).lines().rev().find_map(limits_from_line)
}

pub(crate) type Found = (PathBuf, SystemTime, u64);

/// Every session file with its time and size, newest first (a resumed session keeps its old day's folder).
pub(crate) fn session_files(home: &Path) -> Vec<Found> {
    fn walk(dir: &Path, deep: usize, out: &mut Vec<Found>) {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let Ok(t) = e.file_type() else { continue };
            if t.is_dir() && deep > 0 {
                walk(&e.path(), deep - 1, out);
            } else if t.is_file()
                && e.path().extension().is_some_and(|x| x == "jsonl")
                && let Ok(m) = e.metadata()
                && let Ok(at) = m.modified()
            {
                out.push((e.path(), at, m.len()));
            }
        }
    }
    let mut out = Vec::new();
    walk(&home.join("sessions"), 3, &mut out);
    out.sort_by_key(|f| std::cmp::Reverse(f.1));
    out
}

/// A session's first line carries its id and folder, after long instructions.
const HEAD: u64 = 512 * 1024;

/// A folder as Codex and Nova both may write it, to compare.
fn folder(p: &str) -> String {
    p.trim_start_matches(r"\\?\").replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// What a session file's first line says about the session.
pub(crate) fn meta(path: &Path) -> Option<Value> {
    let mut line = String::new();
    BufReader::new(File::open(path).ok()?.take(HEAD)).read_line(&mut line).ok()?;
    let mut v: Value = serde_json::from_str(&line).ok()?;
    (v.get("type").and_then(Value::as_str) == Some("session_meta")).then(|| v.get_mut("payload").map(Value::take))?
}

/// The id in a session file's first line, if it is a terminal session started in `cwd` at or after `since`.
fn session_in(path: &Path, cwd: &str, since: i64) -> Option<String> {
    let p = meta(path)?;
    let s = |k: &str| p.get(k).and_then(Value::as_str);
    let id = s("id").filter(|i| i.len() == 36 && i.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))?;
    // through Nova's port (codexauto.rs) the terminal's own sessions are named differently
    let terminal = s("source") == Some("cli") || s("originator") == Some("codex-tui");
    (terminal && folder(s("cwd")?) == folder(cwd) && parse_time(s("timestamp")?) >= since)
        .then(|| id.to_string())
}

fn session_of(files: &[Found], cwd: &str, since: i64, taken: &[String]) -> Option<String> {
    let from = SystemTime::UNIX_EPOCH + Duration::from_millis(since.max(0) as u64);
    let mut ids = files
        .iter()
        .filter(|f| f.1 >= from)
        .filter_map(|f| session_in(&f.0, cwd, since))
        .filter(|id| !taken.contains(id));
    // two that fit: nobody can say which is this window's
    ids.next().filter(|_| ids.next().is_none())
}

/// The session a Codex window started, by its folder and start time; `None` unless exactly one fits.
pub fn session(cwd: &str, since: i64, taken: &[String]) -> Option<String> {
    session_of(&session_files(&home()?), cwd, since, taken)
}

fn limits_of(files: &[Found]) -> Option<Limits> {
    files.iter().filter_map(|f| last_in(&f.0)).max_by(|a, b| a.ts.cmp(&b.ts))
}

static CACHE: Mutex<Option<(Vec<Found>, Option<Limits>)>> = Mutex::new(None);

/// The newest reading, or `None` without Codex. The files are read again only when one of them changed.
pub fn limits() -> Option<Limits> {
    let mut files = session_files(&home()?);
    files.truncate(FILES);
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((was, l)) = c.as_ref()
        && *was == files
    {
        return l.clone();
    }
    let l = limits_of(&files);
    *c = Some((files, l.clone()));
    l
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(ts: &str, id: &str, primary: &str, secondary: &str) -> String {
        format!(
            r#"{{"timestamp":"{ts}","type":"event_msg","payload":{{"type":"token_count","info":null,"rate_limits":{{"limit_id":{id},"primary":{primary},"secondary":{secondary},"plan_type":"plus"}}}}}}"#
        )
    }
    fn w(pct: f64, min: u64, at: u64) -> String {
        format!(r#"{{"used_percent":{pct},"window_minutes":{min},"resets_at":{at}}}"#)
    }

    #[test]
    fn both_limits_by_their_length() {
        let l = limits_from_line(&line("2026-12-14T21:16:06.400Z", "\"codex\"", &w(38.0, 300, 7), &w(12.5, 10080, 9)));
        let l = l.expect("a reading");
        assert_eq!(l.five, Some(Limit { pct: 38.0, at: 7 }));
        assert_eq!(l.seven, Some(Limit { pct: 12.5, at: 9 }));
        // the weekly one alone, sent first
        let l = limits_from_line(&line("2026-12-14T21:16:06Z", "null", &w(140.0, 10079, 9), "null")).expect("a reading");
        assert_eq!((l.five, l.seven), (None, Some(Limit { pct: 100.0, at: 9 })));
    }

    #[test]
    fn other_lines_are_no_reading() {
        assert_eq!(limits_from_line(&line("2026-12-14T21:16:06Z", "\"codex_other\"", &w(1.0, 300, 7), "null")), None);
        assert_eq!(limits_from_line(&line("2026-12-14T21:16:06Z", "\"codex\"", "null", "null")), None);
        assert_eq!(limits_from_line(r#"{"timestamp":"x","payload":{"type":"message","text":"\"rate_limits\""}}"#), None);
        assert_eq!(limits_from_line("\"rate_limits\" cut off"), None);
    }

    #[test]
    fn the_newest_reading_of_all_sessions_wins() {
        let home = std::env::temp_dir().join(format!("nova-codex-{}", std::process::id()));
        let day = home.join("sessions").join("2026").join("12").join("14");
        std::fs::create_dir_all(&day).unwrap();
        let old = line("2026-12-14T10:00:00Z", "\"codex\"", &w(1.0, 300, 7), "null");
        let new = line("2026-12-14T12:00:00Z", "\"codex\"", &w(2.0, 300, 7), "null");
        std::fs::write(day.join("rollout-a.jsonl"), format!("{old}\n{new}\n{{\"type\":\"x\"}}\n")).unwrap();
        std::fs::write(day.join("rollout-b.jsonl"), format!("{old}\n")).unwrap();
        std::fs::write(day.join("rollout-c.jsonl.zst"), "packed").unwrap();
        let files = session_files(&home);
        let got = limits_of(&files);
        std::fs::remove_dir_all(&home).unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(got.and_then(|l| l.five).map(|f| f.pct), Some(2.0));
    }

    #[test]
    fn a_window_finds_its_own_session_or_none() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join(r"sessions\2026\12\24");
        std::fs::create_dir_all(&dir).unwrap();
        let id = |n: u8| format!("0000000{n}-0000-7000-8000-000000000000");
        let put = |n: u8, cwd: &str, ts: &str, source: &str| {
            let v = serde_json::json!({"timestamp": ts, "type": "session_meta",
                "payload": {"id": id(n), "cwd": cwd, "timestamp": ts, "source": source}});
            std::fs::write(dir.join(format!("rollout-{n}.jsonl")), format!("{v}\n{{}}\n")).unwrap();
        };
        let at = |cwd: &str, taken: &[String]| {
            session_of(&session_files(t.path()), cwd, parse_time("2026-12-20T10:00:00Z"), taken)
        };
        put(1, r"C:\Code\a", "2026-12-20T09:00:00.000Z", "cli"); // before the window
        put(2, r"C:\Code\b", "2026-12-20T10:01:00.000Z", "cli"); // another folder
        put(3, r"C:\Code\a", "2026-12-20T10:01:00.000Z", "vscode"); // not a terminal's
        assert_eq!(at(r"C:\Code\a", &[]), None);
        put(4, r"C:\Code\a", "2026-12-20T10:01:00.000Z", "cli");
        assert_eq!(at("c:/code/a/", &[]), Some(id(4)));
        put(5, r"C:\Code\a", "2026-12-20T10:02:00.000Z", "cli");
        assert_eq!(at(r"C:\Code\a", &[]), None);
        assert_eq!(at(r"C:\Code\a", &[id(4)]), Some(id(5)));
        // a terminal that runs through Nova's port
        let v = serde_json::json!({"type": "session_meta", "payload": {"id": id(6), "cwd": r"C:\Code\c",
            "timestamp": "2026-12-20T10:01:00.000Z", "source": "vscode", "originator": "codex-tui"}});
        std::fs::write(dir.join("rollout-6.jsonl"), format!("{v}\n")).unwrap();
        assert_eq!(at(r"C:\Code\c", &[]), Some(id(6)));
    }
}
