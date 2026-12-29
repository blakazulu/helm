//! Agents working together. `nova.exe --team-tool` is a small MCP server (JSON lines on stdin and stdout) that Claude,
//! Codex or OpenCode starts in its Nova window. A tool call becomes a request file in the agents folder, which Nova
//! watches (`<window>.<n>.ask`); the call waits for Nova's reply (`<window>.<n>.ans`). A call the program gave up on
//! leaves `<window>.<n>.off`. Files are removed once read. They hold tasks and answers, so nothing of them is logged.
//! The same server has the tools for Nova's inner browser (browser.rs); the page asks the user before an agent uses it.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::agents;

pub const ARG: &str = "--team-tool";
/// What this window may do: empty (ask for help), `helper`, `builder`, `reviewer` or `manager`, and in a team with several
/// builders `lead`, `maker`, `checker` or `joiner`.
const ENV_ROLE: &str = "NOVA_TEAM_ROLE";
/// The window's own random word: a request without it is ignored by the page.
const ENV_KEY: &str = "NOVA_TEAM_KEY";
/// What else this window has: `ask` (ask_agent) and `browser`, with a comma between.
const ENV_TOOLS: &str = "NOVA_AGENT_TOOLS";
const CONFIG: &str = "nova-tool.mcp";
/// The largest request or reply.
const CAP: usize = 256 * 1024;
/// The largest picture of a page.
const PICTURE: usize = 3 * 1024 * 1024;
const POLL: Duration = Duration::from_millis(250);
/// A step in the browser is quick, and there are many of them.
const POLL_STEP: Duration = Duration::from_millis(80);
/// How long after its answer a call can still be given up: the two may cross on the way.
const LATE: Duration = Duration::from_secs(2);
/// A program that takes progress messages hears from a waiting call this often, so it does not give up.
const ALIVE: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Ask {
    pub id: String,
    pub n: u64,
    #[serde(default)]
    pub key: String,
    /// The tool, or `off` when the program gave up on call `n`.
    pub tool: String,
    #[serde(default)]
    pub args: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Answer {
    text: String,
    #[serde(default)]
    error: bool,
    /// A picture of a page, base64 JPEG.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    image: Option<String>,
}

fn put(file: &Path, text: &str) -> Result<(), String> {
    let mut tmp = file.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

fn ask(dir: &Path, a: &Ask) -> Result<(), String> {
    let ext = if a.tool == "off" { "off" } else { "ask" };
    let text = serde_json::to_string(a).map_err(|e| e.to_string())?;
    if text.len() > CAP {
        return Err("That is too long for one message. Send a shorter one.".into());
    }
    put(&dir.join(format!("{}.{}.{ext}", a.id, a.n)), &text)
}

/// The requests waiting in `dir`, oldest first. They are removed: each is handled once.
pub fn take(dir: &Path, ids: &[String]) -> Vec<Ask> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        if !matches!(p.extension().and_then(|x| x.to_str()), Some("ask" | "off")) {
            continue;
        }
        // another Nova's window: that Nova takes it
        let name = e.file_name().to_string_lossy().into_owned();
        if !name.split('.').next().is_some_and(|id| ids.iter().any(|x| x == id)) {
            continue;
        }
        let small = e.metadata().is_ok_and(|m| m.len() <= CAP as u64);
        let a = small
            .then(|| std::fs::read_to_string(&p).ok())
            .flatten()
            .and_then(|t| serde_json::from_str::<Ask>(&t).ok());
        let _ = std::fs::remove_file(&p);
        out.extend(a.filter(|a| agents::valid_id(&a.id)));
    }
    out.sort_by_key(|a| (a.n, a.tool == "off"));
    out
}

pub fn reply(dir: &Path, id: &str, n: u64, text: String, error: bool, image: Option<String>) -> Result<(), String> {
    if !agents::valid_id(id) {
        return Err("not a window".into());
    }
    let mut text = text;
    if text.len() > CAP / 2 {
        let mut end = CAP / 2;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
    }
    let a = serde_json::to_string(&Answer { text, error, image: image.filter(|i| i.len() <= PICTURE) }).map_err(|e| e.to_string())?;
    put(&dir.join(format!("{id}.{n}.ans")), &a)
}

/// What a window left behind (it closed), or with no window what is older than a day (Nova starts): another Nova
/// that runs now may have calls waiting.
pub fn forget(dir: &Path, id: Option<&str>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let ours = [".ask", ".ans", ".off", ".tmp"].iter().any(|x| name.ends_with(x)) && !name.ends_with(".json.tmp");
        let old = || e.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|d| d.as_secs() > 86_400));
        if ours && id.map_or_else(old, |id| name.split('.').next() == Some(id)) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// The file Claude Code reads the tool from (`--mcp-config`), and this program for the other two.
#[derive(Debug, Serialize)]
pub struct Tool {
    pub config: String,
    pub exe: String,
}

pub fn config(dir: &Path, exe: &Path) -> Result<Tool, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let (file, exe) = (dir.join(CONFIG), exe.to_string_lossy().replace('\\', "/"));
    let text = json!({ "mcpServers": { "nova": { "command": exe, "args": [ARG] } } }).to_string();
    if std::fs::read_to_string(&file).ok().as_deref() != Some(&text) {
        put(&file, &text)?;
    }
    Ok(Tool { config: file.to_string_lossy().replace('\\', "/"), exe })
}

