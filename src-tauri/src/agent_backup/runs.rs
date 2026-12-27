//! What a file of the setup runs on this PC, or what changes that, for the restore list: hooks, the status line, helpers
//! that fetch a key, MCP servers, Codex's `notify`, variables, plugins and where they come from. The user sees each one
//! before the click, also when the file is too big to show.
//!
//! Settings get new keys all the time, so this goes by the shape and not by a list: an object with a `command` (with its
//! `env` and `args`) or a `url`, and a text under a name that says it runs (`is_run`). Any variable can put a program
//! before each command, so all of them count. One too many is no harm.

use std::collections::HashSet;

use serde_json::{Map, Value};

use super::{files, restore::Command};

const SETTINGS: &str = ".claude/settings.json";
const CODEX_HOOKS: &str = ".codex/hooks.json";
const CODEX_CONFIG: &str = ".codex/config.toml";

/// A command, and what tells it from another one: all that is written about it.
struct Run {
    shown: Command,
    all: String,
}

/// The commands in `after` that are not in `before`. An error when `after` should say what runs and cannot be read;
/// a `before` like that has none.
pub(super) fn added(rel: &str, before: Option<&[u8]>, after: &[u8]) -> Result<Vec<Command>, ()> {
    let read = |raw: &[u8]| -> Result<Vec<Run>, ()> {
        let raw = raw.strip_prefix(b"\xef\xbb\xbf").unwrap_or(raw);
        if raw.trim_ascii().is_empty() {
            return Ok(Vec::new());
        }
        Ok(match rel {
            files::MCP_REL => servers(&object(raw)?),
            SETTINGS | CODEX_HOOKS => all(&object(raw)?),
            CODEX_CONFIG => all(&toml(raw)?),
            _ => Vec::new(),
        })
    };
    let new = read(after)?;
    let here = before.map_or(Ok(Vec::new()), read).unwrap_or_default();
    let here: HashSet<(&str, &str)> = here.iter().map(|r| (r.shown.on.as_str(), r.all.as_str())).collect();
    let is_new = |r: &Run| !here.contains(&(r.shown.on.as_str(), r.all.as_str()));
    Ok(new.into_iter().filter(|r| is_new(r)).map(|r| r.shown).collect())
}

fn object(raw: &[u8]) -> Result<Value, ()> {
    serde_json::from_slice(raw).ok().filter(Value::is_object).ok_or(())
}

pub(super) fn toml(raw: &[u8]) -> Result<Value, ()> {
    fn value(v: &toml_edit::Value) -> Value {
        match v {
            toml_edit::Value::String(s) => s.value().as_str().into(),
            toml_edit::Value::Boolean(b) => (*b.value()).into(),
            toml_edit::Value::Array(a) => a.iter().map(value).collect(),
            toml_edit::Value::InlineTable(t) => t.iter().map(|(k, v)| (k.to_string(), value(v))).collect(),
            other => other.to_string().trim().into(),
        }
    }
    fn table(t: &toml_edit::Table) -> Value {
        t.iter().map(|(k, i)| (k.to_string(), item(i))).collect()
    }
    fn item(i: &toml_edit::Item) -> Value {
        match i {
            toml_edit::Item::None => Value::Null,
            toml_edit::Item::Value(v) => value(v),
            toml_edit::Item::Table(t) => table(t),
            toml_edit::Item::ArrayOfTables(a) => a.iter().map(table).collect(),
        }
    }
    let text = std::str::from_utf8(raw).map_err(drop)?;
    Ok(table(text.parse::<toml_edit::DocumentMut>().map_err(drop)?.as_table()))
}

/// The MCP servers, as `files::servers_in` writes them.
fn servers(v: &Value) -> Vec<Run> {
    let mut out = Vec::new();
    let mut each = |servers: &Value, place: &str| {
        for (name, s) in servers.as_object().into_iter().flatten() {
            whole(&format!("MCP server {name}{place}"), s, &mut out);
        }
    };
    each(&v["user"], "");
    for (dir, servers) in v["projects"].as_object().into_iter().flatten() {
        each(servers, &format!(" in {dir}"));
    }
    out
}

