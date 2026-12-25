//! Agents working together. `helm.exe --team-tool` is a small MCP server (JSON lines on stdin and stdout) that Claude,
//! Codex or OpenCode starts in its Helm window. A tool call becomes a request file in the agents folder, which Helm
//! watches (`<window>.<n>.ask`); the call waits for Helm's reply (`<window>.<n>.ans`). A call the program gave up on
//! leaves `<window>.<n>.off`. Files are removed once read. They hold tasks and answers, so nothing of them is logged.
//! The same server has the tools for Helm's inner browser (browser.rs); the page asks the user before an agent uses it.

use std::collections::HashSet;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::agents;

pub const ARG: &str = "--team-tool";
/// What this window may do: empty (ask for help), `helper`, `builder`, `reviewer` or `manager`.
const ENV_ROLE: &str = "HELM_TEAM_ROLE";
/// The window's own random word: a request without it is ignored by the page.
const ENV_KEY: &str = "HELM_TEAM_KEY";
/// What else this window has: `ask` (ask_agent) and `browser`, with a comma between.
const ENV_TOOLS: &str = "HELM_AGENT_TOOLS";
const CONFIG: &str = "helm-tool.mcp";
/// The largest request or reply.
const CAP: usize = 256 * 1024;
/// The largest picture of a page.
const PICTURE: usize = 3 * 1024 * 1024;
const POLL: Duration = Duration::from_millis(250);
/// A step in the browser is quick, and there are many of them.
const POLL_STEP: Duration = Duration::from_millis(80);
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
        // another Helm's window: that Helm takes it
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

/// What a window left behind (it closed), or with no window what is older than a day (Helm starts): another Helm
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
    let text = json!({ "mcpServers": { "helm": { "command": exe, "args": [ARG] } } }).to_string();
    if std::fs::read_to_string(&file).ok().as_deref() != Some(&text) {
        put(&file, &text)?;
    }
    Ok(Tool { config: file.to_string_lossy().replace('\\', "/"), exe })
}

