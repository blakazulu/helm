//! Git for a team with several builders: a snapshot of the user's project as it is, and worktrees that start from it.
//!
//! This runs on the user's own repositories, so nothing of theirs ever changes: not their files, index, stash, branches,
//! HEAD, reflog or config. A snapshot is a commit nothing points to, made through a copy of the index in Helm's own
//! folder; Git's own cleaning removes it once no worktree needs it. A worktree has no branch and lies in
//! `<app data>\worktrees\<team>\<name>`; `<name>.start` beside it holds the commit it began with. `m` is the one the
//! others are merged in.
//!
//! All of it goes through `git` below, never through Ship's `git::run`. An error is a sentence for the user or an agent:
//! no path, no file name and nothing of what Git said.

use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io;
use std::os::windows::fs::{FileTypeExt, OpenOptionsExt};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use windows::Win32::Storage::FileSystem::{DELETE, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT};

use crate::exec::{self, ExecResult};

/// The worktree the builders' work is merged in.
const MERGE: &str = "m";
/// For calls that only ask.
const SHORT_MS: u64 = 60_000;
/// For calls that read or write the whole project (Git LFS may have to fetch).
const LONG_MS: u64 = 600_000;
/// Lists of files can be long: more than this is an error, never a list cut short.
const CAP: usize = 256 * 1024 * 1024;

/// Variables that would point Git at another repository, index or config (Helm may be started from a Git hook).
const NOT_OURS: &[&str] = &[
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_ATTR_SOURCE", "GIT_CEILING_DIRECTORIES", "GIT_COMMON_DIR", "GIT_CONFIG",
    "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_DIR", "GIT_EXTERNAL_DIFF", "GIT_GLOB_PATHSPECS", "GIT_GRAFT_FILE",
    "GIT_ICASE_PATHSPECS", "GIT_IMPLICIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_INDEX_VERSION", "GIT_INTERNAL_SUPER_PREFIX",
    "GIT_LITERAL_PATHSPECS", "GIT_NAMESPACE", "GIT_NOGLOB_PATHSPECS", "GIT_NO_REPLACE_OBJECTS", "GIT_OBJECT_DIRECTORY",
    "GIT_PREFIX", "GIT_QUARANTINE_PATH", "GIT_REDIRECT_STDERR", "GIT_REDIRECT_STDIN", "GIT_REDIRECT_STDOUT",
    "GIT_REPLACE_REF_BASE", "GIT_SHALLOW_FILE", "GIT_WORK_TREE",
];

/// Hooks the calls below could reach.
const EVENTS: &[&str] = &["post-checkout", "post-index-change", "reference-transaction", "pre-commit", "post-commit"];

const NO_GIT: &str = "Git was not found on this PC. Several builders need it.";
const NOT_TOP: &str = "This folder is not the main folder of a Git project. Several builders need one.";
const NO_COMMIT: &str = "This project has no commit yet. Several builders need at least one.";
const SUBMODULES: &str = "This project has submodules (Git projects inside it). Several builders cannot work with them yet.";
const HALF_DONE: &str = "A merge, a rebase or something like it is not finished in this project. Finish or cancel it first.";
const LOCKED: &str = "Another Git program is working in this project. Try again when it is done.";
const MOVED: &str = "The project changed while Helm was reading it. Try again.";
const UNREADABLE: &str = "Git could not read this project.";
const NOT_READ: &str = "Git could not take in all files of this project. One may be open in another program, or have a name Git cannot use.";
const NO_VERSION: &str = "That version is not in this project.";
const NOT_A_TREE: &str = "That is not a worktree Helm made for this project.";
const STILL_USED: &str = "A program still uses this worktree. Close it and try again.";
const DATA_FAILED: &str = "Helm could not write to its own data folder.";

#[cfg(not(test))]
fn data() -> PathBuf {
    crate::e2e::app_data_dir()
}
#[cfg(test)]
thread_local! {
    /// The tests' own data folder, never Helm's.
    static DATA: std::cell::RefCell<PathBuf> = const { std::cell::RefCell::new(PathBuf::new()) };
}
#[cfg(test)]
fn data() -> PathBuf {
    DATA.with_borrow(|d| {
        assert!(d.is_absolute());
        d.clone()
    })
}

fn root() -> PathBuf {
    data().join("worktrees")
}

/// Every git call of this module. No hook and no program of the repository's config starts, but its clean and smudge
/// filters do: the files need them. `Ok` also when git says no (see `ok`); `Err` when it could not run to its end.
fn git(cwd: &str, args: &[&str], env: &[(&str, &str)], limit_ms: u64) -> Result<ExecResult, String> {
    // an empty folder: hooks are looked for there
    let hooks = data().join("no-hooks");
    fs::create_dir_all(&hooks).map_err(|_| DATA_FAILED)?;
    let mut all: Vec<String> = Vec::new();
    for c in [
        format!("core.hooksPath={}", hooks.to_string_lossy().replace('\\', "/")),
        "core.fsmonitor=false".into(),
        "core.quotepath=false".into(),
        // a worktree's paths are longer than the project's
        "core.longpaths=true".into(),
        // the copy of the index is whole, and leaves the shared part beside the user's alone
        "core.splitIndex=false".into(),
        // line ends are changed as the user set it; only the refusal is off
        "core.safecrlf=false".into(),
        "commit.gpgsign=false".into(),
        "gc.auto=0".into(),
        "maintenance.auto=false".into(),
        // `true` would write to the repository's config
        "worktree.useRelativePaths=false".into(),
    ] {
        all.extend(["-c".into(), c]);
    }
    all.extend(args.iter().map(|a| a.to_string()));
    let mut vars = vec![
        ("GIT_TERMINAL_PROMPT", "0"),
        // never write the user's index just to refresh it
        ("GIT_OPTIONAL_LOCKS", "0"),
        ("GIT_AUTHOR_NAME", "Helm"),
        ("GIT_AUTHOR_EMAIL", "helm@helm.invalid"),
        ("GIT_COMMITTER_NAME", "Helm"),
        ("GIT_COMMITTER_EMAIL", "helm@helm.invalid"),
    ];
    vars.extend(env);
    let r = exec::run_program_without("git", &all, Some(cwd), &vars, NOT_OURS, CAP, limit_ms);
    if r.failure.is_some() {
        return Err(NO_GIT.into());
    }
    if r.signal.is_some() {
        return Err("Git took too long and was stopped.".into());
    }
    if r.truncated {
        return Err("This project has too many files for Helm to list.".into());
    }
    Ok(r)
}

/// What git printed, or `why` it failed when it did.
fn ok(r: ExecResult, why: &str) -> Result<String, String> {
    if r.code == Some(0) {
        return Ok(r.stdout);
    }
    Err(if r.stderr.contains(".lock': File exists") {
        LOCKED
    } else if r.stderr.contains("No space left on device") {
        "The disk is full."
    } else if r.stderr.contains("safe.directory") {
        "Git does not trust this folder, because it belongs to another Windows user."
    } else {
        why
    }
    .into())
}

/// A repository or one of its worktrees, by its top folder.
struct Repo {
    top: String,
    /// Its own git folder (index, HEAD) and the one all worktrees share.
    own: PathBuf,
    common: PathBuf,
    /// Turns off the hooks its config names, which `core.hooksPath` does not (Git 2.54 and later).
    quiet: Vec<(String, String)>,
}