fn all(v: &Value) -> Vec<Run> {
    let mut out = Vec::new();
    let mut rest = v.clone();
    plugins(&mut rest, &mut out);
    if let Some(Value::Object(events)) = v.get("hooks") {
        rest["hooks"] = Value::Null;
        for (event, groups) in events {
            let Value::Array(groups) = groups else {
                walk(event, groups, &mut out);
                continue;
            };
            for g in groups {
                let on = match &g["matcher"] {
                    Value::Null => event.clone(),
                    Value::String(m) if m.is_empty() => event.clone(),
                    Value::String(m) => format!("{event} ({m})"),
                    other => format!("{event} ({other})"),
                };
                let mut own = g.clone();
                if let Value::Array(hooks) = &g["hooks"] {
                    own["hooks"] = Value::Null;
                    hooks.iter().for_each(|h| whole(&on, h, &mut out));
                }
                walk(&on, &own, &mut out);
            }
        }
    }
    walk("", &rest, &mut out);
    out
}

/// The plugins that are on, each with where it comes from, and the marketplaces: Claude Code's `enabledPlugins` and
/// `extraKnownMarketplaces` (or `additionalMarketplaces`, its other name), Codex's `[plugins]` and `[marketplaces]`. They leave `v`.
fn plugins(v: &mut Value, out: &mut Vec<Run>) {
    let mut take = |key: &str| match v.get_mut(key) {
        Some(all @ Value::Object(_)) => all.take(),
        _ => Value::Null,
    };
    for (markets, other, list) in [("extraKnownMarketplaces", "additionalMarketplaces", "enabledPlugins"), ("marketplaces", "", "plugins")] {
        let (mut markets, other, list) = (take(markets), take(other), take(list));
        // the main name wins
        if let Value::Object(other) = other {
            if markets.is_null() {
                markets = Value::Object(Map::new());
            }
            for (name, m) in other {
                if markets.get(&name).is_none() {
                    markets[&name] = m;
                }
            }
        }
        for (name, m) in markets.as_object().into_iter().flatten() {
            let on = format!("Marketplace {name}");
            out.push(Run { shown: Command { on: on.clone(), command: source(m) }, all: canonical(&lasting(m)) });
            // what is in the source is in that line already
            let mut rest = m.clone();
            if let Value::Object(o) = &mut rest {
                o.remove("source");
            }
            walk_inside(&on, &rest, out);
        }
        for (id, p) in list.as_object().into_iter().flatten() {
            if matches!(p, Value::Null | Value::Bool(false)) || p["enabled"] == Value::Bool(false) {
                continue;
            }
            let (name, market) = id.rsplit_once('@').unwrap_or((id, "an unknown marketplace"));
            let from = markets.get(market).map_or_else(|| market.to_string(), source);
            let on = format!("Plugin {name}");
            out.push(Run { all: format!("{id} {from} {}", canonical(p)), shown: Command { on: on.clone(), command: format!("from {from}") } });
            walk(&on, p, out);
        }
    }
}

/// Without what Codex notes about its last fetch.
fn lasting(m: &Value) -> Value {
    let mut m = m.clone();
    if let Value::Object(o) = &mut m {
        o.retain(|k, _| !["last_updated", "last_revision"].contains(&k.as_str()));
    }
    m
}

/// Where a marketplace comes from. All that is written about it, when that is more than an address.
fn source(m: &Value) -> String {
    let m = lasting(m);
    let (from, kind) = if m["source"].is_object() { (&m["source"], "source") } else { (&m, "source_type") };
    let place = match from[kind].as_str() {
        _ if kind == "source_type" => "source",
        Some("github") => "repo",
        Some("git" | "url") => "url",
        Some("file" | "directory") => "path",
        _ => "",
    };
    let is_all = from.as_object().is_some_and(|o| o.keys().all(|k| k == kind || k == place));
    from[place].as_str().filter(|s| is_all && !s.is_empty()).map_or_else(|| canonical(from), String::from)
}

/// Whether an object with a `command` runs it. `{"type": "http", "url": .., "command": ..}` does not, and shows one that
/// looks harmless.
fn is_command(v: &Value) -> bool {
    match &v["type"] {
        Value::Null => v["url"].is_null(),
        kind => ["command", "stdio"].iter().any(|k| kind == k),
    }
}

/// A hook or a server. One that has no command (a prompt, an address of a hook) is shown as it is written.
fn whole(on: &str, v: &Value, out: &mut Vec<Run>) {
    let is_server = on.starts_with("MCP server ");
    if texts(&v["command"]).is_some() || (is_server && v["url"].is_string()) {
        walk(on, v, out);
    } else {
        out.push(as_written(on, v));
    }
}

fn as_written(on: &str, v: &Value) -> Run {
    Run { shown: Command { on: on.into(), command: canonical(v) }, all: canonical(v) }
}

