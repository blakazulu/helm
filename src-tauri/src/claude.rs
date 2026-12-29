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
//! folders are the distinct `cwd`s, newest first. Codex's sessions come from
//! `codexsessions.rs`. A team of agents (Nova's own first prompt says so) is
//! listed once, by its orchestrator's session; its other agents' are left out.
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

use crate::{codexsessions, e2e};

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
/// Sessions of teams' builders and reviewers that are passed over in one answer.
pub const MAX_MEMBERS: usize = 200;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    /// Whose session it is: `claude` or `codex`.
    pub agent: &'static str,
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

/// A team of agents, by the session of its orchestrator. Those of its other
/// agents are not listed.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Team {
    pub id: String,
    pub agent: &'static str,
    pub cwd: String,
    /// The goal the user gave it, when the session says it.
    pub goal: Option<String>,
    pub modified_ms: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recent {
    pub sessions: Vec<Session>,
    pub teams: Vec<Team>,
    pub folders: Vec<Folder>,
    /// Session files looked at (for the log).
    #[serde(skip)]
    pub files: usize,
    /// True when the time box ended the read early.
    #[serde(skip)]
    pub cut: bool,
}

impl Recent {
    /// A folder something ran in; the newest time comes first and stays.
    pub fn folder(&mut self, path: &str, modified_ms: f64) {
        if self.folders.len() < MAX_FOLDERS
            && !self.folders.iter().any(|f| f.path.eq_ignore_ascii_case(path))
        {
            self.folders.push(Folder {
                path: path.to_string(),
                modified_ms,
            });
        }
    }

    /// This and `other` in one, each list newest first.
    fn with(mut self, other: Recent) -> Recent {
        fn newest(a: f64, b: f64) -> std::cmp::Ordering {
            b.total_cmp(&a)
        }
        self.sessions.extend(other.sessions);
        self.sessions.sort_by(|a, b| newest(a.modified_ms, b.modified_ms));
        self.teams.extend(other.teams);
        self.teams.sort_by(|a, b| newest(a.modified_ms, b.modified_ms));
        let mut folders = std::mem::take(&mut self.folders);
        folders.extend(other.folders);
        folders.sort_by(|a, b| newest(a.modified_ms, b.modified_ms));
        for f in folders {
            self.folder(&f.path, f.modified_ms);
        }
        self.files += other.files;
        self.cut |= other.cut;
        self
    }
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

/// What a session is in a team of agents.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Role {
    /// It leads the team, so it stands for it.
    Lead,
    /// A builder or a reviewer.
    Member,
}

/// The role in the first prompt Nova gives an agent of a team (`TM_FIRST`,
/// part 136, also as Helm wrote it); `None` for a session of the user's own.
pub fn role(prompt: &str) -> Option<Role> {
    let head: String = prompt.chars().take(80).collect();
    let (who, _) = head
        .strip_prefix("You are ")?
        .split_once(" a team of AI agents, inside ")?;
    match who {
        "the orchestrator of" | "the manager of" => Some(Role::Lead),
        _ if who.ends_with(" in") => Some(Role::Member),
        _ => None,
    }
}

const GOAL: &str = "The goal, from the user:\n";
/// What Nova writes after the goal (parts 324 and 3241).
const AFTER_GOAL: &[&str] = &[
    "\n\nAt most ",
    "\n\nThe plan so far:",
    "\n\nYour plan so far:",
    "\n\nWhat the team did before:",
    "\n\nGo on from here:",
];

/// The team's goal in a line of its orchestrator's session: in the answer to
/// its first `get_work`.
pub fn goal_of(line: &str) -> Option<String> {
    fn find(v: &Value) -> Option<String> {
        match v {
            Value::String(s) => {
                let mut goal = s.split_once(GOAL)?.1;
                for end in AFTER_GOAL {
                    goal = goal.split(end).next().unwrap_or(goal);
                }
                real_prompt(goal)
            }
            Value::Array(l) => l.iter().find_map(find),
            Value::Object(o) => o.values().find_map(find),
            _ => None,
        }
    }
    if !line.contains("The goal, from the user:") {
        return None;
    }
    find(&serde_json::from_str(line).ok()?)
}

