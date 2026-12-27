//! What a backup of the agent setup holds, and how a file is made fit to leave its folder.
//!
//! - An allow list (`part_of`): nothing else is saved or restored. Credentials, `.env` files, transcripts, backups,
//!   `node_modules`, links and junctions are refused wherever they are.
//! - `list` looks at names, sizes and times only. It reads two files: the list of installed skills (those are not
//!   copied) and `.claude.json`, whose MCP servers become a file of their own (`MCP_REL`).
//! - `clean` reads one file, checks it for keys and passwords, and writes the home folder as `{{HOME}}`. `restored`
//!   is the way back.
//!
//! The names, the patterns and the tokens of the `claude-config` scripts are all here, so a backup they made goes on
//! and can be restored. Nova adds patterns, the token `{{HOME_FWD}}` and an escape for a token the user wrote.
//! Nothing here logs: a path or a finding is the user's own.

use std::{
    borrow::Cow,
    cell::LazyCell,
    collections::{HashMap, HashSet},
    fs, io,
    io::Read,
    path::{Path, PathBuf},
    sync::LazyLock,
    time::UNIX_EPOCH,
};

use regex::{Captures, Regex, RegexSet};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{IgnoredAny, MapAccess, Visitor},
};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

/// The MCP servers out of `.claude.json`, which is never saved itself.
pub const MCP_REL: &str = ".claude/mcp-servers.json";
/// The list of installed skills.
pub(super) const LOCK_REL: &str = ".agents/.skill-lock.json";
/// A bigger file is not checked, so it is not saved.
pub(super) const MAX: u64 = 5 * 1024 * 1024;

/// Where the setup is. `.agents` is under `home`; `claude` and `codex` may be anywhere and are still saved as
/// `.claude/` and `.codex/`. `.claude.json`: see `claude_json`.
pub struct Roots {
    pub home: PathBuf,
    pub claude: PathBuf,
    pub codex: PathBuf,
}

/// What the user turns on or off by itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Part {
    ClaudeRules,
    ClaudeHooks,
    ClaudeSkills,
    ClaudeMemory,
    CodexRules,
    CodexHooks,
}

/// A file to save. `rel` is its name in the backup (`.claude/hooks/a.js`), `mtime` is ms since 1970. For `MCP_REL`
/// both `size` and `mtime` come from the servers alone (`mtime` is a hash of them, not a time): `.claude.json`
/// changes all day, and its own time would never be the same in two looks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub rel: String,
    pub abs: PathBuf,
    pub size: u64,
    pub mtime: i64,
}

/// `unreadable` names the files and folders Nova could not look at. What is saved at or under one of them is not
/// gone. A name that is in neither list, nor under an unreadable folder, is gone (or its part is off). `.claude` or
/// `.codex` itself is there when that whole folder is missing: a drive that is not plugged in deletes nothing.
#[derive(Debug, Default)]
pub struct Listing {
    pub files: Vec<Found>,
    pub unreadable: Vec<String>,
    /// Own skills that are only links (`.claude/skills/mine`): not saved.
    pub links: Vec<String>,
}

/// Why a file is left out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Why {
    Secret,
    TooBig,
    Unreadable,
    /// It is the old one: a restore could not write it, and the backup's copy must not go for it (mod.rs).
    NotRestored,
    /// An own skill that is a link to a folder somewhere else. Nova does not follow links.
    Link,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Clean {
    Keep(Vec<u8>),
    Out(Why),
}

/// Names that are refused wherever they are (Windows does not care about case, so neither does this), and names
/// Windows would read as another place, a device or another file (`AUTH~1.JSO` is a short name of `auth.json`).
fn refused_name(name: &str) -> bool {
    let n = name.to_lowercase();
    let stem = n.split('.').next().unwrap_or_default().trim_end();
    // `com1` to `com9`; Windows takes `¹`, `²` and `³` for digits, too
    let port = |p: &str| {
        let mut left = stem.strip_prefix(p).unwrap_or_default().chars();
        matches!((left.next(), left.next()), (Some('1'..='9' | '¹' | '²' | '³'), None))
    };
    // what programs write while they run: a log, a database and what is beside it, half a file, the number of a process
    let written = [".log", ".db", ".sqlite", ".sqlite3", ".tmp", ".pyc", ".pid"].iter().any(|e| n.ends_with(e))
        || n.rsplit_once('.').is_some_and(|(_, e)| e.starts_with("db-") || e.starts_with("sqlite-"));
    written
        || matches!(n.as_str(), "" | "node_modules" | ".git" | ".credentials.json" | "auth.json")
        || matches!(n.as_str(), ".venv" | "venv" | "site-packages" | "__pycache__")
        || n.starts_with(".env")
        || n.ends_with(".jsonl")
        || n.contains(".bak")
        // what a Nova that was ended in the middle of a write leaves beside the file (replace.rs)
        || n.contains(".nova-replace-")
        || n.ends_with(['.', ' '])
        || n.contains(|c: char| c.is_control() || r#"\/:*?"<>|"#.contains(c))
        || n.as_bytes().windows(2).any(|w| w[0] == b'~' && w[1].is_ascii_digit())
        || matches!(stem, "nul" | "con" | "prn" | "aux")
        || port("com")
        || port("lpt")
}

fn refused(rel: &str) -> bool {
    let names: Vec<&str> = rel.split('/').collect();
    names.iter().any(|n| refused_name(n))
        || names.windows(2).any(|w| w[0].eq_ignore_ascii_case(".claude-plugin") && w[1].eq_ignore_ascii_case("types"))
}

/// The part a file belongs to. `None`: not on the allow list, so it is never saved and never restored.
pub fn part_of(rel: &str) -> Option<Part> {
    if refused(rel) {
        return None;
    }
    match rel.split('/').collect::<Vec<_>>().as_slice() {
        [".claude", "CLAUDE.md" | "settings.json" | "statusline.js" | "mcp-servers.json"] => Some(Part::ClaudeRules),
        [".claude", "hooks" | "mods", _, ..] => Some(Part::ClaudeHooks),
        [".claude", "skills", skill, _, ..] if !skill.eq_ignore_ascii_case("synced") => Some(Part::ClaudeSkills),
        [".claude", "projects", _, "memory", _, ..] => Some(Part::ClaudeMemory),
        [".agents", ".skill-lock.json"] => Some(Part::ClaudeSkills),
        [".codex", "AGENTS.md" | "config.toml"] | [".codex", "rules", _, ..] => Some(Part::CodexRules),
        [".codex", "hooks.json"] => Some(Part::CodexHooks),
        [".codex", "skills", skill, ..] if !skill.eq_ignore_ascii_case(".system") => Some(Part::CodexHooks),
        _ => None,
    }
}

/// `None` when there is nothing there. Never follows a link: a link is neither a file nor a folder here.
fn stat(p: &Path) -> io::Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(p) {
        Ok(m) => Ok(Some(m)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

impl Listing {
    fn shut(&mut self, rel: &str) {
        self.unreadable.push(rel.to_string());
    }

    /// Whether Claude's or Codex's own folder can be looked into. It may be a link (the user's choice).
    fn root(&mut self, abs: &Path, rel: &str) -> bool {
        let open = fs::read_dir(abs).is_ok();
        if !open {
            self.shut(rel);
        }
        open
    }

    fn add(&mut self, abs: PathBuf, rel: String, m: &fs::Metadata) {
        if !m.is_file() || part_of(&rel).is_none() {
            return;
        }
        let mtime = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64);
        self.files.push(Found { rel, abs, size: m.len(), mtime });
    }

    fn file(&mut self, abs: PathBuf, rel: &str) {
        match stat(&abs) {
            Ok(Some(m)) => self.add(abs, rel.to_string(), &m),
            Ok(None) => {}
            Err(_) => self.shut(rel),
        }
    }

    /// What is in a folder: name, path and data of each entry. Nothing for a link or a folder that is not there.
    fn entries(&mut self, abs: &Path, rel: &str) -> Vec<(String, PathBuf, fs::Metadata)> {
        let mut out = Vec::new();
        let read = (|| -> io::Result<()> {
            if !stat(abs)?.is_some_and(|m| m.is_dir()) {
                return Ok(());
            }
            for e in fs::read_dir(abs)? {
                let e = e?;
                // the name in the backup must lead back to this file
                let Ok(name) = e.file_name().into_string() else {
                    self.shut(&format!("{rel}/{}", e.file_name().to_string_lossy()));
                    continue;
                };
                match e.metadata() {
                    Ok(m) => out.push((name, e.path(), m)),
                    Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                    Err(_) => self.shut(&format!("{rel}/{name}")),
                }
            }
            Ok(())
        })();
        if read.is_err_and(|e| e.kind() != io::ErrorKind::NotFound) {
            self.shut(rel);
        }
        out
    }

    /// Every file under a folder, without the entries of the folder itself that `skip` names.
    fn folder(&mut self, abs: &Path, rel: &str, skip: &dyn Fn(&str) -> bool) {
        for (name, abs, m) in self.entries(abs, rel) {
            let rel = format!("{rel}/{name}");
            if skip(&name) || refused(&rel) {
                continue;
            }
            if m.is_dir() {
                self.folder(&abs, &rel, &|_| false);
            } else {
                self.add(abs, rel, &m);
            }
        }
    }
}

/// Names (lower case) of the skills that `npx skills` installed: a restore installs them again. A name in its list counts
/// only with its folder in `.agents/skills`: without that, a skill of the name is the user's own. An error when the list
/// is there and cannot be read, or is behind a link.
fn installed(home: &Path) -> Result<HashSet<String>, ()> {
    let path = home.join(LOCK_REL);
    // a link whose target is away says nothing about what is in it
    let is_away = |at: &Path| -> Result<bool, ()> {
        Ok(stat(at).map_err(drop)?.is_some_and(|m| m.is_symlink()) && fs::read_dir(at).is_err())
    };
    match stat(&path).map_err(drop)? {
        Some(m) if m.is_file() => {}
        Some(_) => return Err(()),
        None => {
            return if is_away(&home.join(".agents"))? { Err(()) } else { Ok(HashSet::new()) };
        }
    }
    let lock: Value = serde_json::from_slice(&fs::read(&path).map_err(drop)?).map_err(drop)?;
    let folder = home.join(".agents").join("skills");
    if is_away(&folder)? {
        return Err(());
    }
    let mut names = HashSet::new();
    // the list may come from a restored backup: a name that is a path is not looked for
    for name in lock["skills"].as_object().into_iter().flat_map(Map::keys).filter(|n| !refused_name(n)) {
        if stat(&folder.join(name)).map_err(drop)?.is_some() {
            names.insert(name.to_lowercase());
        }
    }
    Ok(names)
}

/// Where Claude Code keeps `.claude.json`: beside the default folder, inside one that `CLAUDE_CONFIG_DIR` names.
pub(super) fn claude_json(r: &Roots) -> PathBuf {
    let plain = |p: &Path| p.to_string_lossy().to_lowercase().split(['\\', '/']).filter(|n| !n.is_empty()).collect::<Vec<_>>().join("/");
    let default = plain(&r.claude) == plain(&r.home.join(".claude"));
    if default { &r.home } else { &r.claude }.join(".claude.json")
}

/// Only what is needed of `.claude.json`. The rest is skipped unread: a project's history may hold half a character
/// (`\ud83d`), which is no text for serde_json.
#[derive(Deserialize)]
struct ClaudeJson {
    #[serde(rename = "mcpServers")]
    servers: Option<Value>,
    projects: Option<Projects>,
}

#[derive(Deserialize)]
struct Project {
    #[serde(rename = "mcpServers")]
    servers: Option<Value>,
}

/// The projects in the order of the file.
struct Projects(Vec<(String, Option<Project>)>);

impl<'de> Deserialize<'de> for Projects {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Each;
        impl<'de> Visitor<'de> for Each {
            type Value = Projects;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("projects by folder")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<Projects, A::Error> {
                let mut all = Vec::new();
                while let Some(one) = m.next_entry()? {
                    all.push(one);
                }
                Ok(Projects(all))
            }
        }
        d.deserialize_map(Each)
    }
}

/// `.claude.json` as it is. `None` when it is not there, an error when it cannot be read, or is a link.
pub(super) fn read_claude_json(r: &Roots) -> Result<Option<Vec<u8>>, ()> {
    let path = claude_json(r);
    match stat(&path).map_err(drop)? {
        Some(m) if m.is_file() => fs::read(&path).map(Some).map_err(drop),
        Some(_) => Err(()),
        None => Ok(None),
    }
}

/// The MCP servers of `.claude.json`, for the user and for each project, as the text of `MCP_REL`. `None` when there
/// are none, an error when the file is there and cannot be read, or is a link.
fn mcp_servers(r: &Roots) -> Result<Option<String>, ()> {
    read_claude_json(r)?.map_or(Ok(None), |raw| servers_in(&raw))
}

/// The same for the bytes of a `.claude.json`.
pub(super) fn servers_in(raw: &[u8]) -> Result<Option<String>, ()> {
    let Some(all) = serde_json::from_slice::<Option<ClaudeJson>>(raw).map_err(drop)? else { return Ok(None) };
    let some = |v: Option<Value>| match v {
        Some(Value::Object(m)) if !m.is_empty() => Some(m),
        _ => None,
    };
    let user = some(all.servers).unwrap_or_default();
    let mut projects: Vec<(String, Map<String, Value>)> = Vec::new();
    let mut seen: HashMap<String, usize> = HashMap::new();
    for (dir, project) in all.projects.map(|p| p.0).unwrap_or_default() {
        let Some(servers) = project.and_then(|p| some(p.servers)) else { continue };
        // `c:/x` and `C:/X` are one folder, and with tokens they could be one key
        let at = *seen.entry(dir.to_lowercase()).or_insert(projects.len());
        if at == projects.len() {
            projects.push((dir, servers));
        } else {
            for (name, server) in servers {
                projects[at].1.entry(name).or_insert(server);
            }
        }
    }
    if user.is_empty() && projects.is_empty() {
        return Ok(None);
    }
    let projects: Map<String, Value> = projects.into_iter().map(|(dir, s)| (dir, s.into())).collect();
    let text = serde_json::to_string_pretty(&json!({ "user": user, "projects": projects })).map_err(drop)?;
    Ok(Some(text + "\n"))
}

/// The files to save now, without the parts in `off`.
pub fn list(r: &Roots, off: &[Part]) -> Listing {
    use Part::*;
    let on = |p: Part| !off.contains(&p);
    let all = |_: &str| false;
    let mut l = Listing::default();
    let claude = [ClaudeRules, ClaudeHooks, ClaudeSkills, ClaudeMemory].into_iter().any(on) && l.root(&r.claude, ".claude");
    let codex = [CodexRules, CodexHooks].into_iter().any(on) && l.root(&r.codex, ".codex");
    if claude && on(ClaudeRules) {
        for name in ["CLAUDE.md", "settings.json", "statusline.js"] {
            l.file(r.claude.join(name), &format!(".claude/{name}"));
        }
        match mcp_servers(r) {
            Ok(Some(text)) => {
                let hash = Sha256::digest(text.as_bytes());
                let mtime = hash.iter().take(8).fold(0, |n: i64, b| (n << 8) | i64::from(*b));
                let abs = claude_json(r);
                l.files.push(Found { rel: MCP_REL.into(), abs, size: text.len() as u64, mtime });
            }
            Ok(None) => {}
            Err(()) => l.shut(MCP_REL),
        }
    }
    if claude && on(ClaudeHooks) {
        for name in ["hooks", "mods"] {
            l.folder(&r.claude.join(name), &format!(".claude/{name}"), &all);
        }
    }
    if claude && on(ClaudeMemory) {
        let rel = ".claude/projects";
        for (name, abs, m) in l.entries(&r.claude.join("projects"), rel) {
            if m.is_dir() && !refused_name(&name) {
                l.folder(&abs.join("memory"), &format!("{rel}/{name}/memory"), &all);
            }
        }
    }
    if codex && on(CodexRules) {
        for name in ["AGENTS.md", "config.toml"] {
            l.file(r.codex.join(name), &format!(".codex/{name}"));
        }
        l.folder(&r.codex.join("rules"), ".codex/rules", &all);
    }
    if codex && on(CodexHooks) {
        l.file(r.codex.join("hooks.json"), ".codex/hooks.json");
    }
    if on(ClaudeSkills) || on(CodexHooks) {
        let installed = installed(&r.home);
        if on(ClaudeSkills) {
            match installed {
                Ok(_) => l.file(r.home.join(LOCK_REL), LOCK_REL),
                Err(()) => l.shut(LOCK_REL),
            }
        }
        for (look, root, rel, own) in [
            (claude && on(ClaudeSkills), &r.claude, ".claude/skills", "synced"),
            (codex && on(CodexHooks), &r.codex, ".codex/skills", ".system"),
        ] {
            if !look {
                continue;
            }
            match &installed {
                Ok(names) => {
                    let skip = |n: &str| n.eq_ignore_ascii_case(own) || names.contains(&n.to_lowercase());
                    for (name, abs, m) in l.entries(&root.join("skills"), rel) {
                        // to a folder, also to one that is away now
                        if m.is_symlink() && !skip(&name) && !refused_name(&name) && !fs::metadata(&abs).is_ok_and(|m| m.is_file()) {
                            l.links.push(format!("{rel}/{name}"));
                        }
                    }
                    l.folder(&root.join("skills"), rel, &skip);
                }
                // which of them are the user's own is not known now: what is saved stays
                Err(()) => l.shut(rel),
            }
        }
    }
    l.files.sort_by(|a, b| a.rel.cmp(&b.rel));
    l.unreadable.sort();
    l.unreadable.dedup();
    l
}

/// Keys and passwords: the patterns of the script (`secrets.js`), in its order. `\b` is the ASCII one, as in
/// JavaScript: a key right after a Hebrew letter is still a key.
///
/// After them, before the last one, shapes that the script does not know.
const PATTERNS: [&str; 22] = [
    r"sk-ant-[A-Za-z0-9_-]{8,}",
    r"(?-u:\b)sk-proj-[A-Za-z0-9_-]{20,}",
    r"(?:^|[^A-Za-z0-9_-])sk-[A-Za-z0-9]{32,}",
    // `ghs_` goes on with a name and a JWT by now
    r"(?-u:\b)gh[oprsu]_[A-Za-z0-9_]{20,}",
    r"(?-u:\b)github_pat_[A-Za-z0-9_]{20,}",
    r"(?-u:\b)npm_[A-Za-z0-9]{36}",
    r"(?-u:\b)hf_[A-Za-z0-9]{30,}",
    r"(?-u:\b)nfp_[A-Za-z0-9]{30,}",
    r"(?-u:\b)AKIA[0-9A-Z]{16}(?-u:\b)",
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    r"(?-u:\b)xox[a-z]-[A-Za-z0-9-]{8,}",
    r"(?-u:\b)AIza[0-9A-Za-z_-]{35}",
    r"(?-u:\b)Bearer [A-Za-z0-9._-]{20,}",
    r"(?-u:\b)sk-or-v1-[A-Za-z0-9]{20,}",
    r"(?-u:\b)[rs]k_(?:live|test)_[A-Za-z0-9]{16,}",
    r"(?-u:\b)glpat-[A-Za-z0-9_-]{16,}",
    r"(?-u:\b)xapp-[A-Za-z0-9-]{16,}",
    r"(?-u:\b)gsk_[A-Za-z0-9]{20,}",
    r"(?-u:\b)eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.",
    r#"(?i)authorization\\*["']?\s*[:=,]\s*\\*["'`]?basic\s+[A-Za-z0-9+/]*[0-9+/=][A-Za-z0-9+/=]*"#,
    r"(?-u:\b)whsec_[A-Za-z0-9+/]{20,}",
    r#"(?i)(api[_-]?key|token|secret|password)["']?\s*[:=]\s*["'][^"'\s]{16,}["']"#,
];
static SECRETS: LazyLock<RegexSet> = LazyLock::new(|| RegexSet::new(PATTERNS).expect("the secret patterns"));
/// The last of them, whose value may be a reference or the name of a variable (`is_variable`).
const NAMED: usize = PATTERNS.len() - 1;
static NAMED_VALUE: LazyLock<Regex> = LazyLock::new(|| Regex::new(PATTERNS[NAMED]).expect("the last secret pattern"));

const NAME: &str = r"(?:api[_-]?key|token|secret|password)";
/// Nova's own patterns, for values without the `name: "value"` of the script's last one. Quotes may be escaped: a
/// command inside a JSON string. This one is `"--api-key", "value"`.
static FLAG_IN_ARRAY: LazyLock<Regex> = LazyLock::new(|| {
    let p = format!(r#"(?i)--[a-z0-9_-]*{NAME}\\*["']\s*,\s*\\*["'][^"'\s]{{16,}}["']"#);
    Regex::new(&p).expect("the flag pattern")
});
/// Up to where the value starts: `--api-key=value`, and `?apiKey=value` or `&token=value`.
static BEFORE_VALUE: LazyLock<Regex> = LazyLock::new(|| {
    let p = format!(r#"(?i)--[a-z0-9_-]*{NAME}=(?:\\*["'])?|(?:[?&]|&amp;|\\u0026)[a-z0-9_-]*{NAME}="#);
    Regex::new(&p).expect("the value pattern")
});
/// The same for `API_TOKEN=value`, only in files where that is a value and not code (`ASSIGNS`). PowerShell's
/// `$token=...` is code there, `$env:API_TOKEN=...` is not taken for it.
static BEFORE_ASSIGNED: LazyLock<Regex> = LazyLock::new(|| {
    let p = format!(r#"(?i)(?:^|[^\w$:.-]|\$env:)[\w-]*{NAME}=(?:\\*["'])?"#);
    Regex::new(&p).expect("the assignment pattern")
});
/// The names of the strict patterns, and wider ones: `DEPLOY_KEY`, `x-goog-api-key`, `signingKey`, `GITHUB_PAT`,
/// `npm-auth`, `gcp_credentials`. Not a plain `key`, which is the name of anything. What they hold must look like a key.
const WIDE: &str = concat!(
    r"(?:[A-Z0-9_]*(?:KEY|PAT|AUTH|CREDENTIALS?)|(?:[A-Za-z0-9]+[_-])+(?i:key|pat|auth|credentials?)",
    r"|[a-z0-9]+(?:Key|Pat|Auth|Credentials?)|(?i:access|secret|private|auth)(?i:key)",
    r"|[\w-]*(?i:api[_-]?key|token|secret))",
);
/// A name with `password` in it, also `DB_PASSWORD_PROD`.
const PASS: &str = r"[\w-]*(?i:password|passwd)(?:[_-][A-Za-z0-9]+)*";
/// What may stand between a name and its value: `NAME=v`, `name: v`, `"name": "v"`, a header in a string.
const IS: &str = r#"\\*["']?[ \t]*(?:=>|:=|[:=])\s*(?:\\*["'`])?"#;
/// The same after a flag: `--key=v`, `--key v`, `"--key", "v"`.
const GIVES: &str = r#"(?:=|[ \t]+|\\*["']\s*,\s*)(?:\\*["'])?"#;
/// Up to where such a value starts.
static BEFORE_WIDE: LazyLock<Regex> = LazyLock::new(|| {
    let flag = r"--[A-Za-z0-9_-]*(?i:key|pat|auth|credentials?|token|secret)";
    Regex::new(&format!("{WIDE}{IS}|{flag}{GIVES}")).expect("the wide pattern")
});
static BEFORE_PASSWORD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!("--{PASS}{GIVES}|{PASS}{IS}")).expect("the password pattern"));
/// `scheme://user:password@`, up to the first letter of the host.
static IN_ADDRESS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)[a-z][a-z0-9+.-]*://([^\s/?#:@"'`<>\[\]\\^]*):([^\s/?#@"'`<>\[\]\\^]+)@[^\s"'`]"#).expect("the address pattern")
});
const ASSIGNS: [&str; 8] = ["sh", "bash", "ps1", "cmd", "bat", "toml", "rules", "json"];

