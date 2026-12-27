//! Clone a repository: reads what the user typed or pasted, runs `gh repo clone` for GitHub
//! (or `git clone`, and always for any other host) and reports progress. Logs ids, percentages and codes only.

use std::collections::HashMap;
use std::io::Read;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Spec {
    pub owner: String,
    pub repo: String,
    /// The host when it is not GitHub.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    /// The address git gets then, as the user gave it (it can hold a user name or a token: never sent or logged).
    #[serde(skip)]
    pub url: Option<String>,
}

fn name_ok(s: &str) -> bool {
    let mut cs = s.chars();
    matches!(cs.next(), Some(c) if c.is_ascii_alphanumeric())
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// Reads `owner/repo`, a github.com URL (https, http, `git@`) or a whole
/// `gh repo clone ...` / `git clone ...` line. Another host's address goes to `other_host`.
pub fn parse_spec(text: &str) -> Option<Spec> {
    let t = text.trim();
    let t = t
        .strip_prefix("gh repo clone ")
        .or_else(|| t.strip_prefix("git clone "))
        .unwrap_or(t)
        .trim_start();
    let tok = t.split_whitespace().next()?;
    if let Some(s) = other_host(tok) {
        return Some(s);
    }
    let path = if let Some(r) = tok.strip_prefix("git@github.com:") {
        r
    } else if let Some(r) = tok
        .strip_prefix("https://")
        .or_else(|| tok.strip_prefix("http://"))
    {
        let r = r.strip_prefix("www.").unwrap_or(r);
        r.strip_prefix("github.com/")?
    } else {
        tok
    };
    let mut parts = path.trim_end_matches('/').split('/');
    let owner = parts.next()?;
    let repo = parts.next()?;
    let rest: Vec<&str> = parts.collect();
    let from_url = tok.contains("github.com");
    if !from_url && !rest.is_empty() {
        return None;
    }
    if from_url && !rest.is_empty() && rest[0] != "tree" && rest[0] != "blob" {
        return None;
    }
    let repo = repo.strip_suffix(".git").unwrap_or(repo);
    if !name_ok(owner) || !name_ok(repo) || owner == ".." || repo == ".." {
        return None;
    }
    Some(Spec { owner: owner.into(), repo: repo.into(), host: None, url: None })
}

/// An https, http, ssh or `user@host:path` address of any host but GitHub: Bitbucket, GitLab (with subgroups), Azure
/// DevOps, a server of one's own. The host and user start with a letter or digit, so nothing in it reads as an option,
/// and git's other transports (`ext::` runs a command) are refused.
fn other_host(tok: &str) -> Option<Spec> {
    let web = tok.strip_prefix("https://").or_else(|| tok.strip_prefix("http://"));
    let (at, path) = match web.or_else(|| tok.strip_prefix("ssh://")) {
        Some(r) => r.split_once('/')?,
        None => tok.split_once(':').filter(|(a, _)| a.contains('@'))?,
    };
    let (user, host) = at.rsplit_once('@').map_or((None, at), |(u, h)| (Some(u), h));
    let name = host.split(':').next()?.to_ascii_lowercase();
    let host_ok = name_ok(&name) && name.contains('.') || name == "localhost";
    let port_ok = host.split_once(':').is_none_or(|(_, p)| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    let user_ok = user.is_none_or(|u| {
        u.starts_with(|c: char| c.is_ascii_alphanumeric())
            && u.chars().all(|c| c.is_ascii_alphanumeric() || "._-+%:~=".contains(c))
    });
    if !host_ok || !port_ok || !user_ok || matches!(name.as_str(), "github.com" | "www.github.com") {
        return None;
    }
    // what a browser's address adds after the repository: GitLab's "/-/tree/...", Bitbucket's "/src/..."
    let path = path.split("/-/").next()?.trim_matches('/');
    let mut parts: Vec<&str> = path.split('/').collect();
    if name == "bitbucket.org" {
        parts.truncate(2);
    }
    let part_ok = |p: &&str| {
        !p.is_empty() && *p != "." && *p != ".." && p.chars().all(|c| c.is_ascii_alphanumeric() || "._-~%+".contains(c))
    };
    let (last, before) = parts.split_last()?;
    let repo = last.strip_suffix(".git").unwrap_or(last);
    if before.is_empty() || !before.iter().all(part_ok) || !name_ok(repo) {
        return None;
    }
    let sep = if web.is_some() || tok.starts_with("ssh://") { '/' } else { ':' };
    let head = &tok[..tok.len() - tok.split_once(at)?.1.len()];
    Some(Spec {
        owner: before.join("/"),
        repo: repo.into(),
        host: Some(name),
        url: Some(format!("{head}{sep}{}", parts.join("/"))),
    })
}

/// One git progress line: the phase, its own 0 to 100, the objects so far and in all
/// (`(412/664)`), and the transfer speed.
#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub phase: String,
    pub pct: u8,
    pub done: Option<u64>,
    pub total: Option<u64>,
    pub speed: Option<String>,
}

/// The last progress line in a chunk of git's stderr (git ends progress lines with `\r`).
pub fn parse_progress(chunk: &str) -> Option<Progress> {
    chunk
        .split(['\r', '\n'])
        .rev()
        .find_map(|line| {
            let line = line.trim().strip_prefix("remote:").unwrap_or(line).trim();
            let (phase, rest) = line.split_once(':')?;
            if !matches!(
                phase,
                "Enumerating objects"
                    | "Counting objects"
                    | "Compressing objects"
                    | "Receiving objects"
                    | "Resolving deltas"
                    | "Updating files"
            ) {
                return None;
            }
            let rest = rest.trim_start();
            let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
            if digits.is_empty() || !rest[digits.len()..].starts_with('%') {
                return None;
            }
            let speed = rest
                .rsplit_once('|')
                .map(|(_, s)| s.trim().trim_end_matches(", done.").trim().to_string())
                .filter(|s| !s.is_empty());
            let (done, total) = rest
                .split_once('(')
                .and_then(|(_, r)| r.split_once(')'))
                .and_then(|(n, _)| n.split_once('/'))
                .and_then(|(a, b)| Some((a.trim().parse::<u64>().ok()?, b.trim().parse::<u64>().ok()?)))
                .map_or((None, None), |(a, b)| (Some(a), Some(b)));
            Some(Progress { phase: phase.to_string(), pct: digits.parse::<u8>().ok()?.min(100), done, total, speed })
        })
}

/// One bar for the whole clone: receiving is most of it.
pub fn overall(p: &Progress) -> u8 {
    let (from, span) = match p.phase.as_str() {
        "Receiving objects" => (5, 70),
        "Resolving deltas" => (75, 15),
        "Updating files" => (90, 10),
        _ => (0, 5),
    };
    from + (span * u32::from(p.pct) / 100) as u8
}

/// The new folder: `name` when the user gave one in the wizard, else the repo's name.
pub fn target_path(dest: &str, spec: &Spec, name: Option<&str>) -> std::path::PathBuf {
    std::path::Path::new(dest).join(name.unwrap_or(&spec.repo))
}

/// A name Windows takes for one new folder: no separators or reserved characters, no
/// `.` or `..`, no trailing dot or space, no device name (`con`, `nul`, `com1` ...).
pub fn folder_name_ok(name: &str) -> bool {
    let n = name;
    if n.is_empty() || n.len() > 200 || n == "." || n == ".." || n.ends_with('.') || n.ends_with(' ') || n.starts_with(' ') {
        return false;
    }
    if n.chars().any(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')) {
        return false;
    }
    let stem = n.split('.').next().unwrap_or(n).to_ascii_lowercase();
    let dev = matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || ((stem.starts_with("com") || stem.starts_with("lpt"))
            && stem.len() == 4
            && stem.as_bytes()[3].is_ascii_digit());
    !dev
}

/// What a finished clone holds: files outside `.git`, their size, and the branch checked out.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Stats {
    pub files: u64,
    pub bytes: u64,
    pub branch: Option<String>,
}

