//! Recent Claude Code sessions, for the sidebar's Claude popover.
//!
//! Claude Code keeps one JSON-lines file per session in
//! `%USERPROFILE%\.claude\projects\<project>\<session id>.jsonl`. This reads
//! the newest ones (by modification time) and returns, for each: its id (the
//! file name), the folder it ran in (`cwd`), its first real prompt, how many
//! messages it holds (typed prompts plus the assistant turns answering them),
//! its title (the name given with `/rename`, else Claude Code's short
//! description, newest of each read),
//! and when it last changed. Recent
//! folders are the distinct `cwd`s, newest first.
//!
//! Cheap on purpose: only files named by a session id (a lowercase UUID) are
//! looked at, at most [`MAX_FILES`] of them; each is read one line at a time,
//! no line over [`LINE_CAP`] is kept or parsed (its type markers are found as
//! it streams by), the folder and first prompt come from the first
//! [`HEAD_LINES`] lines, counting reads on up to [`COUNT_BYTES`] per file, and
//! the whole read stops at [`TIME_BOX`]. Answers are cached for [`CACHE_FOR`].
//!
//! Privacy: prompts go to the page only. Nothing here logs them; the command
//! logs counts and timings.

use std::fs::File;
use std::io::{BufRead, BufReader, Read};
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
    /// The session's name (`/rename`), else Claude Code's short description of
    /// it (what `/resume` lists); `None` when it has neither yet.
    pub title: Option<String>,
    pub messages: u32,
    /// The count stopped early (`COUNT_BYTES` or the time box): the page shows "N+ messages".
    pub more: bool,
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

/// A line's top-level type is `kind` (a cheap test: the key and value with
/// JSON's own quotes, which a string inside the line would escape; content
/// blocks use other types, never `user` or `assistant`).
fn is_type(line: &str, kind: &str) -> bool {
    line.contains(&format!("\"type\":\"{kind}\""))
}

/// What a session file says, read one line at a time: its folder and first
/// typed prompt (from the first `HEAD_LINES` lines) and its message count:
/// prompts someone typed plus the assistant turns that answered them (tool
/// results, command wrappers and the assistant's many lines per turn do not
/// count on their own).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Scan {
    pub head: Head,
    pub messages: u32,
    /// The file goes on past what was read (the count is a lower bound).
    pub partial: bool,
    /// The newest name (`custom-title` line) and description (`ai-title` line) read.
    pub custom_title: Option<String>,
    pub ai_title: Option<String>,
    /// A typed prompt still waiting for its assistant turn.
    pending: bool,
    lines: usize,
}

impl Scan {
    /// One line. `text` is the whole line, or `None` for one longer than
    /// `LINE_CAP` (never parsed; only its types, found while skipping it,
    /// count). `tool_result`: the line holds a tool result.
    pub fn line(&mut self, text: Option<&str>, user: bool, assistant: bool, tool_result: bool) {
        self.lines += 1;
        if let Some(t) = text {
            for (kind, key) in [("custom-title", "customTitle"), ("ai-title", "aiTitle")] {
                if is_type(t, kind)
                    && let Some(v) = serde_json::from_str::<Value>(t)
                        .ok()
                        .and_then(|v| v.get(key).and_then(Value::as_str).and_then(real_prompt))
                {
                    if kind == "custom-title" {
                        self.custom_title = Some(v);
                    } else {
                        self.ai_title = Some(v);
                    }
                    return;
                }
            }
        }
        let in_head = self.lines <= HEAD_LINES;
        let need_cwd =
            in_head && self.head.cwd.is_none() && text.is_some_and(|t| t.contains("\"cwd\""));
        let typed_candidate = user && !tool_result;
        let v = match text {
            Some(t) if need_cwd || typed_candidate => serde_json::from_str::<Value>(t).ok(),
            _ => None,
        };
        if need_cwd
            && let Some(c) = v
                .as_ref()
                .and_then(|v| v.get("cwd"))
                .and_then(Value::as_str)
                .filter(|c| !c.is_empty())
        {
            self.head.cwd = Some(c.to_string());
        }
        if typed_candidate {
            let prompt = v
                .as_ref()
                .filter(|v| v.get("type").and_then(Value::as_str) == Some("user"))
                .and_then(prompt_of);
            // An oversize line cannot be read: a huge paste with no tool result counts as typed.
            let typed = prompt.is_some() || text.is_none();
            if typed {
                self.messages += 1;
                self.pending = true;
                if in_head && self.head.prompt.is_none() {
                    self.head.prompt = prompt;
                }
            }
        }
        if assistant && self.pending {
            self.messages += 1;
            self.pending = false;
        }
    }
}

