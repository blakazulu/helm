//! Recent Codex sessions, for the sidebar's Claude popover, in the form `claude.rs` gives Claude Code's.
//!
//! Codex keeps one JSON-lines file per session (`sessions\<year>\<month>\<day>\rollout-*.jsonl`): its first line has the id,
//! the folder and what started it, and each prompt and answer is a `response_item` of type `message`. Only sessions a person
//! works in are listed, as `codex resume` does: not `codex exec` and not a helper agent's. Its short names are in
//! `session_index.jsonl`. The same limits hold as for Claude Code's files, and nothing here is logged.
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::time::Instant;

use serde_json::Value;

use crate::claude::{self, COUNT_BYTES, HEAD_LINES, LINE_CAP, MAX_FILES, MAX_MEMBERS, Recent, Role, Session, TIME_BOX, Team};
use crate::codex::session_files;

/// How much of the end of `session_index.jsonl` is read.
const INDEX: u64 = 2 * 1024 * 1024;

/// What Codex itself puts into the user's messages.
const OWN: &[&str] = &[
    "# AGENTS.md instructions",
    "<environment_context>",
    "<user_instructions>",
    "<INSTRUCTIONS>",
    "<turn_aborted>",
    "<skill>",
    "<subagent_notification>",
    "<user_shell_command>",
];

#[derive(Debug, Default, PartialEq)]
struct Scan {
    id: String,
    cwd: String,
    prompt: Option<String>,
    goal: Option<String>,
    messages: u32,
    partial: bool,
}