/// Counts the working tree (never `.git`); stops counting at `cap` entries (a huge repo
/// gets its first `cap` files counted, which is still right to the eye).
pub fn stats(target: &std::path::Path, cap: u64) -> Stats {
    let mut st = Stats::default();
    let mut stack = vec![target.to_path_buf()];
    let mut seen = 0u64;
    while let Some(dir) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            seen += 1;
            if seen > cap {
                return with_branch(st, target);
            }
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                if dir == target && e.file_name() == ".git" {
                    continue;
                }
                stack.push(e.path());
            } else if ft.is_file() {
                st.files += 1;
                st.bytes += e.metadata().map_or(0, |m| m.len());
            }
        }
    }
    with_branch(st, target)
}

fn with_branch(mut st: Stats, target: &std::path::Path) -> Stats {
    st.branch = std::fs::read_to_string(target.join(".git").join("HEAD"))
        .ok()
        .and_then(|h| h.trim().strip_prefix("ref: refs/heads/").map(str::to_string));
    st
}

/// What the destination step shows: is the folder there, would the new one clash, is it
/// inside a git project. Paths go to the page only, never to the log.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    /// The destination folder is there.
    pub dest_ok: bool,
    /// The name is one Windows takes.
    pub name_ok: bool,
    /// `dest\name` exists already.
    pub exists: bool,
    /// ... and it is a clone of the same repo (its `origin` ends in owner/repo).
    pub same: bool,
    /// Seconds since that clone last fetched (`.git\FETCH_HEAD`, else `.git\HEAD`).
    pub pulled_secs: Option<u64>,
    /// The nearest folder at or above `dest` that is a git project.
    pub inside: Option<String>,
    /// The first free `name-2` ... `name-99` when `exists`.
    pub free: Option<String>,
}

fn same_origin(git_config: &str, spec: &Spec) -> bool {
    let want = format!("{}/{}", spec.owner, spec.repo).to_ascii_lowercase();
    git_config.lines().any(|l| {
        let l = l.trim();
        let Some(url) = l.strip_prefix("url").map(str::trim_start).and_then(|r| r.strip_prefix('=')) else {
            return false;
        };
        // git writes a local path's backslashes escaped (`C:\\Temp\\base`), maybe in quotes: one separator each
        let mut u = url.trim().trim_matches('"').replace('\\', "/").to_ascii_lowercase();
        // a scheme's "://" stays (https, ssh); a drive's "c:" is no scheme
        let keep = u.find("://").filter(|&i| i > 1).map_or(0, |i| i + 3);
        let mut tail = u.split_off(keep);
        while tail.contains("//") {
            tail = tail.replace("//", "/");
        }
        u.push_str(&tail);
        let u = u.trim_end_matches('/');
        let u = u.strip_suffix(".git").unwrap_or(u);
        spec.host.as_ref().is_none_or(|h| u.contains(h.as_str()))
            && (u.ends_with(&format!("/{want}")) || u.ends_with(&format!(":{want}")))
    })
}