/// Scans whole lines with the rules the file reader uses (tests).
#[cfg(test)]
pub fn scan_lines<'a>(lines: impl IntoIterator<Item = &'a str>) -> Scan {
    let mut s = Scan::default();
    for t in lines {
        s.line(
            Some(t),
            is_type(t, "user"),
            is_type(t, "assistant"),
            t.contains("\"tool_result\""),
        );
    }
    s
}

/// Reads the folder and first prompt from a session's first lines.
#[cfg(test)]
pub fn parse_head<'a>(lines: impl IntoIterator<Item = &'a str>) -> Head {
    scan_lines(lines).head
}

/// Longest line kept in memory and parsed; a longer one is skipped (its types
/// are still found as it streams by).
pub const LINE_CAP: usize = 1024 * 1024;

/// Finds the type markers in a line that streams by in chunks, without keeping it.
#[derive(Default)]
struct Finder {
    carry: Vec<u8>,
    user: bool,
    assistant: bool,
    tool_result: bool,
}

const USER: &[u8] = b"\"type\":\"user\"";
const ASSISTANT: &[u8] = b"\"type\":\"assistant\"";
const TOOL_RESULT: &[u8] = b"\"tool_result\"";

fn has(hay: &[u8], needle: &[u8]) -> bool {
    hay.len() >= needle.len() && hay.windows(needle.len()).any(|w| w == needle)
}

impl Finder {
    fn look(&mut self, hay: &[u8]) {
        self.user |= has(hay, USER);
        self.assistant |= has(hay, ASSISTANT);
        self.tool_result |= has(hay, TOOL_RESULT);
    }
    fn feed(&mut self, chunk: &[u8]) {
        // a marker split between two chunks: the end of the last one plus the start of this one
        let keep = ASSISTANT.len() - 1;
        let mut edge = std::mem::take(&mut self.carry);
        edge.extend_from_slice(&chunk[..chunk.len().min(keep)]);
        self.look(&edge);
        self.look(chunk);
        // the last `keep` bytes seen so far (from this chunk, or the edge when the chunk is short)
        self.carry = if chunk.len() >= keep {
            chunk[chunk.len() - keep..].to_vec()
        } else {
            edge[edge.len().saturating_sub(keep)..].to_vec()
        };
    }
}

/// Reads one session file line by line (no line over `LINE_CAP` kept), up to
/// `COUNT_BYTES` or the deadline.
fn read_session(path: &Path, deadline: Instant) -> Option<Scan> {
    let f = File::open(path).ok()?;
    let len = f.metadata().map_or(0, |m| m.len());
    let mut r = BufReader::with_capacity(64 * 1024, f);
    let mut buf = Vec::with_capacity(64 * 1024);
    let mut scan = Scan::default();
    let mut read = 0u64;
    while read < COUNT_BYTES && Instant::now() < deadline {
        buf.clear();
        let n = match (&mut r).take(LINE_CAP as u64).read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        read += n as u64;
        if buf.ends_with(b"\n") || n < LINE_CAP {
            let text = String::from_utf8_lossy(&buf);
            let t = text.trim_end();
            scan.line(
                Some(t),
                is_type(t, "user"),
                is_type(t, "assistant"),
                t.contains("\"tool_result\""),
            );
            continue;
        }
        // Oversize: the rest of the line streams through the finder and is dropped.
        let mut f = Finder::default();
        f.feed(&buf);
        loop {
            let (done, used) = match r.fill_buf() {
                Ok([]) | Err(_) => (true, 0),
                Ok(avail) => match avail.iter().position(|&b| b == b'\n') {
                    Some(i) => {
                        f.feed(&avail[..i]);
                        (true, i + 1)
                    }
                    None => {
                        f.feed(avail);
                        (false, avail.len())
                    }
                },
            };
            r.consume(used);
            read += used as u64;
            if done || read >= COUNT_BYTES || Instant::now() >= deadline {
                break;
            }
        }
        scan.line(None, f.user, f.assistant, f.tool_result);
    }
    scan.partial = read < len;
    Some(scan)
}

