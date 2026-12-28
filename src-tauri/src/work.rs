//! What runs under a Claude window: its subagents and its background work, for
//! the drawer of that window (Tauri only). Two sources, all small files in the
//! agents folder, named `<window id>.<session id>.<...>` (a nested `claude -p`
//! inherits the window's id, so every session has files of its own):
//!
//! - **A Claude Code mod** (the watch mod) that Nova told to leave the drawing
//!   to it (`NOVA_WORK=1`): it writes `.work` (agents with their steps, the
//!   cache, questions, and so on), and reads `.do`, where Nova puts what was
//!   clicked ([`write_clicks`]): stop one thing, keep the cache warm, switch
//!   auto-model, or choose the models it may use in that session (none: the
//!   saved choice again). Nothing else can be asked for.
//! - **Nova's own hooks**, for everyone else: `SubagentStart` makes an
//!   `.<agent id>.sub` and `SubagentStop` removes it, and each `Stop` writes
//!   `.jobs`, Claude Code's own list of what still runs in the background
//!   (which also settles the subagents). A scheduled prompt's text is never
//!   kept.
//!
//! The text in these files (titles, commands, questions) is shown, never logged.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::agents::valid_id;
use crate::automodel::{are_efforts, is_line};

/// The largest file read.
const CAP: u64 = 256 * 1024;
/// Files older than this are removed when the folder is read.
const STALE_MS: u64 = 2 * 24 * 3600 * 1000;
/// The kinds of file this module reads.
const KINDS: [&str; 3] = ["work", "jobs", "sub"];

/// The ids a file's name starts with: the window and the session.
fn ids(v: &Value) -> Option<(&str, &str)> {
    let (id, session) = (v.get("id")?.as_str()?, v.get("session")?.as_str()?);
    (valid_id(id) && valid_id(session)).then_some((id, session))
}

/// At most `max` characters of one line.
fn line(s: &str, max: usize) -> String {
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}

/// Every file of this module in `dir`: its content with its `kind` added.
/// Stale files are removed; unreadable and half-written ones are skipped.
pub fn read_all(dir: &Path, now: u64) -> Vec<Value> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        let Some(kind) = p
            .extension()
            .and_then(|x| x.to_str())
            .filter(|x| KINDS.contains(x))
            .map(str::to_string)
        else {
            continue;
        };
        if e.metadata().is_ok_and(|m| m.len() > CAP) {
            continue;
        }
        let Some(mut v) = std::fs::read_to_string(&p)
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        else {
            continue;
        };
        let ts = v.get("ts").and_then(Value::as_u64).unwrap_or(0);
        if now.saturating_sub(ts) > STALE_MS {
            let _ = std::fs::remove_file(&p);
            continue;
        }
        // The file's name must be its own: one window never speaks for another.
        let own = ids(&v).is_some_and(|(id, session)| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with(&format!("{id}.{session}.")))
        });
        if own {
            v["kind"] = Value::String(kind);
            out.push(v);
        }
    }
    out.sort_by_key(|v| v.get("ts").and_then(Value::as_u64));
    out
}

