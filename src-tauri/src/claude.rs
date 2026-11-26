//! Recent Claude Code sessions, for the sidebar's Claude popover.
//!
//! Claude Code keeps one JSON-lines file per session in
//! `%USERPROFILE%\.claude\projects\<project>\<session id>.jsonl`. This reads
//! the newest ones (by modification time) and returns, for each: its id (the
//! file name), the folder it ran in (`cwd`), its first real prompt, how many
//! user and assistant messages it holds, and when it last changed. Recent
//! folders are the distinct `cwd`s, newest first.
//!
//! Cheap on purpose: at most [`MAX_FILES`] files are read, only their first
//! [`HEAD_LINES`] lines are parsed as JSON, counting reads on (a substring test
//! per line) up to [`COUNT_BYTES`] per file, and the whole read stops at
//! [`TIME_BOX`]. Answers are cached for [`CACHE_FOR`].
//!
//! Privacy: prompts go to the page only. Nothing here logs them; the command
//! logs counts and timings.

use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;

use crate::e2e;

/// Session files read per answer (the newest).
pub const MAX_FILES: usize = 50;
/// Lines of a session file parsed for its folder and first prompt.
pub const HEAD_LINES: usize = 200;
/// Bytes of a session file scanned to count its messages.
pub const COUNT_BYTES: u64 = 16 * 1024 * 1024;
/// The whole read stops here and returns what it has.
pub const TIME_BOX: Duration = Duration::from_millis(1500);
pub const CACHE_FOR: Duration = Duration::from_secs(30);
/// Longest prompt returned, in characters.
const PROMPT_CHARS: usize = 300;
const MAX_FOLDERS: usize = 12;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub cwd: String,
    pub prompt: String,
    pub messages: u32,
    pub modified_ms: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub path: String,
    pub modified_ms: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recent {
    pub sessions: Vec<Session>,
    pub folders: Vec<Folder>,
    /// Session files looked at (for the log).
    #[serde(skip)]
    pub files: usize,
    /// True when the time box ended the read early.
    #[serde(skip)]
    pub cut: bool,
}

/// What the head of a session file says.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Head {
    pub cwd: Option<String>,
    pub prompt: Option<String>,
}

/// Text Claude Code wraps around commands and its own notes; a user message
/// that starts with one of these is not a prompt someone typed.
const WRAPPERS: &[&str] = &[
    "<command-name>",
    "<command-message>",
    "<command-args>",
    "<local-command-stdout>",
    "<local-command-stderr>",
    "<local-command-caveat>",
    "<system-reminder>",
    "<user-prompt-submit-hook>",
    "<bash-input>",
    "<bash-stdout>",
    "<bash-stderr>",
    "Caveat: The messages below were generated",
    "[Request interrupted",
];

/// A prompt as one line: whitespace runs become one space, at most
/// `PROMPT_CHARS` characters; `None` for a wrapper or an empty text.
fn real_prompt(text: &str) -> Option<String> {
    let t = text.trim();
    if t.is_empty() || WRAPPERS.iter().any(|w| t.starts_with(w)) {
        return None;
    }
    let one: String = t.split_whitespace().collect::<Vec<_>>().join(" ");
    Some(one.chars().take(PROMPT_CHARS).collect())
}

/// The prompt in one `"type":"user"` line, if it is one someone typed:
/// plain string content, or the first real text block of an array that holds
/// no tool result. Meta lines and sidechains (subagents) are skipped.
fn prompt_of(v: &Value) -> Option<String> {
    if v.get("isMeta").and_then(Value::as_bool) == Some(true)
        || v.get("isSidechain").and_then(Value::as_bool) == Some(true)
    {
        return None;
    }
    let content = v.get("message")?.get("content")?;
    match content {
        Value::String(s) => real_prompt(s),
        Value::Array(items) => {
            if items
                .iter()
                .any(|i| i.get("type").and_then(Value::as_str) == Some("tool_result"))
            {
                return None;
            }
            items
                .iter()
                .filter(|i| i.get("type").and_then(Value::as_str) == Some("text"))
                .find_map(|i| i.get("text").and_then(Value::as_str).and_then(real_prompt))
        }
        _ => None,
    }
}