fn age_secs(p: &std::path::Path) -> Option<u64> {
    std::fs::metadata(p).ok()?.modified().ok()?.elapsed().ok().map(|d| d.as_secs())
}

/// The destination step's checks for a clone of `spec` into `dest\name`.
pub fn check(dest: &str, name: &str, spec: &Spec) -> Check {
    let d = std::path::Path::new(dest);
    let mut c = Check { dest_ok: d.is_dir(), name_ok: folder_name_ok(name), ..Default::default() };
    if !c.dest_ok {
        return c;
    }
    c.inside = d
        .ancestors()
        .find(|a| a.join(".git").exists())
        .map(|a| a.to_string_lossy().into_owned());
    if !c.name_ok {
        return c;
    }
    let t = d.join(name);
    c.exists = t.exists();
    if c.exists {
        let g = t.join(".git");
        c.same = std::fs::read_to_string(g.join("config")).is_ok_and(|cfg| same_origin(&cfg, spec));
        c.pulled_secs = age_secs(&g.join("FETCH_HEAD")).or_else(|| age_secs(&g.join("HEAD")));
        c.free = (2..100).map(|n| format!("{name}-{n}")).find(|n| !d.join(n).exists());
    }
    c
}

/// One of the user's repos for the wizard's suggestions (`gh repo list`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RepoItem {
    pub name: String,
    pub private: bool,
    /// Unix seconds of the last push (0: unknown).
    pub pushed: i64,
}

/// What GitHub says about one repo (`gh repo view`), for the card under the field.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct RepoInfo {
    pub name: String,
    pub private: bool,
    pub description: String,
    /// Size in KB as GitHub counts it (0: unknown).
    pub kb: u64,
    pub branch: String,
    pub pushed: i64,
}

/// The answer to a gh question: `ok`, `not_found` (lookups only), `signed_out`, `no_gh` or `failed`.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct GhAnswer<T> {
    pub state: &'static str,
    pub data: Option<T>,
}

pub(crate) fn gh_state(r: &crate::remote::Out) -> &'static str {
    let err = format!("{} {}", r.stderr, r.stdout).to_ascii_lowercase();
    if r.code.is_none() && (err.contains("not found") || err.contains("cannot find") || err.contains("could not start")) {
        "no_gh"
    } else if err.contains("gh auth login") || err.contains("not logged in") || err.contains("authentication required") {
        "signed_out"
    } else if err.contains("could not resolve to a repository") || err.contains("not found") {
        "not_found"
    } else {
        "failed"
    }
}

/// The user's newest repos (at most 30), through `gh repo list` (no shell).
pub fn repos(run: &dyn crate::remote::Runner) -> GhAnswer<Vec<RepoItem>> {
    let args: Vec<String> = ["repo", "list", "--limit", "30", "--json", "nameWithOwner,isPrivate,pushedAt"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    let r = run.run("gh", &args, None, 15_000);
    if r.code != Some(0) {
        let st = gh_state(&r);
        return GhAnswer { state: if st == "not_found" { "failed" } else { st }, data: None };
    }
    let list = repos_from(&r.stdout);
    GhAnswer { state: if list.is_some() { "ok" } else { "failed" }, data: list }
}

pub fn repos_from(json: &str) -> Option<Vec<RepoItem>> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    Some(
        v.as_array()?
            .iter()
            .filter_map(|r| {
                let name = r.get("nameWithOwner")?.as_str()?;
                parse_spec(name)?;
                Some(RepoItem {
                    name: name.to_string(),
                    private: r.get("isPrivate").and_then(|b| b.as_bool()).unwrap_or(false),
                    pushed: r.get("pushedAt").and_then(|t| t.as_str()).map_or(0, crate::remote::parse_time),
                })
            })
            .collect(),
    )
}

/// What GitHub says about owner/repo, through `gh repo view` (no shell).
pub fn lookup(run: &dyn crate::remote::Runner, spec: &Spec) -> GhAnswer<RepoInfo> {
    let args: Vec<String> = vec![
        "repo".into(),
        "view".into(),
        format!("{}/{}", spec.owner, spec.repo),
        "--json".into(),
        "nameWithOwner,isPrivate,description,diskUsage,defaultBranchRef,pushedAt".into(),
    ];
    let r = run.run("gh", &args, None, 15_000);
    if r.code != Some(0) {
        return GhAnswer { state: gh_state(&r), data: None };
    }
    match info_from(&r.stdout) {
        Some(i) => GhAnswer { state: "ok", data: Some(i) },
        None => GhAnswer { state: "failed", data: None },
    }
}