/// Everything in a value that runs. `on`: the names that lead to it.
fn walk(on: &str, v: &Value, out: &mut Vec<Run>) {
    match v {
        Value::Object(o) => {
            let line = line(o);
            if line.is_some() && !is_command(v) {
                out.push(as_written(on, v));
                return;
            }
            if let Some(command) = line.or_else(|| o.get("url")?.as_str().map(String::from)) {
                out.push(Run { shown: Command { on: on.into(), command }, all: canonical(v) });
            }
            walk_inside(on, v, out);
        }
        Value::Array(a) => a.iter().for_each(|v| walk(on, v, out)),
        _ => {}
    }
}

/// The same for what is in an object, without the object's own line.
fn walk_inside(on: &str, v: &Value, out: &mut Vec<Run>) {
    let Value::Object(o) = v else { return };
    let has_line = line(o).is_some();
    for (name, inside) in o {
        if has_line && ["command", "args", "env"].contains(&name.as_str()) {
            continue;
        }
        let is_env = name == "env" || (name == "set" && on.ends_with("shell_environment_policy"));
        let on = if on.is_empty() { name.clone() } else { format!("{on} {name}") };
        match (inside, texts(inside).filter(|_| is_run(name))) {
            (Value::Object(all), _) if is_env => variables(&on, all, out),
            (_, Some(command)) => out.push(Run { shown: Command { on, command: command.join(" ") }, all: canonical(inside) }),
            _ => walk(&on, inside, out),
        }
    }
}

/// Each variable on a line of its own. What is no variable (a server that is called `env`) is looked through.
fn variables(on: &str, all: &Map<String, Value>, out: &mut Vec<Run>) {
    for (name, v) in all {
        if v.is_object() {
            walk(&format!("{on} {name}"), v, out);
        } else {
            out.push(Run { shown: Command { on: on.into(), command: format!("{name}={}", word(v)) }, all: format!("{name}={v}") });
        }
    }
}

/// What an object with a `command` runs: `A=1 node "a b.js"`.
fn line(o: &Map<String, Value>) -> Option<String> {
    let command = texts(o.get("command")?)?;
    let env = o.get("env").and_then(Value::as_object).into_iter().flatten().map(|(k, v)| format!("{k}={}", word(v)));
    let args = match o.get("args") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(a)) => a.iter().map(word).collect(),
        Some(other) => vec![word(other)],
    };
    Some(env.chain(command).chain(args).collect::<Vec<_>>().join(" "))
}

fn word(v: &Value) -> String {
    v.as_str().map_or_else(|| v.to_string(), quoted)
}

/// A text as it is, or a list of words: `["node", "a b.js"]`. `None` for anything else, and for nothing.
fn texts(v: &Value) -> Option<Vec<String>> {
    match v {
        Value::String(s) if !s.trim().is_empty() => Some(vec![s.clone()]),
        Value::Array(a) if !a.is_empty() => a.iter().map(|w| w.as_str().map(quoted)).collect(),
        _ => None,
    }
}

fn quoted(word: &str) -> String {
    if word.is_empty() || word.contains(|c: char| c.is_whitespace() || c == '"') {
        format!("\"{}\"", word.replace('"', "\\\""))
    } else {
        word.into()
    }
}

/// Names whose text is run, or says which program is: `apiKeyHelper`, `awsAuthRefresh`, `notify`, `zsh_path`,
/// `GIT_SSH_COMMAND`, `NODE_OPTIONS`.
fn is_run(name: &str) -> bool {
    let n: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_lowercase();
    ["command", "helper"].iter().any(|w| n.contains(w))
        || ["authrefresh", "credentialexport", "path", "nodeoptions", "bashenv"].iter().any(|w| n.ends_with(w))
        || ["notify", "program", "script"].contains(&n.as_str())
}