/// The tools of Nova's inner browser.
fn browser_tools() -> Vec<Value> {
    let tool = |name: &str, d: &str, props: Value, req: &[&str]| {
        json!({ "name": name, "description": d,
            "inputSchema": { "type": "object", "properties": props, "required": req } })
    };
    let n = || json!({ "type": "integer", "minimum": 1, "description": "The item's number in the last reading of the page" });
    vec![
        tool("browser_open", "Open a web page in Nova's own browser, beside this window, where the user sees it. Use it to look at a page or to try one, such as a local dev server. Nova may ask the user the first time for a site. Gives the page's text and what can be used on it, by number. After every step below you get what shows on the screen, with new numbers.", json!({ "url": { "type": "string", "description": "The whole address, with http or https" } }), &["url"]),
        tool("browser_read", "Read the whole page: its text and all that can be used on it. A step gives only what shows on the screen.", json!({}), &[]),
        tool("browser_look", "Get a picture of the part of the page that shows.", json!({}), &[]),
        tool("browser_click", "Click an item on the page.", json!({ "n": n() }), &["n"]),
        tool("browser_type", "Type into a field (what was there is replaced), or choose in a list by the choice's words.", json!({ "n": n(), "text": { "type": "string" }, "enter": { "type": "boolean", "description": "Press Enter after it" } }), &["n", "text"]),
        tool("browser_press", "Press one key: Enter, Tab, Escape, Backspace, Delete, Space, Up, Down, Left or Right.", json!({ "key": { "type": "string" } }), &["key"]),
        tool("browser_scroll", "Scroll the page by most of a screen.", json!({ "down": { "type": "boolean", "description": "false scrolls up" } }), &["down"]),
        tool("browser_back", "Go back to the page before.", json!({}), &[]),
    ]
}

/// What a window of `role` may call, with what else it `has`.
fn tools(role: &str, has: &str) -> Value {
    let has = |k: &str| has.split(',').any(|x| x == k);
    let mut l = role_tools(role);
    if let Some(l) = l.as_array_mut() {
        if role.is_empty() && !has("ask") {
            l.clear();
        }
        // an orchestrator only plans
        if has("browser") && !matches!(role, "manager" | "lead" | "none") {
            l.extend(browser_tools());
        }
    }
    l
}