pub fn info_from(json: &str) -> Option<RepoInfo> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    Some(RepoInfo {
        name: v.get("nameWithOwner")?.as_str()?.to_string(),
        private: v.get("isPrivate").and_then(|b| b.as_bool()).unwrap_or(false),
        description: v.get("description").and_then(|d| d.as_str()).unwrap_or("").to_string(),
        kb: v.get("diskUsage").and_then(|d| d.as_u64()).unwrap_or(0),
        branch: v
            .get("defaultBranchRef")
            .and_then(|b| b.get("name"))
            .and_then(|n| n.as_str())
            .unwrap_or("")
            .to_string(),
        pushed: v.get("pushedAt").and_then(|t| t.as_str()).map_or(0, crate::remote::parse_time),
    })
}

/// Sandbox mode: `NOVA_E2E_CLONE_BASE\owner\repo` folders stand for GitHub, and
/// `NOVA_E2E_CLONE_GH` (`signed_out`, `no_gh`) for what gh would say.
pub struct Fake {
    pub base: std::path::PathBuf,
    pub gh: Option<String>,
}

impl Fake {
    pub fn get() -> Option<Fake> {
        if !crate::e2e::active() {
            return None;
        }
        let base = std::env::var_os("NOVA_E2E_CLONE_BASE")?;
        Some(Fake { base: base.into(), gh: std::env::var("NOVA_E2E_CLONE_GH").ok().filter(|s| !s.is_empty()) })
    }
    fn state(&self) -> Option<&'static str> {
        match self.gh.as_deref() {
            Some("signed_out") => Some("signed_out"),
            Some("no_gh") => Some("no_gh"),
            _ => None,
        }
    }
    pub fn repos(&self) -> GhAnswer<Vec<RepoItem>> {
        if let Some(st) = self.state() {
            return GhAnswer { state: st, data: None };
        }
        let mut out = Vec::new();
        for o in std::fs::read_dir(&self.base).into_iter().flatten().flatten() {
            for r in std::fs::read_dir(o.path()).into_iter().flatten().flatten() {
                let name = format!("{}/{}", o.file_name().to_string_lossy(), r.file_name().to_string_lossy());
                if parse_spec(&name).is_some() {
                    out.push(RepoItem { name, private: false, pushed: 0 });
                }
            }
        }
        out.sort_by(|a, b| a.name.cmp(&b.name));
        GhAnswer { state: "ok", data: Some(out) }
    }
    pub fn lookup(&self, spec: &Spec) -> GhAnswer<RepoInfo> {
        if let Some(st) = self.state() {
            return GhAnswer { state: st, data: None };
        }
        if self.base.join(&spec.owner).join(&spec.repo).is_dir() {
            let info = RepoInfo { name: format!("{}/{}", spec.owner, spec.repo), branch: "main".into(), ..Default::default() };
            GhAnswer { state: "ok", data: Some(info) }
        } else {
            GhAnswer { state: "not_found", data: None }
        }
    }
}

/// Windows' own "Select Folder" dialog, owned by Nova's window (`owner`, 0: none), opening
/// in `start`. `None` when it was closed without a pick. Blocks until it closes: run it on
/// a worker thread (COM is set up and torn down on that thread).
pub fn pick_folder(start: Option<&str>, owner: isize, title: &str) -> Result<Option<String>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
        CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, IShellItem,
        SHCreateItemFromParsingName, SIGDN_FILESYSPATH,
    };
    use windows::core::HSTRING;
    // HRESULT_FROM_WIN32(ERROR_CANCELLED): the user closed the dialog
    const CANCELLED: u32 = 0x8007_04C7;
    // SAFETY: COM is initialised and released on this thread only; every interface is
    // dropped before CoUninitialize, and the path string is freed with CoTaskMemFree.
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let r = (|| -> windows::core::Result<Option<String>> {
            let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            d.SetOptions(d.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST)?;
            d.SetTitle(&HSTRING::from(title))?;
            if let Some(s) = start.filter(|s| !s.is_empty()) {
                let item: windows::core::Result<IShellItem> = SHCreateItemFromParsingName(&HSTRING::from(s), None);
                if let Ok(item) = item {
                    let _ = d.SetFolder(&item);
                }
            }
            let hwnd = (owner != 0).then_some(HWND(owner as *mut core::ffi::c_void));
            if let Err(e) = d.Show(hwnd) {
                if e.code().0 as u32 == CANCELLED {
                    return Ok(None);
                }
                return Err(e);
            }
            let p = d.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
            Ok(s)
        })();
        if com.is_ok() {
            CoUninitialize();
        }
        r.map_err(|e| format!("The folder picker failed (0x{:08X})", e.code().0 as u32))
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CloneEvent {
    Progress { id: String, pct: u8, phase: String, done: Option<u64>, total: Option<u64>, speed: Option<String> },
    Done { id: String, ok: bool, path: String, error: Option<String>, stats: Option<Stats>, ms: u64 },
}

struct Running {
    job: crate::job::Job,
    cancelled: Arc<AtomicBool>,
    target: std::path::PathBuf,
}

/// The clones that are running, by the page's id.
#[derive(Default)]
pub struct Clones {
    running: Mutex<HashMap<String, Running>>,
}