/// Reads a value and counts what is written out in it. Taken from somewhere else, so not counted: `$TOKEN`, `${TOKEN}`,
/// `%TOKEN%`, `$env:TOKEN`, `process.env.TOKEN`, `$(command)` and `` `command` ``. Whatever else is inside `${...}`
/// (`${TOKEN:-fallback}`, `${a || 'b'}`) counts. A value that starts with one of them and goes on with a slash is a
/// path: each of its names counts by itself.
struct Reader<'a> {
    text: &'a [u8],
    /// `$config.token` is a reference: PowerShell. Elsewhere what follows the dot is text.
    dots: bool,
    /// A bare `$name` is a reference only in capitals: `'$ecretPassw0rd'` is a password.
    capitals: bool,
    run: usize,
    /// As long as a key: 16 characters or more.
    long: bool,
}

fn is_quote(c: u8) -> bool {
    c == b'"' || c == b'\''
}

impl<'a> Reader<'a> {
    /// `longest` keeps something that never ends from being read to the end of the file for every match.
    fn new(text: &'a str, dots: bool) -> Self {
        let longest = 4096;
        Reader { text: &text.as_bytes()[..text.len().min(longest)], dots, capitals: false, run: 0, long: false }
    }

    /// One more character that is written out (not one more byte of it).
    fn count(&mut self, c: u8) -> usize {
        let one = usize::from(c & 0xc0 != 0x80);
        self.run += one;
        self.long |= self.run >= 16;
        one
    }

    /// The end reads as a line end: nothing here goes on in the next line.
    fn at(&self, i: usize) -> u8 {
        self.text.get(i).copied().unwrap_or(b'\n')
    }

    /// Where the letters, digits and underscores from `i` on end.
    fn word(&self, mut i: usize) -> usize {
        while self.at(i).is_ascii_alphanumeric() || self.at(i) == b'_' {
            i += 1;
        }
        i
    }

    /// The same for `a.b.c`.
    fn dotted(&self, i: usize) -> usize {
        let mut end = self.word(i);
        while end > i && self.at(end) == b'.' && self.word(end + 1) > end + 1 {
            end = self.word(end + 1);
        }
        end
    }

    /// Where a variable's name from `i` on ends, with PowerShell's `env:` before it. `i` when there is none.
    fn variable(&self, i: usize) -> usize {
        let end = self.word(i);
        let scope = self.text.get(i..end).unwrap_or_default().to_ascii_lowercase();
        let scopes: &[&[u8]] = if self.capitals { &[b"env"] } else { &[b"env", b"global", b"script", b"local", b"private", b"using"] };
        if self.at(end) == b':' && scopes.contains(&&scope[..]) && self.word(end + 1) > end + 1 { self.word(end + 1) } else { end }
    }

    /// Past the end of a call in `${...}`, from after its `(`. Names in it are variables; what is in quotes counts.
    fn call(&mut self, mut i: usize) -> usize {
        let mut depth = 1;
        while depth > 0 && self.at(i) != b'\n' {
            let c = self.at(i);
            i += 1;
            match c {
                b'(' => depth += 1,
                b')' => depth -= 1,
                _ if is_quote(c) => {
                    self.run = 0;
                    i = self.value(i, &[c], Within::Quotes).0;
                    i += usize::from(self.at(i) == b'\\'); // an escaped quote
                    i += usize::from(self.at(i) == c);
                }
                _ => {}
            }
        }
        self.run = 0;
        i
    }

    /// Past the end of what was opened just before `i`.
    fn past(&self, mut i: usize, open: u8, close: u8) -> usize {
        let mut depth = 1;
        while self.at(i) != b'\n' {
            let c = self.at(i);
            i += 1;
            if c == close {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            } else if c == open {
                depth += 1;
            }
        }
        i
    }

    /// Past the reference that starts at `i`, if one does.
    fn reference(&mut self, i: usize) -> Option<usize> {
        match (self.at(i), self.at(i + 1)) {
            (b'`', _) => Some(self.past(i + 1, b'`', b'`')),
            (b'$', b'(') => Some(self.past(i + 2, b'(', b')')),
            (b'$', b'{') => {
                let mut end = i + 2;
                while matches!(self.at(end), b'!' | b'#') {
                    end += 1; // bash: the value of the variable it names, its length
                }
                end = match self.reference(end) {
                    Some(end) => end,
                    None => {
                        let name = self.variable(end).max(self.dotted(end));
                        // a function's name is for `value` to see
                        if self.at(name) == b'(' { end } else { name }
                    }
                };
                while matches!(self.at(end), b':' | b'-' | b'=' | b'+' | b'?' | b'|' | b'&') {
                    end += 1;
                }
                end = self.value(end, b"}", Within::Braces).0;
                Some(if self.at(end) == b'}' { end + 1 } else { end })
            }
            // no variable starts with a digit; a password hash does (`$2b$10$...`)
            (b'$', c) if c.is_ascii_alphabetic() || c == b'_' => {
                let end = self.variable(i + 1);
                let name = &self.text[i + 1..end];
                if self.capitals && !name.contains(&b':') && name.iter().any(|c| c.is_ascii_lowercase()) {
                    return None;
                }
                Some(if self.dots { end.max(self.dotted(i + 1)) } else { end })
            }
            // `%2F` in a URL starts no name
            (b'%', c) if c.is_ascii_alphabetic() || c == b'_' => {
                let end = self.word(i + 1);
                (self.at(end) == b'%').then_some(end + 1)
            }
            (b'p', _) if self.text[i..].starts_with(b"process.env") => {
                let end = i + b"process.env".len();
                match self.at(end) {
                    b'.' => Some(self.word(end + 1)),
                    b'[' => Some(self.past(end + 1, b'[', b']')),
                    _ => None,
                }
            }
            _ => None,
        }
    }

    /// Reads from `i` up to one of `stops`. Gives the end, and how many characters are written out here, without those
    /// inside a reference and those of a path.
    fn value(&mut self, mut i: usize, stops: &[u8], within: Within) -> (usize, usize) {
        let (mut start, mut path, mut written) = (i, false, 0);
        loop {
            let c = self.at(i);
            if c == b'\n' || stops.contains(&c) {
                break;
            }
            let quotes = if is_quote(c) { 1 } else if c == b'\\' && is_quote(self.at(i + 1)) { 2 } else { 0 };
            if quotes > 0 && within != Within::Braces {
                break;
            }
            if quotes > 0 {
                start += if i == start { quotes } else { 0 };
                i += quotes;
                continue;
            }
            if let Some(end) = self.reference(i) {
                path |= i == start && matches!(self.at(end), b'/' | b'\\');
                i = end;
                continue;
            }
            if within == Within::Braces && (i == start || !self.text[i - 1].is_ascii_alphanumeric()) {
                let name = self.dotted(i);
                if name > i && self.at(name) == b'(' {
                    i = self.call(name + 1);
                    continue;
                }
            }
            if c.is_ascii_whitespace() {
                if within == Within::Nothing {
                    break;
                }
                self.run = 0;
            } else if path && matches!(c, b'/' | b'\\' | b'.') {
                self.run = 0;
            } else {
                let one = self.count(c);
                written += if path { 0 } else { one };
            }
            i += 1;
        }
        (i, written)
    }
}

/// What a value is in: that says whether it goes on after a space or a quote.
#[derive(Clone, Copy, PartialEq)]
enum Within {
    Nothing,
    Quotes,
    Braces,
}

/// Whether a quoted value is only a reference, or only the name of an environment variable (`CONTEXT7_API_KEY`).
fn is_variable(value: &str, dots: bool) -> bool {
    let name = value.starts_with(|c: char| c.is_ascii_uppercase())
        && value.contains('_')
        && value.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_');
    let mut r = Reader { capitals: true, ..Reader::new(value, dots) };
    let (_, written) = r.value(0, b"", Within::Nothing);
    name || (written == 0 && !r.long)
}

/// A path, also one that starts with a variable, or an address (`IN_ADDRESS` looks for a password in it).
fn is_place(v: &str) -> bool {
    static PLACE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?:(?:file:)?(?:[A-Za-z]:|~|\.{1,2}|\$(?:env:)?\w+|\$\{\w+\}|%\w+%)?[\\/]|[A-Za-z][A-Za-z0-9+.-]*://)").expect("the place pattern")
    });
    PLACE.is_match(v)
}

/// Whether text is made of words, names, versions and dates, and not of what a program made up.
fn is_words(v: &str) -> bool {
    v.split(|c: char| !c.is_alphanumeric()).filter(|part| !part.is_empty()).all(|part| {
        let digits = part.chars().filter(char::is_ascii_digit).count();
        let length = part.chars().count();
        if digits == length {
            return length <= 12;
        }
        if digits > 0 {
            return length <= 10 && digits <= 3; // `v2`, `sha256`, `ed25519` is not worth a rule
        }
        // `someLongName` has words in it, `aBxQrTzW` has not
        let mut words: Vec<usize> = Vec::new();
        let letters: Vec<char> = part.chars().collect();
        for (i, c) in letters.iter().enumerate() {
            let is_big = |at: usize| letters.get(at).is_some_and(|c| c.is_uppercase());
            // `HTMLPage` is `HTML` and `Page`
            let starts = i == 0 || (c.is_uppercase() && (!is_big(i - 1) || (i + 1 < length && !is_big(i + 1))));
            match words.last_mut() {
                Some(w) if !starts => *w += 1,
                _ => words.push(1),
            }
        }
        words.iter().all(|w| *w <= 15) && (length < 8 || length >= words.len() * 3)
    })
}