impl Repo {
    fn open(top: &str) -> Result<Repo, String> {
        if !Path::new(top).is_absolute() || !Path::new(top).is_dir() {
            return Err("This folder was not found.".into());
        }
        let ask = ["rev-parse", "--is-inside-work-tree", "--show-prefix", "--path-format=absolute", "--absolute-git-dir", "--git-common-dir"];
        let said = ok(git(top, &ask, &[], SHORT_MS)?, NOT_TOP)?;
        let l: Vec<&str> = said.lines().collect();
        // a prefix: a folder inside a project, or inside one further up when this one's `.git` is gone
        let &["true", "", own, common] = l.as_slice() else {
            return Err(NOT_TOP.into());
        };
        let named = git(top, &["config", "--name-only", "-z", "--get-regexp", r"^hook\..*\.(command|event)$"], &[], SHORT_MS)?;
        let named = if named.code == Some(1) { String::new() } else { ok(named, UNREADABLE)? };
        let mut off: BTreeSet<&str> = named.split('\0').filter_map(|k| k.strip_prefix("hook.")?.rsplit_once('.')).map(|(n, _)| n).collect();
        off.extend(EVENTS);
        let mut quiet = vec![("GIT_CONFIG_COUNT".into(), off.len().to_string())];
        for (i, n) in off.iter().enumerate() {
            quiet.push((format!("GIT_CONFIG_KEY_{i}"), format!("hook.{n}.enabled")));
            quiet.push((format!("GIT_CONFIG_VALUE_{i}"), "false".into()));
        }
        Ok(Repo { top: top.into(), own: own.into(), common: common.into(), quiet })
    }

    fn git(&self, args: &[&str], env: &[(&str, &str)], limit_ms: u64) -> Result<ExecResult, String> {
        let mut all: Vec<(&str, &str)> = self.quiet.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        all.extend(env);
        git(&self.top, args, &all, limit_ms)
    }

    /// One line git answers with.
    fn line(&self, args: &[&str], env: &[(&str, &str)], why: &str) -> Result<String, String> {
        Ok(ok(self.git(args, env, SHORT_MS)?, why)?.trim().to_string())
    }

    fn is_locked(&self) -> bool {
        self.own.join("index.lock").exists()
    }

    /// Why a snapshot of this would not be the whole project, or not one the user means.
    fn fit(&self) -> Result<(), String> {
        self.line(&["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], &[], NO_COMMIT)?;
        if ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD"].iter().any(|x| self.own.join(x).exists()) {
            return Err(HALF_DONE.into());
        }
        if Path::new(&self.top).join(".gitmodules").symlink_metadata().is_ok() {
            return Err(SUBMODULES.into());
        }
        let kinds = ok(self.git(&["ls-files", "--format=%(objectmode) %(stage)"], &[], LONG_MS)?, UNREADABLE)?;
        for l in kinds.lines() {
            if l.starts_with("160000 ") {
                return Err(SUBMODULES.into());
            }
            // a clash that is left without a merge, as after `stash pop`
            if !l.ends_with(" 0") {
                return Err(HALF_DONE.into());
            }
        }
        Ok(())
    }

    fn snap(&self) -> Result<Snap, String> {
        if self.is_locked() {
            return Err(LOCKED.into());
        }
        let head = self.line(&["rev-list", "--no-commit-header", "--format=%H %T %ct", "-1", "HEAD", "--"], &[], NO_COMMIT)?;
        let &[head, old, at] = head.split(' ').collect::<Vec<_>>().as_slice() else {
            return Err(UNREADABLE.into());
        };
        let tmp = Tmp::new().map_err(|_| DATA_FAILED)?;
        let index = tmp.0.join("index");
        let env = [("GIT_INDEX_FILE", &*index.to_string_lossy())];
        if !copy_index(&self.own.join("index"), &index).map_err(|_| UNREADABLE)? {
            ok(self.git(&["read-tree", head], &env, LONG_MS)?, UNREADABLE)?;
        }
        // Git projects inside this one that are not part of it: Git names only their folder. Their files cannot come
        // along, and `add` fails on one without a commit
        let new = ok(self.git(&["ls-files", "-o", "--exclude-standard", "-z"], &env, LONG_MS)?, UNREADABLE)?;
        let inner: Vec<String> = new.split('\0').filter(|p| p.ends_with('/')).map(String::from).collect();
        // `--sparse`: also files outside the part of a project the user has on disk; what is not on disk stays as it is
        let mut add = vec!["add", "-A", "--sparse"];
        let list = tmp.0.join("paths");
        let from = format!("--pathspec-from-file={}", list.to_string_lossy());
        if !inner.is_empty() {
            let text: String = inner.iter().map(|p| format!(":(exclude,literal){}\0", p.trim_end_matches('/'))).collect();
            fs::write(&list, format!(".\0{text}")).map_err(|_| DATA_FAILED)?;
            add.extend([from.as_str(), "--pathspec-file-nul"]);
        }
        ok(self.git(&add, &env, LONG_MS)?, NOT_READ)?;
        let tree = ok(self.git(&["write-tree"], &env, LONG_MS)?, UNREADABLE)?.trim().to_string();
        // the time of the commit below it: the same work is the same commit, so a merge of it is found again
        let at = format!("@{at} +0000");
        let commit = if tree == old {
            head.to_string()
        } else {
            let times = [("GIT_AUTHOR_DATE", at.as_str()), ("GIT_COMMITTER_DATE", at.as_str())];
            self.line(&["commit-tree", &tree, "-p", head, "-m", "Helm: the project as it is"], &times, UNREADABLE)?
        };
        // another Git program was at work meanwhile: this may be half of what it did
        if self.is_locked() || self.line(&["rev-parse", "--verify", "HEAD^{commit}"], &[], MOVED)? != head {
            return Err(MOVED.into());
        }
        Ok(Snap { commit, inner })
    }

    /// All worktrees git knows of this repository.
    fn trees(&self) -> Result<Vec<Tree>, String> {
        let said = ok(self.git(&["worktree", "list", "--porcelain", "-z"], &[], SHORT_MS)?, UNREADABLE)?;
        Ok(said
            .split("\0\0")
            .filter_map(|e| {
                let get = |k: &str| e.split('\0').find_map(|l| l.strip_prefix(k));
                Some(Tree { path: real(Path::new(get("worktree ")?)), head: get("HEAD ").unwrap_or("").into(), locked: get("locked").is_some() })
            })
            .collect())
    }

    fn tree(&self, dir: &Path) -> Result<Option<Tree>, String> {
        let at = real(dir);
        Ok(self.trees()?.into_iter().find(|t| t.path == at))
    }

    /// The worktree in `dir`: its own `.git` must still lead to this repository.
    fn worktree(&self, dir: &Path) -> Result<Repo, String> {
        let d = Repo::open(&dir.to_string_lossy()).map_err(|_| NOT_A_TREE)?;
        let ours = real(&d.common) == real(&self.common) && real(&d.own) != real(&d.common);
        if ours && self.tree(dir)?.is_some() { Ok(d) } else { Err(NOT_A_TREE.into()) }
    }

    /// Whether `commit` is in the team's merge worktree: as a commit, or as the same files.
    fn merged(&self, team: &str, commit: &str) -> Result<bool, String> {
        let m = place(team, MERGE)?;
        if !m.is_dir() {
            return Ok(false);
        }
        self.worktree(&m)?;
        let Some(m) = self.tree(&m)? else { return Ok(false) };
        if self.git(&["merge-base", "--is-ancestor", commit, &m.head], &[], SHORT_MS)?.code == Some(0) {
            return Ok(true);
        }
        let files = |c: &str| self.line(&["rev-parse", "--verify", &format!("{c}^{{tree}}")], &[], UNREADABLE);
        Ok(files(commit)? == files(&m.head)?)
    }
}

struct Snap {
    commit: String,
    /// Git projects inside this one, left out: `folder/`.
    inner: Vec<String>,
}

struct Tree {
    path: String,
    head: String,
    locked: bool,
}

/// A folder of Helm's own for the copy of an index; gone when dropped.
struct Tmp(PathBuf);

impl Tmp {
    fn new() -> io::Result<Tmp> {
        static N: AtomicU64 = AtomicU64::new(0);
        let at = root().join(".tmp");
        fs::create_dir_all(&at)?;
        loop {
            let p = at.join(format!("{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
            match fs::create_dir(&p) {
                // left by an earlier Helm that had the same number
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                r => return r.map(|()| Tmp(p)),
            }
        }
    }
}

impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Copies the index with its time: Git compares the bytes of a file only when it is not older than the index, so with a
/// later time a quick edit of the same size would be lost. `false` without an index.
fn copy_index(from: &Path, to: &Path) -> io::Result<bool> {
    let mut f = match File::open(from) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        f => f?,
    };
    let at = f.metadata()?.modified()?;
    let mut copy = File::create_new(to)?;
    io::copy(&mut f, &mut copy)?;
    copy.set_modified(at)?;
    Ok(true)
}

/// A path as text to compare: links and short names resolved as far as it exists, no case, forward slashes.
fn real(p: &Path) -> String {
    let mut rest = Vec::new();
    let mut at = p;
    let full = loop {
        if let Ok(f) = fs::canonicalize(at) {
            break rest.iter().rev().fold(f, |f, x| f.join(x));
        }
        match (at.parent(), at.file_name()) {
            (Some(up), Some(name)) => {
                rest.push(name);
                at = up;
            }
            _ => break p.to_path_buf(),
        }
    };
    let s = full.to_string_lossy().replace('\\', "/").to_lowercase();
    match s.strip_prefix("//?/unc/") {
        Some(x) => format!("//{x}"),
        None => s.strip_prefix("//?/").unwrap_or(&s).to_string(),
    }
}

/// A junction, a symbolic link or anything else that leads elsewhere (a OneDrive file does not).
fn is_link(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_symlink())
}

/// Where a worktree lies. The one place where a team and a name become a path.
fn place(team: &str, name: &str) -> Result<PathBuf, String> {
    for x in [team, name] {
        // names Windows keeps for devices
        let device = matches!(x, "con" | "prn" | "aux" | "nul") || (x.len() == 4 && (x.starts_with("com") || x.starts_with("lpt")) && x.ends_with(|c: char| c.is_ascii_digit()));
        if device || !(1..=8).contains(&x.len()) || !x.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) {
            return Err("A team and a worktree need a name of 1 to 8 small letters and digits.".into());
        }
    }
    let dir = root().join(team).join(name);
    if dir.ancestors().take(3).any(is_link) {
        return Err(NOT_A_TREE.into());
    }
    Ok(dir)
}