fn role_tools(role: &str) -> Value {
    let text = |d: &str| json!({ "type": "string", "description": d });
    let int = |d: &str| json!({ "type": "integer", "minimum": 0, "description": d });
    let tool = |name: &str, d: &str, props: Value, req: &[&str]| {
        json!({ "name": name, "description": d,
            "inputSchema": { "type": "object", "properties": props, "required": req } })
    };
    let get = || tool("get_work", "Wait for your next work from Nova. Call it first.", json!({}), &[]);
    match role {
        "" => json!([tool(
            "ask_agent",
            "Ask another AI agent for help in this project, such as a review or a second opinion, and wait for its answer. Use it when the user asks for another agent's help. Nova asks the user first and opens the agent in its own window. The agent does not see this conversation: put everything it needs in the task. It can take many minutes.",
            json!({ "agent": { "type": "string", "enum": ["claude", "codex", "opencode"], "description": "Who to ask" },
                "task": text("The whole task, with the files to look at and what to answer") }),
            &["agent", "task"]
        )]),
        "manager" => json!([
            get(),
            tool(
                "set_plan",
                "Show the user your plan: every task in order, each in a few words. Call it once you know the tasks, before the first give_task, and again when the plan changes. It returns at once.",
                json!({ "tasks": { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": 30, "description": "The tasks' titles, in order" },
                    "goal": text("Only when the user gave you new work after goal_met: what must be true now") }),
                &["tasks"]
            ),
            tool(
                "give_task",
                "Give the builder one task and wait. The builder does it, the reviewer checks it, and you get the review back. It can take many minutes. Also after goal_met, when the user asks you for more: the same team goes on.",
                json!({ "title": text("The task in a few words"),
                    "task": text("The whole task. The builder does not see your plan: say what to do, where, and how to check it"),
                    "number": int("The task's place in your plan, from 1. The same number again sends that task back"),
                    "goal": text("Only when the user gave you new work after goal_met: what must be true now"),
                    "same_problem": int("How many times in a row the review found the same problem, 0 if it is a new one") }),
                &["title", "task", "number", "same_problem"]
            ),
            tool(
                "answer_builder",
                "Answer the builder's question about its task, and wait for the review as with give_task. Only when Nova gave you a question.",
                json!({ "answer": text("Your whole answer. The builder sees only this text") }),
                &["answer"]
            ),
            tool(
                "ship",
                "Commit all changes in the project and push them. Nova does it, the way the user set for this project, and asks the user first: they may say no. Only after the last review found nothing left to fix. Waits for the answer.",
                json!({ "message": text("The commit message, in the style of the project's earlier ones") }),
                &["message"]
            ),
            tool(
                "goal_met",
                "Tell the user that the goal is met. Call it only when the whole goal is met and the last review found nothing left to fix.",
                json!({ "summary": text("What was done, in a few short lines for the user") }),
                &["summary"]
            )
        ]),
        "helper" | "builder" | "reviewer" => {
            let mut props = json!({ "result": text("Your whole answer"),
                "problems": int("How many problems you found, if this was a review; else 0") });
            let mut need = vec!["result", "problems"];
            if role == "reviewer" {
                props["still"] = int("If you reviewed this task before: how many of the problems you found then are still there; else 0");
                need.push("still");
            }
            let mut l = json!([
                get(),
                tool(
                    "finish_work",
                    "Hand in the result of your work and wait for the next. The one who asked sees only this text.",
                    props,
                    &need
                )
            ]);
            if let ("builder", Some(l)) = (role, l.as_array_mut()) {
                l.push(tool(
                    "ask_orchestrator",
                    "Ask the orchestrator about your task and wait for the answer. Only when the task is unclear or two parts of it do not fit, and the files do not tell you. The orchestrator does not see what you see: put what you found, and the choices, in the question.",
                    json!({ "question": text("The whole question") }),
                    &["question"]
                ));
            }
            l
        }
        "lead" | "maker" | "checker" | "joiner" => several_tools(role),
        _ => json!([]),
    }
}

/// The tools of a team with several builders. Its roles are the `env` words of `TMR.ROLES` (page/script/323-team-rules.js):
/// `lead` the orchestrator, `maker` a builder, `checker` a reviewer, `joiner` the git reviewer. Who calls is known from the
/// window, so no tool asks for it.
fn several_tools(role: &str) -> Value {
    let text = |d: &str| json!({ "type": "string", "description": d });
    let int = |d: &str| json!({ "type": "integer", "minimum": 0, "description": d });
    let texts = |d: &str| json!({ "type": "array", "items": { "type": "string" }, "minItems": 1, "description": d });
    let tool = |name: &str, d: &str, props: Value, req: &[&str]| {
        json!({ "name": name, "description": d,
            "inputSchema": { "type": "object", "properties": props, "required": req } })
    };
    let task = || text("The task's id in your plan");
    let mut l = vec![
        tool("get_work", "Wait for what comes next from Nova: work, a question, an answer, a review, a note. Call it first, and again whenever you have nothing left to do. It can wait for a long time.", json!({}), &[]),
        tool(
            "ask_user",
            "Ask the user, and wait for the answer. Only for what the user alone can decide: taste, money, accounts, deleting, anything outside the project. Always after you saved mockups. Ask everything else the agent that opened you.",
            json!({ "question": text("The whole question. The user does not see what you see"),
                "choices": { "type": "array", "items": { "type": "string" }, "description": "The answers to choose from, each in a few words, the one you advise first. Empty when there are none; the user can always write another" } }),
            &["question", "choices"],
        ),
    ];
    let ask = tool(
        "ask_opener",
        if role == "checker" {
            "Ask the builder who opened you, and wait for the answer. Only when the files do not tell you. Put what you found in the question."
        } else {
            "Ask the orchestrator, and wait for the answer. Only when the files do not tell you, or when you need a file you do not own. It does not see what you see: put what you found, and the choices, in the question."
        },
        json!({ "question": text("The whole question") }),
        &["question"],
    );
    let answer = tool(
        "answer",
        "Answer a question that another agent asked you. It waits for you. It returns at once.",
        json!({ "id": text("The question's id, such as q3"), "text": text("Your whole answer. The agent sees only this text") }),
        &["id", "text"],
    );
    let tell = |d: &str| {
        tool("tell", d, json!({ "agent": text("The agent's id, such as b2 or r1"), "text": text("The note") }), &["agent", "text"])
    };
    match role {
        "lead" => l.extend([
            tool(
                "set_plan",
                "Give Nova your plan, and again when it changes. Nova checks it and opens a builder for each task that can start. Two tasks that can run at the same time must not own the same files.",
                json!({ "goal_facts": text("What all builders must know: names, formats, how the parts connect"),
                    "tasks": { "type": "array", "minItems": 1, "maxItems": 30, "description": "The tasks, in order", "items": { "type": "object",
                        "properties": {
                            "id": text("A short id, such as 1. It stays the same when the plan changes"),
                            "title": text("The task in a few words"),
                            "task": text("The whole task: what to do, where, and when it is done. The builder does not see your plan"),
                            "files": texts("The files or folders it alone may change, as paths from the project's folder on. No patterns. A file that several tasks change, such as a changelog, belongs to one of them"),
                            "needs": { "type": "array", "items": { "type": "string" }, "description": "The ids of the tasks that must be done first, or empty" } },
                        "required": ["id", "title", "task", "files", "needs"] } } }),
                &["goal_facts", "tasks"],
            ),
            answer,
            tell("Send a note to a builder or a reviewer. It reads it with its next call to Nova and does not answer. It returns at once."),
            tool(
                "give_file",
                "Let a task change more files. Nova refuses files that another open task owns. It returns at once.",
                json!({ "task": task(), "files": texts("The files or folders, as in set_plan") }),
                &["task", "files"],
            ),
            tool(
                "change_task",
                "Give a task a new text, when it was wrong or must be done in another way. Its builder gets it. It returns at once.",
                json!({ "task": task(), "text": text("The whole new task") }),
                &["task", "text"],
            ),
            tool(
                "accept",
                "Take a task's work though its review found problems. The user sees your reason. It returns at once.",
                json!({ "task": task(), "reason": text("Why what is left can stay") }),
                &["task", "reason"],
            ),
            tool(
                "ship",
                "Commit all changes in the project and push them. Nova does it, the way the user set for this project, and asks the user first: they may say no. Only when the team's work is in the project. Waits for the answer.",
                json!({ "message": text("The commit message, in the style of the project's earlier ones") }),
                &["message"],
            ),
            tool(
                "goal_met",
                "Tell the user that the goal is met. Only when every task is merged and the whole goal is met. Nova then puts the work into the project, as changes that are not committed.",
                json!({ "summary": text("What was done, in a few short lines for the user") }),
                &["summary"],
            ),
            tool(
                "next_goal",
                "Only after goal_met, and only when the user wrote new work to you here: hand it to Nova, which starts the team on it. Do nothing of that work yourself. A question of the user is no new work: answer it.",
                json!({ "goal": text("What the user wants now, in the user's own words as far as you can") }),
                &["goal"],
            ),
        ]),
        "maker" => l.extend([
            tool(
                "open_reviewers",
                "Open the reviewers of your work, when Nova says it is time. Each gets your task and the exact version. Then call get_work to wait for what they find.",
                json!({ "looks_at": texts("One entry for each reviewer: what it is to look at. Each a different thing") }),
                &["looks_at"],
            ),
            tool(
                "finish_work",
                "Hand in your work, and again after each fix. Nova checks it. Then call get_work. Refused while a question or a reviewer of yours is open.",
                json!({ "result": text("What you changed, and how you checked it") }),
                &["result"],
            ),
            ask,
            answer,
            tell("Send a note to one of your reviewers. It reads it with its next call to Nova and does not answer. It returns at once."),
        ]),
        "checker" => l.extend([
            tool(
                "finish_work",
                "Hand in your review. Then call get_work: the next version may come.",
                json!({ "result": text("Every real problem, the worst first, each with its file. Or that there is none"),
                    "problems": int("How many problems you found"),
                    "still": int("How many of the problems you found in the last version are still there, 0 the first time") }),
                &["result", "problems", "still"],
            ),
            ask,
            tool(
                "tell",
                "Send a note to the orchestrator, about something it must know, such as a mistake in the plan. It returns at once.",
                json!({ "text": text("The note") }),
                &["text"],
            ),
        ]),
        _ => l.extend([
            tool(
                "finish_work",
                "Hand in the files without a clash. Then call get_work: Nova checks that nothing got lost, and runs the project's check.",
                json!({ "result": text("What you did with each clash"),
                    "left_out": { "type": "array", "description": "Every change that is not in the result, or empty",
                        "items": { "type": "object", "properties": { "file": text("The file, as a path from the project's folder on"), "reason": text("What was left out, and why") }, "required": ["file", "reason"] } } }),
                &["result", "left_out"],
            ),
            ask,
        ]),
    }
    Value::Array(l)
}

/// The names of every tool in `several_tools`.
static SEVERAL: LazyLock<HashSet<String>> = LazyLock::new(|| {
    ["lead", "maker", "checker", "joiner"]
        .iter()
        .flat_map(|r| several_tools(r).as_array().cloned().unwrap_or_default())
        .filter_map(|t| t["name"].as_str().map(String::from))
        .collect()
});

/// Whether a call in an agent's session file is to one of these tools. The program writes the server's name before it,
/// as in `mcp__nova__get_work`.
pub fn own_tool(name: &str) -> bool {
    SEVERAL.contains(name.rsplit("__").next().unwrap_or(name))
}

/// The same for a call that can run other tools: Codex's `exec` calls them from a script, its `input`. A name of one plain
/// word (`answer`, `ship`) counts there only with the server's name before it: a command can hold such a word too.
pub fn own_call(name: &str, input: &str) -> bool {
    own_tool(name) || input.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').any(|w| w.contains('_') && own_tool(w))
}

struct Window {
    dir: PathBuf,
    id: String,
    key: String,
    role: String,
    has: String,
}

type Out = Arc<Mutex<Box<dyn Write + Send>>>;

/// Whether it was written.
fn send(out: &Out, v: &Value) -> bool {
    out.lock().is_ok_and(|mut o| writeln!(o, "{v}").and_then(|()| o.flush()).is_ok())
}

fn result(text: &str, error: bool, image: Option<String>) -> Value {
    let mut c = vec![json!({ "type": "text", "text": text })];
    c.extend(image.map(|i| json!({ "type": "image", "data": i, "mimeType": "image/jpeg" })));
    json!({ "content": c, "isError": error })
}

/// One tool call: the request goes out. Err is the answer when it cannot.
fn begin(w: &Window, n: u64, p: &Value) -> Result<(), Value> {
    let name = p["name"].as_str().unwrap_or("");
    if !tools(&w.role, &w.has).as_array().is_some_and(|l| l.iter().any(|t| t["name"] == name)) {
        return Err(result("There is no such tool in this window.", true, None));
    }
    let a = Ask { id: w.id.clone(), n, key: w.key.clone(), tool: name.into(), args: p["arguments"].clone() };
    ask(&w.dir, &a).map_err(|e| result(&e, true, None))
}

/// Nova hears that the answer to call `n` did not arrive, or never will.
fn tell_off(w: &Window, n: u64) {
    let _ = ask(&w.dir, &Ask { id: w.id.clone(), n, key: w.key.clone(), tool: "off".into(), args: Value::Null });
}

/// The reply is waited for however long it takes. None: the program gave up first.
fn wait(w: &Window, n: u64, p: &Value, out: &Out, off: &dyn Fn() -> bool) -> Option<Value> {
    let name = p["name"].as_str().unwrap_or("");
    let file = w.dir.join(format!("{}.{n}.ans", w.id));
    let token = &p["_meta"]["progressToken"];
    let (t0, mut told) = (Instant::now(), Instant::now());
    loop {
        let got = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str::<Answer>(&t).ok());
        if got.is_some() {
            let _ = std::fs::remove_file(&file);
        }
        if off() {
            return None;
        }
        if let Some(r) = got {
            return Some(result(&r.text, r.error, r.image));
        }
        if !token.is_null() && told.elapsed() >= ALIVE {
            told = Instant::now();
            send(out, &json!({ "jsonrpc": "2.0", "method": "notifications/progress",
                "params": { "progressToken": token, "progress": t0.elapsed().as_secs() } }));
        }
        std::thread::sleep(if name.starts_with("browser_") { POLL_STEP } else { POLL });
    }
}