/// One character over and over (`********`), or a word that stands for a password.
fn is_filler(v: &str) -> bool {
    const WORDS: [&str; 10] =
        ["password", "passwords", "passwd", "required", "optional", "undefined", "changeme", "redacted", "disabled", "username"];
    let first = v.chars().next();
    v.chars().all(|c| Some(c) == first) || WORDS.iter().any(|w| v.eq_ignore_ascii_case(w))
}

/// Whether what is written out in a value looks like a key: 16 characters or more that are no reference, no name of a
/// variable, no place and no words.
fn is_key(v: &str, dots: bool) -> bool {
    let v = v.trim_end_matches('\\');
    let mut r = Reader { capitals: true, ..Reader::new(v, dots) };
    r.value(0, b"", Within::Nothing);
    r.long && !is_variable(v, dots) && !is_place(v) && !is_words(v) && !is_filler(v)
}

/// Whether a value that starts where a match of `re` ends is one that `secret` says yes to.
fn follows(re: &Regex, text: &str, dots: bool, secret: &dyn Fn(&str, usize) -> bool) -> bool {
    let mut from = 0;
    while let Some(m) = re.find_at(text, from) {
        let quoted = m.as_str().ends_with(['"', '\'', '`']);
        // `$password = Read-Host`: code
        let is_code = !quoted && text[..m.start()].ends_with('$');
        let mut r = Reader { capitals: quoted, ..Reader::new(&text[m.end()..], dots) };
        let (end, written) = r.value(0, if quoted { b"" } else { b"`;|&<>(),]}" }, Within::Nothing);
        let v = text.get(m.end()..m.end() + end);
        // `longest` may cut a character in two
        if !is_code && v.is_none_or(|v| secret(v, written)) {
            return true;
        }
        // The value was judged with all names and values in it, unless it is an address or a path. Past it, or a file that
        // says `KEY=KEY=KEY=` would be read again for each of them.
        from = if is_code || v.is_some_and(is_place) { m.end() } else { m.end() + end };
    }
    false
}

/// A password is short, and may be made of words. In code that is what a field is called.
fn has_password(rel: &str, text: &str, dots: bool) -> bool {
    let strict = has_extension(rel, &ASSIGNS) || has_extension(rel, &["yml", "yaml"]);
    follows(&BEFORE_PASSWORD, text, dots, &|v, written| {
        let v = v.trim_end_matches('\\');
        let in_words = is_words(v) && (!strict || v.contains('/'));
        written >= 8 && v.chars().count() >= 8 && !is_variable(v, dots) && !is_place(v) && !is_filler(v) && !in_words && !stands_in(v)
    })
}

/// What an example or a server for trying things out has for a password: nothing that a file is left out for.
fn stands_in(v: &str) -> bool {
    const WORDS: [&str; 11] =
        ["pass", "password", "passwd", "secret", "changeme", "example", "postgres", "root", "admin", "test", "redacted"];
    let low = v.trim_end_matches('\\').to_ascii_lowercase();
    let told = low.strip_prefix("your").is_some_and(|rest| rest.starts_with(['-', '_']))
        || (low.starts_with('<') && low.ends_with('>'));
    // `your-` before a real one makes it no example
    WORDS.contains(&&low[..]) || is_filler_stars(&low) || (told && is_words(v))
}

/// Whether every host of an address, from after its `@` on, is this PC or one that nobody can have.
fn is_no_host(rest: &str) -> bool {
    rest.split(',').all(|host| {
        let (name, after) = match host.strip_prefix('[').and_then(|h| h.split_once(']')) {
            Some(parts) => parts,
            None => host.split_at(host.find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))).unwrap_or(host.len())),
        };
        let name = name.trim_end_matches('.').to_ascii_lowercase();
        let of = |top: &str| name.strip_suffix(top).is_some_and(|sub| sub.is_empty() || sub.ends_with('.'));
        // `localhost$REST` may be any host
        !after.starts_with(['$', '%', '{', '_'])
            && (["localhost", "127.0.0.1", "::1", "host.docker.internal"].contains(&&name[..])
                || ["local", "test", "example"].iter().any(|top| name != *top && of(top))
                || ["example.com", "example.org", "example.net"].into_iter().any(of))
    })
}

fn has_password_in_address(text: &str, dots: bool) -> bool {
    IN_ADDRESS.captures_iter(text).any(|c| {
        let (all, user, v) = (c.get_match(), &c[1], &c[2]);
        let rest = text[c.get(2).map_or(all.end(), |v| v.end() + 1)..].split(|c: char| c.is_whitespace() || "/?#\"'`<>\\".contains(c)).next().unwrap_or_default();
        // with another `@` the password goes on after the first one
        if !rest.contains('@') && (stands_in(v) || (v == user && !is_key(v, dots)) || is_no_host(rest)) {
            return false;
        }
        let mut r = Reader::new(v, dots);
        let (_, written) = r.value(0, b"", Within::Nothing);
        // `docker://node:20@sha256:...`
        (written > 0 || r.long) && !is_filler_stars(v) && !text[all.end() - 1..].starts_with("sha256:")
    })
}

fn is_filler_stars(v: &str) -> bool {
    v.chars().all(|c| matches!(c, '*' | '.' | 'x' | 'X'))
}

/// The name of something at Amazon, such as the model that `ANTHROPIC_MODEL` asks for.
fn is_arn(v: &str) -> bool {
    static ARN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:[0-9]*:[A-Za-z0-9._:/-]+$").expect("the ARN pattern"));
    ARN.is_match(v)
}

/// Whether a value looks like a key where the setup has the variables and headers of servers and commands, whatever its
/// name is: under `env`, `headers` or `http_headers`.
fn has_key_by_place(rel: &str, text: &str) -> bool {
    fn look(v: &Value, inside: bool) -> bool {
        match v {
            Value::Object(o) => o.iter().any(|(name, v)| match v {
                Value::String(s) if inside => {
                    let bare = ["Bearer ", "Basic ", "Token "].iter().find_map(|kind| {
                        let start = s.get(..kind.len())?;
                        start.eq_ignore_ascii_case(kind).then(|| s[kind.len()..].trim())
                    });
                    let bare = bare.unwrap_or(s);
                    !bare.contains(char::is_whitespace) && !is_arn(bare) && is_key(bare, false)
                }
                _ => look(v, inside || ["env", "headers", "http_headers"].contains(&name.as_str())),
            }),
            Value::Array(a) => a.iter().any(|v| look(v, false)),
            _ => false,
        }
    }
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let read = match rel {
        MCP_REL | ".claude/settings.json" => serde_json::from_str(text).ok(),
        // only of the servers: a variable of a whole session is there as well
        ".codex/config.toml" => super::runs::toml(text.as_bytes()).ok(),
        _ => None,
    };
    read.is_some_and(|v| look(&v, false))
}

/// Whether a match that starts with a name is about a password, and its value only stands for one.
fn is_example(m: &str, v: &str) -> bool {
    let name = m.to_ascii_lowercase();
    (name.contains("password") || name.contains("passwd")) && stands_in(v)
}

/// Whether `secret` says yes to a value of `re`, whose matches end with the quoted value.
fn in_quotes(re: &Regex, text: &str, secret: &dyn Fn(&str) -> bool) -> bool {
    let mut from = 0;
    while let Some(m) = re.find_at(text, from) {
        let end = m.end() - 1;
        let start = m.start() + text[m.start()..end].rfind(['"', '\'']).map_or(0, |q| q + 1);
        if secret(&text[start..end]) && !is_example(&text[m.start()..start], &text[start..end]) {
            return true;
        }
        from = start;
    }
    false
}

/// Whether a value that starts where a match of `re` ends is as long as a key.
fn after(re: &Regex, text: &str, dots: bool) -> bool {
    let mut from = 0;
    while let Some(m) = re.find_at(text, from) {
        let mut r = Reader::new(&text[m.end()..], dots);
        let stops: &[u8] = if text[m.start()..].starts_with(['?', '&', '\\']) { b"`;&#<>()" } else { b"`;|&<>()" };
        let (end, _) = r.value(0, stops, Within::Nothing);
        if r.long && !text.get(m.end()..m.end() + end).is_some_and(|v| is_example(m.as_str(), v)) {
            return true;
        }
        from = m.end() - 1; // the `=` or the quote may be what the next match starts with
    }
    false
}

fn has_extension(rel: &str, of: &[&str]) -> bool {
    Path::new(rel).extension().is_some_and(|e| of.iter().any(|t| e.eq_ignore_ascii_case(t)))
}

/// Whether there is a key or a password in it, whatever kind of file it is. Windows PowerShell writes UTF-16, where
/// a key has a zero after every letter: that is read as text first.
fn has_secret(rel: &str, raw: &[u8]) -> bool {
    let utf16 = |unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = raw.as_chunks::<2>().0.iter().map(|c| unit(*c)).collect();
        Cow::Owned(String::from_utf16_lossy(&units))
    };
    let text = match raw {
        [0xff, 0xfe, ..] => utf16(u16::from_le_bytes),
        [0xfe, 0xff, ..] => utf16(u16::from_be_bytes),
        _ => String::from_utf8_lossy(raw),
    };
    let found = SECRETS.matches(&text);
    let dots = has_extension(rel, &["ps1"]);
    let long = |v: &str| {
        // the end of an escaped quote; no shell reads an array, so `$name` is no reference there
        let mut r = Reader { capitals: true, ..Reader::new(v.trim_end_matches('\\'), dots) };
        r.value(0, b"", Within::Nothing);
        r.long
    };
    found.iter().any(|i| i != NAMED)
        || (found.matched(NAMED) && in_quotes(&NAMED_VALUE, &text, &|v| !is_variable(v, dots)))
        || in_quotes(&FLAG_IN_ARRAY, &text, &long)
        || after(&BEFORE_VALUE, &text, dots)
        || (has_extension(rel, &ASSIGNS) && after(&BEFORE_ASSIGNED, &text, dots))
        || follows(&BEFORE_WIDE, &text, dots, &|v, _| is_key(v, dots))
        || has_password(rel, &text, dots)
        || has_password_in_address(&text, dots)
        || has_key_by_place(rel, &text)
}

/// The folder a name in the backup starts from, and the rest of the name.
fn root<'a>(r: &Roots, rel: &'a str) -> Result<(PathBuf, &'a str), ()> {
    let (top, rest) = rel.split_once('/').ok_or(())?;
    let at = match top {
        ".claude" => r.claude.clone(),
        ".codex" => r.codex.clone(),
        _ => r.home.join(top),
    };
    Ok((at, rest))
}

/// Where a file of the backup may be written on this PC; it need not be there. An error when the name is not on the
/// allow list, when something else is in the way (a link, a folder in the place of a file, a file in the place of a
/// folder), and when a name is only another name of something else (a short name). `.claude`, `.codex` and `.agents`
/// themselves may be links, as for saving, but not to a place that is away.
pub(super) fn target(r: &Roots, rel: &str) -> Result<PathBuf, ()> {
    part_of(rel).ok_or(())?;
    let (mut at, rest) = root(r, rel)?;
    if stat(&at).map_err(drop)?.is_some() && fs::read_dir(&at).is_err() {
        return Err(());
    }
    let mut names = rest.split('/').peekable();
    while let Some(name) = names.next() {
        at.push(name);
        let Some(m) = stat(&at).map_err(drop)? else {
            at.extend(names); // nothing is there, so nothing below it is
            return Ok(at);
        };
        if !(if names.peek().is_some() { m.is_dir() } else { m.is_file() }) || !is_own_name(&at) {
            return Err(());
        }
    }
    Ok(at)
}

/// Whether the last name of a path that is there, and is no link, is what Windows calls it. A file can have a second,
/// short name, which need not look like one.
pub(super) fn is_own_name(at: &Path) -> bool {
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().to_lowercase());
    fs::canonicalize(at).is_ok_and(|long| name(&long) == name(at))
}

/// Where a file of the backup is on this PC. `None` when it is not there, an error when it is no file, or when it or
/// a folder on the way there, from the root down, is a link or cannot be looked at.
fn place(r: &Roots, rel: &str) -> Result<Option<PathBuf>, ()> {
    let (mut at, rest) = root(r, rel)?;
    let mut names = rest.split('/').peekable();
    while let Some(name) = names.next() {
        at.push(name);
        let Some(m) = stat(&at).map_err(drop)? else { return Ok(None) };
        if !(if names.peek().is_some() { m.is_dir() } else { m.is_file() }) {
            return Err(());
        }
    }
    Ok(Some(at))
}

fn read(r: &Roots, rel: &str) -> Result<Option<Vec<u8>>, Why> {
    let raw = if part_of(rel).is_none() {
        return Err(Why::Unreadable);
    } else if rel == MCP_REL {
        mcp_servers(r).map_err(|()| Why::Unreadable)?.map(String::into_bytes)
    } else if let Some(at) = place(r, rel).map_err(|()| Why::Unreadable)? {
        let mut raw = Vec::new();
        let file = fs::File::open(at).map_err(|_| Why::Unreadable)?;
        file.take(MAX + 1).read_to_end(&mut raw).map_err(|_| Why::Unreadable)?;
        Some(raw)
    } else {
        None
    };
    if raw.as_ref().is_some_and(|raw| raw.len() as u64 > MAX) { Err(Why::TooBig) } else { Ok(raw) }
}

/// What a file on this PC would be saved as now, by its name in the backup: to compare it with a saved one. `None`
/// when there is no such file. The check is on the file as it is; only then do home paths become tokens, in text
/// files. Text that is not UTF-8 stays byte for byte.
pub fn live(r: &Roots, rel: &str) -> Option<Clean> {
    match read(r, rel) {
        Ok(None) => None,
        Ok(Some(raw)) if has_secret(rel, &raw) => Some(Clean::Out(Why::Secret)),
        Ok(Some(raw)) => Some(Clean::Keep(saved(rel, raw, &r.home))),
        Err(why) => Some(Clean::Out(why)),
    }
}

/// The bytes to save, or why the file is left out. A file that went away since the look is `Unreadable`: the next
/// look says that it is gone. A folder that became a link since then is, too.
pub fn clean(r: &Roots, f: &Found) -> Clean {
    live(r, &f.rel).unwrap_or(Clean::Out(Why::Unreadable))
}

/// A file as the backup holds it, without the check for secrets (`live` has it). Only text in UTF-8 changes.
pub fn saved(rel: &str, raw: Vec<u8>, home: &Path) -> Vec<u8> {
    let paths = LazyCell::new(|| HomePaths::new(home)); // once for the file, not for each of its strings
    let needed = |s: &str| s.contains("{{") || paths.as_ref().is_some_and(|p| p.name.is_match(s));
    converted(rel, raw, &needed, &|text| tokens(text, paths.as_ref()))
}

/// A file of the backup as this PC holds it: the way back from `clean`, for every kind of file.
pub fn restored(rel: &str, raw: Vec<u8>, home: &Path) -> Vec<u8> {
    converted(rel, raw, &|s| s.contains("{{"), &|text| from_tokens(text, home))
}

/// `needed` is a quick look: false when `convert` would change nothing.
fn converted(rel: &str, raw: Vec<u8>, needed: &dyn Fn(&str) -> bool, convert: &dyn Fn(&str) -> String) -> Vec<u8> {
    match std::str::from_utf8(&raw) {
        Ok(text) if is_text(rel) => {
            let json = if has_extension(rel, &["json"]) { json_strings(text, needed, convert) } else { None };
            json.unwrap_or_else(|| convert(text)).into_bytes()
        }
        _ => raw,
    }
}

/// Converts every string and key of a JSON text by what it says, not by how it is spelled, and leaves every other byte
/// as it is. `None` when it is not JSON (a comment in it, say). A string serde_json cannot read (half a character)
/// is converted as text.
fn json_strings(text: &str, needed: &dyn Fn(&str) -> bool, convert: &dyn Fn(&str) -> String) -> Option<String> {
    let body = text.strip_prefix('\u{feff}').unwrap_or(text);
    serde_json::from_str::<IgnoredAny>(body).ok()?;
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('"') {
        let inside = &rest.as_bytes()[start + 1..];
        let mut end = 0;
        while *inside.get(end)? != b'"' {
            end += if inside[end] == b'\\' { 2 } else { 1 };
        }
        let string = rest.get(start..start + end + 2)?;
        out.push_str(&rest[..start]);
        match serde_json::from_str::<String>(string) {
            Ok(says) if needed(&says) => match convert(&says) {
                same if same == says => out.push_str(string),
                new => out.push_str(&serde_json::to_string(&new).ok()?),
            },
            Ok(_) => out.push_str(string),
            Err(_) => out.push_str(&convert(string)),
        }
        rest = &rest[start + end + 2..];
    }
    out.push_str(rest);
    Some(out)
}