/// Reads the folder and first prompt from a session's first lines.
pub fn parse_head<'a>(lines: impl IntoIterator<Item = &'a str>) -> Head {
    let mut head = Head::default();
    for line in lines.into_iter().take(HEAD_LINES) {
        if head.cwd.is_some() && head.prompt.is_some() {
            break;
        }
        let need_cwd = head.cwd.is_none() && line.contains("\"cwd\"");
        let need_prompt = head.prompt.is_none() && is_type(line, "user");
        if !need_cwd && !need_prompt {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if need_cwd
            && let Some(c) = v
                .get("cwd")
                .and_then(Value::as_str)
                .filter(|c| !c.is_empty())
        {
            head.cwd = Some(c.to_string());
        }
        if need_prompt && v.get("type").and_then(Value::as_str) == Some("user") {
            head.prompt = prompt_of(&v);
        }
    }
    head
}

/// A line whose top-level type is `kind` (a cheap test: the key and value
/// with JSON's own quotes, which a string inside the line would escape).
fn is_type(line: &str, kind: &str) -> bool {
    line.contains(&format!("\"type\":\"{kind}\""))
}

/// A session file name Helm can type into a shell (`claude --resume <id>`).
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn ms(t: SystemTime) -> f64 {
    t.duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_millis() as f64)
}

/// Reads one session file: its head, then counts its messages.
fn read_session(path: &Path, deadline: Instant) -> Option<(Head, u32)> {
    let f = File::open(path).ok()?;
    let mut r = BufReader::with_capacity(64 * 1024, f);
    let mut buf = Vec::new();
    let mut head_lines: Vec<String> = Vec::new();
    let mut count = 0u32;
    let mut read = 0u64;
    loop {
        buf.clear();
        match r.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => read += n as u64,
        }
        let line = String::from_utf8_lossy(&buf);
        if is_type(&line, "user") || is_type(&line, "assistant") {
            count += 1;
        }
        if head_lines.len() < HEAD_LINES {
            head_lines.push(line.trim_end().to_string());
        }
        if read >= COUNT_BYTES || Instant::now() >= deadline {
            break;
        }
    }
    Some((parse_head(head_lines.iter().map(String::as_str)), count))
}

/// The newest session files under `<home>\projects\*\`, newest first.
fn session_files(home: &Path) -> Vec<(PathBuf, SystemTime)> {
    let mut out = Vec::new();
    let Ok(projects) = std::fs::read_dir(home.join("projects")) else {
        return out;
    };
    for p in projects.flatten() {
        if !p.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        let Ok(files) = std::fs::read_dir(p.path()) else {
            continue;
        };
        for f in files.flatten() {
            let path = f.path();
            if path.extension().is_some_and(|e| e == "jsonl")
                && let Ok(m) = f.metadata()
                && m.is_file()
            {
                out.push((path, m.modified().unwrap_or(UNIX_EPOCH)));
            }
        }
    }
    out.sort_by_key(|a| std::cmp::Reverse(a.1));
    out
}