/// The commit a worktree began with, in a file beside it.
fn start_file(dir: &Path) -> PathBuf {
    dir.with_extension("start")
}

/// A whole commit id, so it can be neither an option nor a name.
fn valid_commit(c: &str) -> Result<(), String> {
    if matches!(c.len(), 40 | 64) && c.bytes().all(|b| b.is_ascii_hexdigit()) { Ok(()) } else { Err(NO_VERSION.into()) }
}

fn fit_repo(top: &str) -> Result<Repo, String> {
    if !Path::new(top).is_absolute() || !Path::new(top).is_dir() {
        return Err("This folder was not found.".into());
    }
    let said = ok(git(top, &["--version"], &[], SHORT_MS)?, NO_GIT)?;
    let mut n = said.trim_start_matches("git version ").split('.').map_while(|x| x.trim().parse::<u32>().ok());
    if (n.next().unwrap_or(0), n.next().unwrap_or(0)) < (2, 38) {
        return Err("Several builders need Git 2.38 or newer. Update Git first.".into());
    }
    let g = Repo::open(top)?;
    g.fit()?;
    Ok(g)
}

/// Whether several builders can work in the project at `top`; the text says why not (the start window shows it).
pub fn can(top: &str) -> Result<(), String> {
    fit_repo(top).map(|_| ())
}

/// A commit of the project as it is on disk, with what is not committed, and without what Git ignores. Nothing points to
/// it. Without a change it is the project's own last commit, and the same files always give the same commit.
pub fn snapshot(top: &str) -> Result<String, String> {
    Ok(fit_repo(top)?.snap()?.commit)
}

/// Makes the worktree `name` of `team`, without a branch, with the files of `commit`.
pub fn add(top: &str, team: &str, name: &str, commit: &str) -> Result<PathBuf, String> {
    let dir = place(team, name)?;
    valid_commit(commit)?;
    let g = Repo::open(top)?;
    g.line(&["rev-parse", "--verify", "--quiet", &format!("{commit}^{{commit}}")], &[], NO_VERSION)?;
    const TAKEN: &str = "There is already a worktree with this name.";
    if g.tree(&dir)?.is_some() {
        return Err(TAKEN.into());
    }
    fs::create_dir_all(dir.parent().unwrap_or(&dir)).map_err(|_| DATA_FAILED)?;
    // the empty folder is ours from here on: of two calls with one name, one stops here
    fs::create_dir(&dir).map_err(|e| if e.kind() == io::ErrorKind::AlreadyExists { TAKEN } else { DATA_FAILED })?;
    let path = dir.to_string_lossy();
    let made = g
        .git(&["worktree", "add", "--detach", "--quiet", &path, commit], &[], LONG_MS)
        .and_then(|r| ok(r, "Git could not make the worktree."))
        .and_then(|_| fs::write(start_file(&dir), commit).map_err(|_| DATA_FAILED.into()));
    if let Err(e) = made {
        // what a stopped git left of it: nobody has worked there yet
        if g.tree(&dir).is_ok_and(|t| t.is_some()) {
            let _ = clear_links(&dir).and_then(|()| g.git(&["worktree", "remove", "--force", "--force", &path], &[], LONG_MS));
        }
        let _ = fs::remove_dir(&dir);
        tidy(&dir);
        return Err(e);
    }
    Ok(dir)
}

