//! The repository of the backup and what goes to and comes from GitHub.
//!
//! - Commits are made from the index, which is read from the last commit first and then gets exactly the files that
//!   changed. The files of the repository that Nova never wrote (the `claude-config` scripts) are not checked out: they
//!   go from commit to commit. The folder is not a checkout: it holds `.git`, the mark, and files only during a save.
//! - Nova's branch is `main` here, whatever it is called on GitHub. There is no remote in the config: the address comes
//!   with each call, after the private check.
//! - Git's hooks, signing, attributes and line ends are off, so a file is saved byte for byte. A push is never forced.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs, io,
    path::{Path, PathBuf},
};

use serde::Deserialize;
use serde_json::{Value, json};

use super::files;
use crate::{
    clone::{self, RepoItem, Spec},
    exec,
    remote::{Out, Runner, parse_time},
    team_git::NOT_OURS,
};

/// The mark of the PC the backup belongs to.
const MARK: &str = "nova-backup.json";
const BRANCH: &str = "refs/heads/main";
/// Where a fetch puts GitHub's branch.
const THEIRS: &str = "refs/nova/theirs";
/// The PC's own commits from before it went on in a repository. They are never uploaded.
const BEFORE: &str = "refs/nova/before-connect";
/// The repository Nova makes on GitHub.
const NEW: &str = "nova-agent-backup";

const SHORT_MS: u64 = 60_000;
const LONG_MS: u64 = 300_000;
/// A first upload may be 300 MB, and lines are slow in that direction.
const PUSH_MS: u64 = 30 * 60_000;
/// What Git may print. The list of a backup with as many files as a restore takes has more than `exec::OUTPUT_CAP`.
const CAP: usize = 64 * 1024 * 1024;
/// The oldest Git that knows all the options used here (`fetch --no-write-fetch-head`).
const GIT: (u32, u32) = (2, 29);
/// Said of a program that was ended because its time was over.
const TOO_LONG: &str = "nova: out of time";

/// The push always goes to github.com, so `gh` is asked about that host, whatever the user's own `GH_HOST` is.
const GH_HOST: &str = "github.com";
/// These would point `gh` at another host or repository.
const NOT_FOR_GH: [&str; 3] = ["GH_REPO", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];

/// What an ended or a running Git may have left in Nova's own variables, beside `NOT_OURS`: who and when, and the format
/// of a new repository.
const NOR_THESE: [&str; 8] = [
    "GIT_AUTHOR_DATE", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME", "GIT_COMMITTER_DATE", "GIT_COMMITTER_EMAIL", "GIT_COMMITTER_NAME",
    "GIT_DEFAULT_HASH", "GIT_DEFAULT_REF_FORMAT",
];

const CONFIG: [&str; 22] = [
    // the same repository for every user
    "init.defaultObjectFormat=sha1",
    "init.defaultRefFormat=files",
    // names are compared as they are spelled, as on GitHub
    "core.ignorecase=false",
    "core.autocrlf=false",
    "core.safecrlf=false",
    "core.longpaths=true",
    "core.fsmonitor=false",
    "core.splitIndex=false",
    // no window that asks for a password; `gh` signs in, and only `gh`
    "core.askPass=",
    "credential.interactive=false",
    "credential.helper=",
    "credential.helper=!gh auth git-credential",
    "commit.gpgSign=false",
    "push.gpgSign=false",
    "maintenance.auto=false",
    // whatever Git starts must end with it
    "gc.autoDetach=false",
    // hooks that the user's config names (Git 2.54), which `core.hooksPath` does not turn off
    "hook.reference-transaction.enabled=false",
    "hook.post-index-change.enabled=false",
    "hook.pre-push.enabled=false",
    "hook.pre-auto-gc.enabled=false",
    "hook.post-rewrite.enabled=false",
    "hook.post-checkout.enabled=false",
];

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Fail {
    NoGit,
    OldGit,
    /// Git said no, or a file could not be written.
    Failed,
    /// Git was ended before it was done.
    TooLong,
}

impl From<io::Error> for Fail {
    fn from(_: io::Error) -> Fail {
        Fail::Failed
    }
}