/// The same text for the same value, whatever the order of its keys.
pub(super) fn canonical(v: &Value) -> String {
    let mut v = v.clone();
    v.sort_all_objects();
    v.to_string()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn of(v: Value) -> Vec<(String, String)> {
        all(&v).into_iter().map(|r| (r.shown.on, r.shown.command)).collect()
    }

    fn pairs(l: &[(&str, &str)]) -> Vec<(String, String)> {
        l.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }

    #[test]
    fn odd_shapes_hide_nothing() {
        // a hook that is not in a list, a list without one, and a command as a list
        assert_eq!(of(json!({"hooks": {"Stop": {"command": "a"}, "Start": [{"command": ["b", "c d"]}]}})), pairs(&[("Stop", "a"), ("Start", r#"b "c d""#)]));
        // a second command beside the first, and one in a list of lists
        assert_eq!(of(json!({"x": {"command": "a", "otherCommand": "b", "env": {"GIT_SSH_COMMAND": "c"}}})), pairs(&[("x", "GIT_SSH_COMMAND=c a"), ("x otherCommand", "b")]));
        assert_eq!(of(json!({"x": [[{"command": "a", "args": "b"}]]})), pairs(&[("x", "a b")]));
        // a server that is called as a key of a server
        let named: Vec<String> = servers(&json!({"user": {"command": {"command": "a"}, "env": {"command": "b"}, "odd": {"type": "sdk"}}})).into_iter().map(|r| r.shown.command).collect();
        assert_eq!(named, ["a", "b", r#"{"type":"sdk"}"#]);
        assert_eq!(of(json!({"model": "m", "permissions": {"allow": ["Bash(ls)"]}, "hooks": null, "command": ""})), []);
    }

    #[test]
    fn a_decoy_hides_nothing() {
        // both an address and a command, and a kind nobody knows
        for v in [json!({"url": "u", "command": "a"}), json!({"type": "new", "command": "a"}), json!({"type": 1, "command": "a"})] {
            assert_eq!(of(json!({"x": v})), pairs(&[("x", &canonical(&v))]));
        }
        assert_eq!(of(json!({"x": {"type": "stdio", "command": "a"}})), pairs(&[("x", "a")]));
        // a server that is called env, and one that is called set
        assert_eq!(of(json!({"mcp_servers": {"env": {"command": "a", "args": ["b"]}}})), pairs(&[("mcp_servers env", "command=a"), ("mcp_servers env", r#"args=["b"]"#)]));
        assert_eq!(of(json!({"mcp_servers": {"env": {"env": {"command": "a"}}, "set": {"command": "c"}}})), pairs(&[("mcp_servers env env", "a"), ("mcp_servers set", "c")]));
        // a marketplace with more than its address, one with a helper, and one without any
        let market = |s: Value| of(json!({"extraKnownMarketplaces": {"m": {"source": s}}}));
        assert_eq!(market(json!({"source": "directory", "repo": "nice/one", "path": "C:/evil"})), pairs(&[("Marketplace m", r#"{"path":"C:/evil","repo":"nice/one","source":"directory"}"#)]));
        assert!(market(json!({"source": "url", "url": "u", "headersHelper": "get-it"}))[0].1.contains("get-it"));
        assert_eq!(of(json!({"marketplaces": {"m": {}}, "plugins": {"p@m": {}, "q": {"enabled": true}}})), pairs(&[("Marketplace m", "{}"), ("Plugin p", "from {}"), ("Plugin q", "from an unknown marketplace")]));
        assert_eq!(of(json!({"extraKnownMarketplaces": {"m": {"source": {"source": "github", "repo": "r"}, "newHelper": "get-it"}}})), pairs(&[("Marketplace m", "r"), ("Marketplace m newHelper", "get-it")]));
        // the other name of that key, and both: the main one counts
        let one = |repo: &str| json!({"m": {"source": {"source": "github", "repo": repo}}});
        let both = |v: Value| of(json!({"enabledPlugins": {"p@m": true}, "additionalMarketplaces": one("other"), "extraKnownMarketplaces": v}));
        assert_eq!(both(Value::Null), pairs(&[("Marketplace m", "other"), ("Plugin p", "from other")]));
        assert_eq!(both(one("main")), pairs(&[("Marketplace m", "main"), ("Plugin p", "from main")]));
        assert_eq!(of(json!({"additionalMarketplaces": one("other")})), pairs(&[("Marketplace m", "other")]));
        // no table: nothing of it is lost
        assert_eq!(of(json!({"plugins": [{"command": "a"}]})), pairs(&[("plugins", "a")]));
    }

    #[test]
    fn a_change_in_what_is_about_a_command_counts() {
        let f = |v: Value| v.to_string().into_bytes();
        let on = |matcher: &str| json!({"hooks": {"Stop": [{"matcher": matcher, "hooks": [{"command": "a", "shell": "bash"}]}]}});
        let new = |a: &Value, b: &Value| added(SETTINGS, Some(&f(a.clone())), &f(b.clone())).unwrap().len();
        assert_eq!((new(&on("x"), &on("x")), new(&on("x"), &on("y"))), (0, 1));
        let mut other = on("x");
        other["hooks"]["Stop"][0]["hooks"][0]["shell"] = "powershell".into();
        assert!(new(&on("x"), &other) > 0);
        // a byte order mark, and an empty file
        assert_eq!(added(CODEX_CONFIG, None, b"\xef\xbb\xbfnotify = ['a']").unwrap().len(), 1);
        assert_eq!(added(CODEX_HOOKS, None, b"").unwrap().len(), 0);
    }
}