/// Copies the project's `.env` and `.env.*` files that Git ignores into the worktree `dir`, and says how many. Never
/// through a link, never out of an ignored folder (`node_modules`), and never over a file that is there.
pub fn ready(top: &str, dir: &str) -> Result<usize, String> {
    let g = Repo::open(top)?;
    let dir = Path::new(dir);
    let word = |p: Option<&Path>| p.and_then(|p| p.file_name()).and_then(|n| n.to_str()).unwrap_or("").to_string();
    let at = place(&word(dir.parent()), &word(Some(dir))).map_err(|_| NOT_A_TREE)?;
    if real(&at) != real(dir) {
        return Err(NOT_A_TREE.into());
    }
    let d = g.worktree(&at)?;
    let ask = [
        "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching", "--no-renames", "--ignore-submodules=all",
        "--", ":(glob,icase)**/.env", ":(glob,icase)**/.env.*",
    ];
    let said = ok(g.git(&ask, &[], LONG_MS)?, UNREADABLE)?;
    // a folder ends with a slash
    let found: Vec<&str> = said
        .split('\0')
        .filter_map(|l| l.strip_prefix("!! "))
        .filter(|p| {
            let name = p.rsplit('/').next().unwrap_or("").to_lowercase();
            name == ".env" || name.starts_with(".env.")
        })
        .collect();
    let mut n = 0;
    for some in found.chunks(50) {
        // one the worktree does not ignore would end up in a commit
        let mut ask = vec!["check-ignore", "--"];
        ask.extend(some);
        let r = d.git(&ask, &[], SHORT_MS)?;
        let there = if r.code == Some(1) { String::new() } else { ok(r, UNREADABLE)? };
        for p in there.lines().filter(|p| some.contains(p)) {
            n += usize::from(copy_new(Path::new(top), &at, p).map_err(|_| "Helm could not copy the project's .env files.")?);
        }
    }
    Ok(n)
}

/// Copies `name` from one folder to the same place in another; `false` when a link is in the way or it is there already.
fn copy_new(from: &Path, to: &Path, name: &str) -> io::Result<bool> {
    let name = Path::new(name);
    let linked = |top: &Path| name.ancestors().filter(|a| !a.as_os_str().is_empty()).any(|a| is_link(&top.join(a)));
    if !name.components().all(|c| matches!(c, Component::Normal(_))) || linked(from) || linked(to) {
        return Ok(false);
    }
    let target = to.join(name);
    let mut f = File::open(from.join(name))?;
    fs::create_dir_all(target.parent().unwrap_or(to))?;
    let mut copy = match File::create_new(&target) {
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Ok(false),
        c => c?,
    };
    if let Err(e) = io::copy(&mut f, &mut copy) {
        drop(copy);
        let _ = fs::remove_file(&target);
        return Err(e);
    }
    Ok(true)
}

/// The files in `dir` that are not as in the commit `base`: changed, new and deleted ones (a renamed file is both), with
/// forward slashes, in order. A Git project an agent made inside it is named by its folder, `name/`.
pub fn changed(dir: &str, base: &str) -> Result<Vec<String>, String> {
    valid_commit(base)?;
    let g = Repo::open(dir)?;
    let s = g.snap()?;
    let ask = ["diff-tree", "-r", "-z", "--name-only", "--no-renames", "--no-ext-diff", "--no-textconv", base, &s.commit, "--"];
    let said = ok(g.git(&ask, &[], LONG_MS)?, NO_VERSION)?;
    let mut l: Vec<String> = said.split('\0').filter(|p| !p.is_empty()).map(String::from).chain(s.inner).collect();
    l.sort();
    Ok(l)
}

/// Removes a worktree. `false`, and nothing is deleted, when it holds work that is not merged and `force` is off; also
/// when Helm cannot tell. The merge worktree itself is never "merged": its caller knows when the project has its work.
pub fn remove(top: &str, team: &str, name: &str, force: bool) -> Result<bool, String> {
    let dir = place(team, name)?;
    let g = Repo::open(top)?;
    let known = g.tree(&dir)?;
    let there = !dir.symlink_metadata().is_err_and(|e| e.kind() == io::ErrorKind::NotFound);
    let start = fs::read_to_string(start_file(&dir)).unwrap_or_default();
    let safe = |commit: &str| (!start.is_empty() && commit == start) || (name != MERGE && g.merged(team, commit).unwrap_or(false));
    let Some(known) = known else {
        if there {
            return Err(NOT_A_TREE.into());
        }
        tidy(&dir);
        return Ok(true);
    };
    if there {
        match g.worktree(&dir) {
            Err(_) if !force => return Ok(false),
            Err(e) => return Err(e),
            Ok(d) if !force => {
                // the whole of it, also what the agent put into a commit of its own
                let s = d.fit().and_then(|()| d.snap());
                if !s.is_ok_and(|s| s.inner.is_empty() && safe(&s.commit)) {
                    return Ok(false);
                }
            }
            Ok(_) => {}
        }
    } else if !force && !safe(&known.head) {
        return Ok(false);
    }
    if known.locked {
        return Err("This worktree is locked in Git, so Helm leaves it.".into());
    }
    if there {
        clear_links(&dir)?;
    }
    // git checks once more that it is a worktree, and never takes the project's own folder
    let r = g.git(&["worktree", "remove", "--force", &dir.to_string_lossy()], &[], LONG_MS)?;
    ok(r, "Git could not remove all of this worktree. A program may still use a file there.")?;
    if dir.symlink_metadata().is_ok() {
        return Err("Some of this worktree is still there. A program may still use a file in it.".into());
    }
    tidy(&dir);
    Ok(true)
}