fn friendly(stderr: &str, code: Option<i32>, host: Option<&str>) -> String {
    let low = stderr.to_ascii_lowercase();
    if let Some(h) = host {
        let says = |l: &[&str]| l.iter().any(|x| low.contains(x));
        if says(&["authentication failed", "could not read username", "could not read password", "terminal prompts disabled", "permission denied", "host key verification"]) {
            return format!("{h} did not accept the sign-in. Clone it once in a terminal to sign in, then try again");
        }
        if says(&["could not resolve host", "could not resolve hostname"]) {
            return format!("Could not reach {h}");
        }
        if says(&["not found", "does not exist", "access"]) {
            return "Repository not found, or your account has no access to it".into();
        }
    }
    if low.contains("auth login") || low.contains("authentication") || low.contains("could not read username") {
        "Not signed in to GitHub: run gh auth login".into()
    } else if low.contains("not found") || low.contains("could not resolve to a repository") {
        "Repository not found".into()
    } else {
        format!("Clone failed (code {})", code.map_or("none".into(), |c| c.to_string()))
    }
}

fn spawn_clone(spec: &Spec, target: &std::path::Path) -> Result<Child, String> {
    let sandbox_base = crate::e2e::active()
        .then(|| std::env::var_os("NOVA_E2E_CLONE_BASE"))
        .flatten();
    let hide = |c: &mut Command| {
        c.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW.0);
    };
    if let Some(base) = sandbox_base {
        let src = std::path::Path::new(&base).join(&spec.owner).join(&spec.repo);
        let mut c = Command::new("git");
        c.arg("clone").arg("--progress").arg(src).arg(target);
        hide(&mut c);
        return c.spawn().map_err(|e| format!("Could not start git: {e}"));
    }
    if let Some(url) = &spec.url {
        let mut c = Command::new("git");
        // no console to ask in: Git's own sign-in window still opens, a question in the text would wait for ever
        c.env("GIT_TERMINAL_PROMPT", "0").args(["clone", "--progress", "--", url]).arg(target);
        hide(&mut c);
        return c.spawn().map_err(|e| format!("Could not start git: {e}"));
    }
    let mut gh = Command::new("gh");
    gh.args(["repo", "clone", &format!("{}/{}", spec.owner, spec.repo)])
        .arg(target)
        .args(["--", "--progress"]);
    hide(&mut gh);
    match gh.spawn() {
        Ok(c) => Ok(c),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let mut c = Command::new("git");
            c.arg("clone")
                .arg("--progress")
                .arg(format!("https://github.com/{}/{}.git", spec.owner, spec.repo))
                .arg(target);
            hide(&mut c);
            c.spawn().map_err(|e| format!("Could not start git: {e}"))
        }
        Err(e) => Err(format!("Could not start gh: {e}")),
    }
}