/// The id and folder in a session's first line; `None` when nobody works in it.
fn head(line: &str) -> Option<(String, String)> {
    let v: Value = serde_json::from_str(line).ok()?;
    let p = v.get("payload").filter(|_| v.get("type").and_then(Value::as_str) == Some("session_meta"))?;
    let s = |k: &str| p.get(k).and_then(Value::as_str);
    let id = s("id").filter(|i| claude::valid_id(i))?;
    let cwd = s("cwd").filter(|c| !c.is_empty())?;
    // a helper agent's source is an object
    matches!(s("source"), Some("cli" | "vscode")).then(|| (id.to_string(), cwd.trim_start_matches(r"\\?\").to_string()))
}

/// Who wrote the message in a line, and its first text that a person wrote (or the answer's).
fn message(line: &str) -> Option<(bool, Option<String>)> {
    if !line.contains("\"message\"") || !(line.contains("\"user\"") || line.contains("\"assistant\"")) {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    let p = v.get("payload").filter(|_| v.get("type").and_then(Value::as_str) == Some("response_item"))?;
    if p.get("type").and_then(Value::as_str) != Some("message") {
        return None;
    }
    let user = match p.get("role").and_then(Value::as_str)? {
        "user" => true,
        "assistant" => false,
        _ => return None,
    };
    let text = p
        .get("content")?
        .as_array()?
        .iter()
        .filter_map(|c| c.get("text").and_then(Value::as_str))
        .find(|t| !user || !OWN.iter().any(|w| t.trim_start().starts_with(w)))
        .and_then(claude::real_prompt);
    Some((user, text))
}

fn read(path: &Path, deadline: Instant) -> Option<Scan> {
    let f = File::open(path).ok()?;
    let len = f.metadata().map_or(0, |m| m.len());
    let mut r = BufReader::with_capacity(64 * 1024, f);
    let mut buf = Vec::with_capacity(64 * 1024);
    let (mut scan, mut read, mut lines, mut waits) = (Scan::default(), 0u64, 0usize, false);
    while read < COUNT_BYTES && Instant::now() < deadline {
        buf.clear();
        let n = (&mut r).take(LINE_CAP as u64).read_until(b'\n', &mut buf).ok()?;
        if n == 0 {
            break;
        }
        read += n as u64;
        lines += 1;
        if n == LINE_CAP && !buf.ends_with(b"\n") {
            // too long to be looked at: the rest of it goes by
            read += r.skip_until(b'\n').ok()? as u64;
            continue;
        }
        let text = String::from_utf8_lossy(&buf);
        let line = text.trim_end();
        if lines == 1 {
            (scan.id, scan.cwd) = head(line)?;
            continue;
        }
        match scan.prompt.as_deref().and_then(claude::role) {
            Some(Role::Member) => break,
            Some(Role::Lead) => {
                scan.goal = claude::goal_of(line);
                if scan.goal.is_some() || lines >= HEAD_LINES {
                    break;
                }
                continue;
            }
            None => {}
        }
        match message(line) {
            Some((true, Some(t))) => {
                scan.messages += 1;
                waits = true;
                scan.prompt.get_or_insert(t);
            }
            // many messages can answer one prompt
            Some((false, _)) if waits => {
                scan.messages += 1;
                waits = false;
            }
            _ => {}
        }
    }
    scan.partial = read < len;
    Some(scan)
}

/// The sessions' names, the newest of each. One that is only the start of the prompt says nothing more than the prompt.
fn names(home: &Path) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Ok(mut f) = File::open(home.join("session_index.jsonl")) else { return out };
    let len = f.metadata().map_or(0, |m| m.len());
    let mut buf = Vec::new();
    if f.seek(SeekFrom::Start(len.saturating_sub(INDEX))).is_err() || f.take(INDEX).read_to_end(&mut buf).is_err() {
        return out;
    }
    for v in String::from_utf8_lossy(&buf).lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()) {
        if let (Some(id), Some(n)) = (v.get("id").and_then(Value::as_str), v.get("thread_name").and_then(Value::as_str)) {
            out.insert(id.to_string(), n.to_string());
        }
    }
    out
}

fn title(name: Option<&String>, prompt: &str) -> Option<String> {
    let name = claude::real_prompt(name?)?;
    (!prompt.starts_with(name.trim_end_matches(['…', '.']))).then_some(name)
}

/// Recent sessions (at most `limit`), teams and folders from the Codex folder `home`.
pub fn recent_in(home: &Path, limit: usize) -> Recent {
    let deadline = Instant::now() + TIME_BOX;
    let (mut rec, mut members, names) = (Recent::default(), 0, names(home));
    for (path, modified, _) in session_files(home) {
        if rec.sessions.len() >= limit || rec.files >= MAX_FILES + members || members >= MAX_MEMBERS {
            break;
        }
        if Instant::now() >= deadline {
            rec.cut = true;
            break;
        }
        rec.files += 1;
        let Some(s) = read(&path, deadline).filter(|s| !s.id.is_empty()) else { continue };
        let modified_ms = claude::ms(modified);
        let role = s.prompt.as_deref().and_then(claude::role);
        if role == Some(Role::Member) {
            members += 1;
            continue;
        }
        rec.folder(&s.cwd, modified_ms);
        if role == Some(Role::Lead) {
            rec.teams.push(Team { id: s.id, agent: "codex", cwd: s.cwd, goal: s.goal, modified_ms });
        } else if let Some(prompt) = s.prompt {
            let title = title(names.get(&s.id), &prompt);
            rec.sessions.push(Session { id: s.id, agent: "codex", cwd: s.cwd, prompt, title, messages: s.messages, more: s.partial, modified_ms });
        }
    }
    rec
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const LEAD: &str = "You are the orchestrator of a team of AI agents, inside Nova. You own the plan.";

    fn id(n: u8) -> String {
        format!("0000000{n}-0000-7000-8000-000000000000")
    }
    fn say(role: &str, texts: &[&str]) -> Value {
        let content: Vec<_> = texts.iter().map(|t| json!({"type": "input_text", "text": t})).collect();
        json!({"type": "response_item", "payload": {"type": "message", "role": role, "content": content}})
    }
    /// Session `n`, written `n` minutes after the first; its folder is `C:\Code\<n>`.
    fn put(home: &Path, n: u8, source: Value, lines: &[Value]) {
        let dir = home.join(r"sessions\2026\12\24");
        std::fs::create_dir_all(&dir).unwrap();
        let meta = json!({"type": "session_meta", "payload": {"id": id(n), "cwd": format!(r"C:\Code\{n}"), "source": source}});
        let text: String = std::iter::once(&meta).chain(lines).map(|v| format!("{v}\n")).collect();
        let path = dir.join(format!("rollout-{n}.jsonl"));
        std::fs::write(&path, text).unwrap();
        let at = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_800_000_000 + 60 * u64::from(n));
        File::options().write(true).open(&path).unwrap().set_modified(at).unwrap();
    }

    #[test]
    fn lists_what_a_person_works_in() {
        let t = tempfile::tempdir().unwrap();
        let own = say("user", &["# AGENTS.md instructions\n\nx", "<environment_context>\n  <cwd>x</cwd>"]);
        put(t.path(), 1, json!("cli"), &[own.clone(), say("user", &["fix the\n parser"]), say("assistant", &["On it."]), say("assistant", &["Done."]), say("user", &["thanks"])]);
        put(t.path(), 2, json!("exec"), &[say("user", &["a script's"])]);
        put(t.path(), 3, json!({"subagent": "review"}), &[say("user", &["a helper's"])]);
        put(t.path(), 4, json!("vscode"), &[own.clone(), say("developer", &["rules"]), say("user", &["second one, long enough"])]);
        put(t.path(), 5, json!("cli"), &[own]);
        let names = [(1, "Parser"), (1, "Parser fix"), (4, "second one…")].map(|(n, s)| json!({"id": id(n), "thread_name": s}).to_string() + "\n");
        std::fs::write(t.path().join("session_index.jsonl"), names.concat()).unwrap();
        let r = recent_in(t.path(), 10);
        let got: Vec<_> = r.sessions.iter().map(|s| (s.id.clone(), s.prompt.as_str(), s.title.as_deref(), s.messages, s.agent)).collect();
        assert_eq!(got, [(id(4), "second one, long enough", None, 1, "codex"), (id(1), "fix the parser", Some("Parser fix"), 3, "codex")]);
        // one without a prompt still names its folder
        assert_eq!(r.folders.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), [r"C:\Code\5", r"C:\Code\4", r"C:\Code\1"]);
        assert_eq!(recent_in(t.path(), 1).sessions.len(), 1);
        assert_eq!(recent_in(&t.path().join("none"), 10), Recent::default());
    }

    #[test]
    fn a_team_is_its_orchestrator_with_the_goal() {
        let t = tempfile::tempdir().unwrap();
        let work = |text: &str| json!({"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "McpToolCall", "tool": "get_work", "result": {"content": [{"type": "text", "text": text}]}}}});
        put(t.path(), 1, json!("cli"), &[say("user", &[LEAD]), say("assistant", &["I'll get the goal."]), work("The goal, from the user:\n\nA new site\nfor Nova\n\nAt most 3 builders work at the same time.")]);
        put(t.path(), 2, json!("cli"), &[say("user", &["You are a builder in a team of AI agents, inside Nova. You work in your own copy."])]);
        put(t.path(), 3, json!("cli"), &[say("user", &["You are the reviewer in a team of AI agents, inside Helm. Call the helm tool."])]);
        put(t.path(), 4, json!("cli"), &[say("user", &["You are the manager of a team of AI agents, inside Helm."])]);
        let r = recent_in(t.path(), 10);
        assert!(r.sessions.is_empty());
        let got: Vec<_> = r.teams.iter().map(|x| (x.id.clone(), x.goal.as_deref())).collect();
        assert_eq!(got, [(id(4), None), (id(1), Some("A new site for Nova"))]);
        assert_eq!(r.folders.len(), 2);
    }

    /// Only by hand, on this PC's own files: `cargo test --lib -- codexsessions:: --ignored --nocapture`. Counts, no words.
    #[test]
    #[ignore = "reads this PC's own sessions"]
    fn time_on_this_pc() {
        let home = std::path::PathBuf::from(std::env::var_os("USERPROFILE").unwrap());
        for (n, f) in [(".codex", recent_in as fn(&Path, usize) -> Recent), (".claude", claude::recent_in)] {
            let at = Instant::now();
            let r = f(&home.join(n), 30);
            println!("{n}: {} sessions, {} teams ({} with a goal), {} folders, {} files, cut {}, {:?}", r.sessions.len(), r.teams.len(), r.teams.iter().filter(|t| t.goal.is_some()).count(), r.folders.len(), r.files, r.cut, at.elapsed());
        }
    }
}
