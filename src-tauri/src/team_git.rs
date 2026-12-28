//! Git for a team with several builders: a snapshot of the user's project as it is, worktrees that start from it, the merge
//! of the builders' work, and its way into the project.
//!
//! This runs on the user's own repositories, so nothing of theirs ever changes: not their files, index, stash, branches,
//! HEAD, reflog or config. The first exception is `result`, which writes the files the team changed; when one was cut off,
//! the next `result`, `absorb` or `undo`, or `remove` of `m`, clears up what it left there. The other is `mockups_copy`,
//! which adds new files in the project's `mockups` folder and changes none. A snapshot is a commit nothing
//! points to, made through a copy of the index in Nova's own folder; Git's own cleaning removes it once no
//! worktree needs it. A worktree has no branch and lies in
//! `<app data>\worktrees\<team>\<name>`; `<name>.start` beside it holds the commit it began with, `<name>.env` the hashes
//! of the `.env` files Nova copied, and `<name>.making` is there only while it is made. `m` is the one the others are
//! merged in.
//!
//! All of it goes through `git` below, never through Ship's `git::run`. An error is a sentence for the user or an agent:
//! no path, no file name and nothing of what Git said.

use std::cell::RefCell;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::os::windows::fs::{symlink_dir, symlink_file, FileTypeExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use windows::core::HSTRING;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::Storage::FileSystem::{
    FileDispositionInfo, FileDispositionInfoEx, MoveFileExW, ReplaceFileW, SetFileInformationByHandle, DELETE, FILE_DISPOSITION_FLAG_DELETE,
    FILE_DISPOSITION_FLAG_POSIX_SEMANTICS, FILE_DISPOSITION_INFO, FILE_DISPOSITION_INFO_EX, FILE_DISPOSITION_INFO_EX_FLAGS,
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_DELETE_ON_CLOSE, FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_WRITE_DATA,
    MOVE_FILE_FLAGS, REPLACE_FILE_FLAGS,
};

use crate::exec::{self, ExecResult};

/// The worktree the builders' work is merged in.
const MERGE: &str = "m";
/// For calls that only ask.
const SHORT_MS: u64 = 60_000;
/// For calls that read or write the whole project (Git LFS may have to fetch).
const LONG_MS: u64 = 600_000;
/// Lists of files can be long: more than this is an error, never a list cut short.
const CAP: usize = 256 * 1024 * 1024;

/// Variables that would point Git at another repository, index or config (Nova may be started from a Git hook).
pub(crate) const NOT_OURS: &[&str] = &[
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_ATTR_SOURCE", "GIT_CEILING_DIRECTORIES", "GIT_COMMON_DIR", "GIT_CONFIG",
    "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_DIR", "GIT_EXTERNAL_DIFF", "GIT_GLOB_PATHSPECS", "GIT_GRAFT_FILE",
    "GIT_ICASE_PATHSPECS", "GIT_IMPLICIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_INDEX_VERSION", "GIT_INTERNAL_SUPER_PREFIX",
    "GIT_LITERAL_PATHSPECS", "GIT_NAMESPACE", "GIT_NOGLOB_PATHSPECS", "GIT_NO_REPLACE_OBJECTS", "GIT_OBJECT_DIRECTORY",
    "GIT_PREFIX", "GIT_QUARANTINE_PATH", "GIT_REDIRECT_STDERR", "GIT_REDIRECT_STDIN", "GIT_REDIRECT_STDOUT",
    "GIT_REPLACE_REF_BASE", "GIT_SHALLOW_FILE", "GIT_WORK_TREE",
];

/// Hooks the calls below could reach.
const EVENTS: &[&str] = &[
    "post-checkout", "post-index-change", "reference-transaction", "pre-commit", "post-commit", "pre-merge-commit", "post-merge",
    "prepare-commit-msg", "commit-msg",
];

/// What stands in for a merge program of the user's config, which cannot be unset: git's own merge of text. A file it cannot
/// merge (not text) is a clash with the version of `m`, as without a program.
const PLAIN_MERGE: &str = "git merge-file --marker-size=%L -L ours -L base -L theirs %A %O %B; r=$?; test $r -lt 128 || exit 1; exit $r";

const NO_GIT: &str = "Git was not found on this PC. Several builders need it.";
const NOT_TOP: &str = "This folder is not the main folder of a Git project. Several builders need one.";
const NO_COMMIT: &str = "This project has no commit yet. Several builders need at least one.";
const SUBMODULES: &str = "This project has submodules (Git projects inside it). Several builders cannot work with them yet.";
const HALF_DONE: &str = "A merge, a rebase or something like it is not finished in this project. Finish or cancel it first.";
const LOCKED: &str = "Another Git program is working in this project. Try again when it is done.";
const MOVED: &str = "The project changed while Nova was reading it. Try again.";
const UNREADABLE: &str = "Git could not read this project.";
const NOT_READ: &str = "Git could not take in all files of this project. One may be open in another program, or have a name Git cannot use.";
const NO_VERSION: &str = "That version is not in this project.";
const NOT_A_TREE: &str = "That is not a worktree Nova made for this project.";
const STILL_USED: &str = "A program still uses this worktree. Close it and try again.";
const STILL_MADE: &str = "This worktree is still being made. Try again in a moment.";
const DATA_FAILED: &str = "Nova could not write to its own data folder.";

#[cfg(not(test))]
fn data() -> PathBuf {
    crate::e2e::app_data_dir()
}
#[cfg(test)]
thread_local! {
    /// The tests' own data folder, never Nova's.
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
        // `true` would hide the edits of every file it checks out
        "core.ignoreStat=false".into(),
        // line ends are changed as the user set it; only the refusal is off
        "core.safecrlf=false".into(),
        "commit.gpgsign=false".into(),
        "gc.auto=0".into(),
        "maintenance.auto=false".into(),
        // `true` would write to the repository's config
        "worktree.useRelativePaths=false".into(),
        // a merge is the same for every user: no answers kept from other merges, no stash (all worktrees share it), no
        // signature program, no file moved because its folder was
        "rerere.enabled=false".into(),
        "merge.autoStash=false".into(),
        "merge.verifySignatures=false".into(),
        "merge.default=text".into(),
        "merge.conflictStyle=merge".into(),
        "merge.renames=true".into(),
        "merge.directoryRenames=false".into(),
        "submodule.recurse=false".into(),
        // a file `result` deletes is only in the snapshot then: on the disk for sure, also when the power goes. Git's default
        // leaves that out for single objects; `batch` flushes once for many
        "core.fsync=loose-object".into(),
        "core.fsyncMethod=batch".into(),
    ] {
        all.extend(["-c".into(), c]);
    }
    all.extend(args.iter().map(|a| a.to_string()));
    let mut vars = vec![
        ("GIT_TERMINAL_PROMPT", "0"),
        // never write the user's index just to refresh it
        ("GIT_OPTIONAL_LOCKS", "0"),
        ("GIT_AUTHOR_NAME", "Nova"),
        ("GIT_AUTHOR_EMAIL", "nova@nova.invalid"),
        ("GIT_COMMITTER_NAME", "Nova"),
        ("GIT_COMMITTER_EMAIL", "nova@nova.invalid"),
        // `ok` reads git's reasons in English. Not plain `C`: the user's own filters would lose UTF-8
        ("LC_ALL", "C.UTF-8"),
        ("LANGUAGE", "en"),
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
        return Err("This project has too many files for Nova to list.".into());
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
    /// Turns off the hooks its config names, which `core.hooksPath` does not (Git 2.54 and later), and its merge programs.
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
        let named = git(top, &["config", "--name-only", "-z", "--get-regexp", r"^(hook\..*\.(command|event)|merge\..*\.driver)$"], &[], SHORT_MS)?;
        let named = if named.code == Some(1) { String::new() } else { ok(named, UNREADABLE)? };
        let mut off: BTreeSet<&str> = named.split('\0').filter_map(|k| k.strip_prefix("hook.")?.rsplit_once('.')).map(|(n, _)| n).collect();
        off.extend(EVENTS);
        let mut set: Vec<(String, &str)> = off.iter().map(|n| (format!("hook.{n}.enabled"), "false")).collect();
        set.extend(named.split('\0').filter(|k| k.starts_with("merge.")).map(|k| (k.to_string(), PLAIN_MERGE)));
        let mut quiet = vec![("GIT_CONFIG_COUNT".into(), set.len().to_string())];
        for (i, (k, v)) in set.into_iter().enumerate() {
            quiet.push((format!("GIT_CONFIG_KEY_{i}"), k));
            quiet.push((format!("GIT_CONFIG_VALUE_{i}"), v.into()));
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

    fn is_novas(&self) -> bool {
        real(Path::new(&self.top)).starts_with(&format!("{}/", real(&root())))
    }

    /// Git projects inside this one that are not part of it: Git names only their folder (`folder/`). Their files cannot
    /// come along, and `add` fails on one without a commit.
    fn inner(&self, env: &[(&str, &str)]) -> Result<Vec<String>, String> {
        let new = ok(self.git(&["ls-files", "-o", "--exclude-standard", "-z"], env, LONG_MS)?, UNREADABLE)?;
        Ok(new.split('\0').filter(|p| p.ends_with('/')).map(String::from).collect())
    }

    /// Takes the marks that hide a file's edits from git (`assume-unchanged`, `skip-worktree`) off the copied index. A
    /// file that is not on disk keeps its mark: a sparse checkout left it out, and it is not deleted. A known limit: a
    /// `skip-worktree` file the user deleted themselves looks the same, so the snapshot still has it, as it was committed
    /// (raw, also when it breaks its own rules).
    fn show_hidden(&self, env: &[(&str, &str)]) -> Result<(), String> {
        let all = ok(self.git(&["ls-files", "-v", "-z"], env, LONG_MS)?, UNREADABLE)?;
        // `h file` is assume-unchanged, `S file` skip-worktree, `s file` both
        let marked: Vec<(char, &str)> = all
            .split('\0')
            .filter_map(|l| Some((l.chars().next()?, l.get(2..)?)))
            .filter(|(c, p)| (c.is_ascii_lowercase() || *c == 'S') && Path::new(&self.top).join(p).symlink_metadata().is_ok())
            .collect();
        // git does only the first when one call asks for both
        for (off, has) in [("--no-assume-unchanged", (|c| c.is_ascii_lowercase()) as fn(char) -> bool), ("--no-skip-worktree", |c| matches!(c, 's' | 'S'))] {
            let mut left = marked.iter().filter(|(c, _)| has(*c)).map(|(_, p)| *p).peekable();
            while left.peek().is_some() {
                // Windows takes a command line of 32,767 characters
                let (mut args, mut len) = (vec!["update-index", off, "--"], 0);
                while let Some(p) = left.next_if(|p| len == 0 || len + p.len() < 20_000) {
                    len += p.len() + 3;
                    args.push(p);
                }
                ok(self.git(&args, env, LONG_MS)?, UNREADABLE)?;
            }
        }
        Ok(())
    }

    /// Whether files have rules that change them on the way in or out (`text`, `eol`, a filter). Files committed before
    /// such a rule do not agree with it: git leaves them alone here, and would call them changed in a fresh worktree.
    fn has_rules(&self, env: &[(&str, &str)]) -> Result<bool, String> {
        let line_ends = [":(attr:text)", ":(attr:text=input)", ":(attr:crlf)", ":(attr:crlf=input)", ":(attr:ident)"];
        // `eol` makes a file text, also beside a `text` value git does not know. `text=auto` is no such rule: git keeps what
        // was committed
        let eol = [":(attr:eol=lf)", ":(attr:eol=crlf)", ":(exclude,attr:text=auto)", ":(exclude,attr:-text)"];
        let filters = [".", ":(exclude,attr:!filter !working-tree-encoding)"];
        for paths in [&line_ends[..], &eol, &filters] {
            let mut ask = vec!["ls-files", "-z", "--"];
            ask.extend(paths);
            if !ok(self.git(&ask, env, LONG_MS)?, UNREADABLE)?.is_empty() {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The `.env` and `.env.*` files Git ignores, outside ignored folders.
    fn env_files(&self) -> Result<Vec<String>, String> {
        let ask = [
            "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching", "--no-renames", "--ignore-submodules=all",
            "--", ":(glob,icase)**/.env", ":(glob,icase)**/.env.*",
        ];
        let said = ok(self.git(&ask, &[], LONG_MS)?, UNREADABLE)?;
        // a folder ends with a slash
        let is_env = |p: &&str| {
            let name = p.rsplit('/').next().unwrap_or("").to_lowercase();
            name == ".env" || name.starts_with(".env.")
        };
        Ok(said.split('\0').filter_map(|l| l.strip_prefix("!! ")).filter(is_env).map(String::from).collect())
    }

    /// Whether every ignored `.env` file here is as Nova copied it.
    fn env_as_copied(&self) -> Result<bool, String> {
        let top = Path::new(&self.top);
        let had = copied(top);
        Ok(self.env_files()?.iter().all(|p| !is_link(&top.join(p)) && fs::read(top.join(p)).is_ok_and(|b| had.get(p) == Some(&hash(&b)))))
    }

    /// Whether `dir`, which is no worktree any more, is what is left of one Nova made for this repository: it began with a
    /// commit of this one, and has no `.git`, or one that leads to a worktree git has forgotten.
    fn is_left_over(&self, dir: &Path, start: &str) -> bool {
        let known = valid_commit(start).is_ok()
            && self.line(&["rev-parse", "--verify", "--quiet", &format!("{start}^{{commit}}")], &[], NO_VERSION).is_ok();
        let at = dir.join(".git");
        known
            && match at.symlink_metadata() {
                Err(e) => e.kind() == io::ErrorKind::NotFound,
                Ok(m) => m.is_file() && fs::read_to_string(&at).is_ok_and(|t| {
                    let to = PathBuf::from(t.trim_start_matches("gitdir:").trim());
                    to.is_absolute() && !to.exists() && real(&to).starts_with(&format!("{}/worktrees/", real(&self.common)))
                }),
            }
    }

    /// A copy of the index in Nova's own folder, that shows every edit. Without an index, one of the commit `head`.
    fn index(&self, tmp: &Tmp, head: &str) -> Result<PathBuf, String> {
        let index = tmp.0.join("index");
        let env = [("GIT_INDEX_FILE", &*index.to_string_lossy())];
        if !copy_index(&self.own.join("index"), &index).map_err(|_| UNREADABLE)? {
            ok(self.git(&["read-tree", head], &env, LONG_MS)?, UNREADABLE)?;
        }
        self.show_hidden(&env)?;
        Ok(index)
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
        let index = self.index(&tmp, head)?;
        let env = [("GIT_INDEX_FILE", &*index.to_string_lossy())];
        let inner = self.inner(&env)?;
        // a worktree of Nova's comes from a snapshot that already agrees with its rules
        if !self.is_novas() && self.has_rules(&env)? {
            by_bytes(&index)?;
        }
        // `--sparse`: also files outside the part of a project the user has on disk; what is not on disk stays as it is
        let mut add = vec!["add", "-A", "--sparse"];
        let list = tmp.0.join("paths");
        let from = format!("--pathspec-from-file={}", list.to_string_lossy());
        // what `result` has beside the files it writes is nobody's work. In a worktree it would be: Nova puts none there
        let own = if self.is_novas() { String::new() } else { format!(":(exclude,glob){}\0", nova_files()) };
        if !inner.is_empty() || !own.is_empty() {
            let text: String = inner.iter().map(|p| format!(":(exclude,literal){}\0", p.trim_end_matches('/'))).chain([own]).collect();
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
            self.line(&["commit-tree", &tree, "-p", head, "-m", "Nova: the project as it is"], &times, UNREADABLE)?
        };
        // another Git program was at work meanwhile: this may be half of what it did
        if self.is_locked() || self.line(&["rev-parse", "--verify", "HEAD^{commit}"], &[], MOVED)? != head {
            return Err(MOVED.into());
        }
        Ok(Snap { commit, inner })
    }

    /// The main folder of the project: git names it first.
    fn main(&self) -> Result<String, String> {
        let said = ok(self.git(&["worktree", "list", "--porcelain", "-z"], &[], SHORT_MS)?, UNREADABLE)?;
        said.split('\0').next().and_then(|l| l.strip_prefix("worktree ")).map(String::from).ok_or_else(|| UNREADABLE.into())
    }

    /// All worktrees git knows of this repository.
    fn trees(&self) -> Result<Vec<Tree>, String> {
        let said = ok(self.git(&["worktree", "list", "--porcelain", "-z"], &[], SHORT_MS)?, UNREADABLE)?;
        Ok(said
            .split("\0\0")
            .filter_map(|e| {
                let get = |k: &str| e.split('\0').find_map(|l| l.strip_prefix(k));
                Some(Tree { path: real(Path::new(get("worktree ")?)), head: get("HEAD ").unwrap_or("").into(), lock: get("locked").map(|l| l.trim().into()) })
            })
            .collect())
    }

    fn tree(&self, dir: &Path) -> Result<Option<Tree>, String> {
        let at = real(dir);
        Ok(self.trees()?.into_iter().find(|t| t.path == at))
    }

    /// The worktree in `dir`: its own `.git` must still lead to this repository, and what it leads to must lead back. An
    /// agent may have put the `.git` of another worktree there, the user's own: all that is done here would be done to that.
    fn worktree(&self, dir: &Path) -> Result<Repo, String> {
        let d = Repo::open(&dir.to_string_lossy()).map_err(|_| NOT_A_TREE)?;
        let ours = real(&d.common) == real(&self.common) && real(&d.own) != real(&d.common);
        let back = d.own.join(fs::read_to_string(d.own.join("gitdir")).map_err(|_| NOT_A_TREE)?.trim());
        let back = back.file_name().is_some_and(|n| n == ".git") && back.parent().is_some_and(|b| real(b) == real(dir));
        if ours && back && !is_link(&dir.join(".git")) && self.tree(dir)?.is_some() { Ok(d) } else { Err(NOT_A_TREE.into()) }
    }

    /// The snapshot of a worktree that can go or be used again, because `safe` says that of it. `None` also when Nova cannot
    /// tell.
    fn nothing_to_lose(&self, safe: impl Fn(&str) -> bool) -> Option<String> {
        self.fit().ok()?;
        if !self.env_as_copied().unwrap_or(false) {
            return None;
        }
        // the whole of it, also what the agent put into a commit of its own; last, so nothing is written after it
        let s = self.snap().ok()?;
        (s.inner.is_empty() && safe(&s.commit)).then_some(s.commit)
    }

    /// The links on the way to these files, each the first one on its way. Git writes and deletes through a junction as if it
    /// were a folder, so where an agent made one it would reach the files behind it, which may be the user's own.
    fn links<'a>(&self, paths: impl Iterator<Item = &'a str>) -> Vec<PathBuf> {
        let top = Path::new(&self.top);
        let (mut seen, mut links) = (BTreeMap::new(), BTreeSet::new());
        for p in paths.map(|p| p.trim_end_matches('/')).filter(|p| !p.is_empty()) {
            for a in p.match_indices('/').map(|(i, _)| &p[..i]).chain([p]) {
                if *seen.entry(a).or_insert_with(|| is_link(&top.join(a))) {
                    links.insert(top.join(a));
                    break;
                }
            }
        }
        links.into_iter().collect()
    }

    /// Gives a worktree of Nova's the files of `commit`. Its HEAD must be off any branch.
    fn reset(&self, commit: &str) -> Result<(), String> {
        let had = ok(self.git(&["ls-files", "-z"], &[], LONG_MS)?, UNREADABLE)?;
        let new = ok(self.git(&["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit], &[], LONG_MS)?, UNREADABLE)?;
        unlink(&self.links(had.split('\0').chain(new.split('\0'))))?;
        ok(self.git(&["reset", "--hard", "--quiet", commit], &[], LONG_MS)?, STILL_USED)?;
        let new: BTreeSet<String> = new.split('\0').map(str::to_lowercase).collect();
        if self.are_gone(had.split('\0').filter(|p| !p.is_empty() && !new.contains(&p.to_lowercase()))) { Ok(()) } else { Err(STILL_USED.into()) }
    }

    /// Whether none of these files is there any more. Git only warns when it cannot delete one that is open in a program.
    fn are_gone<'a>(&self, mut files: impl Iterator<Item = &'a str>) -> bool {
        !files.any(|p| Path::new(&self.top).join(p).symlink_metadata().is_ok_and(|m| m.is_symlink() || !m.is_dir()))
    }

    /// Deletes the files of a worktree of Nova's that Git neither has nor ignores. `inner`: also git projects an agent made
    /// in it.
    fn clean(&self, inner: bool) -> Result<(), String> {
        let new = ok(self.git(&["ls-files", "-o", "--exclude-standard", "-z"], &[], LONG_MS)?, UNREADABLE)?;
        // links first and by themselves, so nothing deletes through one
        unlink(&self.links(new.split('\0')))?;
        for p in new.split('\0').filter(|p| inner && p.ends_with('/')) {
            let at = Path::new(&self.top).join(p.trim_end_matches('/'));
            if at.symlink_metadata().is_ok() {
                unlink(&look(&at)?)?;
            }
        }
        // twice the `f`: also a folder with a `.git` of its own
        let how = if inner { "-ffd" } else { "-fd" };
        ok(self.git(&["clean", "--quiet", how], &[], LONG_MS)?, STILL_USED).map(|_| ())
    }

    /// Whether `commit` is in the team's merge worktree to stay: as a commit, or as the same files. Not while that is half
    /// way, as only `undo` can follow then, and it may take the work out; and with a clash that is not settled only what was
    /// there before it, though an agent may have committed the merge.
    fn merged(&self, team: &str, commit: &str) -> Result<bool, String> {
        let m = place(team, MERGE)?;
        if !m.is_dir() || is_half(&m) {
            return Ok(false);
        }
        self.worktree(&m)?;
        let Some(t) = self.tree(&m)? else { return Ok(false) };
        let head = if clash_file(&m).exists() { good_head(&m)? } else { t.head };
        if self.git(&["merge-base", "--is-ancestor", commit, &head], &[], SHORT_MS)?.code == Some(0) {
            return Ok(true);
        }
        let files = |c: &str| self.line(&["rev-parse", "--verify", &format!("{c}^{{tree}}")], &[], UNREADABLE);
        Ok(files(commit)? == files(&head)?)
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
    /// The reason it is locked for, which may be empty.
    lock: Option<String>,
}

/// A folder of Nova's own for the copy of an index; gone when dropped.
struct Tmp(PathBuf);

impl Tmp {
    fn new() -> io::Result<Tmp> {
        static N: AtomicU64 = AtomicU64::new(0);
        let at = root().join(".tmp");
        // what is deleted below would be the user's
        if is_link(&root()) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        if is_link(&at) {
            fs::remove_dir(&at).or_else(|_| fs::remove_file(&at))?;
        }
        fs::create_dir_all(&at)?;
        // what a crash left
        for e in fs::read_dir(&at)?.flatten() {
            if e.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|d| d.as_secs() > 86_400)) {
                let _ = fs::remove_dir_all(e.path());
            }
        }
        loop {
            let p = at.join(format!("{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
            match fs::create_dir(&p) {
                // left by an earlier Nova that had the same number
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

/// Makes a copy of the index older than every file: `add` then compares them all by their bytes, not only those git thinks
/// were touched.
fn by_bytes(index: &Path) -> Result<(), String> {
    let old = SystemTime::UNIX_EPOCH + Duration::from_secs(1);
    File::options().write(true).open(index).and_then(|f| f.set_modified(old)).map_err(|_| DATA_FAILED.into())
}

/// The names `beside` and `Names::aside` give, for git.
fn nova_files() -> String {
    format!("**/.nova-{}.*", "[0-9a-f]".repeat(16))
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

/// A name Windows keeps for a device, also with an ending.
fn is_device(name: &str) -> bool {
    let x = name.split('.').next().unwrap_or("").trim_end().to_lowercase();
    let port = x.strip_prefix("com").or(x.strip_prefix("lpt")).is_some_and(|n| n.chars().count() == 1 && n.chars().all(|c| c.is_ascii_digit() || "\u{b9}\u{b2}\u{b3}".contains(c)));
    port || matches!(x.as_str(), "con" | "prn" | "aux" | "nul" | "conin$" | "conout$")
}

/// Where a worktree lies. The one place where a team and a name become a path.
fn place(team: &str, name: &str) -> Result<PathBuf, String> {
    for x in [team, name] {
        if is_device(x) || !(1..=8).contains(&x.len()) || !x.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) {
            return Err("A team and a worktree need a name of 1 to 8 small letters and digits.".into());
        }
    }
    let dir = root().join(team).join(name);
    if dir.ancestors().take(3).any(is_link) {
        return Err(NOT_A_TREE.into());
    }
    Ok(dir)
}

/// A file beside a worktree that is there, and held, only while Nova makes it; Windows removes it also when Nova ends.
fn making(dir: &Path) -> io::Result<File> {
    hold_open(&dir.with_extension("making"))
}

/// A file only this handle can open, and that is gone with it.
fn hold_open(at: &Path) -> io::Result<File> {
    File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .access_mode(FILE_WRITE_DATA.0 | DELETE.0)
        .share_mode(0)
        // never the file a link leads to: that one would go
        .custom_flags(FILE_FLAG_DELETE_ON_CLOSE.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(at)
}

fn is_making(dir: &Path) -> bool {
    is_held(&dir.with_extension("making"))
}

/// Whether somebody has `file` from `hold_open`.
fn is_held(file: &Path) -> bool {
    match File::options().access_mode(DELETE.0).open(file) {
        // the PC went off meanwhile: nobody holds it
        Ok(_) => fs::remove_file(file).is_err(),
        Err(e) => e.kind() != io::ErrorKind::NotFound,
    }
}

/// Held while a call changes a team's worktrees: other calls in this Nova wait, another Nova gets an error.
struct Lock {
    team: PathBuf,
    file: Option<File>,
}

/// The teams a call of this Nova works on.
static BUSY: (Mutex<BTreeSet<PathBuf>>, Condvar) = (Mutex::new(BTreeSet::new()), Condvar::new());

/// The teams that are at work in this Nova, each with its file (`claim`).
static OURS: Mutex<BTreeMap<PathBuf, File>> = Mutex::new(BTreeMap::new());

const OTHER_NOVA: &str = "Another Nova works on this team. Try again when it is done.";

fn claim_file(team: &str) -> Result<PathBuf, String> {
    Ok(place(team, MERGE)?.with_file_name("").with_extension("run"))
}

/// Says that `team` is at work in this Nova, until `unclaim` or until Nova ends, however it ends: the file beside the team's
/// folder is held as in `lock`. `false`: it is at work in another Nova, and then no call that takes the lock does anything.
pub fn claim(team: &str) -> Result<bool, String> {
    let at = claim_file(team)?;
    fs::create_dir_all(root()).map_err(|_| DATA_FAILED)?;
    let mut ours = OURS.lock().unwrap_or_else(PoisonError::into_inner);
    if ours.contains_key(&at) {
        return Ok(true);
    }
    // another Nova that only looks (`is_held`) has it open for a moment
    for n in 0..5 {
        match hold_open(&at) {
            Ok(f) => {
                ours.insert(at, f);
                return Ok(true);
            }
            Err(e) if !matches!(e.raw_os_error(), Some(5 | 32)) => return Err(DATA_FAILED.into()),
            Err(_) if n < 4 => std::thread::sleep(Duration::from_millis(60)),
            Err(_) => {}
        }
    }
    Ok(false)
}

/// The team is over in this Nova.
pub fn unclaim(team: &str) {
    if let Ok(at) = claim_file(team) {
        OURS.lock().unwrap_or_else(PoisonError::into_inner).remove(&at);
    }
}

/// Whether the team is at work in another Nova.
fn is_elsewhere(team: &str) -> bool {
    let Ok(at) = claim_file(team) else { return false };
    // held meanwhile, or a `claim` of this Nova could come between the two
    let ours = OURS.lock().unwrap_or_else(PoisonError::into_inner);
    !ours.contains_key(&at) && is_held(&at)
}

/// The file is beside the team's folder, and held: Windows removes it when Nova ends, however it ends. One that another
/// Nova holds cannot be opened, so it is never removed.
fn lock(team: &str) -> Result<Lock, String> {
    let at = place(team, MERGE)?.with_file_name("").with_extension("lock");
    if is_elsewhere(team) {
        return Err(OTHER_NOVA.into());
    }
    fs::create_dir_all(root()).map_err(|_| DATA_FAILED)?;
    let busy = BUSY.0.lock().unwrap_or_else(PoisonError::into_inner);
    let mut busy = BUSY.1.wait_while(busy, |b| b.contains(&at)).unwrap_or_else(PoisonError::into_inner);
    busy.insert(at.clone());
    drop(busy);
    // from here on dropping it lets the next one in
    let mut l = Lock { team: at, file: None };
    let mut tries = 0;
    l.file = loop {
        match hold_open(&l.team) {
            Ok(f) => break Some(f),
            // held, or about to go
            Err(e) if !matches!(e.raw_os_error(), Some(5 | 32)) => return Err(DATA_FAILED.into()),
            Err(_) if tries == 5 => return Err(OTHER_NOVA.into()),
            Err(_) => std::thread::sleep(Duration::from_millis(60)),
        }
        tries += 1;
    };
    Ok(l)
}

impl Drop for Lock {
    fn drop(&mut self) {
        // the file first: the next one opens it
        self.file = None;
        BUSY.0.lock().unwrap_or_else(PoisonError::into_inner).remove(&self.team);
        BUSY.1.notify_all();
    }
}

fn hash(b: &[u8]) -> String {
    Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect()
}

/// The `.env` files Nova copied into a worktree, with the hash of each as it was then.
fn copied(dir: &Path) -> BTreeMap<String, String> {
    fs::read(env_file(dir)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn env_file(dir: &Path) -> PathBuf {
    dir.with_extension("env")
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

/// What the start window shows about a project several builders can work in.
#[derive(Debug, PartialEq, Serialize)]
pub struct Fit {
    /// Git projects inside this one that are not part of it: the worktrees do not have them.
    pub inner: usize,
}

/// Whether a file the project has is in the builders' copies too: they have all but what Git ignores.
pub fn in_copies(top: &str, file: &str) -> bool {
    !matches!(git(top, &["check-ignore", "-q", "--", file], &[], SHORT_MS), Ok(r) if r.code == Some(0))
}

/// Whether several builders can work in the project at `top`; the text says why not (the start window shows it).
pub fn can(top: &str) -> Result<Fit, String> {
    let g = fit_repo(top)?;
    // as `inner`, with the files that are in the project too. One list for both: git walks the folders once
    let all = ok(g.git(&["ls-files", "-c", "-o", "--exclude-standard", "--deduplicate", "-z"], &[], LONG_MS)?, UNREADABLE)?;
    let (inner, files): (Vec<&str>, Vec<&str>) = all.split('\0').filter(|p| !p.is_empty()).partition(|p| p.ends_with('/'));
    // no merge could ever put these into the project (`no_twins`)
    if has_twins(&files) { Err(TWINS.into()) } else { Ok(Fit { inner: inner.len() }) }
}

/// Whether Windows cannot have all of these files, because names differ only in capital letters. A folder in two spellings
/// is one folder, and no harm.
fn has_twins(files: &[&str]) -> bool {
    let low: Vec<String> = files.iter().map(|p| p.to_lowercase()).collect();
    let mut names: HashSet<&str> = HashSet::with_capacity(low.len());
    if !low.iter().all(|p| names.insert(p)) {
        return true;
    }
    // a file with the name of a folder; the list is sorted, so a folder's files are mostly together
    let mut last = "";
    low.iter().filter_map(|p| p.rfind('/').map(|i| &p[..i])).any(|dir| {
        let new = dir != last;
        last = dir;
        new && (names.contains(dir) || dir.match_indices('/').any(|(i, _)| names.contains(&dir[..i])))
    })
}

/// A commit of the project as it is on disk, with what is not committed, and without what Git ignores. Nothing points to
/// it, and the same files always give the same commit. Without a change it is the project's own last commit, with one
/// exception: committed files that break their own rules (`.gitattributes`) are in it as the rules want them, so it is
/// another commit although nothing was changed. Never take "the same as HEAD" for "nothing changed".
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
    // `forget` below would drop the only note of what a `result` has still to repair or to tell
    let _lock = if name == MERGE { Some(lock(team)?) } else { None };
    if name == MERGE && [writing_file(&dir), before_file(&dir), kept_file(&dir)].iter().any(|f| f.exists()) {
        return Err("There is still something of an earlier result of this team. Remove the team's merge folder first.".into());
    }
    fs::create_dir_all(dir.parent().unwrap_or(&dir)).map_err(|_| DATA_FAILED)?;
    let held = making(&dir).map_err(|_| STILL_MADE)?;
    // the empty folder is ours from here on: of two calls with one name, one stops here
    fs::create_dir(&dir).map_err(|e| if e.kind() == io::ErrorKind::AlreadyExists { TAKEN } else { DATA_FAILED })?;
    // of an earlier worktree with this name; nobody has one now
    forget(&dir);
    let path = dir.to_string_lossy();
    let made = g
        .git(&["worktree", "add", "--detach", "--quiet", &path, commit], &[], LONG_MS)
        .and_then(|r| ok(r, "Git could not make the worktree."))
        .and_then(|_| save(&start_file(&dir), commit));
    if let Err(e) = made {
        // what a stopped git left of it: nobody has worked there yet
        if g.tree(&dir).is_ok_and(|t| t.is_some()) {
            let _ = look(&dir).and_then(|l| unlink(&l)).and_then(|()| g.git(&["worktree", "remove", "--force", "--force", &path], &[], LONG_MS));
        }
        let _ = fs::remove_dir(&dir);
        drop(held);
        tidy(&dir);
        return Err(e);
    }
    Ok(dir)
}

/// `dir`, when it is a folder where Nova puts a worktree.
fn own_tree(dir: &str) -> Result<PathBuf, String> {
    let dir = Path::new(dir);
    let word = |p: Option<&Path>| p.and_then(|p| p.file_name()).and_then(|n| n.to_str()).unwrap_or("").to_string();
    let at = place(&word(dir.parent()), &word(Some(dir))).map_err(|_| NOT_A_TREE)?;
    if real(&at) == real(dir) { Ok(at) } else { Err(NOT_A_TREE.into()) }
}

/// Copies the project's `.env` and `.env.*` files that Git ignores into the worktree `dir`, and says how many. Never
/// through a link, never out of an ignored folder (`node_modules`), and never over a file that is there.
pub fn ready(top: &str, dir: &str) -> Result<usize, String> {
    let g = Repo::open(top)?;
    let at = own_tree(dir)?;
    let d = g.worktree(&at)?;
    let found = g.env_files()?;
    let mut had = copied(&at);
    let mut n = 0;
    let mut copy = |some: &[String]| -> Result<(), String> {
        // one the worktree does not ignore would end up in a commit
        let mut ask = vec!["check-ignore", "--"];
        ask.extend(some.iter().map(String::as_str));
        let r = d.git(&ask, &[], SHORT_MS)?;
        let there = if r.code == Some(1) { String::new() } else { ok(r, UNREADABLE)? };
        for p in some.iter().filter(|p| there.lines().any(|l| l == *p)) {
            if let Some(h) = copy_new(Path::new(top), &at, p).map_err(|_| "Nova could not copy the project's .env files.")? {
                had.insert(p.clone(), h);
                n += 1;
            }
        }
        Ok(())
    };
    let done = found.chunks(50).try_for_each(&mut copy);
    // also after an error, for those that were copied. Without it `remove` takes them for the agent's work, and asks
    if n > 0 {
        let _ = save(&env_file(&at), &json!(had).to_string());
    }
    done.map(|()| n)
}

/// Copies `name` from one folder to the same place in another and gives its hash; `None` when a link is in the way or it is
/// there already.
fn copy_new(from: &Path, to: &Path, name: &str) -> io::Result<Option<String>> {
    let name = Path::new(name);
    let linked = |top: &Path| name.ancestors().filter(|a| !a.as_os_str().is_empty()).any(|a| is_link(&top.join(a)));
    if !name.components().all(|c| matches!(c, Component::Normal(_))) || linked(from) || linked(to) {
        return Ok(None);
    }
    let target = to.join(name);
    let bytes = fs::read(from.join(name))?;
    fs::create_dir_all(target.parent().unwrap_or(to))?;
    let mut copy = match File::create_new(&target) {
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Ok(None),
        c => c?,
    };
    if let Err(e) = copy.write_all(&bytes) {
        drop(copy);
        let _ = fs::remove_file(&target);
        return Err(e);
    }
    Ok(Some(hash(&bytes)))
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

/// A worktree in Nova's data.
#[derive(Debug, PartialEq, Serialize)]
pub struct Left {
    pub team: String,
    pub name: String,
    pub dir: String,
    /// The main folder of its project; empty when it leads to none any more.
    pub top: String,
    /// Its team is at work in another Nova (`claim`).
    pub busy: bool,
}

/// Every worktree Nova made and that is still there, of all teams. Nothing else that lies there, no link, and none that is
/// just being made. Changes nothing.
pub fn left() -> Vec<Left> {
    let names = |dir: &Path| -> Vec<String> {
        let all = if is_link(dir) { None } else { fs::read_dir(dir).ok() };
        let mut l: Vec<String> = all.into_iter().flatten().filter_map(|e| e.ok()?.file_name().into_string().ok()).collect();
        l.sort();
        l
    };
    let mut all = Vec::new();
    for team in names(&root()) {
        let busy = is_elsewhere(&team);
        for name in names(&root().join(&team)) {
            let Ok(dir) = place(&team, &name) else { continue };
            // an empty one: Nova ended before git began, or right after it was done
            if is_making(&dir) || names(&dir).is_empty() {
                continue;
            }
            let dir = dir.to_string_lossy().into_owned();
            all.push(Left { team: team.clone(), busy, name, top: Repo::open(&dir).and_then(|d| d.main()).unwrap_or_default(), dir });
        }
    }
    all
}

/// Where the merge worktree is.
#[derive(Debug, PartialEq, Serialize)]
pub struct At {
    pub head: String,
    /// The commit it began with; empty when that is not known.
    pub start: String,
    /// Nothing there is half done: no clash, no merge or result that was cut off, no loose file, and the head Nova left.
    pub clean: bool,
    /// Whether the commit that was asked about is in it.
    pub has: bool,
    /// Whether the project has all of it (`is_put`).
    pub put: bool,
    /// Whether a result began to write: the project has at least a part of the team's work, or may have.
    pub begun: bool,
}

/// Where `m` is, for a Nova that was started again: what it remembers can be older than what was done. `commit` may be empty.
/// Changes nothing.
pub fn merged_at(top: &str, team: &str, commit: &str) -> Result<At, String> {
    if !commit.is_empty() {
        valid_commit(commit)?;
    }
    let dir = place(team, MERGE)?;
    let g = Repo::open(top)?;
    let _lock = lock(team)?;
    if is_making(&dir) {
        return Err(STILL_MADE.into());
    }
    if !dir.is_dir() {
        return Err("This team has no merge folder.".into());
    }
    let m = g.worktree(&dir)?;
    let head = m.line(&["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], &[], NOT_AS_LEFT)?;
    let start = fs::read_to_string(start_file(&dir)).ok().filter(|c| valid_commit(c).is_ok()).unwrap_or_default();
    let left = fs::read_to_string(head_file(&dir)).unwrap_or_else(|_| start.clone());
    let open = [half_file(&dir), clash_file(&dir), writing_file(&dir)].iter().any(|f| f.symlink_metadata().is_ok())
        || ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD", "index.lock"].iter().any(|x| m.own.join(x).exists());
    let ask = ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all"];
    let clean = !open && left == head && ok(m.git(&ask, &[], LONG_MS)?, UNREADABLE)?.is_empty();
    // a version that is not there at all is not in it either
    let has = !commit.is_empty() && m.git(&["merge-base", "--is-ancestor", commit, &head], &[], SHORT_MS)?.code == Some(0);
    let begun = [before_file(&dir), part_file(&dir), writing_file(&dir)].iter().any(|f| f.exists());
    Ok(At { put: is_put(&dir, &head), head, start, clean, has, begun })
}

/// Removes a worktree. `false`, and nothing is deleted, when it holds work that is not merged and `force` is off; also
/// when Nova cannot tell. An ignored `.env` file that is new or not as Nova copied it is such work. Other files Git
/// ignores (build output, installed packages) are not: they go with the worktree. The work in the merge worktree itself is
/// safe once the project has all of it (`is_put`).
///
/// Before `m` goes, a `result` that was cut off is cleared up in the project: a file may be missing there, and only what is
/// beside `m` knows it.
pub fn remove(top: &str, team: &str, name: &str, force: bool) -> Result<Removed, String> {
    let dir = place(team, name)?;
    let g = Repo::open(top)?;
    let _lock = lock(team)?;
    if is_making(&dir) {
        return Err(STILL_MADE.into());
    }
    let (mut kept, mut before) = (vec![], None);
    if name == MERGE {
        g.clear(&dir)?;
        // read before they go with `m`
        kept = g.kept(&dir)?;
        before = fs::read_to_string(before_file(&dir)).ok().filter(|c| valid_commit(c).is_ok());
    }
    Ok(Removed { gone: g.remove(&dir, team, name, force)?, kept, before })
}

/// What `remove` did, and what goes out of Nova's hands with `m`.
#[derive(Debug, PartialEq, Serialize)]
pub struct Removed {
    /// `false`: the worktree holds work that is not merged, and is still there.
    pub gone: bool,
    /// As in `Outcome`.
    pub kept: Vec<Kept>,
    /// The project before the last result. Nothing holds that commit once `m` is gone: Git's own cleaning may take it.
    pub before: Option<String>,
}

impl Repo {
    /// The worktree itself: whether it is gone.
    fn remove(&self, dir: &Path, team: &str, name: &str, force: bool) -> Result<bool, String> {
        let known = self.tree(dir)?;
        let there = !dir.symlink_metadata().is_err_and(|e| e.kind() == io::ErrorKind::NotFound);
        let start = fs::read_to_string(start_file(dir)).unwrap_or_default();
        let Some(known) = known else {
            // an empty one: Nova ended before git began
            if !there || fs::remove_dir(dir).is_ok() {
                tidy(dir);
                return Ok(true);
            }
            // git stopped half way in an earlier `remove`
            if !self.is_left_over(dir, &start) {
                return Err(NOT_A_TREE.into());
            }
            if !force {
                return Ok(false);
            }
            unlink(&look(dir)?)?;
            fs::remove_dir_all(dir).map_err(|_| STILL_USED)?;
            tidy(dir);
            return Ok(true);
        };
        // Nova ended while git made it: git's own lock is still there, and nobody was ever told of it
        let cut_off = start.is_empty() && known.lock.as_deref() == Some("initializing");
        if known.lock.is_some() && !cut_off {
            return Err("This worktree is locked in Git, so Nova leaves it.".into());
        }
        let safe = |commit: &str| {
            if !start.is_empty() && commit == start {
                return true;
            }
            if name == MERGE { is_put(dir, commit) } else { self.merged(team, commit).unwrap_or(false) }
        };
        if there {
            let links = look(dir)?;
            let tree = self.worktree(dir);
            if !force && !cut_off {
                let Ok(d) = &tree else { return Ok(false) };
                if d.nothing_to_lose(safe).is_none() {
                    return Ok(false);
                }
            }
            if let Err(e) = tree {
                // its `.git` is gone, so git would refuse; the list says it is this repository's
                if !cut_off && !self.is_left_over(dir, &start) {
                    return Err(e);
                }
                unlink(&links)?;
                fs::remove_dir_all(dir).map_err(|_| STILL_USED)?;
            } else {
                unlink(&links)?;
            }
        } else if !force && !cut_off && !safe(&known.head) {
            return Ok(false);
        }
        // git checks once more that it is a worktree, and never takes the project's own folder
        let path = dir.to_string_lossy();
        let mut ask = vec!["worktree", "remove", "--force"];
        if cut_off {
            ask.push("--force");
        }
        ask.push(&path);
        ok(self.git(&ask, &[], LONG_MS)?, "Git could not remove all of this worktree. A program may still use a file there.")?;
        if dir.symlink_metadata().is_ok() {
            return Err("Some of this worktree is still there. A program may still use a file in it.".into());
        }
        tidy(dir);
        Ok(true)
    }
}

/// The links in a worktree that is about to go. An error when a program still uses a file or folder there: git would stop
/// half way. Changes nothing.
fn look(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut links = Vec::new();
    let mut todo = vec![dir.to_path_buf()];
    while let Some(p) = todo.pop() {
        let m = fs::symlink_metadata(&p).map_err(|_| STILL_USED)?;
        // asks for the right to change it (the item itself, not where it leads), and does nothing with it
        let may = |access: u32| {
            File::options().access_mode(access).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0).open(&p).map(|_| ())
        };
        let free = if m.is_file() {
            // a program that runs can be opened to delete it, but not to write; a read-only file never to write
            may(DELETE.0 | FILE_WRITE_DATA.0).or_else(|e| if e.kind() == io::ErrorKind::PermissionDenied { may(DELETE.0) } else { Err(e) })
        } else {
            may(DELETE.0)
        };
        free.map_err(|_| STILL_USED)?;
        if m.is_symlink() {
            links.push(p);
        } else if m.is_dir() {
            for e in fs::read_dir(&p).map_err(|_| STILL_USED)? {
                todo.push(e.map_err(|_| STILL_USED)?.path());
            }
        }
    }
    Ok(links)
}

/// Removes links themselves, so nothing deletes through one.
fn unlink(links: &[PathBuf]) -> Result<(), String> {
    for p in links {
        let folder = fs::symlink_metadata(p).is_ok_and(|m| m.file_type().is_symlink_dir());
        if folder { fs::remove_dir(p) } else { fs::remove_file(p) }.map_err(|_| STILL_USED)?;
    }
    Ok(())
}

/// Removes the files Nova keeps beside a worktree.
fn forget(dir: &Path) {
    for x in ["start", "env", "head", "good", "half", "clash", "taken", "before", "part", "put", "writing", "kept", "next", "saving"] {
        let _ = fs::remove_file(dir.with_extension(x));
    }
}

/// What Nova keeps beside a worktree that is gone, and the team's folder once it is empty.
fn tidy(dir: &Path) {
    forget(dir);
    if let Some(team) = dir.parent() {
        let _ = fs::remove_dir(team);
    }
}

// ---- merging -------------------------------------------------------------------------
//
// All merging happens in the worktree `m`, on its detached HEAD, one call at a time (`lock`). Beside `m`: `m.head` holds
// the head Nova gave it last, `m.good` the one before the last call that merged or tried to (`undo` goes back there),
// `m.half` is there while git changes its files, and stays when that was cut off, `m.clash` is there while a clash is open,
// `m.taken` lists the versions of the project the team's work already contains, `m.put` holds the head that was last put into
// the project, `m.before` the project as it was before that, `m.part` is there while only a part of it is written and
// `m.writing` while files are written, and `m.kept` lists what other programs saved at that moment and Nova set aside.

const UNSOLVED: &str = "The last merge is not finished yet. Settle or undo it first.";
const NOT_THE_MERGE: &str = "The merge Nova started is no longer open in the merge folder. Undo it and merge again.";
const NOT_AS_LEFT: &str = "The merge folder is not as Nova left it. Undo the last merge first.";
const HALF: &str = "The merge folder was left half way. Undo the last merge first.";
const IN_PROJECT: &str = "This work is already in the project, so it cannot be undone here.";
const NOT_READY: &str = "This worktree is not ready for new work yet. Give it the team's files again first.";
const LOOSE: &str = "The merge folder has changes that are not taken in yet. Settle or undo them first.";
const OWN_PROJECT: &str = "There is a Git project of its own inside this folder, so its files cannot be merged. Remove its .git folder first.";
const TWINS: &str = "Two files have names that differ only in capital letters, and Windows cannot keep both. Give one of them another name first.";
const NOT_MERGED: &str = "Git could not merge this.";
const NOT_COMMITTED: &str = "Git could not keep the result of the merge.";

/// What became of a merge in `m`.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Merge {
    /// The new head of `m`, and the files this merge changed there.
    Done { head: String, files: Vec<String> },
    /// Nothing is committed: `m` holds these files with both versions, for the git reviewer.
    Clash { files: Vec<String> },
}

/// `m` after the git reviewer.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settled {
    pub head: String,
    /// Files with a clash that is not solved. When there is one, nothing was committed.
    pub left_markers: Vec<String>,
    /// Work that went in and is not in the result: a file a side changed that is as it was before both, and a clashing file
    /// that is exactly one side's, though the other changed it too. The git reviewer has to give a reason for each.
    pub missing: Vec<String>,
}

/// A clash in `m` that is still open.
#[derive(Serialize, serde::Deserialize)]
struct Open {
    theirs: String,
    files: Vec<String>,
}

/// The team's merge worktree.
struct Team {
    m: Repo,
    dir: PathBuf,
    head: String,
}

/// A merge that touched no folder: the tree it gives, and the files that clash (`None`: it is clean).
struct Mix {
    tree: String,
    clash: Option<Vec<String>>,
    /// Whether both sides were first brought to the same line ends and filters.
    alike: &'static str,
}

/// A file as a tree has it: added, changed or deleted against another one, with its mode and id there.
#[derive(PartialEq)]
struct Entry {
    how: char,
    /// The mode in the other tree.
    old: String,
    /// The id in the other tree.
    old_id: String,
    mode: String,
    id: String,
}

impl Repo {
    fn is_ancestor(&self, a: &str, of: &str) -> Result<bool, String> {
        match self.git(&["merge-base", "--is-ancestor", a, of], &[], SHORT_MS)?.code {
            Some(0) => Ok(true),
            Some(1) => Ok(false),
            _ => Err(NO_VERSION.into()),
        }
    }

    /// Takes HEAD off a branch (an agent may have put it on one): a commit or a reset here must never move a branch. It
    /// stays at its commit, so it never runs ahead of the files; `or` is for a branch without one.
    fn off_branch(&self, or: &str) -> Result<(), String> {
        if self.git(&["symbolic-ref", "--quiet", "HEAD"], &[], SHORT_MS)?.code == Some(0) {
            let at = self.git(&["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], &[], SHORT_MS)?;
            let at = if at.code == Some(0) { at.stdout.trim() } else { or };
            ok(self.git(&["update-ref", "--no-deref", "HEAD", at], &[], SHORT_MS)?, UNREADABLE)?;
        }
        Ok(())
    }

    /// Removes what a git that was killed left in this worktree's own git folder. One that still runs holds its lock open,
    /// so Windows refuses.
    fn unlock(&self) -> Result<(), String> {
        for x in ["index.lock", "HEAD.lock"] {
            match fs::remove_file(self.own.join(x)) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(LOCKED.into()),
                _ => {}
            }
        }
        Ok(())
    }

    /// What of `git ls-files` is not merged.
    fn unmerged(&self) -> Result<BTreeSet<String>, String> {
        let said = ok(self.git(&["ls-files", "-u", "-z", "--format=%(path)"], &[], LONG_MS)?, UNREADABLE)?;
        Ok(said.split('\0').filter(|p| !p.is_empty()).map(String::from).collect())
    }

    /// The files that differ from `a` to `b` (commits or trees). A renamed file is a deleted and an added one.
    fn entries(&self, a: &str, b: &str) -> Result<BTreeMap<String, Entry>, String> {
        let ask = ["diff-tree", "-r", "-z", "--raw", "--no-abbrev", "--no-renames", "--no-ext-diff", "--no-textconv", a, b, "--"];
        let said = ok(self.git(&ask, &[], LONG_MS)?, UNREADABLE)?;
        let mut all = BTreeMap::new();
        let mut words = said.split('\0').filter(|w| !w.is_empty());
        while let (Some(what), Some(path)) = (words.next(), words.next()) {
            // `:100644 100644 <id> <id> M`
            let &[old, mode, old_id, id, how] = what.split(' ').collect::<Vec<_>>().as_slice() else { return Err(UNREADABLE.into()) };
            all.insert(path.to_string(), Entry { how: how.chars().next().unwrap_or('M'), old: old.trim_start_matches(':').into(), old_id: old_id.into(), mode: mode.into(), id: id.into() });
        }
        Ok(all)
    }

    /// Merges two commits without touching a folder or an index. Files that differ only in line ends or filters (a rule
    /// that came in between) are tried once more with both sides made alike; not at once, as that changes the line ends of
    /// a file that both edited.
    fn mix(&self, ours: &str, theirs: &str) -> Result<Mix, String> {
        let mut first: Option<Mix> = None;
        for alike in ["false", "true"] {
            let how = format!("merge.renormalize={alike}");
            let r = self.git(&["-c", &how, "merge-tree", "--write-tree", "-z", "--name-only", "--no-messages", ours, theirs], &[], LONG_MS)?;
            let clean = r.code == Some(0);
            // 1 is a clash, anything else a failure
            let said = match r.code {
                Some(0 | 1) => r.stdout,
                // a filter may not work on both versions; the clash is known already
                _ if first.is_some() => break,
                _ => ok(r, NOT_MERGED)?,
            };
            let mut l = said.split('\0').map(|x| x.trim_matches('\n'));
            let tree = l.next().unwrap_or("").to_string();
            valid_commit(&tree).map_err(|_| NOT_MERGED)?;
            if clean {
                return Ok(Mix { tree, clash: None, alike });
            }
            // a file that had to step aside for a folder is named after its side
            let ends = [format!("~{ours}"), format!("~{theirs}")];
            let names: BTreeSet<String> =
                l.take_while(|p| !p.is_empty()).map(|p| ends.iter().find_map(|e| p.strip_suffix(e.as_str())).unwrap_or(p).to_string()).collect();
            if first.as_ref().and_then(|f| f.clash.as_ref()).is_none_or(|f| names.len() < f.len()) {
                first = Some(Mix { tree, clash: Some(names.into_iter().collect()), alike });
            }
        }
        first.ok_or_else(|| NOT_MERGED.into())
    }

    /// The files of `tree`, in small letters.
    fn names(&self, tree: &str) -> Result<Vec<String>, String> {
        let said = ok(self.git(&["ls-tree", "-r", "-z", "--name-only", "--full-tree", tree], &[], LONG_MS)?, UNREADABLE)?;
        Ok(said.split('\0').filter(|p| !p.is_empty()).map(str::to_lowercase).collect())
    }

    /// An error when a new file of `tree` has the name of another one but for its capital letters: Windows would write both
    /// into one file.
    fn no_twins(&self, tree: &str, new: &BTreeMap<String, Entry>) -> Result<(), String> {
        let new: Vec<String> = new.iter().filter(|(_, e)| e.how == 'A').map(|(p, _)| p.to_lowercase()).collect();
        if new.is_empty() {
            return Ok(());
        }
        let (mut files, mut folders) = (BTreeMap::new(), BTreeSet::new());
        for p in self.names(tree)? {
            folders.extend(p.match_indices('/').map(|(i, _)| p[..i].to_string()));
            *files.entry(p).or_insert(0) += 1;
        }
        let taken = |p: &String| files.get(p) != Some(&1) || folders.contains(p) || p.match_indices('/').any(|(i, _)| files.contains_key(&p[..i]));
        if new.iter().any(taken) { Err(TWINS.into()) } else { Ok(()) }
    }

    /// A commit of `tree` on top of `parents`, at the time of the first, so the same work is the same commit.
    fn commit(&self, tree: &str, parents: &[&str], text: &str) -> Result<String, String> {
        let at = self.line(&["rev-list", "--no-commit-header", "--format=%ct", "-1", parents[0], "--"], &[], NO_VERSION)?;
        let at = format!("@{at} +0000");
        let mut ask = vec!["commit-tree", tree, "-m", text];
        for p in parents {
            ask.extend(["-p", p]);
        }
        self.line(&ask, &[("GIT_AUTHOR_DATE", &at), ("GIT_COMMITTER_DATE", &at)], NOT_COMMITTED)
    }

    fn tree_of(&self, commit: &str) -> Result<String, String> {
        self.line(&["rev-parse", "--verify", "--quiet", &format!("{commit}^{{tree}}")], &[], NO_VERSION)
    }

    /// The team's merge worktree, with its HEAD off any branch.
    fn team(&self, team: &str) -> Result<Team, String> {
        let dir = place(team, MERGE)?;
        if is_making(&dir) {
            return Err(STILL_MADE.into());
        }
        if !dir.is_dir() {
            return Err("This team has no merge folder.".into());
        }
        let m = self.worktree(&dir)?;
        if is_half(&dir) {
            return Err(HALF.into());
        }
        let head = m.line(&["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], &[], NOT_AS_LEFT)?;
        // an agent that went back to an older version would take merged work out unseen
        let left = fs::read_to_string(head_file(&dir)).or_else(|_| fs::read_to_string(start_file(&dir))).unwrap_or_default();
        valid_commit(&left).map_err(|_| NOT_A_TREE)?;
        if !m.is_ancestor(&left, &head)? {
            return Err(NOT_AS_LEFT.into());
        }
        m.off_branch(&head)?;
        Ok(Team { m, dir, head })
    }

    /// The last version of the project that the team's work at `t` contains: what the user changed since then is theirs.
    /// Not the user's own last commit: a change they had at the start and took back would come back with the team's work.
    fn base(&self, t: &Team) -> Result<String, String> {
        let had = fs::read_to_string(taken_file(&t.dir)).unwrap_or_default();
        for c in had.lines().rev().filter(|c| valid_commit(c).is_ok()) {
            // not one from a merge that was undone
            if self.git(&["merge-base", "--is-ancestor", c, &t.head], &[], SHORT_MS)?.code == Some(0) {
                return Ok(c.into());
            }
        }
        fs::read_to_string(start_file(&t.dir)).map_err(|_| NOT_A_TREE.into())
    }

    /// The project's files (a commit or a tree) as a commit on top of `base`, so that a merge compares both sides with that.
    fn since(&self, base: &str, commit: &str) -> Result<String, String> {
        let tree = self.tree_of(commit)?;
        if tree == self.tree_of(base)? { Ok(base.into()) } else { self.commit(&tree, &[base], "Nova: the project as it is") }
    }

    /// The files of `commit`, the project as it is, as a tree to merge with the team's `head`; that as a commit on top of
    /// `base`; and what the merge gives. A name that `base` has stays as it is, so that the merge follows what the team made of
    /// it; when it cannot, and gives one name in two spellings, all get the team's: then it is a clash like any other.
    fn meet(&self, commit: &str, base: &str, head: &str) -> Result<(String, String, Mix), String> {
        let mut all = false;
        loop {
            let ours = self.spelled(commit, base, head, all)?;
            let theirs = self.since(base, &ours)?;
            let mix = self.mix(&theirs, head)?;
            if all || self.no_twins(&mix.tree, &self.entries(head, &mix.tree)?).is_ok() {
                return Ok((ours, theirs, mix));
            }
            all = true;
        }
    }

    /// The files of `commit` with the spelling of `base`, or else of `head`, where only capital letters differ. Git's index
    /// keeps the old letters of a folder, also for new files in it, and a merge would take one file for two. With `all` the
    /// spelling of `head` comes first, also for names that `base` has.
    fn spelled(&self, commit: &str, base: &str, head: &str, all: bool) -> Result<String, String> {
        let tree = self.tree_of(commit)?;
        let (by_base, by_head) = (self.entries(commit, base)?, self.entries(commit, head)?);
        let is = |of: &BTreeMap<String, Entry>, p: &str, how: char| of.get(p).is_some_and(|e| e.how == how);
        let names = |of: &BTreeMap<String, Entry>| Names::of(of.iter().filter(|(_, e)| e.how == 'A').map(|(p, _)| p.as_str()));
        let (in_base, in_head) = (names(&by_base), names(&by_head));
        // the file itself; a folder in its place; or a file where one of its folders is
        let to = |names: &Names, p: &str| {
            let to = names.at_or_above(p).or_else(|| names.folders.get(&p.to_lowercase()).map(String::as_str))?;
            Some(to.split('/').chain(p.split('/').skip(to.split('/').count())).collect::<Vec<_>>().join("/"))
        };
        let (mut old, mut put, mut had) = (Vec::new(), Vec::new(), BTreeSet::new());
        for (p, e) in if all { &by_head } else { &by_base }.iter().filter(|(_, e)| e.how == 'D') {
            let name = if all { to(&in_head, p) } else { to(&in_base, p).or_else(|| to(&in_head, p).filter(|_| is(&by_head, p, 'D'))) };
            // never two files into one
            if let Some(name) = name.filter(|n| n != p && !is(&by_base, n, 'D') && !is(&by_head, n, 'D'))
                && had.insert(name.clone())
            {
                old.push(p.clone());
                put.push(format!("{},{},{name}", e.old, e.old_id));
            }
        }
        if old.is_empty() {
            return Ok(tree);
        }
        let tmp = Tmp::new().map_err(|_| DATA_FAILED)?;
        let index = tmp.0.join("index");
        let env = [("GIT_INDEX_FILE", &*index.to_string_lossy())];
        ok(self.git(&["read-tree", &tree], &env, LONG_MS)?, UNREADABLE)?;
        for (how, each, list) in [("--force-remove", None, old), ("--add", Some("--cacheinfo"), put)] {
            // Windows takes a command line of 32,767 characters; one name can have some hundreds
            for some in list.chunks(50) {
                let mut ask = vec!["-c", "core.ignoreCase=false", "update-index", how];
                ask.extend(if each.is_none() { Some("--") } else { None });
                ask.extend(some.iter().flat_map(|x| each.into_iter().chain([x.as_str()])));
                ok(self.git(&ask, &env, LONG_MS)?, UNREADABLE)?;
            }
        }
        Ok(ok(self.git(&["write-tree"], &env, LONG_MS)?, UNREADABLE)?.trim().to_string())
    }

    /// Lines git leaves in a file that clashes, and that neither side had.
    fn has_markers(&self, path: &str, size: usize, sides: [&str; 2]) -> bool {
        let at = Path::new(&self.top).join(path);
        if is_link(&at) {
            return false;
        }
        let marks = |b: &[u8]| -> BTreeSet<String> {
            // without the zeros UTF-16 reads like plain text
            let b: Vec<u8> = b.iter().copied().filter(|c| *c != 0).collect();
            let b = b.strip_prefix(b"\xef\xbb\xbf").or(b.strip_prefix(b"\xff\xfe")).or(b.strip_prefix(b"\xfe\xff")).unwrap_or(&b);
            b.split(|c| *c == b'\n')
                .map(|l| l.strip_suffix(b"\r").unwrap_or(l))
                .filter(|l| {
                    let c = l.first().copied().unwrap_or(0);
                    let n = l.iter().take_while(|x| **x == c).count();
                    matches!(c, b'<' | b'=' | b'>' | b'|') && n == size && (l.len() == n || (c != b'=' && l[n] == b' '))
                })
                .map(|l| String::from_utf8_lossy(l).into_owned())
                .collect()
        };
        let Ok(now) = fs::read(&at) else { return false };
        let mut left = marks(&now);
        for c in sides {
            if left.is_empty() {
                break;
            }
            if let Ok(r) = self.git(&["cat-file", "blob", &format!("{c}:{path}")], &[], SHORT_MS)
                && r.code == Some(0)
            {
                let had = marks(r.stdout.as_bytes());
                left.retain(|l| !had.contains(l));
            }
        }
        !left.is_empty()
    }

    /// How long the markers of a file are (`conflict-marker-size`; 7 unless the project says so).
    fn marker_size(&self, path: &str) -> Result<usize, String> {
        let said = ok(self.git(&["check-attr", "-z", "conflict-marker-size", "--", path], &[], SHORT_MS)?, UNREADABLE)?;
        Ok(said.split('\0').nth(2).and_then(|n| n.parse().ok()).filter(|n| *n > 0).unwrap_or(7))
    }
}

impl Team {
    fn open_clash(&self) -> Option<Open> {
        // one that cannot be read is still open
        let b = fs::read(clash_file(&self.dir)).ok()?;
        Some(serde_json::from_slice(&b).unwrap_or(Open { theirs: String::new(), files: vec![] }))
    }

    /// Before a merge. From here on `undo` goes back to the head there is now, also when the merge is refused or there is
    /// nothing to merge: it must never take an earlier merge out.
    fn begin(&self) -> Result<(), String> {
        if self.open_clash().is_some() || self.m.own.join("MERGE_HEAD").exists() {
            return Err(UNSOLVED.into());
        }
        save(&good_file(&self.dir), &self.head)
    }

    /// Notes that the files in `m` are all as they should be again.
    fn whole(&self) -> Result<(), String> {
        fs::remove_file(half_file(&self.dir)).map_err(|_| DATA_FAILED.into())
    }

    /// Merges the commit `theirs` into `m`, after `begin`.
    fn take(&self, theirs: &str) -> Result<Merge, String> {
        let m = &self.m;
        if m.is_ancestor(theirs, &self.head)? {
            return Ok(Merge::Done { head: self.head.clone(), files: vec![] });
        }
        m.show_hidden(&[])?;
        let ask = ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all"];
        if !ok(m.git(&ask, &[], LONG_MS)?, UNREADABLE)?.is_empty() {
            return Err(LOOSE.into());
        }
        let mix = m.mix(&self.head, theirs)?;
        let new = m.entries(&self.head, &mix.tree)?;
        m.no_twins(&mix.tree, &new)?;
        // git would write through one (a link that is itself a file of the project is none)
        let links = m.links(new.keys().map(String::as_str));
        if links.iter().any(|l| !new.iter().any(|(p, e)| e.how != 'A' && Path::new(&m.top).join(p) == *l)) {
            return Err(NOT_AS_LEFT.into());
        }
        if mix.clash.is_none() {
            let head = m.commit(&mix.tree, &[&self.head, theirs], "Nova: merged")?;
            save(&half_file(&self.dir), "")?;
            // not `checkout`: that says all went well when it could not write a file. There is nothing here to lose
            if let Err(e) = m.reset(&head) {
                if m.reset(&self.head).is_ok() {
                    self.whole()?;
                }
                return Err(e);
            }
            save(&head_file(&self.dir), &head)?;
            self.whole()?;
            return Ok(Merge::Done { head, files: new.into_keys().collect() });
        }
        let note = |files: Vec<String>| save(&clash_file(&self.dir), &json!(Open { theirs: theirs.into(), files }).to_string());
        note(vec![])?;
        save(&half_file(&self.dir), "")?;
        let how = format!("merge.renormalize={}", mix.alike);
        let ask = [
            "-c", &how, "merge", "-s", "ort", "--no-ff", "--no-commit", "--no-verify", "--no-autostash", "--no-stat", "--no-rerere-autoupdate",
            "--no-verify-signatures", "--quiet", theirs,
        ];
        let r = m.git(&ask, &[], LONG_MS);
        let files = m.unmerged();
        let kept: BTreeSet<String> = new.iter().filter(|(_, e)| e.how != 'D').map(|(p, _)| p.to_lowercase()).collect();
        let gone = m.are_gone(new.iter().filter(|(p, e)| e.how == 'D' && !kept.contains(&p.to_lowercase())).map(|(p, _)| p.as_str()));
        if !(matches!(&r, Ok(r) if r.code == Some(1)) && m.own.join("MERGE_HEAD").exists() && files.is_ok() && gone) {
            if m.reset(&self.head).is_ok() && fs::remove_file(clash_file(&self.dir)).is_ok() {
                self.whole()?;
            }
            r?;
            return Err(if gone { NOT_MERGED } else { STILL_USED }.into());
        }
        let files: Vec<String> = files?.into_iter().collect();
        note(files.clone())?;
        self.whole()?;
        Ok(Merge::Clash { files })
    }
}

/// Merges the work of builder `name`, as it is now, into the team's worktree `m`. It is merged already: `Done` without
/// files. A clash stays open in `m`, with both versions in the files, until `settle` or `undo`.
pub fn merge(top: &str, team: &str, name: &str) -> Result<Merge, String> {
    let dir = place(team, name)?;
    let g = Repo::open(top)?;
    if name == MERGE {
        return Err(NOT_A_TREE.into());
    }
    let _lock = lock(team)?;
    if is_making(&dir) {
        return Err(STILL_MADE.into());
    }
    let t = g.team(team)?;
    t.begin()?;
    let d = g.worktree(&dir)?;
    // half its old files and half those of `m`: nobody's work
    if next_file(&dir).exists() {
        return Err(NOT_READY.into());
    }
    d.fit()?;
    let s = d.snap()?;
    if !s.inner.is_empty() {
        return Err(OWN_PROJECT.into());
    }
    t.take(&s.commit)
}

/// Merges what the user changed in the project meanwhile into `m`, as `merge` does for a builder: for the git reviewer, when
/// `result` says it clashes. It writes in the project only to clear up after a `result` that was cut off, as that would do.
pub fn absorb(top: &str, team: &str) -> Result<Merge, String> {
    let g = fit_repo(top)?;
    let _lock = lock(team)?;
    // a file a cut off `result` left missing was not deleted by the user
    g.clear(&place(team, MERGE)?)?;
    let t = g.team(team)?;
    t.begin()?;
    let (_, theirs, _) = g.meet(&g.snap()?.commit, &g.base(&t)?, &t.head)?;
    // before the merge: `base` looks whether it is really in
    note_taken(&t.dir, &theirs)?;
    t.take(&theirs)
}

/// Commits what the git reviewer left in `m`, unless a clash is not solved. Without an open clash it commits what changed
/// there (a repair after a failed check), and `missing` is empty.
pub fn settle(top: &str, team: &str) -> Result<Settled, String> {
    let g = Repo::open(top)?;
    let _lock = lock(team)?;
    let t = g.team(team)?;
    let m = &t.m;
    if ["rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD"].iter().any(|x| m.own.join(x).exists()) {
        return Err(NOT_THE_MERGE.into());
    }
    if !m.inner(&[])?.is_empty() {
        return Err(OWN_PROJECT.into());
    }
    let clash = t.open_clash();
    let merging = m.own.join("MERGE_HEAD").exists();
    let sides = match &clash {
        None if merging => return Err(NOT_THE_MERGE.into()),
        None => None,
        Some(c) => {
            let good = good_head(&t.dir)?;
            let now = m.git(&["rev-parse", "--verify", "--quiet", "MERGE_HEAD^{commit}"], &[], SHORT_MS)?.stdout;
            // committed by the agent itself, or by Nova just before it ended: looked at all the same
            let done = valid_commit(&c.theirs).is_ok() && m.is_ancestor(&c.theirs, &t.head)?;
            // cancelled, or another merge: its work would be marked as merged and is not there
            if !done && !(merging && now.trim() == c.theirs && t.head == good) {
                return Err(NOT_THE_MERGE.into());
            }
            Some((good, c.theirs.clone(), done))
        }
    };
    let mut names = m.unmerged()?;
    names.extend(clash.into_iter().flat_map(|c| c.files));
    if let Some((ours, theirs, _)) = &sides {
        let mut left_markers = Vec::new();
        for p in &names {
            if m.has_markers(p, m.marker_size(p)?, [ours, theirs]) {
                left_markers.push(p.clone());
            }
        }
        if !left_markers.is_empty() {
            return Ok(Settled { head: t.head, left_markers, missing: vec![] });
        }
    }
    m.show_hidden(&[])?;
    ok(m.git(&["add", "-A", "--sparse"], &[], LONG_MS)?, NOT_READ)?;
    let left = m.unmerged()?;
    if !left.is_empty() {
        return Ok(Settled { head: t.head, left_markers: left.into_iter().collect(), missing: vec![] });
    }
    if merging && matches!(sides, Some((_, _, true))) {
        ok(m.git(&["merge", "--quit"], &[], SHORT_MS)?, NOT_COMMITTED)?;
    }
    let open = matches!(sides, Some((_, _, false)));
    let tree = ok(m.git(&["write-tree"], &[], LONG_MS)?, NOT_COMMITTED)?;
    if open || tree.trim() != m.tree_of(&t.head)? {
        ok(m.git(&["commit", "--quiet", "--no-verify", "--allow-empty", "-m", "Nova: settled"], &[], LONG_MS)?, NOT_COMMITTED)?;
    }
    let head = m.line(&["rev-parse", "--verify", "HEAD^{commit}"], &[], NOT_COMMITTED)?;
    save(&head_file(&t.dir), &head)?;
    let mut missing = Vec::new();
    if let Some((ours, theirs, _)) = &sides {
        let base = m.line(&["merge-base", ours, theirs], &[], NO_VERSION)?;
        let (a, b, now) = (m.entries(&base, ours)?, m.entries(&base, theirs)?, m.entries(&base, &head)?);
        let all: BTreeSet<&String> = a.keys().chain(b.keys()).collect();
        for p in all {
            let (a, b, now) = (a.get(p), b.get(p), now.get(p));
            // as it was before both; or, where they clashed, only one side's
            if now.is_none() || (names.contains(p) && a.is_some() && b.is_some() && a != b && (now == a || now == b)) {
                missing.push(p.clone());
            }
        }
        // last: until then a second call finds the same
        fs::remove_file(clash_file(&t.dir)).map_err(|_| DATA_FAILED)?;
    }
    Ok(Settled { head, left_markers: vec![], missing })
}

/// Brings `m` back to its head before the last merge (also one that was refused or had nothing to merge), whatever state it
/// is in, and gives that head. What was made there since is gone, except for files Git ignores. An error, and nothing
/// changes, when that would take out work the project has: it would stay there and then clash with the team's. In the project it
/// only clears up after a `result` that was cut off, as that would do.
pub fn undo(top: &str, team: &str) -> Result<String, String> {
    let dir = place(team, MERGE)?;
    let g = Repo::open(top)?;
    let _lock = lock(team)?;
    if is_making(&dir) {
        return Err(STILL_MADE.into());
    }
    if !dir.is_dir() {
        return Err("This team has no merge folder.".into());
    }
    let m = g.worktree(&dir)?;
    // after a `result` that ended before it wrote anything `m.put` is wrong. When it cannot be cleared, this refuses as before
    let _ = g.clear(&dir);
    let mut good = good_head(&dir)?;
    m.line(&["rev-parse", "--verify", "--quiet", &format!("{good}^{{commit}}")], &[], NO_VERSION)?;
    let put = fs::read_to_string(put_file(&dir)).unwrap_or_default();
    if !put.is_empty() && !m.is_ancestor(&put, &good)? {
        if !is_half(&dir) && m.is_ancestor(&put, "HEAD").unwrap_or(false) {
            return Err(IN_PROJECT.into());
        }
        // an agent moved `m` away from it: back to what the project has
        good = put;
    }
    m.unlock()?;
    // until all of this is done the files are neither the one nor the other
    save(&half_file(&dir), "")?;
    save(&head_file(&dir), &good)?;
    m.off_branch(&good)?;
    // what a rebase an agent began keeps; a merge goes with the reset
    for x in ["rebase-merge", "rebase-apply"] {
        let _ = fs::remove_dir_all(m.own.join(x));
    }
    // an index that cannot be read is made again by the reset
    if m.show_hidden(&[]).is_err() {
        let _ = fs::remove_file(m.own.join("index"));
    }
    m.reset(&good)?;
    m.clean(true)?;
    for f in [clash_file(&dir), half_file(&dir)] {
        match fs::remove_file(f) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(DATA_FAILED.into()),
            _ => {}
        }
    }
    Ok(good)
}

/// Gives a builder's worktree the files `m` has now, for its next task, and says from which commit it starts. `None`, and
/// nothing changes, when it holds work that is not merged, by the same rule as `remove`. Files Git ignores stay.
pub fn next(top: &str, team: &str, name: &str) -> Result<Option<String>, String> {
    let dir = place(team, name)?;
    let g = Repo::open(top)?;
    if name == MERGE {
        return Err(NOT_A_TREE.into());
    }
    let _lock = lock(team)?;
    if is_making(&dir) {
        return Err(STILL_MADE.into());
    }
    let t = g.team(team)?;
    let d = g.worktree(&dir)?;
    let start = fs::read_to_string(start_file(&dir)).unwrap_or_default();
    let half = fs::read_to_string(next_file(&dir)).unwrap_or_default();
    let had = match half.lines().collect::<Vec<_>>().as_slice() {
        // an earlier call stopped half way: every file is still as it was then, merged, or already as it was to be, or it is
        // gone (what is new goes first, and may be there again after). One that is none of these was made since
        &[had, to] if valid_commit(had).is_ok() && valid_commit(to).is_ok() => {
            d.unlock()?;
            let mix = |now: &str| {
                let (a, b) = (d.entries(had, now)?, d.entries(to, now)?);
                Ok::<_, String>(!b.iter().any(|(p, e)| e.how != 'D' && a.contains_key(p)))
            };
            d.nothing_to_lose(|now| mix(now).unwrap_or(false)).map(|_| had.to_string())
        }
        _ => d.nothing_to_lose(|c| (!start.is_empty() && c == start) || g.merged(team, c).unwrap_or(false)),
    };
    let Some(had) = had else { return Ok(None) };
    save(&next_file(&dir), &format!("{had}\n{}\n", t.head))?;
    d.off_branch(&t.head)?;
    d.show_hidden(&[])?;
    // in this order: only what was in its snapshot is deleted, not what the ignore rules of the new files no longer cover
    d.clean(false)?;
    d.reset(&t.head)?;
    save(&start_file(&dir), &t.head)?;
    fs::remove_file(next_file(&dir)).map_err(|_| DATA_FAILED)?;
    Ok(Some(t.head))
}

// ---- the result ----------------------------------------------------------------------

/// How often `result` starts again when the project changes under it.
const TRIES: usize = 4;

/// What became of the team's work in the project.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Outcome {
    /// `files` were written or deleted. `failed` were not: one that is known before leaves every file as it was. `modes` are
    /// files the team made executable, or no longer: Windows keeps no such mark on a file, so it has to be set in Git
    /// (`git update-index --chmod`); each is named once. `before` is a commit of the project as it was, for the way back:
    /// when an earlier call wrote only a part, as it was before that one.
    Put { files: Vec<String>, failed: Vec<Failed>, modes: Vec<String>, before: String, kept: Vec<Kept> },
    /// The user changed the same lines. This call wrote nothing. `before` is there while an earlier one wrote only a part, as
    /// in `Put`.
    Clash { files: Vec<String>, kept: Vec<Kept>, before: Option<String> },
}

/// A version of `file` that could not get its place back: what another program saved just when Nova wrote it, or what it was
/// before a result that was cut off or could not be written whole, when something new has its place. It is in the project as
/// `at`, and named in every result until the user takes it away. `file` is `at` too when Nova's list of them was lost.
#[derive(Debug, PartialEq, Serialize, serde::Deserialize)]
pub struct Kept {
    pub file: String,
    pub at: String,
}

/// What `clear` needs of a `result` that was cut off.
#[derive(Serialize, serde::Deserialize)]
struct Writing {
    top: String,
    /// Each file with what was there and what Nova puts there.
    files: Vec<(String, There, There)>,
    /// The notes as they were before, for when nothing of it was written.
    had: Option<Had>,
}

#[derive(Serialize, serde::Deserialize)]
struct Had {
    /// Whether no earlier call wrote a part.
    first: bool,
    before: Option<String>,
    put: Option<String>,
}

impl Had {
    /// Nothing was written: `undo` takes nothing out that the project has, and the way back is the last one.
    fn restore(&self, m: &Path) -> Result<(), String> {
        let drop = |f: PathBuf| fs::remove_file(f).or_else(|e| if e.kind() == io::ErrorKind::NotFound { Ok(()) } else { Err(DATA_FAILED.into()) });
        let back = |f: PathBuf, had: &Option<String>| if let Some(h) = had { save(&f, h) } else { drop(f) };
        if self.first {
            drop(part_file(m))?;
            back(before_file(m), &self.before)?;
        }
        back(put_file(m), &self.put)
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Failed {
    pub file: String,
    pub why: String,
}

const IN_USE: &str = "It is open in another program.";
const HIDDEN: &str = "There is already something with this name here that Git does not show.";
const LINKED: &str = "Its folder is a link to somewhere else.";
const NOT_MADE: &str = "Windows could not make this file.";
const NOT_WRITTEN: &str = "Windows could not write it. It is as it was.";
const NOT_DELETED: &str = "Windows could not delete it. It is as it was.";
const STAYED: &str = "Nova deleted it, but it is still there: another program has it open or made it again.";
const SAVED: &str = "Another program changed it at the last moment. It is as that program left it.";
const MISSING: &str = "Windows stopped half way, and the file is missing now. Its old version is in the snapshot named with this result.";
const BESIDE: &str = "Another program changed it at the last moment. A newer version is beside it, in a file whose name begins with .nova.";
const TAKEN_BESIDE: &str = "There is a file beside it whose name begins with .nova. Look at it, and move or delete it first.";
const UNSEEN: &str = "Git does not see that this file was changed, so your version of it would be lost. Save it again and try once more.";
const WAITS: &str = "It was not deleted, because not all of the new files could be written.";
const NOT_TRIED: &str = "It was not written, because other files of this result could not be.";
const ASIDE: &str = "A new file has its place now. Its old version is still in the project, in a file whose name begins with .nova.";
const UNREAD: &str = "Nova cannot read its list of what the last result was doing. Look in the project for files whose names begin with .nova and end with .old, .new or .part. One that ends with .old may be the only copy of a file that is missing: give it its name back. Move or delete the others, and try again.";
const NOT_CLEARED: &str = "Another program has a file open that the last result left in the project. Close it and try again.";

/// What is on disk where a file of the result goes.
#[derive(Clone, PartialEq, Serialize, serde::Deserialize)]
enum There {
    Nothing,
    /// The hash of its bytes.
    File(String),
    /// Where the link leads.
    Link(PathBuf),
}

/// The files that were written or deleted, those that were not, and those with a mode Windows cannot keep.
type Written = (Vec<String>, Vec<Failed>, Vec<String>);

/// One file to write or delete.
struct Step {
    path: String,
    /// The new file, in Nova's own folder; `None`: it goes.
    new: Option<PathBuf>,
    was: There,
    /// For one that goes and is in the way of a new one: where it waits until all that is new is there.
    aside: Option<PathBuf>,
}

/// The files of a list, to ask what is in the way of what: of a file and a folder with one name, or two names that differ only
/// in capital letters, there can be only one.
struct Names {
    /// Each in small letters, and as it is.
    files: BTreeMap<String, String>,
    folders: BTreeMap<String, String>,
}

impl Names {
    fn of<'a>(paths: impl Iterator<Item = &'a str>) -> Names {
        let mut n = Names { files: BTreeMap::new(), folders: BTreeMap::new() };
        for p in paths {
            n.folders.extend(p.match_indices('/').map(|(i, _)| (p[..i].to_lowercase(), p[..i].to_string())));
            n.files.insert(p.to_lowercase(), p.into());
        }
        n
    }

    /// The one that has the name of `path` or of a folder above it.
    fn at_or_above(&self, path: &str) -> Option<&str> {
        let low = path.to_lowercase();
        low.match_indices('/').map(|(i, _)| &low[..i]).chain([low.as_str()]).find_map(|p| self.files.get(p)).map(String::as_str)
    }

    /// The first folder above `path`, counted from 0, that one of these has in other capital letters.
    fn respelled(&self, path: &str) -> Option<usize> {
        path.match_indices('/').position(|(i, _)| self.folders.get(&path[..i].to_lowercase()).is_some_and(|f| *f != path[..i]))
    }

    /// Whether one of these and `path` cannot both be there. In a folder that gets other capital letters none can: it has the
    /// old ones until it is empty.
    fn meets(&self, path: &str) -> bool {
        self.at_or_above(path).is_some() || self.folders.contains_key(&path.to_lowercase()) || self.respelled(path).is_some()
    }

    /// Where the old file `path` waits when one of these takes its place: beside it, as `beside` says; or, when its folder has
    /// to make way too, outside of that. `clear` finds it again with the same list.
    fn aside(&self, top: &Path, path: &str) -> PathBuf {
        let parts: Vec<&str> = path.split('/').collect();
        let stays = self.at_or_above(path).map_or(parts.len(), |new| new.split('/').count()).min(parts.len()) - 1;
        let stays = self.respelled(path).map_or(stays, |n| n.min(stays));
        let name = hash(parts[stays..].join("/").to_lowercase().as_bytes());
        parts[..stays].iter().fold(top.to_path_buf(), |p, x| p.join(x)).join(format!(".nova-{}.old", &name[..16]))
    }
}

/// Puts the team's work into the project, as changes that are not committed. Only files the team changed are written; the
/// index, HEAD, the branches and the stash stay as they are, so a new file is untracked and a deleted one not staged.
/// Work of the user's in the same files is merged in; on the same lines it is a clash, and nothing changes.
/// Files Git ignores are not transferred: what a builder made there (build output, a new `.env`) stays in its worktree.
/// A call after one that was cut off first brings back a file that was just being replaced.
///
/// At every moment, also when Nova ends there, the last version the user had of each file is on the disk: at its place, in
/// the new file that was made from it, or under a name that `m.writing` or `m.kept` leads to. `put` keeps that by its order.
pub fn result(top: &str, team: &str) -> Result<Outcome, String> {
    let g = fit_repo(top)?;
    let _lock = lock(team)?;
    g.clear(&place(team, MERGE)?)?;
    let t = g.team(team)?;
    let base = g.base(&t)?;
    for _ in 0..TRIES {
        let s = g.snap()?;
        let (ours, _, mix) = g.meet(&s.commit, &base, &t.head)?;
        if let Some(files) = mix.clash {
            return Ok(Outcome::Clash { files, kept: g.kept(&t.dir).unwrap_or_default(), before: first_before(&t.dir) });
        }
        if let Some(o) = g.carry(&s, &ours, &mix.tree, &t)? {
            return Ok(o);
        }
    }
    Err("The project keeps changing. Wait until nothing writes there, and try again.".into())
}

impl Repo {
    /// `put`, and what is noted when all of it is written.
    fn carry(&self, s: &Snap, ours: &str, tree: &str, t: &Team) -> Result<Option<Outcome>, String> {
        let Some((files, failed, modes)) = self.put(s, ours, tree, t)? else { return Ok(None) };
        let first = first_before(&t.dir);
        if failed.is_empty() {
            // The project has all of it: what the user changes from now on is a change to the team's work, no clash with it.
            // The files are written, so a note that fails is no error: the next result then compares with an older version
            let _ = note_taken(&t.dir, &t.head);
            let _ = save(&put_file(&t.dir), &t.head);
            let _ = fs::remove_file(part_file(&t.dir));
        }
        Ok(Some(Outcome::Put { files, failed, modes, before: first.unwrap_or_else(|| s.commit.clone()), kept: self.kept(&t.dir).unwrap_or_default() }))
    }

    /// Makes the project's files those of `tree`, where they differ from `ours`: the files of the snapshot `s` of it, as
    /// `meet` gives them. `None`, and nothing is written, when the project is no longer as in `s`.
    fn put(&self, s: &Snap, ours: &str, tree: &str, t: &Team) -> Result<Option<Written>, String> {
        let top = Path::new(&self.top);
        let list = self.entries(ours, tree)?;
        if list.is_empty() {
            return Ok(Some((vec![], vec![], vec![])));
        }
        if list.values().any(|e| e.mode == "160000") {
            return Err(SUBMODULES.into());
        }
        self.no_twins(tree, &list)?;
        let tmp = Tmp::new().map_err(|_| DATA_FAILED)?;
        let out = self.lay_out(&tmp.0, tree, &list)?;
        // Windows does not tell capital letters apart
        let low = |how: char| list.iter().filter(move |(_, e)| e.how == how).map(|(p, _)| p.to_lowercase()).collect::<BTreeSet<_>>();
        let (gone, added) = (low('D'), low('A'));
        // of two names in the repository that are one file here only one goes: the file is still the other's
        let twins: BTreeSet<String> =
            if gone.is_empty() { gone.clone() } else { self.names(tree)?.into_iter().filter(|p| gone.contains(p) && !added.contains(p)).collect() };
        let (mut steps, mut failed) = (Vec::new(), Vec::new());
        let mut done = BTreeMap::new();
        for (path, e) in &list {
            let new = (e.how != 'D').then(|| out.join(path));
            // and when both go, or both get the same, that is one step
            let to = (e.how, new.as_deref().and_then(|n| look_at(n).ok()));
            if e.how != 'A' && done.insert(path.to_lowercase(), to.clone()).is_some_and(|had| had == to) {
                continue;
            }
            let same = |was: &There| new.as_ref().is_some_and(|n| look_at(n).is_ok_and(|n| n == *was));
            match self.in_the_way(path, e.how, &gone, &s.inner) {
                // it is there already, or was never on disk (a sparse checkout)
                Ok(was) if same(&was) || (e.how == 'D' && (was == There::Nothing || twins.contains(&path.to_lowercase()))) => {}
                Ok(was) => steps.push(Step { path: path.clone(), new, was, aside: None }),
                // the bytes the team has, in a file Git does not show
                Err(why) if why == HIDDEN && look_at(&top.join(path)).is_ok_and(|w| w != There::Nothing && same(&w)) => {}
                Err(why) => failed.push(Failed { file: path.clone(), why: why.into() }),
            }
        }
        let news = Names::of(steps.iter().filter(|s| s.new.is_some()).map(|s| s.path.as_str()));
        for s in steps.iter_mut().filter(|s| s.new.is_none() && news.meets(&s.path)) {
            s.aside = Some(news.aside(top, &s.path));
        }
        // Git tells a changed file by its size and time. What it does not see is in no snapshot, and not in what is written
        let files = steps.iter().filter(|s| matches!(s.was, There::File(_))).filter_map(|s| Some((s.path.as_str(), list.get(&s.path)?.old_id.as_str())));
        failed.extend(self.unseen(files.collect())?.into_iter().map(|file| Failed { file, why: UNSEEN.into() }));
        self.fit()?;
        if self.snap()?.commit != s.commit {
            return Ok(None);
        }
        if !failed.is_empty() {
            return Ok(Some((vec![], failed, vec![])));
        }
        // from here on nobody else can write into these files, or delete one that goes, and they still are what the snapshot
        // has. One that is written can still be replaced as a whole by another program: `swap` sees that
        let mut held = Vec::new();
        for s in steps {
            let at = top.join(&s.path);
            if (s.new.is_some() && !is_free(&at, &s.was)) || s.aside.as_deref().is_some_and(|a| !is_nothing(a)) {
                failed.push(Failed { file: s.path, why: TAKEN_BESIDE.into() });
                continue;
            }
            match hold(&at, &s) {
                Ok(Some(f)) => held.push((s, f)),
                Ok(None) => return Ok(None),
                Err(why) => failed.push(Failed { file: s.path, why: why.into() }),
            }
        }
        if !failed.is_empty() {
            return Ok(Some((vec![], failed, vec![])));
        }
        // An entry in the reflog of `m` (its own, in no list of the user's) keeps Git's cleaning away from it for a month. An
        // older Git cannot write one: then it stays for Git's usual two weeks
        let _ = t.m.git(&["reflog", "write", "HEAD", &s.commit, &s.commit, "Nova: the project before a result"], &[], SHORT_MS);
        // Nova may end before it can tell the caller. After a call that wrote only a part, the way back is the one from then
        let note = |f: PathBuf| fs::read_to_string(&f).ok();
        let had = Had { first: first_before(&t.dir).is_none(), before: note(before_file(&t.dir)), put: note(put_file(&t.dir)) };
        let is_first = had.first;
        let mut all = Writing { top: self.top.clone(), files: Vec::new(), had: Some(had) };
        for (s, _) in &held {
            let ours = s.new.as_deref().map(look_at).transpose().map_err(|_| DATA_FAILED)?.unwrap_or(There::Nothing);
            all.files.push((s.path.clone(), s.was.clone(), ours));
        }
        let unnote = || all.had.iter().try_for_each(|h| h.restore(&t.dir));
        let first = || if is_first { save(&before_file(&t.dir), &s.commit).and_then(|()| save(&part_file(&t.dir), "")) } else { Ok(()) };
        // the list is for a stop between two files, or within the replacement of one: what `clear` needs. It comes first, as it
        // also has what the other notes said: after a stop between them they go back too
        let noted = save(&writing_file(&t.dir), &json!(all).to_string()).and_then(|()| first()).and_then(|()| save(&put_file(&t.dir), &t.head));
        if noted.is_err() {
            // when they cannot go back now, the list stays, and the next `clear` does it
            let _ = unnote().map(|()| fs::remove_file(writing_file(&t.dir)));
        }
        noted?;
        // The order: first all that is new, each beside what it replaces until it is whole. What is in the way of something new
        // only moves aside for it, and not before all the rest is written. What goes, goes last, and only when all that is new
        // is there: a file the team moved takes the user's edits along, and until they are in its new place they are only in
        // the old one
        let (mut news, goes): (Vec<_>, Vec<_>) = held.into_iter().partition(|(s, _)| s.new.is_some());
        let way = Names::of(goes.iter().filter(|(s, _)| s.aside.is_some()).map(|(s, _)| s.path.as_str()));
        // links after the files: they may lead to a new folder
        news.sort_by_key(|(s, _)| (s.new.as_deref().is_some_and(is_link), way.meets(&s.path)));
        let (mut files, mut moved) = (Vec::new(), false);
        for (s, f) in news {
            let blocked = way.meets(&s.path);
            if blocked && !moved && failed.is_empty() {
                moved = true;
                for (g, _) in &goes {
                    if let Some(old) = &g.aside
                        && let Err(why) = step_aside(top, g, old)
                    {
                        failed.push(Failed { file: g.path.clone(), why: why.into() });
                    }
                }
            }
            match if blocked && !failed.is_empty() { Err(NOT_TRIED.into()) } else { write(top, &s, f) } {
                Ok(()) => files.push(s.path),
                Err(why) => failed.push(Failed { file: s.path, why }),
            }
        }
        let whole = failed.is_empty();
        let mut left = Vec::new();
        for (s, f) in goes {
            if !whole || s.aside.is_some() {
                left.push(s);
                continue;
            }
            match write(top, &s, f) {
                Ok(()) => files.push(s.path),
                Err(why) => failed.push(Failed { file: s.path, why }),
            }
        }
        // what is still beside a file, and what moved aside: that goes now, or comes back. When this fails, the next `result`
        // does it first
        let _ = self.clear(&t.dir);
        for f in failed.iter_mut().filter(|f| f.why == MISSING && top.join(&f.file).symlink_metadata().is_ok()) {
            f.why = NOT_WRITTEN.into();
        }
        for s in left {
            if whole && s.aside.as_deref().is_some_and(is_nothing) {
                files.push(s.path);
            } else if !failed.iter().any(|f| f.file == s.path) {
                let is_back = !whole && look_at(&top.join(&s.path)).is_ok_and(|now| now == s.was);
                failed.push(Failed { file: s.path, why: if is_back { WAITS } else { ASIDE }.into() });
            }
        }
        failed.sort_by(|a, b| a.file.cmp(&b.file));
        if files.is_empty() && all.files.iter().all(|(p, was, _)| *was == There::Nothing || look_at(&top.join(p)).is_ok_and(|now| now == *was)) {
            let _ = unnote();
        }
        files.sort();
        let odd = |p: &str, e: &Entry| e.how != 'D' && (e.mode == "100755") != (e.old == "100755") && !failed.iter().any(|f| f.file == p);
        let modes = list.iter().filter(|(p, e)| odd(p, e)).map(|(p, _)| p.clone()).collect();
        Ok(Some((files, failed, modes)))
    }

    /// Clears what a `result` left beside the files it wrote, by the list in `m.writing`. A file that was just being replaced
    /// and is missing gets its old version back, and so does one that made way for something new that did not come. What another
    /// program saved there meanwhile, or has no place any more, gets a name of its own, and is noted for `kept`. After an error
    /// the list is still there. It can stop anywhere, and the next call goes on.
    fn clear(&self, m: &Path) -> Result<(), String> {
        let b = match fs::read(writing_file(m)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
            b => b.unwrap_or_default(),
        };
        let Ok(all) = serde_json::from_slice::<Writing>(&b) else { return self.clear_unread(m) };
        let top = Path::new(&self.top);
        if real(Path::new(&all.top)) != real(top) {
            return Err(NOT_A_TREE.into());
        }
        // the folder of a file is a link by now, perhaps the user's to where they moved it: nothing is touched there, only told
        let linked = |path: &str| !self.links(path.rsplit_once('/').map(|(up, _)| up).into_iter()).is_empty();
        // `None`: a folder, or nothing that can be read. Then it is neither the one nor the other
        let now = |path: &str| if linked(path) { None } else { look_at(&top.join(path)).ok() };
        let see = |p: &Path| look_at(p).map_err(|_| NOT_CLEARED);
        let drop_it = |p: &Path, it: &There| if drop_same(p, it) == Ok(true) { Ok(()) } else { Err(NOT_CLEARED) };
        for (path, was, ours) in all.files.iter().filter(|(_, _, ours)| *ours != There::Nothing) {
            let at = top.join(path);
            let (new, old, part) = beside(&at);
            // without an old version that name is not this file's: one that differs in capital letters may wait there
            let old = (*was != There::Nothing).then_some(old);
            if linked(path) {
                for p in [Some(&new), old.as_ref()].into_iter().flatten().filter(|p| p.symlink_metadata().is_ok()) {
                    self.note(m, path, p)?;
                }
                continue;
            }
            if let Some(old) = old {
                let there = see(&old)?;
                if there != There::Nothing {
                    if now(path) == Some(There::Nothing) {
                        shift(&old, &at).map_err(|_| NOT_CLEARED)?;
                    } else if there == *was && now(path).is_some_and(|n| n == *was || n == *ours) {
                        // the same is in the file, or in what the team made of it
                        drop_it(&old, was)?;
                    } else {
                        self.set_aside(m, path, &old)?;
                    }
                }
            }
            let there = see(&new)?;
            if there != There::Nothing {
                if there == *ours { drop_it(&new, ours)? } else { self.set_aside(m, path, &new)? }
            }
            if part.symlink_metadata().is_ok() {
                unlink(&[part]).map_err(|_| NOT_CLEARED)?;
            }
        }
        // after that: a folder made for files that did not come may be where an old one goes back to
        let news = Names::of(all.files.iter().filter(|(_, _, ours)| *ours != There::Nothing).map(|(p, ..)| p.as_str()));
        // all that is new is in its place: what made way for it can go, as the rest that goes
        let whole = all.files.iter().all(|(p, _, ours)| *ours == There::Nothing || now(p).as_ref() == Some(ours));
        for (path, was, _) in all.files.iter().filter(|(p, _, ours)| *ours == There::Nothing && news.meets(p)) {
            let (at, old) = (top.join(path), news.aside(top, path));
            let there = see(&old)?;
            if there == There::Nothing {
                continue;
            }
            if linked(&self.within(&old)) {
                self.note(m, path, &old)?;
                continue;
            }
            if !whole && !linked(path) && !is_link(&at) {
                drop_empty(&at);
            }
            let here = now(path);
            if there == *was && (whole || here.as_ref() == Some(was)) {
                drop_it(&old, was)?;
            } else if here == Some(There::Nothing) && {
                // a folder made for what did not come may have other capital letters
                drop_folders(top, path);
                at.parent().is_some_and(|up| fs::create_dir_all(up).is_ok())
            } {
                shift(&old, &at).map_err(|_| NOT_CLEARED)?;
            } else {
                self.set_aside(m, path, &old)?;
            }
        }
        // It ended before the first file: the project has nothing of it. Where a new one goes there is nothing then, or a folder,
        // or an old file whose name differs in capital letters. Anything else may be Nova's, with the user's work in it by now
        let old = |p: &str, n: &There| all.files.iter().any(|(q, was, _)| was == n && q.to_lowercase() == p.to_lowercase());
        let not_ours = |p: &str, ours: &There| match now(p) {
            None => !linked(p) && top.join(p).is_dir(),
            Some(There::Nothing) => true,
            Some(n) => n != *ours && old(p, &n),
        };
        if let Some(had) = &all.had
            && all.files.iter().all(|(p, was, ours)| if *was == There::Nothing { not_ours(p, ours) } else { now(p).as_ref() == Some(was) })
        {
            had.restore(m)?;
        }
        fs::remove_file(writing_file(m)).map_err(|_| DATA_FAILED.into())
    }

    /// `clear` when its list cannot be read. What the files beside others are is not known then, so the user has to say; without
    /// any there is nothing to clear.
    fn clear_unread(&self, m: &Path) -> Result<(), String> {
        // of another project: it says nothing about this one
        if let Some(start) = fs::read_to_string(start_file(m)).ok().filter(|c| valid_commit(c).is_ok()) {
            self.line(&["rev-parse", "--verify", "--quiet", &format!("{start}^{{commit}}")], &[], NOT_A_TREE)?;
        }
        if self.novas()?.iter().any(|p| [".old", ".new", ".part"].iter().any(|x| p.ends_with(x))) {
            return Err(UNREAD.into());
        }
        fs::remove_file(writing_file(m)).map_err(|_| DATA_FAILED.into())
    }

    /// The files in the project that have one of the names Nova gives there, also when an ignore rule hides them.
    fn novas(&self) -> Result<Vec<String>, String> {
        let ask = ["ls-files", "--cached", "--others", "-z", "--", &format!(":(top,glob){}", nova_files())];
        let said = ok(self.git(&ask, &[], LONG_MS)?, UNREADABLE)?;
        Ok(said.split('\0').filter(|p| !p.is_empty() && Path::new(&self.top).join(p).symlink_metadata().is_ok()).map(String::from).collect())
    }

    /// A path in the project, as git writes it.
    fn within(&self, at: &Path) -> String {
        at.strip_prefix(&self.top).unwrap_or(at).to_string_lossy().replace('\\', "/")
    }

    /// Whether git has other bytes than these files hold now, by their content alone; `ids`: what it has.
    fn unseen(&self, ids: Vec<(&str, &str)>) -> Result<Vec<String>, String> {
        let mut odd = ids;
        // As git takes a file in, and then as it is: a file that was committed against its own rules is kept like that
        for raw in [None, Some("--no-filters")] {
            let mut left = std::mem::take(&mut odd).into_iter().peekable();
            while left.peek().is_some() {
                // Windows takes a command line of 32,767 characters
                let (mut some, mut len) = (Vec::new(), 0);
                while let Some(x) = left.next_if(|(p, _)| len == 0 || len + p.len() < 20_000) {
                    len += x.0.len() + 3;
                    some.push(x);
                }
                let ask: Vec<&str> = ["hash-object"].into_iter().chain(raw).chain(["--"]).chain(some.iter().map(|(p, _)| *p)).collect();
                let said = ok(self.git(&ask, &[], LONG_MS)?, UNREADABLE)?;
                let now: Vec<&str> = said.lines().collect();
                if now.len() != some.len() {
                    return Err(UNREADABLE.into());
                }
                odd.extend(some.into_iter().zip(now).filter(|((_, id), now)| id != now).map(|(x, _)| x));
            }
        }
        if odd.is_empty() {
            return Ok(vec![]);
        }
        // The index can explain the rest: git leaves the line ends of a file alone that was committed with others. So they are
        // taken in once more as `snap` does it
        let tmp = Tmp::new().map_err(|_| DATA_FAILED)?;
        let index = self.index(&tmp, "HEAD")?;
        by_bytes(&index)?;
        let env = [("GIT_INDEX_FILE", &*index.to_string_lossy())];
        // `100644 <id> 0<tab>path`, by the path in small letters: a file can be there in other capitals, or with two names
        let names = || -> Result<BTreeMap<String, Vec<(String, String)>>, String> {
            let said = ok(self.git(&["ls-files", "-s", "-z"], &env, LONG_MS)?, UNREADABLE)?;
            let mut all = BTreeMap::<_, Vec<_>>::new();
            for (id, p) in said.split('\0').filter_map(|l| l.split_once('\t')).filter_map(|(x, p)| Some((x.split(' ').nth(1)?, p))) {
                all.entry(p.to_lowercase()).or_default().push((p.into(), id.into()));
            }
            Ok(all)
        };
        // by the names the index has: `add` says nothing when it finds none, and leaves the old id there
        let had = names()?;
        let known = odd.iter().flat_map(|(p, _)| had.get(&p.to_lowercase()).into_iter().flatten());
        let list = tmp.0.join("paths");
        fs::write(&list, known.map(|(p, _)| format!(":(top,literal){p}\0")).collect::<String>()).map_err(|_| DATA_FAILED)?;
        let from = format!("--pathspec-from-file={}", list.to_string_lossy());
        ok(self.git(&["add", "-A", "--sparse", &from, "--pathspec-file-nul"], &env, LONG_MS)?, NOT_READ)?;
        // of two names it takes in only one: the other still says what was there before
        let now = names()?;
        let seen = |p: &str, id: &str| now.get(&p.to_lowercase()).is_some_and(|all| all.iter().all(|(_, x)| x == id));
        Ok(odd.into_iter().filter(|(p, id)| !seen(p, id)).map(|(p, _)| p.to_string()).collect())
    }

    /// Gives a file beside `path` a name nothing has yet. It is noted first: a note without the file does no harm.
    fn set_aside(&self, m: &Path, path: &str, from: &Path) -> Result<(), String> {
        let mut n = 1;
        loop {
            let to = from.with_extension(format!("saved{n}"));
            if to.symlink_metadata().is_err() {
                self.note(m, path, &to)?;
                match shift(from, &to) {
                    Ok(()) => return Ok(()),
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                    Err(_) => return Err(NOT_CLEARED.into()),
                }
            }
            n += 1;
        }
    }

    /// Notes for `kept` that `at` is a version of the user's file `path`.
    fn note(&self, m: &Path, path: &str, at: &Path) -> Result<(), String> {
        let at = self.within(at);
        let mut all = self.kept(m)?;
        if !all.iter().any(|k| k.at == at) {
            all.push(Kept { file: path.into(), at });
        }
        save(&kept_file(m), &json!(all).to_string())
    }

    /// What `clear` set aside and is still there.
    fn kept(&self, m: &Path) -> Result<Vec<Kept>, String> {
        let all = match fs::read(kept_file(m)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
            b => serde_json::from_slice::<Vec<Kept>>(&b.unwrap_or_default()),
        };
        // the list cannot be read: they are found by their names
        let Ok(all) = all else {
            return Ok(self.novas()?.into_iter().filter(|p| p.contains(".saved")).map(|at| Kept { file: at.clone(), at }).collect());
        };
        Ok(all.into_iter().filter(|k| Path::new(&self.top).join(&k.at).symlink_metadata().is_ok()).collect())
    }

    /// Writes the new files of `tree` into a folder of Nova's own, as a checkout would: with the line ends and filters of
    /// the project and the rules of `tree`.
    fn lay_out(&self, tmp: &Path, tree: &str, list: &BTreeMap<String, Entry>) -> Result<PathBuf, String> {
        let (out, index, paths) = (tmp.join("out"), tmp.join("index"), tmp.join("paths"));
        fs::create_dir(&out).map_err(|_| DATA_FAILED)?;
        let text: String = list.iter().filter(|(_, e)| e.how != 'D').map(|(p, _)| format!(":(top,literal){p}\0")).collect();
        if text.is_empty() {
            return Ok(out);
        }
        fs::write(&paths, text).map_err(|_| DATA_FAILED)?;
        let there = Repo { top: out.to_string_lossy().into_owned(), own: self.own.clone(), common: self.common.clone(), quiet: self.quiet.clone() };
        let (own, index) = (self.own.to_string_lossy(), index.to_string_lossy());
        let env = [("GIT_DIR", &*own), ("GIT_WORK_TREE", &*there.top), ("GIT_INDEX_FILE", &*index)];
        // every file, also outside the part of the project the user has on disk
        let whole = "core.sparseCheckout=false";
        ok(there.git(&["-c", whole, "read-tree", tree], &env, LONG_MS)?, UNREADABLE)?;
        let from = format!("--pathspec-from-file={}", paths.to_string_lossy());
        let ask = ["-c", whole, "restore", &format!("--source={tree}"), "--worktree", "--no-progress", &from, "--pathspec-file-nul"];
        let r = there.git(&ask, &env, LONG_MS)?;
        // a filter that is not `required` only warns, and the file would be as Git keeps it inside
        let raw = r.stderr.contains("external filter");
        const FAILED: &str = "Git could not write the files of the result. A filter of this project may not work.";
        ok(r, FAILED)?;
        let all = list.iter().filter(|(_, e)| e.how != 'D').all(|(p, _)| out.join(p).symlink_metadata().is_ok());
        if raw || !all { Err(FAILED.into()) } else { Ok(out) }
    }

    /// What is where the file `path` goes, or why it must not go there. `gone`: the files that go, and make way.
    fn in_the_way(&self, path: &str, how: char, gone: &BTreeSet<String>, inner: &[String]) -> Result<There, &'static str> {
        let top = Path::new(&self.top);
        let low = path.to_lowercase();
        if inner.iter().any(|i| low.starts_with(&i.to_lowercase())) {
            return Err("Its folder is a Git project of its own.");
        }
        for (i, _) in path.match_indices('/') {
            match fs::symlink_metadata(top.join(&path[..i])) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(There::Nothing),
                Err(_) => return Err(IN_USE),
                Ok(m) if m.is_dir() && !m.is_symlink() => {}
                Ok(_) if gone.contains(&path[..i].to_lowercase()) => return Ok(There::Nothing),
                Ok(m) => return Err(if m.is_symlink() { LINKED } else { HIDDEN }),
            }
        }
        let at = top.join(path);
        match fs::symlink_metadata(&at) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(There::Nothing),
            Err(_) => Err(IN_USE),
            Ok(m) if m.is_dir() && !m.is_symlink() => {
                if goes(&at, &low, gone) { Ok(There::Nothing) } else { Err(HIDDEN) }
            }
            // the same file under a name with other capital letters makes way
            Ok(_) if how == 'A' && gone.contains(&low) => Ok(There::Nothing),
            Ok(_) if how == 'A' => Err(HIDDEN),
            Ok(_) => look_at(&at).map_err(|_| IN_USE),
        }
    }
}

/// Whether all of a folder goes, so that a file can take its place.
fn goes(dir: &Path, low: &str, gone: &BTreeSet<String>) -> bool {
    let Ok(l) = fs::read_dir(dir) else { return false };
    let l: Vec<_> = l.collect();
    !l.is_empty()
        && l.into_iter().all(|e| {
            let Ok(e) = e else { return false };
            let name = format!("{low}/{}", e.file_name().to_string_lossy().to_lowercase());
            gone.contains(&name) || (e.file_type().is_ok_and(|t| t.is_dir()) && goes(&e.path(), &name, gone))
        })
}

fn look_at(at: &Path) -> io::Result<There> {
    match fs::symlink_metadata(at) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(There::Nothing),
        Err(e) => Err(e),
        Ok(m) if m.is_symlink() => Ok(There::Link(fs::read_link(at)?)),
        Ok(_) => Ok(There::File(hash(&fs::read(at)?))),
    }
}

/// Deletes what is at `at` if it is exactly `it`, and nobody can change it in between. `false`: it is something else.
fn drop_same(at: &Path, it: &There) -> Result<bool, &'static str> {
    match hold(at, &Step { path: String::new(), new: None, was: it.clone(), aside: None })? {
        Some(Some(f)) => delete(f).map(|()| true).map_err(|_| IN_USE),
        _ => Ok(false),
    }
}

/// Holds a file or link of the project so that no other program can write to it, for as long as the handle lives; one that
/// goes can also not be deleted, moved or replaced. `Ok(None)`: it is not what was there before. The error says why it
/// cannot be written; nothing has changed then.
fn hold(at: &Path, s: &Step) -> Result<Option<Option<File>>, &'static str> {
    // a new file: `write` never goes over one that appears after this
    if s.was == There::Nothing {
        return Ok(Some(None));
    }
    let link = matches!(s.was, There::Link(_));
    // Windows replaces and moves a file only by its name, so that must stay allowed there
    let replaced = s.new.is_some() || s.aside.is_some();
    let mut how = File::options();
    how.access_mode(FILE_GENERIC_READ.0 | DELETE.0).share_mode(FILE_SHARE_READ.0 | if replaced { FILE_SHARE_DELETE.0 } else { 0 });
    if link {
        // the link itself, not what it leads to
        how.custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0);
    } else if fs::metadata(at).is_ok_and(|m| m.permissions().readonly()) {
        return Err("It is read-only.");
    }
    // a virus scanner or an indexer has it open for a moment
    let mut tries = 0;
    let mut f = loop {
        match how.open(at) {
            Ok(f) => break f,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) if tries == 5 => return Err(if e.raw_os_error() == Some(5) { "Windows does not let Nova change it." } else { IN_USE }),
            Err(_) => std::thread::sleep(Duration::from_millis(60)),
        }
        tries += 1;
    };
    let same = if let There::File(was) = &s.was {
        let mut b = Vec::new();
        f.read_to_end(&mut b).map_err(|_| IN_USE)?;
        // through a link that came meanwhile it would be another file
        hash(&b) == *was && !is_link(at)
    } else {
        look_at(at).map_err(|_| IN_USE)? == s.was
    };
    Ok(same.then_some(Some(f)))
}

/// Writes or deletes one file of the project. The error says what is there now.
///
/// A new version is made beside the file first, and then takes its place: at no moment, also when Nova or the PC stops, is
/// there half a file.
fn write(top: &Path, s: &Step, held: Option<File>) -> Result<(), String> {
    let at = top.join(&s.path);
    let Some(new) = &s.new else {
        if let Some(f) = held {
            delete(f).map_err(|_| NOT_DELETED)?;
        }
        drop_folders(top, &s.path);
        return if at.symlink_metadata().is_ok() { Err(STAYED.into()) } else { Ok(()) };
    };
    if !is_free(&at, &s.was) {
        return Err(TAKEN_BESIDE.into());
    }
    let (whole, _, part) = beside(&at);
    let made = (|| {
        let up = at.parent().unwrap_or(top);
        fs::create_dir_all(up)?;
        if is_link(new) {
            let to = fs::read_link(new)?;
            return if up.join(&to).is_dir() { symlink_dir(to, &whole) } else { symlink_file(to, &whole) };
        }
        let b = fs::read(new)?;
        #[cfg(test)]
        tests::tick()?;
        let mut f = File::create_new(&part)?;
        // on the disk before it gets its name, or a power cut could leave an empty file there
        let done = f.write_all(&b).and_then(|()| f.sync_all());
        drop(f);
        // under this name nothing is ever half
        done.and_then(|()| shift(&part, &whole)).inspect_err(|_| {
            let _ = fs::remove_file(&part);
        })
    })();
    let not = if s.was == There::Nothing { NOT_MADE } else { NOT_WRITTEN };
    let ours = made.and_then(|()| look_at(&whole)).map_err(|_| not)?;
    if s.was != There::Nothing {
        return swap(&at, &s.was, &ours, held).map_err(Into::into);
    }
    shift(&whole, &at).map_err(|e| {
        let _ = drop_same(&whole, &ours);
        if e.kind() == io::ErrorKind::AlreadyExists { HIDDEN } else { NOT_MADE }.into()
    })
}

/// Gives a file that goes the name `old`, so that something new can have its place. `hold` has it, so nobody writes into it;
/// but another program can still put its own file there. That one goes back.
fn step_aside(top: &Path, s: &Step, old: &Path) -> Result<(), &'static str> {
    let at = top.join(&s.path);
    shift(&at, old).map_err(|_| IN_USE)?;
    if look_at(old).is_ok_and(|t| t == s.was) {
        drop_folders(top, &s.path);
        return Ok(());
    }
    // when it cannot, `clear` finds it
    let _ = shift(old, &at);
    Err(SAVED)
}

/// Removes the folders above `path` that are empty now, as git does it; `remove_dir` refuses any other.
fn drop_folders(top: &Path, path: &str) {
    for up in Path::new(path).ancestors().skip(1).filter(|a| !a.as_os_str().is_empty()) {
        #[cfg(test)]
        if tests::tick().is_err() {
            break;
        }
        if fs::remove_dir(top.join(up)).is_err() {
            break;
        }
    }
}

/// Removes a folder in which there is no file, only more of such folders; of any other only those.
fn drop_empty(dir: &Path) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())) {
        drop_empty(&e.path());
    }
    let _ = fs::remove_dir(dir);
}

/// Where the new version of a file waits, where the old one goes while they change places, and where the new one is made: in
/// its folder, as Windows replaces a file only with one on the same drive. Only the last can hold half a file, and it never
/// holds anything but Nova's.
fn beside(at: &Path) -> (PathBuf, PathBuf, PathBuf) {
    let name = at.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let name = format!(".nova-{}", &hash(name.as_bytes())[..16]);
    (at.with_file_name(format!("{name}.new")), at.with_file_name(format!("{name}.old")), at.with_file_name(format!("{name}.part")))
}

/// Whether nothing has the names `beside` gives a file: Windows would write over it without a word. One that is new has no old
/// version; there one with other capital letters may wait, whose place it takes.
fn is_free(at: &Path, was: &There) -> bool {
    let (new, old, part) = beside(at);
    is_nothing(&new) && is_nothing(&part) && (*was == There::Nothing || is_nothing(&old))
}

fn is_nothing(at: &Path) -> bool {
    at.symlink_metadata().is_err_and(|e| matches!(e.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory))
}

/// The project as it was before the first of the calls that together write one result.
fn first_before(m: &Path) -> Option<String> {
    let c = fs::read_to_string(before_file(m)).ok()?;
    (part_file(m).exists() && valid_commit(&c).is_ok()).then_some(c)
}

/// Puts the new version beside `at`, which is `ours`, in its place. What was there must be `was`: when another program put
/// its own file there at the last moment, that one goes back. What stays beside it is for `clear`.
fn swap(at: &Path, was: &There, ours: &There, held: Option<File>) -> Result<(), &'static str> {
    let (new, old, _) = beside(at);
    let is = |p: &Path, it: &There| look_at(p).is_ok_and(|t| t == *it);
    // nobody writes into the old one while `held` lives
    let done = replace(at, &new, &old);
    let right = is(&old, was);
    drop(held);
    if done.is_err() {
        let _ = drop_same(&new, ours);
        return Err(if is(at, was) {
            NOT_WRITTEN
        } else if is(at, &There::Nothing) && right {
            MISSING
        } else {
            SAVED
        });
    }
    if right {
        // what it held is in the new one: that was made from it
        let _ = drop_same(&old, was);
        return Ok(());
    }
    // now `new` gets what Nova wrote, unless there was one more save
    if replace(at, &old, &new).is_err() || !drop_same(&new, ours).unwrap_or(false) {
        return Err(BESIDE);
    }
    Err(SAVED)
}

/// Puts `new` in the place of `at`, which becomes `old`. For a file the rights, attributes, streams and creation time stay
/// those of `at`. After an error the names are as they were, or `at` is still `old`.
fn replace(at: &Path, new: &Path, old: &Path) -> io::Result<()> {
    #[cfg(test)]
    tests::tick()?;
    if is_link(at) || is_link(new) {
        // Windows would replace what a link leads to
        shift(at, old)?;
        return shift(new, at).inspect_err(|_| {
            let _ = shift(old, at);
        });
    }
    // by the name it has on the disk: the capital letters are the user's
    let (a, n, o) = (HSTRING::from(fs::canonicalize(at)?.as_os_str()), wide(new)?, wide(old)?);
    let mut tries = 0;
    loop {
        // SAFETY: three strings that live as long as the call
        if unsafe { ReplaceFileW(&a, &n, &o, REPLACE_FILE_FLAGS(0), None, None) }.is_ok() {
            return Ok(());
        }
        let e = io::Error::last_os_error();
        // ERROR_UNABLE_TO_MOVE_REPLACEMENT_2: the old one has its new name already
        if e.raw_os_error() == Some(1177) {
            shift(old, at)?;
        }
        // a virus scanner or an indexer has one open for a moment
        if tries == 5 || !at.exists() {
            return Err(e);
        }
        tries += 1;
        std::thread::sleep(Duration::from_millis(60));
    }
}

/// Gives a file or link another name, never over one that is there.
fn shift(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(test)]
    tests::tick()?;
    let (f, t) = (wide(from)?, wide(to)?);
    // SAFETY: two strings that live as long as the call
    unsafe { MoveFileExW(&f, &t, MOVE_FILE_FLAGS(0)) }.map_err(|_| io::Error::last_os_error())
}

/// A path as Windows takes it at any length.
fn wide(at: &Path) -> io::Result<HSTRING> {
    let (Some(up), Some(name)) = (at.parent(), at.file_name()) else { return Err(io::ErrorKind::InvalidInput.into()) };
    Ok(HSTRING::from(fs::canonicalize(up)?.join(name).as_os_str()))
}

/// Deletes exactly the file or link behind this handle, not what has its name by now.
fn delete(f: File) -> io::Result<()> {
    #[cfg(test)]
    tests::tick()?;
    let h = HANDLE(f.as_raw_handle());
    // the name is free at once, also while another program still reads the file
    let how = FILE_DISPOSITION_FLAG_DELETE.0 | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS.0;
    let now = FILE_DISPOSITION_INFO_EX { Flags: FILE_DISPOSITION_INFO_EX_FLAGS(how) };
    // SAFETY: the handle is open, and each struct is the one its class takes
    let done = unsafe { SetFileInformationByHandle(h, FileDispositionInfoEx, (&raw const now).cast(), size_of_val(&now) as u32) };
    if done.is_err() {
        // a drive that does not know that way
        let old = FILE_DISPOSITION_INFO { DeleteFile: true };
        // SAFETY: as above
        unsafe { SetFileInformationByHandle(h, FileDispositionInfo, (&raw const old).cast(), size_of_val(&old) as u32) }
            .map_err(|_| io::Error::last_os_error())?;
    }
    Ok(())
}

// ---- the files beside a worktree -----------------------------------------------------

fn before_file(dir: &Path) -> PathBuf {
    dir.with_extension("before")
}
fn good_file(dir: &Path) -> PathBuf {
    dir.with_extension("good")
}
/// There while the files of `m` are changed: until it is gone nothing may be taken from them.
fn half_file(dir: &Path) -> PathBuf {
    dir.with_extension("half")
}
fn is_half(dir: &Path) -> bool {
    !half_file(dir).symlink_metadata().is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
}
/// There from the first file a `result` writes until one has written all of them: `m.before` is the way back for them all.
fn part_file(dir: &Path) -> PathBuf {
    dir.with_extension("part")
}
/// Whether the project got the whole of `commit`, the head of `m`: `m.put` alone says only that it was begun.
fn is_put(m: &Path, commit: &str) -> bool {
    !part_file(m).exists() && !writing_file(m).exists() && fs::read_to_string(put_file(m)).is_ok_and(|c| c == commit)
}
/// The files of other programs that `clear` set aside.
fn kept_file(dir: &Path) -> PathBuf {
    dir.with_extension("kept")
}
/// The head that was last put into the project.
fn put_file(dir: &Path) -> PathBuf {
    dir.with_extension("put")
}
/// There while `result` writes: the files, each with the hash of what was there.
fn writing_file(dir: &Path) -> PathBuf {
    dir.with_extension("writing")
}
fn head_file(dir: &Path) -> PathBuf {
    dir.with_extension("head")
}
fn clash_file(dir: &Path) -> PathBuf {
    dir.with_extension("clash")
}
fn taken_file(dir: &Path) -> PathBuf {
    dir.with_extension("taken")
}
/// There while `next` works: the snapshot of the worktree before, and the commit it gets.
fn next_file(dir: &Path) -> PathBuf {
    dir.with_extension("next")
}

/// Writes a file whole or not at all, also when Nova ends or the power goes meanwhile. It is on the disk when this is done:
/// what is noted here has to be known before the project changes.
fn save(at: &Path, text: &str) -> Result<(), String> {
    #[cfg(test)]
    tests::tick().map_err(|_| DATA_FAILED)?;
    let new = at.with_extension("saving");
    // what a crash left; or a link an agent put there, which would lead the text into a file of the user's
    let _ = unlink(std::slice::from_ref(&new));
    let made = File::create_new(&new).and_then(|mut f| {
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
        fs::rename(&new, at)?;
        // and the new name
        f.sync_all()
    });
    made.map_err(|_| DATA_FAILED.into())
}

/// Notes a version of the project that the team's work contains, or that contains it.
fn note_taken(m: &Path, commit: &str) -> Result<(), String> {
    let had = fs::read_to_string(taken_file(m)).unwrap_or_default();
    if had.lines().last() == Some(commit) {
        return Ok(());
    }
    save(&taken_file(m), &format!("{had}{commit}\n"))
}

/// The head of `m` before the last merge or the last try; before any the commit it began with.
fn good_head(m: &Path) -> Result<String, String> {
    let c = match fs::read_to_string(good_file(m)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => fs::read_to_string(start_file(m)),
        c => c,
    }
    .map_err(|_| NOT_A_TREE)?;
    valid_commit(&c).map_err(|_| NOT_A_TREE)?;
    Ok(c)
}

// ---- mockups -------------------------------------------------------------------------
//
// A builder saves its mockups in its own worktree, where the user does not look. Git is not asked: a project may ignore them.

/// Where agents save mockups, at the top of a project (`MOCKUPS_NOTE` in agents.rs).
const MOCKUPS: &[&str] = &["mockups", "mocks"];
/// More files and folders than this are not looked at: no folder of mockups has as many.
const MOCKUPS_MOST: usize = 20_000;
/// The largest file that is copied, and the most that one copy takes, in bytes.
#[derive(Clone, Copy)]
struct Caps {
    one: u64,
    all: u64,
}
const CAPS: Caps = Caps { one: 64 << 20, all: 256 << 20 };
const NO_MOCKUPS: &str = "Nova could not put the mockups into the project's mockups folder.";

fn millis(t: SystemTime) -> u64 {
    t.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// Every mockup (HTML file) in a worktree, with forward slashes, in order.
pub fn mockups(dir: &str) -> Vec<String> {
    mock_files(Path::new(dir), MOCKUPS_MOST).0.into_iter().filter(MockFile::is_page).map(|f| f.path).collect()
}

/// A file in one of the folders for mockups.
struct MockFile {
    path: String,
    len: u64,
    /// When it was saved or made, the later one.
    at: u64,
}

impl MockFile {
    fn is_page(&self) -> bool {
        let p = self.path.to_ascii_lowercase();
        p.ends_with(".html") || p.ends_with(".htm")
    }

    /// Its folder, with a slash at the end.
    fn folder(&self) -> &str {
        &self.path[..self.path.rfind('/').map_or(0, |i| i + 1)]
    }
}

/// Every file in the folders for mockups, in order, and whether there are more than `most` files and folders, so that some
/// were not looked at. Never through a link.
fn mock_files(dir: &Path, most: usize) -> (Vec<MockFile>, bool) {
    let mut out = Vec::new();
    let mut todo: Vec<String> = MOCKUPS.iter().map(|x| x.to_string()).collect();
    let (mut seen, mut more) = (0, false);
    'all: while let Some(at) = todo.pop() {
        let full = dir.join(&at);
        if is_link(&full) {
            continue;
        }
        for e in fs::read_dir(&full).into_iter().flatten().flatten() {
            if seen == most {
                more = true;
                tracing::warn!(area = "team", seen, "mockups: too many files, not all were looked at");
                break 'all;
            }
            seen += 1;
            let (Ok(m), Some(name)) = (fs::symlink_metadata(e.path()), e.file_name().to_str().map(String::from)) else { continue };
            let path = format!("{at}/{name}");
            if m.is_dir() && !m.is_symlink() {
                if !name.starts_with('.') && name != "node_modules" {
                    todo.push(path);
                }
            } else if m.is_file() {
                // a copy keeps the time of its original, and only its own beginning is new
                let at = [m.modified(), m.created()].into_iter().flatten().map(millis).max().unwrap_or(0);
                out.push(MockFile { path, len: m.len(), at });
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    (out, more)
}

/// A mockup, and where its copy is in the project; empty when it could not be copied.
#[derive(Debug, PartialEq, Serialize)]
pub struct Copied {
    pub file: String,
    pub at: String,
}

/// Copies these mockups (`pages`, as `mockups` names them) of a builder's worktree `dir` into the project's own
/// `mockups/<folder>/`, where Nova's preview shows them, and names them. What they can load comes along: the preview gives a
/// page the files of its own folder and below. A page that is there already, or in one of the numbered folders below, is not
/// copied again when all it can load is the same there too: another page beside it counts for nothing. Never over a file:
/// when one is in the way that is not the same, all that have to be copied go into `mockups/<folder>/2/` (3 and so on), so
/// that they stay together.
pub fn mockups_copy(dir: &str, pages: &[String], top: &str, folder: &str) -> Result<Vec<Copied>, String> {
    copy_mockups(dir, pages, top, folder, CAPS)
}

fn copy_mockups(dir: &str, pages: &[String], top: &str, folder: &str, caps: Caps) -> Result<Vec<Copied>, String> {
    if !Path::new(top).is_absolute() || !Path::new(top).is_dir() {
        return Err("This folder was not found.".into());
    }
    let mut parts = Path::new(folder).components();
    let one = matches!((parts.next(), parts.next()), (Some(Component::Normal(x)), None) if x == folder);
    if !one || folder.contains(':') || folder.ends_with(['.', ' ']) || is_device(folder) {
        return Err(NO_MOCKUPS.into());
    }
    let g = Repo::open(top)?;
    let dir = own_tree(dir)?;
    // a worktree of a team is no project of the user's
    if Path::new(&real(Path::new(top))).starts_with(real(&root())) {
        return Err(NOT_TOP.into());
    }
    g.worktree(&dir)?;
    let top = Path::new(top);
    let root = top.join("mockups").join(folder);
    if is_link(&top.join("mockups")) || is_link(&root) {
        return Err(NO_MOCKUPS.into());
    }
    let there = mock_files(&dir, MOCKUPS_MOST).0;
    // only what is a mockup of this worktree, whatever was asked for
    let pages: Vec<&MockFile> = there.iter().filter(|f| f.is_page() && pages.contains(&f.path)).collect();
    // where a file comes from, and its name in the copy
    let split = |p: &str| match p.strip_prefix("mockups/") {
        Some(x) => (dir.join("mockups"), x.to_string()),
        None => (dir.clone(), p.to_string()),
    };
    let numbered = |n: usize| if n == 1 { root.clone() } else { root.join(n.to_string()) };
    // no link and no file where one of its folders has to be
    let open = |to: &Path, name: &str| {
        Path::new(name).ancestors().skip(1).all(|a| fs::symlink_metadata(to.join(a)).map_or(true, |m| m.is_dir() && !m.is_symlink()))
    };
    let same = |f: &MockFile, to: &Path| {
        let (from, name) = split(&f.path);
        let (a, b) = (from.join(&name), to.join(&name));
        // one that is too large is never copied, so it is not read either
        let len = |p: &Path| fs::symlink_metadata(p).ok().filter(|m| m.is_file() && m.len() <= caps.one).map(|m| m.len());
        open(to, &name) && len(&b).is_some() && len(&a) == len(&b) && matches!((fs::read(a), fs::read(b)), (Ok(a), Ok(b)) if a == b)
    };
    // before anything is copied: each file is read once for a folder, however many pages can load it
    let known = RefCell::new(HashMap::new());
    let was = |f: &MockFile, n: usize| {
        let key = (f.path.clone(), n);
        let k = known.borrow().get(&key).copied();
        k.unwrap_or_else(|| {
            let is = same(f, &numbered(n));
            known.borrow_mut().insert(key, is);
            is
        })
    };
    let free = |f: &MockFile, n: usize| {
        let (to, name) = (numbered(n), split(&f.path).1);
        open(&to, &name) && fs::symlink_metadata(to.join(&name)).is_err_and(|e| e.kind() == io::ErrorKind::NotFound) || was(f, n)
    };
    let loads = |p: &MockFile, f: &MockFile| !f.is_page() && f.path.starts_with(p.folder());
    let is = |p: &MockFile, n: usize| was(p, n) && there.iter().filter(|f| loads(p, f)).all(|f| was(f, n));
    let places: Vec<Option<usize>> = pages.iter().map(|p| (1..100).find(|n| is(p, *n))).collect();
    let new: Vec<&MockFile> = pages.iter().zip(&places).filter(|(_, n)| n.is_none()).map(|(p, _)| *p).collect();
    // as far as the size goes: the pages first, then what they can load, the newest first
    let mut all: Vec<&MockFile> = there.iter().filter(|f| new.iter().any(|p| p.path == f.path || loads(p, f))).collect();
    all.sort_by_key(|f| if f.is_page() { (0, Reverse(0)) } else { (1, Reverse(f.at)) });
    let (n, mut size) = (all.len(), 0);
    all.retain(|f| {
        let fits = f.len <= caps.one && size + f.len <= caps.all;
        size += if fits { f.len } else { 0 };
        fits
    });
    if all.len() < n {
        tracing::warn!(area = "team", files = n, left = n - all.len(), "mockups: some are too large to copy");
    }
    let to = (1..100).find(|n| all.iter().all(|f| free(f, *n))).ok_or(NO_MOCKUPS)?;
    for f in &all {
        let (from, name) = split(&f.path);
        // one that cannot be copied is told below
        let _ = copy_new(&from, &numbered(to), &name);
    }
    Ok(pages
        .iter()
        .zip(places)
        .map(|(p, place)| {
            let n = place.unwrap_or(to);
            let sub = if n == 1 { String::new() } else { format!("{n}/") };
            let at = if place.is_some() || same(p, &numbered(n)) { format!("mockups/{folder}/{sub}{}", split(&p.path).1) } else { String::new() };
            Copied { file: p.path.clone(), at }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::fs;
    use std::path::Path;
    use std::process::Command;
    use std::time::{Duration, SystemTime};

    /// `remove`, where only it matters whether the worktree is gone.
    fn remove(top: &str, team: &str, name: &str, force: bool) -> Result<bool, String> {
        super::remove(top, team, name, force).map(|r| r.gone)
    }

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

    /// A folder with a project in it and Nova's data beside it.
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
            DATA.set(dir.path().join("Nova data"));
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
            self.dir.path().join("Nova data")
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
    #[track_caller]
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
            if is_link(&p) {
                out.insert(p.clone(), (s(&fs::read_link(&p).unwrap()).into(), SystemTime::UNIX_EPOCH));
            } else if e.file_type().unwrap().is_dir() {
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
        // `--all` also names each worktree's own HEAD, which is Nova's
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
        // Nova is the author, and nothing of the user's is in the way
        assert_eq!(git(&l.top, &["log", "-1", "--format=%an %cn", &c]).trim(), "Nova Nova");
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
        // only into a worktree of Nova's of this project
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
        // what it began with is not known: Nova cannot tell, so it stays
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
        assert_eq!(can(l.t()), Ok(Fit { inner: 0 }));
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
        assert_eq!(can(l.t()), Ok(Fit { inner: 1 }));
        git(&l.top, &["add", "sub"]);
        assert!(can(l.t()).unwrap_err().contains("submodules"));
    }

    /// Names Windows cannot keep apart, as a repository from another system may have them: never merged, so never begun.
    #[test]
    fn what_git_ignores_is_not_in_a_copy() {
        let l = Lab::new();
        l.put(".gitignore", "own.json\nkept.json\n");
        for f in ["own.json", "kept.json", "new.json"] {
            l.put(f, "{}\n");
        }
        git(&l.top, &["add", "-f", "kept.json"]);
        assert_eq!(["own.json", "kept.json", "new.json"].map(|f| in_copies(l.t(), f)), [false, true, true]);
    }

    #[test]
    fn names_that_differ_only_in_capital_letters_are_refused() {
        let add = |l: &Lab, name: &str| {
            let id = git(&l.top, &["rev-parse", "HEAD:a.txt"]);
            git(&l.top, &["update-index", "--add", "--cacheinfo", &format!("100644,{},{name}", id.trim())]);
        };
        // not committed yet, committed, in a folder, in other letters than a to z, and a file named as a folder
        for name in ["A.txt", "SRC/C.txt", "\u{c4}.txt", "Src"] {
            let l = Lab::new();
            l.put("\u{e4}.txt", "x\n");
            l.commit("second");
            assert_eq!(can(l.t()), Ok(Fit { inner: 0 }));
            add(&l, name);
            assert_eq!(can(l.t()), Err(TWINS.into()), "{name}");
            git(&l.top, &["commit", "--quiet", "-m", "twins"]);
            assert_eq!(can(l.t()), Err(TWINS.into()), "{name}");
        }
        // a folder in two spellings is one folder with other files, and a new file of its own is no twin
        let l = Lab::new();
        add(&l, "SRC/other.txt");
        l.put("new.txt", "x\n");
        assert_eq!(can(l.t()), Ok(Fit { inner: 0 }));
    }

    /// What `can` costs on a large project: `cargo test --lib -- --ignored --nocapture what_can_costs`.
    #[test]
    #[ignore]
    fn what_can_costs() {
        let l = Lab::new();
        let id = git(&l.top, &["rev-parse", "HEAD:a.txt"]);
        let mut list = String::new();
        for n in 0..300_000 {
            list += &format!("100644 {}\tpackages/part{:03}/src/folder{:02}/a_file_with_a_name_{n}.ts\n", id.trim(), n % 500, n % 37);
        }
        let file = l.dir.path().join("list");
        fs::write(&file, list).unwrap();
        let ok = std::process::Command::new("git").args(["update-index", "--index-info"]).current_dir(&l.top).stdin(File::open(&file).unwrap()).status().unwrap();
        assert!(ok.success());
        for _ in 0..3 {
            let t = std::time::Instant::now();
            assert!(can(l.t()).is_ok());
            println!("can, 300,000 files in the index: {:?}", t.elapsed());
        }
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
            assert_eq!(can(l.t()), Ok(Fit { inner: 0 }));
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
        // the start window can say so
        assert_eq!(can(l.t()), Ok(Fit { inner: 2 }));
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

    /// Gives every file at the top an old time, so git trusts what its index says about them.
    fn age(top: &Path) {
        for e in fs::read_dir(top).unwrap().flatten().filter(|e| e.path().is_file()) {
            fs::File::options().write(true).open(e.path()).unwrap().set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000)).unwrap();
        }
    }

    /// Committed before the rules for them were: git does not look at them again, but a fresh worktree would.
    #[test]
    fn files_that_do_not_match_their_own_rules_are_no_change() {
        let l = Lab::new();
        for i in 0..50 {
            l.put(&format!("f{i}.txt"), "one\r\ntwo\r\n");
        }
        l.put("raw.big", "hello\n");
        l.put("eol.md", "one\r\n");
        age(&l.top);
        l.commit("as they are");
        l.put(".gitattributes", "*.txt text\n*.big filter=swap\n*.md eol=lf\n");
        for (k, v) in [("clean", "tr a-z A-Z"), ("smudge", "tr A-Z a-z"), ("required", "true")] {
            git(&l.top, &["config", &format!("filter.swap.{k}"), v]);
        }
        age(&l.top);
        git(&l.top, &["add", ".gitattributes"]);
        git(&l.top, &["commit", "--quiet", "-m", "the rules"]);
        assert_eq!(git(&l.top, &["status", "--porcelain"]), "");
        let before = state(&l.top);
        for n in ["b1", "b2"] {
            let (d, c) = l.tree(n);
            assert_eq!(changed(s(&d), &c).unwrap(), Vec::<String>::new());
            assert_eq!(read(d.join("raw.big")), "hello\n");
            put(&d, "raw.big", "bye\n");
            assert_eq!(changed(s(&d), &c).unwrap(), ["raw.big"]);
            put(&d, "raw.big", "hello\n");
            assert_eq!(remove(l.t(), "t1", n, false), Ok(true));
        }
        same(&l.top, &before);
    }

    /// CRLF committed with Git for Windows' own setting is stable as it is: the snapshot is still the user's commit.
    #[test]
    fn committed_crlf_without_rules_stays() {
        let l = Lab::empty("proj");
        l.put("a.txt", "one\r\n");
        l.commit("first");
        l.put(".gitattributes", "*.big text\n*.txt text=auto\n");
        l.put("x.big", "x\n");
        l.commit("second");
        git(&l.top, &["config", "core.autocrlf", "true"]);
        let (d, c) = l.tree("b1");
        assert_eq!(c, l.head());
        assert!(changed(s(&d), &c).unwrap().is_empty());
        assert_eq!(read(d.join("a.txt")), "one\r\n");
    }

    #[test]
    fn env_work_is_kept() {
        let l = Lab::new();
        l.put(".env", "K=1");
        l.put("app/.env.local", "K=2");
        let (d, _) = l.tree("b1");
        assert_eq!(ready(l.t(), s(&d)), Ok(2));
        // changed by the agent, new, and new in a folder of its own
        for (f, back) in [(".env", Some("K=1")), (".env.test", None), ("new/.env", None)] {
            put(&d, f, "agent");
            assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false), "{f}");
            assert_eq!(read(d.join(f)), "agent");
            match back {
                Some(t) => put(&d, f, t),
                None => fs::remove_file(d.join(f)).unwrap(),
            }
        }
        // the user's own later edit is not the agent's work, nor is build output; a second look copies what is new
        l.put(".env", "K=mine");
        l.put(".env.more", "K=3");
        assert_eq!(ready(l.t(), s(&d)), Ok(1));
        put(&d, "target/out.txt", "x");
        put(&d, "debug.log", "x");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        assert_eq!(read(l.top.join(".env")), "K=mine");
        assert!(!l.data().join("worktrees/t1").exists());
        // never made ready, so any is the agent's
        let (d, _) = l.tree("b1");
        put(&d, ".env", "K=mine");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
    }

    /// `assume-unchanged` and `skip-worktree` hide an edit from git, not from the project.
    #[test]
    fn hidden_edits_are_in_the_snapshot() {
        let l = Lab::new();
        l.put("קובץ.txt", "1\n");
        l.put("gone.txt", "1\n");
        l.commit("second");
        git(&l.top, &["update-index", "--assume-unchanged", "a.txt", "קובץ.txt"]);
        git(&l.top, &["update-index", "--skip-worktree", "b.txt", "gone.txt"]);
        git(&l.top, &["update-index", "--assume-unchanged", "--skip-worktree", "src/c.txt"]);
        for f in ["a.txt", "קובץ.txt", "b.txt", "src/c.txt"] {
            l.put(f, "hidden\n");
        }
        fs::remove_file(l.top.join("gone.txt")).unwrap();
        assert_eq!(git(&l.top, &["status", "--porcelain"]), "");
        let before = state(&l.top);
        let flags = git(&l.top, &["ls-files", "-v"]);
        let (d, _) = l.tree("b1");
        assert_eq!(changed(s(&d), &l.head()).unwrap(), ["a.txt", "b.txt", "src/c.txt", "קובץ.txt"]);
        same(&l.top, &before);
        assert_eq!(git(&l.top, &["ls-files", "-v"]), flags);
        // an agent cannot hide its work from `remove` this way
        git(&d, &["update-index", "--assume-unchanged", "a.txt"]);
        put(&d, "a.txt", "agent\n");
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
    }

    /// A setting that hides every edit, and more files than one command line holds.
    #[test]
    fn hidden_edits_of_many_files() {
        let l = Lab::new();
        git(&l.top, &["config", "core.ignoreStat", "true"]);
        let name = |i: usize| format!("{}{i:03}.txt", "long".repeat(25));
        (0..400).for_each(|i| l.put(&name(i), "1\n"));
        l.commit("many");
        assert!(git(&l.top, &["ls-files", "-v"]).lines().filter(|x| x.starts_with('h')).count() >= 400);
        (0..400).for_each(|i| l.put(&name(i), "22\n"));
        let before = state(&l.top);
        let (d, c) = l.tree("b1");
        same(&l.top, &before);
        assert_eq!(changed(s(&d), &l.head()).unwrap().len(), 400);
        put(&d, "a.txt", "agent\n");
        assert_eq!(changed(s(&d), &c).unwrap(), ["a.txt"]);
    }

    #[test]
    fn a_hidden_edit_in_a_sparse_project() {
        let l = Lab::new();
        l.put("out/x.txt", "x\n");
        l.put("out/y.txt", "y\n");
        l.commit("second");
        git(&l.top, &["sparse-checkout", "set", "src"]);
        // the user put one back by hand
        l.put("out/y.txt", "mine\n");
        let before = state(&l.top);
        let c = snapshot(l.t()).unwrap();
        same(&l.top, &before);
        assert_eq!(git(&l.top, &["diff-tree", "-r", "--name-status", "HEAD", &c]), "M\tout/y.txt\n");
    }

    /// Nova was ended while git made the worktree: git keeps it locked.
    #[test]
    fn an_add_that_was_cut_off_can_be_removed() {
        let l = Lab::new();
        let (d, c) = l.tree("b1");
        let lock = l.top.join(".git/worktrees/b1/locked");
        fs::write(&lock, "initializing").unwrap();
        // it was finished: whoever locked it, it is not a cut off one
        assert!(remove(l.t(), "t1", "b1", true).is_err());
        fs::remove_file(d.with_extension("start")).unwrap();
        fs::remove_file(d.join("b.txt")).unwrap();
        // still being made
        let held = making(&d).unwrap();
        assert!(remove(l.t(), "t1", "b1", true).is_err());
        assert!(d.join("a.txt").exists());
        drop(held);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        assert!(!l.data().join("worktrees/t1").exists());
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 1);
        // locked by somebody else, for a reason of their own
        add(l.t(), "t1", "b1", &c).unwrap();
        fs::write(&lock, "mine").unwrap();
        fs::remove_file(d.with_extension("start")).unwrap();
        assert!(remove(l.t(), "t1", "b1", true).is_err());
        assert!(d.join("a.txt").exists());
        // cut off before git began
        let empty = l.data().join("worktrees/t2/b1");
        fs::create_dir_all(&empty).unwrap();
        assert_eq!(remove(l.t(), "t2", "b1", false), Ok(true));
        assert!(!empty.exists());
    }

    /// A program that runs from the worktree: nothing is half deleted.
    #[test]
    fn remove_waits_for_a_program_that_runs_from_there() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        put(&d, "node_modules/p/fixed.txt", "x");
        let fixed = d.join("node_modules/p/fixed.txt");
        let mut p = fs::metadata(&fixed).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&fixed, p).unwrap();
        let exe = d.join("node_modules/p/tool.exe");
        fs::copy(Path::new(&std::env::var("SystemRoot").unwrap()).join("System32/ping.exe"), &exe).unwrap();
        let mut run = Command::new(&exe).args(["-n", "30", "127.0.0.1"]).current_dir(&l.top).stdout(std::process::Stdio::null()).spawn().unwrap();
        std::thread::sleep(Duration::from_millis(300));
        assert!(run.try_wait().unwrap().is_none(), "it runs");
        let r = remove(l.t(), "t1", "b1", true);
        run.kill().unwrap();
        run.wait().unwrap();
        assert!(r.is_err());
        assert!(d.join("a.txt").exists() && d.join(".git").exists() && exe.exists());
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 2);
        // a file that is read-only is no program
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
    }

    /// Git stopped half way and forgot the worktree: what is left is Nova's own.
    #[test]
    fn remove_finishes_what_git_left() {
        let l = Lab::new();
        let far = l.dir.path().join("far");
        put(&far, "precious.txt", "p\n");
        for keep_git in [false, true] {
            let (d, _) = l.tree("b1");
            junction(&d.join("far"), &far);
            fs::remove_dir_all(l.top.join(".git/worktrees")).unwrap();
            if !keep_git {
                fs::remove_file(d.join(".git")).unwrap();
            }
            assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
            // another project's: not this one's to delete
            let other = Lab::empty("proj");
            other.put("z.txt", "z\n");
            other.commit("other");
            DATA.set(l.data());
            assert!(remove(other.t(), "t1", "b1", true).is_err());
            assert!(d.join("a.txt").exists());
            assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
            assert!(!d.exists() && far.join("precious.txt").exists());
        }
        // an agent took its `.git` away: still known to git, and still Nova's
        let (d, _) = l.tree("b1");
        fs::remove_file(d.join(".git")).unwrap();
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(remove(l.t(), "t1", "b1", true), Ok(true));
        assert_eq!(git(&l.top, &["worktree", "list"]).lines().count(), 1);
        // without the file beside it Nova cannot know
        let (d, _) = l.tree("b1");
        fs::remove_dir_all(l.top.join(".git/worktrees")).unwrap();
        fs::remove_file(d.join(".git")).unwrap();
        fs::remove_file(d.with_extension("start")).unwrap();
        assert!(remove(l.t(), "t1", "b1", true).is_err());
        assert!(d.join("a.txt").exists());
    }

    /// A "no" leaves the worktree as it was, links too.
    #[test]
    fn a_refused_remove_changes_nothing() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        l.put("node_modules/i.js", "x");
        junction(&d.join("node_modules"), &l.top.join("node_modules"));
        put(&d, "new.txt", "work\n");
        let before = files(&d, &["node_modules"]);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(files(&d, &["node_modules"]), before);
        assert!(is_link(&d.join("node_modules")));
    }

    #[test]
    fn copies_of_the_index_a_crash_left_go_after_a_day() {
        let l = Lab::new();
        let at = l.data().join("worktrees/.tmp");
        for n in ["1-1", "1-2"] {
            put(&at, &format!("{n}/index"), "x");
        }
        let day = SystemTime::now() - Duration::from_secs(90_000);
        File::options().write(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).open(at.join("1-1")).unwrap().set_modified(day).unwrap();
        snapshot(l.t()).unwrap();
        assert!(!at.join("1-1").exists() && at.join("1-2/index").exists());
    }

    /// Nova reads git's reasons in English; a filter still gets UTF-8.
    #[test]
    fn git_speaks_english() {
        let l = Lab::new();
        l.put(".gitattributes", "*.big filter=say\n");
        git(&l.top, &["config", "filter.say.clean", "cat >/dev/null; printf '%s %s' \"$LC_ALL\" \"$LANGUAGE\"; printf 'שלום' | sed 's/./x/g'"]);
        l.put("x.big", "x\n");
        let c = snapshot(l.t()).unwrap();
        assert_eq!(git(&l.top, &["cat-file", "-p", &format!("{c}:x.big")]).trim(), "C.UTF-8 enxxxx");
    }

    // ---- merge and result ----

    impl Lab {
        /// The merge worktree of a new team, from the project as it is.
        fn team(&self) -> PathBuf {
            self.tree("m").0
        }
        /// A builder's worktree, from what `m` has now.
        fn builder(&self, name: &str) -> PathBuf {
            let h = git(&self.data().join("worktrees/t1/m"), &["rev-parse", "HEAD"]);
            add(self.t(), "t1", name, h.trim()).unwrap()
        }
        fn at(&self, name: &str) -> PathBuf {
            self.data().join("worktrees/t1").join(name)
        }
        /// A merge that must be clean: the files it changed.
        #[track_caller]
        fn merged(&self, name: &str) -> Vec<String> {
            match merge(self.t(), "t1", name).unwrap() {
                Merge::Done { head, files } => {
                    assert_eq!(git(&self.at("m"), &["rev-parse", "HEAD"]).trim(), head);
                    assert_eq!(git(&self.at("m"), &["status", "--porcelain"]), "");
                    files
                }
                c => panic!("{c:?}"),
            }
        }
        #[track_caller]
        fn clashed(&self, name: &str) -> Vec<String> {
            match merge(self.t(), "t1", name).unwrap() {
                Merge::Clash { files } => files,
                c => panic!("{c:?}"),
            }
        }
        /// A result that must be written whole: its files.
        #[track_caller]
        fn put_result(&self) -> Vec<String> {
            match result(self.t(), "t1").unwrap() {
                Outcome::Put { files, failed, .. } => {
                    assert_eq!(failed, []);
                    files
                }
                c => panic!("{c:?}"),
            }
        }
        /// The list a `result` that was cut off leaves: each file with what was there and what was to be.
        fn cut_off(&self, files: &[(&str, Option<&str>, &str)]) {
            let id = |t: &str| There::File(hash(t.as_bytes()));
            let files = files.iter().map(|(p, was, ours)| (p.to_string(), was.map_or(There::Nothing, id), id(ours))).collect();
            let all = Writing { top: self.t().into(), files, had: None };
            fs::write(self.at("m").with_extension("writing"), json!(all).to_string()).unwrap();
        }
        /// A result that finds `file` in the way, and writes nothing.
        #[track_caller]
        fn blocked(&self, file: &str) -> String {
            let before = state(&self.top);
            let o = result(self.t(), "t1").unwrap();
            same(&self.top, &before);
            match o {
                Outcome::Put { files, failed, .. } => {
                    assert_eq!(files, [""; 0]);
                    assert_eq!(failed.iter().map(|f| f.file.as_str()).collect::<Vec<_>>(), [file]);
                    let why = failed[0].why.clone();
                    assert!(!why.contains(self.t()) && why.ends_with('.'), "{why}");
                    why
                }
                c => panic!("{c:?}"),
            }
        }
    }
    /// The user's side of `.git`: index, stash, branches, reflog, config and the rest, but not their files.
    fn gits(top: &Path) -> State {
        let mut s = state(top);
        s.0.retain(|p, _| p.starts_with(top.join(".git")));
        s.1.remove(0);
        s
    }
    #[track_caller]
    fn same_git(top: &Path, before: &State) {
        assert_eq!(&gits(top), before);
    }
    const TEN: &str = "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n";

    #[test]
    fn two_builders_merge() {
        let l = messy();
        l.put("ten.txt", TEN);
        let before = state(&l.top);
        let m = l.team();
        // both start before the first is merged
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "ten.txt", &TEN.replace("1\n2\n", "one\n2\n"));
        put(&a, "from-a.txt", "a\n");
        fs::remove_file(a.join("src/c.txt")).unwrap();
        put(&b, "ten.txt", &TEN.replace("9\n", "nine\n"));
        put(&b, "חדש/ב.txt", "b\n");
        assert_eq!(l.merged("b1"), ["from-a.txt", "src/c.txt", "ten.txt"]);
        assert_eq!(l.merged("b2"), ["ten.txt", "חדש/ב.txt"]);
        assert_eq!(read(m.join("ten.txt")), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n10\n");
        assert_eq!((read(m.join("from-a.txt")), read(m.join("חדש/ב.txt"))), ("a\n".into(), "b\n".into()));
        assert!(!m.join("src/c.txt").exists());
        // again: nothing to do, and an `undo` of that takes no earlier merge out
        assert_eq!(l.merged("b2"), [""; 0]);
        undo(l.t(), "t1").unwrap();
        assert_eq!(read(m.join("ten.txt")), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n10\n");
        assert!(!try_git(&m, &["symbolic-ref", "--quiet", "HEAD"]).0, "no branch");
        assert_eq!(git(&m, &["log", "--format=%an", "-2"]), "Nova\nNova\n");
        // both are merged now, so they can go
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        put(&b, "ten.txt", TEN);
        l.merged("b2");
        undo(l.t(), "t1").unwrap();
        assert_eq!(read(m.join("ten.txt")), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n10\n");
        assert_eq!(remove(l.t(), "t1", "b2", false), Ok(false));
        same(&l.top, &before);
    }

    /// A merge that was refused is no merge: `undo` after it drops what was in the way, not the good merge before.
    #[test]
    fn undo_after_a_refused_merge_keeps_the_one_before() {
        let l = Lab::new();
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "a.txt", "team\n");
        put(&b, "b.txt", "team\n");
        l.merged("b1");
        let good = git(&m, &["rev-parse", "HEAD"]).trim().to_string();
        put(&m, "by-the-check.txt", "x\n");
        assert_eq!(merge(l.t(), "t1", "b2"), Err(LOOSE.into()));
        assert_eq!(undo(l.t(), "t1"), Ok(good.clone()));
        assert!(!m.join("by-the-check.txt").exists());
        assert_eq!(read(m.join("a.txt")), "team\n");
        // also one that is refused because of the builder's folder
        git(&b, &["init", "--quiet", "app"]);
        put(&b, "app/i.js", "i\n");
        assert_eq!(merge(l.t(), "t1", "b2"), Err(OWN_PROJECT.into()));
        assert_eq!(undo(l.t(), "t1"), Ok(good));
        fs::remove_dir_all(b.join("app")).unwrap();
        assert_eq!(l.merged("b2"), ["b.txt"]);
    }

    #[test]
    fn clash_leaves_project_alone() {
        let l = messy();
        let before = state(&l.top);
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "b.txt", "from a\n");
        put(&b, "b.txt", "from b\n");
        put(&b, "more.txt", "b\n");
        l.merged("b1");
        let head = git(&m, &["rev-parse", "HEAD"]);
        assert_eq!(l.clashed("b2"), ["b.txt"]);
        // the markers are there for the git reviewer, and nothing is committed
        let t = read(m.join("b.txt"));
        assert!(t.contains("<<<<<<<") && t.contains("from a\n") && t.contains("from b\n"), "{t}");
        assert_eq!(git(&m, &["rev-parse", "HEAD"]), head);
        // one at a time
        assert!(merge(l.t(), "t1", "b2").is_err() && absorb(l.t(), "t1").is_err());
        assert_eq!(read(m.join("b.txt")), t);
        same(&l.top, &before);
        undo(l.t(), "t1").unwrap();
        same(&l.top, &before);
    }

    /// `m` with a clash in `ten.txt` between b1 and b2. b1 also changed `keep.txt`, deleted `gone.txt` and made `new.txt`;
    /// b2 made `two.txt`.
    fn clash() -> (Lab, PathBuf, String) {
        let l = Lab::new();
        l.put("ten.txt", TEN);
        l.put("keep.txt", "k\n");
        l.put("gone.txt", "g\n");
        l.commit("second");
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "ten.txt", &TEN.replace("5", "a"));
        put(&b, "ten.txt", &TEN.replace("5", "b"));
        put(&b, "keep.txt", "from b\n");
        put(&b, "new.txt", "b\n");
        fs::remove_file(b.join("gone.txt")).unwrap();
        put(&a, "two.txt", "a\n");
        l.merged("b1");
        let good = git(&m, &["rev-parse", "HEAD"]).trim().to_string();
        assert_eq!(l.clashed("b2"), ["ten.txt"]);
        (l, m, good)
    }

    #[test]
    fn settle_finds_markers_and_dropped_work() {
        let (l, m, good) = clash();
        let before = state(&l.top);
        let r = settle(l.t(), "t1").unwrap();
        assert_eq!((r.head.as_str(), r.left_markers, r.missing), (good.as_str(), vec!["ten.txt".to_string()], vec![]));
        // one marker is enough, also after the agent staged it
        for left in ["=======\n", ">>>>>>> theirs\n", "<<<<<<< HEAD\n"] {
            put(&m, "ten.txt", &TEN.replace("5\n", &format!("a\n{left}b\n")));
            git(&m, &["add", "ten.txt"]);
            assert_eq!(settle(l.t(), "t1").unwrap().left_markers, ["ten.txt"], "{left}");
            assert_eq!(git(&m, &["rev-parse", "HEAD"]).trim(), good);
        }
        // solved, but other work was lost on the way: a change, a deletion, a new file, and one of the first builder
        put(&m, "ten.txt", &TEN.replace("5", "a and b"));
        put(&m, "keep.txt", "k\n");
        put(&m, "gone.txt", "g\n");
        fs::remove_file(m.join("new.txt")).unwrap();
        fs::remove_file(m.join("two.txt")).unwrap();
        let r = settle(l.t(), "t1").unwrap();
        assert_eq!(r.left_markers, [""; 0]);
        assert_eq!(r.missing, ["gone.txt", "keep.txt", "new.txt", "two.txt"]);
        assert_eq!(git(&m, &["rev-parse", "HEAD"]).trim(), r.head);
        assert_eq!(git(&m, &["log", "-1", "--format=%P %an"]).split(' ').count(), 3, "a merge of two");
        assert_eq!(git(&m, &["status", "--porcelain"]), "");
        assert_eq!(remove(l.t(), "t1", "b2", false), Ok(true));
        same(&l.top, &before);
        // the git reviewer's repair after a failed check: no merge, one more commit
        put(&m, "keep.txt", "from b\n");
        put(&m, "fix.txt", "f\n");
        let again = settle(l.t(), "t1").unwrap();
        assert_ne!(again.head, r.head);
        assert_eq!((again.left_markers, again.missing), (vec![], vec![]));
        assert_eq!(git(&m, &["show", "HEAD:fix.txt"]), "f\n");
        // nothing more to take in
        assert_eq!(settle(l.t(), "t1").unwrap().head, again.head);
        // `undo` goes back to before the merge, not to before the repair
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        assert!(!m.join("fix.txt").exists() && !m.join("new.txt").exists());
        same(&l.top, &before);
    }

    /// A clash git leaves no markers for: whichever side is taken, the other is named.
    #[test]
    fn a_side_taken_whole_is_named() {
        let l = Lab::new();
        l.put("pic.bin", "x\0y");
        l.put("ten.txt", TEN);
        l.commit("second");
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        for (d, t) in [(&a, "a"), (&b, "b")] {
            put(d, "pic.bin", &format!("x\0{t}"));
            put(d, "ten.txt", &TEN.replace("5", t));
        }
        fs::remove_file(a.join("a.txt")).unwrap();
        put(&b, "a.txt", "edited\n");
        l.merged("b1");
        assert_eq!(l.clashed("b2"), ["a.txt", "pic.bin", "ten.txt"]);
        put(&m, "ten.txt", &TEN.replace("5", "b"));
        let r = settle(l.t(), "t1").unwrap();
        assert_eq!((r.left_markers, r.missing), (vec![], vec!["a.txt".to_string(), "pic.bin".into(), "ten.txt".into()]));
    }

    /// Text that only looks like a marker, because a side already had it.
    #[test]
    fn lines_that_look_like_markers_are_not_left_ones() {
        let l = Lab::new();
        l.put("doc.md", "Title\n=======\n<<<<<<< HEAD\n5\n");
        l.commit("second");
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "doc.md", "Title\n=======\n<<<<<<< HEAD\na\n");
        put(&b, "doc.md", "Title\n=======\n<<<<<<< HEAD\nb\n");
        l.merged("b1");
        l.clashed("b2");
        assert_eq!(settle(l.t(), "t1").unwrap().left_markers, ["doc.md"]);
        put(&m, "doc.md", "Title\n=======\n<<<<<<< HEAD\nab\n");
        assert_eq!(settle(l.t(), "t1").unwrap().left_markers, [""; 0]);
        // a project can ask for longer markers
        let l = Lab::new();
        l.put(".gitattributes", "b.txt conflict-marker-size=12\n");
        l.commit("second");
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "b.txt", "a\n");
        put(&b, "b.txt", "2\n");
        l.merged("b1");
        l.clashed("b2");
        assert!(read(l.at("m").join("b.txt")).contains("<<<<<<<<<<<<"));
        put(&l.at("m"), "b.txt", "a\n============\n2\n");
        assert_eq!(settle(l.t(), "t1").unwrap().left_markers, ["b.txt"]);
    }

    #[test]
    fn undo_after_a_stopped_merge() {
        let (l, m, good) = clash();
        let before = state(&l.top);
        let good_files = |m: &Path| {
            assert_eq!(git(m, &["rev-parse", "HEAD"]).trim(), good);
            assert_eq!(git(m, &["status", "--porcelain"]), "");
            assert_eq!(read(m.join("ten.txt")), TEN.replace("5", "a"));
            assert!(!m.join("new.txt").exists() && m.join("gone.txt").exists());
        };
        let own = PathBuf::from(git(&m, &["rev-parse", "--absolute-git-dir"]).trim());
        // markers, and files the reviewer made
        put(&m, "extra/x.txt", "x\n");
        put(&m, "debug.log", "ignored\n");
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        good_files(&m);
        assert!(!m.join("extra").exists() && m.join("debug.log").exists());
        // Nova was killed: git's locks and half its files are there
        l.clashed("b2");
        assert!(own.join("MERGE_HEAD").exists());
        put(&own, "index.lock", "");
        put(&own, "HEAD.lock", "");
        fs::remove_file(m.join("b.txt")).unwrap();
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        good_files(&m);
        assert!(!own.join("MERGE_HEAD").exists());
        // killed in the middle of a clean merge: files are there, HEAD is not
        put(&l.at("b2"), "ten.txt", TEN);
        l.merged("b2");
        git(&m, &["update-ref", "--no-deref", "HEAD", &good]);
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        good_files(&m);
        // the reviewer finished, and it was committed
        put(&l.at("b2"), "ten.txt", &TEN.replace("5", "b"));
        l.clashed("b2");
        put(&m, "ten.txt", TEN);
        settle(l.t(), "t1").unwrap();
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        good_files(&m);
        // an index nobody can read, hidden edits, a git project of the agent's
        put(&m, "ten.txt", "hidden\n");
        git(&m, &["update-index", "--assume-unchanged", "ten.txt"]);
        git(&m, &["init", "--quiet", "inner"]);
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        good_files(&m);
        assert!(!m.join("inner").exists());
        put(&own, "index", "garbage");
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        good_files(&m);
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        // and the merge can be done again
        assert_eq!(l.clashed("b2"), ["ten.txt"]);
        same(&l.top, &before);
        // before any merge: to where it began
        let l = Lab::new();
        let m = l.team();
        put(&m, "x.txt", "x\n");
        assert_eq!(undo(l.t(), "t1").unwrap(), l.head());
        assert!(!m.join("x.txt").exists());
    }

    /// Opens a file so that nobody can delete it or write to it until the handle is dropped.
    fn grip(at: &Path) -> File {
        File::options().read(true).share_mode(FILE_SHARE_READ.0).open(at).unwrap()
    }

    /// `m` is half reset: nothing is taken from it until an `undo` went through.
    #[test]
    fn an_undo_that_fails_blocks_the_rest() {
        let l = Lab::new();
        l.put("z.txt", "z\n");
        l.commit("second");
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "a.txt", "team\n");
        put(&a, "z.txt", "team\n");
        put(&b, "b.txt", "team\n");
        l.merged("b1");
        let open = grip(&m.join("z.txt"));
        assert!(undo(l.t(), "t1").is_err());
        assert!(settle(l.t(), "t1").is_err() && merge(l.t(), "t1", "b2").is_err() && absorb(l.t(), "t1").is_err());
        assert!(result(l.t(), "t1").is_err() && next(l.t(), "t1", "b2").is_err());
        drop(open);
        assert!(settle(l.t(), "t1").is_err() && merge(l.t(), "t1", "b2").is_err());
        assert_eq!(undo(l.t(), "t1"), Ok(l.head()));
        assert_eq!((read(m.join("a.txt")), read(m.join("z.txt"))), ("a\n".into(), "z\n".into()));
        assert_eq!(l.merged("b2"), ["b.txt"]);
    }

    /// Git leaves a file another program has open as it is, and for some of them says that all went well: the old version
    /// would then be taken in as a change.
    #[test]
    fn a_merge_that_cannot_write_a_file_is_no_merge() {
        let l = Lab::new();
        l.put("gone.txt", "g\n");
        l.put("z.txt", "z\n");
        l.commit("second");
        let m = l.team();
        let (a, b, c) = (l.builder("b1"), l.builder("b2"), l.builder("b3"));
        put(&a, "a.txt", "team\n");
        put(&a, "z.txt", "team\n");
        fs::remove_file(a.join("gone.txt")).unwrap();
        put(&b, "b.txt", "one\n");
        put(&c, "b.txt", "two\n");
        fs::remove_file(c.join("gone.txt")).unwrap();
        for f in ["z.txt", "gone.txt"] {
            let open = grip(&m.join(f));
            let r = merge(l.t(), "t1", "b1");
            drop(open);
            assert!(r.is_err(), "{f}: {r:?}");
            undo(l.t(), "t1").unwrap();
            assert_eq!((read(m.join("a.txt")), read(m.join("z.txt"))), ("a\n".into(), "z\n".into()));
        }
        // the same in a merge with a clash, and before a builder's next task
        l.merged("b2");
        let open = grip(&m.join("gone.txt"));
        let r = merge(l.t(), "t1", "b3");
        drop(open);
        assert!(r.is_err(), "{r:?}");
        undo(l.t(), "t1").unwrap();
        assert_eq!(l.merged("b1"), ["a.txt", "gone.txt", "z.txt"]);
        let open = grip(&b.join("gone.txt"));
        assert!(next(l.t(), "t1", "b2").is_err());
        drop(open);
        assert!(next(l.t(), "t1", "b2").unwrap().is_some());
        assert!(!b.join("gone.txt").exists());
    }

    /// While `m` is half way, or has a clash that is not settled, `undo` can still take work out of it: until then the
    /// builder's own copy is the only one that is safe.
    #[test]
    fn work_that_undo_would_take_out_is_not_merged() {
        let l = Lab::new();
        l.put("z.txt", "z\n");
        l.commit("second");
        let m = l.team();
        let (a, b, c) = (l.builder("b1"), l.builder("b2"), l.builder("b3"));
        put(&a, "a.txt", "team\n");
        put(&a, "z.txt", "team\n");
        l.merged("b1");
        let open = grip(&m.join("z.txt"));
        assert!(undo(l.t(), "t1").is_err());
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert!(next(l.t(), "t1", "b1").is_err());
        drop(open);
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        undo(l.t(), "t1").unwrap();
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(false));
        assert_eq!(l.merged("b1"), ["a.txt", "z.txt"]);
        // the git reviewer committed the merge itself, and nobody has looked at it yet
        put(&b, "b.txt", "one\n");
        put(&c, "b.txt", "two\n");
        l.merged("b2");
        l.clashed("b3");
        put(&m, "b.txt", "both\n");
        git(&m, &["add", "-A"]);
        git(&m, &["commit", "--quiet", "-m", "by the agent"]);
        assert_eq!(remove(l.t(), "t1", "b3", false), Ok(false));
        assert_eq!(remove(l.t(), "t1", "b2", false), Ok(true), "that one stays whatever happens");
        settle(l.t(), "t1").unwrap();
        assert_eq!(remove(l.t(), "t1", "b3", false), Ok(true));
    }

    /// Nova ended while git wrote the files of a merge: they are no repair to take in.
    #[test]
    fn a_merge_that_was_cut_off_waits_for_undo() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        fs::write(m.with_extension("half"), "").unwrap();
        put(&m, "a.txt", "team\n");
        assert!(settle(l.t(), "t1").is_err() && merge(l.t(), "t1", "b1").is_err());
        assert_eq!(undo(l.t(), "t1"), Ok(l.head()));
        assert_eq!(l.merged("b1"), ["a.txt"]);
        assert!(!m.with_extension("half").exists());
    }

    /// The `.git` of a worktree of Nova's leads to the user's own worktree: everything done there would be done to that one.
    #[test]
    fn a_git_file_that_leads_to_the_users_worktree_is_refused() {
        let l = Lab::new();
        let own = l.dir.path().join("own");
        git(&l.top, &["worktree", "add", "--quiet", "-b", "side", s(&own)]);
        put(&own, "a.txt", "staged\n");
        git(&own, &["add", "a.txt"]);
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        let (theirs, files_of) = (read(own.join(".git")), |at: &Path| files(at, &[]));
        let (before, before_own) = (state(&l.top), files_of(&own));
        let refused = || {
            for r in [
                merge(l.t(), "t1", "b2").err(), absorb(l.t(), "t1").err(), settle(l.t(), "t1").err(), undo(l.t(), "t1").err(),
                next(l.t(), "t1", "b1").err(), result(l.t(), "t1").err(),
            ] {
                assert_eq!(r.as_deref(), Some(NOT_A_TREE));
            }
        };
        let was = read(m.join(".git"));
        put(&m, ".git", &theirs);
        refused();
        assert!(!matches!(remove(l.t(), "t1", "m", false), Ok(true)) && !matches!(remove(l.t(), "t1", "m", true), Ok(true)));
        // the same through a link
        fs::remove_file(m.join(".git")).unwrap();
        symlink_file(own.join(".git"), m.join(".git")).unwrap();
        refused();
        fs::remove_file(m.join(".git")).unwrap();
        put(&m, ".git", &was);
        // a builder's
        put(&b, ".git", &theirs);
        assert_eq!(merge(l.t(), "t1", "b2"), Err(NOT_A_TREE.into()));
        assert_eq!(next(l.t(), "t1", "b2"), Err(NOT_A_TREE.into()));
        assert!(ready(l.t(), s(&b)).is_err());
        assert!(!matches!(remove(l.t(), "t1", "b2", false), Ok(true)) && !matches!(remove(l.t(), "t1", "b2", true), Ok(true)));
        same(&l.top, &before);
        assert_eq!(files_of(&own), before_own);
        assert_eq!(git(&own, &["symbolic-ref", "HEAD"]), "refs/heads/side\n");
    }

    /// The git reviewer cancelled the merge or was on a branch: nothing is taken for merged, and no branch of the user's moves.
    #[test]
    fn what_an_agent_does_with_git_in_the_merge_folder() {
        let (l, m, good) = clash();
        git(&l.top, &["branch", "mine", &good]);
        let before = state(&l.top);
        git(&m, &["merge", "--abort"]);
        assert!(settle(l.t(), "t1").is_err());
        assert_eq!(remove(l.t(), "t1", "b2", false), Ok(false));
        undo(l.t(), "t1").unwrap();
        // on the user's branch
        l.clashed("b2");
        git(&m, &["symbolic-ref", "HEAD", "refs/heads/mine"]);
        put(&m, "ten.txt", "both\n");
        let r = settle(l.t(), "t1").unwrap();
        same(&l.top, &before);
        assert_eq!(git(&m, &["rev-parse", "HEAD"]).trim(), r.head);
        git(&m, &["symbolic-ref", "HEAD", "refs/heads/mine"]);
        assert_eq!(undo(l.t(), "t1").unwrap(), good);
        same(&l.top, &before);
        git(&m, &["symbolic-ref", "HEAD", "refs/heads/mine"]);
        put(&l.at("b2"), "ten.txt", TEN);
        l.merged("b2");
        same(&l.top, &before);
        // the agent committed the merge itself: it is looked at all the same
        undo(l.t(), "t1").unwrap();
        put(&l.at("b2"), "ten.txt", &TEN.replace("5", "b"));
        l.clashed("b2");
        git(&m, &["add", "-A"]);
        git(&m, &["commit", "--quiet", "-m", "by the agent"]);
        assert_eq!(settle(l.t(), "t1").unwrap().left_markers, ["ten.txt"]);
        put(&m, "ten.txt", "both\n");
        put(&m, "keep.txt", "k\n");
        let r = settle(l.t(), "t1").unwrap();
        assert_eq!(r.missing, ["keep.txt"]);
        // Nova ended after its commit, before git and Nova forgot the merge: a second call finds the same
        let own = PathBuf::from(git(&m, &["rev-parse", "--absolute-git-dir"]).trim());
        let theirs = git(&l.top, &["rev-parse", &format!("{}^2", git(&m, &["rev-parse", "HEAD~1"]).trim())]);
        put(&own, "MERGE_HEAD", &theirs);
        fs::write(m.with_extension("clash"), json!(Open { theirs: theirs.trim().into(), files: vec!["ten.txt".into()] }).to_string()).unwrap();
        assert_eq!(settle(l.t(), "t1").unwrap(), r);
        assert!(!own.join("MERGE_HEAD").exists() && !m.with_extension("clash").exists());
        // back at an older version: merged work would be gone from the result unseen
        git(&m, &["checkout", "--quiet", "--detach", "HEAD~3"]);
        assert!(merge(l.t(), "t1", "b1").is_err() && result(l.t(), "t1").is_err() && settle(l.t(), "t1").is_err());
        same(&l.top, &before);
    }

    #[test]
    fn a_merge_folder_with_loose_changes_waits() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "new.txt", "a\n");
        put(&m, "by-the-check.txt", "x\n");
        assert!(merge(l.t(), "t1", "b1").is_err());
        assert!(m.join("by-the-check.txt").exists());
        settle(l.t(), "t1").unwrap();
        assert_eq!(l.merged("b1"), ["new.txt"]);
        // only a builder's worktree, of a team that has a merge folder
        assert!(merge(l.t(), "t1", "m").is_err() && merge(l.t(), "t1", "b9").is_err() && merge(l.t(), "..", "b1").is_err());
        assert!(settle(l.t(), "t2").is_err() && undo(l.t(), "t2").is_err() && result(l.t(), "t2").is_err() && absorb(l.t(), "t2").is_err());
        assert!(next(l.t(), "t1", "m").is_err());
        // a git project a builder made inside its folder cannot come along
        git(&a, &["init", "--quiet", "app"]);
        put(&a, "app/x.txt", "x\n");
        assert!(merge(l.t(), "t1", "b1").unwrap_err().contains("Git project"));
    }

    #[test]
    fn names_that_differ_in_case_only() {
        let l = Lab::new();
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "Notes.md", "a\n");
        put(&b, "notes.md", "b\n");
        l.merged("b1");
        assert!(merge(l.t(), "t1", "b2").unwrap_err().contains("capital"));
        assert_eq!(read(l.at("m").join("Notes.md")), "a\n");
        // against a new file of the user's
        l.put("NOTES.md", "mine\n");
        let before = state(&l.top);
        assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["Notes.md".into()], kept: vec![], before: None }));
        same(&l.top, &before);
        assert_eq!(absorb(l.t(), "t1"), Ok(Merge::Clash { files: vec!["Notes.md".into()] }));
        // a new name in other letters: the file is not lost
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        git(&a, &["mv", "a.txt", "A.txt"]);
        put(&a, "A.txt", "a2\n");
        l.merged("b1");
        assert_eq!(l.put_result(), ["A.txt", "a.txt"]);
        assert_eq!(read(l.top.join("a.txt")), "a2\n");
        assert!(fs::read_dir(&l.top).unwrap().flatten().any(|e| e.file_name() == "A.txt"));
    }

    #[test]
    fn next_keeps_ignored_files() {
        let l = Lab::new();
        l.put(".env", "K=1");
        let before = state(&l.top);
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        ready(l.t(), s(&a)).unwrap();
        put(&a, "node_modules/p/i.js", "p\n");
        put(&a, "new/x.txt", "a\n");
        put(&b, "from-b.txt", "b\n");
        let was = read(a.with_extension("start"));
        // not merged yet
        assert_eq!(next(l.t(), "t1", "b1"), Ok(None));
        assert_eq!((read(a.join("new/x.txt")), read(a.with_extension("start"))), ("a\n".into(), was));
        l.merged("b1");
        l.merged("b2");
        let head = git(&m, &["rev-parse", "HEAD"]).trim().to_string();
        // a `.env` of the agent's own is work
        put(&a, ".env", "agent");
        assert_eq!(next(l.t(), "t1", "b1"), Ok(None));
        assert_eq!(read(a.join(".env")), "agent");
        put(&a, ".env", "K=1");
        // on a branch the agent made: it stays where it is
        git(&a, &["update-index", "--assume-unchanged", "a.txt"]);
        assert_eq!(next(l.t(), "t1", "b1"), Ok(Some(head.clone())));
        assert_eq!(git(&a, &["rev-parse", "HEAD"]).trim(), head);
        assert_eq!(read(a.with_extension("start")), head);
        assert_eq!(read(a.join("from-b.txt")), "b\n");
        assert_eq!((read(a.join(".env")), read(a.join("node_modules/p/i.js"))), ("K=1".into(), "p\n".into()));
        assert!(changed(s(&a), &head).unwrap().is_empty());
        // its next task is merged from there
        put(&a, "from-b.txt", "b, then a\n");
        assert_eq!(l.merged("b1"), ["from-b.txt"]);
        // Nova was killed in the middle: the files are half of both, and it can still be finished
        let had = snapshot(s(&a)).unwrap();
        next(l.t(), "t1", "b2").unwrap().unwrap();
        put(&b, "late.txt", "late\n");
        l.merged("b2");
        let head = git(&m, &["rev-parse", "HEAD"]).trim().to_string();
        put(&a, "late.txt", "late\n");
        fs::write(a.with_extension("next"), format!("{had}\n{head}\n")).unwrap();
        let own = PathBuf::from(git(&a, &["rev-parse", "--absolute-git-dir"]).trim());
        put(&own, "index.lock", "");
        // but not over work that was done since
        put(&a, "since.txt", "x\n");
        assert_eq!(next(l.t(), "t1", "b1"), Ok(None));
        assert_eq!(read(a.join("since.txt")), "x\n");
        fs::remove_file(a.join("since.txt")).unwrap();
        assert_eq!(next(l.t(), "t1", "b1"), Ok(Some(head)));
        assert!(!a.with_extension("next").exists());
        assert_eq!(remove(l.t(), "t1", "b1", false), Ok(true));
        same(&l.top, &before);
    }

    /// Nova ended after the builder's new files were gone and before they were there again: the next call finishes it.
    #[test]
    fn a_next_that_stopped_half_way_can_be_finished() {
        let l = Lab::new();
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "new.txt", "a\n");
        put(&b, "b.txt", "team\n");
        l.merged("b1");
        l.merged("b2");
        let had = snapshot(s(&a)).unwrap();
        let head = git(&l.at("m"), &["rev-parse", "HEAD"]).trim().to_string();
        fs::write(a.with_extension("next"), format!("{had}\n{head}\n")).unwrap();
        fs::remove_file(a.join("new.txt")).unwrap();
        // work made since is still kept
        put(&a, "new.txt", "since\n");
        assert_eq!(next(l.t(), "t1", "b1"), Ok(None));
        assert_eq!(read(a.join("new.txt")), "since\n");
        fs::remove_file(a.join("new.txt")).unwrap();
        assert_eq!(next(l.t(), "t1", "b1"), Ok(Some(head.clone())));
        assert!(changed(s(&a), &head).unwrap().is_empty());
        assert_eq!((read(a.join("new.txt")), read(a.join("b.txt"))), ("a\n".into(), "team\n".into()));
    }

    /// A program has a file open, so git stops half way: HEAD does not run ahead of the files, and they are no work to merge.
    #[test]
    fn a_next_that_failed_is_no_work_to_merge() {
        let l = Lab::new();
        git(&l.top, &["branch", "mine"]);
        let before = state(&l.top);
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "new.txt", "a\n");
        put(&b, "b.txt", "team\n");
        l.merged("b1");
        l.merged("b2");
        let was = git(&a, &["rev-parse", "HEAD"]);
        git(&a, &["symbolic-ref", "HEAD", "refs/heads/mine"]);
        let open = grip(&a.join("b.txt"));
        assert!(next(l.t(), "t1", "b1").is_err());
        assert_eq!(git(&a, &["rev-parse", "HEAD"]), was);
        assert!(!try_git(&a, &["symbolic-ref", "--quiet", "HEAD"]).0);
        drop(open);
        assert!(merge(l.t(), "t1", "b1").is_err());
        assert!(next(l.t(), "t1", "b1").unwrap().is_some());
        put(&a, "new.txt", "more\n");
        assert_eq!(l.merged("b1"), ["new.txt"]);
        same(&l.top, &before);
    }

    #[test]
    fn next_and_undo_never_follow_a_link() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        let far = l.dir.path().join("far");
        put(&far, "deep/precious.txt", "p\n");
        put(&m, "x.txt", "x\n");
        junction(&m.join("linked"), &far);
        let r = undo(l.t(), "t1");
        assert!(far.join("deep/precious.txt").exists());
        r.unwrap();
        assert!(!m.join("linked").exists() && !m.join("x.txt").exists());
        // one git ignores stays, and so does what is behind it
        junction(&a.join("node_modules"), &far);
        next(l.t(), "t1", "b1").unwrap().unwrap();
        assert!(a.join("node_modules/deep/precious.txt").exists());
    }

    /// An agent put a junction where a folder of the project is: git would write and delete behind it, in the user's files.
    #[test]
    fn nothing_is_written_through_a_link() {
        let l = Lab::new();
        l.put("src/d.txt", "d\n");
        l.commit("second");
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        let before = state(&l.top);
        let link = |d: &Path| {
            fs::remove_dir_all(d.join("src")).unwrap();
            junction(&d.join("src"), &l.top.join("src"));
        };
        put(&a, "src/c.txt", "team\n");
        fs::remove_file(a.join("src/d.txt")).unwrap();
        // in `m`, before a merge that changes and deletes files there
        link(&m);
        assert!(merge(l.t(), "t1", "b1").is_err());
        same(&l.top, &before);
        undo(l.t(), "t1").unwrap();
        same(&l.top, &before);
        assert!(!is_link(&m.join("src")));
        assert_eq!(l.merged("b1"), ["src/c.txt", "src/d.txt"]);
        // and again in `undo`, with the merge in it
        link(&m);
        undo(l.t(), "t1").unwrap();
        same(&l.top, &before);
        l.merged("b1");
        // in a builder's worktree, before its next task
        link(&b);
        next(l.t(), "t1", "b2").unwrap().unwrap();
        same(&l.top, &before);
        assert_eq!(read(b.join("src/c.txt")), "team\n");
        assert!(!is_link(&b.join("src")) && !b.join("src/d.txt").exists());
    }

    #[test]
    fn result_keeps_a_file_the_user_edited_meanwhile() {
        let l = Lab::new();
        l.put("ten.txt", TEN);
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "ten.txt", &TEN.replace("9\n", "nine\n"));
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        l.put("ten.txt", &TEN.replace("1\n2\n", "one\n2\n"));
        l.put("b.txt", "mine\n");
        l.put("mine.txt", "mine\n");
        let user = files(&l.top, &[".git", "ten.txt", "a.txt"]);
        let before = gits(&l.top);
        let Outcome::Put { files: put, failed, before: was, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!((put, failed), (vec!["a.txt".to_string(), "ten.txt".into()], vec![]));
        assert_eq!(read(l.top.join("ten.txt")), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n10\n");
        assert_eq!(read(l.top.join("a.txt")), "team\n");
        assert_eq!(files(&l.top, &[".git", "ten.txt", "a.txt"]), user, "not even the time of another file");
        same_git(&l.top, &before);
        // the way back
        assert_eq!(git(&l.top, &["show", &format!("{was}:ten.txt")]), TEN.replace("1\n2\n", "one\n2\n"));
        assert_eq!(git(&l.top, &["show", &format!("{was}:mine.txt")]), "mine\n");
        // again: all of it is there
        assert_eq!(l.put_result(), [""; 0]);
    }

    #[test]
    fn result_clash_changes_nothing() {
        let l = messy();
        l.team();
        let a = l.builder("b1");
        put(&a, "b.txt", "team\n");
        put(&a, "new.txt", "team\n");
        l.merged("b1");
        l.put("b.txt", "mine, later\n");
        let before = state(&l.top);
        assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["b.txt".into()], kept: vec![], before: None }));
        same(&l.top, &before);
        // the git reviewer solves it in `m`, and then it fits
        assert_eq!(absorb(l.t(), "t1"), Ok(Merge::Clash { files: vec!["b.txt".into()] }));
        assert!(read(l.at("m").join("b.txt")).contains("mine, later\n"));
        put(&l.at("m"), "b.txt", "team and mine\n");
        let r = settle(l.t(), "t1").unwrap();
        assert_eq!((r.left_markers, r.missing), (vec![], vec![]));
        same(&l.top, &before);
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["b.txt", "new.txt"]);
        assert_eq!(read(l.top.join("b.txt")), "team and mine\n");
        assert_eq!(read(l.top.join("a.txt")), "staged and then edited\n");
        same_git(&l.top, &before);
        assert_eq!(absorb(l.t(), "t1").map(|m| matches!(m, Merge::Done { files, .. } if files.is_empty())), Ok(true));
    }

    #[test]
    fn result_deletes_and_adds() {
        let l = Lab::new();
        l.put("dir/only.txt", "x\n");
        l.put("part", "a file\n");
        l.put("was/a/x.txt", "x\n");
        l.commit("second");
        l.put("src/build.log", "ignored\n");
        l.team();
        let a = l.builder("b1");
        for f in ["dir/only.txt", "src/c.txt", "part", "was/a/x.txt"] {
            fs::remove_file(a.join(f)).unwrap();
        }
        fs::remove_dir_all(a.join("was")).unwrap();
        // a file where a folder was, and a folder where a file was
        put(&a, "was", "now a file\n");
        put(&a, "part/one.txt", "1\n");
        put(&a, "deep/er/n.txt", "n\n");
        put(&a, "empty.txt", "");
        l.merged("b1");
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["deep/er/n.txt", "dir/only.txt", "empty.txt", "part", "part/one.txt", "src/c.txt", "was", "was/a/x.txt"]);
        assert!(!l.top.join("dir").exists(), "an empty folder goes, as git does it");
        assert!(l.top.join("src/build.log").exists() && !l.top.join("src/c.txt").exists());
        assert_eq!((read(l.top.join("was")), read(l.top.join("part/one.txt"))), ("now a file\n".into(), "1\n".into()));
        assert_eq!((read(l.top.join("deep/er/n.txt")), read(l.top.join("empty.txt"))), ("n\n".into(), String::new()));
        same_git(&l.top, &before);
        let st = git(&l.top, &["status", "--porcelain", "-uall"]);
        assert!(st.contains("?? deep/er/n.txt\n") && st.contains(" D src/c.txt\n"), "{st}");
    }

    #[test]
    fn result_leaves_the_index() {
        let l = messy();
        l.put("b.txt", "staged b\n");
        git(&l.top, &["add", "b.txt"]);
        l.team();
        let a = l.builder("b1");
        put(&a, "b.txt", "team\n");
        put(&a, "new.txt", "team\n");
        fs::remove_file(a.join("a.txt")).unwrap();
        l.merged("b1");
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["a.txt", "b.txt", "new.txt"]);
        same_git(&l.top, &before);
        assert_eq!(git(&l.top, &["show", ":b.txt"]), "staged b\n");
        assert_eq!(git(&l.top, &["show", ":a.txt"]), "staged\n");
        assert_eq!(git(&l.top, &["stash", "list"]).lines().count(), 1);
    }

    #[test]
    fn a_team_that_changed_nothing() {
        let l = messy();
        l.team();
        let before = state(&l.top);
        l.builder("b1");
        assert_eq!(l.merged("b1"), [""; 0]);
        assert_eq!(l.put_result(), [""; 0]);
        l.put("a.txt", "mine\n");
        let before2 = state(&l.top);
        assert_eq!(l.put_result(), [""; 0]);
        same(&l.top, &before2);
        assert_ne!(before.1, Vec::<String>::new());
    }

    /// What is in the project cannot be undone in `m`: a later result would take it for the user's.
    #[test]
    fn no_undo_of_what_the_project_has() {
        let l = Lab::new();
        let m = l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        assert_eq!(l.put_result(), ["a.txt"]);
        let why = undo(l.t(), "t1").unwrap_err();
        assert!(why.contains("already in the project"), "{why}");
        assert_eq!(read(m.join("a.txt")), "team\n");
        settle(l.t(), "t1").unwrap();
        // a later merge can go, and only that
        put(&b, "b.txt", "team\n");
        l.merged("b2");
        undo(l.t(), "t1").unwrap();
        assert_eq!((read(m.join("a.txt")), read(m.join("b.txt"))), ("team\n".into(), "b\n".into()));
        l.merged("b2");
        assert_eq!(l.put_result(), ["b.txt"]);
    }

    /// The way back outlives Git's cleaning, and the user's branches, tags and other refs do not show it.
    #[test]
    fn the_version_before_a_result_outlives_gc() {
        let l = messy();
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        l.put("b.txt", "only in that version\n");
        let mine = read(l.top.join("b.txt"));
        let refs = git(&l.top, &["for-each-ref"]);
        let Outcome::Put { before, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        git(&l.top, &["gc", "--quiet", "--prune=now"]);
        assert_eq!(git(&l.top, &["show", &format!("{before}:b.txt")]), mine);
        assert_eq!(git(&l.top, &["for-each-ref"]), refs);
        assert_eq!(git(&l.at("m"), &["for-each-ref"]), refs);
    }

    /// Another Nova has the team, or another call in this one.
    #[test]
    fn one_call_at_a_time_for_a_team() {
        let l = Lab::new();
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "a.txt", "team\n");
        put(&b, "b.txt", "team\n");
        let file = l.data().join("worktrees/t1.lock");
        let other = File::options().write(true).create(true).truncate(false).share_mode(0).open(&file).unwrap();
        for r in [
            merge(l.t(), "t1", "b1").err(), absorb(l.t(), "t1").err(), settle(l.t(), "t1").err(), undo(l.t(), "t1").err(),
            next(l.t(), "t1", "b1").err(), result(l.t(), "t1").err(), remove(l.t(), "t1", "b1", true).err(),
        ] {
            assert!(r.as_deref().is_some_and(|e| e.contains("Another Nova")), "{r:?}");
        }
        assert!(file.exists());
        drop(other);
        // left by a Nova that ended: nobody holds it. In this Nova the second call waits
        std::thread::scope(|x| {
            for n in ["b1", "b2"] {
                let (data, l) = (l.data(), &l);
                x.spawn(move || {
                    DATA.set(data);
                    merge(l.t(), "t1", n).unwrap();
                });
            }
        });
        assert_eq!(l.put_result(), ["a.txt", "b.txt"]);
        assert!(!file.exists());
    }

    /// The merge starts from what the team was given, not from the user's last commit: a change the user takes back is not
    /// brought back, and what they change again is no clash.
    #[test]
    fn what_the_user_took_back_stays_away() {
        let l = Lab::new();
        l.put("a.txt", "mine\n");
        l.put("b.txt", "mine\n");
        l.put("scratch.txt", "mine\n");
        l.team();
        let a = l.builder("b1");
        put(&a, "one.txt", "1\n");
        put(&a, "two.txt", "2\n");
        l.merged("b1");
        l.put("a.txt", "a\n");
        l.put("b.txt", "mine, again\n");
        fs::remove_file(l.top.join("scratch.txt")).unwrap();
        assert_eq!(l.put_result(), ["one.txt", "two.txt"]);
        assert_eq!((read(l.top.join("a.txt")), read(l.top.join("b.txt"))), ("a\n".into(), "mine, again\n".into()));
        assert!(!l.top.join("scratch.txt").exists());
        // the same for the team's own work once it is in the project
        fs::remove_file(l.top.join("one.txt")).unwrap();
        l.put("two.txt", "2, and mine\n");
        next(l.t(), "t1", "b1").unwrap().unwrap();
        put(&a, "three.txt", "3\n");
        l.merged("b1");
        assert_eq!(l.put_result(), ["three.txt"]);
        assert!(!l.top.join("one.txt").exists());
        assert_eq!(read(l.top.join("two.txt")), "2, and mine\n");
        // the merge that took the user's changes in is undone: they are still theirs
        l.put("a.txt", "a, later\n");
        assert!(matches!(absorb(l.t(), "t1"), Ok(Merge::Done { files, .. }) if files.contains(&"a.txt".to_string())));
        undo(l.t(), "t1").unwrap();
        let before = state(&l.top);
        assert_eq!(l.put_result(), [""; 0]);
        same(&l.top, &before);
    }

    /// A team that goes on with a next goal is a new team for git: it begins with what the first one put into the project.
    #[test]
    fn a_next_team_starts_from_what_the_first_one_left() {
        for user_commits in [false, true] {
            let l = Lab::new();
            // one round: `m` from the project as it is, one builder changes the line, and the result goes into the project
            let round = |team: &str, was: &str, text: &str| {
                let m = add(l.t(), team, "m", &snapshot(l.t()).unwrap()).unwrap();
                assert_eq!(read(m.join("a.txt")), was);
                let b = add(l.t(), team, "b1", git(&m, &["rev-parse", "HEAD"]).trim()).unwrap();
                put(&b, "a.txt", text);
                assert!(matches!(merge(l.t(), team, "b1").unwrap(), Merge::Done { files, .. } if files == ["a.txt"]));
                let Outcome::Put { files, failed, kept, .. } = result(l.t(), team).unwrap() else { panic!("{team}") };
                assert_eq!((files, failed.len(), kept.len()), (vec!["a.txt".to_string()], 0, 0));
                assert_eq!(read(l.top.join("a.txt")), text);
                // nothing in them is only there
                for n in ["b1", "m"] {
                    assert_eq!(remove(l.t(), team, n, false), Ok(true), "{team} {n}");
                }
            };
            let there = names_in(&l, "");
            round("t1", "a\n", "first\n");
            if user_commits {
                l.commit("the first goal");
            }
            round("t2", "first\n", "second\n");
            assert_eq!(names_in(&l, ""), there, "no other version of the file is kept beside it");
            assert_eq!(git(&l.top, &["status", "--porcelain"]), " M a.txt\n");
        }
    }

    #[test]
    fn a_file_deleted_here_and_edited_there() {
        for user_deletes in [true, false] {
            let l = Lab::new();
            l.team();
            let a = l.builder("b1");
            let (deletes, edits) = if user_deletes { (&l.top, &a) } else { (&a, &l.top) };
            fs::remove_file(deletes.join("a.txt")).unwrap();
            put(edits, "a.txt", "edited\n");
            l.merged("b1");
            let before = state(&l.top);
            assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["a.txt".into()], kept: vec![], before: None }));
            same(&l.top, &before);
        }
        // both deleted it, or both made the same file: no clash
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        for d in [&a, &l.top] {
            fs::remove_file(d.join("a.txt")).unwrap();
            put(d, "same.txt", "x\n");
        }
        l.merged("b1");
        assert_eq!(l.put_result(), [""; 0]);
        // both made a file of that name, not the same one
        put(&a, "other.txt", "team\n");
        l.merged("b1");
        l.put("other.txt", "mine\n");
        assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["other.txt".into()], kept: vec![], before: None }));
        assert_eq!(read(l.top.join("other.txt")), "mine\n");
    }

    #[test]
    fn the_user_committed_or_changed_branch() {
        let l = Lab::new();
        l.put("ten.txt", TEN);
        l.commit("second");
        l.put("a.txt", "started\n");
        l.team();
        let a = l.builder("b1");
        put(&a, "ten.txt", &TEN.replace("9\n", "nine\n"));
        l.merged("b1");
        // committed what the team began with, and more
        l.put("ten.txt", &TEN.replace("1\n2\n", "one\n2\n"));
        let c = l.commit("mine");
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["ten.txt"]);
        assert_eq!(read(l.top.join("ten.txt")), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n10\n");
        assert_eq!(l.head(), c);
        same_git(&l.top, &before);
        // another branch, with other files
        git(&l.top, &["stash", "push", "--quiet"]);
        git(&l.top, &["checkout", "--quiet", "-b", "other", "HEAD~2"]);
        l.put("side.txt", "s\n");
        l.commit("side");
        next(l.t(), "t1", "b1").unwrap().unwrap();
        put(&a, "more.txt", "m\n");
        l.merged("b1");
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["more.txt"]);
        assert!(!l.top.join("ten.txt").exists() && l.top.join("side.txt").exists());
        same_git(&l.top, &before);
        // in the middle of a merge of the user's: later
        l.put(".git/MERGE_HEAD", &format!("{c}\n"));
        assert!(result(l.t(), "t1").is_err() && absorb(l.t(), "t1").is_err());
    }

    #[test]
    fn a_result_in_a_folder_with_a_space_and_hebrew_letters() {
        let l = Lab::named("הפרויקט שלי & more");
        l.put("תיקייה/קובץ [1].txt", TEN);
        l.commit("second");
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "תיקייה/קובץ [1].txt", &TEN.replace("5", "a"));
        put(&a, "תיקייה/!חדש *.txt".replace('*', "#").as_str(), "n\n");
        put(&b, "תיקייה/קובץ [1].txt", &TEN.replace("5", "b"));
        l.merged("b1");
        assert_eq!(l.clashed("b2"), ["תיקייה/קובץ [1].txt"]);
        assert_eq!(settle(l.t(), "t1").unwrap().left_markers, ["תיקייה/קובץ [1].txt"]);
        put(&l.at("m"), "תיקייה/קובץ [1].txt", "ab\n");
        settle(l.t(), "t1").unwrap();
        assert_eq!(l.put_result(), ["תיקייה/!חדש #.txt", "תיקייה/קובץ [1].txt"]);
        assert_eq!(read(l.top.join("תיקייה/קובץ [1].txt")), "ab\n");
    }

    /// Files Git does not show are the user's too: a new file of the team's never goes over one.
    #[test]
    fn result_never_goes_over_what_git_does_not_show() {
        let team = |path: &str| {
            let l = Lab::new();
            l.team();
            let a = l.builder("b1");
            put(&a, ".gitignore", "nothing\n");
            put(&a, path, "team\n");
            l.merged("b1");
            // the rule of the project still hides it
            l
        };
        let l = team("local.log");
        l.put("local.log", "mine\n");
        assert!(l.blocked("local.log").contains("already"));
        assert_eq!(read(l.top.join("local.log")), "mine\n");
        // the same bytes are no loss
        l.put("local.log", "team\n");
        assert_eq!(l.put_result(), [".gitignore"]);
        // a folder where the file would be, and a file where the folder would be
        let l = team("out.log");
        l.put("out.log/x.txt", "mine\n");
        l.blocked("out.log");
        let l = team("target/x.txt");
        l.put("target", "mine\n");
        fs::write(l.top.join(".git/info/exclude"), "target\n").unwrap();
        l.blocked("target/x.txt");
        // through a link to somewhere else
        let l = team("target/x.txt");
        let far = l.dir.path().join("far");
        fs::create_dir(&far).unwrap();
        junction(&l.top.join("target"), &far);
        l.blocked("target/x.txt");
        assert_eq!(fs::read_dir(&far).unwrap().count(), 0);
        // into a git project of its own
        let l = team("tool/new.txt");
        git(&l.top, &["init", "--quiet", "tool"]);
        l.put("tool/x.txt", "mine\n");
        l.blocked("tool/new.txt");
    }

    /// Another program has a file open: nothing is written, and it says which.
    #[test]
    fn result_with_a_file_held_open() {
        let l = Lab::new();
        l.put("held.txt", "h\n");
        l.put("gone.txt", "g\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, "held.txt", "team\n");
        put(&a, "z.txt", "team\n");
        fs::remove_file(a.join("gone.txt")).unwrap();
        l.merged("b1");
        for f in ["held.txt", "gone.txt"] {
            let script = format!("$f=[IO.File]::Open('{}','Open','Read','Read'); 'open'; Start-Sleep 60", s(&l.top.join(f)));
            let mut p = Command::new("powershell").args(["-NoProfile", "-Command", &script]).stdout(std::process::Stdio::piped()).spawn().unwrap();
            let mut said = String::new();
            io::BufRead::read_line(&mut io::BufReader::new(p.stdout.as_mut().unwrap()), &mut said).unwrap();
            assert_eq!(said.trim(), "open");
            let why = l.blocked(f);
            p.kill().unwrap();
            p.wait().unwrap();
            assert!(why.contains("another program"), "{why}");
        }
        // read-only: the user's wish, not a fault
        let set = |on: bool| {
            let mut p = fs::metadata(l.top.join("held.txt")).unwrap().permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            p.set_readonly(on);
            fs::set_permissions(l.top.join("held.txt"), p).unwrap();
        };
        set(true);
        assert!(l.blocked("held.txt").contains("read-only"));
        set(false);
        assert_eq!(l.put_result(), ["a.txt", "gone.txt", "held.txt", "z.txt"]);
    }

    /// The last moment before a file is written: what changed since the snapshot is seen, and nobody else writes from then on.
    #[test]
    fn a_file_that_changes_at_the_last_moment() {
        let l = Lab::new();
        let new = l.dir.path().join("new");
        put(l.dir.path(), "new", "team\n");
        let step = |was| Step { path: "a.txt".into(), new: Some(new.clone()), was, aside: None };
        let at = l.top.join("a.txt");
        assert!(hold(&at, &step(There::File(hash(b"older\n")))).is_ok_and(|h| h.is_none()));
        let s = step(There::File(hash(b"a\n")));
        let held = hold(&at, &s).unwrap().unwrap();
        assert!(fs::write(&at, "mine\n").is_err());
        assert_eq!(read(at.clone()), "a\n");
        write(&l.top, &s, held).unwrap();
        assert_eq!(read(at.clone()), "team\n");
        // one that was not there, and is now
        l.put("a.txt", "mine\n");
        let s = step(There::Nothing);
        let held = hold(&at, &s).unwrap().unwrap();
        assert!(write(&l.top, &s, held).is_err());
        assert_eq!(read(at.clone()), "mine\n");
        // one that goes: no other program can delete it and make it again before Nova deletes it
        let s = Step { path: "a.txt".into(), new: None, was: There::File(hash(b"mine\n")), aside: None };
        let held = hold(&at, &s).unwrap().unwrap();
        put(l.dir.path(), "save", "the user's save\n");
        assert!(fs::write(&at, "again\n").is_err() && fs::remove_file(&at).is_err());
        assert!(fs::rename(l.dir.path().join("save"), &at).is_err());
        write(&l.top, &s, held).unwrap();
        assert!(!at.exists());
        // a link that goes
        symlink_file("b.txt", &at).unwrap();
        let s = Step { path: "a.txt".into(), new: None, was: There::Link("b.txt".into()), aside: None };
        let held = hold(&at, &s).unwrap().unwrap();
        assert!(fs::remove_file(&at).is_err());
        write(&l.top, &s, held).unwrap();
        assert!(!is_link(&at) && l.top.join("b.txt").exists());
    }

    /// An editor puts its own file in the place of one Nova is about to write: the user's save stays.
    #[test]
    fn a_save_that_replaces_the_file_is_kept() {
        let l = Lab::new();
        let new = l.dir.path().join("new");
        put(l.dir.path(), "new", "team\n");
        let at = l.top.join("a.txt");
        let s = Step { path: "a.txt".into(), new: Some(new), was: There::File(hash(b"a\n")), aside: None };
        let held = hold(&at, &s).unwrap().unwrap();
        put(l.dir.path(), "save", "the user's save\n");
        let saved = fs::rename(l.dir.path().join("save"), &at).is_ok();
        let r = write(&l.top, &s, held);
        assert_eq!(read(at.clone()), if saved { "the user's save\n" } else { "team\n" });
        assert_eq!(r.is_err(), saved);
        assert_eq!(git(&l.top, &["status", "--porcelain", "-uall"]), " M a.txt\n", "nothing is left beside it");
        // the same where a link takes its place
        let to = l.dir.path().join("link");
        symlink_file("b.txt", &to).unwrap();
        let s = Step { path: "src/c.txt".into(), new: Some(to), was: There::File(hash(b"c\n")), aside: None };
        let at = l.top.join("src/c.txt");
        for save in [true, false] {
            let held = hold(&at, &s).unwrap().unwrap();
            put(l.dir.path(), "save", "the user's save\n");
            let saved = save && fs::rename(l.dir.path().join("save"), &at).is_ok();
            assert_eq!(write(&l.top, &s, held).is_err(), saved);
            assert_eq!(is_link(&at), !saved);
            if saved {
                assert_eq!(read(at.clone()), "the user's save\n");
                fs::write(&at, "c\n").unwrap();
            }
        }
        assert_eq!(fs::read_dir(l.top.join("src")).unwrap().count(), 1);
    }

    /// The file is another one after a write, but with what the user gave it.
    #[test]
    fn a_written_file_keeps_its_attributes() {
        use std::os::windows::fs::MetadataExt;
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        let at = l.top.join("a.txt");
        fs::write(format!("{}:mark", s(&at)), "stream").unwrap();
        for args in [vec!["attrib", "+h", s(&at)], vec!["icacls", s(&at), "/grant", "*S-1-1-0:(R)"]] {
            assert!(Command::new(args[0]).args(&args[1..]).output().unwrap().status.success());
        }
        let rights = || String::from_utf8_lossy(&Command::new("icacls").arg(&at).output().unwrap().stdout).into_owned();
        let (was, may) = (fs::metadata(&at).unwrap(), rights());
        assert_eq!(l.put_result(), ["a.txt"]);
        let now = fs::metadata(&at).unwrap();
        assert_eq!(read(at.clone()), "team\n");
        assert_eq!((now.file_attributes() & 0x2, now.creation_time()), (0x2, was.creation_time()));
        assert_eq!(rights(), may);
        assert_eq!(fs::read_to_string(format!("{}:mark", s(&at))).unwrap(), "stream");
        assert_eq!(git(&l.top, &["status", "--porcelain", "-uall"]), " M a.txt\n");
    }

    /// Nova ended with a save of the user's under a name of its own: it is kept under another one, told, and never written over.
    #[test]
    fn a_save_that_was_set_aside_is_kept_and_told() {
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, "src/c.txt", "team\n");
        l.merged("b1");
        l.put("a.txt", "team\n");
        l.put("src/c.txt", "saved first\n");
        // stopped before it went back, and while it went back
        fs::write(beside(&l.top.join("a.txt")).1, "the user's save\n").unwrap();
        fs::write(beside(&l.top.join("src/c.txt")).0, "saved last\n").unwrap();
        l.cut_off(&[("a.txt", Some("a\n"), "team\n"), ("src/c.txt", Some("c\n"), "team\n")]);
        let Outcome::Clash { files, kept, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!(files, ["src/c.txt"]);
        let there = |kept: &[Kept]| kept.iter().map(|k| (k.file.clone(), read(l.top.join(&k.at)))).collect::<Vec<_>>();
        let both = [("a.txt".to_string(), "the user's save\n".to_string()), ("src/c.txt".into(), "saved last\n".into())];
        assert_eq!(there(&kept), both);
        assert!(!beside(&l.top.join("a.txt")).1.exists());
        // the next results write the same files, and still tell it until the user took them away
        l.put("src/c.txt", "c\n");
        l.put("a.txt", "a\n");
        let Outcome::Put { files, failed, kept, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!((files, failed), (vec!["a.txt".to_string(), "src/c.txt".into()], vec![]));
        assert_eq!(there(&kept), both);
        // one more under the same name
        fs::write(beside(&l.top.join("a.txt")).1, "another save\n").unwrap();
        l.cut_off(&[("a.txt", Some("a\n"), "team\n")]);
        let Outcome::Put { kept, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!(there(&kept).len(), 3);
        for k in &kept {
            fs::remove_file(l.top.join(&k.at)).unwrap();
        }
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Put { kept, .. } if kept.is_empty()));
    }

    fn told(l: &Lab, kept: &[Kept]) -> Vec<(String, String)> {
        kept.iter().map(|k| (k.file.clone(), read(l.top.join(&k.at)))).collect()
    }

    /// Nova ended between the two renames, and the user got the missing file back from Git: their edits are only in the
    /// file beside it. They stay on disk, and the caller hears of them also when the team goes.
    #[test]
    fn the_only_copy_of_an_edit_is_never_cleared_away() {
        for with_remove in [true, false] {
            let l = Lab::new();
            l.put("a.txt", "a\nmine, not committed\n");
            l.team();
            let a = l.builder("b1");
            put(&a, "a.txt", "team\na\nmine, not committed\n");
            l.merged("b1");
            let first = snapshot(l.t()).unwrap();
            fs::rename(l.top.join("a.txt"), beside(&l.top.join("a.txt")).1).unwrap();
            fs::write(l.at("m").with_extension("before"), &first).unwrap();
            fs::write(l.at("m").with_extension("part"), "").unwrap();
            l.cut_off(&[("a.txt", Some("a\nmine, not committed\n"), "team\na\nmine, not committed\n")]);
            git(&l.top, &["checkout", "--", "a.txt"]);
            let kept = if with_remove {
                let r = super::remove(l.t(), "t1", "m", true).unwrap();
                assert_eq!((r.gone, r.before), (true, Some(first)));
                r.kept
            } else {
                match result(l.t(), "t1").unwrap() {
                    Outcome::Put { kept, .. } | Outcome::Clash { kept, .. } => kept,
                }
            };
            assert_eq!(told(&l, &kept), [("a.txt".to_string(), "a\nmine, not committed\n".to_string())]);
        }
    }

    /// The same for a save that came out as the new version, and for files in a folder that is a link by now.
    #[test]
    fn a_save_is_told_wherever_it_ended_up() {
        let l = Lab::new();
        l.team();
        fs::write(beside(&l.top.join("a.txt")).0, "saved last\n").unwrap();
        fs::write(beside(&l.top.join("src/c.txt")).1, "c\n").unwrap();
        fs::rename(l.top.join("src"), l.top.join("moved")).unwrap();
        junction(&l.top.join("src"), &l.top.join("moved"));
        l.cut_off(&[("a.txt", Some("a\n"), "team\n"), ("src/c.txt", Some("c\n"), "team\n")]);
        let r = super::remove(l.t(), "t1", "m", true).unwrap();
        assert_eq!(told(&l, &r.kept), [("a.txt".to_string(), "saved last\n".to_string()), ("src/c.txt".into(), "c\n".into())]);
        assert_eq!((r.gone, r.before), (true, None));
    }

    /// First the note, then the move: a save under a new name that nobody knows of is as good as lost.
    #[test]
    fn a_save_that_cannot_be_noted_is_not_moved() {
        let l = Lab::new();
        l.team();
        let old = beside(&l.top.join("a.txt")).1;
        fs::write(&old, "the user's save\n").unwrap();
        l.cut_off(&[("a.txt", Some("a\n"), "team\n")]);
        let kept = l.at("m").with_extension("kept");
        fs::create_dir(&kept).unwrap();
        assert!(result(l.t(), "t1").is_err());
        assert!(old.exists() && l.at("m").with_extension("writing").exists());
        fs::remove_dir(&kept).unwrap();
        // stopped after the note
        fs::write(&kept, json!([{"file": "a.txt", "at": old.with_extension("saved1").file_name().unwrap().to_str()}]).to_string()).unwrap();
        let Outcome::Put { kept, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!(told(&l, &kept), [("a.txt".to_string(), "the user's save\n".to_string())]);
    }

    /// An edit Git does not see (the same size and time) is in no snapshot: the file is not touched.
    #[test]
    fn an_edit_git_does_not_see_is_not_written_over() {
        let l = Lab::new();
        l.put("gone.txt", "1234\n");
        l.commit("second");
        age(&l.top);
        git(&l.top, &["status"]);
        git(&l.top, &["update-index", "--refresh"]);
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        fs::remove_file(a.join("gone.txt")).unwrap();
        l.merged("b1");
        let edit = |name: &str, text: &str| {
            let at = fs::metadata(l.top.join(name)).unwrap().modified().unwrap();
            l.put(name, text);
            File::options().write(true).open(l.top.join(name)).unwrap().set_modified(at).unwrap();
        };
        for (f, was, mine) in [("a.txt", "a\n", "m\n"), ("gone.txt", "1234\n", "mine\n")] {
            edit(f, mine);
            let why = l.blocked(f);
            assert!(why.contains("Save it again"), "{why}");
            assert_eq!(read(l.top.join(f)), mine);
            edit(f, was);
        }
        assert_eq!(l.put_result(), ["a.txt", "gone.txt"]);
    }

    /// The same where git's index has two names for the file, or its name in other capital letters: `add` looks at one of them,
    /// or at none, and the others still say what was there before.
    #[test]
    fn an_edit_git_does_not_see_in_a_file_with_other_names_is_kept() {
        for case in ["both go", "both change", "one changes", "one name in other letters", "a folder in other letters"] {
            let l = Lab::new();
            let twins = case.contains("go") || case.contains("change");
            l.put("d/w.txt", "a\n");
            let id = git(&l.top, &["hash-object", "-w", "a.txt"]);
            if twins {
                git(&l.top, &["update-index", "--add", "--cacheinfo", &format!("100644,{},A.txt", id.trim())]);
            }
            l.commit("second");
            l.team();
            let a = l.builder("b1");
            let f = if case.starts_with("a folder") { "d/w.txt" } else { "a.txt" };
            if case == "both go" {
                fs::remove_file(a.join("a.txt")).unwrap();
            } else {
                put(&a, f, "team\n");
            }
            if case == "both change" {
                let id = git(&a, &["hash-object", "-w", "a.txt"]);
                for n in ["A.txt", "a.txt"] {
                    git(&a, &["-c", "core.ignoreCase=false", "update-index", "--add", "--cacheinfo", &format!("100644,{},{n}", id.trim())]);
                }
                git(&a, &["commit", "--quiet", "-m", "both"]);
            }
            // not `merged`: two names with different content never look clean in `m`
            assert!(matches!(merge(l.t(), "t1", "b1"), Ok(Merge::Done { .. })));
            match case {
                "one name in other letters" => drop(git(&l.top, &["mv", "a.txt", "A.txt"])),
                "a folder in other letters" => {
                    git(&l.top, &["mv", "d", "t"]);
                    git(&l.top, &["mv", "t", "D"]);
                }
                _ => {}
            }
            age(l.top.join(f).parent().unwrap());
            git(&l.top, &["update-index", "--refresh"]);
            let at = fs::metadata(l.top.join(f)).unwrap().modified().unwrap();
            l.put(f, "m\n");
            File::options().write(true).open(l.top.join(f)).unwrap().set_modified(at).unwrap();
            assert!(!git(&l.top, &["status", "--porcelain"]).contains(" M"), "{case}: git sees it");
            let r = result(l.t(), "t1").unwrap();
            assert_eq!(fs::read_to_string(l.top.join(f)).ok().as_deref(), Some("m\n"), "{case}: {r:?}");
            assert!(matches!(&r, Outcome::Put { files, failed, .. } if files.is_empty() && failed.iter().any(|f| f.why == UNSEEN)), "{case}: {r:?}");
        }
    }

    /// Nova's own files beside the user's are no work of anybody, and a file that is missing for a moment is not deleted.
    #[test]
    fn a_result_that_was_cut_off_is_no_change_of_the_users() {
        let l = Lab::new();
        let m = l.team();
        let clean = snapshot(l.t()).unwrap();
        let (new, old, part) = beside(&l.top.join("src/c.txt"));
        for f in [&new, &part, &old.with_extension("saved1"), &old.with_extension("saved12")] {
            fs::write(f, "x\n").unwrap();
        }
        assert_eq!(snapshot(l.t()).unwrap(), clean);
        l.put("src/.nova-notes.old", "the user's\n");
        assert_ne!(snapshot(l.t()).unwrap(), clean);
        fs::remove_file(l.top.join("src/.nova-notes.old")).unwrap();
        fs::remove_file(new).unwrap();
        fs::rename(l.top.join("src/c.txt"), &old).unwrap();
        l.put("b.txt", "mine\n");
        l.cut_off(&[("src/c.txt", Some("c\n"), "team\n")]);
        assert!(matches!(absorb(l.t(), "t1"), Ok(Merge::Done { files, .. }) if files == ["b.txt"]));
        assert_eq!((read(m.join("src/c.txt")), read(l.top.join("src/c.txt"))), ("c\n".into(), "c\n".into()));
    }

    /// Somebody deleted the folder of `m`: a new one does not make Nova forget what is still to be repaired.
    #[test]
    fn a_new_merge_folder_waits_for_an_old_result() {
        let l = Lab::new();
        let m = l.team();
        let old = beside(&l.top.join("a.txt")).1;
        fs::rename(l.top.join("a.txt"), &old).unwrap();
        l.cut_off(&[("a.txt", Some("a\n"), "team\n")]);
        fs::remove_dir_all(&m).unwrap();
        git(&l.top, &["worktree", "prune"]);
        assert!(add(l.t(), "t1", "m", &l.head()).is_err());
        assert!(m.with_extension("writing").exists() && !m.exists());
        assert!(super::remove(l.t(), "t1", "m", true).unwrap().gone);
        assert_eq!(read(l.top.join("a.txt")), "a\n");
        // the same for a way back that nobody may have been told of
        put(m.parent().unwrap(), "m.before", &l.head());
        assert!(add(l.t(), "t1", "m", &l.head()).is_err());
        assert_eq!(super::remove(l.t(), "t1", "m", true).unwrap().before, Some(l.head()));
        add(l.t(), "t1", "m", &l.head()).unwrap();
    }

    /// A file an agent put where Nova writes its notes leads to one of the user's.
    #[test]
    fn a_note_is_never_written_through_a_link() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "b.txt", "team\n");
        symlink_file(l.top.join("a.txt"), m.with_extension("saving")).unwrap();
        l.merged("b1");
        assert_eq!(read(l.top.join("a.txt")), "a\n");
        fs::hard_link(l.top.join("a.txt"), m.with_extension("saving")).unwrap();
        undo(l.t(), "t1").unwrap();
        assert_eq!(read(l.top.join("a.txt")), "a\n");
        // the files that are there only for a while, and go by themselves
        for f in ["b9.making", "../t1.lock"] {
            symlink_file(l.top.join("a.txt"), m.with_file_name(f)).unwrap();
        }
        add(l.t(), "t1", "b9", &l.head()).unwrap();
        undo(l.t(), "t1").unwrap();
        assert_eq!(read(l.top.join("a.txt")), "a\n");
        // and a file of a worktree that is the same file as one of the user's
        fs::remove_file(m.join("b.txt")).unwrap();
        fs::hard_link(l.top.join("b.txt"), m.join("b.txt")).unwrap();
        l.put("b.txt", "mine\n");
        undo(l.t(), "t1").unwrap();
        assert_eq!((read(l.top.join("b.txt")), read(m.join("b.txt"))), ("mine\n".into(), "b\n".into()));
    }

    /// Something has a name Nova would use beside a file: it stays, and nothing is written.
    #[test]
    fn a_name_beside_a_file_that_is_taken() {
        let l = Lab::new();
        let new = l.dir.path().join("new");
        put(l.dir.path(), "new", "team\n");
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, "b.txt", "team\n");
        l.merged("b1");
        let at = l.top.join("a.txt");
        for taken in [beside(&at).0, beside(&at).1] {
            fs::write(&taken, "somebody's\n").unwrap();
            let s = Step { path: "a.txt".into(), new: Some(new.clone()), was: There::File(hash(b"a\n")), aside: None };
            let held = hold(&at, &s).unwrap().unwrap();
            assert!(write(&l.top, &s, held).is_err());
            assert_eq!((read(at.clone()), read(taken.clone())), ("a\n".into(), "somebody's\n".into()));
            l.blocked("a.txt");
            fs::remove_file(&taken).unwrap();
        }
        assert_eq!(l.put_result(), ["a.txt", "b.txt"]);
    }

    /// The team goes after a result that was cut off: the user's file comes back first.
    #[test]
    fn removing_the_merge_folder_repairs_a_result_that_was_cut_off() {
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        let old = beside(&l.top.join("a.txt")).1;
        fs::rename(l.top.join("a.txt"), &old).unwrap();
        l.cut_off(&[("a.txt", Some("a\n"), "team\n")]);
        // not while it cannot: another program has it open
        let open = grip(&old);
        assert!(remove(l.t(), "t1", "m", true).is_err());
        assert!(l.at("m").with_extension("writing").exists());
        drop(open);
        assert_eq!(remove(l.t(), "t1", "m", true), Ok(true));
        assert_eq!(read(l.top.join("a.txt")), "a\n");
        assert_eq!(git(&l.top, &["status", "--porcelain", "-uall"]), "");
    }

    /// What Nova finds at its start: every worktree it made, with the project it belongs to, and nothing else.
    #[test]
    fn worktrees_of_every_team_are_found() {
        let l = Lab::named("My proj ש");
        assert_eq!(left(), []);
        let (m, c) = l.tree("m");
        l.builder("b1");
        add(l.t(), "t2", "b1", &c).unwrap();
        let root = l.data().join("worktrees");
        // nothing Nova made: a name of another kind, a file, a link, an empty folder
        fs::create_dir_all(root.join(".tmp").join("x")).unwrap();
        fs::create_dir_all(root.join("Not Nova").join("b1")).unwrap();
        put(&root.join("t2"), "note", "x");
        fs::create_dir(root.join("t2").join("b9")).unwrap();
        let mine = l.dir.path().join("mine");
        put(&mine, "keep.txt", "mine\n");
        symlink_dir(&mine, root.join("t2").join("b8")).unwrap();
        let found: Vec<_> = left().into_iter().map(|x| (x.team, x.name, real(Path::new(&x.top)) == real(&l.top), x.dir)).collect();
        let at = |t: &str, n: &str| (t.to_string(), n.to_string(), true, s(&root.join(t).join(n)).to_string());
        assert_eq!(found, [at("t1", "b1"), at("t1", "m"), at("t2", "b1")]);
        // one that leads nowhere any more is named without a project
        fs::remove_file(m.join(".git")).unwrap();
        assert_eq!(left()[1], Left { team: "t1".into(), name: "m".into(), dir: s(&m).into(), top: String::new(), busy: false });
        // not while it is made
        let held = making(&root.join("t2").join("b1")).unwrap();
        assert_eq!(left().len(), 2);
        drop(held);
        assert_eq!(read(mine.join("keep.txt")), "mine\n");
    }

    /// A team that is at work in one Nova: another Nova sees it, and can do nothing to it.
    #[test]
    fn a_team_at_work_belongs_to_one_nova() {
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        let file = l.data().join("worktrees/t1.run");
        let busy = || left().iter().map(|x| x.busy).collect::<Vec<_>>();
        // this Nova has it: its own calls go on, and asking again is fine
        assert_eq!((claim("t1"), claim("t1")), (Ok(true), Ok(true)));
        assert!(File::options().write(true).open(&file).is_err(), "nobody else can open it");
        assert_eq!(busy(), [false, false]);
        l.merged("b1");
        unclaim("t1");
        assert!(!file.exists());
        // another Nova has it
        let other = hold_open(&file).unwrap();
        assert_eq!(claim("t1"), Ok(false));
        assert_eq!(busy(), [true, true]);
        let start = snapshot(l.t()).unwrap();
        for r in [
            merge(l.t(), "t1", "b1").err(), undo(l.t(), "t1").err(), result(l.t(), "t1").err(), merged_at(l.t(), "t1", &start).err(),
            remove(l.t(), "t1", "b1", false).err(), remove(l.t(), "t1", "m", true).err(),
        ] {
            assert!(r.as_deref().is_some_and(|e| e.contains("Another Nova")), "{r:?}");
        }
        // another team is free
        assert_eq!(claim("t2"), Ok(true));
        unclaim("t2");
        drop(other);
        assert_eq!(busy(), [false, false]);
        // left by a PC that went off: nobody has it
        fs::write(&file, "").unwrap();
        assert_eq!(busy(), [false, false]);
        assert_eq!(claim("t1"), Ok(true));
        unclaim("t1");
        assert!(claim("..").is_err());
    }

    /// After a restart: where the merge folder is, whatever Nova remembers of it.
    #[test]
    fn where_the_merge_folder_is_after_a_restart() {
        let l = Lab::new();
        let start = snapshot(l.t()).unwrap();
        assert!(merged_at(l.t(), "t1", &start).is_err(), "there is none");
        let m = l.team();
        let head = || git(&m, &["rev-parse", "HEAD"]).trim().to_string();
        let at = |head: &str, clean: bool, has: bool| Ok(At { head: head.into(), start: start.clone(), clean, has, put: false, begun: false });
        assert_eq!(merged_at(l.t(), "t1", &start), at(&start, true, true));
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        put(&a, "a.txt", "one\n");
        l.merged("b1");
        let one = head();
        assert_eq!(merged_at(l.t(), "t1", &start), at(&one, true, true));
        // what a check left there
        put(&m, "made.txt", "x\n");
        assert_eq!(merged_at(l.t(), "t1", &one), at(&one, false, true));
        fs::remove_file(m.join("made.txt")).unwrap();
        // an open clash; and after the undo the merge that was not marked as good is out too
        put(&b, "a.txt", "two\n");
        l.clashed("b2");
        assert_eq!(merged_at(l.t(), "t1", &one), at(&one, false, true));
        assert_eq!(undo(l.t(), "t1").unwrap(), one);
        assert_eq!(undo(l.t(), "t1").unwrap(), one);
        // cut off half way
        fs::write(m.with_extension("half"), "").unwrap();
        assert!(!merged_at(l.t(), "t1", &one).unwrap().clean);
        undo(l.t(), "t1").unwrap();
        // a head that is not in it any more
        git(&m, &["reset", "--quiet", "--hard", &start]);
        assert_eq!(merged_at(l.t(), "t1", &one), at(&start, false, false));
        // a result that was cut off
        git(&m, &["reset", "--quiet", "--hard", &one]);
        assert!(merged_at(l.t(), "t1", &one).unwrap().clean);
        l.cut_off(&[("a.txt", Some("a\n"), "one\n")]);
        assert!(!merged_at(l.t(), "t1", &one).unwrap().clean);
        assert!(merged_at(l.t(), "t1", "HEAD").is_err());
        // for a Nova that does not even know the start
        let s = merged_at(l.t(), "t1", "").unwrap();
        assert_eq!((s.head, s.start, s.has), (one, start, false));
    }

    /// The merge folder can go without a question once the project has all of it, and only then.
    #[test]
    fn a_merge_folder_the_project_has_can_go() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, "new.txt", "team\n");
        l.merged("b1");
        let has = || merged_at(l.t(), "t1", "").map(|a| (a.begun, a.put)).unwrap();
        assert_eq!(has(), (false, false));
        assert_eq!(remove(l.t(), "t1", "m", false), Ok(false));
        l.put_result();
        assert_eq!(has(), (true, true));
        // only a part of it is there
        fs::write(m.with_extension("part"), "").unwrap();
        assert_eq!(has(), (true, false));
        assert_eq!(remove(l.t(), "t1", "m", false), Ok(false));
        fs::remove_file(m.with_extension("part")).unwrap();
        // something was added there since
        put(&m, "more.txt", "x\n");
        assert_eq!(remove(l.t(), "t1", "m", false), Ok(false));
        fs::remove_file(m.join("more.txt")).unwrap();
        // more was merged since
        put(&a, "b.txt", "team\n");
        l.merged("b1");
        assert_eq!(has(), (true, false));
        assert_eq!(remove(l.t(), "t1", "m", false), Ok(false));
        l.put_result();
        let r = super::remove(l.t(), "t1", "m", false).unwrap();
        assert!(r.gone && r.before.is_some());
        assert_eq!(read(l.top.join("new.txt")), "team\n");
    }

    /// A result that needs a second call has one way back: to before the first.
    #[test]
    fn the_way_back_is_to_before_the_first_try() {
        let l = Lab::new();
        l.put("shut/x.txt", "x\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, "shut/new.txt", "team\n");
        l.merged("b1");
        let first = snapshot(l.t()).unwrap();
        let shut = l.top.join("shut");
        let rights = |args: &[&str]| assert!(Command::new("icacls").arg(&shut).args(args).output().unwrap().status.success());
        // no new file can be made there
        rights(&["/deny", "*S-1-1-0:(WD)"]);
        let r = result(l.t(), "t1");
        rights(&["/remove:d", "*S-1-1-0"]);
        let Outcome::Put { files, failed, before, .. } = r.unwrap() else { panic!() };
        assert_eq!((files, failed.len(), &before), (vec!["a.txt".to_string()], 1, &first));
        let Outcome::Put { files, failed, before, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!((files, failed, &before), (vec!["shut/new.txt".to_string()], vec![], &first));
        assert_eq!(read(l.at("m").with_extension("before")), first);
        // all of it is there: the next result is another one
        let now = snapshot(l.t()).unwrap();
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Put { before, .. } if before == now));
    }

    /// A call that wrote nothing is no first part of a result.
    #[test]
    fn a_try_that_wrote_nothing_leaves_no_trace() {
        let l = Lab::new();
        l.put("shut/x.txt", "x\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "shut/new.txt", "team\n");
        l.merged("b1");
        let shut = l.top.join("shut");
        let rights = |args: &[&str]| assert!(Command::new("icacls").arg(&shut).args(args).output().unwrap().status.success());
        rights(&["/deny", "*S-1-1-0:(WD)"]);
        let r = result(l.t(), "t1");
        rights(&["/remove:d", "*S-1-1-0"]);
        assert!(matches!(r.unwrap(), Outcome::Put { files, failed, .. } if files.is_empty() && failed.len() == 1));
        // the project has nothing of it, so it can be undone
        undo(l.t(), "t1").unwrap();
        l.merged("b1");
        l.put("a.txt", "mine\n");
        let now = snapshot(l.t()).unwrap();
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Put { before, .. } if before == now));
    }

    /// Nova ended while it wrote: no file is half written, and the next result first clears what was left.
    #[test]
    fn a_result_that_was_cut_off_is_finished() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, "b.txt", "team\n");
        put(&a, "new.txt", "team\n");
        l.merged("b1");
        // between the two steps of a replace; one replaced and not cleared; one only begun
        let beside = |p: &str| beside(&l.top.join(p));
        fs::rename(l.top.join("a.txt"), beside("a.txt").1).unwrap();
        fs::write(beside("a.txt").0, "team\n").unwrap();
        fs::rename(l.top.join("b.txt"), beside("b.txt").1).unwrap();
        l.put("b.txt", "team\n");
        fs::write(beside("new.txt").2, "te").unwrap();
        l.cut_off(&[("a.txt", Some("a\n"), "team\n"), ("b.txt", Some("b\n"), "team\n"), ("new.txt", None, "team\n")]);
        assert_eq!(l.put_result(), ["a.txt", "new.txt"]);
        for f in ["a.txt", "b.txt", "new.txt"] {
            assert_eq!(read(l.top.join(f)), "team\n");
        }
        assert_eq!(git(&l.top, &["status", "--porcelain", "-uall"]), " M a.txt\n M b.txt\n?? new.txt\n");
        assert!(!m.with_extension("writing").exists());
    }

    // ---- nothing is lost while a result is written ----

    /// What happens at one change of the disk, for the tests that try it at each.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Then {
        /// Nova ends there.
        Ends,
        /// That change fails, or that one and all after it.
        Fails,
        FailsOn,
    }
    thread_local! {
        /// Which change it is, counted down; 0: none.
        static FAULT: std::cell::Cell<(usize, Then)> = const { std::cell::Cell::new((0, Then::Ends)) };
    }
    /// Called before every change `result` makes on the disk.
    pub(super) fn tick() -> io::Result<()> {
        match FAULT.get() {
            (0, _) => Ok(()),
            (1, Then::Ends) => {
                FAULT.set((0, Then::Ends));
                // not `panic!`, which would print
                std::panic::resume_unwind(Box::new("Nova ended"))
            }
            (1, then) => {
                FAULT.set((usize::from(then == Then::FailsOn), then));
                Err(io::ErrorKind::Other.into())
            }
            (n, then) => {
                FAULT.set((n - 1, then));
                Ok(())
            }
        }
    }
    /// Runs `f` with a fault at the change `n` of the disk: what it gave (`None`: it was ended), and whether it came that far.
    fn faulty<T>(n: usize, then: Then, f: impl FnOnce() -> T) -> (Option<T>, bool) {
        FAULT.set((n, then));
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)).ok();
        let left = FAULT.replace((0, Then::Ends)).0;
        (r, left == 0 || (left == 1 && then == Then::FailsOn))
    }
    /// Takes rights to a folder away from everybody, or gives them back.
    fn deny(dir: &Path, what: Option<&str>) {
        let args = what.map_or(vec!["/remove:d".into(), "*S-1-1-0".into()], |w| vec!["/deny".into(), format!("*S-1-1-0:({w})")]);
        assert!(Command::new("icacls").arg(dir).args(args).output().unwrap().status.success());
    }
    /// Ten lines nobody else has.
    fn ten(name: &str) -> String {
        (1..=10).map(|i| format!("{name} {i}\n")).collect()
    }
    /// The same with an edit of the user's in the second line.
    fn mine(name: &str) -> String {
        ten(name).replace(&format!("{name} 2\n"), &format!("{name} is mine\n"))
    }
    /// The files Nova has beside others in the project.
    fn novas(l: &Lab) -> Vec<String> {
        let all = files(&l.top, &[".git"]);
        all.keys().map(|p| s(p.strip_prefix(&l.top).unwrap()).replace('\\', "/")).filter(|p| p.rsplit('/').next().unwrap().starts_with(".nova-")).collect()
    }

    /// The team moved a file the user has edited, and its new place cannot be written: the old one stays.
    #[test]
    fn an_edit_in_a_file_the_team_moved_stays_on_disk() {
        let l = Lab::new();
        l.put("ten.txt", &ten("ten"));
        l.put("shut/x.txt", "x\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        fs::rename(a.join("ten.txt"), a.join("shut/ten.txt")).unwrap();
        fs::remove_file(a.join("b.txt")).unwrap();
        l.merged("b1");
        l.put("ten.txt", &mine("ten"));
        let before = state(&l.top);
        deny(&l.top.join("shut"), Some("WD"));
        let r = result(l.t(), "t1");
        deny(&l.top.join("shut"), None);
        same(&l.top, &before);
        let Outcome::Put { files, failed, .. } = r.unwrap() else { panic!() };
        assert_eq!(files, [""; 0]);
        assert_eq!(failed.iter().map(|f| f.file.as_str()).collect::<Vec<_>>(), ["b.txt", "shut/ten.txt", "ten.txt"]);
        assert!(failed[0].why.contains("not deleted") && failed[2].why == failed[0].why, "{failed:?}");
        // it is still the user's own edit, not a file they deleted
        assert_eq!(l.put_result(), ["b.txt", "shut/ten.txt", "ten.txt"]);
        assert_eq!(read(l.top.join("shut/ten.txt")), mine("ten"));
        assert!(!l.top.join("ten.txt").exists() && novas(&l).is_empty());
    }

    /// The same when a part was written: the way back is told until all of it is there, also with a clash.
    #[test]
    fn a_clash_after_a_part_was_written_tells_the_way_back() {
        let l = Lab::new();
        l.put("ten.txt", &ten("ten"));
        l.put("shut/x.txt", "x\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        fs::rename(a.join("ten.txt"), a.join("shut/ten.txt")).unwrap();
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        l.put("ten.txt", &mine("ten"));
        let first = snapshot(l.t()).unwrap();
        deny(&l.top.join("shut"), Some("WD"));
        let r = result(l.t(), "t1");
        deny(&l.top.join("shut"), None);
        assert!(matches!(r.unwrap(), Outcome::Put { files, before, .. } if files == ["a.txt"] && before == first));
        l.put("a.txt", "mine, later\n");
        assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["a.txt".into()], kept: vec![], before: Some(first.clone()) }));
        assert_eq!((read(l.top.join("ten.txt")), read(l.top.join("a.txt"))), (mine("ten"), "mine, later\n".into()));
        l.put("a.txt", "team\n");
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Put { files, before, .. } if files == ["shut/ten.txt", "ten.txt"] && before == first));
        assert_eq!(read(l.top.join("shut/ten.txt")), mine("ten"));
        // whole: a later clash has no way back of its own
        l.put("a.txt", "mine\n");
        next(l.t(), "t1", "b1").unwrap().unwrap();
        put(&a, "a.txt", "team, again\n");
        l.merged("b1");
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Clash { before: None, .. }));
    }

    /// Nova ended after the new files and before the first one that goes.
    #[test]
    fn a_result_that_ended_before_it_deleted_is_finished() {
        let l = Lab::new();
        l.put("ten.txt", &ten("ten"));
        l.commit("second");
        let m = l.team();
        let a = l.builder("b1");
        fs::rename(a.join("ten.txt"), a.join("src/ten.txt")).unwrap();
        l.merged("b1");
        l.put("ten.txt", &mine("ten"));
        let first = snapshot(l.t()).unwrap();
        l.put("src/ten.txt", &mine("ten"));
        fs::write(m.with_extension("before"), &first).unwrap();
        fs::write(m.with_extension("part"), "").unwrap();
        let id = |t: &str| There::File(hash(t.as_bytes()));
        let list = vec![("src/ten.txt".into(), There::Nothing, id(&mine("ten"))), ("ten.txt".into(), id(&mine("ten")), There::Nothing)];
        fs::write(m.with_extension("writing"), json!(Writing { top: l.t().into(), files: list, had: None }).to_string()).unwrap();
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Put { files, before, .. } if files == ["ten.txt"] && before == first));
        assert_eq!(read(l.top.join("src/ten.txt")), mine("ten"));
        assert!(!l.top.join("ten.txt").exists());
    }

    /// A new name that differs only in capital letters, of a file and of a folder, with an edit of the user's in it.
    #[test]
    fn a_name_that_changes_only_its_capital_letters() {
        let l = Lab::new();
        l.put("Name.txt", &ten("name"));
        l.put("Case/z.txt", &ten("z"));
        l.put("Plain.txt", "p\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        for (from, to) in [("Name.txt", "name.txt"), ("Case", "t"), ("t", "case"), ("Plain.txt", "plain.txt")] {
            git(&a, &["mv", from, to]);
        }
        l.merged("b1");
        l.put("Name.txt", &mine("name"));
        l.put("Case/z.txt", &mine("z"));
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["Case/z.txt", "Name.txt", "Plain.txt", "case/z.txt", "name.txt", "plain.txt"]);
        same_git(&l.top, &before);
        assert_eq!((read(l.top.join("name.txt")), read(l.top.join("case/z.txt")), read(l.top.join("plain.txt"))), (mine("name"), mine("z"), "p\n".into()));
        let names: Vec<_> = fs::read_dir(&l.top).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        for n in ["name.txt", "case", "plain.txt"] {
            assert!(names.iter().any(|x| x == n), "{names:?}");
        }
        assert_eq!(novas(&l), [""; 0]);
    }

    /// A file where a folder was and the other way round, with edits of the user's that moved along. When the new one cannot be
    /// made, the old one is back.
    #[test]
    fn a_file_that_made_way_comes_back() {
        for shut in [true, false] {
            let l = Lab::new();
            l.put("part", &ten("part"));
            l.put("was/a/x.txt", &ten("was"));
            l.put("was/y.txt", "y\n");
            l.commit("second");
            l.team();
            let a = l.builder("b1");
            git(&a, &["mv", "part", "t"]);
            fs::create_dir(a.join("part")).unwrap();
            git(&a, &["mv", "t", "part/one.txt"]);
            if !shut {
                git(&a, &["mv", "was/a/x.txt", "t"]);
                git(&a, &["rm", "--quiet", "was/y.txt"]);
                let _ = fs::remove_dir_all(a.join("was"));
                git(&a, &["mv", "t", "was"]);
            }
            l.merged("b1");
            l.put("part", &mine("part"));
            l.put("was/a/x.txt", &mine("was"));
            if shut {
                // no file can be made in a new folder: it fails after the old one made way
                assert!(Command::new("icacls").arg(l.top.join(".git")).arg("/inheritance:d").output().unwrap().status.success());
                let before = state(&l.top);
                deny(&l.top, Some("CI)(IO)(WD"));
                let r = result(l.t(), "t1");
                deny(&l.top, None);
                same(&l.top, &before);
                assert!(matches!(r.unwrap(), Outcome::Put { files, failed, kept, .. } if files.is_empty() && kept.is_empty() && failed.iter().map(|f| f.file.as_str()).eq(["part", "part/one.txt"]) && failed[1].why == NOT_MADE));
                assert_eq!(l.put_result(), ["part", "part/one.txt"]);
            } else {
                assert_eq!(l.put_result(), ["part", "part/one.txt", "was", "was/a/x.txt", "was/y.txt"]);
                assert_eq!(read(l.top.join("was")), mine("was"));
            }
            assert_eq!(read(l.top.join("part/one.txt")), mine("part"));
            assert_eq!(novas(&l), [""; 0]);
        }
    }

    /// Nova ended while old files were out of the way: by hand, for what `clear` does with each.
    #[test]
    fn a_result_that_ended_while_files_had_made_way() {
        let id = |t: &str| There::File(hash(t.as_bytes()));
        let up = |l: &Lab, p: &str| l.top.join(format!(".nova-{}.old", &hash(p.as_bytes())[..16]));
        for (placed, whole) in [(false, false), (true, false), (true, true)] {
            let l = Lab::new();
            let m = l.team();
            fs::write(up(&l, "part"), "the user's part\n").unwrap();
            fs::write(up(&l, "was/a/x.txt"), "the user's x\n").unwrap();
            // a folder that was begun, and half a file in it
            fs::create_dir_all(l.top.join("part/deep")).unwrap();
            fs::write(beside(&l.top.join("part/deep/n.txt")).2, "te").unwrap();
            if placed {
                l.put("part/one.txt", "one\n");
                l.put("was", "was\n");
            }
            if whole {
                l.put("part/deep/n.txt", "n\n");
            }
            let list = vec![
                ("part".into(), id("the user's part\n"), There::Nothing), ("part/deep/n.txt".into(), There::Nothing, id("n\n")),
                ("part/one.txt".into(), There::Nothing, id("one\n")), ("was".into(), There::Nothing, id("was\n")),
                ("was/a/x.txt".into(), id("the user's x\n"), There::Nothing),
            ];
            fs::write(m.with_extension("writing"), json!(Writing { top: l.t().into(), files: list, had: None }).to_string()).unwrap();
            let kept = super::remove(l.t(), "t1", "m", true).unwrap().kept;
            let kept = told(&l, &kept);
            if !placed {
                assert_eq!((read(l.top.join("part")), read(l.top.join("was/a/x.txt"))), ("the user's part\n".into(), "the user's x\n".into()));
                assert_eq!((kept, novas(&l)), (vec![], vec![]));
            } else if !whole {
                assert_eq!(kept, [("part".to_string(), "the user's part\n".to_string()), ("was/a/x.txt".into(), "the user's x\n".into())]);
            } else {
                assert_eq!((kept, novas(&l)), (vec![], vec![]));
            }
        }
    }

    /// The names under which `m.writing` and `m.kept` lead to a file.
    fn reported(l: &Lab) -> Vec<String> {
        let mut all: Vec<String> = fs::read(l.at("m").with_extension("kept")).map_or(vec![], |b| serde_json::from_slice::<Vec<Kept>>(&b).unwrap().into_iter().map(|k| k.at).collect());
        if let Ok(b) = fs::read(l.at("m").with_extension("writing")) {
            let w: Writing = serde_json::from_slice(&b).unwrap();
            all.extend(olds(l, &w));
            for (p, ..) in &w.files {
                let (new, old, _) = beside(&l.top.join(p));
                all.extend([new, old].iter().map(|p| s(p.strip_prefix(&l.top).unwrap()).replace('\\', "/")));
            }
        }
        all
    }
    fn olds(l: &Lab, w: &Writing) -> Vec<String> {
        let news = Names::of(w.files.iter().filter(|(_, _, ours)| *ours != There::Nothing).map(|(p, ..)| p.as_str()));
        w.files.iter().map(|(p, ..)| s(news.aside(&l.top, p).strip_prefix(&l.top).unwrap()).replace('\\', "/")).collect()
    }
    /// Copies a folder, without `but` at its top.
    fn copy_but(from: &Path, to: &Path, but: &[&str]) {
        fs::create_dir_all(to).unwrap();
        for e in fs::read_dir(from).unwrap().flatten().filter(|e| but.iter().all(|b| e.file_name() != *b)) {
            let to = to.join(e.file_name());
            if is_link(&e.path()) {
                symlink_dir(fs::read_link(e.path()).unwrap(), &to).unwrap();
            } else if e.file_type().unwrap().is_dir() {
                copy_but(&e.path(), &to, &[]);
            } else {
                fs::copy(e.path(), &to).unwrap();
            }
        }
    }

    /// Nova ends after every single change `result` makes, and after every one the repair makes then; or that change fails, or
    /// all from there on (a full disk, a program that holds the files). At each moment every edit of the user's is in a file at
    /// its place or under a name Nova knows, and what goes for good goes only once all that is new is there. The next result
    /// finishes the work; it runs once for each state of the disk that a fault leaves.
    #[test]
    fn nothing_is_lost_wherever_a_result_ends() {
        const EDITED: [&str; 6] = ["Case/z.txt", "Name.txt", "mod.txt", "X/part", "ten.txt", "was/a/x.txt"];
        const PLACES: [&str; 6] = ["case/z.txt", "name.txt", "mod.txt", "x/part/one.txt", "moved/ten.txt", "was"];
        const THREADS: usize = 2;
        let finished = Mutex::new(BTreeSet::new());
        let run = |then: Then, first: usize| {
            let l = Lab::new();
            git(&l.top, &["config", "core.symlinks", "true"]);
            EDITED.iter().for_each(|f| l.put(f, &ten(f)));
            l.put("gone.txt", "gone\n");
            l.commit("second");
            l.team();
            let a = l.builder("b1");
            fs::create_dir(a.join("moved")).unwrap();
            for (from, to) in [("ten.txt", "moved/ten.txt"), ("Name.txt", "name.txt"), ("Case", "t"), ("t", "case"), ("X/part", "t"), ("t", "x/part/one.txt"), ("was/a/x.txt", "t"), ("t", "was")] {
                if to == "x/part/one.txt" {
                    let _ = fs::remove_dir(a.join("X"));
                    fs::create_dir_all(a.join("x/part")).unwrap();
                } else if to == "was" {
                    fs::remove_dir_all(a.join("was")).unwrap();
                }
                git(&a, &["mv", from, to]);
            }
            put(&a, "mod.txt", &ten("mod.txt").replace("9\n", "nine\n"));
            put(&a, "new.txt", "new\n");
            put(&a, "case/new.txt", "new in case\n");
            fs::remove_file(a.join("gone.txt")).unwrap();
            symlink_dir("x/part", a.join("to-part")).unwrap();
            l.merged("b1");
            EDITED.iter().for_each(|f| l.put(f, &mine(f)));
            // all a result reads before it writes: the same for every fault
            let g = fit_repo(l.t()).unwrap();
            let t = g.team("t1").unwrap();
            let (snap, base) = (g.snap().unwrap(), g.base(&t).unwrap());
            let (ours, _, mix) = g.meet(&snap.commit, &base, &t.head).unwrap();
            assert!(mix.clash.is_none());
            let (kept, stop) = (l.dir.path().join("as it was"), l.dir.path().join("as it stopped"));
            let team = l.at("m").parent().unwrap().to_path_buf();
            // Neither Nova's writing nor its repair changes anything else: git's folder only gets objects and a line of `m`'s
            // own reflog, and the worktrees only their folders' neighbours
            let keep = |to: &Path| {
                copy_but(&l.top, &to.join("proj"), &[".git"]);
                copy_but(&team, &to.join("team"), &["m", "b1"]);
            };
            let back = |from: &Path| {
                for (at, but) in [(&l.top, &[".git"][..]), (&team, &["m", "b1"])] {
                    for e in fs::read_dir(at).unwrap().flatten().filter(|e| but.iter().all(|b| e.file_name() != *b)) {
                        let p = e.path();
                        if e.file_type().unwrap().is_dir() { fs::remove_dir_all(p).unwrap() } else { unlink(&[p]).unwrap() }
                    }
                }
                copy_but(&from.join("proj"), &l.top, &[]);
                copy_but(&from.join("team"), &team, &[]);
            };
            keep(&kept);
            // what there is at any moment
            let look = |when: &str| {
                let (all, known) = (files(&l.top, &[".git"]), reported(&l));
                let has = |text: &str| {
                    all.iter().any(|(p, (b, _))| {
                        let p = s(p.strip_prefix(&l.top).unwrap()).replace('\\', "/");
                        String::from_utf8_lossy(b).contains(text) && (!p.contains(".nova-") || known.contains(&p))
                    })
                };
                for f in EDITED {
                    assert!(has(&format!("{f} is mine\n")), "{when}: {f} in {:?}, known {known:?}", all.keys());
                }
                let whole = PLACES.iter().zip(EDITED).all(|(p, f)| fs::read_to_string(l.top.join(p)).is_ok_and(|t| t.contains(&format!("{f} is mine\n"))));
                assert!(has("gone\n") || (whole && l.top.join("new.txt").exists() && l.top.join("case/new.txt").exists()), "{when}: gone.txt");
            };
            // The disk and the notes, without what differs from one of these projects to the next
            let state = || {
                let all = files(&l.top, &[".git"]).into_iter().chain(files(&team, &["m", "b1"]));
                all.map(|(p, (b, _))| {
                    let t = String::from_utf8_lossy(&b).replace(&s(&l.top).replace('\\', "\\\\"), "TOP").replace(&snap.commit, "NOW").replace(&t.head, "HEAD").replace(&base, "BASE");
                    (p.strip_prefix(l.dir.path()).unwrap().to_path_buf(), t)
                })
                .collect::<Vec<_>>()
            };
            // The rest of the work from here, whatever was left
            let finish = |when: &str| {
                if !finished.lock().unwrap_or_else(PoisonError::into_inner).insert(state()) {
                    return;
                }
                let r = result(l.t(), "t1").unwrap();
                assert!(matches!(&r, Outcome::Put { failed, .. } if failed.is_empty()), "{when}: {r:?}");
                look(&format!("{when}, finished"));
                for (p, f) in PLACES.iter().zip(EDITED) {
                    let t = mine(f);
                    assert!(l.top.join(p).is_file(), "{when}: {p}, {:?}", files(&l.top, &[".git"]).keys());
                    assert_eq!(read(l.top.join(p)), if f == "mod.txt" { t.replace("9\n", "nine\n") } else { t }, "{when}");
                }
                assert!(!l.top.join("ten.txt").exists() && !l.top.join("gone.txt").exists(), "{when}");
                assert_eq!((read(l.top.join("to-part/one.txt")), read(l.top.join("case/new.txt"))), (mine("X/part"), "new in case\n".into()), "{when}");
                let known = reported(&l);
                assert!(novas(&l).iter().all(|h| known.contains(h)), "{when}");
            };
            for at in (first..).step_by(THREADS) {
                let (r, came) = faulty(at, then, || g.carry(&snap, &ours, &mix.tree, &t));
                let n = format!("stop {at}, {then:?}");
                look(&n);
                match r {
                    Some(Ok(Some(Outcome::Put { files: put, failed, before, .. }))) => {
                        assert_eq!(before, snap.commit, "{n}");
                        // each file is told once, and one that is told as still there is
                        let told: BTreeSet<_> = put.iter().chain(failed.iter().map(|f| &f.file)).collect();
                        assert_eq!((told.len(), put.len() + failed.len()), (15, 15), "{n}: {put:?} {failed:?}");
                        // what came back is as the user had it, its folder's name too
                        if l.top.join("Case/z.txt").is_file() && failed.iter().any(|f| f.file == "Case/z.txt") && !l.top.join("case/new.txt").exists() {
                            assert!(names_in(&l, "").contains(&"Case".into()), "{n}: {:?}", names_in(&l, ""));
                        }
                        for f in failed.iter().filter(|f| f.why == WAITS || f.why == NOT_DELETED || f.why == NOT_WRITTEN) {
                            assert!(l.top.join(&f.file).is_file(), "{n}: {f:?}");
                        }
                    }
                    Some(Err(_)) | None if came => {}
                    r => panic!("{n}: {r:?}"),
                }
                if then == Then::Ends && came {
                    keep(&stop);
                    // the repair ends after each of its own changes, each time from the same state, and then goes through
                    for k in 1.. {
                        let (_, came) = faulty(k, then, || g.clear(&l.at("m")).unwrap());
                        look(&format!("{n}, repair {k}"));
                        if !came {
                            break;
                        }
                        g.clear(&l.at("m")).unwrap();
                        look(&format!("{n}, repair {k}, repaired"));
                        finish(&format!("{n}, repair {k}"));
                        back(&stop);
                    }
                    back(&stop);
                }
                finish(&n);
                if !came {
                    assert_eq!(novas(&l), [""; 0]);
                    let names = names_in(&l, "");
                    assert!(["case", "name.txt", "x"].iter().all(|n| names.iter().any(|x| x == n)), "{names:?}");
                    return at;
                }
                fs::remove_dir_all(&stop).or_else(|e| if e.kind() == io::ErrorKind::NotFound { Ok(()) } else { Err(e) }).unwrap();
                back(&kept);
            }
            unreachable!()
        };
        std::thread::scope(|x| {
            let run = &run;
            let all: Vec<_> = [Then::Ends, Then::Fails, Then::FailsOn]
                .into_iter()
                .flat_map(|then| (1..=THREADS).map(move |n| x.spawn(move || (then, run(then, n)))))
                .collect();
            for t in all {
                let (then, n) = t.join().unwrap_or_else(|e| std::panic::resume_unwind(e));
                assert!(n > 20, "{then:?}: {n} changes");
                println!("{then:?}: {n} changes");
            }
        });
        println!("{} states", finished.lock().unwrap().len());
    }

    /// Two names of one file on disk (a repository from another system): the one the team left keeps the file.
    #[test]
    fn a_name_that_goes_takes_no_other_with_it() {
        let l = Lab::new();
        let id = git(&l.top, &["rev-parse", "HEAD:a.txt"]);
        git(&l.top, &["update-index", "--add", "--cacheinfo", &format!("100644,{},A.txt", id.trim())]);
        git(&l.top, &["commit", "--quiet", "-m", "twins"]);
        l.team();
        let a = l.builder("b1");
        git(&a, &["update-index", "--force-remove", "A.txt"]);
        assert!(matches!(merge(l.t(), "t1", "b1"), Ok(Merge::Done { files, .. }) if files == ["A.txt"]));
        let before = state(&l.top);
        assert_eq!(l.put_result(), [""; 0]);
        same(&l.top, &before);
        assert_eq!(read(l.top.join("a.txt")), "a\n");
    }

    /// The names in a folder of the project, as they are on the disk.
    fn names_in(l: &Lab, dir: &str) -> Vec<String> {
        let mut all: Vec<_> = fs::read_dir(l.top.join(dir)).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).filter(|n| n != ".git").collect();
        all.sort();
        all
    }
    /// A team that gave the folder `Case` small letters, with a new file in it.
    fn recased() -> (Lab, PathBuf) {
        let l = Lab::new();
        l.put("Case/z.txt", &ten("z"));
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        git(&a, &["mv", "Case", "t"]);
        git(&a, &["mv", "t", "case"]);
        put(&a, "case/new.txt", &ten("new"));
        l.merged("b1");
        (l, a)
    }

    /// The folder has its new name on the disk too, and so it stays quiet: git's index still says the old one.
    #[test]
    fn a_folder_gets_its_new_capital_letters() {
        let (l, a) = recased();
        l.put("Case/z.txt", &mine("z"));
        assert_eq!(l.put_result(), ["Case/z.txt", "case/new.txt", "case/z.txt"]);
        assert!(names_in(&l, "").contains(&"case".into()), "{:?}", names_in(&l, ""));
        assert_eq!((names_in(&l, "case"), read(l.top.join("case/z.txt"))), (vec!["new.txt".into(), "z.txt".into()], mine("z")));
        let before = state(&l.top);
        assert_eq!(l.put_result(), [""; 0]);
        same(&l.top, &before);
        // later work on the same files
        next(l.t(), "t1", "b1").unwrap().unwrap();
        put(&a, "case/new.txt", &ten("new").replace("new 9\n", "nine\n"));
        l.merged("b1");
        l.put("case/new.txt", &mine("new"));
        assert_eq!(l.put_result(), ["case/new.txt"]);
        assert_eq!(read(l.top.join("case/new.txt")), mine("new").replace("new 9\n", "nine\n"));
        // all of the folder's files have other names now
        let l = Lab::new();
        l.put("Case/z.txt", &ten("z"));
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        fs::remove_dir_all(a.join("Case")).unwrap();
        put(&a, "case/y.txt", "y\n");
        git(&a, &["rm", "--quiet", "--cached", "Case/z.txt"]);
        git(&a, &["add", "case/y.txt"]);
        l.merged("b1");
        assert_eq!(l.put_result(), ["Case/z.txt", "case/y.txt"]);
        assert!(names_in(&l, "").contains(&"case".into()), "{:?}", names_in(&l, ""));
        assert_eq!(novas(&l), [""; 0]);
    }

    /// A part of it is there, and git calls the new file by the folder's old name: it is one file, not two.
    #[test]
    fn a_new_file_in_a_folder_in_other_letters_is_one_file() {
        // Nova ended when the new file was there, before and after the rest was: both ways on are open
        for n in [11, 15] {
            let (l, _) = recased();
            l.put("Case/z.txt", &mine("z"));
            let (_, came) = faulty(n, Then::Ends, || result(l.t(), "t1"));
            assert!(came && l.top.join("case/new.txt").exists());
            let r = absorb(l.t(), "t1");
            assert!(matches!(r, Ok(Merge::Done { .. })), "{n}: {r:?}");
            l.put_result();
            assert_eq!((read(l.top.join("case/z.txt")), read(l.top.join("case/new.txt"))), (mine("z"), ten("new")), "{n}");
            assert_eq!((names_in(&l, "case"), novas(&l)), (vec!["new.txt".to_string(), "z.txt".into()], vec![]), "{n}");
        }
        // the same content: nothing to say
        let (l, _) = recased();
        l.put("Case/new.txt", &ten("new"));
        assert_eq!(l.put_result(), ["Case/z.txt", "case/z.txt"]);
        // the user's own: a clash like any other, that can be settled
        let (l, a) = recased();
        l.put("Case/new.txt", "mine\n");
        assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["case/new.txt".into()], kept: vec![], before: None }));
        assert_eq!(absorb(l.t(), "t1"), Ok(Merge::Clash { files: vec!["case/new.txt".into()] }));
        put(&l.at("m"), "case/new.txt", "both\n");
        settle(l.t(), "t1").unwrap();
        l.put_result();
        assert_eq!(read(l.top.join("case/new.txt")), "both\n");
        // git's index still says `Case`; the team's next change to the name is followed, also before the project has the last
        next(l.t(), "t1", "b1").unwrap().unwrap();
        git(&a, &["mv", "case/new.txt", "case/newer.txt"]);
        l.merged("b1");
        l.put("case/new.txt", "both\nand mine\n");
        absorb(l.t(), "t1").unwrap();
        fs::remove_file(l.at("m").join("case/newer.txt")).unwrap();
        settle(l.t(), "t1").unwrap();
        assert_eq!(l.put_result(), ["case/new.txt"]);
        assert_eq!(names_in(&l, "case"), ["z.txt"]);
        put(&l.at("m"), "case/new.txt", "both\n");
        settle(l.t(), "t1").unwrap();
        l.put_result();
        // and when both wrote all of it anew after that
        next(l.t(), "t1", "b1").unwrap().unwrap();
        put(&a, "case/new.txt", &ten("team"));
        l.merged("b1");
        l.put("case/new.txt", &ten("mine"));
        assert_eq!(result(l.t(), "t1"), Ok(Outcome::Clash { files: vec!["case/new.txt".into()], kept: vec![], before: None }));
        assert_eq!(absorb(l.t(), "t1"), Ok(Merge::Clash { files: vec!["case/new.txt".into()] }));
        undo(l.t(), "t1").unwrap();
        assert_eq!(read(l.top.join("case/new.txt")), ten("mine"));
    }

    /// A file of the user's where the team has a folder, or the other way round, in other capital letters: a clash that can be
    /// taken in and settled, as in the same letters.
    #[test]
    fn a_file_and_a_folder_in_other_letters_can_be_settled() {
        for (theirs, ours) in [("Case/new", "case/new/x.txt"), ("Case/new/x.txt", "case/new"), ("X/part", "x/part/one.txt"), ("Y/part", "y/part"), ("same/part", "same/part/one.txt")] {
            let l = Lab::new();
            l.put("Case/z.txt", &ten("z"));
            let was = theirs.ends_with("part");
            // all of it is new, so that git finds no rename
            let team = ten("team");
            if was {
                l.put(theirs, &ten("part"));
            }
            l.commit("second");
            l.team();
            let a = l.builder("b1");
            if was {
                fs::remove_dir_all(a.join(theirs).parent().unwrap()).unwrap();
                put(&a, ours, &team);
                git(&a, &["rm", "--quiet", "--cached", theirs]);
                git(&a, &["add", ours]);
            } else {
                git(&a, &["mv", "Case", "t"]);
                git(&a, &["mv", "t", "case"]);
                put(&a, ours, &team);
            }
            l.merged("b1");
            l.put(theirs, &ten("mine"));
            let r = result(l.t(), "t1").unwrap();
            assert!(matches!(r, Outcome::Clash { .. }), "{theirs}: {r:?}");
            let r = absorb(l.t(), "t1");
            assert!(matches!(r, Ok(Merge::Clash { .. })), "{theirs}: {r:?}");
            // the reviewer keeps both, the user's under another name
            let m = l.at("m");
            git(&m, &["rm", "-r", "--quiet", "--cached", "."]);
            for (p, (b, _)) in files(&m, &[".git"]) {
                if String::from_utf8_lossy(&b).contains("mine 1\n") {
                    fs::write(m.join("mine.txt"), ten("mine")).unwrap();
                    fs::remove_file(p).unwrap();
                }
            }
            // git gave the team's another name when a folder was there
            let _ = fs::remove_dir(m.join(ours));
            files(&m, &[".git"]).keys().filter(|p| s(p).contains('~')).for_each(|p| fs::remove_file(p).unwrap());
            put(&m, ours, &team);
            git(&m, &["add", "-A"]);
            let done = settle(l.t(), "t1").unwrap();
            assert_eq!(done.left_markers, [""; 0], "{theirs}");
            l.put_result();
            assert_eq!(read(l.top.join("mine.txt")), ten("mine"), "{theirs}");
            assert_eq!(read(l.top.join(ours)), team, "{theirs}");
            assert_eq!(l.put_result(), [""; 0], "{theirs}");
            assert_eq!(novas(&l), [""; 0], "{theirs}");
        }
    }

    /// A name the user gave other capital letters is theirs, also when the team changed the file.
    #[test]
    fn the_users_own_capital_letters_stay() {
        let l = Lab::new();
        l.put("Name.txt", &ten("name"));
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "Name.txt", &ten("name").replace("name 9\n", "nine\n"));
        l.merged("b1");
        git(&l.top, &["mv", "Name.txt", "NAME.txt"]);
        l.put("NAME.txt", &mine("name"));
        l.put_result();
        assert!(names_in(&l, "").contains(&"NAME.txt".into()), "{:?}", names_in(&l, ""));
        assert_eq!(read(l.top.join("NAME.txt")), mine("name").replace("name 9\n", "nine\n"));
    }

    /// Two names of one file on disk, and the team removed or changed it: one step, not two that are in each other's way.
    #[test]
    fn a_file_with_two_names_is_changed_once() {
        for goes in [true, false] {
            let l = Lab::new();
            let id = git(&l.top, &["rev-parse", "HEAD:a.txt"]);
            git(&l.top, &["update-index", "--add", "--cacheinfo", &format!("100644,{},A.txt", id.trim())]);
            git(&l.top, &["commit", "--quiet", "-m", "twins"]);
            l.team();
            let a = l.builder("b1");
            if goes {
                fs::remove_file(a.join("a.txt")).unwrap();
            } else {
                // git sees a change to only one of them, so the builder says it for both
                put(&a, "a.txt", "team\n");
                let id = git(&a, &["hash-object", "-w", "a.txt"]);
                for n in ["A.txt", "a.txt"] {
                    git(&a, &["-c", "core.ignoreCase=false", "update-index", "--add", "--cacheinfo", &format!("100644,{},{n}", id.trim())]);
                }
                git(&a, &["commit", "--quiet", "-m", "both"]);
            }
            let r = merge(l.t(), "t1", "b1");
            assert!(matches!(&r, Ok(Merge::Done { files, .. }) if *files == ["A.txt", "a.txt"]), "{goes}: {r:?}");
            assert_eq!(l.put_result(), ["A.txt"]);
            assert_eq!(fs::read_to_string(l.top.join("a.txt")).ok().as_deref(), if goes { None } else { Some("team\n") });
            assert_eq!(l.put_result(), [""; 0]);
        }
    }

    /// Nova ended before the first file of a result was written: the project has nothing of it, so it can be undone, and the way
    /// back is still the last one. One change later it is in the project.
    #[test]
    fn a_result_that_ended_before_its_first_file_can_be_undone() {
        // before each of the four notes, and after the last; then `b.txt` is made (2), swapped and its old one deleted (2), and
        // `n.txt` is begun
        for stop in [1, 2, 3, 4, 5, 9] {
            let written = stop == 9;
            let l = Lab::new();
            let m = l.team();
            let a = l.builder("b1");
            put(&a, "a.txt", "team\n");
            l.merged("b1");
            let Outcome::Put { before: first, .. } = result(l.t(), "t1").unwrap() else { panic!() };
            put(&a, "b.txt", "team\n");
            put(&a, "n.txt", "team\n");
            l.merged("b1");
            let (r, came) = faulty(stop, Then::Ends, || result(l.t(), "t1"));
            assert!(r.is_none() && came && (stop < 5 || m.with_extension("writing").exists()));
            assert_eq!(read(l.top.join("b.txt")), if written { "team\n" } else { "b\n" });
            if written {
                assert!(undo(l.t(), "t1").unwrap_err().contains("already in the project"));
                assert_eq!(l.put_result(), ["n.txt"]);
            } else {
                assert!(undo(l.t(), "t1").is_ok(), "stop {stop}");
                assert_eq!((read(m.join("b.txt")), read(l.top.join("b.txt"))), ("b\n".into(), "b\n".into()));
                assert_eq!((read(m.with_extension("before")), novas(&l)), (first, vec![]), "stop {stop}");
                assert!(!m.with_extension("part").exists() && !m.with_extension("writing").exists(), "stop {stop}");
            }
        }
    }

    /// A new name in other capital letters: the old file is found there, and that is not Nova's. With the same content nobody can
    /// tell: then it counts as written, until the next result.
    #[test]
    fn a_stop_before_a_name_got_other_letters_can_be_undone() {
        for changed in [true, false] {
            let l = Lab::new();
            l.put("Name.txt", &ten("name"));
            l.commit("second");
            l.team();
            let a = l.builder("b1");
            git(&a, &["mv", "Name.txt", "name.txt"]);
            if changed {
                put(&a, "name.txt", &ten("name").replace("name 9\n", "nine\n"));
            }
            l.merged("b1");
            let (r, came) = faulty(5, Then::Ends, || result(l.t(), "t1"));
            assert!(r.is_none() && came);
            assert_eq!(undo(l.t(), "t1").is_ok(), changed);
            assert_eq!(read(l.top.join("Name.txt")), ten("name"));
            assert_eq!(l.put_result().is_empty(), changed);
        }
    }

    /// The user worked on in a new file that a cut off result had written: the project has a part of the work all the same.
    #[test]
    fn a_new_file_the_user_changed_after_a_stop_is_in_the_project() {
        for edit in ["mine\n", ""] {
            let l = Lab::new();
            let m = l.team();
            let a = l.builder("b1");
            put(&a, "n1.txt", "team\n");
            put(&a, "n2.txt", "team\n");
            l.merged("b1");
            let (r, came) = faulty(8, Then::Ends, || result(l.t(), "t1"));
            assert!(r.is_none() && came && l.top.join("n1.txt").exists() && !l.top.join("n2.txt").exists());
            let first = read(m.with_extension("before"));
            if edit.is_empty() { fs::remove_file(l.top.join("n1.txt")).unwrap() } else { l.put("n1.txt", edit) }
            let r = undo(l.t(), "t1");
            if edit.is_empty() {
                assert!(r.is_ok() && !m.with_extension("before").exists(), "the project has nothing of it: {r:?}");
            } else {
                assert!(r.unwrap_err().contains("already in the project"));
                assert_eq!(read(m.with_extension("before")), first);
            }
        }
    }

    /// After a result that is whole, a try that writes nothing: the way back and the head in the project stay what they were.
    #[test]
    fn a_try_that_wrote_nothing_keeps_the_last_way_back() {
        let l = Lab::new();
        l.put("shut/x.txt", "x\n");
        l.commit("second");
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        let Outcome::Put { before: first, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        let had = read(m.with_extension("put"));
        put(&a, "shut/new.txt", "team\n");
        l.merged("b1");
        deny(&l.top.join("shut"), Some("WD"));
        let r = result(l.t(), "t1");
        deny(&l.top.join("shut"), None);
        assert!(matches!(r.unwrap(), Outcome::Put { files, .. } if files.is_empty()));
        assert_eq!(read(m.with_extension("put")), had);
        assert_eq!(super::remove(l.t(), "t1", "m", true).unwrap().before, Some(first));
    }

    /// Nova's own disk is full, say: without its list or a note nothing in the project changes, and they are as they were.
    #[test]
    fn a_list_that_cannot_be_written_stops_the_result() {
        // one write fails, or all from there on: then the notes cannot go back now, and do later
        for (note, then) in (1..=4).flat_map(|n| [(n, Then::Fails), (n, Then::FailsOn)]) {
            let l = Lab::new();
            let m = l.team();
            let a = l.builder("b1");
            put(&a, "a.txt", "team\n");
            l.merged("b1");
            let Outcome::Put { before: first, .. } = result(l.t(), "t1").unwrap() else { panic!() };
            put(&a, "b.txt", "team\n");
            l.merged("b1");
            let before = state(&l.top);
            let notes = || files(m.parent().unwrap(), &["m", "b1"]).into_iter().map(|(p, (b, _))| (p, b)).collect::<Vec<_>>();
            let had = notes();
            let (r, _) = faulty(note, then, || result(l.t(), "t1"));
            assert!(r.unwrap().is_err());
            same(&l.top, &before);
            if then == Then::Fails {
                assert_eq!(notes(), had, "note {note}");
            }
            assert!(undo(l.t(), "t1").is_ok(), "note {note}, {then:?}: the project has nothing of it");
            assert_eq!(read(m.with_extension("before")), first, "note {note}, {then:?}");
            assert!(!m.with_extension("part").exists() && !m.with_extension("writing").exists(), "note {note}, {then:?}");
        }
    }

    /// Committed with CRLF, and a rule came later: git keeps such a file as it is, but only by its index.
    #[test]
    fn a_file_that_only_the_index_explains_is_no_hidden_edit() {
        for respelled in [false, true] {
            let l = Lab::new();
            l.put("w.txt", "1\r\n$Id$\r\n3\r\n");
            l.put("gone.txt", "1\r\n$Id$\r\n");
            age(&l.top);
            l.commit("as they are");
            l.put(".gitattributes", "*.txt text=auto ident\n");
            age(&l.top);
            git(&l.top, &["add", ".gitattributes"]);
            git(&l.top, &["commit", "--quiet", "-m", "the rule"]);
            // as a checkout leaves it: with the id in it
            for f in ["w.txt", "gone.txt"] {
                fs::remove_file(l.top.join(f)).unwrap();
            }
            git(&l.top, &["checkout", "--", "w.txt", "gone.txt"]);
            assert_eq!(git(&l.top, &["status", "--porcelain"]), "");
            l.team();
            let a = l.builder("b1");
            put(&a, "w.txt", &read(a.join("w.txt")).replace("3\r\n", "three\r\n"));
            fs::remove_file(a.join("gone.txt")).unwrap();
            l.merged("b1");
            if respelled {
                git(&l.top, &["mv", "w.txt", "W.txt"]);
            }
            assert_eq!(l.put_result(), ["gone.txt", "w.txt"]);
            assert!(read(l.top.join("w.txt")).contains("three") && !l.top.join("gone.txt").exists());
        }
    }

    /// Nova's folder for a while leads to one of the user's: nothing is deleted there.
    #[test]
    fn old_copies_are_never_deleted_through_a_link() {
        let l = Lab::new();
        let far = l.dir.path().join("far");
        put(&far, "old/x.txt", "mine\n");
        let day = SystemTime::now() - Duration::from_secs(90_000);
        File::options().write(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).open(far.join("old")).unwrap().set_modified(day).unwrap();
        fs::create_dir_all(l.data().join("worktrees")).unwrap();
        junction(&l.data().join("worktrees/.tmp"), &far);
        snapshot(l.t()).unwrap();
        assert_eq!(read(far.join("old/x.txt")), "mine\n");
        assert!(!is_link(&l.data().join("worktrees/.tmp")));
        // the same one folder up
        put(&far, ".tmp/old/x.txt", "mine\n");
        File::options().write(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).open(far.join(".tmp/old")).unwrap().set_modified(day).unwrap();
        fs::remove_dir_all(l.data().join("worktrees")).unwrap();
        junction(&l.data().join("worktrees"), &far);
        assert!(snapshot(l.t()).is_err());
        assert_eq!(read(far.join(".tmp/old/x.txt")), "mine\n");
    }

    /// Nova's own lists cannot be read: it says what to do, deletes nothing, and goes on once the user did it.
    #[test]
    fn a_list_that_cannot_be_read_is_no_dead_end() {
        let l = Lab::new();
        let m = l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        let old = beside(&l.top.join("src/c.txt")).1;
        fs::rename(l.top.join("src/c.txt"), &old).unwrap();
        for junk in ["", "\0\0\0\0", "{\"top\":\"C"] {
            fs::write(m.with_extension("writing"), junk).unwrap();
            for r in [result(l.t(), "t1").err(), absorb(l.t(), "t1").err(), remove(l.t(), "t1", "m", true).err()] {
                assert!(r.as_deref().is_some_and(|e| e.contains(".nova") && !e.contains(l.t())), "{r:?}");
            }
            assert_eq!(read(old.clone()), "c\n");
        }
        fs::rename(&old, l.top.join("src/c.txt")).unwrap();
        assert_eq!(l.put_result(), ["a.txt"]);
        assert!(!m.with_extension("writing").exists());
        // the list of what was set aside: found again by their names
        let saved = old.with_extension("saved1");
        fs::write(&saved, "the user's save\n").unwrap();
        fs::write(m.with_extension("kept"), "\0\0").unwrap();
        let Outcome::Put { kept, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!(told(&l, &kept).into_iter().map(|k| k.1).collect::<Vec<_>>(), ["the user's save\n"]);
        assert_eq!(super::remove(l.t(), "t1", "m", true).unwrap().kept, kept);
    }

    /// The project never holds still: an error, and nothing is written.
    #[test]
    fn a_project_that_keeps_changing() {
        let l = Lab::new();
        l.put(".gitattributes", "*.big filter=clock\n");
        git(&l.top, &["config", "filter.clock.clean", "cat"]);
        l.put("x.big", "x\n");
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        git(&l.top, &["config", "filter.clock.clean", "cat >/dev/null; date +%s%N"]);
        let before = state(&l.top);
        assert!(result(l.t(), "t1").unwrap_err().contains("keeps changing"));
        same(&l.top, &before);
    }

    /// Line ends as the user has them: no clash and no new bytes for a file nobody touched.
    #[test]
    fn line_ends_make_no_clash() {
        // LF inside, CRLF on disk, and a file committed with CRLF before that
        let l = Lab::empty("proj");
        l.put("old.txt", "1\r\n2\r\n3\r\n4\r\n5\r\n");
        l.put("lf.txt", "one\n");
        l.commit("first");
        git(&l.top, &["config", "core.autocrlf", "true"]);
        l.put("crlf.txt", "1\r\n2\r\n3\r\n4\r\n5\r\n");
        l.commit("second");
        l.put("lf.txt", "two\n");
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        for f in ["old.txt", "crlf.txt"] {
            assert_eq!(read(a.join(f)), "1\r\n2\r\n3\r\n4\r\n5\r\n");
            put(&a, f, "one\r\n2\r\n3\r\n4\r\n5\r\n");
            put(&b, f, "1\r\n2\r\n3\r\n4\r\nfive\r\n");
        }
        assert_eq!(l.merged("b1"), ["crlf.txt", "old.txt"]);
        assert_eq!(l.merged("b2"), ["crlf.txt", "old.txt"]);
        for f in ["old.txt", "crlf.txt"] {
            l.put(f, "1\r\n2\r\nthree\r\n4\r\n5\r\n");
        }
        let lf = files(&l.top, &[".git", "old.txt", "crlf.txt"]);
        assert_eq!(l.put_result(), ["crlf.txt", "old.txt"]);
        for f in ["old.txt", "crlf.txt"] {
            assert_eq!(read(l.top.join(f)), "one\r\n2\r\nthree\r\n4\r\nfive\r\n");
        }
        assert_eq!(files(&l.top, &[".git", "old.txt", "crlf.txt"]), lf);

        // files that break the project's own rules, and rules a builder brings
        let l = Lab::new();
        l.put("w.txt", "1\r\n2\r\n3\r\n");
        l.put("x.md", "1\r\n2\r\n3\r\n");
        age(&l.top);
        l.commit("as they are");
        l.put(".gitattributes", "*.txt text\n");
        age(&l.top);
        git(&l.top, &["add", ".gitattributes"]);
        git(&l.top, &["commit", "--quiet", "-m", "the rules"]);
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        put(&a, ".gitattributes", "*.txt text\n*.md text\n");
        put(&a, "x.md", "one\r\n2\r\n3\r\n");
        l.merged("b1");
        l.put("x.md", "1\r\n2\r\nthree\r\n");
        let w = files(&l.top, &[".git", "a.txt", ".gitattributes", "x.md"]);
        assert_eq!(l.put_result(), [".gitattributes", "a.txt", "x.md"]);
        assert_eq!(files(&l.top, &[".git", "a.txt", ".gitattributes", "x.md"]), w);
        assert_eq!(read(l.top.join("x.md")).replace("\r\n", "\n"), "one\n2\nthree\n");
    }

    /// Windows keeps no executable bit on a file, so what the team changed there has to be told.
    #[test]
    fn a_mode_that_cannot_be_written_is_named() {
        let l = Lab::new();
        l.put("run.sh", "r\n");
        l.put("both.sh", "b\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "both.sh", "team\n");
        put(&a, "new.sh", "n\n");
        git(&a, &["add", "new.sh"]);
        git(&a, &["update-index", "--chmod=+x", "run.sh", "both.sh", "new.sh"]);
        l.merged("b1");
        let Outcome::Put { files, failed, modes, .. } = result(l.t(), "t1").unwrap() else { panic!() };
        assert_eq!((files, failed), (vec!["both.sh".to_string(), "new.sh".into()], vec![]));
        assert_eq!(modes, ["both.sh", "new.sh", "run.sh"]);
        // told once
        assert!(matches!(result(l.t(), "t1").unwrap(), Outcome::Put { modes, .. } if modes.is_empty()));
    }

    #[test]
    fn modes_and_links() {
        let l = Lab::new();
        l.put("run.sh", "#!/bin/sh\n");
        git(&l.top, &["config", "core.symlinks", "true"]);
        std::os::windows::fs::symlink_file("a.txt", l.top.join("old-link")).unwrap();
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        git(&a, &["update-index", "--chmod=+x", "run.sh"]);
        put(&a, "run.sh", "#!/bin/sh\necho\n");
        assert!(is_link(&a.join("old-link")));
        fs::remove_file(a.join("old-link")).unwrap();
        std::os::windows::fs::symlink_file("b.txt", a.join("old-link")).unwrap();
        std::os::windows::fs::symlink_dir("src", a.join("to-src")).unwrap();
        l.merged("b1");
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["old-link", "run.sh", "to-src"]);
        same_git(&l.top, &before);
        // what the links led to is as it was
        assert_eq!((read(l.top.join("a.txt")), read(l.top.join("old-link"))), ("a\n".into(), "b\n".into()));
        assert_eq!(read(l.top.join("to-src/c.txt")), "c\n");
        assert_eq!(read(l.top.join("run.sh")), "#!/bin/sh\necho\n");
        // the mode is in the merge; on Windows the project's file has none
        assert!(git(&l.at("m"), &["ls-tree", "HEAD", "run.sh"]).starts_with("100755"));
        assert_eq!(l.put_result(), [""; 0]);
        // a link the team takes away: only the link goes
        next(l.t(), "t1", "b1").unwrap().unwrap();
        fs::remove_dir(a.join("to-src")).unwrap();
        l.merged("b1");
        assert_eq!(l.put_result(), ["to-src"]);
        assert!(!is_link(&l.top.join("to-src")) && l.top.join("src/c.txt").exists());
    }

    /// No program of the user's config starts for a merge, and no answer of theirs is taken; the files' own filters run.
    #[test]
    fn merge_programs_do_not_run_and_filters_do() {
        let l = Lab::new();
        let out = l.dir.path().join("ran.txt");
        let line = format!("echo ran >> '{}'", s(&out).replace('\\', "/"));
        l.put(".gitattributes", "ten.txt merge=my=one\nother.txt merge=text\npic.bin merge=my=one\n*.big filter=swap\n");
        for (f, t) in [("ten.txt", TEN), ("other.txt", TEN), ("free.txt", TEN), ("pic.bin", "x\0y"), ("x.big", "a\nb\nc\nd\ne\n")] {
            l.put(f, t);
        }
        for (k, v) in [("clean", "tr a-z A-Z"), ("smudge", "tr A-Z a-z"), ("required", "true")] {
            git(&l.top, &["config", &format!("filter.swap.{k}"), v]);
        }
        l.commit("second");
        for n in ["my=one", "text", "all"] {
            git(&l.top, &["config", &format!("merge.{n}.driver"), &line]);
        }
        for (k, v) in [("merge.default", "all"), ("rerere.enabled", "true"), ("rerere.autoUpdate", "true"), ("merge.autoStash", "true"), ("merge.verifySignatures", "true"), ("merge.ff", "only"), ("gpg.program", ".git/hooks/pre-commit"), ("merge.conflictStyle", "diff3")] {
            git(&l.top, &["config", k, v]);
        }
        for h in ["pre-merge-commit", "post-merge", "pre-commit", "commit-msg", "prepare-commit-msg", "post-checkout", "post-commit", "post-rewrite", "reference-transaction"] {
            l.put(&format!(".git/hooks/{h}"), &format!("#!/bin/sh\n{line}\n"));
            git(&l.top, &["config", "--add", "hook.mine.event", h]);
        }
        git(&l.top, &["config", "hook.mine.command", &line]);
        fs::create_dir_all(l.top.join(".git/rr-cache")).unwrap();
        l.team();
        let (a, b) = (l.builder("b1"), l.builder("b2"));
        for (d, from, to) in [(&a, "1\n2\n", "one\n2\n"), (&b, "9\n", "nine\n")] {
            for f in ["ten.txt", "other.txt", "free.txt"] {
                put(d, f, &TEN.replace(from, to));
            }
        }
        put(&a, "x.big", "aa\nb\nc\nd\ne\n");
        put(&b, "x.big", "a\nb\nc\nd\nee\n");
        let before = gits(&l.top);
        l.merged("b1");
        l.merged("b2");
        for f in ["ten.txt", "other.txt", "free.txt"] {
            assert_eq!(read(l.at("m").join(f)), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n10\n", "{f}");
        }
        assert_eq!(git(&l.at("m"), &["cat-file", "-p", "HEAD:x.big"]), "AA\nB\nC\nD\nEE\n");
        // clashes: with markers, and one that is no text
        for (n, d) in [("b1", &a), ("b2", &b)] {
            next(l.t(), "t1", n).unwrap().unwrap();
            put(d, "ten.txt", n);
            put(d, "pic.bin", &format!("x\0{n}"));
        }
        l.merged("b1");
        assert_eq!(l.clashed("b2"), ["pic.bin", "ten.txt"]);
        put(&l.at("m"), "ten.txt", "both\n");
        assert_eq!(settle(l.t(), "t1").unwrap().missing, ["pic.bin"]);
        // the same clash once more is not solved by an answer git kept
        undo(l.t(), "t1").unwrap();
        l.clashed("b2");
        assert!(read(l.at("m").join("ten.txt")).contains("<<<<<<<"));
        undo(l.t(), "t1").unwrap();
        l.put("x.big", "a\nb\nccc\nd\ne\n");
        assert_eq!(l.put_result(), ["free.txt", "other.txt", "pic.bin", "ten.txt", "x.big"]);
        assert_eq!(read(l.top.join("x.big")), "aa\nb\nccc\nd\nee\n");
        same_git(&l.top, &before);
        assert!(!out.exists(), "ran: {}", read(out));
    }

    /// A filter that cannot run would leave the file as Git keeps it: that never reaches the project.
    #[test]
    fn a_filter_that_fails_writes_nothing() {
        let l = Lab::new();
        l.put(".gitattributes", "*.big filter=x\n");
        git(&l.top, &["config", "filter.x.clean", "cat"]);
        git(&l.top, &["config", "filter.x.smudge", "cat"]);
        l.put("x.big", "1\n");
        l.commit("second");
        l.team();
        let a = l.builder("b1");
        put(&a, "x.big", "2\n");
        l.merged("b1");
        git(&l.top, &["config", "filter.x.smudge", "false"]);
        let before = state(&l.top);
        assert!(result(l.t(), "t1").is_err());
        same(&l.top, &before);
    }

    #[test]
    fn a_result_in_a_sparse_project_and_a_worktree_of_the_users() {
        let l = Lab::new();
        l.put("out/x.txt", "x\n");
        l.commit("second");
        git(&l.top, &["sparse-checkout", "set", "src"]);
        l.team();
        let a = l.builder("b1");
        put(&a, "src/c.txt", "team\n");
        put(&a, "out/new.txt", "team\n");
        l.merged("b1");
        let before = gits(&l.top);
        assert_eq!(l.put_result(), ["out/new.txt", "src/c.txt"]);
        assert!(!l.top.join("out/x.txt").exists());
        same_git(&l.top, &before);
        let l = Lab::new();
        let own = l.dir.path().join("own");
        git(&l.top, &["worktree", "add", "--quiet", "-b", "side", s(&own)]);
        let before = state(&l.top);
        let c = snapshot(s(&own)).unwrap();
        add(s(&own), "t1", "m", &c).unwrap();
        let a = add(s(&own), "t1", "b1", &c).unwrap();
        put(&a, "a.txt", "team\n");
        merge(s(&own), "t1", "b1").unwrap();
        assert!(matches!(result(s(&own), "t1"), Ok(Outcome::Put { files, .. }) if files == ["a.txt"]));
        assert_eq!(read(own.join("a.txt")), "team\n");
        same(&l.top, &before);
    }

    /// A team with a name used before starts clean.
    #[test]
    fn nothing_is_kept_from_an_earlier_team() {
        let l = Lab::new();
        l.team();
        let a = l.builder("b1");
        put(&a, "a.txt", "team\n");
        l.merged("b1");
        l.put_result();
        for n in ["b1", "m"] {
            assert_eq!(remove(l.t(), "t1", n, true), Ok(true));
        }
        assert!(!l.data().join("worktrees/t1").exists());
        put(&l.data().join("worktrees/t1"), "m.good", &"0".repeat(40));
        l.team();
        assert!(!l.at("m").with_extension("good").exists());
        // but a folder that is there keeps what is beside it
        put(&l.at("b7"), "x.txt", "x\n");
        fs::write(l.at("b7").with_extension("start"), l.head()).unwrap();
        assert!(add(l.t(), "t1", "b7", &l.head()).is_err());
        assert!(l.at("b7").with_extension("start").exists());
    }

    /// `text=input`, and `eol` beside a `text` git does not know: rules like any other.
    #[test]
    fn every_kind_of_line_end_rule_is_seen() {
        for rule in ["text=input", "text=odd eol=lf", "text=odd eol=crlf", "eol=lf", "text eol=crlf", "crlf=input"] {
            let l = Lab::new();
            (0..20).for_each(|i| l.put(&format!("f{i}.md"), "one\r\ntwo\r\n"));
            age(&l.top);
            l.commit("as they are");
            l.put(".gitattributes", &format!("*.md {rule}\n"));
            age(&l.top);
            git(&l.top, &["add", ".gitattributes"]);
            git(&l.top, &["commit", "--quiet", "-m", "the rule"]);
            assert_eq!(git(&l.top, &["status", "--porcelain"]), "", "{rule}");
            let (d, c) = l.tree("b1");
            assert_eq!(changed(s(&d), &c).unwrap(), Vec::<String>::new(), "{rule}");
            // the files break their rule: not the user's own commit, though nothing was changed
            assert_ne!(c, l.head(), "{rule}");
        }
    }

    fn junction(at: &Path, to: &Path) {
        let ok = Command::new("cmd").args(["/d", "/c", "mklink", "/J"]).arg(at).arg(to).output().unwrap().status.success();
        assert!(ok);
    }

    #[test]
    fn mockups_are_the_pages_in_their_folders() {
        let l = Lab::new();
        l.put("mockups/old.html", "old\n");
        l.commit("mockups");
        l.put(".gitignore", "mockups/\n");
        let (d, _) = l.tree("b1");
        assert_eq!(mockups(s(&d)), ["mockups/old.html"]);
        put(&d, "mockups/round 2/\u{5d0}.HTM", "x\n");
        put(&d, "mocks/a.html", "x\n");
        // not pages, or not in the folders for them
        for f in ["mockups/a.css", "mockups/html", "src/mockups/x.html", "page.html", "mockups/node_modules/p/i.html", "mockups/.git2/x.html"] {
            put(&d, f, "x\n");
        }
        assert_eq!(mockups(s(&d)), ["mocks/a.html", "mockups/old.html", "mockups/round 2/\u{5d0}.HTM"]);
        assert_eq!(mockups(s(&l.dir.path().join("nothing"))), Vec::<String>::new());
    }

    #[test]
    fn mockups_are_never_looked_for_through_a_link() {
        let l = Lab::new();
        let far = l.dir.path().join("far");
        put(&far, "x.html", "x\n");
        l.put("mockups/a.html", "a\n");
        junction(&l.top.join("mockups").join("far"), &far);
        junction(&l.top.join("mocks"), &far);
        assert_eq!(mockups(l.t()), ["mockups/a.html"]);
    }

    fn at(l: &[Copied]) -> Vec<(&str, &str)> {
        l.iter().map(|c| (c.file.as_str(), c.at.as_str())).collect()
    }
    /// All the mockups there are, or these.
    fn copy_all(d: &Path, top: &str, folder: &str) -> Result<Vec<Copied>, String> {
        mockups_copy(s(d), &mockups(s(d)), top, folder)
    }
    fn copy_these(d: &Path, pages: &[&str], l: &Lab) -> Vec<Copied> {
        mockups_copy(s(d), &pages.iter().map(|p| p.to_string()).collect::<Vec<_>>(), l.t(), "Login").unwrap()
    }

    #[test]
    fn mockups_are_copied_and_never_over_a_file() {
        let l = Lab::new();
        l.put("mockups/a.html", "the user's\n");
        let (d, _) = l.tree("b1");
        for (f, x) in [("mockups/a.html", "one\n"), ("mockups/r/b.html", "two\n"), ("mockups/a.css", "css\n"), ("mocks/a.html", "three\n")] {
            put(&d, f, x);
        }
        let copy = || copy_all(&d, l.t(), "Login").unwrap();
        let first = [("mocks/a.html", "mockups/Login/mocks/a.html"), ("mockups/a.html", "mockups/Login/a.html"), ("mockups/r/b.html", "mockups/Login/r/b.html")];
        assert_eq!(at(&copy()), first);
        assert_eq!(read(l.top.join("mockups/Login/r/b.html")), "two\n");
        // what the page loads from its folder came too
        assert_eq!(read(l.top.join("mockups/Login/a.css")), "css\n");
        assert_eq!(read(l.top.join("mockups/a.html")), "the user's\n");
        // the same once more: they are there
        let before = files(&l.top, &[".git"]);
        assert_eq!(at(&copy()), first);
        assert_eq!(files(&l.top, &[".git"]), before);
        // another version goes into a folder of its own, with its files. The others stay where they are
        put(&d, "mockups/a.html", "newer\n");
        let next = [first[0], ("mockups/a.html", "mockups/Login/2/a.html"), first[2]];
        assert_eq!(at(&copy()), next);
        assert_eq!(names(&l.top.join("mockups/Login/2")), ["a.css", "a.html"]);
        assert_eq!(read(l.top.join("mockups/Login/a.html")), "one\n");
        assert_eq!(at(&copy()), next);
        // the user changed what it loads there: a new place, and theirs stays
        l.put("mockups/Login/2/a.css", "mine\n");
        assert_eq!(at(&copy())[1].1, "mockups/Login/3/a.html");
        assert_eq!(read(l.top.join("mockups/Login/2/a.css")), "mine\n");
    }

    #[test]
    fn a_mockup_is_copied_again_only_when_it_looks_different() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        for (f, x) in [("mockups/a.html", "a\n"), ("mockups/b.html", "b\n"), ("mockups/a.css", "css\n"), ("mockups/r/c.html", "c\n")] {
            put(&d, f, x);
        }
        let all = ["mockups/a.html", "mockups/b.html", "mockups/r/c.html"];
        copy_these(&d, &all, &l);
        let login = l.top.join("mockups/Login");
        // only another page changed: b stays where it is, and only a goes on
        put(&d, "mockups/a.html", "a 2\n");
        assert_eq!(at(&copy_these(&d, &["mockups/b.html"], &l)), [("mockups/b.html", "mockups/Login/b.html")]);
        assert!(!login.join("2").exists());
        assert_eq!(at(&copy_these(&d, &all, &l)).iter().map(|x| x.1).collect::<Vec<_>>(), ["mockups/Login/2/a.html", "mockups/Login/b.html", "mockups/Login/r/c.html"]);
        assert_eq!(names(&login.join("2")), ["a.css", "a.html"]);
        // only the stylesheet changed: the user must not see the old look. It is nothing to a page in a folder below
        put(&d, "mockups/a.css", "css 2\n");
        assert_eq!(at(&copy_these(&d, &["mockups/b.html", "mockups/r/c.html"], &l)), [("mockups/b.html", "mockups/Login/3/b.html"), ("mockups/r/c.html", "mockups/Login/r/c.html")]);
        assert_eq!(names(&login.join("3")), ["a.css", "b.html"]);
        assert_eq!((read(login.join("3/a.css")), read(login.join("a.css"))), ("css 2\n".into(), "css\n".into()));
        // a file it had not before comes beside it, and nothing else moves
        put(&d, "mockups/r/c.css", "new\n");
        assert_eq!(at(&copy_these(&d, &["mockups/r/c.html"], &l)), [("mockups/r/c.html", "mockups/Login/r/c.html")]);
        assert_eq!(read(login.join("r/c.css")), "new\n");
        // back as it was: the first place has it
        put(&d, "mockups/a.css", "css\n");
        put(&d, "mockups/a.html", "a\n");
        assert_eq!(at(&copy_these(&d, &["mockups/a.html"], &l)), [("mockups/a.html", "mockups/Login/a.html")]);
        assert!(!login.join("4").exists());
    }

    #[test]
    fn mockups_go_nowhere_else() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        put(&d, "mockups/a.html", "a\n");
        for bad in ["", ".", "..", "a/b", "a\\b", "../x", "C:", "C:\\x", "x:y", "x.", "x ", "/x"] {
            assert!(copy_all(&d, l.t(), bad).is_err(), "{bad}");
        }
        // names Windows keeps for devices, also with an ending
        for bad in ["con", "CON", "nul.x", "Aux", "prn", "com1", "LPT9.html", "com\u{b9}", "conin$"] {
            assert!(copy_all(&d, l.t(), bad).is_err(), "{bad}");
        }
        assert!(copy_all(&d, "proj", "T").is_err());
        // only from a worktree of Nova's, and only into the project it belongs to
        let (other, own) = (l.dir.path().join("other"), l.dir.path().join("own"));
        put(&other, "mockups/a.html", "a\n");
        put(&own, "mockups/a.html", "a\n");
        git(&other, &["init", "--quiet"]);
        for (from, to) in [(&other, &l.top), (&l.top, &l.top), (&own, &l.top), (&d, &other), (&d, &own), (&d, &d)] {
            assert!(copy_all(from, s(to), "T").is_err(), "{from:?} {to:?}");
            assert!(!to.join("mockups/T").exists());
        }
        assert!(!l.top.join("mockups").exists());
        // nothing asked for, or only what is no mockup of its folder: nothing made
        put(&d, "mockups/a.css", "css\n");
        put(&d, "page.html", "x\n");
        assert_eq!(copy_these(&d, &[], &l), []);
        assert_eq!(copy_these(&d, &["mockups/none.html", "mockups/a.css", "page.html", "../b1/mockups/a.html", "mockups/../mockups/a.html", "mockups\\a.html"], &l), []);
        assert!(!l.top.join("mockups").exists());
        // a file where a folder has to be: beside it
        l.put("mockups/T/r", "a file\n");
        put(&d, "mockups/r/b.html", "b\n");
        assert_eq!(at(&copy_all(&d, l.t(), "T").unwrap())[1].1, "mockups/T/2/r/b.html");
        // never through a link
        let far = l.dir.path().join("far");
        fs::create_dir(&far).unwrap();
        junction(&l.top.join("mockups").join("U"), &far);
        assert!(copy_all(&d, l.t(), "U").is_err());
        fs::create_dir(l.top.join("mockups/V")).unwrap();
        junction(&l.top.join("mockups").join("V").join("r"), &far);
        assert_eq!(at(&copy_all(&d, l.t(), "V").unwrap())[1].1, "mockups/V/2/r/b.html");
        // a page that is there already, but only behind a link
        let far2 = l.dir.path().join("far2");
        put(&far2, "b.html", "b\n");
        fs::create_dir(l.top.join("mockups/W")).unwrap();
        junction(&l.top.join("mockups").join("W").join("r"), &far2);
        assert_eq!(at(&copy_all(&d, l.t(), "W").unwrap())[1].1, "mockups/W/2/r/b.html");
        fs::remove_dir_all(l.top.join("mockups")).unwrap();
        junction(&l.top.join("mockups"), &far);
        assert!(copy_all(&d, l.t(), "T").is_err());
        assert_eq!(fs::read_dir(&far).unwrap().count(), 0);
    }

    /// The files in a folder, with forward slashes.
    fn names(dir: &Path) -> Vec<String> {
        files(dir, &[]).keys().map(|p| s(p.strip_prefix(dir).unwrap()).replace('\\', "/")).collect()
    }

    #[test]
    fn mockups_of_a_later_round_come_with_what_they_load() {
        let l = Lab::new();
        l.put("mockups/shared.css", "shared\n");
        l.put("mockups/r/img/x.png", "x\n");
        l.put("mockups/old.html", "old\n");
        l.put("mockups/far/z.css", "z\n");
        l.commit("mockups");
        let (d, _) = l.tree("b1");
        put(&d, "mockups/r/b.html", "one\n");
        put(&d, "mockups/r/b.css", "css\n");
        let b = ["mockups/r/b.html"];
        assert_eq!(at(&copy_these(&d, &b, &l)), [("mockups/r/b.html", "mockups/Login/r/b.html")]);
        // from its own folder and below, as the preview gives them to it, also what was there before
        assert_eq!(names(&l.top.join("mockups/Login")), ["r/b.css", "r/b.html", "r/img/x.png"]);
        // only the page is changed since then
        put(&d, "mockups/r/b.html", "two\n");
        assert_eq!(at(&copy_these(&d, &b, &l)), [("mockups/r/b.html", "mockups/Login/2/r/b.html")]);
        let two = l.top.join("mockups/Login/2");
        assert_eq!(names(&two), ["r/b.css", "r/b.html", "r/img/x.png"]);
        assert_eq!((read(two.join("r/b.html")), read(two.join("r/b.css"))), ("two\n".into(), "css\n".into()));
        // a page at the top has all of them below it, but no other page
        put(&d, "mockups/top.html", "top\n");
        assert_eq!(at(&copy_these(&d, &["mockups/top.html"], &l)), [("mockups/top.html", "mockups/Login/top.html")]);
        assert_eq!(read(l.top.join("mockups/Login/shared.css")), "shared\n");
        assert!(l.top.join("mockups/Login/far/z.css").exists() && !l.top.join("mockups/Login/old.html").exists());
    }

    #[test]
    fn mockups_are_looked_for_within_a_bound() {
        let l = Lab::new();
        for i in 0..5 {
            l.put(&format!("mockups/a{i}/x.html"), "x\n");
            l.put(&format!("mocks/b{i}.html"), "x\n");
        }
        // mocks has 5 entries, mockups 5 folders with one each
        let (all, more) = mock_files(&l.top, 15);
        assert_eq!((all.len(), more), (10, false));
        // it stops there, says so, and opens no folder more
        let (some, more) = mock_files(&l.top, 11);
        assert_eq!((some.len(), more), (6, true));
    }

    #[test]
    fn mockups_are_copied_within_a_size() {
        let l = Lab::new();
        let (d, _) = l.tree("b1");
        // the older one comes first by its name
        put(&d, "mockups/0old.css", &"o".repeat(30));
        std::thread::sleep(Duration::from_millis(40));
        put(&d, "mockups/a.css", &"c".repeat(40));
        put(&d, "mockups/b.html", &"b".repeat(50));
        put(&d, "mockups/big.html", &"x".repeat(101));
        put(&d, "mockups/z.html", &"z".repeat(5));
        let copy = |name: &str, one, all| {
            let c = copy_mockups(s(&d), &mockups(s(&d)), l.t(), name, Caps { one, all }).unwrap();
            let there = names(&l.top.join("mockups").join(name));
            (c.into_iter().map(|c| !c.at.is_empty()).collect::<Vec<_>>(), there)
        };
        // one that is too large is named, without a copy
        assert_eq!(copy("one", 100, 1000), (vec![true, false, true], ["0old.css", "a.css", "b.html", "z.html"].map(String::from).to_vec()));
        // the pages first, then what is newest, as far as it goes
        assert_eq!(copy("two", 100, 95), (vec![true, false, true], ["a.css", "b.html", "z.html"].map(String::from).to_vec()));
        assert_eq!(copy("three", 100, 54), (vec![true, false, false], ["b.html"].map(String::from).to_vec()));
        // one that is too large counts as not there, also when the user put it there; the others keep their place
        l.put("mockups/one/big.html", &"x".repeat(101));
        assert_eq!(copy("one", 100, 1000).0, [true, false, true]);
        assert!(!l.top.join("mockups/one/2/big.html").exists());
        // a page beside a stylesheet that is too large is still named, at the same place each time
        put(&d, "mockups/huge.css", &"h".repeat(101));
        let before = files(&l.top.join("mockups"), &[]);
        assert_eq!(copy("one", 100, 1000).0, [true, false, true]);
        assert_eq!(files(&l.top.join("mockups"), &[]), before);
    }
}