/// The calls of the program. Every one it gave up on is told to Nova once, also when its answer was written to the
/// program a moment before: a program that cancels a call drops an answer that comes later. An answer counts as read when
/// the next call comes, or after `LATE`: a cancel then would bring it a second time.
#[derive(Default)]
struct Calls {
    /// The number of each call that waits, by the program's id for it.
    n: HashMap<String, u64>,
    /// The calls answered since the last one came, and when.
    answered: HashMap<String, (u64, Instant)>,
    /// The numbers of those it gave up on.
    gone: HashSet<u64>,
    /// The program is gone.
    ended: bool,
}

fn cancel(w: &Window, calls: &Mutex<Calls>, id: &Value) {
    let Ok(mut c) = calls.lock() else { return };
    let id = id.to_string();
    if let Some(n) = c.n.remove(&id) {
        c.gone.insert(n);
        tell_off(w, n);
    } else if let Some((n, _)) = c.answered.remove(&id).filter(|(_, at)| at.elapsed() < LATE) {
        tell_off(w, n);
    }
}

/// The end of call `n`. The lock is held while the answer is written, so a cancel comes before it or after it.
fn finish(w: &Window, calls: &Mutex<Calls>, out: &Out, id: &Value, n: u64, r: Option<Value>) {
    let Ok(mut c) = calls.lock() else { return };
    // `cancel` has told Nova
    if c.gone.remove(&n) {
        return;
    }
    c.n.remove(&id.to_string());
    let sent = !c.ended && r.is_some_and(|r| send(out, &json!({ "jsonrpc": "2.0", "id": id, "result": r })));
    if sent {
        c.answered.insert(id.to_string(), (n, Instant::now()));
    } else {
        tell_off(w, n);
    }
}