/// Removes every file of a window (it closed).
pub fn forget(dir: &Path, id: &str) {
    if !valid_id(id) {
        return;
    }
    let start = format!("{id}.");
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let ext = name.rsplit('.').next().unwrap_or("");
        if name.starts_with(&start) && (KINDS.contains(&ext) || ext == "do") {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// One click for the mod. `n` is its time in milliseconds: it counts them, and
/// the mod never acts on an old one.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "act", rename_all = "lowercase")]
pub enum Click {
    Stop {
        n: u64,
        id: String,
    },
    Hold {
        n: u64,
        on: bool,
    },
    Auto {
        n: u64,
        on: bool,
    },
    Models {
        n: u64,
        models: Vec<String>,
        /// The highest effort of each; none from a mod that has no limits.
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        efforts: BTreeMap<String, String>,
    },
}

/// Writes a window's last clicks for the mod to `<id>.<session>.do`.
pub fn write_clicks(dir: &Path, id: &str, session: &str, list: &[Click]) -> Result<(), String> {
    let fine = |c: &Click| match c {
        Click::Stop { id, .. } => !id.is_empty() && id.len() <= 128,
        Click::Models {
            models, efforts, ..
        } => {
            models.len() <= 12
                && efforts.len() <= 12
                && models.iter().all(|m| is_line(m))
                && are_efforts(efforts)
        }
        Click::Hold { .. } | Click::Auto { .. } => true,
    };
    if !valid_id(id) || !valid_id(session) || list.len() > 20 || !list.iter().all(fine) {
        return Err("not a window's clicks".into());
    }
    let text = serde_json::to_string(&json!({ "list": list })).map_err(|e| e.to_string())?;
    crate::statusline::write_whole(&dir.join(format!("{id}.{session}.do")), &text)
}

/// The same for a Codex window, which only counts its subagents: Codex's `Stop` has no list of what still runs. `ends`:
/// whether Codex tells Nova when one ends (codexhooks.rs); without that none is kept, or it would count for ever. A new
/// prompt of the user's forgets them all: the end of one that crashed never comes.
pub fn from_codex(dir: &Path, id: &str, input: &str, now: u64, ends: impl FnOnce() -> bool) -> Result<(), String> {
    let v: Value = serde_json::from_str(input).unwrap_or_default();
    let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("");
    match text("hook_event_name") {
        "SubagentStart" if ends() => from_hook(dir, id, input, now),
        "SubagentStop" => from_hook(dir, id, input, now),
        "UserPromptSubmit" if text("agent_id").is_empty() => {
            for p in subs(dir, id, text("session_id")) {
                let _ = std::fs::remove_file(p);
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

/// The files of the subagents that run under a window's session.
pub fn subs(dir: &Path, id: &str, session: &str) -> Vec<std::path::PathBuf> {
    if !valid_id(id) || !valid_id(session) {
        return Vec::new();
    }
    let start = format!("{id}.{session}.");
    let files = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path());
    files
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&start) && n.ends_with(".sub")))
        .collect()
}

/// Nova's hooks: keeps what a hook says about subagents and background work.
/// Never the prompt, a reply, or a scheduled prompt's text.
pub fn from_hook(dir: &Path, id: &str, input: &str, now: u64) -> Result<(), String> {
    let Ok(v) = serde_json::from_str::<Value>(input) else {
        return Ok(());
    };
    let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("");
    let (event, session, agent) = (
        text("hook_event_name"),
        text("session_id"),
        text("agent_id"),
    );
    if !valid_id(id) || !valid_id(session) {
        return Ok(());
    }
    let sub = |agent: &str| dir.join(format!("{id}.{session}.{agent}.sub"));
    match event {
        "SubagentStart" if valid_id(agent) => {
            let s = json!({ "id": id, "session": session, "ts": now, "agent": agent,
                "type": line(text("agent_type"), 60) });
            crate::statusline::write_whole(&sub(agent), &s.to_string())
        }
        "SubagentStop" if valid_id(agent) => {
            let _ = std::fs::remove_file(sub(agent));
            Ok(())
        }
        // The main loop's end of turn, with Claude Code's own list.
        "Stop" => {
            let tasks = v.get("background_tasks").and_then(Value::as_array);
            let tasks = tasks.map(Vec::as_slice).unwrap_or_default();
            let of =
                |t: &Value, k: &str| t.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            let is_sub = |t: &Value| of(t, "type") == "subagent" || t.get("agent_type").is_some();
            let mut items = Vec::new();
            for t in tasks.iter().filter(|t| !is_sub(t)) {
                let (name, detail) = match (of(t, "description"), of(t, "command")) {
                    (d, c) if d.is_empty() => (c, String::new()),
                    (d, c) => (d, c),
                };
                items.push(
                    json!({ "id": line(&of(t, "id"), 128), "kind": line(&of(t, "type"), 20),
                    "title": line(&name, 80), "detail": line(&detail, 120) }),
                );
            }
            let crons = v.get("session_crons").and_then(Value::as_array);
            for c in crons.into_iter().flatten() {
                items.push(json!({ "id": line(&of(c, "id"), 128), "kind": "cron",
                    "title": "Scheduled prompt", "detail": line(&of(c, "schedule"), 60) }));
            }
            // A subagent that is not on the list has ended, whatever we heard.
            let start = format!("{id}.{session}.");
            for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                let gone = name
                    .strip_prefix(&start)
                    .and_then(|n| n.strip_suffix(".sub"))
                    .is_some_and(|a| !tasks.iter().any(|t| is_sub(t) && of(t, "id") == a));
                if gone {
                    let _ = std::fs::remove_file(e.path());
                }
            }
            let jobs = json!({ "id": id, "session": session, "ts": now, "items": items });
            crate::statusline::write_whole(
                &dir.join(format!("{id}.{session}.jobs")),
                &jobs.to_string(),
            )
        }
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: u64 = 1_800_000_000_000;

    fn hook(dir: &Path, v: Value) {
        from_hook(dir, "w1", &v.to_string(), NOW).unwrap();
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut n: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        n.sort();
        n
    }

    #[test]
    fn subagents_come_and_go_and_a_stop_settles_them() {
        let d = tempfile::tempdir().unwrap();
        let start = |a: &str, t: &str| json!({ "hook_event_name": "SubagentStart", "session_id": "s1", "agent_id": a, "agent_type": t, "prompt": "secret" });
        hook(d.path(), start("a1", "Explore"));
        hook(d.path(), start("a2", "Plan"));
        hook(d.path(), start("a3", "Plan"));
        hook(d.path(), start("../x", "Plan"));
        let got = read_all(d.path(), NOW);
        assert_eq!(got.len(), 3);
        assert!(
            got.iter()
                .all(|v| v["kind"] == "sub" && !v.to_string().contains("secret"))
        );
        hook(
            d.path(),
            json!({ "hook_event_name": "SubagentStop", "session_id": "s1", "agent_id": "a1", "last_assistant_message": "secret" }),
        );
        // a2 still runs in the background; a3 was killed and never said so
        hook(
            d.path(),
            json!({ "hook_event_name": "Stop", "session_id": "s1", "last_assistant_message": "secret",
                "background_tasks": [
                    { "id": "a2", "type": "subagent", "agent_type": "Plan", "description": "x" },
                    { "id": "b1", "type": "shell", "description": "Build", "command": "cargo  build\n--release" },
                    { "id": "b2", "type": "shell", "description": "", "command": "npm test" } ],
                "session_crons": [ { "id": "c1", "schedule": "*/5 * * * *", "prompt": "my secret prompt" } ] }),
        );
        assert_eq!(names(d.path()), ["w1.s1.a2.sub", "w1.s1.jobs"]);
        let jobs = read_all(d.path(), NOW)
            .into_iter()
            .find(|v| v["kind"] == "jobs")
            .unwrap();
        assert_eq!(
            jobs["items"],
            json!([
                { "id": "b1", "kind": "shell", "title": "Build", "detail": "cargo build --release" },
                { "id": "b2", "kind": "shell", "title": "npm test", "detail": "" },
                { "id": "c1", "kind": "cron", "title": "Scheduled prompt", "detail": "*/5 * * * *" }
            ])
        );
        assert!(!jobs.to_string().contains("secret"));
        // another session in the same window (a nested claude -p) touches nothing of it
        hook(
            d.path(),
            json!({ "hook_event_name": "Stop", "session_id": "s2" }),
        );
        assert!(d.path().join("w1.s1.a2.sub").exists());
    }

    #[test]
    fn codex_subagents_count_until_they_end_or_the_user_writes_again() {
        let d = tempfile::tempdir().unwrap();
        let hook = |event: &str, session: &str, agent: &str, ends: bool| {
            let v = json!({ "hook_event_name": event, "session_id": session, "agent_id": agent, "agent_type": "default", "prompt": "secret" });
            from_codex(d.path(), "w1", &v.to_string(), NOW, || ends).unwrap();
            subs(d.path(), "w1", "s1").len()
        };
        // Codex does not say when one ends: none is counted
        assert_eq!(hook("SubagentStart", "s1", "a1", false), 0);
        assert_eq!(hook("SubagentStart", "s1", "a1", true), 1);
        assert_eq!(hook("SubagentStart", "s1", "a2", true), 2);
        assert_eq!(hook("Stop", "s1", "", true), 2);
        assert_eq!(hook("SubagentStop", "s1", "a1", true), 1);
        // not a prompt of another session, nor one inside a subagent
        assert_eq!(hook("UserPromptSubmit", "s2", "", true), 1);
        assert_eq!(hook("UserPromptSubmit", "s1", "a2", true), 1);
        assert_eq!(hook("UserPromptSubmit", "s1", "", true), 0);
        assert!(names(d.path()).is_empty());
        assert!(from_codex(d.path(), "w1", "not json", NOW, || true).is_ok());
    }

    #[test]
    fn a_file_only_speaks_for_its_own_window_and_goes_stale() {
        let d = tempfile::tempdir().unwrap();
        let put = |n: &str, v: &str| std::fs::write(d.path().join(n), v).unwrap();
        put(
            "w1.s1.work",
            &format!(r#"{{"id":"w1","session":"s1","ts":{NOW},"agents":[]}}"#),
        );
        put(
            "w2.s1.work",
            &format!(r#"{{"id":"w1","session":"s1","ts":{NOW}}}"#),
        );
        put("w3.s1.work", r#"{"id":"w3","session":"s1","ts":1}"#);
        put("w4.s1.work", "{half");
        put("w5.json", "{}");
        let got = read_all(d.path(), NOW);
        assert_eq!(got.len(), 1);
        assert_eq!(
            (&got[0]["id"], &got[0]["kind"]),
            (&json!("w1"), &json!("work"))
        );
        assert!(!d.path().join("w3.s1.work").exists());
    }

    #[test]
    fn clicks_are_only_the_four_the_mod_knows() {
        let d = tempfile::tempdir().unwrap();
        let list: Vec<Click> = serde_json::from_str(
            r#"[{"act":"stop","n":5,"id":"a1"},{"act":"hold","n":6,"on":true},{"act":"auto","n":7,"on":false}]"#,
        )
        .unwrap();
        write_clicks(d.path(), "w1", "s1", &list).unwrap();
        let v: Value =
            serde_json::from_str(&std::fs::read_to_string(d.path().join("w1.s1.do")).unwrap())
                .unwrap();
        assert_eq!(v["list"][0], json!({ "act": "stop", "n": 5, "id": "a1" }));
        assert!(serde_json::from_str::<Click>(r#"{"act":"run","n":1,"id":"x"}"#).is_err());
        assert!(write_clicks(d.path(), "../w", "s1", &list).is_err());
        assert!(
            write_clicks(
                d.path(),
                "w1",
                "s1",
                &[Click::Stop {
                    n: 1,
                    id: String::new()
                }]
            )
            .is_err()
        );
        let pick = |m: &[&str]| {
            let click = json!({ "act": "models", "n": 8, "models": m });
            write_clicks(
                d.path(),
                "w1",
                "s1",
                &[serde_json::from_value(click).unwrap()],
            )
        };
        let held = |e: Value| {
            let click = json!({ "act": "models", "n": 8, "models": ["opus"], "efforts": e });
            write_clicks(
                d.path(),
                "w1",
                "s1",
                &[serde_json::from_value(click).unwrap()],
            )
        };
        assert!(held(json!({ "opus": "xhigh" })).is_ok());
        let text = std::fs::read_to_string(d.path().join("w1.s1.do")).unwrap();
        assert!(text.contains(r#""efforts":{"opus":"xhigh"}"#));
        assert!(held(json!({ "opus": "max; rm" })).is_err());
        assert!(held(json!({ "off; rm": "low" })).is_err());
        assert!(pick(&["all"]).is_err());
        assert!(pick(&["opus", "fable"]).is_ok() && pick(&[]).is_ok());
        assert!(pick(&["opus", "off; rm"]).is_err());
        // a closed window takes all its files along, and no other's
        std::fs::write(d.path().join("w1.s1.jobs"), "{}").unwrap();
        std::fs::write(d.path().join("w10.s1.jobs"), "{}").unwrap();
        std::fs::write(d.path().join("w1.json"), "{}").unwrap();
        forget(d.path(), "w1");
        assert_eq!(names(d.path()), ["w1.json", "w10.s1.jobs"]);
    }
}