impl Clones {
    /// Checks the text and the folder, starts the clone and returns the target path
    /// at once; `emit` gets the progress and one `Done` from a worker thread.
    pub fn start(
        self: &Arc<Self>,
        id: String,
        text: &str,
        dest: &str,
        name: Option<&str>,
        emit: impl Fn(CloneEvent) + Send + 'static,
    ) -> Result<String, String> {
        let spec = parse_spec(text).ok_or("That is not a repository address")?;
        let name = name.map(str::trim).filter(|n| !n.is_empty());
        if name.is_some_and(|n| !folder_name_ok(n)) {
            return Err("That is not a name a folder can have".into());
        }
        let shown = name.unwrap_or(&spec.repo).to_string();
        let dest_path = std::path::Path::new(dest);
        if !dest_path.is_dir() {
            return Err("The destination folder is gone".into());
        }
        let target = target_path(dest, &spec, name);
        if target.exists() {
            let parent = dest_path.file_name().map_or(dest.to_string(), |n| n.to_string_lossy().into_owned());
            return Err(format!("{} already exists in {}", shown, parent));
        }
        if self.running.lock().unwrap().contains_key(&id) {
            return Err("That clone is already running".into());
        }
        let job = crate::job::Job::plain()?;
        // The folder is made here, atomically: a clone only ever removes a folder it made itself.
        if let Err(e) = std::fs::create_dir(&target) {
            let parent = dest_path.file_name().map_or(dest.to_string(), |n| n.to_string_lossy().into_owned());
            return Err(if e.kind() == std::io::ErrorKind::AlreadyExists {
                format!("{} already exists in {}", shown, parent)
            } else {
                format!("Could not make the folder: {}", e.kind())
            });
        }
        let mut child = match spawn_clone(&spec, &target) {
            Ok(c) => c,
            Err(e) => {
                let _ = std::fs::remove_dir(&target);
                return Err(e);
            }
        };
        let _ = crate::job::global().assign(child.as_raw_handle());
        let _ = job.assign(child.as_raw_handle());
        let cancelled = Arc::new(AtomicBool::new(false));
        self.running.lock().unwrap().insert(
            id.clone(),
            Running { job, cancelled: cancelled.clone(), target: target.clone() },
        );
        let me = self.clone();
        let host = spec.host.clone();
        let target_s = target.to_string_lossy().into_owned();
        let started = Instant::now();
        std::thread::spawn(move || {
            let mut stderr = child.stderr.take().expect("stderr piped");
            let mut buf = [0u8; 4096];
            let (mut tail, mut last_pct, mut last_at) = (Vec::<u8>::new(), 255u8, Instant::now());
            loop {
                let n = match stderr.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => n,
                };
                let chunk = String::from_utf8_lossy(&buf[..n]);
                if let Some(p) = parse_progress(&chunk) {
                    let pct = overall(&p);
                    if pct != last_pct || last_at.elapsed() > Duration::from_millis(250) {
                        if pct != last_pct && pct.is_multiple_of(25) {
                            tracing::info!(area = "clone", pct, "clone progress");
                        }
                        (last_pct, last_at) = (pct, Instant::now());
                        emit(CloneEvent::Progress {
                            id: id.clone(),
                            pct,
                            phase: p.phase,
                            done: p.done,
                            total: p.total,
                            speed: p.speed,
                        });
                    }
                } else {
                    tail.extend_from_slice(&buf[..n]);
                    if tail.len() > 4000 {
                        tail.drain(..tail.len() - 2000);
                    }
                }
            }
            let code = child.wait().ok().and_then(|s| s.code());
            let was_cancelled = cancelled.load(Ordering::SeqCst);
            me.running.lock().unwrap().remove(&id);
            let ok = code == Some(0) && !was_cancelled;
            if !ok {
                for _ in 0..10 {
                    if std::fs::remove_dir_all(std::path::Path::new(&target_s)).is_ok()
                        || !std::path::Path::new(&target_s).exists()
                    {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(150));
                }
            }
            let error = (!ok).then(|| if was_cancelled { "Cancelled".to_string() } else { friendly(&String::from_utf8_lossy(&tail), code, host.as_deref()) });
            let stats = ok.then(|| stats(std::path::Path::new(&target_s), 300_000));
            tracing::info!(
                area = "clone",
                ok,
                cancelled = was_cancelled,
                code = code.unwrap_or(-1),
                ms = started.elapsed().as_millis() as u64,
                "clone finished"
            );
            let ms = started.elapsed().as_millis() as u64;
            emit(CloneEvent::Done { id, ok, path: target_s, error, stats, ms });
        });
        Ok(target.to_string_lossy().into_owned())
    }

    /// Nova is closing: ends every running clone and removes the half folders they made.
    pub fn end_all(&self) {
        let all: Vec<(Arc<AtomicBool>, std::path::PathBuf)> = {
            let g = self.running.lock().unwrap();
            for r in g.values() {
                r.cancelled.store(true, Ordering::SeqCst);
                let _ = r.job.terminate(1);
            }
            g.values().map(|r| (r.cancelled.clone(), r.target.clone())).collect()
        };
        for (_, target) in all {
            for _ in 0..10 {
                if std::fs::remove_dir_all(&target).is_ok() || !target.exists() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }

    /// Ends the clone's git (its whole process tree); its thread removes the half folder.
    pub fn cancel(&self, id: &str) {
        if let Some(r) = self.running.lock().unwrap().get(id) {
            r.cancelled.store(true, Ordering::SeqCst);
            let _ = r.job.terminate(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec() -> Spec {
        Spec { owner: "blakazulu".into(), repo: "showcase".into(), host: None, url: None }
    }

    #[test]
    fn parses_other_hosts() {
        let p = |t: &str| parse_spec(t).map(|s| (s.host.unwrap_or_default(), s.owner, s.repo, s.url.unwrap_or_default()));
        for (t, host, owner, repo, url) in [
            ("git clone https://someone@bitbucket.org/team/app.git", "bitbucket.org", "team", "app", "https://someone@bitbucket.org/team/app.git"),
            ("git@bitbucket.org:team/app.git", "bitbucket.org", "team", "app", "git@bitbucket.org:team/app.git"),
            ("https://bitbucket.org/team/app/src/main/", "bitbucket.org", "team", "app", "https://bitbucket.org/team/app"),
            ("https://gitlab.com/a/b/c/-/tree/main", "gitlab.com", "a/b", "c", "https://gitlab.com/a/b/c"),
            ("https://org@dev.azure.com/org/My%20App/_git/web", "dev.azure.com", "org/My%20App/_git", "web", "https://org@dev.azure.com/org/My%20App/_git/web"),
            ("ssh://git@git.example.com:7999/team/app.git", "git.example.com", "team", "app", "ssh://git@git.example.com:7999/team/app.git"),
        ] {
            assert_eq!(p(t), Some((host.into(), owner.into(), repo.into(), url.into())), "{t}");
        }
        for t in [
            "ext::sh -c calc", "--upload-pack=x@h.com:a/b", "https://-oProxyCommand=x/a/b", "ssh://-oProxyCommand=x@h.com/a/b",
            "file:///c:/x/y", "https://bitbucket.org/app", "https://bitbucket.org/../app", "https://h.com/a/b?x=1", "C:/a/b",
            "https://github.com/a/b/issues/1", "git@github.com:a/b/c",
        ] {
            assert_eq!(p(t), None, "{t}");
        }
    }

    #[test]
    fn another_host_is_another_repo_and_says_its_own_errors() {
        let s = parse_spec("https://bitbucket.org/blakazulu/showcase").unwrap();
        assert!(same_origin("\turl = https://me@bitbucket.org/blakazulu/showcase.git\n", &s));
        assert!(!same_origin("\turl = https://github.com/blakazulu/showcase.git\n", &s));
        let f = |e| friendly(e, Some(128), Some("bitbucket.org"));
        assert!(f("fatal: Authentication failed for 'https://x'").contains("bitbucket.org did not accept"));
        assert!(f("remote: You may not have access to this repository").contains("no access"));
        assert!(friendly("Authentication failed", Some(128), None).contains("GitHub"));
    }

    #[test]
    fn parses_forms() {
        for t in [
            "blakazulu/showcase",
            "  blakazulu/showcase\n",
            "https://github.com/blakazulu/showcase",
            "https://github.com/blakazulu/showcase.git",
            "https://github.com/blakazulu/showcase/",
            "http://www.github.com/blakazulu/showcase/tree/main/src",
            "git@github.com:blakazulu/showcase.git",
            "gh repo clone blakazulu/showcase",
            "gh repo clone blakazulu/showcase -- --depth 1",
            "git clone https://github.com/blakazulu/showcase.git",
        ] {
            assert_eq!(parse_spec(t), Some(spec()), "{t:?}");
        }
    }

    #[test]
    fn parse_progress_lines() {
        let p = parse_progress("Receiving objects:  62% (412/664), 3.10 MiB | 3.10 MiB/s").unwrap();
        assert_eq!((p.phase.as_str(), p.pct, p.speed.as_deref()), ("Receiving objects", 62, Some("3.10 MiB/s")));
        let p = parse_progress("Resolving deltas:  40% (10/25)").unwrap();
        assert_eq!((p.phase.as_str(), p.pct, p.speed.clone()), ("Resolving deltas", 40, None));
        assert!(parse_progress("Cloning into 'x'...").is_none());
        let p = parse_progress("Counting objects: 10%\rCounting objects: 20%\r").unwrap();
        assert_eq!(p.pct, 20);
        let p = parse_progress("remote: Compressing objects: 100% (5/5), done.").unwrap();
        assert_eq!((p.phase.as_str(), p.pct), ("Compressing objects", 100));
    }

    #[test]
    fn overall_runs_forward() {
        let at = |phase: &str, pct| overall(&Progress { phase: phase.into(), pct, done: None, total: None, speed: None });
        assert_eq!(at("Counting objects", 100), 5);
        assert_eq!(at("Receiving objects", 0), 5);
        assert_eq!(at("Receiving objects", 100), 75);
        assert_eq!(at("Resolving deltas", 100), 90);
        assert_eq!(at("Updating files", 100), 100);
    }

    #[test]
    fn start_refuses_existing_folder_and_bad_dest() {
        let base = std::env::temp_dir().join(format!("nova-clone-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("showcase")).unwrap();
        let clones = Arc::new(Clones::default());
        let e = clones
            .start("a".into(), "blakazulu/showcase", base.to_str().unwrap(), None, |_| {})
            .unwrap_err();
        assert!(e.contains("showcase already exists"), "{e}");
        assert!(base.join("showcase").exists(), "an existing folder is never touched");
        let e = clones
            .start("b".into(), "blakazulu/showcase", base.join("nope").to_str().unwrap(), None, |_| {})
            .unwrap_err();
        assert!(e.contains("folder"), "{e}");
        let e = clones.start("c".into(), "not a repo", base.to_str().unwrap(), None, |_| {}).unwrap_err();
        assert!(e.contains("repository address"), "{e}");
        // a name of its own: the same refusal under that name, and a bad name is refused before anything
        std::fs::create_dir_all(base.join("mine")).unwrap();
        let e = clones
            .start("d".into(), "blakazulu/showcase", base.to_str().unwrap(), Some("mine"), |_| {})
            .unwrap_err();
        assert!(e.contains("mine already exists"), "{e}");
        let e = clones
            .start("e".into(), "blakazulu/showcase", base.to_str().unwrap(), Some("a/b"), |_| {})
            .unwrap_err();
        assert!(e.contains("name"), "{e}");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn target_joins_repo() {
        let s = spec();
        assert_eq!(target_path("C:\\Code\\Personal", &s, None), std::path::Path::new("C:\\Code\\Personal").join("showcase"));
        assert_eq!(target_path("C:\\Code", &s, Some("site")), std::path::Path::new("C:\\Code").join("site"));
    }

    #[test]
    fn progress_counts() {
        let p = parse_progress("Receiving objects:  62% (412/664), 3.10 MiB | 3.10 MiB/s").unwrap();
        assert_eq!((p.done, p.total), (Some(412), Some(664)));
        let p = parse_progress("Resolving deltas: 100% (25/25), done.").unwrap();
        assert_eq!((p.done, p.total), (Some(25), Some(25)));
        let p = parse_progress("Counting objects: 20%").unwrap();
        assert_eq!((p.done, p.total), (None, None));
    }

    #[test]
    fn folder_names() {
        for n in ["showcase", "showcase-2", "my.site", "a b"] {
            assert!(folder_name_ok(n), "{n:?}");
        }
        for n in ["", ".", "..", "a/b", r"a\b", "a:b", "x.", "x ", " x", "con", "NUL.txt", "com1", "a*", "a?"] {
            assert!(!folder_name_ok(n), "{n:?}");
        }
        assert!(folder_name_ok("console") && folder_name_ok("com"));
    }

    #[test]
    fn checks_the_destination() {
        let base = std::env::temp_dir().join(format!("nova-clone-check-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let proj = base.join("proj");
        std::fs::create_dir_all(proj.join(".git")).unwrap();
        std::fs::create_dir_all(base.join("free")).unwrap();
        let s = spec();
        let c = check(base.join("free").to_str().unwrap(), "showcase", &s);
        assert!(c.dest_ok && c.name_ok && !c.exists && c.free.is_none());
        // inside a git project: the project's folder is named (the base itself is no project)
        let c = check(proj.to_str().unwrap(), "showcase", &s);
        assert_eq!(c.inside.as_deref(), Some(proj.to_str().unwrap()));
        let c = check(base.to_str().unwrap(), "x", &s);
        assert!(c.inside.is_none() || !c.inside.as_deref().unwrap().starts_with(base.to_str().unwrap()));
        // the same repo already there: same origin, a free name beside it
        let t = base.join("free").join("showcase");
        std::fs::create_dir_all(t.join(".git")).unwrap();
        std::fs::write(t.join(".git").join("config"), "[remote \"origin\"]\n\turl = https://github.com/BlakaZulu/showcase.git\n").unwrap();
        std::fs::write(t.join(".git").join("HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::create_dir_all(base.join("free").join("showcase-2")).unwrap();
        let c = check(base.join("free").to_str().unwrap(), "showcase", &s);
        assert!(c.exists && c.same, "{c:?}");
        assert!(c.pulled_secs.is_some());
        assert_eq!(c.free.as_deref(), Some("showcase-3"));
        let other = Spec { owner: "a".into(), repo: "b".into(), host: None, url: None };
        assert!(!check(base.join("free").to_str().unwrap(), "showcase", &other).same);
        // a gone destination and a bad name
        assert!(!check(base.join("gone").to_str().unwrap(), "x", &s).dest_ok);
        let c = check(base.join("free").to_str().unwrap(), "a:b", &s);
        assert!(c.dest_ok && !c.name_ok && !c.exists);
        // the clone's files, never .git, and its branch
        std::fs::write(t.join("README.md"), "12345").unwrap();
        std::fs::create_dir_all(t.join("src")).unwrap();
        std::fs::write(t.join("src").join("a.rs"), "123").unwrap();
        let st = stats(&t, 1000);
        assert_eq!((st.files, st.bytes, st.branch.as_deref()), (2, 8, Some("main")));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn origin_matches() {
        let s = spec();
        for u in [
            "https://github.com/blakazulu/showcase.git",
            "https://github.com/blakazulu/showcase",
            "git@github.com:blakazulu/showcase.git",
            r"C:\Temp\base\blakazulu\showcase",
            r"C:\\Temp\\base\\blakazulu\\showcase",
            r#""C:\\Temp\\base\\blakazulu\\showcase""#,
        ] {
            assert!(same_origin(&format!("[remote \"origin\"]\n\turl = {u}\n"), &s), "{u}");
        }
        assert!(!same_origin("\turl = https://github.com/blakazulu/showcase-old.git\n", &s));
        assert!(!same_origin("\turl = https://github.com/other/xshowcase\n", &s));
    }

    struct Stub(crate::remote::Out);
    impl crate::remote::Runner for Stub {
        fn run(&self, program: &str, args: &[String], _cwd: Option<&str>, _t: u64) -> crate::remote::Out {
            assert_eq!(program, "gh");
            assert_eq!(args[0], "repo");
            self.0.clone()
        }
    }
    fn out(code: Option<i32>, stdout: &str, stderr: &str) -> crate::remote::Out {
        crate::remote::Out { code, stdout: stdout.into(), stderr: stderr.into() }
    }

    #[test]
    fn gh_answers() {
        let list = r#"[{"nameWithOwner":"blakazulu/showcase","isPrivate":false,"pushedAt":"2026-12-06T10:00:00Z"},
            {"nameWithOwner":"blakazulu/api","isPrivate":true,"pushedAt":"2026-12-01T10:00:00Z"},{"nameWithOwner":"bad name/x"}]"#;
        let a = repos(&Stub(out(Some(0), list, "")));
        assert_eq!(a.state, "ok");
        let d = a.data.unwrap();
        assert_eq!(d.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["blakazulu/showcase", "blakazulu/api"]);
        assert!(d[1].private && d[0].pushed > 0);
        assert_eq!(repos(&Stub(out(Some(4), "", "To get started with GitHub CLI, please run:  gh auth login"))).state, "signed_out");
        assert_eq!(repos(&Stub(out(None, "", "could not start: program not found"))).state, "no_gh");
        let view = r#"{"nameWithOwner":"blakazulu/showcase","isPrivate":false,"description":"Portfolio site","diskUsage":2300,
            "defaultBranchRef":{"name":"main"},"pushedAt":"2026-12-06T10:00:00Z"}"#;
        let a = lookup(&Stub(out(Some(0), view, "")), &spec());
        let i = a.data.unwrap();
        assert_eq!((a.state, i.description.as_str(), i.kb, i.branch.as_str()), ("ok", "Portfolio site", 2300, "main"));
        let nf = "GraphQL: Could not resolve to a Repository with the name 'blakazulu/showcas'. (repository)";
        assert_eq!(lookup(&Stub(out(Some(1), "", nf)), &spec()).state, "not_found");
        assert_eq!(lookup(&Stub(out(Some(1), "", "HTTP 502"))  , &spec()).state, "failed");
    }

    #[test]
    fn rejects_bad() {
        for t in [
            "", "showcase", "a/b/c", "../x", "a/..",
            "a b/c", "a/b:c", r"a\b", "gh repo view a/b",
        ] {
            assert_eq!(parse_spec(t), None, "{t:?}");
        }
    }
}