/// A session file name Helm types after `claude --resume`: a lowercase UUID
/// only, so no name can ever read as an option (`-x`) or anything else.
pub fn valid_id(id: &str) -> bool {
    let b = id.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &c)| match i {
            8 | 13 | 18 | 23 => c == b'-',
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(&c),
        })
}

fn ms(t: SystemTime) -> f64 {
    t.duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_millis() as f64)
}

/// The session files under `<home>\projects\*\` named by a session id (so
/// `agent-*.jsonl` and other files never use up the read budget), newest first.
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
                && path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(valid_id)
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

/// Prism's keep-alive pings run in `...\Prism\keeper-cwd`: pings, not work, so
/// neither their sessions nor that folder are listed.
fn is_keepalive_cwd(cwd: &str) -> bool {
    let norm = cwd.replace('\\', "/").to_ascii_lowercase();
    norm.trim_end_matches('/').ends_with("/prism/keeper-cwd")
}

#[cfg(test)]
mod title_tests {
    use super::scan_lines;

    #[test]
    fn a_name_wins_over_the_description_and_the_newest_counts() {
        let s = scan_lines([
            r#"{"type":"ai-title","aiTitle":"Old description","sessionId":"x"}"#,
            r#"{"type":"user","cwd":"C:\\p","message":{"role":"user","content":"hi there"}}"#,
            r#"{"type":"ai-title","aiTitle":"Microphone in the bottom bar","sessionId":"x"}"#,
        ]);
        assert_eq!(s.ai_title.as_deref(), Some("Microphone in the bottom bar"));
        assert_eq!(s.custom_title, None);
        assert_eq!(s.head.prompt.as_deref(), Some("hi there"));
        let s = scan_lines([
            r#"{"type":"ai-title","aiTitle":"A description","sessionId":"x"}"#,
            r#"{"type":"custom-title","customTitle":"move-files-dir","sessionId":"x"}"#,
        ]);
        assert_eq!(s.custom_title.or(s.ai_title).as_deref(), Some("move-files-dir"));
    }
}

#[cfg(test)]
mod keepalive_tests {
    use super::is_keepalive_cwd;

    #[test]
    fn keepalive_folder_is_not_listed() {
        assert!(is_keepalive_cwd(r"C:\Users\a\AppData\Roaming\Prism\keeper-cwd"));
        assert!(is_keepalive_cwd("C:/x/Prism/keeper-cwd/"));
        assert!(!is_keepalive_cwd(r"C:\Code\Prism"));
    }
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
            .map(str::to_string)
        else {
            continue;
        };
        rec.files += 1;
        let Some(scan) = read_session(&path, deadline) else {
            continue;
        };
        // Without its folder a session cannot be resumed where it ran.
        let Some(cwd) = scan.head.cwd else { continue };
        if is_keepalive_cwd(&cwd) {
            continue;
        }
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
        if let Some(prompt) = scan.head.prompt {
            rec.sessions.push(Session {
                id,
                cwd,
                prompt,
                title: scan.custom_title.or(scan.ai_title),
                messages: scan.messages,
                more: scan.partial,
                modified_ms,
            });
        }
    }
    rec
}