/// Recent sessions (at most `limit`) and folders from the Claude folder `home`.
pub fn recent_in(home: &Path, limit: usize) -> Recent {
    let started = Instant::now();
    let deadline = started + TIME_BOX;
    let mut rec = Recent::default();
    for (path, modified) in session_files(home).into_iter().take(MAX_FILES) {
        if rec.sessions.len() >= limit {
            break;
        }
        if Instant::now() >= deadline {
            rec.cut = true;
            break;
        }
        let Some(id) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| valid_id(s))
        else {
            continue;
        };
        rec.files += 1;
        let Some((head, messages)) = read_session(&path, deadline) else {
            continue;
        };
        // Without its folder a session cannot be resumed where it ran.
        let Some(cwd) = head.cwd else { continue };
        let modified_ms = ms(modified);
        if !rec
            .folders
            .iter()
            .any(|f| f.path.eq_ignore_ascii_case(&cwd))
            && rec.folders.len() < MAX_FOLDERS
        {
            rec.folders.push(Folder {
                path: cwd.clone(),
                modified_ms,
            });
        }
        // A session with no prompt yet (only commands) still names a folder.
        if let Some(prompt) = head.prompt {
            rec.sessions.push(Session {
                id: id.to_string(),
                cwd,
                prompt,
                messages,
                modified_ms,
            });
        }
    }
    rec
}

/// Claude Code's folder: `%USERPROFILE%\.claude` (or `$HOME`). In sandbox
/// mode never the user's: `HELM_E2E_CLAUDE_HOME`, else `<sandbox>\.claude`.
pub fn home() -> Option<PathBuf> {
    if let Some(sb) = e2e::sandbox() {
        return Some(
            std::env::var_os(e2e::ENV_CLAUDE_HOME)
                .filter(|v| !v.is_empty())
                .map_or_else(|| sb.root().join(".claude"), PathBuf::from),
        );
    }
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .filter(|v| !v.is_empty())
        .map(|h| PathBuf::from(h).join(".claude"))
}

type Cached = (Instant, PathBuf, usize, Recent);
static CACHE: Mutex<Option<Cached>> = Mutex::new(None);