/// Whose backup a commit holds.
#[derive(Debug, PartialEq)]
pub(super) enum Holds {
    Nothing,
    /// A `home` folder and no mark.
    Script,
    /// The id in the mark (empty when it cannot be read).
    Pc(String),
}

pub(super) struct Repo<'a> {
    run: &'a dyn Runner,
    dir: PathBuf,
}

/// The app's programs: as `remote::Real`, without the variables that would point Git somewhere else (Nova may be started
/// from a Git hook). `gh` runs Git too, so it does not get them either.
pub(super) struct Programs;

impl Runner for Programs {
    fn run(&self, program: &str, args: &[String], cwd: Option<&str>, timeout_ms: u64) -> Out {
        run(program, args, cwd, &[], timeout_ms)
    }
}

/// `env`: for the tests.
pub(super) fn run(program: &str, args: &[String], cwd: Option<&str>, env: &[(&str, &str)], timeout_ms: u64) -> Out {
    let mut vars = vec![("GH_HOST", GH_HOST), ("GIT_TERMINAL_PROMPT", "0"), ("GH_PROMPT_DISABLED", "1"), ("NO_COLOR", "1")];
    vars.extend(env);
    let without = [NOT_OURS, &NOR_THESE, &NOT_FOR_GH].concat();
    let r = exec::run_program_without(program, args, cwd, &vars, &without, CAP, timeout_ms);
    let late = if r.signal.is_some() { TOO_LONG } else { "" };
    let stderr = r.failure.map_or_else(String::new, |f| f + " ") + &r.stderr + late;
    // half a list of files is worse than none
    Out { code: r.code.filter(|_| !r.truncated), stdout: r.stdout, stderr }
}

/// Whether there is a Git that can do what is asked of it here.
pub(super) fn check_git(run: &dyn Runner) -> Result<(), Fail> {
    let said = run.run("git", &["--version".into()], None, SHORT_MS);
    if said.code != Some(0) {
        return Err(Fail::NoGit);
    }
    // `git version 2.56.1.windows.1`
    let mut numbers = said.stdout.split(|c: char| !c.is_ascii_digit()).filter(|n| !n.is_empty()).map(|n| n.parse().unwrap_or(0));
    let is = (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0));
    if is < GIT { Err(Fail::OldGit) } else { Ok(()) }
}