/// Whether home paths in this file are tokens in the backup.
pub fn is_text(rel: &str) -> bool {
    const TEXT: [&str; 17] = [
        "json", "js", "cjs", "mjs", "ts", "tsx", "md", "ps1", "txt", "toml", "rules", "css", "html", "py", "sh", "yaml", "yml",
    ];
    has_extension(rel, &TEXT)
}

/// Drive letter and folder names of a home folder. `None` for a home without a drive: it has no tokens.
fn home_names(home: &Path) -> Option<(char, Vec<&str>)> {
    let (drive, rest) = home.to_str()?.split_once(':')?;
    let mut letters = drive.chars();
    let (letter, None) = (letters.next()?, letters.next()) else { return None };
    let names: Vec<&str> = rest.split(['\\', '/']).filter(|n| !n.is_empty()).collect();
    (letter.is_ascii_alphabetic() && rest.starts_with(['\\', '/']) && !names.is_empty()).then_some((letter, names))
}

/// A token the user wrote (`s.replace('{{HOME}}', home)`) is saved as `{{!HOME}}`, one more `!` than it had.
fn escape(text: &str) -> Cow<'_, str> {
    static WRITTEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{\{(!*)HOME").expect("the escape pattern"));
    WRITTEN.replace_all(text, "{{!${1}HOME")
}

/// The home folder as patterns.
struct HomePaths {
    /// Each spelling of the whole path.
    paths: Regex,
    /// Its last name alone: text without it holds no path.
    name: Regex,
}

impl HomePaths {
    fn new(home: &Path) -> Option<Self> {
        let (drive, names) = home_names(home)?;
        let names: Vec<String> = names.iter().map(|n| regex::escape(n)).collect();
        let [double, single, fwd] = [r"\\\\", r"\\", "/"].map(|sep| format!("{drive}:{sep}{}", names.join(sep)));
        let paths = format!("(?i)(?P<posix>/{drive}/{})|(?P<single>{single})|(?P<fwd>{fwd})|{double}", names.join("/"));
        let name = format!("(?i){}", names.last()?);
        Some(HomePaths { paths: Regex::new(&paths).ok()?, name: Regex::new(&name).ok()? })
    }
}

/// Writes the home folder as `{{HOME}}` (`C:\Users\Dan`, `C:\\Users\\Dan`, `C:/Users/Dan`, any case) or
/// `{{HOME_POSIX}}` (`/c/Users/Dan`). The slash after a `{{HOME}}` tells `from_tokens` which spelling it was. Without
/// one it is the spelling with single backslashes: `C:/Users/Dan` is then `{{HOME_FWD}}`, and double backslashes stay
/// as they are (in JSON they are single ones by now, see `json_strings`).
#[cfg(test)]
pub fn to_tokens(text: &str, home: &Path) -> String {
    tokens(text, HomePaths::new(home).as_ref())
}

fn tokens(text: &str, home: Option<&HomePaths>) -> String {
    let Some(HomePaths { paths, .. }) = home else { return escape(text).into_owned() };
    let mut out = String::with_capacity(text.len());
    let (mut done, mut from) = (0, 0);
    while let Some(c) = paths.captures_at(text, from) {
        let m = c.get_match();
        from = m.end();
        let after = &text[m.end()..];
        // `Dan` is not `Daniel`
        if after.starts_with(|c: char| c.is_alphanumeric() || c == '_') {
            continue;
        }
        let token = if c.name("posix").is_some() {
            if text[..m.start()].ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_' || c == ':') {
                continue;
            }
            "{{HOME_POSIX}}"
        } else if c.name("single").is_some() || after.starts_with(r"\\") || after.starts_with('/') {
            "{{HOME}}"
        } else if c.name("fwd").is_some() {
            "{{HOME_FWD}}"
        } else {
            continue;
        };
        out.push_str(&escape(&text[done..m.start()]));
        out.push_str(token);
        done = m.end();
    }
    out.push_str(&escape(&text[done..]));
    out
}