fn serve(w: Window, input: impl BufRead, out: Out) {
    let w = Arc::new(w);
    let calls: Arc<Mutex<Calls>> = Arc::default();
    let mut n = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let mut running = Vec::new();
    for line in input.lines() {
        let Ok(line) = line else { break };
        let Ok(m) = serde_json::from_str::<Value>(&line) else { continue };
        let id = m["id"].clone();
        let ok = |r: Value| {
            send(&out, &json!({ "jsonrpc": "2.0", "id": id, "result": r }));
        };
        match m["method"].as_str().unwrap_or("") {
            "initialize" => ok(json!({
                "protocolVersion": m["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "nova", "version": env!("CARGO_PKG_VERSION") } })),
            "ping" => ok(json!({})),
            "tools/list" => ok(json!({ "tools": tools(&w.role, &w.has) })),
            "tools/call" => {
                n += 1;
                if let Ok(mut c) = calls.lock() {
                    c.answered.clear();
                }
                // here and not in the thread: Nova finds the calls and their cancels in the order the program sent them
                if let Err(r) = begin(&w, n, &m["params"]) {
                    ok(r);
                    continue;
                }
                if let Ok(mut c) = calls.lock() {
                    c.n.insert(id.to_string(), n);
                }
                let (w, out, calls, k) = (w.clone(), out.clone(), calls.clone(), n);
                running.push(std::thread::spawn(move || {
                    let off = || calls.lock().is_ok_and(|c| c.ended || c.gone.contains(&k));
                    let r = wait(&w, k, &m["params"], &out, &off);
                    finish(&w, &calls, &out, &id, k, r);
                }));
            }
            "notifications/cancelled" => cancel(&w, &calls, &m["params"]["requestId"]),
            _ if !id.is_null() => {
                send(&out, &json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "not supported" } }));
            }
            _ => {}
        }
    }
    if let Ok(mut c) = calls.lock() {
        c.ended = true;
    }
    for t in running {
        let _ = t.join();
    }
}

/// Tool mode: `Some(exit code)` when an agent started Nova as its tool, `None` for a normal launch.
pub fn main() -> Option<i32> {
    if std::env::args().nth(1)? != ARG {
        return None;
    }
    let var = |k: &str| std::env::var(k).unwrap_or_default();
    let mut w = Window { dir: var(agents::ENV_DIR).into(), id: var(agents::ENV_ID), key: var(ENV_KEY), role: var(ENV_ROLE), has: var(ENV_TOOLS) };
    // outside a Nova window, or one without the feature: a server with nothing to offer
    if !agents::valid_id(&w.id) || w.dir.as_os_str().is_empty() || w.key.is_empty() {
        w.role = "none".into();
    }
    serve(w, std::io::stdin().lock(), Arc::new(Mutex::new(Box::new(std::io::stdout()))));
    Some(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    struct Buf(mpsc::Sender<u8>);
    impl Write for Buf {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            for x in b {
                let _ = self.0.send(*x);
            }
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    fn line(r: &mpsc::Receiver<u8>) -> Value {
        let mut s = Vec::new();
        while let Ok(b) = r.recv_timeout(Duration::from_secs(5)) {
            if b == b'\n' {
                break;
            }
            s.push(b);
        }
        serde_json::from_slice(&s).expect("a message in time")
    }
    /// A server on a pipe: what to write to it, and what it says.
    fn server(dir: &Path, role: &str) -> (std::io::PipeWriter, mpsc::Receiver<u8>, std::thread::JoinHandle<()>) {
        let (rx, tx) = std::io::pipe().unwrap();
        let (o, r) = mpsc::channel();
        let w = Window { dir: dir.into(), id: "w1-1".into(), key: "k".into(), role: role.into(), has: "ask,browser".into() };
        let h = std::thread::spawn(move || {
            serve(w, std::io::BufReader::new(rx), Arc::new(Mutex::new(Box::new(Buf(o)))));
        });
        (tx, r, h)
    }
    fn ids() -> Vec<String> {
        ["w1", "w2", "x", "w1-1"].map(String::from).to_vec()
    }

    fn wait_take(dir: &Path) -> Ask {
        for _ in 0..100 {
            if let Some(a) = take(dir, &ids()).pop() {
                return a;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("no request");
    }

    #[test]
    fn a_call_waits_for_novas_reply() {
        let t = tempfile::tempdir().unwrap();
        let (mut tx, r, h) = server(t.path(), "");
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":1,"method":"initialize","params":{{"protocolVersion":"2025-06-18"}}}}"#).unwrap();
        assert_eq!(line(&r)["result"]["serverInfo"]["name"], "nova");
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":2,"method":"tools/list"}}"#).unwrap();
        assert_eq!(line(&r)["result"]["tools"][0]["name"], "ask_agent");
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{{"name":"ask_agent","arguments":{{"agent":"codex","task":"שלום"}}}}}}"#).unwrap();
        let a = wait_take(t.path());
        assert_eq!((a.id.as_str(), a.key.as_str(), a.tool.as_str()), ("w1-1", "k", "ask_agent"));
        assert_eq!(a.args["task"], "שלום");
        // another message is answered while the call waits
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":4,"method":"ping"}}"#).unwrap();
        assert_eq!(line(&r)["id"], 4);
        reply(t.path(), "w1-1", a.n, "2 findings".into(), false, None).unwrap();
        let v = line(&r);
        assert_eq!((&v["id"], &v["result"]["content"][0]["text"]), (&json!(3), &json!("2 findings")));
        drop(tx);
        h.join().unwrap();
        assert_eq!(std::fs::read_dir(t.path()).unwrap().count(), 0, "nothing is left on disk");
    }

    #[test]
    fn a_picture_of_a_page_goes_with_the_answer() {
        let t = tempfile::tempdir().unwrap();
        let (mut tx, r, h) = server(t.path(), "");
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{{"name":"browser_look"}}}}"#).unwrap();
        let a = wait_take(t.path());
        reply(t.path(), "w1-1", a.n, "The page".into(), false, Some("QUJD".into())).unwrap();
        let v = line(&r);
        assert_eq!(v["result"]["content"][1], json!({ "type": "image", "data": "QUJD", "mimeType": "image/jpeg" }));
        drop(tx);
        h.join().unwrap();
    }

    #[test]
    fn a_call_the_program_gave_up_on_is_told_to_nova() {
        let t = tempfile::tempdir().unwrap();
        let (mut tx, _r, h) = server(t.path(), "builder");
        for id in [1, 2] {
            writeln!(tx, r#"{{"jsonrpc":"2.0","id":{id},"method":"tools/call","params":{{"name":"get_work"}}}}"#).unwrap();
            let a = wait_take(t.path());
            assert_eq!(a.tool, "get_work");
            if id == 1 {
                writeln!(tx, r#"{{"jsonrpc":"2.0","method":"notifications/cancelled","params":{{"requestId":1}}}}"#).unwrap();
                assert_eq!(wait_take(t.path()), Ask { tool: "off".into(), args: Value::Null, ..a });
            }
        }
        // the program ends
        drop(tx);
        h.join().unwrap();
        assert_eq!(wait_take(t.path()).tool, "off");
    }

    /// What is told to Nova in a while: an off must come once, not twice.
    fn told(dir: &Path) -> Vec<(u64, String)> {
        std::thread::sleep(Duration::from_millis(700));
        take(dir, &ids()).into_iter().map(|a| (a.n, a.tool)).collect()
    }

    #[test]
    fn an_answer_and_a_cancel_in_both_orders() {
        let cancel = r#"{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}"#;
        let get = |id: u64| format!(r#"{{"jsonrpc":"2.0","id":{id},"method":"tools/call","params":{{"name":"get_work"}}}}"#);
        for first in ["answer", "cancel", "together"] {
            let t = tempfile::tempdir().unwrap();
            let (mut tx, r, h) = server(t.path(), "maker");
            writeln!(tx, "{}", get(1)).unwrap();
            let n = wait_take(t.path()).n;
            match first {
                // it was written to the program, which had given up a moment before and drops it
                "answer" => {
                    reply(t.path(), "w1-1", n, "the task".into(), false, None).unwrap();
                    assert_eq!(line(&r)["id"], 1);
                    writeln!(tx, "{cancel}").unwrap();
                }
                "cancel" => {
                    writeln!(tx, "{cancel}").unwrap();
                    writeln!(tx, r#"{{"jsonrpc":"2.0","id":9,"method":"ping"}}"#).unwrap();
                    assert_eq!(line(&r)["id"], 9);
                    reply(t.path(), "w1-1", n, "the task".into(), false, None).unwrap();
                }
                _ => {
                    reply(t.path(), "w1-1", n, "the task".into(), false, None).unwrap();
                    writeln!(tx, "{cancel}").unwrap();
                }
            }
            assert_eq!(told(t.path()), [(n, "off".to_string())], "{first}");
            // a cancel that comes twice, and the next call
            writeln!(tx, "{cancel}").unwrap();
            writeln!(tx, "{}", get(2)).unwrap();
            assert_eq!(told(t.path()), [(n + 1, "get_work".to_string())], "{first}");
            drop(tx);
            h.join().unwrap();
        }
    }

    #[test]
    fn a_late_cancel_of_answered_calls_tells_nothing() {
        let t = tempfile::tempdir().unwrap();
        let (mut tx, r, h) = server(t.path(), "maker");
        let cancel = |id: u64| format!(r#"{{"jsonrpc":"2.0","method":"notifications/cancelled","params":{{"requestId":{id}}}}}"#);
        let one = |tx: &mut std::io::PipeWriter, id: u64, answered: bool| {
            writeln!(tx, r#"{{"jsonrpc":"2.0","id":{id},"method":"tools/call","params":{{"name":"get_work"}}}}"#).unwrap();
            let n = wait_take(t.path()).n;
            if answered {
                reply(t.path(), "w1-1", n, "the task".into(), false, None).unwrap();
                assert_eq!(line(&r)["id"], id);
            }
            n
        };
        for id in 1..=3 {
            one(&mut tx, id, true);
        }
        let n = one(&mut tx, 4, false);
        // the next call came, so the program had read these; and the one that waits goes on
        for id in 1..=3 {
            writeln!(tx, "{}", cancel(id)).unwrap();
        }
        assert_eq!(told(t.path()), []);
        reply(t.path(), "w1-1", n, "the last".into(), false, None).unwrap();
        assert_eq!(line(&r)["id"], 4);
        // no next call, but long after its answer
        std::thread::sleep(LATE + Duration::from_millis(200));
        for id in 1..=4 {
            writeln!(tx, "{}", cancel(id)).unwrap();
        }
        assert_eq!(told(t.path()), []);
        drop(tx);
        h.join().unwrap();
        assert_eq!(told(t.path()), []);
    }

    #[test]
    fn a_cancel_is_told_before_the_next_call() {
        let t = tempfile::tempdir().unwrap();
        let (mut tx, r, h) = server(t.path(), "maker");
        for id in 1..=20 {
            writeln!(tx, r#"{{"jsonrpc":"2.0","id":{id},"method":"tools/call","params":{{"name":"get_work"}}}}"#).unwrap();
            writeln!(tx, r#"{{"jsonrpc":"2.0","method":"notifications/cancelled","params":{{"requestId":{id}}}}}"#).unwrap();
        }
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":99,"method":"ping"}}"#).unwrap();
        assert_eq!(line(&r)["id"], 99);
        // all of it is there already, each call before its off
        let l = take(t.path(), &ids());
        assert_eq!(l.len(), 40);
        for c in l.chunks(2) {
            assert_eq!((c[0].n, c[0].tool.as_str(), c[1].tool.as_str()), (c[1].n, "get_work", "off"));
        }
        assert_eq!(told(t.path()), []);
        drop(tx);
        h.join().unwrap();
    }

    #[test]
    fn an_answer_the_program_cannot_be_given_is_told_to_nova() {
        struct Shut;
        impl Write for Shut {
            fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
                Err(std::io::ErrorKind::BrokenPipe.into())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let t = tempfile::tempdir().unwrap();
        let (rx, mut tx) = std::io::pipe().unwrap();
        let w = Window { dir: t.path().into(), id: "w1-1".into(), key: "k".into(), role: "maker".into(), has: String::new() };
        let h = std::thread::spawn(move || serve(w, std::io::BufReader::new(rx), Arc::new(Mutex::new(Box::new(Shut)))));
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{{"name":"get_work"}}}}"#).unwrap();
        let n = wait_take(t.path()).n;
        reply(t.path(), "w1-1", n, "the task".into(), false, None).unwrap();
        assert_eq!(told(t.path()), [(n, "off".to_string())]);
        drop(tx);
        h.join().unwrap();
    }

    #[test]
    fn each_role_has_only_its_own_tools() {
        let with = |r, has| tools(r, has).as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        let names = |r| with(r, "ask");
        assert_eq!(names(""), ["ask_agent"]);
        assert!(with("", "").is_empty());
        assert_eq!(with("", "browser")[0], "browser_open");
        assert_eq!((with("", "ask,browser").len(), with("builder", "browser").len()), (9, 11));
        assert!(with("none", "ask,browser").is_empty());
        assert_eq!(with("manager", "browser"), names("manager"));
        assert_eq!(names("manager"), ["get_work", "set_plan", "give_task", "answer_builder", "ship", "goal_met"]);
        let give = tools("manager", "").as_array().unwrap()[2]["inputSchema"].clone();
        assert!(give["properties"]["number"].is_object() && give["properties"]["tasks_total"].is_null());
        assert_eq!(names("builder"), ["get_work", "finish_work", "ask_orchestrator"]);
        for r in ["helper", "reviewer"] {
            assert_eq!(names(r), ["get_work", "finish_work"]);
        }
        // only the reviewer says what is still not fixed
        let has_still = |r| tools(r, "")[1]["inputSchema"]["properties"]["still"].is_object();
        assert_eq!([has_still("helper"), has_still("builder"), has_still("reviewer")], [false, false, true]);
        assert!(names("none").is_empty());
        let t = tempfile::tempdir().unwrap();
        let w = Window { dir: t.path().into(), id: "w1".into(), key: "k".into(), role: "helper".into(), has: String::new() };
        let r = begin(&w, 1, &json!({ "name": "ask_agent" })).unwrap_err();
        assert_eq!(r["isError"], true);
        assert!(take(t.path(), &ids()).is_empty());
    }

    fn names(role: &str, has: &str) -> Vec<String> {
        tools(role, has).as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect()
    }
    fn input(role: &str, tool: &str) -> Value {
        tools(role, "").as_array().unwrap().iter().find(|t| t["name"] == tool).unwrap()["inputSchema"].clone()
    }

    #[test]
    fn a_team_with_several_builders_has_tools_by_role() {
        assert_eq!(
            names("lead", "ask"),
            ["get_work", "ask_user", "set_plan", "answer", "tell", "give_file", "change_task", "accept", "ship", "goal_met", "next_goal"]
        );
        assert_eq!(names("maker", "ask"), ["get_work", "ask_user", "open_reviewers", "finish_work", "ask_opener", "answer", "tell"]);
        assert_eq!(names("checker", "ask"), ["get_work", "ask_user", "finish_work", "ask_opener", "tell"]);
        assert_eq!(names("joiner", "ask"), ["get_work", "ask_user", "finish_work", "ask_opener"]);
        // the browser as in the team of today: not for the one who only plans
        assert_eq!(names("lead", "browser"), names("lead", ""));
        for r in ["maker", "checker", "joiner"] {
            assert!(names(r, "browser").contains(&"browser_open".to_string()), "{r}");
        }
    }

    #[test]
    fn a_team_with_several_builders_says_what_its_tools_need() {
        let need = |r, t| input(r, t)["required"].clone();
        for r in ["lead", "maker", "checker", "joiner"] {
            assert_eq!(need(r, "ask_user"), json!(["question", "choices"]), "{r}");
            assert_eq!(need(r, "get_work"), json!([]), "{r}");
            assert_eq!(need(r, if r == "lead" { "goal_met" } else { "ask_opener" }).as_array().unwrap().len(), 1, "{r}");
        }
        assert_eq!(need("lead", "set_plan"), json!(["goal_facts", "tasks"]));
        let task = input("lead", "set_plan")["properties"]["tasks"]["items"].clone();
        assert_eq!(task["required"], json!(["id", "title", "task", "files", "needs"]));
        assert_eq!(task["properties"]["files"]["items"]["type"], "string");
        assert_eq!(need("lead", "give_file"), json!(["task", "files"]));
        assert_eq!(need("lead", "change_task"), json!(["task", "text"]));
        assert_eq!(need("lead", "accept"), json!(["task", "reason"]));
        assert_eq!(need("lead", "ship"), json!(["message"]));
        assert_eq!(need("maker", "open_reviewers"), json!(["looks_at"]));
        assert_eq!(need("maker", "finish_work"), json!(["result"]));
        assert_eq!(need("checker", "finish_work"), json!(["result", "problems", "still"]));
        assert_eq!(need("joiner", "finish_work"), json!(["result", "left_out"]));
        assert_eq!(input("joiner", "finish_work")["properties"]["left_out"]["items"]["required"], json!(["file", "reason"]));
        for r in ["lead", "maker"] {
            assert_eq!(need(r, "answer"), json!(["id", "text"]), "{r}");
            assert_eq!(need(r, "tell"), json!(["agent", "text"]), "{r}");
        }
        // a reviewer's note goes to the orchestrator only, so it names nobody
        assert_eq!(input("checker", "tell")["properties"].as_object().unwrap().len(), 1);
        assert_eq!(need("checker", "tell"), json!(["text"]));
    }

    #[test]
    fn a_checker_cannot_open_agents() {
        let t = tempfile::tempdir().unwrap();
        for (role, tool) in [
            ("checker", "open_reviewers"),
            ("checker", "set_plan"),
            ("checker", "answer"),
            ("checker", "ask_agent"),
            ("joiner", "open_reviewers"),
            ("joiner", "tell"),
            ("maker", "set_plan"),
            ("maker", "ship"),
            ("lead", "open_reviewers"),
            ("lead", "ask_agent"),
        ] {
            let w = Window { dir: t.path().into(), id: "w1".into(), key: "k".into(), role: role.into(), has: "ask,browser".into() };
            let r = begin(&w, 1, &json!({ "name": tool, "arguments": { "looks_at": ["x"] } }));
            assert_eq!(r.expect_err("refused")["isError"], true, "{role} {tool}");
        }
        assert!(take(t.path(), &ids()).is_empty());
    }

    #[test]
    fn files_that_are_not_requests_are_left_or_dropped() {
        let t = tempfile::tempdir().unwrap();
        for (f, s) in [("w1.json", "{}"), ("w1.5.ask", "nope"), ("x.6.ask", r#"{"id":"../x","n":6,"tool":"get_work"}"#)] {
            std::fs::write(t.path().join(f), s).unwrap();
        }
        assert!(take(t.path(), &ids()).is_empty());
        assert!(t.path().join("w1.json").exists() && !t.path().join("w1.5.ask").exists());
        assert!(reply(t.path(), "../x", 1, String::new(), false, None).is_err());
        reply(t.path(), "w1", 1, "a".into(), false, None).unwrap();
        reply(t.path(), "w2", 1, "א".repeat(CAP), true, None).unwrap();
        forget(t.path(), Some("w1"));
        assert!(!t.path().join("w1.1.ans").exists() && t.path().join("w2.1.ans").exists());
        // another Nova's: its call is not taken, and only what is a day old goes at a start
        std::fs::write(t.path().join("other.1.ask"), r#"{"id":"other","n":1,"tool":"get_work"}"#).unwrap();
        assert!(take(t.path(), &ids()).is_empty());
        let day = std::time::SystemTime::now() - Duration::from_secs(90_000);
        std::fs::File::options().write(true).open(t.path().join("w2.1.ans")).unwrap().set_modified(day).unwrap();
        forget(t.path(), None);
        assert!(!t.path().join("w2.1.ans").exists() && t.path().join("other.1.ask").exists() && t.path().join("w1.json").exists());
    }

    #[test]
    fn claude_reads_the_tool_from_a_file() {
        let t = tempfile::tempdir().unwrap();
        let c = config(t.path(), Path::new(r"C:\Program Files\Nova\nova.exe")).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&c.config).unwrap()).unwrap();
        assert_eq!(v["mcpServers"]["nova"]["command"], "C:/Program Files/Nova/nova.exe");
        assert_eq!(v["mcpServers"]["nova"]["args"][0], ARG);
        assert!(!c.config.contains('\\'));
    }

    #[test]
    fn own_call_finds_the_tool_in_a_script() {
        assert!(own_call("mcp__nova__get_work", ""));
        for i in ["const r = await tools.mcp__nova__get_work({}); text(r)", "tools.get_work()", "await tools.mcp__nova__ship({message:\"x\"})", r#"{"tool":"ask_user"}"#] {
            assert!(own_call("exec", i), "{i}");
        }
        for i in ["", "await tools.exec_command({cmd:\"npm test\"})", "git commit -m 'ship the answer'", "forget_work()", "get_worker()", "tools.mcp__nova__browser_open({})"] {
            assert!(!own_call("exec", i), "{i}");
        }
    }

    #[test]
    fn own_tool_knows_prefixed_names() {
        for n in ["get_work", "mcp__nova__get_work", "mcp__nova__ask_user", "set_plan", "mcp__nova__open_reviewers", "mcp__nova__finish_work"] {
            assert!(own_tool(n), "{n}");
        }
        for n in ["Bash", "exec", "Read", "", "mcp__nova__", "mcp__nova__browser_open", "forget_work", "mcp__other__show_answer"] {
            assert!(!own_tool(n), "{n}");
        }
    }
}