fn text(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// Files another Git left when it was ended. Nothing else works in this repository while Nova does.
fn unlock(dir: &Path, deep: bool) -> io::Result<()> {
    for e in fs::read_dir(dir)? {
        let e = e?;
        let kind = e.file_type()?;
        if kind.is_dir() && (deep || e.file_name() == "refs") {
            unlock(&e.path(), true)?;
        } else if kind.is_file() && e.path().extension().is_some_and(|x| x == "lock") {
            fs::remove_file(e.path())?;
        }
    }
    Ok(())
}

impl<'a> Repo<'a> {
    pub fn is_there(dir: &Path) -> bool {
        dir.join(".git").join("HEAD").is_file()
    }

    /// Makes the repository if it is not there, and puts right what an ended Nova left.
    pub fn open(run: &'a dyn Runner, dir: PathBuf) -> Result<Repo<'a>, Fail> {
        let repo = Repo { run, dir };
        fs::create_dir_all(&repo.dir)?;
        if Repo::is_there(&repo.dir) {
            unlock(&repo.dir.join(".git"), false)?;
        }
        // also for one that is there: a first `init` may not have come to its end
        let made = repo.start(&["init", "-q", "--template=", "-b", "main", "--", &text(&repo.dir)], SHORT_MS)?;
        if made.code != Some(0) {
            return Err(Fail::Failed);
        }
        // stronger than any .gitattributes, in the repository or the user's own
        let info = repo.dir.join(".git").join("info");
        fs::create_dir_all(&info)?;
        fs::write(info.join("attributes"), "* -text -eol -ident -filter -working-tree-encoding\n")?;
        Ok(repo)
    }

    fn start(&self, args: &[&str], limit_ms: u64) -> Result<Out, Fail> {
        let hooks = format!("core.hooksPath={}", text(&self.dir.join(".git").join("no-hooks")).replace('\\', "/"));
        let mut all: Vec<String> = Vec::new();
        for c in CONFIG.into_iter().chain([hooks.as_str()]) {
            all.extend(["-c".into(), c.into()]);
        }
        all.extend(args.iter().map(|a| a.to_string()));
        let r = self.run.run("git", &all, Some(&text(&self.dir)), limit_ms);
        match r.code {
            None if r.stderr.contains("could not start") => Err(Fail::NoGit),
            None if r.stderr.ends_with(TOO_LONG) => Err(Fail::TooLong),
            None => Err(Fail::Failed),
            Some(_) => Ok(r),
        }
    }

    /// Always this repository: with its folder named, Git looks for no other one and does not ask whose it is.
    fn git(&self, args: &[&str], limit_ms: u64) -> Result<Out, Fail> {
        let at = [format!("--git-dir={}", text(&self.dir.join(".git"))), format!("--work-tree={}", text(&self.dir))];
        let all: Vec<&str> = at.iter().map(String::as_str).chain(["--literal-pathspecs"]).chain(args.iter().copied()).collect();
        self.start(&all, limit_ms)
    }

    /// What Git printed. An error when it failed.
    fn ok(&self, args: &[&str]) -> Result<String, Fail> {
        self.within(args, LONG_MS)
    }

    fn within(&self, args: &[&str], limit_ms: u64) -> Result<String, Fail> {
        let r = self.git(args, limit_ms)?;
        if r.code == Some(0) { Ok(r.stdout.trim_end().to_string()) } else { Err(Fail::Failed) }
    }

    /// The same for a question that Git answers no with 1.
    fn ask(&self, args: &[&str]) -> Result<Option<String>, Fail> {
        let r = self.git(args, SHORT_MS)?;
        match r.code {
            Some(0) => Ok(Some(r.stdout.trim_end().to_string())),
            Some(1) => Ok(None),
            _ => Err(Fail::Failed),
        }
    }

    /// A call about files, by a list in a file: a command line has an end. Without files it does nothing.
    fn about(&self, args: &[&str], paths: &[String]) -> Result<(), Fail> {
        if paths.is_empty() {
            return Ok(());
        }
        let list = self.dir.join(".git").join("nova-paths");
        fs::write(&list, paths.join("\0"))?;
        let from = format!("--pathspec-from-file={}", text(&list));
        self.ok(&[args, &[&from, "--pathspec-file-nul"]].concat()).map(drop)
    }

    pub fn head(&self) -> Result<Option<String>, Fail> {
        self.ask(&["rev-parse", "-q", "--verify", &format!("{BRANCH}^{{commit}}")])
    }

    /// The index as a commit has it, whatever state it was in.
    fn read(&self, commit: Option<&str>) -> Result<(), Fail> {
        match fs::remove_file(self.dir.join(".git").join("index")) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(Fail::Failed),
            _ => self.ok(&["read-tree", commit.unwrap_or("--empty")]).map(drop),
        }
    }

    /// The index as a commit on Nova's branch, whose tip was `was`. No commit when it is what the only parent has.
    fn commit(&self, parents: &[&str], was: Option<&str>) -> Result<Option<String>, Fail> {
        let tree = self.ok(&["write-tree"])?;
        if let [one] = parents
            && self.ok(&["rev-parse", &format!("{one}^{{tree}}")])? == tree
        {
            return Ok(None);
        }
        let mut args = Vec::new();
        let set = |key| -> Result<bool, Fail> { Ok(self.ask(&["config", "--get", key])?.is_some_and(|v| !v.trim().is_empty())) };
        if !(set("user.name")? && set("user.email")?) {
            args.extend(["-c", "user.name=Nova", "-c", "user.email=nova@localhost"]);
        }
        let message = format!("Agent setup {}", now());
        args.extend(["commit-tree", &tree, "-m", &message]);
        for p in parents {
            args.extend(["-p", p]);
        }
        let new = self.ok(&args)?;
        // only from where it was; no value: only when there is no branch yet
        self.ok(&["update-ref", BRANCH, &new, was.unwrap_or("0000000000000000000000000000000000000000")])?;
        Ok(Some(new))
    }

    /// The folder is only where files lie on their way in. Emptied before each save, so nothing in it, no folder in the
    /// place of a file and no other spelling of a folder's name, has a say in what is added; and after it.
    fn empty(&self) -> io::Result<()> {
        match fs::remove_dir_all(self.dir.join("home")) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    fn write(&self, rel: &str, bytes: &[u8]) -> io::Result<()> {
        let at = rel.split('/').fold(self.dir.join("home"), |p, name| p.join(name));
        fs::create_dir_all(at.parent().unwrap_or(&self.dir))?;
        fs::write(at, bytes)
    }

    /// The files under `home/` by name, with what they hold: of a commit, or of the index.
    fn files(&self, commit: Option<&str>) -> Result<BTreeMap<String, String>, Fail> {
        let said = match commit {
            Some(c) => self.ok(&["ls-tree", "-r", "-z", c, "--", "home"])?,
            None => self.ok(&["ls-files", "-s", "-z", "--", "home"])?,
        };
        // `100644 blob <id>\t<name>` and `100644 <id> 0\t<name>`
        let id = if commit.is_some() { 2 } else { 1 };
        let one = |l: &str| {
            let (about, name) = l.split_once('\t')?;
            Some((name.to_string(), about.split(' ').nth(id)?.to_string()))
        };
        Ok(said.split('\0').filter_map(one).collect())
    }

    /// The files under `home/` in a commit: each name after `home/`, with its size. No size for what is no plain file (a
    /// link, another repository).
    pub fn contents(&self, commit: &str) -> Result<Vec<(String, Option<u64>)>, Fail> {
        let said = self.ok(&["ls-tree", "-r", "-l", "-z", commit, "--", "home"])?;
        // `100644 blob <id> <size, with spaces before it>\t<name>`
        let one = |l: &str| {
            let (about, name) = l.split_once('\t')?;
            let about: Vec<&str> = about.split_whitespace().collect();
            let plain = matches!(about.as_slice(), ["100644" | "100755", "blob", ..]);
            Some((name.strip_prefix("home/")?.to_string(), if plain { about.last()?.parse().ok() } else { None }))
        };
        Ok(said.split('\0').filter_map(one).collect())
    }

    /// The bytes of files in a commit, by their names after `home/`. They go through `by`, a folder that is made for it
    /// and removed again: what Git prints comes as text. The caller has checked the names.
    pub fn read_out(&self, commit: &str, rels: &[String], by: &Path) -> Result<Vec<Vec<u8>>, Fail> {
        let away = || match fs::remove_dir_all(by) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        };
        away()?; // left by a Nova that was ended
        fs::create_dir_all(by)?;
        let read = || -> Result<Vec<Vec<u8>>, Fail> {
            let paths: Vec<String> = rels.iter().map(|rel| format!("home/{rel}")).collect();
            // the last one given counts
            let tree = format!("--work-tree={}", text(by));
            self.about(&[&tree, "restore", &format!("--source={commit}"), "--worktree"], &paths)?;
            let at = |path: &String| path.split('/').fold(by.to_path_buf(), |p, name| p.join(name));
            paths.iter().map(|p| Ok(fs::read(at(p))?)).collect()
        };
        let read = read();
        let _ = away(); // else the next one does it
        read
    }

    /// Takes exactly these out of the index: a name never stands for what is in a folder that has it.
    fn remove(&self, paths: &[String]) -> Result<(), Fail> {
        let mut left = paths.iter().map(String::as_str).peekable();
        while left.peek().is_some() {
            // Windows takes a command line of 32,767 characters
            let (mut args, mut len) = (vec!["update-index", "--force-remove", "--"], 0);
            while let Some(p) = left.next_if(|p| len == 0 || len + p.len() < 16_000) {
                len += p.len() + 3;
                args.push(p);
            }
            self.ok(&args)?;
        }
        Ok(())
    }

    /// Takes out of the index what is one of `paths` in another case: for Windows it is the same file.
    fn one_spelling(&self, paths: &[String]) -> Result<(), Fail> {
        let ours: HashMap<String, &String> = paths.iter().map(|p| (p.to_lowercase(), p)).collect();
        let other = |p: &String| ours.get(&p.to_lowercase()).is_some_and(|o| *o != p);
        let others: Vec<String> = self.files(None)?.into_keys().filter(other).collect();
        self.remove(&others)
    }

    fn mark(&self, pc: &str) -> Result<(), Fail> {
        fs::write(self.dir.join(MARK), format!("{}\n", json!({ "pc": pc, "v": 1 })))?;
        self.ok(&["add", "-f", "--", MARK]).map(drop)
    }

    /// Commits the files `put` and takes `gone` out. `None` when nothing changed.
    pub fn save(&self, pc: &str, put: &[(String, Vec<u8>)], gone: &[String]) -> Result<Option<String>, Fail> {
        let head = self.head()?;
        self.read(head.as_deref())?;
        self.remove(&gone.iter().map(|rel| format!("home/{rel}")).collect::<Vec<_>>())?;
        self.empty()?;
        for (rel, bytes) in put {
            self.write(rel, bytes)?;
        }
        let paths: Vec<String> = put.iter().map(|(rel, _)| format!("home/{rel}")).collect();
        self.one_spelling(&paths)?;
        self.about(&["add", "-f"], &paths)?;
        self.empty()?;
        self.mark(pc)?;
        self.commit(&head.iter().map(String::as_str).collect::<Vec<_>>(), head.as_deref())
    }

    /// How many objects are files of their own.
    pub fn loose(&self) -> usize {
        let of = |dir: &Path| fs::read_dir(dir).into_iter().flatten().flatten();
        of(&self.dir.join(".git").join("objects")).filter(|e| e.file_name().len() == 2).map(|e| of(&e.path()).count()).sum()
    }

    /// Makes them one file. Nothing else works in this repository, so what an ended Git left goes, too.
    pub fn pack(&self) -> Result<(), Fail> {
        self.ok(&["gc", "--quiet", "--prune=now"]).map(drop)
    }

    /// A call that leaves this PC. The user's `url.*.insteadOf` rules would send it somewhere else than where GitHub was
    /// asked about: the longest one wins, and the ones given here are for the whole address. One of the user's that is
    /// as long would come first, so then nothing is sent.
    fn out(&self, address: &str, args: &[&str], limit_ms: u64) -> Result<String, Fail> {
        let rules = self.ask(&["config", "-z", "--get-regexp", r"^url\..*\.(push)?insteadof$"])?.unwrap_or_default();
        if rules.split('\0').any(|r| r.split_once('\n').is_some_and(|(_, of)| of == address)) {
            return Err(Fail::Failed);
        }
        let own = ["insteadOf", "pushInsteadOf"].map(|key| format!("url.{address}.{key}={address}"));
        self.within(&[&["-c", &own[0], "-c", &own[1]], args].concat(), limit_ms)
    }

    /// GitHub's branch as it is now.
    pub fn fetch(&self, address: &str, branch: &str) -> Result<String, Fail> {
        let spec = format!("+refs/heads/{branch}:{THEIRS}");
        self.out(address, &["fetch", "-q", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", address, &spec], LONG_MS)?;
        self.ok(&["rev-parse", "--verify", &format!("{THEIRS}^{{commit}}")])
    }

    pub fn holds(&self, commit: &str) -> Result<Holds, Fail> {
        let top = self.ok(&["ls-tree", "-z", "--name-only", commit])?;
        let has = |name| top.split('\0').any(|n| n == name);
        if !has(MARK) {
            return Ok(if has("home") { Holds::Script } else { Holds::Nothing });
        }
        let mark: Value = serde_json::from_str(&self.ok(&["cat-file", "blob", &format!("{commit}:{MARK}")])?).unwrap_or_default();
        Ok(Holds::Pc(mark["pc"].as_str().unwrap_or_default().into()))
    }

    pub fn is_ancestor(&self, old: &str, new: &str) -> Result<bool, Fail> {
        Ok(self.ask(&["merge-base", "--is-ancestor", old, new])?.is_some())
    }

    /// Whether an upload of `head` would bring GitHub, which has `theirs`, a file that `is` says yes to: also one that only
    /// an older commit has. Yes when Git cannot tell.
    pub fn sends(&self, theirs: Option<&str>, head: &str, is: &dyn Fn(&str) -> bool) -> bool {
        let not = theirs.map(|c| format!("^{c}"));
        let mut args = vec!["log", "--root", "--no-renames", "--format=", "--name-only", "-z", head];
        args.extend(not.as_deref());
        args.extend(["--", "home"]);
        self.ok(&args).map_or(true, |said| said.split(['\0', '\n']).filter_map(|n| n.strip_prefix("home/")).any(is))
    }

    /// GitHub went on, and so did this PC: a commit that goes on from both, with GitHub's files and this PC's own as they
    /// are saved here.
    ///
    /// This PC's own are the files that were `listed` here, and what changed here since the two had a commit in common
    /// (only Nova commits here). Where `is_theirs`, GitHub's copy stays when it has one. Where `is_off` says that a part
    /// is off, all stays as GitHub has it.
    pub fn merge(
        &self,
        theirs: &str,
        pc: &str,
        listed: &dyn Fn(&str) -> bool,
        is_theirs: &dyn Fn(&str) -> bool,
        is_off: &dyn Fn(&str) -> bool,
    ) -> Result<(), Fail> {
        let head = self.head()?.ok_or(Fail::Failed)?;
        self.read(Some(theirs))?;
        let base = self.ask(&["merge-base", theirs, &head])?;
        let here = self.files(Some(&head))?;
        let there: HashMap<String, String> = self.files(Some(theirs))?.into_iter().map(|(p, id)| (p.to_lowercase(), id)).collect();
        let was = base.as_deref().map(|b| self.files(Some(b))).transpose()?.unwrap_or_default();
        let ours = |path: &String| {
            let rel = path.strip_prefix("home/").unwrap_or(path);
            // of the repository this one goes on from
            if files::part_of(rel).is_none() {
                return false;
            }
            let (now, before, github) = (here.get(path), was.get(path), there.get(&path.to_lowercase()));
            let own = if now.is_some() && listed(rel) {
                true
            } else if base.is_some() {
                now != before
            } else {
                github.is_none()
            };
            own && !is_off(rel) && (!is_theirs(rel) || github.is_none())
        };
        let own: BTreeSet<&String> = here.keys().chain(was.keys()).filter(|p| ours(p)).collect();
        // what is gone here leaves the index
        let (keep, gone): (Vec<String>, Vec<String>) = own.into_iter().cloned().partition(|p| here.contains_key(p));
        self.remove(&gone)?;
        self.one_spelling(&keep)?;
        self.about(&["reset", "-q", &head], &keep)?;
        self.mark(pc)?;
        self.commit(&[theirs, &head], Some(&head)).map(drop)
    }

    /// Goes on in a repository with one new commit: on top of GitHub's (`theirs`), or the first one of an empty
    /// repository. It holds GitHub's files with `put` over them, and nothing that was saved here before: those commits
    /// stay on this PC, beside the branch. False, and nothing is changed, when there is nothing to begin with.
    pub fn begin(&self, theirs: Option<&str>, pc: &str, put: &mut dyn Iterator<Item = (String, Vec<u8>)>) -> Result<bool, Fail> {
        self.empty()?;
        let mut paths = Vec::new();
        for (rel, bytes) in put {
            self.write(&rel, &bytes)?;
            paths.push(format!("home/{rel}"));
        }
        if theirs.is_none() && paths.is_empty() {
            return Ok(false);
        }
        let head = self.head()?;
        self.read(theirs)?;
        self.one_spelling(&paths)?;
        self.about(&["add", "-f"], &paths)?;
        self.empty()?;
        self.mark(pc)?;
        if let Some(head) = &head {
            self.keep_before(head)?;
        }
        if self.commit(theirs.as_slice(), head.as_deref())?.is_none() {
            // it is all there already
            self.ok(&["update-ref", BRANCH, theirs.unwrap_or_default()])?;
        }
        Ok(true)
    }

    /// Keeps the commits so far beside the branch, which goes on without them.
    fn keep_before(&self, head: &str) -> Result<(), Fail> {
        if let Some(older) = self.ask(&["rev-parse", "-q", "--verify", BEFORE])? {
            self.ok(&["update-ref", &format!("{BEFORE}-{older}"), &older])?;
        }
        self.ok(&["update-ref", BEFORE, head]).map(drop)
    }

    /// Uploads one commit. GitHub refuses it when its branch went on since.
    pub fn push(&self, address: &str, branch: &str, commit: &str) -> Result<(), Fail> {
        let spec = format!("{commit}:refs/heads/{branch}");
        self.out(address, &["push", "-q", "--no-verify", "--no-follow-tags", "--recurse-submodules=no", "--", address, &spec], PUSH_MS).map(drop)
    }
}

/// The local time for a commit's message.
fn now() -> String {
    // SAFETY: no arguments; fills and returns a plain struct.
    let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
    format!("{:04}-{:02}-{:02} {:02}:{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute)
}

/// A repository on GitHub.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OnGithub {
    #[serde(rename = "nameWithOwner")]
    pub name: String,
    #[serde(default)]
    visibility: Option<String>,
    #[serde(default)]
    default_branch_ref: Option<Branch>,
    #[serde(default)]
    pushed_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Branch {
    name: String,
}

impl OnGithub {
    /// Only what GitHub calls private. An organisation's internal repository is open to everybody there, though its
    /// `isPrivate` is true, so that field is not asked for.
    pub fn is_private(&self) -> bool {
        self.visibility.as_deref() == Some("PRIVATE")
    }

    /// Empty for a repository without a commit.
    pub fn branch(&self) -> &str {
        self.default_branch_ref.as_ref().map_or("", |b| &b.name)
    }

    /// The name goes into an address.
    fn is_named(&self) -> bool {
        clone::parse_spec(&self.name).is_some_and(|s| s.host.is_none())
    }
}

/// What `gh` prints, or its state: `no_gh`, `signed_out`, `not_found`, `failed`.
fn gh(run: &dyn Runner, args: &[&str]) -> Result<String, &'static str> {
    let r = run.run("gh", &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), None, 30_000);
    if r.code == Some(0) { Ok(r.stdout) } else { Err(clone::gh_state(&r)) }
}

pub(super) fn ask_github(run: &dyn Runner, spec: &Spec) -> Result<OnGithub, &'static str> {
    let name = format!("{GH_HOST}/{}/{}", spec.owner, spec.repo);
    let said = gh(run, &["repo", "view", &name, "--json", "nameWithOwner,visibility,defaultBranchRef"])?;
    serde_json::from_str(&said).ok().filter(OnGithub::is_named).ok_or("failed")
}

/// The user's private repositories, the one pushed to last first.
pub(super) fn private_repos(run: &dyn Runner) -> Result<Vec<RepoItem>, &'static str> {
    let said = gh(run, &["repo", "list", "--limit", "200", "--json", "nameWithOwner,visibility,pushedAt"])?;
    let all: Vec<OnGithub> = serde_json::from_str(&said).map_err(|_| "failed")?;
    let mut repos: Vec<RepoItem> = all
        .into_iter()
        .filter(|r| r.is_private() && r.is_named())
        .map(|r| RepoItem { private: true, pushed: r.pushed_at.as_deref().map_or(0, parse_time), name: r.name })
        .collect();
    repos.sort_by_key(|r| std::cmp::Reverse(r.pushed));
    Ok(repos)
}

/// The user's repository for new backups: the one that is there, else a new private one.
pub(super) fn new_repo(run: &dyn Runner) -> Result<OnGithub, &'static str> {
    let name = format!("{}/{NEW}", gh(run, &["api", "user", "--jq", ".login"])?.trim());
    let spec = clone::parse_spec(&name).filter(|s| s.host.is_none()).ok_or("failed")?;
    match ask_github(run, &spec) {
        Err("not_found") => {
            gh(run, &["repo", "create", &name, "--private"])?;
            ask_github(run, &spec)
        }
        said => said,
    }
}