/// The other way: tokens become this PC's home folder, spelled as the slash after the token is, and an escaped token
/// is again what the user wrote.
pub fn from_tokens(text: &str, home: &Path) -> String {
    static TOKEN: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\{\{!(?P<written>!*HOME)|\{\{HOME(?P<kind>_POSIX|_FWD)?\}\}(?P<sep>\\\\|\\|/)?").expect("the token pattern")
    });
    let names = home_names(home);
    TOKEN
        .replace_all(text, |c: &Captures| {
            if let Some(written) = c.name("written") {
                return format!("{{{{{}", written.as_str());
            }
            let Some((drive, names)) = &names else { return c[0].to_string() };
            let sep = c.name("sep").map_or("", |s| s.as_str());
            let spell = |by: &str| format!("{drive}:{by}{}{sep}", names.join(by));
            match (c.name("kind").map(|k| k.as_str()), sep) {
                (Some("_POSIX"), _) => format!("/{}/{}{sep}", drive.to_ascii_lowercase(), names.join("/")),
                (Some(_), _) => spell("/"),
                (None, "") => spell(r"\"),
                (None, _) => spell(sep),
            }
        })
        .into_owned()
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use tempfile::TempDir;

    fn setup() -> (TempDir, Roots) {
        let d = tempfile::tempdir().unwrap();
        let home = d.path().to_path_buf();
        let r = Roots { claude: home.join(".claude"), codex: home.join(".codex"), home };
        fs::create_dir(&r.claude).unwrap();
        fs::create_dir(&r.codex).unwrap();
        (d, r)
    }

    /// Writes a file under the home folder.
    fn put(r: &Roots, rel: &str, body: impl AsRef<[u8]>) -> PathBuf {
        let p = r.home.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, body).unwrap();
        p
    }

    fn rels(l: &Listing) -> Vec<&str> {
        l.files.iter().map(|f| f.rel.as_str()).collect()
    }

    fn found(r: &Roots, rel: &str) -> Found {
        list(r, &[]).files.into_iter().find(|f| f.rel == rel).unwrap_or_else(|| panic!("{rel} is not listed"))
    }

    fn kept(r: &Roots, rel: &str) -> Vec<u8> {
        match clean(r, &found(r, rel)) {
            Clean::Keep(b) => b,
            Clean::Out(w) => panic!("{rel} is left out: {w:?}"),
        }
    }

    /// Holds a file or a folder open so that nobody else can read it.
    #[cfg(windows)]
    fn hold(p: &Path) -> fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000; // needed to open a folder
        fs::OpenOptions::new().read(true).share_mode(0).custom_flags(FILE_FLAG_BACKUP_SEMANTICS).open(p).unwrap()
    }

    /// Fails the test when it cannot be made: without a junction the test would prove nothing.
    #[cfg(windows)]
    pub(in crate::agent_backup) fn junction(link: &Path, to: &Path) {
        let link: &Path = &link.components().collect::<PathBuf>(); // mklink takes `/x` for a switch
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(link).arg(to).output();
        assert!(made.is_ok_and(|o| o.status.success()), "no junction could be made");
        assert!(fs::symlink_metadata(link).unwrap().is_symlink());
    }

    const ALL: [(&str, Part); 16] = [
        (".agents/.skill-lock.json", Part::ClaudeSkills),
        (".claude/CLAUDE.md", Part::ClaudeRules),
        (".claude/hooks/a.js", Part::ClaudeHooks),
        (".claude/hooks/deep/er/b.ps1", Part::ClaudeHooks),
        (".claude/mcp-servers.json", Part::ClaudeRules),
        (".claude/mods/m/mod.json", Part::ClaudeHooks),
        (".claude/projects/C--Code-x/memory/MEMORY.md", Part::ClaudeMemory),
        (".claude/projects/C--Code-x/memory/sub/n.md", Part::ClaudeMemory),
        (".claude/settings.json", Part::ClaudeRules),
        (".claude/skills/mine/SKILL.md", Part::ClaudeSkills),
        (".claude/statusline.js", Part::ClaudeRules),
        (".codex/AGENTS.md", Part::CodexRules),
        (".codex/config.toml", Part::CodexRules),
        (".codex/hooks.json", Part::CodexHooks),
        (".codex/rules/default.rules", Part::CodexRules),
        (".codex/skills/own/SKILL.md", Part::CodexHooks),
    ];

    /// Every file of `ALL`.
    fn put_all(r: &Roots) {
        for (rel, _) in ALL.iter().filter(|(rel, _)| *rel != MCP_REL) {
            put(r, rel, "{}");
        }
        put(r, ".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#);
    }

    #[test]
    fn lists_only_the_allow_list() {
        let (_d, r) = setup();
        put_all(&r);
        for other in [
            ".claude/history.txt",
            ".claude/settings.local.json",
            ".claude/plugins/p/a.js",
            ".claude/skills/loose.md",
            ".claude/projects/C--Code-x/notes.md",
            ".claude/projects/C--Code-x/other/a.md",
            ".codex/version.json",
            ".codex/sessions/a.md",
            ".agents/other.json",
            ".ssh/config",
        ] {
            put(&r, other, "x");
            assert_eq!(part_of(other), None, "{other}");
        }
        let l = list(&r, &[]);
        assert_eq!(rels(&l), ALL.map(|(rel, _)| rel));
        assert_eq!(l.unreadable, [""; 0]);
        for (rel, part) in ALL {
            assert_eq!(part_of(rel), Some(part), "{rel}");
        }
        let f = found(&r, ".claude/hooks/a.js");
        assert_eq!((f.size, f.abs), (2, r.claude.join("hooks").join("a.js")));
        assert!(f.mtime > 1_700_000_000_000, "ms since 1970");
        // nothing there at all: an empty list, and nothing unreadable
        let (_d, r) = setup();
        let l = list(&r, &[]);
        assert!(l.files.is_empty() && l.unreadable.is_empty());
    }

    #[test]
    fn a_root_outside_home_keeps_its_names() {
        let (_d, mut r) = setup();
        let (_other, o) = setup();
        r.claude = o.home.join("my claude");
        r.codex = o.home.join("cx");
        put(&o, "my claude/CLAUDE.md", "x");
        put(&o, "my claude/hooks/a.js", "x");
        put(&o, "cx/AGENTS.md", "x");
        put(&r, ".claude/settings.json", "{}"); // the default folder is not the one in use
        assert_eq!(rels(&list(&r, &[])), [".claude/CLAUDE.md", ".claude/hooks/a.js", ".codex/AGENTS.md"]);
    }

    #[test]
    fn refuses_credentials_links_and_logs() {
        let (_d, r) = setup();
        put(&r, ".claude/hooks/ok.js", "x");
        for bad in [
            ".claude/.credentials.json",
            ".codex/auth.json",
            ".claude/hooks/.credentials.json",
            ".claude/hooks/auth.json",
            ".claude/hooks/Auth.JSON",
            ".claude/hooks/.env",
            ".claude/hooks/.env.local",
            ".claude/hooks/.envrc",
            ".claude/hooks/.env-prod",
            ".claude/hooks/.env_local",
            ".claude/hooks/.ENV.d/a.js",
            ".claude/hooks/log.jsonl",
            ".claude/hooks/a.js.bak",
            ".claude/hooks/a.bak-2/x.js",
            ".claude/hooks/node_modules/p/i.js",
            ".claude/hooks/.git/config",
            ".claude/mods/m/.claude-plugin/types/t.ts",
            ".claude/skills/synced/SKILL.md",
            ".claude/projects/p.bak/memory/a.md",
            ".codex/skills/.system/s/SKILL.md",
            // half a file, from a Nova that was ended in the middle of a write
            ".claude/hooks/.a.js.nova-replace-12-0.tmp",
            ".claude/skills/mine/.SKILL.md.Nova-Replace-12-34.tmp",
            // what programs write while they run
            ".claude/hooks/state/run.log",
            ".claude/hooks/Run.LOG",
            ".claude/mods/m/data.db",
            ".claude/mods/m/data.db-wal",
            ".claude/mods/m/data.db-shm",
            ".claude/mods/m/x.sqlite",
            ".claude/mods/m/x.sqlite3",
            ".claude/mods/m/x.sqlite-journal",
            ".claude/hooks/half.tmp",
            ".claude/hooks/a.pyc",
            ".claude/hooks/daemon.pid",
            // what a program installs beside its code
            ".claude/hooks/.venv/a.py",
            ".claude/skills/mine/venv/a.py",
            ".claude/skills/mine/lib/site-packages/p/a.py",
            ".claude/hooks/__pycache__/a.txt",
        ] {
            put(&r, bad, "x");
            assert_eq!(part_of(bad), None, "{bad}");
        }
        assert_eq!(rels(&list(&r, &[])), [".claude/hooks/ok.js"]);
        // names that lead somewhere else on Windows
        for bad in [
            "",
            "/",
            ".claude/hooks",
            ".claude/hooks/",
            ".claude/hooks//a.js",
            ".claude/hooks/../../evil",
            ".claude/hooks/./a.js",
            ".claude/hooks/..\\..\\evil",
            ".claude/hooks/a.js:stream",
            ".claude/hooks/auth.json.",
            ".claude/hooks/auth.json ",
            ".claude/../.claude/CLAUDE.md",
            "/.claude/CLAUDE.md",
            "C:/x",
            ".claude/hooks/x./a.js",
            ".claude/hooks/x /a.js",
            ".claude/hooks/NUL",
            ".claude/hooks/con.js",
            ".claude/hooks/Prn/a.js",
            ".claude/hooks/aux.tar.gz",
            ".claude/hooks/COM1",
            ".claude/hooks/com9.txt",
            ".claude/hooks/LPT1.md",
            ".claude/skills/lpt9/SKILL.md",
            ".claude/hooks/nul .txt",
            ".claude/hooks/ENV~1",
            ".codex/rules/AUTH~2.JSO",
        ] {
            assert_eq!(part_of(bad), None, "{bad}");
        }
        for good in ["console.js", "nullable.md", "com10.txt", "com.js", "a~b.js", "a~", "env.js", "auxiliary/a.js", "poetry.lock", "log.js", "db.js", "a.dbx", "dist/a.js", "venv.md", "tmp/a.js"] {
            assert_eq!(part_of(&format!(".claude/hooks/{good}")), Some(Part::ClaudeHooks), "{good}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn links_are_never_followed() {
        let (_d, r) = setup();
        let (_o, other) = setup();
        put(&other, "x/a.js", "x");
        put(&other, "memory/a.md", "x");
        put(&r, ".claude/hooks/ok.js", "x");
        fs::create_dir_all(r.claude.join("skills")).unwrap();
        fs::create_dir_all(r.claude.join("projects").join("p")).unwrap();
        for (link, to) in [
            (r.claude.join("hooks").join("out"), "x"),
            (r.claude.join("mods"), "x"),
            (r.claude.join("skills").join("linked"), "x"),
            (r.claude.join("projects").join("p").join("memory"), "memory"),
            (r.claude.join("projects").join("q"), ""),
            (r.codex.join("rules"), "x"),
        ] {
            junction(&link, &other.home.join(to));
        }
        let l = list(&r, &[]);
        assert_eq!(rels(&l), [".claude/hooks/ok.js"]);
        assert_eq!(l.unreadable, [""; 0]);
    }

    #[test]
    fn parts_turned_off_are_not_listed() {
        let (_d, r) = setup();
        put_all(&r);
        for off in [
            Part::ClaudeRules,
            Part::ClaudeHooks,
            Part::ClaudeSkills,
            Part::ClaudeMemory,
            Part::CodexRules,
            Part::CodexHooks,
        ] {
            let want: Vec<&str> = ALL.iter().filter(|(_, p)| *p != off).map(|(rel, _)| *rel).collect();
            assert_eq!(rels(&list(&r, &[off])), want, "{off:?}");
        }
        assert_eq!(serde_json::to_string(&Part::ClaudeRules).unwrap(), "\"claudeRules\"");
    }

    #[test]
    fn installed_skills_are_only_a_list() {
        let (_d, r) = setup();
        put(&r, ".agents/.skill-lock.json", r#"{"version":3,"skills":{"bought":{"source":"a/b"}}}"#);
        put(&r, ".claude/skills/bought/SKILL.md", "x");
        put(&r, ".claude/skills/mine/SKILL.md", "x");
        put(&r, ".codex/skills/bought/SKILL.md", "x");
        put(&r, ".agents/skills/Bought/SKILL.md", "x");
        put(&r, ".codex/skills/own/SKILL.md", "x");
        assert_eq!(
            rels(&list(&r, &[])),
            [".agents/.skill-lock.json", ".claude/skills/mine/SKILL.md", ".codex/skills/own/SKILL.md"]
        );
        // which skills are installed is not known: the saved ones stay, none is copied by mistake
        put(&r, ".agents/.skill-lock.json", r#"{"skills":{"bou"#);
        let l = list(&r, &[]);
        assert_eq!(rels(&l), [""; 0]);
        assert_eq!(l.unreadable, [".agents/.skill-lock.json", ".claude/skills", ".codex/skills"]);
        assert_eq!(list(&r, &[Part::CodexHooks]).unreadable, [".agents/.skill-lock.json", ".claude/skills"]);
        assert_eq!(list(&r, &[Part::ClaudeSkills]).unreadable, [".codex/skills"]);
    }

    #[cfg(windows)]
    #[test]
    fn an_own_skill_with_a_name_from_the_list_is_saved() {
        let (_d, r) = setup();
        // names that lead somewhere else are no folder in `.agents/skills`, whatever is there
        put(&r, LOCK_REL, r#"{"skills":{"own":{"source":"a/b"},"cx":{"source":"a/b"},"..":{},"..\\..\\.claude\\skills\\own":{}}}"#);
        put(&r, ".claude/skills/own/SKILL.md", "mine");
        put(&r, ".codex/skills/cx/SKILL.md", "mine");
        let own = [LOCK_REL, ".claude/skills/own/SKILL.md", ".codex/skills/cx/SKILL.md"];
        assert_eq!(rels(&list(&r, &[])), own);
        // with the tool's folder it is the installed one, also when that folder is a link
        put(&r, ".agents/skills/own/SKILL.md", "x");
        assert_eq!(rels(&list(&r, &[])), [LOCK_REL, ".codex/skills/cx/SKILL.md"]);
        junction(&r.home.join(".agents/skills/cx"), &r.codex);
        assert_eq!(rels(&list(&r, &[])), [LOCK_REL]);
        // the tool's folders are somewhere that is away: which are installed is not known
        let (away, skills) = (r.home.join("away"), r.home.join(".agents/skills"));
        fs::rename(&skills, &away).unwrap();
        junction(&skills, &away);
        assert_eq!(rels(&list(&r, &[])), [LOCK_REL]);
        fs::rename(&away, r.home.join("unplugged")).unwrap();
        let l = list(&r, &[]);
        assert_eq!((rels(&l), l.unreadable.clone()), (vec![], [LOCK_REL, ".claude/skills", ".codex/skills"].map(String::from).to_vec()));
    }

    #[test]
    fn mcp_servers_come_without_the_rest() {
        let (_d, r) = setup();
        let account = "someone-else";
        let write = |starts: u32, body: &str| {
            put(&r, ".claude.json", format!(r#"{{"numStartups":{starts},"oauthAccount":{{"x":"{account}"}},{body}}}"#))
        };
        let servers = r#""mcpServers":{"b":{"command":"x"},"a":{"url":"http://h"}},"projects":{"C:/p":{"history":["hi"],"mcpServers":{"c":{"command":"y"}}},"C:/q":{"mcpServers":{}},"C:/r":{}}"#;
        write(1, servers);
        let first = found(&r, MCP_REL);
        let text = String::from_utf8(kept(&r, MCP_REL)).unwrap();
        assert_eq!(first.size, text.len() as u64);
        assert!(text.starts_with("{\n  \"user\": {\n    \"b\"") && text.ends_with("}\n"), "{text}");
        assert_eq!(
            serde_json::from_str::<Value>(&text).unwrap(),
            json!({"user":{"b":{"command":"x"},"a":{"url":"http://h"}},"projects":{"C:/p":{"c":{"command":"y"}}}})
        );
        // the rest of the file changes all day: that is no change of the servers
        write(2, servers);
        assert_eq!(found(&r, MCP_REL), first);
        write(2, r#""mcpServers":{"b":{"command":"z"},"a":{"url":"http://h"}}"#);
        assert_ne!(found(&r, MCP_REL).mtime, first.mtime);
        // a key in a server is found like any other
        write(3, &format!(r#""mcpServers":{{"b":{{"env":{{"X_TOKEN":"{}"}}}}}}"#, "q7".repeat(10)));
        assert_eq!(clean(&r, &found(&r, MCP_REL)), Clean::Out(Why::Secret));
        // no servers: no file, and nothing is wrong
        write(4, r#""mcpServers":{}"#);
        let l = list(&r, &[]);
        assert!(l.files.is_empty() && l.unreadable.is_empty());
        // half written: the saved servers stay
        put(&r, ".claude.json", r#"{"mcpServers":{"b""#);
        let l = list(&r, &[]);
        assert_eq!((rels(&l).len(), l.unreadable), (0, vec![MCP_REL.to_string()]));
        assert!(list(&r, &[Part::ClaudeRules]).unreadable.is_empty());
    }

    /// One made-up key for each pattern, in the order of `PATTERNS`. Put together here, so that no text in this
    /// file looks like a key.
    fn samples() -> [String; PATTERNS.len()] {
        let s = |start: &[&str], fill: &str, n: usize| start.concat() + &fill.repeat(n);
        [
            s(&["sk-", "ant-"], "a_1-", 2),
            s(&["sk-", "proj-"], "aB1_-", 4),
            s(&["s", "k-"], "aB12", 8),
            s(&["gh", "p_"], "aB12", 5),
            s(&["github", "_pat_"], "aB1_", 5),
            s(&["np", "m_"], "aB12", 9),
            s(&["h", "f_"], "aB123", 6),
            s(&["nf", "p_"], "aB123", 6),
            s(&["AK", "IA"], "AB12", 4),
            s(&["-----BEGIN ", "RSA PRIVATE", " KEY-----"], "", 0),
            s(&["xo", "xb-"], "1a-B", 2),
            s(&["AI", "za"], "aB1_-", 7),
            s(&["Bea", "rer "], "a1._-", 4),
            s(&["sk-or", "-v1-"], "aB12", 8),
            s(&["sk", "_live_"], "aB12", 5),
            s(&["glp", "at-"], "aB1_-", 4),
            s(&["xa", "pp-"], "1a-B", 5),
            s(&["gs", "k_"], "aB12", 8),
            s(&["ey", "Jh"], "aB1_", 3) + &s(&[".ey", "Jz"], "aB1_", 3) + ".",
            s(&["Authorization: ", "Basic "], "aB1+", 4) + "==",
            s(&["wh", "sec_"], "aB12", 6),
            s(&["\"API", "_KEY\": \""], "x!", 8) + "\"",
        ]
    }

    #[test]
    fn every_secret_pattern_is_found() {
        let (_d, r) = setup();
        for (i, key) in samples().iter().enumerate() {
            assert!(Regex::new(PATTERNS[i]).unwrap().is_match(key), "pattern {i} misses its sample");
            // text and any other kind of file, Hebrew letters right before the key, and bytes that are not UTF-8
            for (rel, body) in [
                (".claude/hooks/a.js", format!("const x = 1;\n{key}\n").into_bytes()),
                (".claude/hooks/a.bin", key.clone().into_bytes()),
                (".claude/hooks/b.md", format!("\u{5de}\u{5e4}\u{5ea}\u{5d7}{key}\u{5d0}").into_bytes()),
                (".claude/hooks/c.md", [b"\xff\xe9 ", key.as_bytes(), b" \xc3"].concat()),
                (".claude/hooks/d.ps1", std::iter::once(0xfeff).chain(key.encode_utf16()).flat_map(u16::to_le_bytes).collect()),
                (".claude/hooks/e.ps1", std::iter::once(0xfeff).chain(key.encode_utf16()).flat_map(u16::to_be_bytes).collect()),
            ] {
                put(&r, rel, body);
                assert_eq!(clean(&r, &found(&r, rel)), Clean::Out(Why::Secret), "pattern {i} in {rel}");
            }
        }
        // other ways to write a value, and what only looks like a key
        let long = "q7".repeat(8);
        for (body, secret) in [
            (format!("password = '{long}'"), true),
            (format!("clientSecret:\"{long}\""), true),
            (format!("api-key=\"{long}\""), true),
            (format!("token = \"{}\"", &long[1..]), false),
            ("token = process.env.TOKEN".into(), false),
            (format!("task-sk-{}", "aB12".repeat(8)), false),
            (format!("x{}{}", "ghp_", "aB12".repeat(5)), false),
        ] {
            put(&r, ".codex/config.toml", &body);
            let out = clean(&r, &found(&r, ".codex/config.toml")) == Clean::Out(Why::Secret);
            assert_eq!(out, secret, "{body}");
        }
    }

    #[test]
    fn over_5_mb_is_left_out() {
        let (_d, r) = setup();
        put(&r, ".claude/hooks/most.bin", vec![b'a'; MAX as usize]);
        put(&r, ".claude/hooks/over.bin", vec![b'a'; MAX as usize + 1]);
        assert_eq!(kept(&r, ".claude/hooks/most.bin").len() as u64, MAX);
        assert_eq!(clean(&r, &found(&r, ".claude/hooks/over.bin")), Clean::Out(Why::TooBig));
        // a big .claude.json is no reason to leave its few servers out
        put(&r, ".claude.json", format!(r#"{{"x":"{}","mcpServers":{{"a":{{"command":"x"}}}}}}"#, "a".repeat(MAX as usize)));
        assert!(kept(&r, MCP_REL).len() < 200);
    }

    #[test]
    fn tokens_round_trip() {
        for home in [r"C:\Users\Dan", "C:\\Users\\דנה כהן", r"D:\my home\a.b (c)+"] {
            let h = Path::new(home);
            let double = home.replace('\\', r"\\");
            let fwd = home.replace('\\', "/");
            let posix = format!("/{}{}", home[..1].to_lowercase(), &fwd[2..]);
            for (text, tokens) in [
                (format!(r"cd {home}\x"), r"cd {{HOME}}\x"),
                (format!("cd {home}\nnext"), "cd {{HOME}}\nnext"),
                (format!(r#"{{"a":"{double}\\x"}}"#), r#"{"a":"{{HOME}}\\x"}"#),
                (format!(r#"{{"a":"{fwd}/x"}}"#), r#"{"a":"{{HOME}}/x"}"#),
                (format!("ls {posix}/x"), "ls {{HOME_POSIX}}/x"),
                (format!("ls {posix}"), "ls {{HOME_POSIX}}"),
                (format!("{home}\\a;{fwd}/b;{posix}/c"), "{{HOME}}\\a;{{HOME}}/b;{{HOME_POSIX}}/c"),
            ] {
                assert_eq!(to_tokens(&text, h), tokens, "{text}");
                assert_eq!(from_tokens(tokens, h), text);
            }
            // The folder alone: `{{HOME}}` would come back with single backslashes, so `/` has a token of its own, and
            // double ones stay (in JSON the string itself is converted, see `json_strings`).
            assert_eq!(to_tokens(&format!("cd '{fwd}'"), h), "cd '{{HOME_FWD}}'");
            assert_eq!(from_tokens("cd '{{HOME_FWD}}'", h), format!("cd '{fwd}'"));
            for text in [format!("x('{double}')"), format!(r#""\"{double}\"""#)] {
                assert_eq!(to_tokens(&text, h), text);
            }
        }
        let dan = Path::new(r"C:\Users\Dan");
        // somebody else's folder
        for text in [
            r"C:\Users\Daniel\x",
            r"C:\Users\Dan_2\x",
            "C:\\Users\\Dan\u{5d0}\\x",
            "C:/Users/Daniel/x",
            r"C:\\Users\\Daniel\\x",
            "/c/Users/Daniel/x",
            "x/c/Users/Dan/x",
            r"D:\Users\Dan\x",
        ] {
            assert_eq!(to_tokens(text, dan), text);
        }
        assert_eq!(to_tokens(r"C:\Users\Daniel;C:\Users\Dan\x", dan), r"C:\Users\Daniel;{{HOME}}\x");
        // Windows does not care about case; the home folder may end with a slash
        assert_eq!(to_tokens(r"c:\users\dan\x", dan), r"{{HOME}}\x");
        assert_eq!(to_tokens(r"C:\Users\Dan\x", Path::new("C:/Users/Dan/")), r"{{HOME}}\x");
        // to another PC
        assert_eq!(from_tokens(r#""{{HOME}}\\a" {{HOME_POSIX}}/b"#, Path::new(r"E:\Eve")), r#""E:\\Eve\\a" /e/Eve/b"#);
        // no home to speak of: nothing changes
        for odd in ["", r"C:\", r"\\server\share\dan", "/home/dan"] {
            assert_eq!(to_tokens(r"C:\x", Path::new(odd)), r"C:\x");
            assert_eq!(from_tokens(r"C:\x {{HOME}}", Path::new(odd)), r"C:\x {{HOME}}");
        }
    }

    #[test]
    fn home_paths_become_tokens_in_text_files_only() {
        let (_d, r) = setup();
        let line = format!("{}\\x", r.home.display());
        for rel in [".claude/CLAUDE.md", ".claude/hooks/a.PS1", ".codex/config.toml", ".codex/rules/a.rules", ".claude/hooks/a.yml"] {
            put(&r, rel, &line);
            assert_eq!(kept(&r, rel), br"{{HOME}}\x", "{rel}");
            assert!(is_text(rel));
        }
        for rel in [".claude/hooks/a.bin", ".claude/hooks/README"] {
            put(&r, rel, &line);
            assert_eq!(kept(&r, rel), line.as_bytes(), "{rel}");
            assert!(!is_text(rel));
        }
        let project = r.home.to_str().unwrap().replace('\\', "/");
        put(&r, ".claude.json", format!(r#"{{"projects":{{"{project}/p":{{"mcpServers":{{"a":{{"command":"x"}}}}}}}}}}"#));
        assert!(String::from_utf8(kept(&r, MCP_REL)).unwrap().contains(r#""{{HOME}}/p""#));
    }

    #[test]
    fn bytes_stay_when_not_utf8() {
        let (_d, r) = setup();
        let mut body = format!("{}\\x ", r.home.display()).into_bytes();
        body.extend(b"\xe9\xff\r\n\x00");
        put(&r, ".claude/hooks/a.ps1", &body);
        assert_eq!(kept(&r, ".claude/hooks/a.ps1"), body);
        // UTF-8 with a byte order mark and Windows line ends stays as it is, too
        put(&r, ".claude/hooks/b.ps1", "\u{feff}a\r\nb\n\u{5d0}");
        assert_eq!(kept(&r, ".claude/hooks/b.ps1"), "\u{feff}a\r\nb\n\u{5d0}".as_bytes());
    }

    #[cfg(windows)]
    #[test]
    fn a_locked_file_is_unreadable_not_gone() {
        let (_d, r) = setup();
        let held = hold(&put(&r, ".claude/hooks/a.js", "x"));
        assert_eq!(clean(&r, &found(&r, ".claude/hooks/a.js")), Clean::Out(Why::Unreadable));
        drop(held);
        assert_eq!(kept(&r, ".claude/hooks/a.js"), b"x");
        // gone between the look and the read: the next look says so
        let f = found(&r, ".claude/hooks/a.js");
        fs::remove_file(&f.abs).unwrap();
        assert_eq!(clean(&r, &f), Clean::Out(Why::Unreadable));

        let held = hold(&put(&r, ".claude.json", r#"{"mcpServers":{"a":{}}}"#));
        assert_eq!(list(&r, &[]).unreadable, [MCP_REL]);
        drop(held);

        let held = hold(&put(&r, ".agents/.skill-lock.json", "{}"));
        assert_eq!(list(&r, &[]).unreadable, [".agents/.skill-lock.json", ".claude/skills", ".codex/skills"]);
        drop(held);
        assert!(list(&r, &[]).unreadable.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_that_cannot_be_read_is_named() {
        let (_d, r) = setup();
        put(&r, ".claude/hooks/ok.js", "x");
        put(&r, ".claude/hooks/shut/a.js", "x");
        put(&r, ".claude/projects/p/memory/a.md", "x");
        put(&r, ".codex/skills/own/SKILL.md", "x");
        let held = [
            hold(&r.claude.join("hooks").join("shut")),
            hold(&r.claude.join("projects")),
            hold(&r.codex.join("skills")),
        ];
        let l = list(&r, &[]);
        assert_eq!(rels(&l), [".claude/hooks/ok.js"]);
        assert_eq!(l.unreadable, [".claude/hooks/shut", ".claude/projects", ".codex/skills"]);
        drop(held);
        let l = list(&r, &[]);
        assert_eq!((l.files.len(), l.unreadable.len()), (4, 0));
    }

    #[test]
    fn half_a_character_in_the_history_does_not_hide_the_servers() {
        let (_d, r) = setup();
        let body = r#"{"tips":"\ud83d","projects":{"C:/p":{"history":[{"display":"fix \ud83d"}],"mcpServers":{"a":{"command":"x"}}}},"mcpServers":null}"#;
        put(&r, ".claude.json", body);
        assert_eq!(list(&r, &[]).unreadable, [""; 0]);
        let v: Value = serde_json::from_slice(&kept(&r, MCP_REL)).unwrap();
        assert_eq!(v, json!({"user":{},"projects":{"C:/p":{"a":{"command":"x"}}}}));
    }

    #[test]
    fn a_missing_root_is_not_everything_deleted() {
        let (_d, r) = setup();
        put_all(&r);
        fs::remove_dir_all(&r.codex).unwrap();
        let l = list(&r, &[]);
        assert_eq!(l.unreadable, [".codex"]);
        assert!(l.files.len() == 11 && l.files.iter().all(|f| !f.rel.starts_with(".codex/")));
        assert!(list(&r, &[Part::CodexRules, Part::CodexHooks]).unreadable.is_empty());
        // a file in its place, and Claude's folder gone too: its servers are under it, the list of skills is not
        fs::write(&r.codex, "x").unwrap();
        fs::remove_dir_all(&r.claude).unwrap();
        let l = list(&r, &[]);
        assert_eq!((rels(&l), l.unreadable.clone()), (vec![LOCK_REL], vec![".claude".to_string(), ".codex".to_string()]));
    }

    #[cfg(windows)]
    #[test]
    fn a_root_that_leads_to_a_missing_drive_is_unreadable() {
        let (_d, r) = setup();
        let (_o, other) = setup();
        let drive = other.home.join("drive");
        fs::create_dir(&drive).unwrap();
        fs::remove_dir(&r.codex).unwrap();
        junction(&r.codex, &drive);
        fs::write(drive.join("AGENTS.md"), "x").unwrap();
        let l = list(&r, &[]);
        assert_eq!((rels(&l), l.unreadable.len()), (vec![".codex/AGENTS.md"], 0));
        assert_eq!(kept(&r, ".codex/AGENTS.md"), b"x");
        fs::remove_dir_all(&drive).unwrap();
        assert_eq!(list(&r, &[]).unreadable, [".codex"]);
        // the same for the folder with the list of installed skills
        fs::create_dir(&drive).unwrap();
        junction(&r.home.join(".agents"), &drive);
        fs::remove_dir(&drive).unwrap();
        assert_eq!(list(&r, &[Part::CodexRules, Part::CodexHooks]).unreadable, [LOCK_REL, ".claude/skills"]);
    }

    #[test]
    fn json_strings_are_converted_one_by_one() {
        let dan = Path::new(r"C:\Users\Dan");
        let eve = Path::new(r"E:\Eve");
        let to = |t: &str| String::from_utf8(saved("a.JSON", t.into(), dan)).unwrap();
        let back = |t: &str, h: &Path| String::from_utf8(restored("a.json", t.into(), h)).unwrap();
        let text = "{\r\n  \"C:/Users/Dan\" : { \"d\":[\"C:\\\\Users\\\\Dan\"], \"n\": 1.50, \"e\": \"\\u00e9\\/\" },\n\t\"p\": \"C:\\\\Users\\\\Dan\\\\x \\\"/c/Users/Dan\\\"\" }";
        let tokens = "{\r\n  \"{{HOME_FWD}}\" : { \"d\":[\"{{HOME}}\"], \"n\": 1.50, \"e\": \"\\u00e9\\/\" },\n\t\"p\": \"{{HOME}}\\\\x \\\"{{HOME_POSIX}}\\\"\" }";
        assert_eq!(to(text), tokens);
        assert_eq!(back(tokens, dan), text);
        let v: Value = serde_json::from_str(&back(tokens, eve)).unwrap();
        assert_eq!((&v["E:/Eve"]["d"][0], &v["p"]), (&json!(r"E:\Eve"), &json!(r#"E:\Eve\x "/e/Eve""#)));
        // nothing to convert: not a byte changes, with a byte order mark and half a character too
        for same in ["", "{ \"a\" :\t[ 1e3 , \"\\u0041\\/ \\ud83d\" ] }\r\n\r\n", "\u{feff}{\"a\":\"\\u0062\"}", "not json"] {
            assert_eq!(to(same), same);
            assert_eq!(back(same, dan), same);
        }
        assert_eq!(to("\u{feff}[\"C:\\\\Users\\\\Dan\"]"), "\u{feff}[\"{{HOME}}\"]");
        // half a character beside a path, and JSON with a comment: the text way, there and back
        for odd in [r#"["C:\\Users\\Dan\\x \ud83d", "C:\\Users\\Dan"]"#, "// mine\n{\"a\":\"C:\\\\Users\\\\Dan\\\\x\"}"] {
            assert!(to(odd).contains(r"{{HOME}}\\x"), "{odd}");
            assert_eq!(back(&to(odd), dan), odd);
        }
        // a backup the script made
        let old = r#"{"a":"{{HOME}}","{{HOME}}":"{{HOME}}/x","b":"{{HOME}}\\x","c":"{{HOME_POSIX}}/x"}"#;
        assert_eq!(back(old, dan), r#"{"a":"C:\\Users\\Dan","C:\\Users\\Dan":"C:/Users/Dan/x","b":"C:\\Users\\Dan\\x","c":"/c/Users/Dan/x"}"#);
        // in the servers' own file
        let (_d, r) = setup();
        let project = r.home.to_str().unwrap().replace('\\', "/");
        put(&r, ".claude.json", format!(r#"{{"projects":{{"{project}":{{"mcpServers":{{"a":{{"command":"x"}}}}}}}}}}"#));
        let raw = kept(&r, MCP_REL);
        let v: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(v["projects"], json!({"{{HOME_FWD}}":{"a":{"command":"x"}}}));
        let v: Value = serde_json::from_slice(&restored(MCP_REL, raw, eve)).unwrap();
        assert_eq!(v["projects"], json!({"E:/Eve":{"a":{"command":"x"}}}));
    }

    #[test]
    fn a_token_written_by_the_user_stays() {
        let dan = Path::new(r"C:\Users\Dan");
        for text in [
            "s.replace('{{HOME}}', home)",
            "s.replace('{{HOME_POSIX}}', home) // {{HOME_FWD}}",
            r"{{HOME}}\a {{{HOME}} {{!HOME}} {{!!HOME_X {{HOME C:\Users\Dan\{{HOME}}",
            r#"{"a":"{{HOME}}","{{HOME_POSIX}}":"{{HOME}}\\x C:\\Users\\Dan\\y"}"#,
        ] {
            for rel in ["a.js", "a.json", "a.md"] {
                let tokens = saved(rel, text.into(), dan);
                assert!(!String::from_utf8_lossy(&tokens).starts_with("{{HOME}}"));
                assert_eq!(String::from_utf8(restored(rel, tokens, dan)).unwrap(), text, "{rel}");
            }
        }
        let (_d, r) = setup();
        put(&r, ".claude/hooks/a.js", "s.replace('{{HOME}}', home)");
        assert_eq!(restored("a.js", kept(&r, ".claude/hooks/a.js"), dan), b"s.replace('{{HOME}}', home)");
        // not text: nothing is converted, either way
        assert_eq!(saved("a.bin", b"{{HOME}}".to_vec(), dan), b"{{HOME}}");
        assert_eq!(restored("a.bin", b"{{HOME}}".to_vec(), dan), b"{{HOME}}");
        assert_eq!(restored("a.js", b"{{HOME}}\xff".to_vec(), dan), b"{{HOME}}\xff");
    }

    #[test]
    fn keys_in_flags_urls_and_assignments_are_found() {
        let (_d, r) = setup();
        let v = "q7".repeat(8); // 16 characters
        let ctx = ["ctx7", "sk-1234567890ab"].concat();
        let secret = |rel: &str, body: &str| {
            put(&r, rel, body);
            clean(&r, &found(&r, rel)) == Clean::Out(Why::Secret)
        };
        let (js, md) = (".claude/hooks/a.js", ".claude/hooks/a.md");
        let (json, toml) = (".claude/settings.json", ".codex/config.toml");
        let (sh, ps1, rules) = (".claude/hooks/a.sh", ".claude/hooks/a.ps1", ".codex/rules/a.rules");
        for (rel, body) in [
            (json, format!(r#"{{"args":["-y","--api-key","{ctx}"]}}"#)),
            (json, format!("{{\"args\":[\n  \"--api-key\",\n  \"{ctx}\"\n]}}")),
            (toml, format!("args = ['--token', '{v}']")),
            (js, format!(r#"run(["--secret","{v}"])"#)),
            (rules, format!(r#"prefix_rule(pattern=["x", "--password", "{v}"])"#)),
            (json, format!(r#"{{"args":["--client-secret","{v}"]}}"#)),
            (json, format!(r#"{{"command":"sh -c '[\"--token\",\"{v}\"]'"}}"#)),
            (json, format!(r#"{{"args":["--api-key={ctx}"]}}"#)),
            (md, format!("run x --token={v} now")),
            (js, format!("x --Auth-Token={v}")),
            (json, format!(r#"{{"command":"x --password=\"{v}\""}}"#)),
            (json, format!(r#"{{"url":"https://h/mcp?apiKey={v}"}}"#)),
            (md, format!("https://h/?a=1&token={v}#x")),
            (js, format!("'https://h/?access_token={v}'")),
            (md, format!("https://h/?a=1&amp;api_key={v}")),
            (sh, format!("export API_TOKEN={v}")),
            (sh, format!("a=1\nDB_PASSWORD={v}\n")),
            (ps1, format!("$env:API_TOKEN={v}")),
            (ps1, format!("docker run -e DB_PASSWORD={v}")),
            (toml, format!(r#"args = ["-e", "API_TOKEN={v}"]"#)),
            (rules, format!(r#"prefix_rule(pattern=["env", "MY_SECRET={v}"])"#)),
            (json, format!(r#"{{"command":"OPENAI_API_KEY={v} node x"}}"#)),
        ] {
            assert!(secret(rel, &body), "missed in {rel}: {body}");
        }
        let refs = [
            "$SOME_LONG_TOKEN_NAME",
            "${SOME_LONG_TOKEN_NAME}",
            "${SOME_LONG_TOKEN_NAME:-}",
            "%SOME_LONG_TOKEN_NAME%",
            "$env:SOME_LONG_TOKEN_NAME",
            "process.env.SOME_LONG_TOKEN_NAME",
            "${process.env.SOME_LONG_TOKEN_NAME}",
        ];
        for value in refs.into_iter().chain([&v[1..]]) {
            for (rel, body) in [
                (json, format!(r#"{{"args":["--api-key","{value}"]}}"#)),
                (json, format!(r#"{{"args":["--api-key={value}"]}}"#)),
                (js, format!("`https://h/?a=1&token={value}&b=2`")),
                (json, format!(r#"{{"url":"https://h/?apiKey={value}"}}"#)),
                (sh, format!("export API_TOKEN={value}; run")),
                (ps1, format!("x -e DB_SECRET={value}")),
                (toml, format!(r#"args = ["API_TOKEN={value}"]"#)),
                (rules, format!(r#"["API_TOKEN={value}"]"#)),
            ] {
                assert!(!secret(rel, &body), "wrong in {rel}: {body}");
            }
        }
        for (rel, body) in [
            (sh, "API_TOKEN=$(get_the_token_from_the_vault now)".to_string()),
            (js, "const u = `https://h/?token=${encodeURIComponent(token)}`".into()),
            (js, "const token=makeAnAccessTokenForTheUser()".into()), // code, not a value
            (ps1, "$token=Get-TheTokenFromTheVault".into()),
            (md, format!("https://h/?key={v}")),
            (md, "run x --token=<the-token-you-were-given>".into()),
            (json, format!(r#"{{"args":["--max-tokens","{v}"]}}"#)),
        ] {
            assert!(!secret(rel, &body), "wrong in {rel}: {body}");
        }
        // a reference does not hide a value beside it, nor a value in its default
        assert!(secret(sh, &format!("API_TOKEN=$X{}{v}", '-')));
        assert!(secret(sh, &format!("API_TOKEN=${{X:-{v}}}")));
    }

    #[test]
    fn claude_json_is_read_where_claude_keeps_it() {
        let server = |n: &str| format!(r#"{{"mcpServers":{{"{n}":{{"command":"x"}}}}}}"#);
        let (_d, mut r) = setup();
        let (_o, o) = setup();
        put(&r, ".claude.json", server("home"));
        put(&o, "cfg/.claude.json", server("cfg"));
        put(&r, ".claude/.claude.json", server("inside"));
        let name = |r: &Roots| {
            let v: Value = serde_json::from_slice(&kept(r, MCP_REL)).unwrap();
            v["user"].as_object().unwrap().keys().next().unwrap().clone()
        };
        assert_eq!(name(&r), "home");
        // the same folder, spelled another way
        r.claude = PathBuf::from(r.claude.to_str().unwrap().to_uppercase().replace('\\', "/"));
        assert_eq!(name(&r), "home");
        r.claude = o.home.join("cfg");
        assert_eq!(name(&r), "cfg");
        assert_eq!(found(&r, MCP_REL).abs, r.claude.join(".claude.json"));
        fs::remove_file(r.claude.join(".claude.json")).unwrap();
        assert!(list(&r, &[]).files.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_swapped_for_a_junction_is_not_read() {
        let (_d, r) = setup();
        let (_o, other) = setup();
        put(&other, "deep/a.js", "theirs");
        put(&r, ".claude/hooks/deep/a.js", "mine");
        let f = found(&r, ".claude/hooks/deep/a.js");
        assert_eq!(clean(&r, &f), Clean::Keep(b"mine".to_vec()));
        fs::remove_dir_all(r.claude.join("hooks").join("deep")).unwrap();
        junction(&r.claude.join("hooks").join("deep"), &other.home.join("deep"));
        assert_eq!(clean(&r, &f), Clean::Out(Why::Unreadable));
        // a folder further up
        fs::remove_dir(r.claude.join("hooks").join("deep")).unwrap();
        fs::remove_dir(r.claude.join("hooks")).unwrap();
        junction(&r.claude.join("hooks"), &other.home);
        assert_eq!(clean(&r, &f), Clean::Out(Why::Unreadable));
    }

    #[test]
    fn projects_that_differ_in_case_become_one() {
        let (_d, r) = setup();
        let home = r.home.to_str().unwrap().replace('\\', "/");
        let low = home.to_lowercase();
        put(
            &r,
            ".claude.json",
            format!(
                r#"{{"projects":{{"{home}/p":{{"mcpServers":{{"a":{{"command":"1"}},"b":{{"command":"1"}}}}}},"C:/other":{{"mcpServers":{{"o":{{}}}}}},"{low}/P":{{"mcpServers":{{"b":{{"command":"2"}},"c":{{"command":"2"}}}}}}}}}}"#
            ),
        );
        let raw = String::from_utf8(kept(&r, MCP_REL)).unwrap();
        assert_eq!(raw.matches("{{HOME}}").count(), 1, "{raw}");
        assert_eq!(
            serde_json::from_str::<Value>(&raw).unwrap()["projects"],
            json!({"{{HOME}}/p":{"a":{"command":"1"},"b":{"command":"1"},"c":{"command":"2"}},"C:/other":{"o":{}}})
        );
    }

    #[cfg(windows)]
    #[test]
    fn a_linked_list_of_installed_skills_is_unreadable() {
        let (_d, r) = setup();
        put(&r, ".claude/skills/bought/SKILL.md", "x");
        put(&r, ".codex/skills/own/SKILL.md", "x");
        // a symbolic link to a file needs rights a test may not have; a junction in its place is a link, too
        fs::create_dir(r.home.join(".agents")).unwrap();
        junction(&r.home.join(LOCK_REL), &r.home.join(".agents"));
        let l = list(&r, &[]);
        assert_eq!(rels(&l), [""; 0]);
        assert_eq!(l.unreadable, [LOCK_REL, ".claude/skills", ".codex/skills"]);
        // a linked .claude.json: its saved servers stay
        junction(&r.home.join(".claude.json"), &r.home.join(".agents"));
        assert!(list(&r, &[]).unreadable.contains(&MCP_REL.to_string()));
    }

    #[test]
    fn a_reference_with_a_fallback_is_judged_by_its_fallback() {
        let (_d, r) = setup();
        let v = "q7".repeat(8);
        let secret = |rel: &str, body: &str| {
            put(&r, rel, body);
            clean(&r, &found(&r, rel)) == Clean::Out(Why::Secret)
        };
        let (sh, json, js) = (".claude/hooks/a.sh", ".claude/settings.json", ".claude/hooks/a.js");
        for body in [
            "export GITHUB_TOKEN=${GITHUB_TOKEN:-$(gh auth token)}",
            "export GITHUB_TOKEN=\"${GITHUB_TOKEN:-$(gh auth token)}\"",
            "export GITHUB_TOKEN=\"${GITHUB_TOKEN:-$(gh auth token --hostname \"$(cat the_host_name_file)\")}\"",
            "GITHUB_TOKEN=${GITHUB_TOKEN:-`gh auth token --hostname github.com`}",
            "GITHUB_TOKEN=`gh_auth_token_from_the_vault`",
            "API_TOKEN=${GITHUB_TOKEN:-$GH_TOKEN}",
            "API_TOKEN=\"${GITHUB_TOKEN:-$GH_TOKEN}\"",
            "API_TOKEN=${GITHUB_TOKEN:-${GH_TOKEN}}",
            "API_TOKEN=${GITHUB_TOKEN:-${GH_TOKEN:-$(gh auth token)}}",
            "API_TOKEN=${GITHUB_TOKEN:-$HOME/.config/some/long/file.txt}",
            "API_TOKEN=${GITHUB_TOKEN:-none}",
            "API_TOKEN=${GITHUB_TOKEN:?set the token before this runs}",
            "TOKEN=$HOME/.config/some/long/file.txt",
            "TOKEN=\"$HOME/.config/some/long/file.txt\"",
            "TOKEN=${XDG_CONFIG_HOME:-$HOME/.config}/some/long/file.txt",
            r"TOKEN=%USERPROFILE%\.config\some\long\file.txt",
            "x --token=$(cat /some/long/file/name.txt) --more",
        ] {
            assert!(!secret(sh, body), "wrong: {body}");
        }
        for body in [
            r#"{"command":"GITHUB_TOKEN=${GITHUB_TOKEN:-$(gh auth token)} node x"}"#,
            r#"{"command":"GITHUB_TOKEN=\"${GITHUB_TOKEN:-$(gh auth token)}\" node x"}"#,
            r#"{"args":["--token","${GITHUB_TOKEN:-$GH_TOKEN}"]}"#,
        ] {
            assert!(!secret(json, body), "wrong: {body}");
        }
        assert!(!secret(js, "`https://h/?token=${t}&token=${encodeURIComponent(theTokenOfTheUser)}`"));
        for body in [
            format!("API_TOKEN=${{API_TOKEN:={v}}}"),
            format!("API_TOKEN=\"${{API_TOKEN:={v}}}\""),
            format!("API_TOKEN=${{API_TOKEN-{v}}}"),
            format!("API_TOKEN=${{API_TOKEN={v}}}"),
            format!("API_TOKEN=${{API_TOKEN:-{v}}}"),
            format!("API_TOKEN=${{API_TOKEN:-\"{v}\"}}"),
            format!("API_TOKEN=${{A:-${{B:-{v}}}}}"),
            format!("API_TOKEN=${{A:-{v}}}/x"),
            format!("API_TOKEN=$(id){v}"),
            format!("API_TOKEN=$USER:{v}"),
            format!("API_TOKEN=$X OTHER_TOKEN={v}"),
            format!("API_TOKEN=B_TOKEN={v}"),
            format!("x --token=${{T:-{v}}}"),
            format!("curl https://h/?token=${{T:-{v}}}"),
        ] {
            assert!(secret(sh, &body), "missed: {body}");
        }
        assert!(secret(json, &format!(r#"{{"args":["--token","${{T:={v}}}"]}}"#)));
        assert!(secret(json, &format!(r#"{{"command":"API_TOKEN=\"${{T-{v}}}\" node x"}}"#)));
        // a quote escaped in JSON is no part of the value
        assert!(!secret(json, &format!(r#"{{"command":"API_TOKEN=\"{}\" node x"}}"#, &v[1..])));
        // something that never ends
        assert!(!secret(sh, "API_TOKEN=$(\nx") && !secret(sh, "API_TOKEN=${X:-") && !secret(sh, "API_TOKEN=$"));
    }

    #[test]
    fn a_variable_as_a_quoted_value_is_no_secret() {
        let (_d, r) = setup();
        let v = "q7".repeat(8);
        let live = ["sk", "_live_", "abcdefgh12345678"].concat();
        for (body, secret) in [
            (r#"{"token": "${GITHUB_PERSONAL_ACCESS_TOKEN}"}"#.to_string(), false),
            (r#"{"api_key": "$SOME_LONG_VARIABLE"}"#.into(), false),
            (r#"{"api_key": "%SOME_LONG_VARIABLE%"}"#.into(), false),
            (r#"{"api_key": "$env:SOME_LONG_VARIABLE"}"#.into(), false),
            (r#"{"api_key": "${SOME_VARIABLE:-$OTHER}"}"#.into(), false),
            (r#""X-API-Key" = "CONTEXT7_API_KEY""#.into(), false),
            (r#"bearer_token_env_var = "MY_SERVICE_TOKEN""#.into(), false),
            (r#"token = "MY_SERVICE_TOKEN_2""#.into(), false),
            (format!(r#"{{"api_key": "{live}"}}"#), true),
            (r#"{"token":"ABCDEFGH12345678"}"#.into(), true),
            (r#"{"token":"_ABCDEFGH1234567"}"#.into(), true),
            (r#"{"token":"1_ABCDEFGH123456"}"#.into(), true),
            (r#"{"token":"ABCDEFGH_1234567a"}"#.into(), true),
            (format!(r#"{{"token":"${{X:-{v}}}"}}"#), true),
            (format!(r#"{{"password":"$2b$10${v}/{v}"}}"#), true), // a hash, no variables
            (r#"{"token":"abc${SOME_VARIABLE}"}"#.into(), true), // more than a reference: as the script
            // one that is fine does not hide the next
            (format!(r#"{{"token":"MY_SERVICE_TOKEN","secret":"{v}"}}"#), true),
        ] {
            for rel in [".codex/config.toml", ".claude/hooks/a.md"] {
                put(&r, rel, &body);
                assert_eq!(clean(&r, &found(&r, rel)) == Clean::Out(Why::Secret), secret, "{rel}: {body}");
            }
        }
    }

    /// The home folder's pattern is built once for a file. Built for every string this took minutes.
    #[test]
    fn a_json_file_with_many_strings_is_quick() {
        let (_d, r) = setup();
        let home = r.home.to_str().unwrap().replace('\\', "/");
        let many: Vec<String> = (0..100_000).map(|i| format!("\"k{i}\":\"v{i}\"")).collect();
        let body = format!("{{{},\"last\":\"{home}\"}}", many.join(","));
        put(&r, ".claude/settings.json", &body);
        let t = std::time::Instant::now();
        let raw = kept(&r, ".claude/settings.json");
        assert!(raw.ends_with(b"\"last\":\"{{HOME_FWD}}\"}"));
        assert!(restored("a.json", raw, &r.home) == body.as_bytes());
        // as many projects
        let many: Vec<String> = (0..20_000).map(|i| format!("\"C:/p{i}\":{{\"mcpServers\":{{\"a\":{{}}}}}}")).collect();
        put(&r, ".claude.json", format!("{{\"projects\":{{{}}}}}", many.join(",")));
        assert!(kept(&r, MCP_REL).len() > 20_000);
        // a value that is nothing but names, and flags without an end
        for unit in ["KEY=", "--key ", "PASSWORD="] {
            has_secret(".claude/settings.json", unit.repeat(200_000).as_bytes());
        }
        assert!(t.elapsed().as_secs() < 5, "{:?}", t.elapsed());
    }

    #[test]
    fn json_strings_with_escaped_letters_are_converted() {
        let home = Path::new("C:\\Users\\\u{5d3}\u{5e0}\u{5d4}");
        let text = r#"["C:\\Users\\\u05d3\u05e0\u05d4\\x","\u007b{HOME}}"]"#;
        assert_eq!(saved("a.json", text.into(), home), br#"["{{HOME}}\\x","{{!HOME}}"]"#);
    }

    #[test]
    fn one_live_file_as_it_would_be_saved() {
        let (_d, r) = setup();
        let rel = ".claude/hooks/a.js";
        assert_eq!(live(&r, rel), None);
        assert_eq!(live(&r, ".claude/hooks/no/folder/a.js"), None);
        assert_eq!(live(&r, MCP_REL), None);
        put(&r, rel, format!("{}\\x {{{{HOME}}}}", r.home.display()));
        assert_eq!(live(&r, rel), Some(Clean::Keep(br"{{HOME}}\x {{!HOME}}".to_vec())));
        assert_eq!(live(&r, rel), Some(clean(&r, &found(&r, rel))));
        put(&r, ".claude.json", r#"{"mcpServers":{"a":{}}}"#);
        assert_eq!(live(&r, MCP_REL), Some(clean(&r, &found(&r, MCP_REL))));
        // a folder where the file goes, and names that are not on the allow list, even when they are there
        put(&r, ".claude/hooks/b.js/x.js", "x");
        put(&r, ".codex/auth.json", "x");
        for odd in [".claude/hooks/b.js", ".codex/auth.json", ".claude/../.claude.json", ""] {
            assert_eq!(live(&r, odd), Some(Clean::Out(Why::Unreadable)), "{odd}");
        }
        fs::remove_dir_all(&r.claude).unwrap(); // a new PC
        assert_eq!(live(&r, rel), None);
    }

    #[test]
    fn a_reference_hides_no_value_beside_it() {
        let (_d, r) = setup();
        let lit = ["abcdEFGH", "12345678"].concat();
        let secret = |rel: &str, body: &str| {
            put(&r, rel, body);
            clean(&r, &found(&r, rel)) == Clean::Out(Why::Secret)
        };
        let (sh, ps1, js) = (".claude/hooks/a.sh", ".claude/hooks/a.ps1", ".claude/hooks/a.js");
        let (toml, json) = (".codex/config.toml", ".claude/settings.json");
        let missed: Vec<String> = [
            // after a dot
            (sh, "API_TOKEN=$X.LIT"),
            (toml, "token = \"$X.LIT\""),
            (json, r#"{"command":"API_TOKEN=$X.LIT node x"}"#),
            // after a slash
            (sh, "API_TOKEN=$X/LIT"),
            (sh, "API_TOKEN=$X/a/LIT/b"),
            (sh, r"API_TOKEN=%X%\LIT"),
            (ps1, "API_TOKEN=$X/LIT"),
            (toml, "token = \"$X/LIT\""),
            (toml, "token = \"${X}/LIT\""),
            (toml, "token = \"${X}/a.LIT\""),
            // inside braces
            (sh, "API_TOKEN=${CI:+LIT}"),
            (sh, "API_TOKEN=${CI+LIT}"),
            (sh, "API_TOKEN=${CI:?LIT}"),
            (sh, "API_TOKEN=${K[0]:-LIT}"),
            (sh, "API_TOKEN=${!K:-LIT}"),
            (sh, "API_TOKEN=${K/x/LIT}"),
            (sh, "API_TOKEN=${K:-$X/LIT}"),
            (toml, "token = \"${CI:+LIT}\""),
            (js, "`--token=${process.env.T||'LIT'}`"),
            (js, "`--token=${process.env.T || \"LIT\"}`"),
            (js, "`--token=${process.env['T'] ?? 'LIT'}`"),
            (js, "`https://h/?token=${encodeURIComponent('LIT')}`"),
            (js, "`https://h/?token=${encodeURIComponent(t(process.env.T) || 'LIT')}`"),
            (json, r#"{"command":"x --token=${f(\"LIT\")}"}"#),
            // `%2F` starts no variable
            (json, r#"{"url":"https://h/mcp?token=abcd%2FefghIJKLmnopQRSTuvwx%2Byz12%3D"}"#),
            (json, r#"{"args":["--token","%2FLIT%3D"]}"#),
            // a password that starts with a dollar sign
            (toml, "password = '$ecretPassw0rd_2024'"),
            (toml, "password = '$ecretPassw0rd/2024'"),
            (ps1, "$password = '$ecretPassw0rd_2024'"),
            (toml, "password = '${X:-$ecretPassw0rd_2024}'"),
        ]
        .into_iter()
        .map(|(rel, body)| (rel, body.replace("LIT", &lit)))
        .filter(|(rel, body)| !secret(rel, body))
        .map(|(rel, body)| format!("{rel}: {body}"))
        .collect();
        assert!(missed.is_empty(), "missed: {missed:#?}");

        let wrong: Vec<&str> = [
            (ps1, "x --token=$config.theTokenOfTheUser"),
            (ps1, "x --token=$env:SOME_LONG_TOKEN_NAME"),
            (sh, "TOKEN=$HOME/.config/some/long/file.txt"),
            (sh, "TOKEN=${X:-$HOME/.config/some/long/file.txt}"),
            (toml, "token = \"$HOME/.config/some/long/file.txt\""),
            (toml, "token = \"${XDG_CONFIG_HOME}/some/long/file.txt\""),
            (toml, "token = \"$SOME_LONG_VARIABLE_2\""),
            (toml, "token = \"$env:someLongVariable\""),
            (toml, "token = \"${someLongVariable}\""),
            (sh, "API_TOKEN=${CI:+yes}"),
            (sh, "API_TOKEN=${SOME_LONG_VARIABLE_NAME[0]}"),
            (sh, "API_TOKEN=${!SOME_LONG_VARIABLE_NAME}"),
            (js, "`--token=${config.theTokenOfTheUser}`"),
            (js, "`--token=${process.env['SOME_LONG_TOKEN_NAME']}`"),
            (js, "`--token=${process.env.SOME_LONG_TOKEN_NAME || ''}`"),
            (js, "`--token=${await readTheTokenOfTheUser(theNameOfTheUser)}`"),
            (js, "`https://h/?token=${encodeURIComponent(theTokenOfTheUser)}`"),
            (sh, "TOKEN=%SOME_LONG_VARIABLE%"),
        ]
        .into_iter()
        .filter(|(rel, body)| secret(rel, body))
        .map(|(_, body)| body)
        .collect();
        assert!(wrong.is_empty(), "wrong: {wrong:#?}");
    }

    /// A made-up key of `n` characters: letters of both cases and digits.
    fn key(n: usize) -> String {
        "a1B2c3D4e5F6g7H8j9K0".chars().cycle().take(n).collect()
    }

    fn all_of(cases: &[(&str, String)], secret: bool) {
        let (_d, r) = setup();
        let wrong: Vec<String> = cases
            .iter()
            .filter(|(rel, body)| {
                put(&r, rel, body);
                (clean(&r, &found(&r, rel)) == Clean::Out(Why::Secret)) != secret
            })
            .map(|(rel, body)| format!("{rel}: {body}"))
            .collect();
        assert!(wrong.is_empty(), "{}: {wrong:#?}", if secret { "missed" } else { "wrong" });
    }

    const JSON: &str = ".claude/settings.json";
    const TOML: &str = ".codex/config.toml";
    const JS: &str = ".claude/hooks/a.js";
    const SH: &str = ".claude/hooks/a.sh";
    const PS1: &str = ".claude/hooks/a.ps1";
    const MD: &str = ".claude/CLAUDE.md";
    const YML: &str = ".claude/hooks/a.yml";

    #[test]
    fn more_shapes_of_keys_are_found() {
        let (k, long) = (key(16), key(40));
        let jwt = ["ey", "JhbGciOiJIUzI1NiJ9", ".ey", "JzdWIiOiIxMjM0In0", ".", &long].concat();
        let mut cases = Vec::new();
        for shape in [
            ["sk-or", "-v1-", &long].concat(),
            ["sk", "_live_", &long].concat(),
            ["rk", "_live_", &long].concat(),
            ["gh", "o_", &long].concat(),
            ["gh", "u_", &long].concat(),
            ["gh", "s_", &long].concat(),
            ["gh", "r_", &long].concat(),
            ["glp", "at-", &key(20)].concat(),
            ["xa", "pp-1-", &long].concat(),
            ["gs", "k_", &long].concat(),
            jwt,
            ["postgresql", "://app:", &k, "@db.prod.internal/db"].concat(),
            ["redis", "://:", &key(8), "@host:6379"].concat(),
            ["https", "://me:", &k, "@git.acme.dev/x.git"].concat(),
        ] {
            cases.extend([MD, JS, ".claude/hooks/a.bin"].map(|rel| (rel, format!("see {shape} here"))));
        }
        for line in [
            format!("Authorization: Basic {}==", key(18)),
            format!("CONTEXT7-KEY: {k}"),
            format!("x-goog-api-key: {k}"),
            format!("AWS_SECRET_ACCESS_KEY={long}"),
            "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(),
            format!("SOME_KEY={k}"),
            format!("GITHUB_PAT={k}"),
            format!("REGISTRY_AUTH={k}"),
            format!("DB_CREDENTIALS={k}"),
            format!("run --token {k} now"),
            format!("run --api-key {k}"),
            format!("run --key {k}"),
            format!("run --key '{k}'"),
            format!("run --password {}", key(10)),
            format!("api_key: {k}"),
            format!("  - client_secret: {k}"),
        ] {
            cases.extend([MD, SH, YML, ".claude/hooks/notes"].map(|rel| (rel, line.clone())));
        }
        for name in ["CONTEXT7-KEY", "encryption_key", "signingKey", "MY_PAT", "npm-auth", "gcp_credentials", "DEPLOY_KEY", "accesskey"] {
            cases.push((JSON, format!(r#"{{"{name}": "{k}"}}"#)));
            cases.push((TOML, format!("{name} = \"{k}\"")));
            cases.push((JS, format!("const o = {{ '{name}': '{k}' }}")));
            cases.push((JSON, format!(r#"{{"command":"curl -H \"{name}: {k}\" https://h"}}"#)));
        }
        for body in [
            format!("DB_PASSWORD={}", key(14)),
            format!("export DB_PASSWORD=\"{}\"", key(8)),
            format!("PASSWD='{}'", key(9)),
            format!("DB_PASSWORD_PROD={}", key(14)),
        ] {
            cases.push((SH, body));
        }
        cases.push((YML, "password: correct-horse-1".into()));
        cases.push((JSON, format!(r#"{{"dbPassword":"{}"}}"#, key(14))));
        cases.push((PS1, format!("$password = '{}'", key(14))));
        // a dollar sign in the value: no shell reads an array
        for value in [format!("${k}"), format!("ab$cd{k}"), format!("$a{}$b{}", key(8), key(8))] {
            cases.push((JSON, format!(r#"{{"args":["--api-key","{value}"]}}"#)));
            cases.push((TOML, format!("args = [\"--token\", '{value}']")));
        }
        cases.push((JSON, format!(r#"{{"args":["--key","{k}"]}}"#)));
        all_of(&cases, true);
    }

    #[test]
    fn what_only_looks_like_a_name_of_a_key_is_no_secret() {
        let cases = [
            (JSON, r#"{"env":{"MAX_THINKING_TOKENS":"31999","CLAUDE_CODE_MAX_OUTPUT_TOKENS":"64000"}}"#),
            (JSON, r#"{"env":{"ANTHROPIC_MODEL":"us.anthropic.claude-opus-4-20250514-v1:0"}}"#),
            (JSON, r#"{"env":{"ANTHROPIC_BASE_URL":"https://gateway.example.com/a1b2c3d4e5f6a7b8"}}"#),
            (JSON, r#"{"env":{"NODE_OPTIONS":"--max-old-space-size=8192","SHELL":"C:\\Program Files\\Git\\bin\\bash.exe"}}"#),
            (JSON, r#"{"env":{"DISABLE_TELEMETRY":"1","OTEL_EXPORTER_OTLP_PROTOCOL":"http/protobuf","X":"${SOME_LONG_VARIABLE_NAME}"}}"#),
            (JSON, r#"{"env":{"GOOGLE_APPLICATION_CREDENTIALS":"C:\\Users\\Dan\\keys\\a1b2c3d4e5f6a7b8.json"}}"#),
            (JSON, r#"{"command":"API_KEY=$(op read op://vault/item/field) node x"}"#),
            (JSON, r#"{"key":"workbench.action.toggleSidebar","hotkey":"ctrl+shift+alt+f12","primaryKey":"identifier-of-the-row"}"#),
            (TOML, "bearer_token_env_var = \"MY_SERVICE_TOKEN\"\nenv_key = \"SOME_PROVIDER_API_KEY\""),
            (TOML, "[mcp_servers.a]\nurl = \"https://mcp.example.com/a1b2c3d4e5f6a7b8/mcp\"\nenv_http_headers = { \"X-Key\" = \"SOME_LONG_NAME\" }"),
            (TOML, "[mcp_servers.a.http_headers]\nAccept = \"application/json, text/event-stream\"\nX-Region = \"europe-west-region-1\""),
            (JS, "const apiKey = readTheKeyOfTheUser(); const o = { apiKey: process.env.SOME_LONG_NAME, sessionKey: makeTheSessionKeyOf(user) }"),
            (JS, "const RE = /[a-z]+:\\/\\/[^:]+:[^@]+@/; import x from 'https://cdn.example.com/npm/lib@1.2.3/x.js'"),
            (JS, "`postgres://${user}:${encodeURIComponent(password)}@${host}/db`"),
            (JS, "input.password = document.getElementById('x'); const passwordField = 'password-input';"),
            (SH, "git clone https://x-access-token:$(gh auth token)@github.com/a/b\nDB=postgres://$USER:$PASS@host\nDB=postgres://u:${DB_PASS}@h"),
            (SH, "SSH_KEY=$HOME/.ssh/id_ed25519_a1b2c3d4\nSSH_KEY=~/.ssh/id_ed25519_a1b2c3d4\nPASSWORD=$1\nPASSWORD=$(cat /run/secrets/password_of_the_db)"),
            (SH, "PASSWORD_FILE=/run/secrets/db_password\nrun --key ~/.ssh/a1b2c3d4e5f6a7b8 --token \"$TOKEN\" --password-stdin"),
            (PS1, "$password = Read-Host -AsSecureString\n$apiKey = Get-Content $env:USERPROFILE\\key-of-the-user.txt"),
            (MD, "Pass --token authentication-of-the-user, --key <the-key-you-were-given-1234> or --api-key YOUR_API_KEY_HERE_123."),
            (MD, "The key: something-that-explains-itself. The password: required. A docker://node:20@sha256:0123456789abcdef image."),
            (MD, "Authorization: Basic authentication is used. api_key: ${SOME_LONG_VARIABLE_NAME}, http://localhost:3000/@scope/name"),
            (YML, "password: required\napi_key: ${{ secrets.SOME_LONG_NAME }}\ntoken: \"{{ .Values.someLongName }}\""),
            (JSON, r#"{"password":"********"}"#),
        ];
        all_of(&cases.map(|(rel, body)| (rel, body.to_string())), false);
    }

    #[test]
    fn a_password_that_only_shows_where_one_goes_is_no_secret() {
        let mut cases: Vec<(&str, String)> = Vec::new();
        for address in [
            "postgres://postgres:postgres@localhost:5432/app",
            "https://user:pass@host/repo.git",
            "postgresql://user:password@host/db",
            "postgres://app:Password@db.acme.dev",
            "postgres://acme_dev:acme_dev@db:5432/acme",
            "postgres://app:postgres@db:5432/app",
            // nobody else gets to these
            "postgres://app:Xk9mNq2vLp8wRt5z@localhost:5432/app",
            "redis://:Xk9mNq2vLp8wRt5z@127.0.0.1:6379",
            "redis://:Xk9mNq2vLp8wRt5z@[::1]:6379/0",
            "mysql://app:Xk9mNq2vLp8wRt5z@host.docker.internal/app",
            "https://app:Xk9mNq2vLp8wRt5z@NAS.local/x",
            "https://app:Xk9mNq2vLp8wRt5z@shop.test",
            "https://app:Xk9mNq2vLp8wRt5z@shop.example/x",
            "https://app:Xk9mNq2vLp8wRt5z@example.com/x.git",
            "https://app:Xk9mNq2vLp8wRt5z@db.example.org:8080",
            "mongodb://app:Xk9mNq2vLp8wRt5z@localhost:27017,localhost:27018/app",
            // what stands for one
            "https://ci:secret@git.acme.dev/x",
            "https://ci:changeme@git.acme.dev/x",
            "https://ci:example@git.acme.dev/x",
            "https://ci:xxxxxxxxxxxx@git.acme.dev/x",
            "https://ci:xxx...@git.acme.dev/x",
            "https://ci:***@git.acme.dev/x",
            "https://ci:<password>@git.acme.dev/x",
            "https://ci:${CI_PASSWORD}@git.acme.dev/x",
            "https://ci:$CI_PASSWORD@git.acme.dev/x",
            "https://ci:your-password-here@git.acme.dev/x",
            "https://ci:YOUR_PASSWORD@git.acme.dev/x",
        ] {
            cases.push((MD, format!("Use `{address}` here.")));
            cases.push((JSON, format!(r#"{{"permissions":{{"allow":["Bash(psql \"{address}\" -c x)"]}}}}"#)));
            cases.push((SH, format!("DB={address}")));
        }
        for v in ["postgres", "root", "admin", "test", "pass", "password", "secret", "changeme", "example", "xxxxxxxxxx", "********", "your-password", "your_db_password_here", "xxxxxxxxxxxxxxxxxxxx"] {
            cases.push((JSON, format!(r#"{{"permissions":{{"allow":["Bash(PGPASSWORD={v} psql -h db)"]}}}}"#)));
            cases.push((JSON, format!(r#"{{"env":{{"DB_PASSWORD":"{v}"}}}}"#)));
            cases.push((SH, format!("export DB_PASSWORD='{v}'\nMYSQL_PASSWD={v}")));
            cases.push((YML, format!("password: {v}")));
        }
        cases.push((TOML, "password = \"<your-password>\"\ndb_password = \"<the-password-of-the-db>\"".into()));
        all_of(&cases, false);
    }

    #[test]
    fn a_password_beside_what_stands_for_one_is_found() {
        let real = "Xk9mNq2vLp8wRt5z";
        let mut cases: Vec<(&str, String)> = Vec::new();
        for address in [
            format!("postgres://app:{real}@db.prod.internal/app"),
            format!("https://ci:{}{}@github.com/x/y.git", ["gh", "p_"].concat(), key(36)),
            // also where the address itself would be fine
            format!("https://ci:{}{}@localhost/y.git", ["gh", "p_"].concat(), key(36)),
            format!("https://{real}:{real}@git.acme.dev/x"),
            format!("https://ci:your-{real}@git.acme.dev/x"),
            format!("https://ci:password{real}@git.acme.dev/x"),
            format!("https://ci:pass@{real}@git.acme.dev/x"),
            format!("https://ci:pass@@{real}/x"),
            format!("postgres://app:{real}@localhost$REST/app"),
            format!("postgres://app:{real}@localhost.acme.dev/app"),
            format!("postgres://app:{real}@notexample.com/app"),
            format!("postgres://app:{real}@db.acme.dev/localhost"),
            format!("mongodb://app:{real}@localhost:27017,db.prod.internal:27017/app"),
            format!("postgres://postgres:postgres@localhost/a or postgres://app:{real}@db.prod.internal/a"),
        ] {
            cases.push((MD, format!("Use `{address}` here.")));
            cases.push((JSON, format!(r#"{{"permissions":{{"allow":["Bash(psql \"{address}\" -c x)"]}}}}"#)));
        }
        for v in ["Xk9mNq2vLp8w", "postgres-Xk9mNq2v", "your-Xk9mNq2vLp8w", "admin123!x"] {
            cases.push((JSON, format!(r#"{{"permissions":{{"allow":["Bash(PGPASSWORD={v} psql -h db)"]}}}}"#)));
            cases.push((SH, format!("PGPASSWORD=postgres psql\nPGPASSWORD={v} psql")));
        }
        all_of(&cases, true);
    }

    #[test]
    fn the_name_of_a_model_is_no_key() {
        let models = [
            "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/a1b2c3d4e5f6",
            "arn:aws-us-gov:bedrock:us-gov-west-1:123456789012:inference-profile/us-gov.anthropic.claude-3-5-sonnet-20240620-v1:0",
            "arn:aws:sagemaker:eu-west-1:123456789012:endpoint/a1B2c3D4e5F6g7H8",
            "us.anthropic.claude-opus-4-1-20250805-v1:0",
            "anthropic.claude-3-5-haiku-20241022-v1:0",
            "claude-sonnet-4-5-20250929[1m]",
            "claude-opus-4-1@20250805",
            "accounts/fireworks/models/qwen2p5-coder-32b-instruct",
            "accounts/fireworks/models/llama-v3p1-405b-instruct",
            "Qwen/Qwen2.5-Coder-32B-Instruct-AWQ",
            "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo",
            "mistralai/Mixtral-8x22B-Instruct-v0.1",
            "deepseek-ai/DeepSeek-R1-Distill-Qwen-32B",
            "openai/gpt-oss-120b:free",
            "gemini-2.5-flash-preview-05-20",
            "qwen3-coder:30b-a3b-q4_K_M",
        ];
        let mut cases: Vec<(&str, String)> = models.iter().map(|m| (JSON, format!(r#"{{"env":{{"ANTHROPIC_MODEL":"{m}"}}}}"#))).collect();
        cases.extend(models.iter().map(|m| (TOML, format!("[mcp_servers.a.env]\nMODEL = \"{m}\""))));
        all_of(&cases, false);
        let k = key(20);
        all_of(
            &[
                (JSON, format!(r#"{{"env":{{"ACME":"{k}","ANTHROPIC_MODEL":"arn:aws:bedrock:us-east-1:1:x/y"}}}}"#)),
                (JSON, format!(r#"{{"env":{{"ANTHROPIC_MODEL":"{k}"}}}}"#)),
                (JSON, format!(r#"{{"env":{{"ACME":"arn:{k}"}}}}"#)),
                (JSON, format!(r#"{{"env":{{"ACME":"claude-{k}"}}}}"#)),
            ],
            true,
        );
    }

    /// Whatever its name is, a value in these places that looks like a key is one.
    #[test]
    fn values_of_servers_and_variables_are_judged_by_what_they_are() {
        let k = key(16);
        let mut cases = vec![
            (JSON, format!(r#"{{"env":{{"ACME":"{k}"}}}}"#)),
            (JSON, format!(r#"{{"env":{{"ACME":"{}"}}}}"#, "\\u0061".to_string() + &key(16))),
            (JSON, r#"{"env":{"ACME":"550e8400-e29b-41d4-a716-446655440000"}}"#.into()),
            (JSON, format!(r#"{{"env":{{"ACME":"${{X:-{k}}}"}}}}"#)),
            (TOML, format!("[mcp_servers.a.env]\nACME = \"{k}\"")),
            (TOML, format!("[mcp_servers.a]\ncommand = \"x\"\nenv = {{ ACME = '{k}' }}")),
            (TOML, format!("[mcp_servers.a]\nurl = \"https://h/mcp\"\nhttp_headers = {{ \"X-Acme\" = \"{k}\" }}")),
            (TOML, format!("[mcp_servers.\"a b\".http_headers]\nX-Acme = \"Token {k}\"")),
        ];
        let server = |s: &str| format!(r#"{{"mcpServers":{{"a":{s}}}}}"#);
        let in_project = |s: &str| format!(r#"{{"projects":{{"C:/p":{}}}}}"#, server(s));
        for s in [format!(r#"{{"command":"x","env":{{"ACME":"{k}"}}}}"#), format!(r#"{{"type":"http","url":"https://h","headers":{{"X-Acme":"{k}"}}}}"#)] {
            for body in [server(&s), in_project(&s)] {
                let (_d, r) = setup();
                put(&r, ".claude.json", &body);
                assert_eq!(clean(&r, &found(&r, MCP_REL)), Clean::Out(Why::Secret), "{body}");
            }
        }
        all_of(&std::mem::take(&mut cases), true);
        // not below one of these names, a sentence, and a server without a key
        all_of(
            &[
                (JSON, format!(r#"{{"statusLine":{{"id":"{k}"}}}}"#)),
                (JSON, format!(r#"{{"env":{{"NOTE":"see issue {k} of this"}}}}"#)),
                (TOML, format!("[projects.a]\nid = \"{k}\"")),
            ],
            false,
        );
        let (_d, r) = setup();
        put(&r, ".claude.json", server(r#"{"command":"npx","args":["-y","@acme/mcp@1.2.3"],"env":{"ACME_KEY":"${ACME_KEY}","HOME_DIR":"C:\\a1b2c3d4e5f6a7b8"}}"#));
        assert!(matches!(clean(&r, &found(&r, MCP_REL)), Clean::Keep(_)));
    }
}