/// Claude Code's folder: `CLAUDE_CONFIG_DIR` when set, else
/// `%USERPROFILE%\.claude` (or `$HOME`). In sandbox mode never the user's:
/// `HELM_E2E_CLAUDE_HOME`, else `<sandbox>\.claude`.
pub fn home() -> Option<PathBuf> {
    if let Some(sb) = e2e::sandbox() {
        return Some(
            std::env::var_os(e2e::ENV_CLAUDE_HOME)
                .filter(|v| !v.is_empty())
                .map_or_else(|| sb.root().join(".claude"), PathBuf::from),
        );
    }
    if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(dir));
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

    const ID_A: &str = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const ID_B: &str = "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const ID_C: &str = "33333333-cccc-4ccc-8ccc-cccccccccccc";
    const ID_D: &str = "44444444-dddd-4ddd-8ddd-dddddddddddd";

    fn user(content: &str) -> String {
        format!(
            r#"{{"type":"user","cwd":"C:\\Code\\p","message":{{"role":"user","content":{content}}}}}"#
        )
    }
    fn assistant() -> String {
        r#"{"type":"assistant","cwd":"C:\\Code\\p","message":{"role":"assistant","content":[{"type":"text","text":"ok"}]}}"#.to_string()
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
            assistant(),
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

    // Messages: typed prompts plus the assistant turns that answer them; tool
    // results, wrappers and an assistant's extra lines in one turn do not count.
    #[test]
    fn messages_count_prompts_and_turns() {
        let lines = [
            user(r#""<command-name>/clear</command-name>""#),
            user(r#""first""#),
            assistant(),
            user(r#"[{"type":"tool_result","tool_use_id":"t","content":"x"}]"#),
            assistant(),
            assistant(),
            user(r#""second""#),
            assistant(),
            user(r#""third, no answer yet""#),
        ];
        assert_eq!(scan_lines(lines.iter().map(String::as_str)).messages, 5);
    }

    #[test]
    fn only_lowercase_uuids_are_session_ids() {
        assert!(valid_id(ID_A));
        assert!(valid_id("0f1e2d3c-4b5a-4968-8776-a1b2c3d4e5f6"));
        for bad in [
            "",
            "-rf",
            "--help",
            "-1111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            "agent-1234abcd",
            "11111111-AAAA-4aaa-8aaa-aaaaaaaaaaaa",
            "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaa",
            "11111111aaaaa4aaa8aaaaaaaaaaaaaaaaaa",
            "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaag",
        ] {
            assert!(!valid_id(bad), "{bad:?}");
        }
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

    fn line(cwd: &str, ty: &str, c: &str) -> String {
        format!(r#"{{"type":"{ty}","cwd":"{cwd}","message":{{"role":"{ty}","content":"{c}"}}}}"#)
    }

    #[test]
    fn recent_lists_newest_first_with_counts_and_folders() {
        let home = tempfile::tempdir().unwrap();
        let a = home.path().join("projects").join("C--Code-a");
        let b = home.path().join("projects").join("C--Code-b");
        std::fs::create_dir_all(&a).unwrap();
        std::fs::create_dir_all(&b).unwrap();
        write_session(
            &a,
            ID_A,
            &[
                line(r"C:\\Code\\a", "user", "old prompt"),
                line(r"C:\\Code\\a", "assistant", "ok"),
            ],
            300,
        );
        write_session(
            &b,
            ID_B,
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
            ID_C,
            &[r#"{"type":"user","message":{"role":"user","content":"lost"}}"#.to_string()],
            5,
        );
        // only a command: names a folder, but no session
        write_session(
            &a,
            ID_D,
            &[line(
                r"C:\\Code\\a",
                "user",
                "<command-name>/clear</command-name>",
            )],
            1,
        );
        // names Helm would never type after `--resume`: an option, a subagent file, anything else
        for bad in ["-rf", "--help", "agent-1234abcd", "bad id;rm"] {
            write_session(&a, bad, &[line(r"C:\\Code\\a", "user", "x")], 0);
        }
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
                (ID_B, r"C:\Code\b", "new prompt", 3),
                (ID_A, r"C:\Code\a", "old prompt", 2)
            ]
        );
        let folders: Vec<_> = r.folders.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(folders, vec![r"C:\Code\a", r"C:\Code\b"]);
        assert!(r.sessions[0].modified_ms > r.sessions[1].modified_ms);
        assert_eq!(r.files, 4);
        assert_eq!(recent_in(home.path(), 1).sessions.len(), 1);
        assert_eq!(
            recent_in(&home.path().join("missing"), 10),
            Recent::default()
        );
    }

    // Subagent files (agent-*.jsonl) never use up the files read: an older real
    // session behind more of them than MAX_FILES is still found.
    #[test]
    fn agent_files_do_not_use_up_the_budget() {
        let home = tempfile::tempdir().unwrap();
        let a = home.path().join("projects").join("p");
        std::fs::create_dir_all(&a).unwrap();
        for i in 0..MAX_FILES + 5 {
            write_session(
                &a,
                &format!("agent-{i:08x}"),
                &[line(r"C:\\p", "user", "subagent")],
                1,
            );
        }
        write_session(&a, ID_A, &[line(r"C:\\p", "user", "the session")], 600);
        let r = recent_in(home.path(), 10);
        assert_eq!(r.files, 1);
        assert_eq!(r.sessions.len(), 1);
        assert_eq!(r.sessions[0].prompt, "the session");
    }

    // A 5 MB line (a big tool result) is never kept or parsed, but its type
    // still counts, and the lines after it are read as usual.
    #[test]
    fn a_huge_line_is_streamed_past() {
        let home = tempfile::tempdir().unwrap();
        let a = home.path().join("projects").join("p");
        std::fs::create_dir_all(&a).unwrap();
        let big = "x".repeat(5 * 1024 * 1024);
        let huge_result = format!(
            r#"{{"type":"user","cwd":"C:\\p","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t","content":"{big}"}}]}}}}"#
        );
        // an assistant line whose type comes after its huge message, as Claude Code writes them
        let huge_answer = format!(
            r#"{{"cwd":"C:\\p","message":{{"role":"assistant","content":[{{"type":"text","text":"{big}"}}]}},"type":"assistant"}}"#
        );
        write_session(
            &a,
            ID_A,
            &[
                huge_result,
                line(r"C:\\p", "user", "after the big one"),
                huge_answer,
                line(r"C:\\p", "user", "and then"),
            ],
            1,
        );
        let started = Instant::now();
        let r = recent_in(home.path(), 10);
        assert!(started.elapsed() < TIME_BOX);
        assert_eq!(r.sessions.len(), 1);
        assert_eq!(r.sessions[0].prompt, "after the big one");
        assert_eq!(r.sessions[0].cwd, r"C:\p");
        // typed, its (huge) answer, typed
        assert_eq!(r.sessions[0].messages, 3);
        assert!(!r.sessions[0].more);
    }

    // A file longer than COUNT_BYTES: the count stops there and says it is partial.
    #[test]
    fn a_count_cut_short_is_marked() {
        let home = tempfile::tempdir().unwrap();
        let a = home.path().join("projects").join("p");
        std::fs::create_dir_all(&a).unwrap();
        let pad = "y".repeat(512 * 1024);
        let mut lines = vec![line(r"C:\\p", "user", "first")];
        let answer = format!(r#"{{"type":"assistant","message":{{"content":"{pad}"}}}}"#);
        let prompt = line(r"C:\\p", "user", "again");
        while lines.iter().map(|l| l.len() as u64 + 1).sum::<u64>() < COUNT_BYTES + 1024 * 1024 {
            lines.push(answer.clone());
            lines.push(prompt.clone());
        }
        write_session(&a, ID_A, &lines, 1);
        let r = recent_in(home.path(), 10);
        assert!(r.sessions[0].more);
        assert!(r.sessions[0].messages > 2);
        // a short file is whole
        let b = home.path().join("projects").join("q");
        std::fs::create_dir_all(&b).unwrap();
        write_session(&b, ID_B, &[line(r"C:\\q", "user", "x")], 0);
        let r = recent_in(home.path(), 10);
        assert_eq!(r.sessions[0].id, ID_B);
        assert!(!r.sessions[0].more);
    }

    // A marker split across two chunks of a streamed line is still found.
    #[test]
    fn finder_sees_markers_across_chunks() {
        let mut f = Finder::default();
        f.feed(b"xxxx\"type\":\"assi");
        f.feed(b"stant\"yyyy");
        assert!(f.assistant && !f.user && !f.tool_result);
        let mut f = Finder::default();
        for c in br#""tool_result""#.chunks(1) {
            f.feed(c);
        }
        assert!(f.tool_result);
    }
}