/// `recent_in` for Claude Code's folder, cached for `CACHE_FOR`. The second
/// value says whether the answer came from the cache.
pub fn recent(limit: usize) -> (Recent, bool) {
    let Some(home) = home() else {
        return (Recent::default(), false);
    };
    let limit = limit.clamp(1, MAX_FILES);
    {
        let c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, h, l, r)) = c.as_ref()
            && at.elapsed() < CACHE_FOR
            && *h == home
            && *l == limit
        {
            return (r.clone(), true);
        }
    }
    let r = recent_in(&home, limit);
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) =
        Some((Instant::now(), home, limit, r.clone()));
    (r, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(content: &str) -> String {
        format!(
            r#"{{"type":"user","cwd":"C:\\Code\\p","message":{{"role":"user","content":{content}}}}}"#
        )
    }

    #[test]
    fn first_typed_prompt_skips_wrappers() {
        let lines = [
            r#"{"type":"summary","summary":"Old work","leafUuid":"x"}"#.to_string(),
            user(
                r#""<command-name>/clear</command-name>\n<command-message>clear</command-message>""#,
            ),
            user(r#""<local-command-stdout></local-command-stdout>""#),
            user(
                r#""Caveat: The messages below were generated by the user while running local commands.""#,
            ),
            user(
                r#"[{"type":"text","text":"<system-reminder>note</system-reminder>"},{"type":"text","text":"  fix the   paste\ninto the root "}]"#,
            ),
            user(r#""a later prompt""#),
        ];
        let h = parse_head(lines.iter().map(String::as_str));
        assert_eq!(h.prompt.as_deref(), Some("fix the paste into the root"));
        assert_eq!(h.cwd.as_deref(), Some(r"C:\Code\p"));
    }

    #[test]
    fn tool_results_meta_and_sidechains_are_not_prompts() {
        let lines = [
            user(r#"[{"type":"tool_result","tool_use_id":"t1","content":"output"}]"#),
            r#"{"type":"user","isMeta":true,"cwd":"C:\\a","message":{"role":"user","content":"meta text"}}"#.to_string(),
            r#"{"type":"user","isSidechain":true,"cwd":"C:\\a","message":{"role":"user","content":"subagent task"}}"#.to_string(),
            r#"{"type":"assistant","cwd":"C:\\a","message":{"role":"assistant","content":[{"type":"text","text":"hello"}]}}"#.to_string(),
            user(r#""the real one""#),
        ];
        let h = parse_head(lines.iter().map(String::as_str));
        assert_eq!(h.prompt.as_deref(), Some("the real one"));
    }

    #[test]
    fn missing_cwd_and_no_prompt() {
        let lines = [
            r#"{"type":"user","message":{"role":"user","content":"hi"}}"#,
            "not json",
            "",
        ];
        let h = parse_head(lines);
        assert_eq!(h.cwd, None);
        assert_eq!(h.prompt.as_deref(), Some("hi"));
        let h = parse_head([r#"{"type":"summary","summary":"x"}"#]);
        assert_eq!(h, Head::default());
    }

    #[test]
    fn long_prompts_are_cut() {
        let long = "word ".repeat(200);
        let lines = [user(&format!("\"{long}\""))];
        let h = parse_head(lines.iter().map(String::as_str));
        assert_eq!(h.prompt.unwrap().chars().count(), PROMPT_CHARS);
    }

    fn write_session(dir: &Path, id: &str, lines: &[String], age_s: u64) {
        let p = dir.join(format!("{id}.jsonl"));
        std::fs::write(&p, lines.join("\n") + "\n").unwrap();
        let t = SystemTime::now() - Duration::from_secs(age_s);
        File::options()
            .write(true)
            .open(&p)
            .unwrap()
            .set_modified(t)
            .unwrap();
    }

    #[test]
    fn recent_lists_newest_first_with_counts_and_folders() {
        let home = tempfile::tempdir().unwrap();
        let a = home.path().join("projects").join("C--Code-a");
        let b = home.path().join("projects").join("C--Code-b");
        std::fs::create_dir_all(&a).unwrap();
        std::fs::create_dir_all(&b).unwrap();
        let line = |cwd: &str, ty: &str, c: &str| {
            format!(
                r#"{{"type":"{ty}","cwd":"{cwd}","message":{{"role":"{ty}","content":"{c}"}}}}"#
            )
        };
        write_session(
            &a,
            "11111111-aaaa",
            &[
                line(r"C:\\Code\\a", "user", "old prompt"),
                line(r"C:\\Code\\a", "assistant", "ok"),
            ],
            300,
        );
        write_session(
            &b,
            "22222222-bbbb",
            &[
                line(r"C:\\Code\\b", "user", "new prompt"),
                line(r"C:\\Code\\b", "assistant", "ok"),
                line(r"C:\\Code\\b", "user", "more"),
            ],
            10,
        );
        // no cwd: not listed, and names no folder
        write_session(
            &a,
            "33333333-cccc",
            &[r#"{"type":"user","message":{"role":"user","content":"lost"}}"#.to_string()],
            5,
        );
        // only a command: names a folder, but no session
        write_session(
            &a,
            "44444444-dddd",
            &[line(
                r"C:\\Code\\a",
                "user",
                "<command-name>/clear</command-name>",
            )],
            1,
        );
        // not a session id Helm would type into a shell
        write_session(&a, "bad id;rm", &[line(r"C:\\Code\\a", "user", "x")], 0);
        std::fs::write(a.join("notes.txt"), "not a session").unwrap();

        let r = recent_in(home.path(), 10);
        let got: Vec<_> = r
            .sessions
            .iter()
            .map(|s| (s.id.as_str(), s.cwd.as_str(), s.prompt.as_str(), s.messages))
            .collect();
        assert_eq!(
            got,
            vec![
                ("22222222-bbbb", r"C:\Code\b", "new prompt", 3),
                ("11111111-aaaa", r"C:\Code\a", "old prompt", 2)
            ]
        );
        let folders: Vec<_> = r.folders.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(folders, vec![r"C:\Code\a", r"C:\Code\b"]);
        assert!(r.sessions[0].modified_ms > r.sessions[1].modified_ms);
        assert_eq!(recent_in(home.path(), 1).sessions.len(), 1);
        assert_eq!(
            recent_in(&home.path().join("missing"), 10),
            Recent::default()
        );
    }
}