/// The tools of Helm's inner browser.
fn browser_tools() -> Vec<Value> {
    let tool = |name: &str, d: &str, props: Value, req: &[&str]| {
        json!({ "name": name, "description": d,
            "inputSchema": { "type": "object", "properties": props, "required": req } })
    };
    let n = || json!({ "type": "integer", "minimum": 1, "description": "The item's number in the last reading of the page" });
    vec![
        tool("browser_open", "Open a web page in Helm's own browser, beside this window, where the user sees it. Use it to look at a page or to try one, such as a local dev server. Helm asks the user the first time for each site. Gives the page's text and what can be used on it, by number. After every step below you get what shows on the screen, with new numbers.", json!({ "url": { "type": "string", "description": "The whole address, with http or https" } }), &["url"]),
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
        if has("browser") && !matches!(role, "manager" | "none") {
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
    let get = || tool("get_work", "Wait for your next work from Helm. Call it first.", json!({}), &[]);
    match role {
        "" => json!([tool(
            "ask_agent",
            "Ask another AI agent for help in this project, such as a review or a second opinion, and wait for its answer. Use it when the user asks for another agent's help. Helm asks the user first and opens the agent in its own window. The agent does not see this conversation: put everything it needs in the task. It can take many minutes.",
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
                "Answer the builder's question about its task, and wait for the review as with give_task. Only when Helm gave you a question.",
                json!({ "answer": text("Your whole answer. The builder sees only this text") }),
                &["answer"]
            ),
            tool(
                "ship",
                "Commit all changes in the project and push them. Helm does it, the way the user set for this project, and asks the user first: they may say no. Only after the last review found nothing left to fix. Waits for the answer.",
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
        _ => json!([]),
    }
}

struct Window {
    dir: PathBuf,
    id: String,
    key: String,
    role: String,
    has: String,
}

type Out = Arc<Mutex<Box<dyn Write + Send>>>;

fn send(out: &Out, v: &Value) {
    if let Ok(mut o) = out.lock() {
        let _ = writeln!(o, "{v}").and_then(|()| o.flush());
    }
}

fn result(text: &str, error: bool, image: Option<String>) -> Value {
    let mut c = vec![json!({ "type": "text", "text": text })];
    c.extend(image.map(|i| json!({ "type": "image", "data": i, "mimeType": "image/jpeg" })));
    json!({ "content": c, "isError": error })
}

/// One tool call: the request goes out, and the reply is waited for however long it takes.
fn call(w: &Window, n: u64, p: &Value, out: &Out, off: &dyn Fn() -> bool) -> Option<Value> {
    let name = p["name"].as_str().unwrap_or("");
    if !tools(&w.role, &w.has).as_array().is_some_and(|l| l.iter().any(|t| t["name"] == name)) {
        return Some(result("There is no such tool in this window.", true, None));
    }
    let mut a = Ask { id: w.id.clone(), n, key: w.key.clone(), tool: name.into(), args: p["arguments"].clone() };
    if let Err(e) = ask(&w.dir, &a) {
        return Some(result(&e, true, None));
    }
    let file = w.dir.join(format!("{}.{n}.ans", w.id));
    let token = &p["_meta"]["progressToken"];
    let (t0, mut told) = (Instant::now(), Instant::now());
    loop {
        if let Some(r) = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str::<Answer>(&t).ok()) {
            let _ = std::fs::remove_file(&file);
            return Some(result(&r.text, r.error, r.image));
        }
        if off() {
            a.tool = "off".into();
            a.args = Value::Null;
            let _ = ask(&w.dir, &a);
            return None;
        }
        if !token.is_null() && told.elapsed() >= ALIVE {
            told = Instant::now();
            send(out, &json!({ "jsonrpc": "2.0", "method": "notifications/progress",
                "params": { "progressToken": token, "progress": t0.elapsed().as_secs() } }));
        }
        std::thread::sleep(if name.starts_with("browser_") { POLL_STEP } else { POLL });
    }
}

fn serve(w: Window, input: impl BufRead, out: Out) {
    let w = Arc::new(w);
    // the ids of calls the program gave up on; `ended` once it is gone
    let gone: Arc<Mutex<(HashSet<String>, bool)>> = Arc::default();
    let mut n = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let mut running = Vec::new();
    for line in input.lines() {
        let Ok(line) = line else { break };
        let Ok(m) = serde_json::from_str::<Value>(&line) else { continue };
        let id = m["id"].clone();
        let ok = |r: Value| send(&out, &json!({ "jsonrpc": "2.0", "id": id, "result": r }));
        match m["method"].as_str().unwrap_or("") {
            "initialize" => ok(json!({
                "protocolVersion": m["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "helm", "version": env!("CARGO_PKG_VERSION") } })),
            "ping" => ok(json!({})),
            "tools/list" => ok(json!({ "tools": tools(&w.role, &w.has) })),
            "tools/call" => {
                n += 1;
                let (w, out, gone, k) = (w.clone(), out.clone(), gone.clone(), n);
                running.push(std::thread::spawn(move || {
                    let me = id.to_string();
                    let off = || gone.lock().is_ok_and(|g| g.1 || g.0.contains(&me));
                    if let Some(r) = call(&w, k, &m["params"], &out, &off) {
                        send(&out, &json!({ "jsonrpc": "2.0", "id": id, "result": r }));
                    }
                }));
            }
            "notifications/cancelled" => {
                if let Ok(mut g) = gone.lock() {
                    g.0.insert(m["params"]["requestId"].to_string());
                }
            }
            _ if !id.is_null() => send(
                &out,
                &json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "not supported" } }),
            ),
            _ => {}
        }
    }
    if let Ok(mut g) = gone.lock() {
        g.1 = true;
    }
    for t in running {
        let _ = t.join();
    }
}

/// Tool mode: `Some(exit code)` when an agent started Helm as its tool, `None` for a normal launch.
pub fn main() -> Option<i32> {
    if std::env::args().nth(1)? != ARG {
        return None;
    }
    let var = |k: &str| std::env::var(k).unwrap_or_default();
    let mut w = Window { dir: var(agents::ENV_DIR).into(), id: var(agents::ENV_ID), key: var(ENV_KEY), role: var(ENV_ROLE), has: var(ENV_TOOLS) };
    // outside a Helm window, or one without the feature: a server with nothing to offer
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
    fn a_call_waits_for_helms_reply() {
        let t = tempfile::tempdir().unwrap();
        let (mut tx, r, h) = server(t.path(), "");
        writeln!(tx, r#"{{"jsonrpc":"2.0","id":1,"method":"initialize","params":{{"protocolVersion":"2025-06-18"}}}}"#).unwrap();
        assert_eq!(line(&r)["result"]["serverInfo"]["name"], "helm");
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
    fn a_call_the_program_gave_up_on_is_told_to_helm() {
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
        let out: Out = Arc::new(Mutex::new(Box::new(std::io::sink())));
        let r = call(&w, 1, &json!({ "name": "ask_agent" }), &out, &|| false).unwrap();
        assert_eq!(r["isError"], true);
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
        // another Helm's: its call is not taken, and only what is a day old goes at a start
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
        let c = config(t.path(), Path::new(r"C:\Program Files\Helm\helm.exe")).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&c.config).unwrap()).unwrap();
        assert_eq!(v["mcpServers"]["helm"]["command"], "C:/Program Files/Helm/helm.exe");
        assert_eq!(v["mcpServers"]["helm"]["args"][0], ARG);
        assert!(!c.config.contains('\\'));
    }
}