/// A prompt as one line: whitespace runs become one space, at most
/// `PROMPT_CHARS` characters; `None` for a wrapper or an empty text.
pub fn real_prompt(text: &str) -> Option<String> {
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
    /// The goal, when this is the session of a team's orchestrator.
    pub goal: Option<String>,
    /// A typed prompt still waiting for its assistant turn.
    pending: bool,
    lines: usize,
}

impl Scan {
    pub fn role(&self) -> Option<Role> {
        self.head.prompt.as_deref().and_then(role)
    }

    /// Of a team's session no more is needed than whose it is, and the goal.
    fn enough(&self) -> bool {
        match self.role() {
            Some(Role::Member) => true,
            Some(Role::Lead) => self.goal.is_some() || self.lines >= HEAD_LINES,
            None => false,
        }
    }

    /// One line. `text` is the whole line, or `None` for one longer than
    /// `LINE_CAP` (never parsed; only its types, found while skipping it,
    /// count). `tool_result`: the line holds a tool result.
    pub fn line(&mut self, text: Option<&str>, user: bool, assistant: bool, tool_result: bool) {
        self.lines += 1;
        if let Some(t) = text {
            if self.goal.is_none() && self.role() == Some(Role::Lead) {
                self.goal = goal_of(t);
            }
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
    while read < COUNT_BYTES && !scan.enough() && Instant::now() < deadline {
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

/// A session file name Nova types after `claude --resume`: a lowercase UUID
/// only, so no name can ever read as an option (`-x`) or anything else.
pub fn valid_id(id: &str) -> bool {
    let b = id.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &c)| match i {
            8 | 13 | 18 | 23 => c == b'-',
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(&c),
        })
}

pub fn ms(t: SystemTime) -> f64 {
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
    // those of a team's agents are many and quickly read: they do not count
    let mut members = 0;
    for (path, modified) in session_files(home) {
        if rec.sessions.len() >= limit || rec.files >= MAX_FILES + members || members >= MAX_MEMBERS {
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
        let role = scan.role();
        if role == Some(Role::Member) {
            members += 1;
            continue;
        }
        // Without its folder a session cannot be resumed where it ran.
        let Some(cwd) = scan.head.cwd else { continue };
        if is_keepalive_cwd(&cwd) {
            continue;
        }
        let modified_ms = ms(modified);
        rec.folder(&cwd, modified_ms);
        if role == Some(Role::Lead) {
            rec.teams.push(Team {
                id,
                agent: "claude",
                cwd,
                goal: scan.goal,
                modified_ms,
            });
            continue;
        }
        // A session with no prompt yet (only commands) still names a folder.
        if let Some(prompt) = scan.head.prompt {
            rec.sessions.push(Session {
                id,
                agent: "claude",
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
/// `NOVA_E2E_CLAUDE_HOME`, else `<sandbox>\.claude`.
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

/// The sessions, teams and folders of Claude Code and Codex, at most `limit`
/// sessions of each, cached for `CACHE_FOR`. The second value says whether the answer came from the cache.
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
    // side by side, each within its own time box
    let codex = std::thread::spawn(move || {
        crate::codex::home().map_or_else(Recent::default, |h| codexsessions::recent_in(&h, limit))
    });
    let mut r = recent_in(&home, limit).with(codex.join().unwrap_or_default());
    // nothing of such a team can be opened any more
    r.teams.retain(|t| Path::new(&t.cwd).is_dir());
    *CACHE.lock().unwrap_or_else(|e| e.into_inner()) =
        Some((Instant::now(), home, limit, r.clone()));
    (r, false)
}

/// How much of a session file's end is read for its last turn.
pub const TAIL_BYTES: u64 = 8 * 1024 * 1024;
/// The most characters of Claude's words kept (the end of them).
pub const SAID_CHARS: usize = 3_000;
/// The most edited files listed.
pub const TURN_FILES: usize = 40;
const SESSION_DIRS: usize = 2_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Tests {
    pub passed: u32,
    pub failed: u32,
}

/// What Claude did since the last prompt someone typed: the words (never tool
/// inputs or results), tool counts by name, the files it edited and the last
/// test run. `from` and `to` are the turn's first and last `timestamp`, as
/// written in the file.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct LastTurn {
    pub prompt: String,
    pub said: String,
    pub tools: Vec<(String, u32)>,
    pub files: Vec<String>,
    pub tests: Option<Tests>,
    pub from: String,
    pub to: String,
    pub cut: bool,
}

/// The counts of a test runner's summary line (vitest, jest, cargo, pytest):
/// a number followed by `passed` or `failed`. The last such line wins.
pub fn test_counts(text: &str) -> Option<Tests> {
    let mut found = None;
    for line in text.lines() {
        let mut passed = None;
        let mut failed = None;
        let words: Vec<&str> = line.split_whitespace().collect();
        for w in words.windows(2) {
            let Ok(n) = w[0].trim_matches(|c: char| !c.is_ascii_digit()).parse::<u32>() else {
                continue;
            };
            match w[1].trim_matches(|c: char| !c.is_ascii_alphabetic()) {
                "passed" => passed = passed.or(Some(n)),
                "failed" => failed = failed.or(Some(n)),
                _ => {}
            }
        }
        if passed.is_some() || failed.is_some() {
            found = Some(Tests {
                passed: passed.unwrap_or(0),
                failed: failed.unwrap_or(0),
            });
        }
    }
    found
}

fn tool_name(name: &str) -> &str {
    let ok = !name.is_empty()
        && name.chars().count() <= 40
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'));
    if ok { name } else { "other" }
}

/// The text of a tool result: a string, or the text blocks of an array.
fn result_text(c: &Value) -> String {
    match c {
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .filter_map(|i| i.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// The last turn in these session lines (see [`LastTurn`]); `None` when none
/// of them is a typed prompt. Subagent (sidechain) lines are not the turn.
pub fn last_turn_of<'a>(lines: impl IntoIterator<Item = &'a str>) -> Option<LastTurn> {
    let mut vals: Vec<Value> = Vec::new();
    for l in lines {
        if (is_type(l, "user") || is_type(l, "assistant"))
            && let Ok(v) = serde_json::from_str::<Value>(l)
            && v.get("isSidechain").and_then(Value::as_bool) != Some(true)
        {
            vals.push(v);
        }
    }
    let (start, prompt) = vals
        .iter()
        .enumerate()
        .rev()
        .find_map(|(i, v)| (v.get("type").and_then(Value::as_str) == Some("user")).then(|| prompt_of(v).map(|p| (i, p))).flatten())?;
    let stamp = |v: &Value| v.get("timestamp").and_then(Value::as_str).map(str::to_string);
    let from = stamp(&vals[start]).unwrap_or_default();
    let mut to = from.clone();
    let mut said: Vec<String> = Vec::new();
    let mut tools: std::collections::BTreeMap<String, u32> = Default::default();
    let mut files: Vec<String> = Vec::new();
    let mut bash: std::collections::HashSet<String> = Default::default();
    let mut tests = None;
    for v in &vals[start + 1..] {
        if let Some(t) = stamp(v) {
            to = t;
        }
        let Some(Value::Array(blocks)) = v.get("message").and_then(|m| m.get("content")) else {
            continue;
        };
        let assistant = v.get("type").and_then(Value::as_str) == Some("assistant");
        for b in blocks {
            match (assistant, b.get("type").and_then(Value::as_str)) {
                (true, Some("text")) => {
                    if let Some(t) = b.get("text").and_then(Value::as_str)
                        && !t.trim().is_empty()
                    {
                        said.push(t.trim().to_string());
                    }
                }
                (true, Some("tool_use")) => {
                    let name = b.get("name").and_then(Value::as_str).unwrap_or("");
                    *tools.entry(tool_name(name).to_string()).or_insert(0) += 1;
                    if name == "Bash"
                        && let Some(id) = b.get("id").and_then(Value::as_str)
                    {
                        bash.insert(id.to_string());
                    }
                    if matches!(name, "Edit" | "Write" | "MultiEdit" | "NotebookEdit")
                        && let Some(inp) = b.get("input")
                        && let Some(p) = inp
                            .get("file_path")
                            .or_else(|| inp.get("notebook_path"))
                            .and_then(Value::as_str)
                        && files.len() < TURN_FILES
                        && !files.iter().any(|f| f == p)
                    {
                        files.push(p.to_string());
                    }
                }
                (false, Some("tool_result")) => {
                    if b.get("tool_use_id")
                        .and_then(Value::as_str)
                        .is_some_and(|id| bash.contains(id))
                        && let Some(t) = test_counts(&result_text(b.get("content").unwrap_or(&Value::Null)))
                    {
                        tests = Some(t);
                    }
                }
                _ => {}
            }
        }
    }
    let all = said.join("\n");
    let n = all.chars().count();
    let cut = n > SAID_CHARS;
    let said = if cut {
        all.chars().skip(n - SAID_CHARS).collect()
    } else {
        all
    };
    Some(LastTurn {
        prompt,
        said,
        tools: tools.into_iter().collect(),
        files,
        tests,
        from,
        to,
        cut,
    })
}

pub(crate) fn session_path(home: &Path, id: &str) -> Option<PathBuf> {
    let name = format!("{id}.jsonl");
    std::fs::read_dir(home.join("projects"))
        .ok()?
        .flatten()
        .take(SESSION_DIRS)
        .map(|p| p.path().join(&name))
        .find(|p| p.is_file())
}

/// The last turn of session `id` under `home`, read from the end of its file
/// (`TAIL_BYTES`). Errors are codes: `ENOID`, `ENOFILE`, `ETURN` (no typed
/// prompt in the tail).
pub fn last_turn_in(home: &Path, id: &str) -> Result<LastTurn, &'static str> {
    use std::io::{Seek, SeekFrom};
    if !valid_id(id) {
        return Err("ENOID");
    }
    let path = session_path(home, id).ok_or("ENOFILE")?;
    let mut f = File::open(path).map_err(|_| "ENOFILE")?;
    let len = f.metadata().map_or(0, |m| m.len());
    let seek = len > TAIL_BYTES;
    if seek {
        f.seek(SeekFrom::Start(len - TAIL_BYTES))
            .map_err(|_| "ENOFILE")?;
    }
    let mut buf = Vec::new();
    f.take(TAIL_BYTES).read_to_end(&mut buf).map_err(|_| "ENOFILE")?;
    let mut body: &[u8] = &buf;
    if seek {
        // the first line is a partial one
        body = body.iter().position(|&b| b == b'\n').map_or(&[][..], |i| &body[i + 1..]);
    }
    // a last line without its newline may still be written
    body = body.iter().rposition(|&b| b == b'\n').map_or(&[][..], |i| &body[..i]);
    let text: Vec<std::borrow::Cow<str>> = body
        .split(|&b| b == b'\n')
        .filter(|l| l.len() <= LINE_CAP)
        .map(String::from_utf8_lossy)
        .collect();
    last_turn_of(text.iter().map(|c| c.trim_end())).ok_or("ETURN")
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
        // names Nova would never type after `--resume`: an option, a subagent file, anything else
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

#[cfg(test)]
mod last_turn_tests {
    use super::*;

    const ID: &str = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    fn typed(text: &str, ts: &str) -> String {
        format!(
            r#"{{"type":"user","timestamp":"{ts}","message":{{"role":"user","content":"{text}"}}}}"#
        )
    }
    fn says(text: &str, ts: &str) -> String {
        format!(
            r#"{{"type":"assistant","timestamp":"{ts}","message":{{"role":"assistant","content":[{{"type":"text","text":"{text}"}}]}}}}"#
        )
    }
    fn uses(name: &str, id: &str, input: &str) -> String {
        format!(
            r#"{{"type":"assistant","timestamp":"2026-12-11T10:00:00Z","message":{{"role":"assistant","content":[{{"type":"tool_use","id":"{id}","name":"{name}","input":{input}}}]}}}}"#
        )
    }
    fn result(id: &str, out: &str) -> String {
        format!(
            r#"{{"type":"user","timestamp":"2026-12-11T10:00:01Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"{id}","content":"{out}"}}]}}}}"#
        )
    }
    fn turn(lines: &[String]) -> Option<LastTurn> {
        last_turn_of(lines.iter().map(String::as_str))
    }

    #[test]
    fn the_last_turn_starts_at_the_last_typed_prompt() {
        let t = turn(&[
            typed("A", "2026-12-11T09:00:00Z"),
            says("old answer", "2026-12-11T09:00:05Z"),
            typed("B", "2026-12-11T10:00:00Z"),
            says("Fixed refresh.", "2026-12-11T10:00:05Z"),
            says("Logout clears the token.", "2026-12-11T10:00:09Z"),
        ])
        .unwrap();
        assert_eq!(t.prompt, "B");
        assert_eq!(t.said, "Fixed refresh.\nLogout clears the token.");
        assert_eq!(t.from, "2026-12-11T10:00:00Z");
        assert_eq!(t.to, "2026-12-11T10:00:09Z");
        assert!(!t.cut);
    }

    #[test]
    fn tool_calls_are_counted_and_edited_paths_kept() {
        let long = "x".repeat(41);
        let t = turn(&[
            typed("go", "t0"),
            uses("Edit", "e1", r#"{"file_path":"C:\\Code\\p\\src\\a.ts","old_string":"o"}"#),
            uses("Bash", "b1", r#"{"command":"ls"}"#),
            uses("Edit", "e2", r#"{"file_path":"C:\\Code\\p\\src\\a.ts"}"#),
            uses("Write", "w1", r#"{"file_path":"src\\b.ts","content":"c"}"#),
            uses("Bash", "b2", r#"{"command":"ls"}"#),
            uses("Bash", "b3", r#"{"command":"ls"}"#),
            uses("Weird Name!", "o1", "{}"),
            uses(&long, "o2", "{}"),
        ])
        .unwrap();
        assert_eq!(
            t.tools,
            vec![
                ("Bash".to_string(), 3),
                ("Edit".to_string(), 2),
                ("Write".to_string(), 1),
                ("other".to_string(), 2),
            ]
        );
        assert_eq!(t.files, vec![r"C:\Code\p\src\a.ts", r"src\b.ts"]);
    }

    #[test]
    fn edited_files_are_capped() {
        let mut lines = vec![typed("go", "t0")];
        for i in 0..60 {
            lines.push(uses("Write", "w", &format!(r#"{{"file_path":"f{i}.ts"}}"#)));
        }
        assert_eq!(turn(&lines).unwrap().files.len(), TURN_FILES);
    }

    #[test]
    fn tool_inputs_and_results_never_reach_said() {
        let t = turn(&[
            typed("go", "t0"),
            uses("Write", "w1", r#"{"file_path":"a.ts","content":"SECRET_CONTENT"}"#),
            uses("Edit", "e1", r#"{"file_path":"a.ts","old_string":"SECRET_OLD"}"#),
            uses("Bash", "b1", r#"{"command":"echo"}"#),
            result("b1", "SECRET_OUT"),
            says("done", "t1"),
        ])
        .unwrap();
        let all = format!("{} {} {:?}", t.prompt, t.said, t.tools);
        for s in ["SECRET_CONTENT", "SECRET_OLD", "SECRET_OUT"] {
            assert!(!all.contains(s), "{s}");
        }
        assert_eq!(t.said, "done");
    }

    #[test]
    fn test_counts_read_the_common_runners() {
        let c = |s: &str| test_counts(s).map(|t| (t.passed, t.failed));
        assert_eq!(c(" Tests  1 failed | 12 passed (13)"), Some((12, 1)));
        assert_eq!(
            c("test result: ok. 31 passed; 0 failed; 0 ignored"),
            Some((31, 0))
        );
        assert_eq!(c("===== 2 failed, 40 passed in 3.1s ====="), Some((40, 2)));
        assert_eq!(c("Tests:       3 passed, 3 total"), Some((3, 0)));
        assert_eq!(c("no tests here"), None);
    }

    #[test]
    fn the_last_matching_bash_result_wins() {
        let t = turn(&[
            typed("go", "t0"),
            uses("Bash", "b1", r#"{"command":"t"}"#),
            result("b1", "2 failed, 5 passed in 1s"),
            uses("Bash", "b2", r#"{"command":"t"}"#),
            result("b2", "ls output"),
            uses("Bash", "b3", r#"{"command":"t"}"#),
            result("b3", "7 passed in 1s"),
        ])
        .unwrap();
        let x = t.tests.unwrap();
        assert_eq!((x.passed, x.failed), (7, 0));
        let t = turn(&[typed("go", "t0"), says("hi", "t1")]).unwrap();
        assert!(t.tests.is_none());
    }

    #[test]
    fn said_keeps_the_end_when_cut() {
        let text = format!("{}{}", "a".repeat(2_000), "b".repeat(3_000));
        let t = turn(&[typed("go", "t0"), says(&text, "t1")]).unwrap();
        assert_eq!(t.said.chars().count(), SAID_CHARS);
        assert!(t.said.chars().all(|c| c == 'b'));
        assert!(t.cut);
    }

    #[test]
    fn subagent_lines_are_not_the_turn() {
        let side = |ty: &str, c: &str| {
            format!(
                r#"{{"type":"{ty}","isSidechain":true,"timestamp":"t9","message":{{"role":"{ty}","content":{c}}}}}"#
            )
        };
        let t = turn(&[
            typed("real", "t0"),
            says("main text", "t1"),
            side("user", r#""sub prompt""#),
            side("assistant", r#"[{"type":"text","text":"sub text"}]"#),
        ])
        .unwrap();
        assert_eq!(t.prompt, "real");
        assert_eq!(t.said, "main text");
        assert_eq!(t.to, "t1");
    }

    #[test]
    fn the_tail_is_read_and_a_partial_line_skipped() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join("projects").join("C--Code-a");
        std::fs::create_dir_all(&dir).unwrap();
        let pad = format!(r#"{{"type":"summary","summary":"{}"}}"#, "p".repeat(1000));
        let mut body = String::new();
        while (body.len() as u64) < 9 * 1024 * 1024 {
            body.push_str(&pad);
            body.push('\n');
        }
        body.push_str(&typed("the prompt", "t0"));
        body.push('\n');
        body.push_str(&says("the answer", "t1"));
        body.push('\n');
        body.push_str(r#"{"type":"assistant","message":{"content":[{"type":"text","text":"half"#);
        std::fs::write(dir.join(format!("{ID}.jsonl")), body).unwrap();
        let t = last_turn_in(home.path(), ID).unwrap();
        assert_eq!(t.prompt, "the prompt");
        assert_eq!(t.said, "the answer");
    }

    #[test]
    fn a_bad_id_or_no_prompt_answers_an_error() {
        let home = tempfile::tempdir().unwrap();
        assert_eq!(last_turn_in(home.path(), "not-a-uuid").unwrap_err(), "ENOID");
        assert_eq!(last_turn_in(home.path(), ID).unwrap_err(), "ENOFILE");
        let dir = home.path().join("projects").join("C--Code-a");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join(format!("{ID}.jsonl")),
            result("b1", "out") + "\n" + &says("x", "t") + "\n",
        )
        .unwrap();
        assert_eq!(last_turn_in(home.path(), ID).unwrap_err(), "ETURN");
    }
}