/// Takes the links out of a worktree that is about to go, so nothing deletes through one. Before it touches anything it
/// looks whether a program still uses a file or folder there: git would stop half way.
fn clear_links(dir: &Path) -> Result<(), String> {
    let mut links = Vec::new();
    let mut todo = vec![dir.to_path_buf()];
    while let Some(p) = todo.pop() {
        let m = fs::symlink_metadata(&p).map_err(|_| STILL_USED)?;
        // asks for the right to delete it (the item itself, not where it leads), and deletes nothing
        File::options()
            .access_mode(DELETE.0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(&p)
            .map_err(|_| STILL_USED)?;
        if m.is_symlink() {
            links.push((p, m.file_type().is_symlink_dir()));
        } else if m.is_dir() {
            for e in fs::read_dir(&p).map_err(|_| STILL_USED)? {
                todo.push(e.map_err(|_| STILL_USED)?.path());
            }
        }
    }
    for (p, folder) in links {
        // both remove the link only
        if folder { fs::remove_dir(&p) } else { fs::remove_file(&p) }.map_err(|_| STILL_USED)?;
    }
    Ok(())
}

/// What Helm keeps beside a worktree that is gone, and the team's folder once it is empty.
fn tidy(dir: &Path) {
    let _ = fs::remove_file(start_file(dir));
    if let Some(team) = dir.parent() {
        let _ = fs::remove_dir(team);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::fs;
    use std::path::Path;
    use std::process::Command;
    use std::time::{Duration, SystemTime};

    /// The user's own git, with no config but the repository's.
    fn try_git(dir: &Path, args: &[&str]) -> (bool, String) {
        let o = Command::new("git")
            .args(["--no-optional-locks", "-c", "core.quotepath=false"])
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "NUL")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .expect("git runs");
        (o.status.success(), String::from_utf8_lossy(&o.stdout).into_owned())
    }
    fn git(dir: &Path, args: &[&str]) -> String {
        let (ok, out) = try_git(dir, args);
        assert!(ok, "git {args:?}");
        out
    }

    /// A folder with a project in it and Helm's data beside it.
    struct Lab {
        dir: tempfile::TempDir,
        top: PathBuf,
    }
    impl Lab {
        /// A project without a commit.
        fn empty(name: &str) -> Lab {
            let dir = tempfile::tempdir().unwrap();
            let top = dir.path().join(name);
            fs::create_dir(&top).unwrap();
            DATA.set(dir.path().join("Helm data"));
            git(&top, &["init", "--quiet", "--initial-branch=main"]);
            for (k, v) in [("user.name", "The User"), ("user.email", "user@test.invalid"), ("commit.gpgsign", "false"), ("core.autocrlf", "false")] {
                git(&top, &["config", k, v]);
            }
            Lab { dir, top }
        }
        /// One commit: `a.txt`, `b.txt`, `src/c.txt` and a `.gitignore`.
        fn new() -> Lab {
            Lab::named("proj")
        }
        fn named(name: &str) -> Lab {
            let l = Lab::empty(name);
            l.put("a.txt", "a\n");
            l.put("b.txt", "b\n");
            l.put("src/c.txt", "c\n");
            l.put(".gitignore", ".env\n.env.*\nnode_modules/\ntarget/\n*.log\n");
            l.commit("first");
            l
        }
        fn put(&self, name: &str, text: &str) {
            put(&self.top, name, text);
        }
        fn commit(&self, m: &str) -> String {
            git(&self.top, &["add", "-A"]);
            git(&self.top, &["commit", "--quiet", "-m", m]);
            self.head()
        }
        fn head(&self) -> String {
            git(&self.top, &["rev-parse", "HEAD"]).trim().into()
        }
        fn t(&self) -> &str {
            self.top.to_str().unwrap()
        }
        fn data(&self) -> PathBuf {
            self.dir.path().join("Helm data")
        }
        /// A snapshot and a worktree of it.
        fn tree(&self, name: &str) -> (PathBuf, String) {
            let c = snapshot(self.t()).unwrap();
            (add(self.t(), "t1", name, &c).unwrap(), c)
        }
    }
    fn put(dir: &Path, name: &str, text: &str) {
        let p = dir.join(name);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
    fn read(p: PathBuf) -> String {
        fs::read_to_string(p).unwrap()
    }
    fn s(p: &Path) -> &str {
        p.to_str().unwrap()
    }
    /// Every file below `dir` with its bytes and time, without `skip` at the top.
    fn files(dir: &Path, skip: &[&str]) -> BTreeMap<PathBuf, (Vec<u8>, SystemTime)> {
        let mut out = BTreeMap::new();
        for e in fs::read_dir(dir).unwrap().flatten() {
            if skip.iter().any(|x| e.file_name() == *x) {
                continue;
            }
            let p = e.path();
            if e.file_type().unwrap().is_dir() {
                out.extend(files(&p, &[]));
            } else {
                let at = e.metadata().unwrap().modified().unwrap();
                out.insert(p.clone(), (fs::read(p).unwrap(), at));
            }
        }
        out
    }
    type State = (BTreeMap<PathBuf, (Vec<u8>, SystemTime)>, Vec<String>);
    /// All that is the user's: their files, and everything in `.git` but the objects and the list of worktrees.
    fn state(top: &Path) -> State {
        let mut all = files(top, &[".git"]);
        all.extend(files(&top.join(".git"), &["objects", "worktrees"]));
        let said = [&["status", "--porcelain=v1", "-b", "-uall"][..], &["stash", "list"], &["reflog", "--all"], &["for-each-ref"], &["config", "--local", "-l"]];
        // `--all` also names each worktree's own HEAD, which is Helm's
        let users = |t: String| t.lines().filter(|l| !l.contains(" worktrees/")).map(|l| format!("{l}\n")).collect();
        (all, said.iter().map(|a| users(git(top, a))).collect())
    }
    #[track_caller]
    fn same(top: &Path, before: &State) {
        let now = state(top);
        let differ: Vec<_> = now.0.keys().chain(before.0.keys()).filter(|k| now.0.get(*k) != before.0.get(*k)).collect();
        assert!(differ.is_empty(), "{differ:?}");
        assert_eq!(now.1, before.1);
    }
    /// A project with every kind of change that is not committed.
    fn messy() -> Lab {
        let l = Lab::new();
        l.put("gone.txt", "g\n");
        l.put("staged-gone.txt", "g\n");
        l.commit("second");
        git(&l.top, &["branch", "other"]);
        l.put("a.txt", "stashed\n");
        git(&l.top, &["stash", "push", "--quiet"]);
        l.put("a.txt", "staged\n");
        git(&l.top, &["add", "a.txt"]);
        l.put("a.txt", "staged and then edited\n");
        l.put("b.txt", "edited\n");
        l.put("חדש/קובץ שלי.txt", "שלום\n");
        fs::remove_file(l.top.join("gone.txt")).unwrap();
        git(&l.top, &["rm", "--quiet", "staged-gone.txt"]);
        l.put("debug.log", "ignored\n");
        l
    }

    #[test]
    fn snapshot_keeps_the_user_state() {
        let l = messy();
        let before = state(&l.top);
        let (d, c) = l.tree("b1");
        same(&l.top, &before);
        put(&d, "a.txt", "agent\n");
        put(&d, "new.txt", "agent\n");
        assert_eq!(changed(s(&d), &c).unwrap(), ["a.txt", "new.txt"]);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
        same(&l.top, &before);
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 1);
        // Helm is the author, and nothing of the user's is in the way
        assert_eq!(git(&l.top, &["log", "-1", "--format=%an %cn", &c]).trim(), "Helm Helm");
    }

    #[test]
    fn worktree_has_uncommitted_untracked_deleted_and_hebrew_files() {
        let l = messy();
        let (d, c) = l.tree("b1");
        assert!(d.starts_with(l.data().join("worktrees").join("t1")));
        assert_eq!(read(d.join("a.txt")), "staged and then edited\n");
        assert_eq!(read(d.join("b.txt")), "edited\n");
        assert_eq!(read(d.join("src/c.txt")), "c\n");
        assert_eq!(read(d.join("חדש/קובץ שלי.txt")), "שלום\n");
        for x in ["gone.txt", "staged-gone.txt", "debug.log"] {
            assert!(!d.join(x).exists(), "{x}");
        }
        assert_eq!(git(&l.top, &["rev-parse", &format!("{c}^")]).trim(), l.head());
        assert_eq!(git(&d, &["rev-parse", "HEAD"]).trim(), c);
        // no branch
        assert!(!try_git(&d, &["symbolic-ref", "--quiet", "HEAD"]).0);
        // against the user's last commit: every kind of change, by its real name
        assert_eq!(changed(s(&d), &l.head()).unwrap(), ["a.txt", "b.txt", "gone.txt", "staged-gone.txt", "חדש/קובץ שלי.txt"]);
        assert!(changed(s(&d), &c).unwrap().is_empty());
        fs::rename(d.join("src/c.txt"), d.join("src/d.txt")).unwrap();
        assert_eq!(changed(s(&d), &c).unwrap(), ["src/c.txt", "src/d.txt"]);
    }

    /// Same size, written right after the commit: git must compare the bytes.
    #[test]
    fn a_quick_edit_of_the_same_size_is_seen() {
        for _ in 0..5 {
            let l = Lab::new();
            l.put("a.txt", "z\n");
            let c = snapshot(l.t()).unwrap();
            assert_eq!(git(&l.top, &["show", &format!("{c}:a.txt")]), "z\n");
        }
    }

    #[test]
    fn crlf_bytes_survive() {
        let l = Lab::new();
        l.put("crlf.txt", "one\r\ntwo\r\n");
        l.commit("crlf");
        l.put("new.txt", "x\r\ny\r\n");
        l.put("mixed.txt", "x\r\ny\n");
        let (d, c) = l.tree("b1");
        for x in ["crlf.txt", "new.txt", "mixed.txt", "a.txt"] {
            assert_eq!(fs::read(d.join(x)).unwrap(), fs::read(l.top.join(x)).unwrap(), "{x}");
        }
        assert!(changed(s(&d), &c).unwrap().is_empty());

        // as Git for Windows is set up: LF inside, CRLF on disk, and the strict check of the user's in the way
        let l = Lab::empty("proj");
        git(&l.top, &["config", "core.autocrlf", "true"]);
        l.put("a.txt", "one\r\ntwo\r\n");
        l.commit("first");
        git(&l.top, &["config", "core.safecrlf", "true"]);
        l.put("a.txt", "one\r\n2\r\n");
        l.put("new.txt", "x\r\n");
        let (d, c) = l.tree("b1");
        assert_eq!(read(d.join("a.txt")), "one\r\n2\r\n");
        assert_eq!(read(d.join("new.txt")), "x\r\n");
        assert!(changed(s(&d), &c).unwrap().is_empty());
        l.put("lf.txt", "x\n");
        snapshot(l.t()).unwrap();
    }

    #[test]
    fn hooks_do_not_run() {
        let l = Lab::new();
        let out = l.dir.path().join("ran.txt");
        let line = format!("echo ran >> '{}'", s(&out).replace('\\', "/"));
        for h in ["post-checkout", "post-index-change", "reference-transaction", "pre-commit", "post-commit"] {
            l.put(&format!(".git/hooks/{h}"), &format!("#!/bin/sh\n{line}\n"));
            // the hooks a config names are no files (Git 2.54 and later)
            git(&l.top, &["config", "--add", "hook.my own=one.event", h]);
        }
        git(&l.top, &["config", "hook.my own=one.command", &line]);
        l.put(".git/monitor", &format!("#!/bin/sh\n{line}\n"));
        git(&l.top, &["config", "core.fsmonitor", ".git/monitor"]);
        git(&l.top, &["config", "diff.external", &line]);
        l.put("a.txt", "2\n");
        let (d, c) = l.tree("b1");
        put(&d, "a.txt", "3\n");
        assert_eq!(changed(s(&d), &c).unwrap(), ["a.txt"]);
        ready(l.t(), s(&d)).unwrap();
        remove(l.t(), "t1", "b1", true).unwrap();
        assert!(!out.exists(), "ran: {}", read(out));
    }

    /// Git LFS and the like: the files need them.
    #[test]
    fn filters_still_work() {
        let l = Lab::new();
        l.put(".gitattributes", "*.big filter=swap\n");
        git(&l.top, &["config", "filter.swap.clean", "tr a-z A-Z"]);
        git(&l.top, &["config", "filter.swap.smudge", "tr A-Z a-z"]);
        git(&l.top, &["config", "filter.swap.required", "true"]);
        l.put("x.big", "hello\n");
        let (d, c) = l.tree("b1");
        assert_eq!(git(&l.top, &["cat-file", "-p", &format!("{c}:x.big")]), "HELLO\n");
        assert_eq!(read(d.join("x.big")), "hello\n");
    }

    #[test]
    fn env_is_copied_and_other_ignored_files_are_not() {
        let l = Lab::new();
        for (f, t) in [(".env", "K=1"), (".env.local", "K=2"), ("app/[id]/.env", "K=3"), ("debug.log", "x"), ("node_modules/p/.env", "x"), ("target/.env.x", "x"), ("venv/.env/f", "x"), (".envrc", "x")] {
            l.put(f, t);
        }
        // one that Git keeps comes with the snapshot
        git(&l.top, &["add", "-f", ".envrc"]);
        // through a link: never
        let far = l.dir.path().join("far");
        put(&far, ".env", "far");
        junction(&l.top.join("linked"), &far);
        let (d, c) = l.tree("b1");
        assert_eq!(ready(l.t(), s(&d)), Ok(3));
        assert_eq!((read(d.join(".env")), read(d.join(".env.local")), read(d.join("app/[id]/.env"))), ("K=1".into(), "K=2".into(), "K=3".into()));
        for x in ["debug.log", "node_modules", "target", "venv", "linked/.env"] {
            assert!(!d.join(x).exists(), "{x}");
        }
        // they are ignored there too, and what is there stays
        assert!(changed(s(&d), &c).unwrap().is_empty());
        put(&d, ".env", "agent");
        assert_eq!(ready(l.t(), s(&d)), Ok(0));
        assert_eq!(read(d.join(".env")), "agent");
        // only into a worktree of Helm's of this project
        assert!(ready(l.t(), l.t()).is_err());
        assert!(ready(l.t(), s(&far)).is_err());
        assert!(ready(Lab::new().t(), s(&d)).is_err());
    }

    #[test]
    fn remove_refuses_unmerged_work() {
        let l = Lab::new();
        // nothing done: nothing to lose
        l.tree("b1");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        let (d, c) = l.tree("b1");
        put(&d, "new.txt", "work\n");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(read(d.join("new.txt")), "work\n");
        // a merge worktree without it
        let m = add(l.t(), "t1", "m", &c).unwrap();
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        // merged: the merge has its snapshot
        let w = snapshot(s(&d)).unwrap();
        assert_eq!(snapshot(s(&d)).unwrap(), w, "the same work is the same commit");
        git(&m, &["merge", "--quiet", "--no-ff", "-m", "merge", &w]);
        put(&m, "more.txt", "x\n");
        git(&m, &["add", "-A"]);
        git(&m, &["-c", "user.name=x", "commit", "--quiet", "-m", "more"]);
        // changed again since: not merged
        put(&d, "new.txt", "more work\n");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        put(&d, "new.txt", "work\n");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        assert!(!d.exists() && m.exists());
        // the merge itself is work until it is in the project: the caller says when
        assert_eq!(remove(l.t(), "t1", "m", false), Ok(false));
        assert_eq!(remove(l.t(), "t1", "m", true), Ok(true));
        assert!(!l.data().join("worktrees").join("t1").exists());
    }

    #[test]
    fn remove_takes_the_same_files_as_merged() {
        let l = Lab::new();
        let (d, c) = l.tree("b1");
        let m = add(l.t(), "t1", "m", &c).unwrap();
        for x in [&d, &m] {
            put(x, "new.txt", "work\n");
        }
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false), "not committed in the merge");
        git(&m, &["add", "-A"]);
        git(&m, &["commit", "--quiet", "-m", "squashed"]);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
    }

    #[test]
    fn work_in_a_commit_or_a_project_of_its_own_is_kept() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        put(&d, "new.txt", "work\n");
        git(&d, &["add", "-A"]);
        git(&d, &["commit", "--quiet", "-m", "by the agent"]);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        // its folder is gone, the commit is not
        fs::remove_dir_all(&d).unwrap();
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        // what it began with is not known: Helm cannot tell, so it stays
        let (d, _) = l.tree("b3");
        fs::remove_file(d.with_extension("start")).unwrap();
        assert_eq!(remove(l.t(), "t1", "b3", false), Ok(false));
        let (d, c) = l.tree("b2");
        fs::create_dir(d.join("inner")).unwrap();
        git(&d.join("inner"), &["init", "--quiet"]);
        put(&d, "inner/x.txt", "work\n");
        assert_eq!(changed(s(&d), &c).unwrap(), ["inner/"]);
        assert_eq!(remove(l.t(), "t1", "b2", false), Ok(false));
        assert!(d.join("inner/x.txt").exists());
    }

    #[test]
    fn remove_never_follows_a_link() {
        let l = Lab::new();
        let far = l.dir.path().join("far");
        put(&far, "deep/precious.txt", "p\n");
        l.put("node_modules/p/i.js", "p\n");
        let (d, _) = l.tree("b1");
        junction(&d.join("node_modules"), &l.top.join("node_modules"));
        fs::create_dir_all(d.join("target/x")).unwrap();
        junction(&d.join("target/x/far"), &far);
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
        assert!(!d.exists());
        assert!(far.join("deep/precious.txt").exists() && l.top.join("node_modules/p/i.js").exists());
        // the worktree's place itself is a link: nothing is touched
        let (d, _) = l.tree("b2");
        let moved = l.dir.path().join("moved");
        fs::rename(&d, &moved).unwrap();
        junction(&d, &moved);
        assert!(remove(l.t(), "t1", "b2", true).is_err());
        assert!(moved.join("a.txt").exists());
    }

    #[test]
    fn remove_takes_only_a_worktree_of_this_project() {
        let l = Lab::new();
        let at = l.data().join("worktrees").join("t1");
        put(&at, "b1/mine.txt", "x\n");
        assert!(remove(l.t(), "t1", "b1", true).is_err());
        git(&at.join("b1"), &["init", "--quiet"]);
        assert!(remove(l.t(), "t1", "b1", true).is_err());
        let (d, _) = l.tree("b2");
        let other = Lab::new();
        DATA.set(l.data());
        assert!(remove(other.t(), "t1", "b2", true).is_err());
        assert!(d.join("a.txt").exists() && at.join("b1/mine.txt").exists());
    }

    /// A program still has its folder there: nothing is half deleted.
    #[test]
    fn remove_waits_for_a_program_that_is_still_there() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        let mut p = Command::new("ping").args(["-n", "20", "127.0.0.1"]).current_dir(d.join("src")).stdout(std::process::Stdio::null()).spawn().unwrap();
        let r = remove(l.t(), "t1", "b1", true);
        p.kill().unwrap();
        p.wait().unwrap();
        assert!(r.is_err());
        assert!(d.join("a.txt").exists() && d.join("src/c.txt").exists());
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
    }

    #[test]
    fn remove_of_a_worktree_whose_folder_is_gone() {
        let l = Lab::new();
        let (d, c) = l.tree("b1");
        fs::remove_dir_all(&d).unwrap();
        assert!(add(l.t(), "t1", "b1", &c).is_err());
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 1);
        // also when nothing is left of it
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        add(l.t(), "t1", "b1", &c).unwrap();
    }

    #[test]
    fn no_commit_and_submodules_are_refused() {
        let l = Lab::empty("proj");
        l.put("a.txt", "a\n");
        assert!(can(l.t()).unwrap_err().contains("commit"));
        assert!(snapshot(l.t()).is_err());
        let l = Lab::new();
        assert_eq!(can(l.t()), Ok(()));
        // inside a project is not its top, and a plain folder has none
        assert!(can(s(&l.top.join("src"))).is_err());
        assert!(can(s(&l.top.join(".git"))).is_err());
        assert!(can(s(l.dir.path())).is_err());
        assert!(can(s(&l.top.join("nothing"))).is_err());
        assert!(can("").is_err() && can(".").is_err());
        l.put(".gitmodules", "");
        assert!(can(l.t()).unwrap_err().contains("submodules"));
        // one without the file
        let l = Lab::new();
        git(&l.top, &["init", "--quiet", "sub"]);
        put(&l.top, "sub/x", "x");
        for a in [&["add", "x"][..], &["-c", "user.name=x", "-c", "user.email=x", "commit", "--quiet", "-m", "x"]] {
            git(&l.top.join("sub"), a);
        }
        assert_eq!(can(l.t()), Ok(()));
        git(&l.top, &["add", "sub"]);
        assert!(can(l.t()).unwrap_err().contains("submodules"));
    }

    #[test]
    fn a_merge_or_rebase_that_is_not_done_is_refused() {
        let l = Lab::new();
        git(&l.top, &["checkout", "--quiet", "-b", "other"]);
        l.put("a.txt", "theirs\n");
        l.commit("theirs");
        git(&l.top, &["checkout", "--quiet", "main"]);
        l.put("a.txt", "ours\n");
        l.commit("ours");
        for (start, end) in [(["merge", "other"], ["merge", "--abort"]), (["rebase", "other"], ["rebase", "--abort"]), (["cherry-pick", "other"], ["cherry-pick", "--abort"])] {
            assert!(!try_git(&l.top, &start).0);
            let before = state(&l.top);
            assert!(can(l.t()).is_err() && snapshot(l.t()).is_err(), "{start:?}");
            same(&l.top, &before);
            git(&l.top, &end);
            assert_eq!(can(l.t()), Ok(()));
        }
        // a stash that clashed leaves no merge, only the clash
        l.put("a.txt", "stashed\n");
        git(&l.top, &["stash", "push", "--quiet"]);
        l.put("a.txt", "again\n");
        l.commit("again");
        assert!(!try_git(&l.top, &["stash", "pop"]).0);
        assert!(can(l.t()).is_err());
    }

    #[test]
    fn a_locked_project_is_an_error_and_the_lock_stays() {
        let l = Lab::new();
        l.put("a.txt", "2\n");
        l.put(".git/index.lock", "");
        let e = snapshot(l.t()).unwrap_err();
        assert!(e.contains("Another Git"), "{e}");
        assert!(l.top.join(".git/index.lock").exists());
    }

    #[test]
    fn nothing_changed_is_the_users_own_commit() {
        let l = Lab::new();
        let before = state(&l.top);
        let (d, c) = l.tree("b1");
        assert_eq!(c, l.head());
        assert!(changed(s(&d), &c).unwrap().is_empty());
        same(&l.top, &before);
    }

    #[test]
    fn a_detached_head_stays_where_it_is() {
        let l = Lab::new();
        let first = l.head();
        l.put("a.txt", "2\n");
        l.commit("second");
        git(&l.top, &["checkout", "--quiet", "--detach", &first]);
        l.put("a.txt", "3\n");
        let before = state(&l.top);
        let (d, c) = l.tree("b1");
        same(&l.top, &before);
        assert_eq!(git(&l.top, &["rev-parse", &format!("{c}^")]).trim(), first);
        assert_eq!(read(d.join("a.txt")), "3\n");
    }

    #[test]
    fn a_folder_with_a_space_and_hebrew_letters() {
        let l = Lab::named("הפרויקט שלי & more");
        l.put("קובץ.txt", "שלום\n");
        l.put(".env", "K=1");
        let (d, c) = l.tree("b1");
        assert_eq!(ready(l.t(), s(&d)), Ok(1));
        put(&d, "תיקייה/עוד.txt", "x\n");
        assert_eq!(changed(s(&d), &c).unwrap(), ["תיקייה/עוד.txt"]);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
    }

    #[test]
    fn a_name_that_exists_is_refused() {
        let l = Lab::new();
        let (d, c) = l.tree("b1");
        put(&d, "new.txt", "work\n");
        assert!(add(l.t(), "t1", "b1", &c).unwrap_err().contains("already"));
        assert_eq!(read(d.join("new.txt")), "work\n");
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 2);
        add(l.t(), "t2", "b1", &c).unwrap();
    }

    #[test]
    fn two_worktrees_of_a_team_at_once() {
        let l = Lab::new();
        l.put("a.txt", "2\n");
        let data = l.data();
        let c = snapshot(l.t()).unwrap();
        std::thread::scope(|x| {
            let make = |n: &'static str| {
                let (data, c, l) = (data.clone(), &c, &l);
                x.spawn(move || {
                    DATA.set(data);
                    let d = add(l.t(), "t1", n, c).unwrap();
                    put(&d, "a.txt", n);
                    (snapshot(s(&d)).unwrap(), changed(s(&d), c).unwrap())
                })
            };
            let (a, b) = (make("b1"), make("b2"));
            let (a, b) = (a.join().unwrap(), b.join().unwrap());
            assert_eq!((&a.1, &b.1), (&vec!["a.txt".to_string()], &vec!["a.txt".to_string()]));
            assert_ne!(a.0, b.0);
        });
        assert_eq!(read(l.top.join("a.txt")), "2\n");
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
        assert_eq!(read(l.data().join("worktrees/t1/b2/a.txt")), "b2");
    }

    #[test]
    fn names_and_versions_are_checked_before_anything() {
        let l = Lab::new();
        let c = l.head();
        for bad in ["", "..", ".", "a/b", "a\\b", "A", "a b", "abcdefghi", "é", "con", "nul", "com1", "-f", "a.b"] {
            assert!(add(l.t(), bad, "b1", &c).is_err(), "{bad}");
            assert!(add(l.t(), "t1", bad, &c).is_err(), "{bad}");
            assert!(remove(l.t(), bad, "b1", true).is_err(), "{bad}");
            assert!(remove(l.t(), "t1", bad, true).is_err(), "{bad}");
        }
        for bad in ["", "HEAD", "main", "--force", &c[..10], &"0".repeat(40)] {
            assert!(add(l.t(), "t1", "b1", bad).is_err(), "{bad}");
            assert!(changed(l.t(), bad).is_err(), "{bad}");
        }
        assert!(!l.data().join("worktrees/t1/b1").exists());
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 1);
    }

    /// A project the user cloned into this one, not added: its files are not this project's.
    #[test]
    fn a_project_inside_the_project_is_left_out() {
        let l = Lab::new();
        for x in ["with", "empty [1]"] {
            git(&l.top, &["init", "--quiet", x]);
            l.put(&format!("{x}/x.txt"), "x\n");
        }
        git(&l.top.join("with"), &["add", "-A"]);
        git(&l.top.join("with"), &["-c", "user.name=x", "-c", "user.email=x", "commit", "--quiet", "-m", "x"]);
        l.put("new.txt", "x\n");
        let (d, _) = l.tree("b1");
        assert!(d.join("new.txt").exists() && !d.join("with").exists() && !d.join("empty [1]").exists());
        // alone, it is no change
        fs::remove_file(l.top.join("new.txt")).unwrap();
        assert_eq!(snapshot(l.t()).unwrap(), l.head());
    }

    /// A part of a large project: what is not on disk is not deleted.
    #[test]
    fn a_sparse_project_loses_nothing() {
        let l = Lab::new();
        l.put("out/x.txt", "x\n");
        l.commit("second");
        git(&l.top, &["sparse-checkout", "set", "src"]);
        assert!(!l.top.join("out").exists());
        l.put("src/c.txt", "2\n");
        l.put("out/new.txt", "n\n");
        let before = state(&l.top);
        let c = snapshot(l.t()).unwrap();
        same(&l.top, &before);
        assert_eq!(git(&l.top, &["diff-tree", "-r", "--name-only", "HEAD", &c]), "out/new.txt\nsrc/c.txt\n");
    }

    #[test]
    fn a_missing_index_and_a_split_one() {
        let l = Lab::new();
        l.put("debug.log", "kept by hand\n");
        git(&l.top, &["add", "-f", "debug.log"]);
        l.commit("log");
        fs::remove_file(l.top.join(".git/index")).unwrap();
        assert_eq!(snapshot(l.t()).unwrap(), l.head());
        assert!(!l.top.join(".git/index").exists());
        let l = Lab::new();
        git(&l.top, &["config", "core.splitIndex", "true"]);
        l.put("n.txt", "n\n");
        git(&l.top, &["add", "n.txt"]);
        l.put("a.txt", "2\n");
        // git gives the shared part a new time whenever it reads it, so that it is not cleaned away; only its bytes count
        let bytes = || files(&l.top.join(".git"), &["objects"]).into_iter().map(|(k, v)| (k, v.0)).collect::<Vec<_>>();
        let before = bytes();
        let c = snapshot(l.t()).unwrap();
        assert_eq!(bytes(), before);
        assert!(before.iter().any(|(k, _)| s(k).contains("sharedindex.")));
        assert_eq!(git(&l.top, &["diff-tree", "-r", "--name-only", "HEAD", &c]), "a.txt\nn.txt\n");
    }

    /// Git LFS is not installed, say: nothing half made stays, and the name is free.
    #[test]
    fn a_worktree_that_fails_leaves_nothing() {
        let l = Lab::new();
        l.put(".gitattributes", "*.big filter=x\n");
        git(&l.top, &["config", "filter.x.clean", "cat"]);
        git(&l.top, &["config", "filter.x.smudge", "false"]);
        git(&l.top, &["config", "filter.x.required", "true"]);
        l.put("x.big", "hello\n");
        let before = state(&l.top);
        let c = snapshot(l.t()).unwrap();
        assert!(add(l.t(), "t1", "b1", &c).is_err());
        same(&l.top, &before);
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 1);
        assert!(!l.data().join("worktrees/t1").exists());
        git(&l.top, &["config", "filter.x.smudge", "cat"]);
        add(l.t(), "t1", "b1", &c).unwrap();
    }

    /// The project is itself a worktree the user made, on a branch.
    #[test]
    fn a_worktree_of_the_users_own() {
        let l = Lab::new();
        let own = l.dir.path().join("own");
        git(&l.top, &["worktree", "add", "--quiet", "-b", "side", s(&own)]);
        put(&own, "a.txt", "side\n");
        l.put("a.txt", "main\n");
        put(&own, ".env", "K=1");
        let before = (state(&l.top), files(&own, &[]), files(&l.top.join(".git/worktrees/own"), &[]));
        let c = snapshot(s(&own)).unwrap();
        let d = add(s(&own), "t1", "b1", &c).unwrap();
        assert_eq!(read(d.join("a.txt")), "side\n");
        assert_eq!(ready(s(&own), s(&d)), Ok(1));
        assert_eq!(remove(s(&own), "t1", "b1", false), Ok(true));
        assert_eq!((files(&own, &[]), files(&l.top.join(".git/worktrees/own"), &[])), (before.1, before.2));
        same(&l.top, &before.0);
    }

    #[test]
    fn a_file_that_cannot_be_read_is_an_error() {
        use std::os::windows::fs::OpenOptionsExt;
        let l = Lab::new();
        l.put("held.txt", "x\n");
        let f = fs::File::options().read(true).share_mode(0).open(l.top.join("held.txt")).unwrap();
        let e = snapshot(l.t()).unwrap_err();
        assert!(!e.contains("held") && !e.contains(l.t()), "{e}");
        drop(f);
        snapshot(l.t()).unwrap();
        std::thread::sleep(Duration::from_millis(1));
        assert_eq!(fs::read_dir(l.data().join("worktrees/.tmp")).unwrap().count(), 0, "nothing is left behind");
    }

    fn junction(at: &Path, to: &Path) {
        let ok = Command::new("cmd").args(["/d", "/c", "mklink", "/J"]).arg(at).arg(to).output().unwrap().status.success();
        assert!(ok);
    }
}
