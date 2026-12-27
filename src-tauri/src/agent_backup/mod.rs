//! The backup of the user's Claude Code and Codex setup: rules, settings, hooks, own skills and memory
//! (docs/superpowers/specs/2026-12-27-agent-backup-design.md). `files` says which files are saved and cleans them,
//! `store` is the Git repository and GitHub, `restore` puts a backup back (`runs`: what that would run), and here is when something is saved, and when
//! it is not.
//!
//! - One look (`tick`) lists names, sizes and times. Only a file that differs from what was seen last is read, and it is
//!   saved once it is the same in two looks. Nothing changed: no file is read and Git does not run.
//! - A file leaves the backup only when Nova listed it on this PC before and it is gone in two looks. What only the
//!   repository has stays. Too much gone at once: nothing is saved until the user says so.
//! - What was saved before the user connected a repository never gets there (`begin`): its first upload is one new commit
//!   with the files that are on this PC then and whose part is on, checked again. The older commits stay on this PC.
//! - Nothing is uploaded before `connect`, nor while `decide` waits for the user, nor to a repository that is not
//!   private or that another PC took over. Development builds and sandbox mode never upload (`may_upload`).
//!
//! In Nova's data folder: `agent-backup` (the repository), `agent-backup.json` (`State`), `agent-backup-seen.json`
//! (`Seen`) and `agent-backup.lock` (held while Nova works on them: two Novas may run). For a restore, `agent-backup-out`
//! for a moment, and `backups\restore-<time>`.
//! The log gets counts, times and states. Never a file name, a repo name, an address or what Git said.

pub mod files;
pub mod restore;
mod runs;
mod store;

use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard, PoisonError, TryLockError,
        atomic::{AtomicBool, Ordering::SeqCst},
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::{
    clone::{self, RepoItem, Spec},
    remote::Runner,
    replace::write_atomic,
};
use files::{Clean, Found, Listing, Part, Roots, Why};
use store::{Fail, Holds, OnGithub, Repo};

/// Nova's folder for the repository.
const DIR: &str = "agent-backup";
const STATE: &str = "agent-backup.json";
const SEEN: &str = "agent-backup-seen.json";
const LOCK: &str = "agent-backup.lock";

const FIRST_LOOK: Duration = Duration::from_secs(60);
const EVERY: Duration = Duration::from_secs(5 * 60);
/// How long an upload that took too long waits for its next try.
const AFTER_LONG: Duration = Duration::from_secs(60 * 60);
/// Looks in which a file could not be read before the page says so: an hour.
const LASTS: u32 = 12;
/// So many loose objects are too many (each is a file of its own).
const LOOSE: usize = if cfg!(test) { 300 } else { 2000 };
/// One save takes at most about this much; the rest waits for the next look.
const AT_ONCE: usize = if cfg!(test) { 4096 } else { 64 * 1024 * 1024 };
/// What a restore takes at most, so no more is saved either.
const MOST: Size = Size { files: 20_000, bytes: 300 * 1024 * 1024 };
/// Without both of these the setup is not a whole one.
const MAIN: [&str; 2] = [".claude/CLAUDE.md", ".claude/settings.json"];

/// What the user chose and what the page shows. `agent-backup.json`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub on: bool,
    /// The parts that are turned off.
    pub off: Vec<Part>,
    /// This PC in `nova-backup.json`: random, no computer name.
    pub pc: String,
    /// `owner/name` on GitHub, once connected.
    pub repo: Option<String>,
    /// Its default branch.
    pub branch: String,
    /// ms since 1970; 0: never.
    pub saved_at: i64,
    pub uploaded_at: i64,
    pub left_out: Vec<LeftOut>,
    pub trouble: Option<Trouble>,
    /// Since when there is one without a break. 0: there is none.
    pub trouble_since: i64,
    /// What was too much at the last look (`TooBig`).
    pub size: Option<Size>,
    pub decide: Option<Decide>,
}

/// How big the setup is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Size {
    pub files: usize,
    pub bytes: u64,
}

impl Default for State {
    fn default() -> Self {
        State {
            on: true,
            off: Vec::new(),
            pc: String::new(),
            repo: None,
            branch: "main".into(),
            saved_at: 0,
            uploaded_at: 0,
            left_out: Vec::new(),
            trouble: None,
            trouble_since: 0,
            size: None,
            decide: None,
        }
    }
}

/// One field of a file Nova wrote. `None` when it is not there, or another Nova wrote something this one does not know.
fn field<T: DeserializeOwned>(v: &Value, name: &str) -> Option<T> {
    T::deserialize(v.get(name)?).ok()
}

/// The same for a list, without the entries that cannot be read.
fn entries<T: DeserializeOwned>(v: &Value, name: &str) -> Vec<T> {
    v[name].as_array().into_iter().flatten().filter_map(|e| T::deserialize(e).ok()).collect()
}

/// Each field by itself: one that cannot be read must not turn the backup on again or forget whose it is.
impl From<Value> for State {
    fn from(v: Value) -> State {
        let new = State::default();
        // a question this Nova does not know is still one that waits for the user: nothing is uploaded
        let decide = match &v["decide"] {
            Value::Null => None,
            _ => Some(field(&v, "decide").unwrap_or(Decide::OtherPc)),
        };
        State {
            on: field(&v, "on").unwrap_or(new.on),
            off: entries(&v, "off"),
            pc: field(&v, "pc").unwrap_or_default(),
            repo: field(&v, "repo"),
            branch: field(&v, "branch").unwrap_or(new.branch),
            saved_at: field(&v, "savedAt").unwrap_or_default(),
            uploaded_at: field(&v, "uploadedAt").unwrap_or_default(),
            left_out: entries(&v, "leftOut"),
            trouble: field(&v, "trouble"),
            trouble_since: field(&v, "troubleSince").unwrap_or_default(),
            size: field(&v, "size"),
            decide,
        }
    }
}

/// A file (or a folder that cannot be read) that is not saved now. Its last saved copy stays.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftOut {
    /// Its name in the backup (`.claude/hooks/a.js`).
    pub rel: String,
    pub why: Why,
    /// Where it is on this PC, for Show file.
    pub path: PathBuf,
}

/// Why nothing is saved (`NoGit`, `OldGit`, `SaveFailed`, `FilesGone`, `TooBig`) or uploaded (the others).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Trouble {
    NoGit,
    /// Older than what the backup needs (`store::GIT`).
    OldGit,
    SaveFailed,
    /// Too many files are gone: waits for Save anyway.
    FilesGone,
    /// More than a restore takes (`MOST`).
    TooBig,
    NoGh,
    SignedOut,
    NotPrivate,
    UploadFailed,
    /// Another PC took the backup over.
    OtherPc,
}

/// What the user has to choose first: Restore, or Use this PC from now on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Decide {
    /// The backup in the repository is another PC's.
    OtherPc,
    /// The `claude-config` script made it.
    Script,
}

/// What the page shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub on: bool,
    pub off: Vec<Part>,
    pub repo: Option<String>,
    pub saved_at: i64,
    pub uploaded_at: i64,
    pub left_out: Vec<LeftOut>,
    pub trouble: Option<Trouble>,
    pub trouble_since: i64,
    pub size: Option<Size>,
    pub decide: Option<Decide>,
    /// Whether the agent's folder is on this PC: without it the agent has no card.
    pub claude: bool,
    pub codex: bool,
    /// There is a backup on this PC, whole or not: Delete copy has something to delete.
    pub copy: bool,
}

/// Makes a repo name the address Git gets.
type Address = Box<dyn Fn(&str) -> String + Send + Sync>;

pub struct Backup {
    roots: Roots,
    data: PathBuf,
    runner: Box<dyn Runner + Send + Sync>,
    may_upload: bool,
    address: Address,
    /// Between the two looks of a click.
    pause: Duration,
    /// Nova's own program, which its hooks run after a restore. `None`: they stay as the backup has them.
    exe: Option<PathBuf>,
    /// The program that installs skills again.
    npx: String,
    /// Has a copy on the disk before what it is a copy of is replaced. Another one only in tests.
    sync: fn(&fs::File) -> io::Result<()>,
    /// More files or bytes than this are not saved. Smaller only in tests.
    most: Size,
    memory: Mutex<Memory>,
    uploading: AtomicBool,
    /// The last state read, for when the file cannot be read.
    state: Mutex<State>,
}

/// What Nova knows of the files on this PC and of the repository. `agent-backup-seen.json`.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
struct Seen {
    /// The Nova that wrote it. Another one may check or convert files in another way: it reads them all again.
    by: String,
    /// The repository is being changed. Still true at the next look: Nova was ended in the middle of it.
    busy: bool,
    /// The newest commit here, and the one GitHub has.
    head: Option<String>,
    uploaded: Option<String>,
    /// The repository that the branch here was begun for: only there may its commits go.
    begun: Option<String>,
    /// Packing went wrong: the next try is after 50 saves, however many small files there are.
    unpacked: bool,
    /// Saves since the small files of the repository became one.
    saves: u32,
    /// The first commit of all, when that repository was empty and nothing followed yet.
    first: Option<String>,
    files: BTreeMap<String, Known>,
    /// Files that a restore of this backup could not write. They are not saved while they are as they were then: the
    /// backup's copies are the ones the user wants.
    held: BTreeMap<String, Held>,
}

/// A file as it was when a restore could not write it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Held {
    /// It was not there: then it does not count as deleted.
    gone: bool,
    size: u64,
    mtime: i64,
    /// The hash of what would be saved. `None`: it could not be read.
    sum: Option<String>,
    /// It could not be read yet, so what it is stands here only after the first look that can.
    #[serde(default)]
    unread: bool,
    /// The copy that the user wants is the one GitHub has.
    #[serde(default)]
    github: bool,
}

/// A file that was listed on this PC. `size` and `mtime` are the ones `sum` or `out` is true for.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Known {
    size: u64,
    mtime: i64,
    /// The hash of what `head` has of it. `None`: not known, so it is read again.
    sum: Option<String>,
    /// It is left out as it is now.
    out: Option<Why>,
}

impl From<Value> for Seen {
    fn from(v: Value) -> Seen {
        let files = v["files"].as_object().into_iter().flatten();
        Seen {
            by: field(&v, "by").unwrap_or_default(),
            busy: field(&v, "busy").unwrap_or(true),
            head: field(&v, "head"),
            uploaded: field(&v, "uploaded"),
            begun: field(&v, "begun"),
            saves: field(&v, "saves").unwrap_or_default(),
            unpacked: field(&v, "unpacked").unwrap_or_default(),
            first: field(&v, "first"),
            // the name says that the file was here, whatever else can be read
            files: files.map(|(rel, k)| (rel.clone(), Known::deserialize(k).unwrap_or_default())).collect(),
            held: v["held"].as_object().into_iter().flatten().filter_map(|(rel, h)| Some((rel.clone(), Held::deserialize(h).ok()?))).collect(),
        }
    }
}

impl Seen {
    /// The repository may hold something else than is noted here: every file is saved again (which makes no commit when
    /// it was right). The names stay: what is gone from this PC still leaves the backup.
    fn doubt(&mut self) {
        for k in self.files.values_mut() {
            *k = Known::default();
        }
    }

    /// The files that a restore could not write wait no more: they are read and saved again as they are here.
    fn let_go(&mut self) {
        for rel in std::mem::take(&mut self.held).into_keys() {
            if let Some(k) = self.files.get_mut(&rel) {
                *k = Known::default();
            }
        }
    }
}

/// What the last look saw.
#[derive(Default)]
struct Memory {
    /// There is a Git that can do it (`store::check_git`).
    git: bool,
    /// Files that were read: size, time and a hash of what would be saved.
    last: HashMap<String, (u64, i64, String)>,
    gone: BTreeSet<String>,
    /// Too much was gone.
    paused: bool,
    /// An upload took too long: the next one that no click asked for is not before this.
    upload_after: Option<Instant>,
    /// How many looks in a row a file or folder could not be read.
    shut: BTreeMap<String, u32>,
}

/// How a look went: why nothing was saved, and for the log how much was.
#[derive(Default)]
struct Look {
    trouble: Option<Trouble>,
    size: Option<Size>,
    put: usize,
    gone: usize,
}

impl From<Fail> for Trouble {
    fn from(f: Fail) -> Trouble {
        match f {
            Fail::NoGit => Trouble::NoGit,
            Fail::OldGit => Trouble::OldGit,
            Fail::Failed | Fail::TooLong => Trouble::SaveFailed,
        }
    }
}

const NOT_HERE: &str = "This Nova does not upload backups: it is a development or test build.";
const NO_REPO: &str = "Choose a repo first.";
const UPLOADING: &str = "The backup is being uploaded. Try again when that is done.";
const BUSY: &str = "Another Nova window is working on the backup. Try again in a minute.";
const DATA: &str = "Nova could not write to its own data folder.";

/// Why a click could not be done, for the page to show.
fn says(t: Trouble) -> String {
    match t {
        Trouble::NoGit => "Git was not found on this PC. The backup needs it.",
        Trouble::OldGit => "Git is too old for the backup. Update Git.",
        Trouble::SaveFailed => "Git could not save the backup. Try again.",
        Trouble::TooBig => "Your setup is too big to back up.",
        Trouble::FilesGone => "Many files are gone. Save anyway, or put them back first.",
        Trouble::NoGh => "GitHub CLI (gh) was not found on this PC. Install it, then try again.",
        Trouble::SignedOut => "GitHub CLI is not signed in. Run gh auth login in a terminal, then try again.",
        Trouble::NotPrivate => "This repo is not private. Memory notes are, so Nova only uses a private repo.",
        Trouble::UploadFailed => "GitHub did not answer, or there is no such repo. Check the connection and try again.",
        Trouble::OtherPc => "Another PC uses this backup now.",
    }
    .into()
}

fn github(state: &str) -> Trouble {
    match state {
        "no_gh" => Trouble::NoGh,
        "signed_out" => Trouble::SignedOut,
        _ => Trouble::UploadFailed,
    }
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

fn held<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether `rel` is in `unreadable`, or in a folder that is.
fn is_shut(unreadable: &[String], rel: &str) -> bool {
    unreadable.iter().any(|u| rel == u || is_under(rel, u))
}

fn is_under(rel: &str, folder: &str) -> bool {
    rel.strip_prefix(folder).is_some_and(|r| r.starts_with('/'))
}

/// The files that were here and are gone, and whether that is too much for a setup that is whole. What a restore could not
/// write does not count.
fn gone(seen: &Seen, listing: &Listing, on: &dyn Fn(&str) -> bool) -> (BTreeSet<String>, bool) {
    let there: HashSet<&str> = listing.files.iter().map(|f| f.rel.as_str()).collect();
    let is_gone = |rel: &str| !there.contains(rel) && !is_shut(&listing.unreadable, rel) && !seen.held.contains_key(rel);
    let gone: BTreeSet<String> = seen.files.keys().filter(|rel| on(rel) && is_gone(rel)).cloned().collect();
    let of = seen.files.keys().filter(|rel| on(rel)).count();
    // a few of a few files are nothing to ask about
    let many = gone.len() >= 5 && gone.len() * 10 > of * 3;
    let no_main = MAIN.iter().all(|m| is_gone(m)) && MAIN.iter().any(|m| gone.contains(*m));
    (gone, many || no_main)
}

/// A file of Nova's own. `None` when it is not there; `Some(Null)` when it is no JSON object.
fn read_own(at: &Path) -> io::Result<Option<Value>> {
    match fs::read(at) {
        Ok(raw) => Ok(Some(serde_json::from_slice(&raw).ok().filter(Value::is_object).unwrap_or_default())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

impl Backup {
    pub fn new(roots: Roots, data: PathBuf, runner: Box<dyn Runner + Send + Sync>, may_upload: bool) -> Backup {
        Backup {
            roots,
            data,
            runner,
            may_upload,
            address: Box::new(|repo| format!("https://github.com/{repo}.git")),
            pause: Duration::ZERO,
            exe: None,
            npx: "npx.cmd".into(),
            sync: fs::File::sync_all,
            most: MOST,
            memory: Mutex::default(),
            uploading: AtomicBool::new(false),
            state: Mutex::default(),
        }
    }

    /// The user's own setup; in sandbox mode the sandbox's.
    pub fn real() -> Backup {
        let data = crate::e2e::app_data_dir();
        // without a home folder there is nothing to save
        let none = data.join("no-home");
        let home = match crate::e2e::sandbox() {
            Some(s) => s.root().to_path_buf(),
            None => std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()).map_or_else(|| none.clone(), PathBuf::from),
        };
        let roots = Roots {
            home,
            claude: crate::claude::home().unwrap_or_else(|| none.clone()),
            codex: crate::codex::home().unwrap_or(none),
        };
        let may_upload = !cfg!(debug_assertions) && !crate::e2e::active();
        let sandbox = crate::e2e::sandbox();
        // a development build on the user's own folders would point the installed Nova's hooks at itself
        let exe = std::env::current_exe().ok().filter(|_| !cfg!(debug_assertions) || sandbox.is_some());
        let mut b = Backup::new(roots, data, Box::new(store::Programs), may_upload);
        if let Some(s) = sandbox {
            // a test's stand-in, or nothing: the real one writes to the user's home folder
            b.npx = s.root().join("ai").join("npx.cmd").to_string_lossy().into_owned();
        }
        Backup { pause: Duration::from_secs(1), exe, ..b }
    }

    /// The state as it is on the disk: another Nova may have changed it. `s` is the lock's. False when the file is damaged.
    fn load(&self, s: &mut State) -> io::Result<bool> {
        *s = match read_own(&self.data.join(STATE))? {
            None => State::default(),
            Some(Value::Null) => {
                tracing::warn!(area = "backup", known = !s.pc.is_empty(), "the backup's state cannot be read");
                return Ok(false); // what it was last; after a start that is a new one
            }
            Some(v) => v.into(),
        };
        Ok(true)
    }

    /// Changes the state. The only way it is written; never held for longer than that, so a switch works during an
    /// upload.
    fn update(&self, change: impl FnOnce(&mut State)) -> Result<State, String> {
        let mut s = held(&self.state);
        let whole = self.load(&mut s).map_err(|_| DATA)?;
        let was = s.clone();
        if s.pc.is_empty() {
            let mut id = [0; 16];
            getrandom::fill(&mut id).map_err(|_| DATA)?;
            s.pc = hex(&id);
        }
        change(&mut s);
        if *s != was || !whole {
            self.keep(STATE, &*s).map_err(|_| DATA)?;
        }
        Ok(s.clone())
    }

    fn keep(&self, name: &str, what: &impl Serialize) -> io::Result<()> {
        fs::create_dir_all(&self.data)?;
        write_atomic(&self.data.join(name), &serde_json::to_vec_pretty(what)?)
    }

    fn seen(&self) -> Result<Seen, Fail> {
        let mut seen: Seen = read_own(&self.data.join(SEEN))?.map(Seen::from).unwrap_or_default();
        let there = Repo::is_there(&self.data.join(DIR));
        if !there {
            seen = Seen { files: seen.files, held: seen.held, by: seen.by, busy: true, ..Seen::default() };
        }
        if !there || seen.busy || seen.by != env!("CARGO_PKG_VERSION") {
            seen.doubt();
        }
        seen.by = env!("CARGO_PKG_VERSION").into();
        Ok(seen)
    }

    /// Notes that the repository is about to change; `work` changes it and `seen`, and that is noted when it is done.
    fn change<T>(&self, seen: &mut Seen, work: impl FnOnce(&Repo, &mut Seen) -> Result<T, Fail>) -> Result<T, Fail> {
        let repo = self.repo()?;
        self.keep(SEEN, &Seen { busy: true, ..seen.clone() })?;
        let done = work(&repo, seen)?;
        seen.head = repo.head()?;
        seen.busy = false;
        seen.saves += 1;
        self.keep(SEEN, seen)?;
        if seen.saves >= 50 || (!seen.unpacked && repo.loose() >= LOOSE) {
            let packed = repo.pack();
            if packed.is_err() {
                tracing::warn!(area = "backup", "the backup's small files could not be packed");
            }
            (seen.saves, seen.unpacked) = (0, packed.is_err());
            self.keep(SEEN, seen)?;
        }
        Ok(done)
    }

    fn repo(&self) -> Result<Repo<'_>, Fail> {
        Repo::open(&*self.runner, self.data.join(DIR))
    }

    /// Only one Nova works on the backup at a time. `None`: another one does. Windows lets go of it when Nova ends.
    fn lock(&self) -> Result<Option<fs::File>, String> {
        fs::create_dir_all(&self.data).map_err(|_| DATA)?;
        let f = fs::File::options().create(true).truncate(false).write(true).open(self.data.join(LOCK)).map_err(|_| DATA)?;
        match f.try_lock() {
            Ok(()) => Ok(Some(f)),
            Err(fs::TryLockError::WouldBlock) => Ok(None),
            Err(fs::TryLockError::Error(_)) => Err(DATA.into()),
        }
    }

    /// For a click: waits for a look that is under way, but not for an upload, which may take half an hour.
    fn wait(&self) -> Result<(MutexGuard<'_, Memory>, fs::File), String> {
        let memory = loop {
            match self.memory.try_lock() {
                Ok(m) => break m,
                Err(TryLockError::Poisoned(p)) => break p.into_inner(),
                Err(TryLockError::WouldBlock) if self.uploading.load(SeqCst) => return Err(UPLOADING.into()),
                Err(TryLockError::WouldBlock) => thread::sleep(Duration::from_millis(50)),
            }
        };
        for _ in 0..100 {
            if let Some(lock) = self.lock()? {
                return Ok((memory, lock));
            }
            thread::sleep(Duration::from_millis(100));
        }
        Err(BUSY.into())
    }

}

/// What the page asks for.
impl Backup {
    /// What the page shows. Runs nothing, and does not wait for a save.
    pub fn look(&self) -> Status {
        let s = {
            let mut s = held(&self.state);
            let _ = self.load(&mut s); // not readable now: what it was last
            s.clone()
        };
        // a skill that is a link has no part of its own: what would be in it has
        let part = |rel: &str| files::part_of(rel).or_else(|| files::part_of(&format!("{rel}/x")));
        let shown = |l: &LeftOut| part(&l.rel).is_none_or(|p| !s.off.contains(&p));
        Status {
            on: s.on,
            repo: s.repo,
            saved_at: s.saved_at,
            uploaded_at: s.uploaded_at,
            left_out: if s.on { s.left_out.into_iter().filter(shown).collect() } else { Vec::new() },
            trouble: s.trouble.filter(|_| s.on),
            trouble_since: if s.on { s.trouble_since } else { 0 },
            size: s.size,
            decide: s.decide,
            off: s.off,
            claude: self.roots.claude.is_dir(),
            codex: self.roots.codex.is_dir(),
            copy: self.data.join(DIR).is_dir(),
        }
    }

    /// Turns one part, or the whole backup (`None`), on or off. The next look goes by it.
    pub fn set(&self, part: Option<Part>, on: bool) -> Result<Status, String> {
        self.update(|s| match part {
            None => s.on = on,
            Some(p) => {
                s.off.retain(|o| *o != p);
                if !on {
                    s.off.push(p);
                }
            }
        })?;
        Ok(self.look())
    }

    /// Saves now. `anyway`: also when many files are gone, if that is still what is wrong: the page asked about it. Else
    /// it is only another try.
    pub fn save_now(&self, anyway: bool) -> Result<Status, String> {
        let (mut memory, _lock) = self.wait()?;
        let asked = anyway && self.update(|_| {})?.trouble == Some(Trouble::FilesGone);
        self.work(&mut memory, 2, asked)?;
        Ok(self.look())
    }

    /// Uploads to a private repository on GitHub from now on: `repo`, or one that Nova makes. When that holds the
    /// backup of another PC or of the script, only `decide` is set. The repository that was connected before stays as it
    /// is, and nothing of it goes to the new one (`begin`).
    pub fn connect(&self, repo: Option<&str>) -> Result<Status, String> {
        if !self.may_upload {
            return Err(NOT_HERE.into());
        }
        let (mut memory, _lock) = self.wait()?;
        let state = self.update(|_| {})?;
        // without Git nothing is made on GitHub
        self.check_git(&mut memory).map_err(|f| says(f.into()))?;
        self.repo().map_err(|f| says(f.into()))?;
        let run = &*self.runner;
        let said = match repo {
            None => store::new_repo(run),
            Some(name) => {
                let spec = clone::parse_spec(name).filter(|s| s.host.is_none());
                store::ask_github(run, &spec.ok_or("This is not a repo on GitHub. Its name looks like owner/name.")?)
            }
        };
        let info = said.map_err(|state| says(github(state)))?;
        let (branch, theirs) = self.theirs(&info).map_err(says)?;
        let decide = match &theirs {
            None => None,
            Some((_, Holds::Nothing)) => {
                return Err("This repo has other files and no backup. Pick an empty one, or let Nova make a new one.".into());
            }
            Some((_, Holds::Script)) => Some(Decide::Script),
            Some((_, Holds::Pc(id))) => (*id != state.pc).then_some(Decide::OtherPc),
        };
        let commit = theirs.as_ref().map(|(commit, _)| commit.as_str());
        let begun = self.seen().map_err(|f| says(f.into()))?.begun;
        if decide.is_none() && (commit.is_none() || begun.as_ref() != Some(&info.name)) {
            self.first(&state, commit, &info.name)?;
        } else if state.repo.as_ref().is_some_and(|r| *r != info.name) {
            self.let_go()?;
        }
        // whatever was uploaded so far, this repository has to be asked
        self.not_uploaded()?;
        self.update(|s| {
            if s.repo.as_ref() != Some(&info.name) {
                s.uploaded_at = 0;
            }
            s.repo = Some(info.name);
            s.branch = branch;
            s.decide = decide;
            s.trouble = None;
        })?;
        self.work(&mut memory, 2, false)?;
        Ok(self.look())
    }

    /// The user's repositories to pick one from: only those `connect` takes for private.
    pub fn repos(&self) -> Result<Vec<RepoItem>, String> {
        if !self.may_upload {
            return Err(NOT_HERE.into());
        }
        store::private_repos(&*self.runner).map_err(|state| says(github(state)))
    }

    /// The connected backup becomes this PC's: it goes on from what GitHub has, with this PC's files, and is uploaded.
    pub fn use_this_pc(&self) -> Result<Status, String> {
        if !self.may_upload {
            return Err(NOT_HERE.into());
        }
        let (mut memory, _lock) = self.wait()?;
        let state = self.update(|_| {})?;
        let info = self.ask(state.repo.as_deref().ok_or(NO_REPO)?).map_err(says)?;
        let (branch, theirs) = self.theirs(&info).map_err(says)?;
        // the click says that this PC's files are the ones that count: none waits any more
        match theirs {
            Some((_, Holds::Nothing)) => return Err("There is no backup in this repo any more. Choose a repo again.".into()),
            None if state.decide.is_some() => {
                self.first(&state, None, &info.name)?;
                self.own(&mut memory, info, branch)?;
            }
            Some((commit, holds)) if state.decide.is_some() || holds != Holds::Pc(state.pc.clone()) => {
                self.first(&state, Some(&commit), &info.name)?;
                self.own(&mut memory, info, branch)?;
            }
            _ => {
                self.let_go()?;
                self.own(&mut memory, info, branch)?;
            }
        }
        Ok(self.look())
    }

    /// Deletes what was saved on this PC, while the backup is off. The user's own files, the connected repository and
    /// whose backup it is stay as they are.
    pub fn delete_copy(&self) -> Result<Status, String> {
        let (mut memory, _lock) = self.wait()?;
        if self.update(|_| {})?.on {
            return Err("Switch the backup off first.".into());
        }
        let gone = |r: io::Result<()>| match r {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err("Nova could not delete the copy. Close the programs that use it, then try again."),
            _ => Ok(()),
        };
        let at = |name: &str| self.data.join(name);
        // without this one it is no repository, also when not all of it can be deleted
        gone(fs::remove_file(at(DIR).join(".git").join("HEAD")))?;
        gone(fs::remove_dir_all(at(DIR)))?;
        gone(fs::remove_dir_all(at(restore::OUT)))?;
        gone(fs::remove_file(at(SEEN)))?;
        // what a Nova that was ended in the middle of a write left (replace.rs)
        for e in fs::read_dir(&self.data).into_iter().flatten().flatten() {
            if e.file_name().to_string_lossy().starts_with(&format!(".{SEEN}.nova-replace-")) {
                gone(fs::remove_file(e.path()))?;
            }
        }
        *memory = Memory::default();
        self.update(|s| {
            (s.saved_at, s.trouble, s.trouble_since, s.size) = (0, None, 0, None);
            s.left_out.clear();
        })?;
        tracing::info!(area = "backup", "the copy on this PC was deleted");
        Ok(self.look())
    }

    /// Where a file that is left out is on this PC, for Show file. The page only names it: the name must be one that
    /// the last look left out, and its place comes from the folders, never from the page.
    pub fn place(&self, rel: &str) -> Result<PathBuf, String> {
        let why = self.look().left_out.into_iter().find(|l| l.rel == rel).map(|l| l.why).ok_or("This file is not left out any more.")?;
        let at = self.left(rel, why).path;
        if rel.split('/').any(|n| n == "..") || fs::symlink_metadata(&at).is_err() {
            return Err("This file is not there any more.".into());
        }
        Ok(at)
    }
}

/// Saving, and GitHub.
impl Backup {
    /// The connected backup is this PC's from now on.
    fn own(&self, memory: &mut Memory, info: OnGithub, branch: String) -> Result<(), String> {
        self.not_uploaded()?;
        self.update(|s| {
            s.repo = Some(info.name);
            s.branch = branch;
            s.decide = None;
            s.trouble = None;
        })?;
        self.work(memory, 2, false)
    }

    /// One look for changes, and an upload when there is something to upload. Nothing when one is under way.
    pub fn tick(&self) -> Result<(), String> {
        let mut memory = match self.memory.try_lock() {
            Ok(m) => m,
            Err(TryLockError::Poisoned(p)) => p.into_inner(),
            Err(TryLockError::WouldBlock) => return Ok(()),
        };
        match self.lock()? {
            Some(_lock) => self.work(&mut memory, 1, false),
            None => Ok(()),
        }
    }

    fn work(&self, memory: &mut Memory, looks: usize, anyway: bool) -> Result<(), String> {
        let started = Instant::now();
        let state = self.update(|_| {})?;
        if !state.on {
            return Ok(());
        }
        let (mut last, mut put, mut gone) = (Look::default(), 0, 0);
        for i in 0..looks {
            if i > 0 {
                thread::sleep(self.pause);
            }
            last = self.save(memory, &state, anyway).unwrap_or_else(|f| Look { trouble: Some(f.into()), ..Look::default() });
            (put, gone) = (put + last.put, gone + last.gone);
        }
        // two looks: a click, which does not wait for another try
        let (uploaded, not) = match self.upload(memory, looks > 1) {
            Ok(done) => (done, None),
            Err(t) => (false, Some(t)),
        };
        let trouble = last.trouble.or(not);
        let now = self.update(|s| {
            s.trouble = trouble;
            s.trouble_since = match s.trouble_since {
                _ if trouble.is_none() => 0,
                0 => now_ms(),
                since => since,
            };
            s.size = last.size;
            if uploaded {
                s.uploaded_at = now_ms();
            }
        })?;
        if put + gone > 0 || uploaded || trouble != state.trouble {
            let (left_out, ms) = (now.left_out.len(), started.elapsed().as_millis() as u64);
            let trouble = trouble.map_or_else(|| "none".into(), |t| format!("{t:?}"));
            tracing::info!(area = "backup", put, gone, left_out, uploaded, trouble = trouble.as_str(), ms, "agent setup looked at");
        }
        Ok(())
    }

    fn check_git(&self, memory: &mut Memory) -> Result<(), Fail> {
        if !memory.git {
            store::check_git(&*self.runner)?;
            memory.git = true;
        }
        Ok(())
    }

    /// How big the backup would be, when that is more than a restore takes. A file that is too big by itself is left out.
    /// One whose part is off counts by what was seen of it last: it is in the backup.
    fn too_big(&self, listing: &Listing, seen: &Seen, off: &[Part]) -> Option<Size> {
        let is_off = |rel: &str| files::part_of(rel).is_some_and(|p| off.contains(&p));
        let here = listing.files.iter().map(|f| f.size);
        let there = seen.files.iter().filter(|(rel, _)| is_off(rel)).map(|(_, k)| k.size);
        let mut size = Size { files: 0, bytes: 0 };
        for bytes in here.chain(there).filter(|bytes| *bytes <= files::MAX) {
            size.files += 1;
            size.bytes += bytes;
        }
        (size.files > self.most.files || size.bytes > self.most.bytes).then_some(size)
    }

    fn save(&self, memory: &mut Memory, state: &State, anyway: bool) -> Result<Look, Fail> {
        let on = |rel: &str| files::part_of(rel).is_some_and(|p| !state.off.contains(&p));
        let listing = files::list(&self.roots, &state.off);
        let loaded = self.seen()?;
        let mut seen = loaded.clone();
        let size = self.too_big(&listing, &seen, &state.off);
        if size.is_some() {
            return Ok(Look { trouble: Some(Trouble::TooBig), size, ..Look::default() });
        }

        // what a restore could not write waits until it is another one than it was then
        let there: HashMap<&str, &Found> = listing.files.iter().map(|f| (f.rel.as_str(), f)).collect();
        for (rel, h) in seen.held.iter_mut().filter(|(rel, h)| h.unread && on(rel)) {
            *h = self.held_as(rel, there.get(rel.as_str()).copied(), is_shut(&listing.unreadable, rel), h.github);
        }
        seen.held.retain(|rel, h| {
            !on(rel) || is_shut(&listing.unreadable, rel) || there.get(rel.as_str()).map_or(h.gone, |f| self.is_held(h, f))
        });
        let held: BTreeSet<String> = seen.held.keys().cloned().collect();

        // what is gone
        let (gone, many) = gone(&seen, &listing, &on);
        let twice: Vec<String> = gone.intersection(&memory.gone).cloned().collect();
        memory.gone = gone;
        let before = std::mem::replace(&mut memory.paused, many && !anyway);
        if memory.paused {
            // for one look it may be a program that writes its files anew
            let trouble = (before || state.trouble == Some(Trouble::FilesGone)).then_some(Trouble::FilesGone);
            return Ok(Look { trouble, ..Look::default() });
        }

        // what is new or changed
        let is_settled = |seen: &Seen, f: &Found| {
            seen.files.get(&f.rel).is_some_and(|k| (k.size, k.mtime) == (f.size, f.mtime) && (k.sum.is_some() || k.out.is_some()))
        };
        // without Git it would all be read again in five minutes, for nothing
        if listing.files.iter().any(|f| !held.contains(&f.rel) && !is_settled(&seen, f)) {
            self.check_git(memory)?;
        }
        let mut shut = Vec::new();
        let mut put: Vec<(String, Vec<u8>)> = Vec::new();
        let mut settled: Vec<(String, Known)> = Vec::new();
        let (mut last, mut bytes_put) = (HashMap::new(), 0);
        for f in listing.files.iter().filter(|f| !held.contains(&f.rel)) {
            if is_settled(&seen, f) {
                continue;
            }
            let known = seen.files.get(&f.rel);
            let before = memory.last.remove(&f.rel);
            if bytes_put > AT_ONCE {
                last.extend(before.map(|b| (f.rel.clone(), b)));
                continue;
            }
            let (says, bytes, out) = match files::clean(&self.roots, f) {
                Clean::Out(Why::Unreadable) => {
                    shut.push(f.rel.clone());
                    continue;
                }
                Clean::Out(why) => (format!("{why:?}"), None, Some(why)),
                Clean::Keep(bytes) => (hex(&Sha256::digest(&bytes)), Some(bytes), None),
            };
            let had = known.and_then(|k| k.sum.clone());
            let same = had.as_deref() == Some(says.as_str());
            let now = (f.size, f.mtime, says.clone());
            let twice = before.as_ref() == Some(&now);
            last.insert(f.rel.clone(), now); // also when it is saved now: that may fail
            if !same && !twice {
                continue;
            }
            let sum = if bytes.is_some() { Some(says) } else { had };
            settled.push((f.rel.clone(), Known { size: f.size, mtime: f.mtime, sum, out }));
            if let Some(bytes) = bytes.filter(|_| !same) {
                bytes_put += bytes.len();
                put.push((f.rel.clone(), bytes));
            }
        }
        memory.last = last;

        // what could not be read. A folder counts only when something is saved from it: an agent may not be installed
        let from = |folder: &str| seen.files.keys().any(|rel| is_under(rel, folder));
        shut.extend(listing.unreadable.iter().filter(|u| files::part_of(u).is_some() || from(u)).cloned());
        memory.shut = shut.into_iter().map(|rel| (memory.shut.get(&rel).map_or(1, |n| n + 1), rel)).map(|(n, rel)| (rel, n)).collect();

        let look = Look { trouble: None, size: None, put: put.len(), gone: twice.len() };
        let note = |seen: &mut Seen| {
            for rel in &twice {
                seen.files.remove(rel);
            }
            seen.files.extend(settled);
        };
        let mut committed = false;
        if put.is_empty() && twice.is_empty() {
            note(&mut seen);
            if seen != loaded {
                self.keep(SEEN, &seen)?;
            }
        } else {
            committed = self.change(&mut seen, |repo, seen| {
                let made = repo.save(&state.pc, &put, &twice)?;
                note(seen);
                Ok(made.is_some())
            })?;
        }

        let mut left_out: Vec<LeftOut> = held.iter().map(|rel| self.left(rel, Why::NotRestored)).collect();
        for (rel, k) in &seen.files {
            left_out.extend(k.out.filter(|_| there.contains_key(rel.as_str())).map(|why| self.left(rel, why)));
        }
        left_out.extend(listing.links.iter().map(|rel| self.left(rel, Why::Link)));
        let lasting = memory.shut.iter().filter(|(_, n)| **n >= LASTS);
        left_out.extend(lasting.map(|(rel, _)| self.left(rel, Why::Unreadable)));
        left_out.sort_by(|a, b| a.rel.cmp(&b.rel));
        left_out.dedup_by(|a, b| a.rel == b.rel);
        self.update(|s| {
            s.left_out = left_out;
            if committed {
                s.saved_at = now_ms();
            }
        })
        .map_err(|_| Fail::Failed)?;
        Ok(look)
    }

    /// A file that a restore could not write, as it is now. `shut`: it could not be looked at.
    fn held_as(&self, rel: &str, f: Option<&Found>, shut: bool, github: bool) -> Held {
        let sum = match f.map(|_| files::live(&self.roots, rel)) {
            Some(Some(Clean::Keep(bytes))) => Ok(Some(hex(&Sha256::digest(&bytes)))),
            Some(None | Some(Clean::Out(Why::Unreadable))) => Err(()),
            None if shut => Err(()),
            _ => Ok(None),
        };
        let (size, mtime) = f.map_or((0, 0), |f| (f.size, f.mtime));
        Held { gone: f.is_none() && !shut, size, mtime, unread: sum.is_err(), sum: sum.unwrap_or_default(), github }
    }

    /// Whether a file is as it was when a restore could not write it. A new time alone is no change.
    fn is_held(&self, h: &Held, f: &Found) -> bool {
        !h.gone && ((h.size, h.mtime) == (f.size, f.mtime) || (h.sum.is_some() && h.sum == self.sum(&f.rel)))
    }

    /// The hash of what would be saved of a file now.
    fn sum(&self, rel: &str) -> Option<String> {
        match files::live(&self.roots, rel) {
            Some(Clean::Keep(bytes)) => Some(hex(&Sha256::digest(&bytes))),
            _ => None,
        }
    }

    fn left(&self, rel: &str, why: Why) -> LeftOut {
        let (top, rest) = rel.split_once('/').unwrap_or((rel, ""));
        let root = match top {
            _ if rel == files::MCP_REL => files::claude_json(&self.roots),
            ".claude" => self.roots.claude.clone(),
            ".codex" => self.roots.codex.clone(),
            _ => self.roots.home.join(top),
        };
        let rest = if rel == files::MCP_REL { "" } else { rest };
        let path = rest.split('/').filter(|n| !n.is_empty()).fold(root, |p, n| p.join(n));
        LeftOut { rel: rel.into(), why, path }
    }

    /// What GitHub says about the connected repository, which must be private.
    fn ask(&self, repo: &str) -> Result<OnGithub, Trouble> {
        let spec: Spec = clone::parse_spec(repo).filter(|s| s.host.is_none()).ok_or(Trouble::UploadFailed)?;
        store::ask_github(&*self.runner, &spec).map_err(github)
    }

    /// The branch of a repository, and its newest commit with whose backup it holds (`None`: it is empty). Refuses a
    /// repository that is not private.
    fn theirs(&self, info: &OnGithub) -> Result<(String, Option<(String, Holds)>), Trouble> {
        if !info.is_private() {
            return Err(Trouble::NotPrivate);
        }
        if info.branch().is_empty() {
            return Ok(("main".into(), None));
        }
        let out = |f: Fail| if f == Fail::NoGit { Trouble::NoGit } else { Trouble::UploadFailed };
        let repo = self.repo()?;
        let commit = repo.fetch(&(self.address)(&info.name), info.branch()).map_err(out)?;
        let holds = repo.holds(&commit)?;
        Ok((info.branch().into(), Some((commit, holds))))
    }

    /// Goes on in the repository `name`, from its newest commit `theirs` (`None`: it is empty). What was saved here so far
    /// was never meant for it, so it gets one new commit: the files that are here now, of the parts that are on, each
    /// checked for keys now. GitHub's copy of anything else stays. `click`: the user chose this PC's files, so none waits
    /// any more. False when there is nothing to upload; then, and when it fails, all is as it was.
    fn begin(&self, state: &State, theirs: Option<&str>, name: &str, click: bool) -> Result<bool, Trouble> {
        let on = |rel: &str| files::part_of(rel).is_some_and(|p| !state.off.contains(&p));
        let listing = files::list(&self.roots, &state.off);
        let was = self.seen()?;
        if self.too_big(&listing, &was, &state.off).is_some() {
            return Err(Trouble::TooBig);
        }
        let mut new = was.clone();
        // without a copy on GitHub there is nothing that they could wait for
        if click || theirs.is_none() {
            new.let_go();
        }
        if gone(&new, &listing, &on).1 {
            return Err(Trouble::FilesGone); // the user is asked about that first
        }
        let mut known: BTreeMap<String, Known> = BTreeMap::new();
        // a Nova that is ended in the middle of it does not know whose commits are here: then it begins again
        let mut seen = Seen { begun: None, ..was.clone() };
        let begun = self.change(&mut seen, |repo, seen| {
            let mut put = listing.files.iter().filter(|f| !new.held.contains_key(&f.rel)).filter_map(|f| {
                let (sum, out, bytes) = match files::clean(&self.roots, f) {
                    Clean::Keep(bytes) => (Some(hex(&Sha256::digest(&bytes))), None, Some(bytes)),
                    Clean::Out(Why::Unreadable) => (None, None, None),
                    Clean::Out(why) => (None, Some(why), None),
                };
                known.insert(f.rel.clone(), Known { size: f.size, mtime: f.mtime, sum, out });
                Some((f.rel.clone(), bytes?))
            });
            if !repo.begin(theirs, &state.pc, &mut put)? {
                *seen = was.clone();
                return Ok(false);
            }
            *seen = new;
            // names that are not here count only while the new commit has them
            let head = repo.head()?.ok_or(Fail::Failed)?;
            let there: HashSet<String> = repo.contents(&head)?.into_iter().map(|(rel, _)| rel).collect();
            seen.files.retain(|rel, _| there.contains(rel) || is_shut(&listing.unreadable, rel));
            seen.files.values_mut().for_each(|k| *k = Known::default());
            seen.files.append(&mut known);
            (seen.begun, seen.uploaded) = (Some(name.into()), None);
            seen.first = theirs.is_none().then_some(head);
            Ok(true)
        });
        if begun.is_err() && self.repo().and_then(|r| r.head()).is_ok_and(|head| head == was.head) {
            self.keep(SEEN, &Seen { busy: true, ..was }).map_err(|_| Trouble::SaveFailed)?;
        }
        let begun = begun?;
        if begun {
            self.update(|s| s.saved_at = now_ms()).map_err(|_| Trouble::SaveFailed)?;
        }
        Ok(begun)
    }

    /// `begin` for a click. Without any file here it is refused when there is a backup to lose sight of.
    fn first(&self, state: &State, theirs: Option<&str>, name: &str) -> Result<(), String> {
        if self.begin(state, theirs, name, true).map_err(says)? || self.seen().map_err(|f| says(f.into()))?.head.is_none() {
            return Ok(());
        }
        Err("Nothing that is switched on is on this PC now, so there is nothing to upload.".into())
    }

    fn let_go(&self) -> Result<(), String> {
        let mut seen = self.seen().map_err(|f| says(f.into()))?;
        seen.let_go();
        self.keep(SEEN, &seen).map_err(|_| DATA.into())
    }

    fn not_uploaded(&self) -> Result<(), String> {
        let mut seen = self.seen().map_err(|f| says(f.into()))?;
        seen.uploaded = None;
        self.keep(SEEN, &seen).map_err(|_| DATA.into())
    }

    /// GitHub has commits that are not here, of this PC's own backup: goes on from both.
    fn merge(&self, commit: &str, state: &State) -> Result<(), Fail> {
        let mut seen = self.seen()?;
        let is_off = |rel: &str| files::part_of(rel).is_some_and(|p| state.off.contains(&p));
        self.change(&mut seen, |repo, seen| {
            // what a restore could not write is not this PC's own: the user wants the backup's copy
            let held = &seen.held;
            let listed = |rel: &str| seen.files.contains_key(rel) && !held.contains_key(rel);
            let is_theirs = |rel: &str| held.get(rel).is_some_and(|h| h.github);
            repo.merge(commit, &state.pc, &listed, &is_theirs, &is_off)?;
            // of these the repository may have other copies now: read again once the part is on, or the file changes
            for (_, k) in seen.files.iter_mut().filter(|(rel, _)| is_off(rel) || held.contains_key(*rel)) {
                *k = Known::default();
            }
            Ok(())
        })
    }

    /// Uploads what GitHub does not have yet. True when it did. `click`: at once, else not for an hour after an upload that
    /// took too long.
    fn upload(&self, memory: &mut Memory, click: bool) -> Result<bool, Trouble> {
        let done = self.send(memory, click);
        self.uploading.store(false, SeqCst);
        done
    }

    fn send(&self, memory: &mut Memory, click: bool) -> Result<bool, Trouble> {
        let mut seen = self.seen()?;
        // as it is now: the user may have turned it off during the save
        let state = self.update(|_| {}).map_err(|_| Trouble::SaveFailed)?;
        let Some(repo) = state.repo.as_deref().filter(|_| self.may_upload && state.on && state.decide.is_none()) else {
            return Ok(false);
        };
        if seen.head.is_none() || seen.head == seen.uploaded {
            return Ok(false);
        }
        if !click && memory.upload_after.is_some_and(|at| Instant::now() < at) {
            return Err(Trouble::UploadFailed);
        }
        memory.upload_after = None;
        self.uploading.store(true, SeqCst);
        let info = self.ask(repo)?;
        let (branch, theirs) = self.theirs(&info)?;
        let git = self.repo()?;
        // Commits that were not made for this repository never go there. An empty one gets a single first commit, also when
        let commit = theirs.as_ref().map(|(commit, _)| commit.as_str());
        // it was emptied since. The same when a part was turned off before its last changes got there.
        let is_off = |rel: &str| files::part_of(rel).is_some_and(|p| state.off.contains(&p));
        let is_new = seen.begun.as_deref() != Some(repo)
            || (commit.is_none() && seen.first != seen.head)
            || (!state.off.is_empty() && seen.head.as_ref().is_some_and(|head| git.sends(commit, head, &is_off)));
        // A commit of another PC that this one goes on from was taken over by the user's click. Any other means that the
        // other PC did the same since.
        let ours = theirs.as_ref().is_none_or(|(_, holds)| *holds == Holds::Pc(state.pc.clone()));
        let goes_on = match (commit, &seen.head) {
            (Some(commit), Some(head)) if !is_new => git.is_ancestor(commit, head)?,
            _ => false,
        };
        if !goes_on {
            if !ours {
                return Err(Trouble::OtherPc);
            }
            match commit {
                _ if is_new => {
                    if !self.begin(&state, commit, repo, false)? {
                        return Ok(false);
                    }
                }
                Some(commit) => self.merge(commit, &state)?,
                None => {}
            }
            seen = self.seen()?;
        }
        let head = seen.head.clone().ok_or(Trouble::SaveFailed)?;
        git.push(&(self.address)(&info.name), &branch, &head).map_err(|f| {
            if f == Fail::TooLong {
                memory.upload_after = Some(Instant::now() + AFTER_LONG);
            }
            Trouble::UploadFailed
        })?;
        seen.uploaded = Some(head);
        seen.begun = Some(info.name.clone());
        self.keep(SEEN, &seen).map_err(|_| Trouble::SaveFailed)?;
        self.update(|s| {
            s.repo = Some(info.name);
            s.branch = branch;
        })
        .map_err(|_| Trouble::SaveFailed)?;
        Ok(true)
    }
}

/// Looks for changes for as long as Nova runs, on a thread of its own. Never in sandbox mode.
pub fn start(backup: &Arc<Backup>) {
    if crate::e2e::active() {
        return;
    }
    let backup = backup.clone();
    thread::spawn(move || {
        thread::sleep(FIRST_LOOK);
        loop {
            if backup.tick().is_err() {
                tracing::warn!(area = "backup", "no look at the agent setup: Nova's data folder cannot be used");
            }
            thread::sleep(EVERY);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::Out;
    use tempfile::TempDir;

    /// GitHub: bare repositories in a folder. `gh` is played here, `git` is the real one.
    #[derive(Default)]
    pub(super) struct Hub {
        pub(super) dir: PathBuf,
        /// What GitHub says about who sees the repositories.
        visibility: Mutex<&'static str>,
        pub(super) offline: AtomicBool,
        no_git: AtomicBool,
        /// Git calls with this word get no time.
        hurry: Mutex<&'static str>,
        /// What `gh` says when it does not work.
        gh: Mutex<Option<Out>>,
        /// What `git --version` says; empty: the truth.
        git: Mutex<&'static str>,
        /// An upload takes a while.
        slow: AtomicBool,
        calls: Mutex<Vec<String>>,
    }

    impl Hub {
        fn show(&self, visibility: &'static str) {
            *self.visibility.lock().unwrap() = visibility;
        }
        /// The user's own Git config.
        fn config(&self) -> PathBuf {
            self.dir.with_file_name("gitconfig")
        }
        /// Somebody else changes a repository. No body: deletes the file.
        pub(super) fn edit(&self, name: &str, files: &[(&str, Option<&str>)]) {
            let work = tempfile::tempdir().unwrap();
            let (at, bare) = (work.path(), self.repo(name));
            git(at, &["clone", "-q", bare.to_str().unwrap(), "."]);
            for (rel, body) in files {
                let f = at.join(rel);
                match body {
                    Some(body) => {
                        fs::create_dir_all(f.parent().unwrap()).unwrap();
                        fs::write(f, body).unwrap();
                    }
                    None => fs::remove_file(f).unwrap(),
                }
            }
            git(at, &["add", "-A"]);
            git(at, &["commit", "-q", "-m", "by somebody else"]);
            git(at, &["push", "-q"]);
        }
        pub(super) fn repo(&self, name: &str) -> PathBuf {
            self.dir.join(name)
        }
        pub(super) fn make(&self, name: &str, branch: &str) -> PathBuf {
            let at = self.repo(name);
            fs::create_dir_all(&at).unwrap();
            git(&at, &["init", "-q", "--bare", "-b", branch]);
            // GitHub does not run the user's hooks
            git(&at, &["config", "core.hooksPath", at.join("hooks").to_str().unwrap()]);
            at
        }
        pub(super) fn calls(&self) -> Vec<String> {
            std::mem::take(&mut *self.calls.lock().unwrap())
        }
        fn gh(&self, args: &[String]) -> Out {
            let ok = |stdout: String| Out { code: Some(0), stdout, stderr: String::new() };
            let no = |stderr: &str| Out { code: Some(1), stdout: String::new(), stderr: stderr.into() };
            if let Some(out) = self.gh.lock().unwrap().clone() {
                return out;
            }
            if self.offline.load(SeqCst) {
                return no("error connecting to api.github.com");
            }
            match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
                ["api", "user", "--jq", ".login"] => ok("me\n".into()),
                ["repo", "create", name, "--private"] => {
                    self.make(name, "main");
                    ok(format!("https://github.com/{name}\n"))
                }
                ["repo", "list", ..] => ok(serde_json::json!([
                    {"nameWithOwner": "me/old", "isPrivate": true, "visibility": "PRIVATE", "pushedAt": "2026-01-02T03:04:05Z"},
                    {"nameWithOwner": "me/ours", "isPrivate": true, "visibility": "INTERNAL", "pushedAt": "2026-01-02T03:04:05Z"},
                    {"nameWithOwner": "me/open", "isPrivate": false, "visibility": "PUBLIC", "pushedAt": "2026-01-02T03:04:05Z"},
                    {"nameWithOwner": "me/odd", "isPrivate": true},
                    {"nameWithOwner": "me/new", "isPrivate": true, "visibility": "PRIVATE", "pushedAt": "2026-05-02T03:04:05Z"},
                ]).to_string()),
                ["repo", "view", name, ..] => {
                    let name = name.strip_prefix("github.com/").expect("the host is named");
                    let at = self.repo(name);
                    if !at.is_dir() {
                        return no("GraphQL: Could not resolve to a Repository with the name");
                    }
                    let empty = git(&at, &["for-each-ref", "refs/heads"]).is_empty();
                    let branch = if empty { String::new() } else { git(&at, &["symbolic-ref", "--short", "HEAD"]) };
                    let visibility = *self.visibility.lock().unwrap();
                    let mut said = serde_json::json!({"nameWithOwner": name, "isPrivate": visibility != "PUBLIC", "defaultBranchRef": {"name": branch}});
                    if !visibility.is_empty() {
                        said["visibility"] = visibility.into();
                    }
                    ok(said.to_string())
                }
                other => panic!("unexpected: gh {other:?}"),
            }
        }
    }

    impl Runner for Arc<Hub> {
        fn run(&self, program: &str, args: &[String], cwd: Option<&str>, timeout_ms: u64) -> Out {
            self.calls.lock().unwrap().push(format!("{program} {}", args.join(" ")));
            if program == "gh" {
                return self.gh(args);
            }
            if program == "npx.cmd" {
                let known = args.get(3).is_some_and(|source| !source.ends_with("/gone"));
                return Out { code: Some(if known { 0 } else { 1 }), stdout: String::new(), stderr: String::new() };
            }
            assert_eq!(program, "git");
            if self.no_git.load(SeqCst) {
                return Out { code: None, stdout: String::new(), stderr: "could not start git: program not found ".into() };
            }
            let version = *self.git.lock().unwrap();
            if args == ["--version"] && !version.is_empty() {
                return Out { code: Some(0), stdout: format!("git version {version}\n"), stderr: String::new() };
            }
            if self.slow.load(SeqCst) && args.iter().any(|a| a == "push") {
                thread::sleep(Duration::from_secs(3));
            }
            if self.offline.load(SeqCst) && goes_out(&args.join(" ")) {
                return Out { code: Some(128), stdout: String::new(), stderr: "fatal: unable to access".into() };
            }
            let hurry = *self.hurry.lock().unwrap();
            let limit = if args.iter().any(|a| a == hurry) { 1 } else { timeout_ms };
            let config = self.config();
            store::run(program, args, cwd, &[("GIT_CONFIG_GLOBAL", config.to_str().unwrap()), ("GIT_CONFIG_NOSYSTEM", "1")], limit)
        }
    }

    /// Whether a call leaves this PC.
    fn goes_out(call: &str) -> bool {
        call.starts_with("gh ") || call.split(' ').any(|a| matches!(a, "fetch" | "push" | "pull" | "clone" | "ls-remote"))
    }

    pub(super) fn git(dir: &Path, args: &[&str]) -> String {
        let id = ["-c", "user.name=T", "-c", "user.email=t@test.invalid", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"];
        let all: Vec<String> = id.iter().chain(args).map(|a| a.to_string()).collect();
        let r = store::run("git", &all, dir.to_str(), &[("GIT_CONFIG_GLOBAL", "/dev/null"), ("GIT_CONFIG_NOSYSTEM", "1")], 60_000);
        assert_eq!(r.code, Some(0), "git {args:?}: {}", r.stderr);
        r.stdout.trim_end().to_string()
    }

    pub(super) fn world() -> (TempDir, Arc<Hub>) {
        let d = tempfile::tempdir().unwrap();
        let hub = Hub { dir: d.path().join("hub"), visibility: Mutex::new("PRIVATE"), ..Hub::default() };
        fs::create_dir(&hub.dir).unwrap();
        // A user's config that would change every part of a backup. Hooks that say no, so one that runs is seen.
        let hooks = d.path().join("hooks");
        fs::create_dir(&hooks).unwrap();
        for event in ["pre-push", "reference-transaction", "pre-commit", "commit-msg", "post-index-change"] {
            fs::write(hooks.join(event), "#!/bin/sh\nexit 1\n").unwrap();
        }
        fs::write(d.path().join("ignore"), "*\n").unwrap();
        fs::write(d.path().join("attributes"), "* text eol=crlf\n").unwrap();
        let there = |name: &str| d.path().join(name).to_str().unwrap().replace('\\', r"\\");
        let config = format!(
            "[user]\nname = The User\nemail = user@test.invalid\n\
            [init]\ndefaultObjectFormat = sha256\ndefaultRefFormat = reftable\ndefaultBranch = trunk\n\
            [core]\nautocrlf = true\nhooksPath = {}\nexcludesFile = {}\nattributesFile = {}\n\
            [commit]\ngpgSign = true\n[push]\ngpgSign = true\n[gpg]\nprogram = no-such-program\n\
            [credential]\nhelper = \"!echo password=wrong\"\n\
            [url \"{}/\"]\ninsteadOf = \"{}\"\npushInsteadOf = \"{}\"\n",
            there("hooks"), there("ignore"), there("attributes"), there("elsewhere"), there("hub"), there("hub")
        );
        fs::write(hub.config(), config).unwrap();
        (d, Arc::new(hub))
    }

    pub(super) struct Pc {
        pub(super) home: PathBuf,
        pub(super) data: PathBuf,
        pub(super) hub: Arc<Hub>,
        pub(super) b: Backup,
    }

    /// A PC with ten files.
    pub(super) fn pc(d: &TempDir, hub: &Arc<Hub>, name: &str) -> Pc {
        let p = bare_pc(d, hub, name, true);
        p.put(".claude/CLAUDE.md", "rules").put(".claude/settings.json", "{}");
        for i in 0..6 {
            p.put(&format!(".claude/hooks/h{i}.js"), &format!("hook {i} of {name}"));
        }
        p.put(".codex/AGENTS.md", "agents").put(".codex/config.toml", "a = 1");
        p
    }

    pub(super) fn bare_pc(d: &TempDir, hub: &Arc<Hub>, name: &str, may_upload: bool) -> Pc {
        let (home, data) = (d.path().join(name), d.path().join(format!("{name}-data")));
        for f in [&home.join(".claude"), &home.join(".codex"), &data] {
            fs::create_dir_all(f).unwrap();
        }
        let b = start_nova(&home, &data, hub, may_upload);
        Pc { home, data, hub: hub.clone(), b }
    }

    fn start_nova(home: &Path, data: &Path, hub: &Arc<Hub>, may_upload: bool) -> Backup {
        let roots = Roots { home: home.into(), claude: home.join(".claude"), codex: home.join(".codex") };
        let mut b = Backup::new(roots, data.into(), Box::new(hub.clone()), may_upload);
        let dir = hub.dir.clone();
        b.address = Box::new(move |repo| dir.join(repo).to_str().unwrap().to_string());
        b
    }

    impl Pc {
        pub(super) fn put(&self, rel: &str, body: &str) -> &Pc {
            let at = self.home.join(rel);
            fs::create_dir_all(at.parent().unwrap()).unwrap();
            fs::write(at, body).unwrap();
            self
        }
        pub(super) fn del(&self, rel: &str) -> &Pc {
            fs::remove_file(self.home.join(rel)).unwrap();
            self
        }
        /// Two looks: enough for what does not change between them.
        pub(super) fn save(&self) -> Status {
            self.b.tick().unwrap();
            self.b.tick().unwrap();
            self.b.look()
        }
        pub(super) fn repo(&self) -> PathBuf {
            self.data.join("agent-backup")
        }
        pub(super) fn head(&self) -> String {
            tip(&self.repo())
        }
        pub(super) fn count(&self) -> usize {
            if !self.repo().join(".git").exists() {
                return 0;
            }
            git(&self.repo(), &["rev-list", "--count", "HEAD"]).parse().unwrap()
        }
        pub(super) fn saved(&self, rel: &str) -> Option<String> {
            at(&self.repo(), "HEAD", &format!("home/{rel}"))
        }
        pub(super) fn restart(&mut self) {
            self.b = start_nova(&self.home, &self.data, &self.hub, true);
        }
    }

    fn names(repo: &Path, commit: &str) -> Vec<String> {
        git(repo, &["ls-tree", "-r", "--name-only", commit]).lines().map(String::from).collect()
    }

    /// A file of a commit.
    pub(super) fn at(repo: &Path, commit: &str, path: &str) -> Option<String> {
        names(repo, commit).iter().any(|n| n == path).then(|| git(repo, &["cat-file", "blob", &format!("{commit}:{path}")]))
    }

    pub(super) fn tip(repo: &Path) -> String {
        git(repo, &["rev-parse", "HEAD"])
    }

    /// What the script's repository looks like, on `master`, and the folder the user works on it in.
    pub(super) fn script_repo(d: &TempDir, hub: &Hub) -> (PathBuf, PathBuf) {
        let (bare, work) = (hub.make("me/claude-config", "master"), d.path().join("work"));
        for (rel, body) in [
            ("scripts/capture.js", "old script"),
            ("README.md", "read me"),
            (".gitattributes", "* text eol=lf\n"),
            ("home/.claude/CLAUDE.md", "old rules"),
            ("home/.claude/hooks/design-gate/gate.js", "only in the repo"),
            ("home/.claude/hooks/h1.js", "old hook"),
        ] {
            let at = work.join(rel);
            fs::create_dir_all(at.parent().unwrap()).unwrap();
            fs::write(at, body).unwrap();
        }
        git(&work, &["init", "-q", "-b", "master"]);
        git(&work, &["add", "-A"]);
        git(&work, &["commit", "-q", "-m", "chore: capture setup"]);
        git(&work, &["push", "-q", bare.to_str().unwrap(), "master"]);
        (bare, work)
    }

    #[test]
    fn the_first_save_needs_two_looks() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".claude/hooks/path.js", &format!("x = '{}\\y'", p.home.display()));
        p.b.tick().unwrap();
        assert_eq!((p.count(), p.b.look().saved_at), (0, 0));
        assert_eq!(hub.calls(), ["git --version"], "nothing to save yet, so no other Git");
        // changed in between: that one waits for another look
        p.put(".claude/CLAUDE.md", "longer rules");
        p.b.tick().unwrap();
        assert_eq!(p.count(), 1);
        assert_eq!(p.saved(".claude/CLAUDE.md"), None);
        assert_eq!(p.saved(".claude/hooks/path.js").unwrap(), r"x = '{{HOME}}\y'");
        p.b.tick().unwrap();
        assert_eq!((p.count(), p.saved(".claude/CLAUDE.md").as_deref()), (2, Some("longer rules")));
        let s = p.b.look();
        assert!(s.saved_at > 1_700_000_000_000 && s.on && s.claude && s.codex, "{s:?}");
        assert_eq!((s.trouble, s.repo, s.uploaded_at), (None, None, 0));
        // what the repository holds beside the files: a random id
        let mark = at(&p.repo(), "HEAD", "nova-backup.json").unwrap();
        let v: serde_json::Value = serde_json::from_str(&mark).unwrap();
        assert!(v["pc"].as_str().unwrap().len() >= 32 && v["v"] == 1 && v.as_object().unwrap().len() == 2, "{mark}");
        assert!(names(&p.repo(), "HEAD").iter().all(|n| n.starts_with("home/") || n == "nova-backup.json"));
        let said = git(&p.repo(), &["log", "-1", "--format=%s"]);
        let shape: String = said.chars().map(|c| if c.is_ascii_digit() { '0' } else { c }).collect();
        assert_eq!(shape, "Agent setup 0000-00-00 00:00");
        // as the user, when Git knows the user
        let by = || git(&p.repo(), &["log", "-1", "--format=%an <%ae> %cn <%ce>"]);
        assert_eq!(by(), "The User <user@test.invalid> The User <user@test.invalid>");
        fs::write(hub.config(), "[user]\nname = Only A Name\n").unwrap();
        p.put(".claude/CLAUDE.md", "even longer rules").save();
        assert_eq!(by(), "Nova <nova@localhost> Nova <nova@localhost>");
    }

    #[test]
    fn no_change_makes_no_commit() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        let s = p.save();
        let head = p.head();
        hub.calls();
        assert_eq!(p.save(), s);
        // a new time, the same content
        thread::sleep(Duration::from_millis(20));
        p.put(".claude/CLAUDE.md", "rules");
        assert_eq!(p.save(), s);
        // after a start, too
        p.restart();
        assert_eq!(p.save(), s);
        assert_eq!(hub.calls(), [""; 0]);
        assert_eq!(p.head(), head);
    }

    #[test]
    fn a_secret_is_left_out_and_its_clean_copy_stays() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        let value = "q7".repeat(10);
        let key = format!("token: \"{value}\"");
        p.put(".claude/hooks/h1.js", &key).put(".claude/hooks/h2.js", "a change").put(".claude/hooks/new.js", &key);
        let s = p.save();
        let left = |name: &str| LeftOut {
            rel: format!(".claude/hooks/{name}"),
            why: Why::Secret,
            path: p.home.join(".claude").join("hooks").join(name),
        };
        assert_eq!(s.left_out, [left("h1.js"), left("new.js")]);
        assert_eq!(s.trouble, None);
        assert_eq!(p.saved(".claude/hooks/h1.js").unwrap(), "hook 1 of a");
        assert_eq!(p.saved(".claude/hooks/h2.js").unwrap(), "a change");
        assert_eq!(p.saved(".claude/hooks/new.js"), None);
        assert!(!git(&p.repo(), &["log", "--all", "-p"]).contains(&value));
        // Show file: only for a name in the list, and only while the file is there
        assert_eq!(p.b.place(".claude/hooks/h1.js").unwrap(), left("h1.js").path);
        for other in [".claude/hooks/h2.js", ".claude/hooks/../CLAUDE.md", "C:/Windows/win.ini", ""] {
            assert!(p.b.place(other).is_err(), "{other}");
        }
        // the rows stay, and go when the key does
        assert_eq!(p.save().left_out.len(), 2);
        p.put(".claude/hooks/h1.js", "no key").del(".claude/hooks/new.js");
        assert!(p.b.place(".claude/hooks/new.js").is_err());
        assert_eq!(p.save().left_out, []);
        assert_eq!(p.saved(".claude/hooks/h1.js").unwrap(), "no key");
    }

    #[test]
    fn a_part_turned_off_keeps_its_copy() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        assert_eq!(p.b.set(Some(Part::ClaudeHooks), false).unwrap().off, [Part::ClaudeHooks]);
        for i in 0..6 {
            p.del(&format!(".claude/hooks/h{i}.js"));
        }
        p.put(".claude/hooks/new.js", "x").put(".claude/CLAUDE.md", "more rules");
        assert_eq!(p.save().trouble, None);
        assert_eq!(p.saved(".claude/hooks/h0.js").unwrap(), "hook 0 of a");
        assert_eq!((p.saved(".claude/hooks/new.js"), p.saved(".claude/CLAUDE.md").as_deref()), (None, Some("more rules")));
        // on again: what is gone counts again
        assert_eq!(p.b.set(Some(Part::ClaudeHooks), true).unwrap().off, []);
        assert_eq!(p.save().trouble, Some(Trouble::FilesGone));
        // the whole backup
        let s = p.b.set(None, false).unwrap();
        assert_eq!((s.on, s.trouble), (false, None), "no rows while it is off");
        let head = p.head();
        p.put(".claude/CLAUDE.md", "even more rules");
        p.save();
        assert_eq!(p.head(), head);
        assert!(p.b.set(None, true).unwrap().on);
    }

    #[cfg(windows)]
    #[test]
    fn an_unreadable_file_keeps_its_copy() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        p.put(".claude/hooks/h1.js", "a longer hook 1");
        let held = fs::OpenOptions::new().read(true).share_mode(0).open(p.home.join(".claude/hooks/h1.js")).unwrap();
        fs::remove_dir_all(p.home.join(".codex")).unwrap(); // a drive that is not there
        p.put(".claude/hooks/h2.js", "a change");
        let s = p.save();
        assert_eq!((s.trouble, s.left_out, s.codex), (None, vec![], false));
        assert_eq!(p.saved(".claude/hooks/h1.js").unwrap(), "hook 1 of a");
        assert_eq!(p.saved(".codex/AGENTS.md").unwrap(), "agents");
        assert_eq!(p.saved(".claude/hooks/h2.js").unwrap(), "a change");
        // it lasts: then the user hears of it
        for _ in 0..LASTS {
            p.b.tick().unwrap();
        }
        let rels: Vec<String> = p.b.look().left_out.into_iter().map(|l| l.rel).collect();
        assert_eq!(rels, [".claude/hooks/h1.js", ".codex"]);
        drop(held);
        p.put(".codex/AGENTS.md", "agents").put(".codex/config.toml", "a = 1");
        assert_eq!(p.save().left_out, []);
        assert_eq!(p.saved(".claude/hooks/h1.js").unwrap(), "a longer hook 1");
    }

    #[test]
    fn an_agent_that_was_never_there_is_no_problem() {
        let (d, hub) = world();
        let p = bare_pc(&d, &hub, "a", true);
        fs::remove_dir(p.home.join(".codex")).unwrap();
        for _ in 0..LASTS + 2 {
            p.b.tick().unwrap();
        }
        let s = p.b.look();
        assert_eq!((s.left_out, s.trouble, s.claude, s.codex, p.count()), (vec![], None, true, false, 0));
    }

    #[test]
    fn pauses_when_a_third_is_gone_until_save_anyway() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        p.save();
        // one of ten: gone in two looks
        p.del(".claude/hooks/h0.js");
        p.b.tick().unwrap();
        assert!(p.saved(".claude/hooks/h0.js").is_some());
        p.b.tick().unwrap();
        assert_eq!((p.saved(".claude/hooks/h0.js"), p.b.look().trouble), (None, None));
        // three of nine are few
        for i in 1..4 {
            p.del(&format!(".claude/hooks/h{i}.js"));
        }
        assert_eq!((p.save().trouble, p.saved(".claude/hooks/h1.js")), (None, None));
        for i in 0..4 {
            p.put(&format!(".claude/hooks/h{i}.js"), &format!("hook {i} of a"));
        }
        p.save();
        // five of ten are not
        let five = |put: bool| {
            for i in 1..6 {
                let rel = format!(".claude/hooks/h{i}.js");
                if put { p.put(&rel, &format!("hook {i} of a")) } else { p.del(&rel) };
            }
        };
        five(false);
        p.put(".claude/CLAUDE.md", "changed too");
        let head = p.head();
        p.b.tick().unwrap();
        assert_eq!(p.b.look().trouble, None);
        assert_eq!((p.save().trouble, p.head()), (Some(Trouble::FilesGone), head.clone()));
        // they come back
        five(true);
        assert_eq!(p.save().trouble, None);
        five(false);
        assert_eq!(p.save().trouble, Some(Trouble::FilesGone));
        assert!(p.saved(".claude/hooks/h1.js").is_some());
        // a try for another reason is no answer to that
        assert_eq!(p.b.save_now(false).unwrap().trouble, Some(Trouble::FilesGone));
        assert!(p.saved(".claude/hooks/h1.js").is_some());
        // also right after a start
        p.restart();
        let s = p.b.save_now(true).unwrap();
        assert_eq!((s.trouble, p.saved(".claude/hooks/h1.js")), (None, None));
        assert_eq!(p.saved(".claude/CLAUDE.md").unwrap(), "changed too");
        assert_eq!(p.save().trouble, None);
        // both of the main files, though that is less than a third
        for i in 0..9 {
            p.put(&format!(".claude/hooks/n{i}.js"), "x");
        }
        p.save();
        p.del(".claude/CLAUDE.md");
        assert_eq!(p.save().trouble, None);
        p.del(".claude/settings.json");
        assert_eq!(p.save().trouble, Some(Trouble::FilesGone));
        assert!(p.saved(".claude/settings.json").is_some());
    }

    /// Every file that any commit of a branch has.
    fn ever(repo: &Path, branch: &str) -> BTreeSet<String> {
        git(repo, &["log", "--format=", "--name-only", "-m", "--root", branch]).lines().filter(|l| !l.is_empty()).map(String::from).collect()
    }

    #[test]
    fn another_repo_gets_nothing_of_the_first_one() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let (old, _) = script_repo(&d, &hub);
        p.save();
        p.b.connect(Some("me/claude-config")).unwrap();
        p.b.use_this_pc().unwrap();
        assert!(ever(&old, "master").contains("scripts/capture.js"));
        // what is under home/ and is not Nova's stays behind too
        hub.edit("me/claude-config", &[("home/notes.txt", Some("x"))]);
        p.put(".claude/CLAUDE.md", "goes on").save();
        let was = git(&old, &["rev-parse", "master"]);

        let new = hub.make("me/new", "main");
        let s = p.b.connect(Some("me/new")).unwrap();
        assert_eq!((s.repo.as_deref(), s.decide, s.trouble), (Some("me/new"), None, None));
        assert!(s.uploaded_at > 0);
        let clean = |branch: &str| {
            let all = ever(&new, branch);
            assert!(all.iter().all(|n| n == "nova-backup.json" || n.strip_prefix("home/").is_some_and(|r| files::part_of(r).is_some())), "{all:?}");
            assert_eq!(at(&new, branch, "home/.claude/CLAUDE.md").as_deref(), Some("goes on"));
            assert_eq!(at(&new, branch, "home/.claude/hooks/design-gate/gate.js"), None, "it is not on this PC");
        };
        clean("main");
        assert_eq!(git(&new, &["rev-list", "--count", "main"]), "1");
        assert_eq!(git(&old, &["rev-parse", "master"]), was, "the old one keeps what it has");

        // back to the first one, which goes on from where it was, and then to the second again
        p.b.connect(Some("me/claude-config")).unwrap();
        p.put(".claude/hooks/h1.js", "in the old one").save();
        assert_eq!(at(&old, "master", "home/.claude/hooks/h1.js").as_deref(), Some("in the old one"));
        assert_eq!(at(&old, "master", "scripts/capture.js").as_deref(), Some("old script"));
        let was = git(&old, &["rev-parse", "master"]);
        assert_eq!(p.b.connect(Some("me/new")).unwrap().trouble, None);
        clean("main");
        assert_eq!(at(&new, "main", "home/.claude/hooks/h1.js").as_deref(), Some("in the old one"));
        assert_eq!(git(&old, &["rev-parse", "master"]), was);
    }

    #[test]
    fn an_emptied_repo_that_is_taken_over_gets_nothing_of_the_first_one() {
        let (d, hub) = world();
        let (a, p) = (pc(&d, &hub, "a"), pc(&d, &hub, "b"));
        script_repo(&d, &hub);
        p.save();
        p.b.connect(Some("me/claude-config")).unwrap();
        p.b.use_this_pc().unwrap();
        let there = hub.make("me/mine", "main");
        a.save();
        a.b.connect(Some("me/mine")).unwrap();
        assert_eq!(p.b.connect(Some("me/mine")).unwrap().decide, Some(Decide::OtherPc));
        fs::remove_dir_all(&there).unwrap();
        hub.make("me/mine", "main");
        assert_eq!(p.b.use_this_pc().unwrap().decide, None);
        assert!(ever(&there, "main").iter().all(|n| n == "nova-backup.json" || n.starts_with("home/")));
    }

    /// What a restore could not write waits for the backup it came from, not for another one or after the user's click.
    #[test]
    fn a_held_file_is_let_go_with_the_backup_it_belongs_to() {
        let (d, hub) = world();
        let rel = ".claude/hooks/h1.js";
        let up = |repo: &str| at(&hub.repo(repo), "main", &format!("home/{rel}"));
        let hold = |p: &Pc| {
            p.put(rel, "mine");
            let mut seen = p.b.seen().unwrap();
            let there = files::list(&p.b.roots, &[]);
            let f = there.files.iter().find(|f| f.rel == rel);
            seen.held.insert(rel.into(), p.b.held_as(rel, f, false, true));
            // as after a look that saw it
            let f = f.unwrap();
            seen.files.insert(rel.into(), Known { size: f.size, mtime: f.mtime, ..seen.files[rel].clone() });
            p.b.keep(SEEN, &seen).unwrap();
            assert_eq!(p.save().left_out.len(), 1);
        };
        for name in ["one", "two", "three"] {
            hub.make(&format!("me/{name}"), "main");
        }
        let p = pc(&d, &hub, "a");
        p.save();
        p.b.connect(Some("me/one")).unwrap();
        hold(&p);
        // the same one again: it still waits
        assert_eq!(p.b.connect(Some("me/one")).unwrap().left_out.len(), 1);
        assert_eq!(up("me/one").as_deref(), Some("hook 1 of a"));
        assert_eq!(p.b.connect(Some("me/two")).unwrap().left_out, []);
        p.save();
        assert_eq!(up("me/two").as_deref(), Some("mine"));

        // another PC took it over, and the user takes it back
        let b = pc(&d, &hub, "b");
        b.save();
        b.b.connect(Some("me/two")).unwrap();
        b.b.use_this_pc().unwrap();
        p.put(rel, "saved").save();
        hold(&p);
        assert_eq!(p.b.use_this_pc().unwrap().left_out, []);
        p.save();
        assert_eq!(up("me/two").as_deref(), Some("mine"));
    }

    /// The old repository stays connected, so what waits for it goes on waiting.
    #[test]
    fn a_change_of_the_repo_that_fails_lets_go_of_nothing() {
        let (d, hub) = world();
        let rel = ".claude/hooks/h1.js";
        let p = pc(&d, &hub, "a");
        let one = hub.make("me/one", "main");
        hub.make("me/two", "main");
        p.save();
        p.b.connect(Some("me/two")).unwrap();
        p.b.connect(Some("me/one")).unwrap();
        hub.make("me/empty", "main");
        p.put(rel, "mine");
        let mut seen = p.b.seen().unwrap();
        let there = files::list(&p.b.roots, &[]);
        seen.held.insert(rel.into(), p.b.held_as(rel, there.files.iter().find(|f| f.rel == rel), false, true));
        p.b.keep(SEEN, &seen).unwrap();
        let waits = || {
            p.save();
            assert_eq!(p.b.look().left_out.iter().map(|l| l.rel.as_str()).collect::<Vec<_>>(), [rel]);
            assert_eq!(p.saved(rel).as_deref(), Some("hook 1 of a"));
            assert_eq!(at(&one, "main", &format!("home/{rel}")).as_deref(), Some("hook 1 of a"));
        };
        // an empty one, and one that has a backup of this PC
        for (name, word) in [("me/empty", "--empty"), ("me/two", "commit-tree"), ("me/empty", "update-ref")] {
            *hub.hurry.lock().unwrap() = word;
            assert!(p.b.connect(Some(name)).is_err(), "{name}");
            *hub.hurry.lock().unwrap() = "";
            assert_eq!(p.b.look().repo.as_deref(), Some("me/one"));
            waits();
        }
        // the same for a click on Use this PC from now on
        let b = pc(&d, &hub, "b");
        b.save();
        b.b.connect(Some("me/one")).unwrap();
        b.b.use_this_pc().unwrap();
        *hub.hurry.lock().unwrap() = "commit-tree";
        assert!(p.b.use_this_pc().is_err());
        *hub.hurry.lock().unwrap() = "";
        assert!(p.b.seen().unwrap().held.contains_key(rel));
        assert_eq!(p.b.use_this_pc().unwrap().left_out, []);
        p.save();
        assert_eq!(at(&one, "main", &format!("home/{rel}")).as_deref(), Some("mine"));
    }

    #[test]
    fn nothing_is_uploaded_before_connect() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.save();
        p.put(".claude/CLAUDE.md", "changed");
        p.save();
        p.b.save_now(true).unwrap();
        assert!(p.b.use_this_pc().is_err(), "there is no repo yet");
        let out: Vec<String> = hub.calls().into_iter().filter(|c| goes_out(c)).collect();
        assert_eq!(out, [""; 0]);
        let s = p.b.connect(Some("me/mine")).unwrap();
        assert_eq!((s.repo.as_deref(), s.decide, s.trouble), (Some("me/mine"), None, None));
        assert!(s.uploaded_at > 0);
        assert_eq!(tip(&bare), p.head());
        // from now on by itself
        p.put(".claude/CLAUDE.md", "changed again");
        p.save();
        assert_eq!(at(&bare, "HEAD", "home/.claude/CLAUDE.md").unwrap(), "changed again");
        // nothing new: GitHub is not asked
        hub.calls();
        p.save();
        assert_eq!(hub.calls(), [""; 0]);
    }

    #[test]
    fn a_public_repo_is_never_uploaded_to() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.save();
        hub.show("PUBLIC");
        assert!(p.b.connect(Some("me/mine")).is_err());
        assert_eq!(p.b.look().repo, None);
        assert_eq!(git(&bare, &["for-each-ref"]), "");
        hub.show("PRIVATE");
        p.b.connect(Some("me/mine")).unwrap();
        let was = tip(&bare);
        // made public later
        hub.show("PUBLIC");
        p.put(".claude/CLAUDE.md", "private notes");
        hub.calls();
        assert_eq!(p.save().trouble, Some(Trouble::NotPrivate));
        assert!(!hub.calls().iter().any(|c| c.starts_with("git") && goes_out(c)));
        assert_eq!(tip(&bare), was);
        assert_eq!(p.saved(".claude/CLAUDE.md").unwrap(), "private notes");
        assert!(p.b.use_this_pc().is_err());
        assert_eq!(tip(&bare), was);
        hub.show("PRIVATE");
        assert_eq!(p.save().trouble, None);
        assert_eq!(tip(&bare), p.head());
    }

    #[test]
    fn connects_to_an_empty_repo() {
        let (d, hub) = world();
        // a new one, before anything was saved
        let p = pc(&d, &hub, "a");
        let s = p.b.connect(None).unwrap();
        assert_eq!((s.repo.as_deref(), s.trouble, s.decide), (Some("me/nova-agent-backup"), None, None));
        let bare = hub.repo("me/nova-agent-backup");
        assert_eq!((tip(&bare), names(&bare, "main").len()), (p.head(), 11));
        let pushes: Vec<String> = hub.calls().into_iter().filter(|c| c.contains(" push ")).collect();
        assert!(pushes.len() == 1 && !pushes[0].contains("force") && !pushes[0].contains('+') && !pushes[0].contains(" -f "), "{pushes:?}");
        // again: the same backup goes on
        let s = p.b.connect(None).unwrap();
        assert_eq!((s.trouble, s.decide, tip(&bare)), (None, None, p.head()));
        // another PC asks for a new one: that repo is there already, and it is not its own
        let q = pc(&d, &hub, "b");
        assert_eq!(q.b.connect(None).unwrap().decide, Some(Decide::OtherPc));
        for bad in ["", "x", "--help", "https://gitlab.com/me/x", "me/none"] {
            assert!(q.b.connect(Some(bad)).is_err(), "{bad}");
        }
        assert_eq!(q.b.look().repo.as_deref(), Some("me/nova-agent-backup"));
    }

    #[test]
    fn goes_on_from_the_scripts_repo() {
        let (d, hub) = world();
        let (bare, work) = script_repo(&d, &hub);
        let old = tip(&bare);
        let p = pc(&d, &hub, "a");
        p.put(".claude/hooks/crlf.ps1", "a\r\nb");
        p.save();
        let first = p.head();
        let s = p.b.connect(Some("https://github.com/me/claude-config")).unwrap();
        assert_eq!((s.repo.as_deref(), s.decide), (Some("me/claude-config"), Some(Decide::Script)));
        // nothing goes there until the user chose; it is still saved here
        p.put(".claude/CLAUDE.md", "my rules");
        assert_eq!(p.save().decide, Some(Decide::Script));
        assert_eq!((tip(&bare), p.head() == first), (old.clone(), false));
        let before = p.head();

        let s = p.b.use_this_pc().unwrap();
        assert_eq!((s.decide, s.trouble), (None, None));
        assert_eq!((tip(&bare), git(&p.repo(), &["rev-parse", "refs/nova/before-connect"])), (p.head(), before));
        git(&bare, &["merge-base", "--is-ancestor", &old, "HEAD"]);
        let changed = git(&bare, &["diff", "--name-only", &old, "HEAD"]);
        assert!(changed.lines().all(|n| n.starts_with("home/") || n == "nova-backup.json"), "{changed}");
        for (path, body) in [
            ("scripts/capture.js", "old script"),
            ("home/.claude/CLAUDE.md", "my rules"),
            ("home/.claude/hooks/design-gate/gate.js", "only in the repo"),
            ("home/.claude/hooks/h1.js", "hook 1 of a"),
            // line ends stay, whatever the repo's .gitattributes says
            ("home/.claude/hooks/crlf.ps1", "a\r\nb"),
        ] {
            assert_eq!(at(&bare, "HEAD", path).as_deref(), Some(body), "{path}");
        }
        p.put(".claude/hooks/crlf.ps1", "a\r\nb\r\nc");
        p.save();
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/crlf.ps1").unwrap(), "a\r\nb\r\nc");

        // the user works on the scripts elsewhere: both go on
        git(&work, &["pull", "-q", "--ff-only", bare.to_str().unwrap(), "master"]);
        fs::write(work.join("scripts/capture.js"), "new script").unwrap();
        fs::write(work.join("home/.claude/hooks/design-gate/gate.js"), "new gate").unwrap();
        fs::write(work.join("home/.claude/hooks/h1.js"), "not from this PC").unwrap();
        git(&work, &["commit", "-q", "-am", "scripts"]);
        git(&work, &["push", "-q", bare.to_str().unwrap(), "master"]);
        let theirs = tip(&bare);
        p.put(".claude/CLAUDE.md", "my new rules").del(".claude/hooks/h0.js");
        assert_eq!(p.save().trouble, None);
        assert_eq!(tip(&bare), p.head());
        git(&bare, &["merge-base", "--is-ancestor", &theirs, "HEAD"]);
        for (path, body) in [
            ("scripts/capture.js", Some("new script")),
            ("home/.claude/CLAUDE.md", Some("my new rules")),
            ("home/.claude/hooks/design-gate/gate.js", Some("new gate")),
            ("home/.claude/hooks/h1.js", Some("hook 1 of a")),
            ("home/.claude/hooks/h0.js", None),
        ] {
            assert_eq!(at(&bare, "HEAD", path).as_deref(), body, "{path}");
        }
    }

    #[test]
    fn another_pc_stops_uploading() {
        let (d, hub) = world();
        let (a, b) = (pc(&d, &hub, "a"), pc(&d, &hub, "b"));
        let bare = hub.make("me/mine", "main");
        a.put(".claude/hooks/only-a.js", "a");
        a.b.connect(Some("me/mine")).unwrap();
        let was = tip(&bare);
        assert_eq!(b.b.connect(Some("me/mine")).unwrap().decide, Some(Decide::OtherPc));
        b.save();
        assert_eq!(tip(&bare), was);
        // offline at the click: nothing is decided
        hub.offline.store(true, SeqCst);
        assert!(b.b.use_this_pc().is_err());
        assert_eq!(b.b.look().decide, Some(Decide::OtherPc));
        hub.offline.store(false, SeqCst);
        let s = b.b.use_this_pc().unwrap();
        assert_eq!((s.decide, s.trouble, tip(&bare)), (None, None, b.head()));
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of b");
        // what only the other PC had stays
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/only-a.js").unwrap(), "a");

        let was = tip(&bare);
        a.put(".claude/CLAUDE.md", "rules of a");
        assert_eq!(a.save().trouble, Some(Trouble::OtherPc));
        assert_eq!((tip(&bare), a.saved(".claude/CLAUDE.md").as_deref()), (was, Some("rules of a")));
        // and back
        let s = a.b.use_this_pc().unwrap();
        assert_eq!((s.trouble, tip(&bare)), (None, a.head()));
        assert_eq!(at(&bare, "HEAD", "home/.claude/CLAUDE.md").unwrap(), "rules of a");
        b.put(".claude/CLAUDE.md", "rules of b");
        assert_eq!(b.save().trouble, Some(Trouble::OtherPc));
    }

    /// The choice was made, but the upload failed: the other PC's id is still in the repo then.
    #[test]
    fn a_takeover_that_could_not_be_uploaded_goes_on_later() {
        let (d, hub) = world();
        let (a, b) = (pc(&d, &hub, "a"), pc(&d, &hub, "b"));
        let bare = hub.make("me/mine", "main");
        a.b.connect(Some("me/mine")).unwrap();
        b.b.connect(Some("me/mine")).unwrap();
        let refuse = bare.join("hooks").join("pre-receive");
        fs::create_dir_all(bare.join("hooks")).unwrap();
        fs::write(&refuse, "#!/bin/sh\nexit 1\n").unwrap();
        let s = b.b.use_this_pc().unwrap();
        assert_eq!((s.decide, s.trouble), (None, Some(Trouble::UploadFailed)));
        fs::remove_file(&refuse).unwrap();
        b.b.tick().unwrap();
        assert_eq!((b.b.look().trouble, tip(&bare)), (None, b.head()));
    }

    #[test]
    fn a_part_that_is_off_is_not_taken_over() {
        let (d, hub) = world();
        let (a, b) = (pc(&d, &hub, "a"), pc(&d, &hub, "b"));
        let bare = hub.make("me/mine", "main");
        a.b.connect(Some("me/mine")).unwrap();
        b.save();
        b.b.set(Some(Part::ClaudeHooks), false).unwrap();
        b.b.connect(Some("me/mine")).unwrap();
        b.b.use_this_pc().unwrap();
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of a");
        // on again, with nothing changed on this PC since: its files go in
        b.b.set(Some(Part::ClaudeHooks), true).unwrap();
        b.save();
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of b");
    }

    #[test]
    fn offline_saves_and_uploads_later() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        let was = tip(&bare);
        hub.offline.store(true, SeqCst);
        p.put(".claude/CLAUDE.md", "written offline");
        let s = p.save();
        assert_eq!((s.trouble, tip(&bare)), (Some(Trouble::UploadFailed), was));
        assert_eq!(p.saved(".claude/CLAUDE.md").unwrap(), "written offline");
        hub.offline.store(false, SeqCst);
        for (code, said, trouble) in [
            (Some(1), "To get started with GitHub CLI, please run:  gh auth login", Trouble::SignedOut),
            (None, "could not start gh: program not found", Trouble::NoGh),
        ] {
            *hub.gh.lock().unwrap() = Some(Out { code, stdout: String::new(), stderr: said.into() });
            assert_eq!(p.save().trouble, Some(trouble));
            assert!(p.b.connect(None).is_err());
        }
        *hub.gh.lock().unwrap() = None;
        p.b.tick().unwrap();
        assert_eq!((p.b.look().trouble, tip(&bare)), (None, p.head()));
    }

    #[test]
    fn goes_on_after_a_kill() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        p.save();
        let dot = p.repo().join(".git");
        let seen = fs::read_to_string(p.data.join(SEEN)).unwrap();
        // killed before the commit: locks, a half written file, one that was never saved, a broken index
        for lock in ["index.lock", "HEAD.lock", "refs/heads/main.lock"] {
            fs::write(dot.join(lock), "").unwrap();
        }
        fs::create_dir_all(p.repo().join("home/.claude/hooks")).unwrap();
        fs::write(p.repo().join("home/.claude/hooks/h1.js"), "hoo").unwrap();
        fs::write(p.repo().join("home/.claude/hooks/half.js"), "ha").unwrap();
        fs::write(dot.join("index"), "not an index").unwrap();
        p.restart();
        p.put(".claude/hooks/h2.js", "a change");
        let s = p.save();
        assert_eq!((s.trouble, p.count()), (None, 2));
        assert_eq!(p.saved(".claude/hooks/h1.js").unwrap(), "hook 1 of a");
        assert_eq!((p.saved(".claude/hooks/h2.js").as_deref(), p.saved(".claude/hooks/half.js")), (Some("a change"), None));
        // killed after the commit and before Nova noted it; then the file is again what it was
        let mut noted: serde_json::Value = serde_json::from_str(&seen).unwrap();
        noted["busy"] = true.into();
        fs::write(p.data.join(SEEN), noted.to_string()).unwrap();
        p.restart();
        p.put(".claude/hooks/h2.js", "hook 2 of a");
        p.save();
        assert_eq!(p.saved(".claude/hooks/h2.js").unwrap(), "hook 2 of a");
        // nothing left to do
        let head = p.head();
        hub.calls();
        p.save();
        assert_eq!((p.head(), hub.calls().len()), (head, 0));
    }

    #[test]
    fn a_deleted_backup_folder_is_made_again() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        let old = tip(&bare);
        fs::remove_dir_all(p.repo()).unwrap();
        assert_eq!(p.save().trouble, None);
        assert_eq!(p.saved(".claude/hooks/h1.js").unwrap(), "hook 1 of a");
        assert_eq!(tip(&bare), p.head());
        git(&bare, &["merge-base", "--is-ancestor", &old, "HEAD"]);
    }

    #[test]
    fn a_repo_without_a_backup_is_refused() {
        let (d, hub) = world();
        let (bare, work) = (hub.make("me/site", "main"), d.path().join("site"));
        fs::create_dir(&work).unwrap();
        fs::write(work.join("index.html"), "x").unwrap();
        git(&work, &["init", "-q", "-b", "main"]);
        git(&work, &["add", "-A"]);
        git(&work, &["commit", "-q", "-m", "x"]);
        git(&work, &["push", "-q", bare.to_str().unwrap(), "main"]);
        let was = tip(&bare);
        let p = pc(&d, &hub, "a");
        assert!(p.b.connect(Some("me/site")).is_err());
        let s = p.save();
        assert_eq!((s.repo, s.decide, s.trouble), (None, None, None));
        assert_eq!(tip(&bare), was);
    }

    #[test]
    fn a_debug_build_never_uploads() {
        let (d, hub) = world();
        hub.make("me/mine", "main");
        let p = bare_pc(&d, &hub, "a", false);
        // a state another build left
        fs::write(p.data.join(STATE), r#"{"pc":"x","repo":"me/mine","branch":"main"}"#).unwrap();
        p.put(".claude/CLAUDE.md", "x");
        let s = p.save();
        assert_eq!((s.trouble, s.uploaded_at, p.count()), (None, 0, 1));
        assert!(p.b.connect(Some("me/mine")).is_err() && p.b.connect(None).is_err() && p.b.use_this_pc().is_err());
        p.b.save_now(true).unwrap();
        assert!(!hub.calls().iter().any(|c| goes_out(c)));
        assert!(!cfg!(debug_assertions) || !Backup::real().may_upload);
    }

    #[test]
    fn without_git_nothing_is_lost() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        hub.no_git.store(true, SeqCst);
        assert_eq!(p.save().trouble, Some(Trouble::NoGit));
        assert!(p.b.connect(None).is_err());
        hub.no_git.store(false, SeqCst);
        assert_eq!((p.save().trouble, p.count()), (None, 1));
    }

    /// Without a Git that can save, no file is read.
    #[test]
    fn an_old_git_is_named_before_anything_is_read() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        for (version, trouble) in [("2.28.1.windows.1", Trouble::OldGit), ("1.9.5", Trouble::OldGit), ("", Trouble::NoGit)] {
            *hub.git.lock().unwrap() = version;
            hub.no_git.store(version.is_empty(), SeqCst);
            assert_eq!(p.save().trouble, Some(trouble), "{version}");
            assert!(p.b.memory.lock().unwrap().last.is_empty(), "a file was read");
            assert!(hub.calls().iter().all(|c| c == "git --version"));
            assert_eq!(p.b.connect(None), Err(says(trouble)));
        }
        hub.no_git.store(false, SeqCst);
        *hub.git.lock().unwrap() = "2.29.0";
        assert_eq!((p.save().trouble, p.count()), (None, 1));
        // asked once
        hub.calls();
        p.put(".claude/CLAUDE.md", "changed").save();
        assert!(!hub.calls().iter().any(|c| c.contains("--version")));
    }

    #[test]
    fn a_setup_that_is_too_big_is_not_saved() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        p.save();
        let head = p.head();
        p.put(".claude/hooks/new.js", "new");
        for most in [Size { files: 10, bytes: MOST.bytes }, Size { files: 100, bytes: 60 }] {
            p.b.most = most;
            let s = p.save();
            assert_eq!((s.trouble, p.head()), (Some(Trouble::TooBig), head.clone()));
            let size = s.size.unwrap();
            assert!(size.files == 11 && size.bytes > 60 && size.bytes < 200, "{size:?}");
            // nor is it a first upload
            hub.make("me/mine", "main");
            assert_eq!(p.b.connect(Some("me/mine")), Err(says(Trouble::TooBig)));
        }
        // a file that is left out by itself does not count, and one of a part that is off does: it is in the backup
        p.b.most = Size { files: 100, bytes: 200 };
        p.put(".claude/hooks/big.js", &"x".repeat(files::MAX as usize + 1));
        assert_eq!(p.save().trouble, None);
        p.b.most = Size { files: 10, bytes: MOST.bytes };
        p.b.set(Some(Part::CodexRules), false).unwrap();
        assert_eq!(p.save().trouble, Some(Trouble::TooBig));
    }

    /// The names of a backup as big as the limit are more than Nova keeps of what other programs print.
    #[test]
    fn a_long_list_of_files_is_whole() {
        let (d, hub) = world();
        let p = bare_pc(&d, &hub, "a", true);
        let repo = Repo::open(&*p.b.runner, p.repo()).unwrap();
        let long = "n".repeat(240);
        // one blob, 20,000 names
        let input = p.data.join("list");
        fs::write(&input, "x").unwrap();
        let blob = git(&p.repo(), &["hash-object", "-w", input.to_str().unwrap()]);
        let lines: String = (0..MOST.files).map(|i| format!("100644 {blob}\thome/.claude/hooks/{i:05}{long}.js\n")).collect();
        let mut c = std::process::Command::new("git");
        c.args(["update-index", "--index-info"]).current_dir(p.repo()).stdin(std::process::Stdio::piped());
        let mut c = c.spawn().unwrap();
        io::Write::write_all(&mut c.stdin.take().unwrap(), lines.as_bytes()).unwrap();
        assert!(c.wait().unwrap().success());
        let tree = git(&p.repo(), &["write-tree"]);
        let commit = git(&p.repo(), &["commit-tree", &tree, "-m", "x"]);
        assert!(lines.len() > crate::exec::OUTPUT_CAP);
        assert_eq!(repo.contents(&commit).unwrap().len(), MOST.files);
        assert!(!repo.sends(None, &commit, &|rel| !rel.starts_with(".claude/hooks/")));
    }

    #[test]
    fn many_small_files_become_one() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        let gc = || hub.calls().iter().filter(|c| c.contains(" gc ")).count();
        assert_eq!(gc(), 0);
        // 50 saves
        let mut seen = p.b.seen().unwrap();
        assert_eq!(seen.saves, 1);
        seen.saves = 48;
        p.b.keep(SEEN, &seen).unwrap();
        p.put(".claude/CLAUDE.md", "one").save();
        assert_eq!(gc(), 0);
        let head = p.head();
        p.put(".claude/CLAUDE.md", "two").save();
        assert_eq!((gc(), p.b.seen().unwrap().saves), (1, 0));
        let loose = || git(&p.repo(), &["count-objects"]).split(' ').next().unwrap().parse::<usize>().unwrap();
        assert_eq!(loose(), 0);
        assert_eq!(at(&p.repo(), &head, "home/.claude/CLAUDE.md").unwrap(), "one");
        // many of them after one save
        for i in 0..LOOSE / 100 {
            for j in 0..100 {
                p.put(&format!(".claude/hooks/m{i}/{j}.js"), &format!("{i} {j}"));
            }
        }
        assert_eq!(p.save().trouble, None);
        assert_eq!((gc(), loose()), (1, 0));
        // no harm when it does not come to its end, and it is not tried at every save
        seen = p.b.seen().unwrap();
        seen.saves = 49;
        p.b.keep(SEEN, &seen).unwrap();
        *hub.hurry.lock().unwrap() = "gc";
        assert_eq!(p.put(".claude/CLAUDE.md", "three").save().trouble, None);
        assert_eq!(gc(), 1);
        assert_eq!(p.put(".claude/CLAUDE.md", "four").save().trouble, None);
        assert_eq!((gc(), p.saved(".claude/CLAUDE.md").as_deref()), (0, Some("four")));
    }

    #[test]
    fn an_upload_that_took_too_long_waits_an_hour() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        *hub.hurry.lock().unwrap() = "push";
        let pushes = || hub.calls().iter().filter(|c| c.contains(" push ")).count();
        assert_eq!(p.b.connect(Some("me/mine")).unwrap().trouble, Some(Trouble::UploadFailed));
        assert_eq!(pushes(), 1);
        // saving goes on, nobody is asked, and the row stays
        p.put(".claude/CLAUDE.md", "changed");
        assert_eq!(p.save().trouble, Some(Trouble::UploadFailed));
        assert_eq!(p.saved(".claude/CLAUDE.md").as_deref(), Some("changed"));
        assert!(!hub.calls().iter().any(|c| goes_out(c)));
        // a click tries at once
        p.b.save_now(false).unwrap();
        assert_eq!(pushes(), 1);
        *hub.hurry.lock().unwrap() = "";
        assert_eq!(p.save().trouble, Some(Trouble::UploadFailed));
        let soon = p.b.memory.lock().unwrap().upload_after.unwrap() - Instant::now();
        assert!(soon > Duration::from_secs(3500) && soon <= Duration::from_secs(3600), "{soon:?}");
        p.b.memory.lock().unwrap().upload_after = Some(Instant::now());
        assert_eq!((p.save().trouble, tip(&bare)), (None, p.head()));
        // one that GitHub said no to is tried at the next look
        hub.offline.store(true, SeqCst);
        p.put(".claude/CLAUDE.md", "again").save();
        hub.offline.store(false, SeqCst);
        assert_eq!((p.save().trouble, tip(&bare)), (None, p.head()));
    }

    #[test]
    fn a_click_during_an_upload_gets_an_answer_at_once() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        p.put(".claude/CLAUDE.md", "changed").b.tick().unwrap();
        hub.slow.store(true, SeqCst);
        hub.calls();
        thread::scope(|s| {
            let up = s.spawn(|| p.b.tick().unwrap());
            let started = Instant::now();
            while !hub.calls.lock().unwrap().iter().any(|c| c.contains(" push ")) {
                assert!(started.elapsed() < Duration::from_secs(30));
                thread::sleep(Duration::from_millis(5));
            }
            let started = Instant::now();
            assert_eq!(p.b.save_now(false), Err(UPLOADING.into()));
            assert_eq!(p.b.restore_plan().unwrap_err(), UPLOADING);
            assert!(started.elapsed() < Duration::from_secs(2), "{:?}", started.elapsed());
            up.join().unwrap();
        });
        assert_eq!(p.b.look().trouble, None);
        p.b.save_now(false).unwrap();
    }

    #[test]
    fn a_trouble_says_since_when_it_lasts() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        hub.make("me/mine", "main");
        assert_eq!(p.b.connect(Some("me/mine")).unwrap().trouble_since, 0);
        hub.offline.store(true, SeqCst);
        let since = p.put(".claude/CLAUDE.md", "1").save().trouble_since;
        assert!(since > 0 && now_ms() - since < 60_000);
        thread::sleep(Duration::from_millis(20));
        // another one, and a start: it still has not worked since then
        *hub.gh.lock().unwrap() = Some(Out { code: Some(1), stdout: String::new(), stderr: "gh auth login".into() });
        p.restart();
        let s = p.save();
        assert_eq!((s.trouble, s.trouble_since), (Some(Trouble::SignedOut), since));
        *hub.gh.lock().unwrap() = None;
        hub.offline.store(false, SeqCst);
        assert_eq!((p.save().trouble_since, p.b.look().trouble), (0, None));
        // a new one starts at its own time
        hub.offline.store(true, SeqCst);
        assert!(p.put(".claude/CLAUDE.md", "2").save().trouble_since > since);
        assert_eq!(p.b.set(None, false).unwrap().trouble_since, 0);
    }

    #[test]
    fn the_copy_on_this_pc_can_be_deleted() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        p.put(".claude/hooks/h1.js", "changed").save();
        let (there, mine) = (tip(&bare), p.home.join(".claude/hooks/h1.js"));
        assert!(p.b.delete_copy().is_err(), "only while the backup is off");
        assert!(p.repo().is_dir() && p.b.look().copy);
        p.b.set(None, false).unwrap();
        // left by a Nova that was ended in the middle of a write
        fs::write(p.data.join(format!(".{SEEN}.nova-replace-12-0.tmp")), "x").unwrap();
        let s = p.b.delete_copy().unwrap();
        assert_eq!((s.on, s.copy, s.saved_at, s.repo.as_deref()), (false, false, 0, Some("me/mine")));
        assert_eq!((s.left_out, s.trouble), (vec![], None));
        let mut left: Vec<String> = fs::read_dir(&p.data).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, [STATE, LOCK]);
        assert!(mine.is_file() && tip(&bare) == there);
        assert_eq!(p.b.delete_copy().unwrap().saved_at, 0, "nothing is there any more");
        // on again: it goes on in the same repository, as the same PC
        p.restart();
        p.b.set(None, true).unwrap();
        p.del(".claude/hooks/h2.js").put(".claude/hooks/h3.js", "new");
        let s = p.save();
        assert_eq!((s.trouble, s.decide, tip(&bare)), (None, None, p.head()));
        assert_eq!(at(&bare, "main", "home/.claude/hooks/h3.js").as_deref(), Some("new"));
        assert_eq!(git(&bare, &["merge-base", "main", &there]), there, "nothing was thrown away on GitHub");
    }

    #[cfg(windows)]
    #[test]
    fn an_own_skill_that_is_a_link_is_named() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let away = d.path().join("away");
        fs::create_dir(&away).unwrap();
        fs::write(away.join("SKILL.md"), "x").unwrap();
        p.put(".agents/.skill-lock.json", r#"{"skills":{"known":{"source":"me/skills"}}}"#).put(".agents/skills/known/SKILL.md", "x");
        p.put(".claude/skills/own/SKILL.md", "x").put(".codex/skills/own/SKILL.md", "x");
        for link in [".claude/skills/known", ".claude/skills/mine", ".codex/skills/other"] {
            files::tests::junction(&p.home.join(link), &away);
        }
        let s = p.save();
        let left: Vec<_> = s.left_out.iter().map(|l| (l.rel.as_str(), l.why)).collect();
        assert_eq!(left, [(".claude/skills/mine", Why::Link), (".codex/skills/other", Why::Link)]);
        assert_eq!(p.b.place(".claude/skills/mine").unwrap(), p.home.join(".claude").join("skills").join("mine"));
        assert_eq!(serde_json::to_value(Why::Link).unwrap(), "link");
        p.b.set(Some(Part::CodexHooks), false).unwrap();
        assert_eq!(p.b.look().left_out.len(), 1);
        fs::remove_dir(p.home.join(".claude/skills/mine")).unwrap();
        assert_eq!(p.save().left_out.len(), 0);
    }

    /// The repository's own config stands in for the user's here.
    #[test]
    fn the_users_git_settings_change_nothing() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.save();
        let ran = d.path().join("ran");
        let command = format!("touch '{}'", ran.to_str().unwrap().replace('\\', "/"));
        for (key, value) in [
            ("commit.gpgSign", "true"),
            ("gpg.program", "no-such-program"),
            ("core.autocrlf", "true"),
            ("core.excludesFile", "ignored"),
            ("hook.mine.command", &command),
        ] {
            git(&p.repo(), &["config", key, value]);
        }
        for event in ["pre-push", "reference-transaction", "post-index-change", "pre-commit"] {
            git(&p.repo(), &["config", "--add", "hook.mine.event", event]);
            fs::create_dir_all(p.repo().join(".git/hooks")).unwrap();
            fs::write(p.repo().join(".git/hooks").join(event), format!("#!/bin/sh\n{command}\n")).unwrap();
        }
        fs::write(p.repo().join("ignored"), "*\n").unwrap();
        fs::remove_file(&ran).unwrap_or_default(); // the lines above are Git calls, too
        p.put(".claude/hooks/h1.js", "a\r\nb\nc");
        assert_eq!(p.b.connect(Some("me/mine")).unwrap().trouble, None);
        assert!(!ran.exists(), "a hook ran");
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").unwrap(), "a\r\nb\nc");
    }

    #[test]
    fn a_big_first_save_comes_in_pieces() {
        let (d, hub) = world();
        let p = bare_pc(&d, &hub, "a", true);
        for i in 0..5 {
            p.put(&format!(".claude/hooks/b{i}.md"), &"x ".repeat(1500));
        }
        let saved = || (0..5).filter(|i| p.saved(&format!(".claude/hooks/b{i}.md")).is_some()).count();
        p.save();
        assert_eq!(saved(), 2);
        p.b.tick().unwrap();
        assert_eq!(saved(), 4);
        p.b.tick().unwrap();
        assert_eq!((saved(), p.count()), (5, 3));
    }

    #[test]
    fn two_novas_do_not_save_at_once() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let other = fs::File::create(p.data.join(LOCK)).unwrap();
        other.lock().unwrap();
        assert_eq!((p.save().trouble, p.count()), (None, 0));
        // a switch does not wait for a save
        assert!(!p.b.set(None, false).unwrap().on);
        p.b.set(None, true).unwrap();
        drop(other);
        p.save();
        assert_eq!(p.count(), 1);
    }

    #[test]
    fn names_that_change_in_kind_or_case_are_saved() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".claude/hooks/Big.js", "big").put(".claude/hooks/x", "a file").put(".claude/hooks/[a] b.js", "odd");
        p.save();
        fs::rename(p.home.join(".claude/hooks/Big.js"), p.home.join(".claude/hooks/big.js")).unwrap();
        p.del(".claude/hooks/x").put(".claude/hooks/x/a.js", "in a folder");
        assert_eq!(p.save().trouble, None);
        let all = names(&p.repo(), "HEAD");
        let has = |n: &str| all.iter().any(|a| a == &format!("home/.claude/hooks/{n}"));
        assert!(has("big.js") && !has("Big.js") && has("x/a.js") && !has("x") && has("[a] b.js"), "{all:?}");
        fs::remove_dir_all(p.home.join(".claude/hooks/x")).unwrap();
        p.put(".claude/hooks/x", "a file again");
        p.save();
        assert_eq!(p.saved(".claude/hooks/x").unwrap(), "a file again");
    }

    #[test]
    fn an_internal_repo_is_not_private() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.save();
        // GitHub calls an internal repo private, too; and what it does not say is no yes
        for visibility in ["INTERNAL", "", "SOMETHING"] {
            hub.show(visibility);
            assert!(p.b.connect(Some("me/mine")).is_err(), "{visibility}");
        }
        assert_eq!(git(&bare, &["for-each-ref"]), "");
        hub.show("PRIVATE");
        p.b.connect(Some("me/mine")).unwrap();
        hub.show("INTERNAL");
        p.put(".claude/CLAUDE.md", "private notes");
        assert_eq!(p.save().trouble, Some(Trouble::NotPrivate));
        // the list to pick from: newest first
        let names: Vec<String> = p.b.repos().unwrap().into_iter().map(|r| r.name).collect();
        assert_eq!(names, ["me/new", "me/old"]);
        let dev = bare_pc(&d, &hub, "dev", false);
        hub.calls();
        assert!(dev.b.repos().is_err() && hub.calls().is_empty());
    }

    /// What was saved here before Connect stays here, unless it is on this PC now and its part is on.
    #[test]
    fn a_takeover_uploads_nothing_of_a_part_that_is_off() {
        let (d, hub) = world();
        let (bare, _) = script_repo(&d, &hub);
        let p = pc(&d, &hub, "a");
        p.save();
        p.b.set(Some(Part::CodexRules), false).unwrap();
        p.b.set(Some(Part::ClaudeHooks), false).unwrap();
        p.b.connect(Some("me/claude-config")).unwrap();
        assert_eq!(p.b.use_this_pc().unwrap().trouble, None);
        for repo in [p.repo(), bare.clone()] {
            assert_eq!(at(&repo, "HEAD", "home/.codex/AGENTS.md"), None);
            assert_eq!(at(&repo, "HEAD", "home/.claude/hooks/h2.js"), None);
            // GitHub's own copy is not touched
            assert_eq!(at(&repo, "HEAD", "home/.claude/hooks/h1.js").as_deref(), Some("old hook"));
        }
        assert!(!ever(&bare, "master").iter().any(|n| n.starts_with("home/.codex/")));
        assert_eq!(git(&bare, &["rev-list", "--count", "master"]), "2", "one commit on top of GitHub's");
        assert_eq!(at(&p.repo(), "refs/nova/before-connect", "home/.codex/AGENTS.md").as_deref(), Some("agents"));
        // on again: then it goes there
        p.b.set(Some(Part::CodexRules), true).unwrap();
        p.save();
        assert_eq!(at(&bare, "master", "home/.codex/AGENTS.md").as_deref(), Some("agents"));
    }

    /// All that GitHub has, in every commit.
    fn everything(bare: &Path) -> String {
        git(bare, &["log", "--all", "-p", "--root", "-m", "--format=%s"])
    }

    #[test]
    fn a_first_connect_uploads_only_what_is_here_now_and_on() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let note = ".claude/projects/p/memory/MEMORY.md";
        p.put(note, "a private note").put(".claude/hooks/old.js", "deleted long ago").put(".claude/hooks/new.js", "the first version").save();
        p.del(".claude/hooks/old.js").put(".claude/hooks/new.js", "the second version").save();
        p.del(".claude/hooks/h0.js"); // gone since the last look
        p.b.set(Some(Part::ClaudeMemory), false).unwrap();
        let before = p.head();
        let bare = hub.make("me/mine", "main");
        let s = p.b.connect(Some("me/mine")).unwrap();
        assert_eq!((s.trouble, s.decide, tip(&bare)), (None, None, p.head()));
        assert!(s.saved_at > 0 && s.uploaded_at > 0);
        assert_eq!(git(&bare, &["rev-list", "--count", "main"]), "1");
        let all = everything(&bare);
        for old in ["a private note", "MEMORY.md", "deleted long ago", "the first version", "hook 0 of a"] {
            assert!(!all.contains(old), "{old} is on GitHub");
        }
        assert!(all.contains("the second version") && all.contains("hook 1 of a"));
        // nothing of it is lost here
        assert_eq!(git(&p.repo(), &["rev-parse", "refs/nova/before-connect"]), before);
        assert_eq!(at(&p.repo(), "refs/nova/before-connect", &format!("home/{note}")).as_deref(), Some("a private note"));
        // and the looks after it take nothing out of the old commits
        p.put(".claude/CLAUDE.md", "goes on").save();
        assert_eq!((git(&bare, &["rev-list", "--count", "main"]).as_str(), tip(&bare)), ("2", p.head()));
        assert!(!everything(&bare).contains("a private note"));
    }

    #[test]
    fn a_saved_copy_with_a_key_does_not_get_out() {
        let (d, hub) = world();
        let key = "q7".repeat(10);
        // an older Nova saved it, with weaker patterns: put into the repository by hand
        let old = |p: &Pc| {
            let work = p.repo();
            fs::create_dir_all(work.join("home/.claude/hooks")).unwrap();
            fs::write(work.join("home/.claude/hooks/h1.js"), format!("token: \"{key}\"")).unwrap();
            git(&work, &["add", "-f", "home/.claude/hooks/h1.js"]);
            git(&work, &["commit", "-q", "-m", "old"]);
        };
        let (bare, _) = script_repo(&d, &hub);
        for (name, there) in [("me/claude-config", bare), ("me/mine", hub.make("me/mine", "main"))] {
            let p = pc(&d, &hub, &name.replace('/', "-"));
            p.save();
            old(&p);
            p.put(".claude/hooks/h1.js", &format!("token: \"{key}\" // changed"));
            if p.b.connect(Some(name)).unwrap().decide.is_some() {
                p.b.use_this_pc().unwrap();
            }
            let s = p.save();
            assert_eq!((s.trouble, tip(&there)), (None, p.head()));
            assert_eq!(s.left_out.iter().map(|l| l.rel.as_str()).collect::<Vec<_>>(), [".claude/hooks/h1.js"]);
            assert!(!everything(&there).contains(&key), "{name}");
        }
    }

    /// The question was never answered, and the repository is empty by now. The same for one that is emptied later.
    #[test]
    fn an_emptied_repo_gets_no_old_commits() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let empty = |name: &str| {
            fs::remove_dir_all(hub.repo(name)).unwrap();
            hub.make(name, "main")
        };
        script_repo(&d, &hub);
        p.put(".claude/hooks/old.js", "deleted long ago").save();
        p.del(".claude/hooks/old.js").save();
        assert_eq!(p.b.connect(Some("me/claude-config")).unwrap().decide, Some(Decide::Script));
        let bare = empty("me/claude-config");
        let s = p.b.connect(Some("me/claude-config")).unwrap();
        assert_eq!((s.decide, s.trouble, tip(&bare)), (None, None, p.head()));
        assert!(!everything(&bare).contains("deleted long ago"));
        p.put(".claude/CLAUDE.md", "one version").save();
        let bare = empty("me/claude-config");
        p.put(".claude/CLAUDE.md", "another version");
        assert_eq!(p.save().trouble, None);
        assert_eq!((git(&bare, &["rev-list", "--count", "main"]).as_str(), tip(&bare)), ("1", p.head()));
        assert!(!everything(&bare).contains("one version"));
    }

    /// A PC that lost its setup must not take the good copy away from the user's eyes.
    #[test]
    fn a_broken_setup_is_not_the_first_upload() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        let (bare, head) = (hub.make("me/mine", "main"), p.head());
        for i in 0..6 {
            p.del(&format!(".claude/hooks/h{i}.js"));
        }
        assert_eq!(p.b.connect(Some("me/mine")), Err(says(Trouble::FilesGone)));
        // nothing is here at all
        for dir in [".claude", ".codex"] {
            fs::remove_dir_all(p.home.join(dir)).unwrap();
        }
        assert!(p.b.connect(Some("me/mine")).is_err());
        assert_eq!((p.head(), p.b.look().repo, git(&bare, &["for-each-ref"])), (head, None, String::new()));
        // a new PC has nothing to lose
        let q = bare_pc(&d, &hub, "new", true);
        assert_eq!(q.b.connect(Some("me/mine")).unwrap().trouble, None);
        assert_eq!(git(&bare, &["for-each-ref"]), "");
        q.put(".claude/CLAUDE.md", "the first rules").save();
        assert_eq!(tip(&bare), q.head());
    }

    #[test]
    fn what_is_not_uploaded_yet_stays_here_when_its_part_is_turned_off() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        hub.offline.store(true, SeqCst);
        p.put(".claude/hooks/h1.js", "a newer hook 1").put(".claude/hooks/h2.js", "a newer hook 2").del(".claude/hooks/h3.js");
        p.save();
        p.b.set(Some(Part::ClaudeHooks), false).unwrap();
        hub.edit("me/mine", &[("README.md", Some("x")), ("home/.claude/hooks/h2.js", Some("changed there")), ("home/.claude/hooks/h4.js", None)]);
        hub.offline.store(false, SeqCst);
        assert_eq!(p.save().trouble, None);
        for (path, body) in [
            ("README.md", Some("x")),
            ("home/.claude/hooks/h1.js", Some("hook 1 of a")),
            ("home/.claude/hooks/h2.js", Some("changed there")),
            ("home/.claude/hooks/h3.js", Some("hook 3 of a")),
            ("home/.claude/hooks/h4.js", None),
            ("home/.claude/CLAUDE.md", Some("rules")),
        ] {
            assert_eq!(at(&bare, "HEAD", path).as_deref(), body, "{path}");
        }
        assert!(!everything(&bare).contains("a newer hook"), "not in an older commit either");
        // the same without a change on GitHub, and in a first upload that failed
        p.b.set(Some(Part::ClaudeHooks), true).unwrap();
        p.save();
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").as_deref(), Some("a newer hook 1"));
        hub.offline.store(true, SeqCst);
        p.put(".codex/AGENTS.md", "not for GitHub").save();
        p.b.set(Some(Part::CodexRules), false).unwrap();
        hub.offline.store(false, SeqCst);
        assert_eq!(p.save().trouble, None);
        assert_eq!(tip(&bare), p.head());
        assert!(!everything(&bare).contains("not for GitHub"));
        let q = pc(&d, &hub, "q");
        let first = hub.make("me/first", "main");
        *hub.hurry.lock().unwrap() = "push";
        assert!(q.b.connect(Some("me/first")).unwrap().trouble.is_some());
        q.b.set(Some(Part::CodexRules), false).unwrap();
        *hub.hurry.lock().unwrap() = "";
        assert_eq!(q.b.save_now(false).unwrap().trouble, None);
        assert_eq!((git(&first, &["rev-list", "--count", "main"]).as_str(), at(&first, "main", "home/.codex/AGENTS.md")), ("1", None));
    }

    /// After a kill or an update of Nova, what is saved is not known until the files were read again.
    #[test]
    fn the_last_clean_copy_survives_doubt() {
        let (d, hub) = world();
        let key = format!("token: \"{}\"", "q7".repeat(10));
        let doubt = |p: &Pc| {
            let mut seen: serde_json::Value = serde_json::from_slice(&fs::read(p.data.join(SEEN)).unwrap()).unwrap();
            seen["busy"] = true.into();
            fs::write(p.data.join(SEEN), seen.to_string()).unwrap();
        };
        let (a, b) = (pc(&d, &hub, "a"), pc(&d, &hub, "b"));
        let bare = hub.make("me/mine", "main");
        a.b.connect(Some("me/mine")).unwrap();
        b.save();
        b.put(".claude/hooks/h1.js", &key).save();
        b.b.connect(Some("me/mine")).unwrap();
        let theirs = tip(&bare);
        doubt(&b);
        assert_eq!(b.b.use_this_pc().unwrap().trouble, None);
        // it cannot be uploaded as it is now, so GitHub's copy stays
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of a");
        // already in the first commit, not only once the files were read again
        let first = git(&bare, &["rev-list", "--reverse", &format!("{theirs}..HEAD")]).lines().next().unwrap().to_string();
        assert_eq!(at(&bare, &first, "home/.claude/hooks/h2.js").unwrap(), "hook 2 of b");
        // a merge keeps the last clean copy of this PC
        b.put(".claude/hooks/h1.js", "hook 1 of b").save();
        b.put(".claude/hooks/h1.js", &key).save();
        hub.edit("me/mine", &[("home/.claude/hooks/h1.js", Some("from there"))]);
        doubt(&b);
        b.put(".claude/CLAUDE.md", "new rules");
        assert_eq!(b.save().trouble, None);
        assert_eq!(at(&bare, "HEAD", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of b");
    }

    #[test]
    fn a_folder_spelled_in_another_case_is_saved_once() {
        let (d, hub) = world();
        let (a, b) = (pc(&d, &hub, "a"), pc(&d, &hub, "b"));
        let bare = hub.make("me/mine", "main");
        let (low, up) = (".claude/projects/c--X/memory/M.md", ".claude/projects/C--X/memory/M.md");
        let all = |repo: &Path| -> Vec<String> { names(repo, "HEAD").into_iter().filter(|n| n.contains("/projects/")).collect() };
        a.put(low, "of a");
        b.put(up, "of b").save();
        a.b.connect(Some("me/mine")).unwrap();
        b.b.connect(Some("me/mine")).unwrap();
        assert_eq!(b.b.use_this_pc().unwrap().trouble, None);
        assert_eq!(all(&bare), [format!("home/{up}")]);
        b.put(up, "newer, of b").save();
        assert_eq!((all(&bare).len(), at(&bare, "HEAD", &format!("home/{up}")).as_deref()), (1, Some("newer, of b")));
        // back, with that part off: the copy there stays, and is replaced when the part is on again
        a.b.set(Some(Part::ClaudeMemory), false).unwrap();
        a.b.use_this_pc().unwrap();
        assert_eq!((all(&bare), all(&a.repo())), (vec![format!("home/{up}")], vec![format!("home/{up}")]));
        a.b.set(Some(Part::ClaudeMemory), true).unwrap();
        a.save();
        assert_eq!((all(&bare), at(&bare, "HEAD", &format!("home/{low}")).as_deref()), (vec![format!("home/{low}")], Some("of a")));
        // renamed on this PC
        fs::rename(a.home.join(".claude/projects/c--X"), a.home.join(".claude/projects/C--X")).unwrap();
        a.put(up, "after the new name").save();
        assert_eq!((all(&bare), at(&bare, "HEAD", &format!("home/{up}")).as_deref()), (vec![format!("home/{up}")], Some("after the new name")));
    }

    #[test]
    fn fetch_and_push_go_to_this_address_with_the_sign_in_of_gh() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        p.put(".claude/CLAUDE.md", "changed").save();
        let calls = hub.calls();
        // the private check is about github.com, where the push goes, whatever host `gh` is set to
        let views: Vec<&String> = calls.iter().filter(|c| c.starts_with("gh repo view ")).collect();
        assert!(!views.is_empty() && views.iter().all(|c| c.starts_with("gh repo view github.com/me/mine ")), "{views:?}");
        let to = hub.dir.join("me/mine").to_str().unwrap().to_string();
        for word in [" fetch ", " push "] {
            let found: Vec<&String> = calls.iter().filter(|c| c.starts_with("git ") && c.contains(word)).collect();
            assert!(!found.is_empty(), "{word}");
            for c in found {
                for part in [
                    "-c credential.helper= -c credential.helper=!gh auth git-credential ".to_string(),
                    format!("-c url.{to}.insteadOf={to} "),
                    format!("-c url.{to}.pushInsteadOf={to} "),
                    format!(" -- {to} "),
                ] {
                    assert!(c.contains(&part), "{part} is not in {c}");
                }
                assert!(!c.contains("force") && !c.contains(":+") && !c.contains(" -f "), "{c}");
            }
        }
        // a rule for exactly this address would still win: then nothing is sent
        let was = tip(&bare);
        let other = hub.make("me/other", "main");
        fs::write(hub.config(), format!("[url {:?}]\npushInsteadOf = {to:?}\n", other.to_str().unwrap())).unwrap();
        p.put(".claude/CLAUDE.md", "changed again");
        assert_eq!(p.save().trouble, Some(Trouble::UploadFailed));
        assert_eq!((tip(&bare), git(&other, &["for-each-ref"])), (was, String::new()));
    }

    #[test]
    fn a_git_call_that_takes_too_long_is_tried_again() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        for (word, trouble) in [("add", Trouble::SaveFailed), ("fetch", Trouble::UploadFailed), ("push", Trouble::UploadFailed)] {
            *hub.hurry.lock().unwrap() = word;
            p.put(".claude/CLAUDE.md", &format!("before a slow {word}"));
            assert_eq!(p.save().trouble, Some(trouble), "{word}");
            *hub.hurry.lock().unwrap() = "";
            // an upload waits an hour, but not for a click
            let s = if word == "push" { p.b.save_now(false).unwrap() } else { p.save() };
            assert_eq!(s.trouble, None, "{word}");
            assert_eq!(at(&bare, "HEAD", "home/.claude/CLAUDE.md").unwrap(), format!("before a slow {word}"));
        }
    }

    #[test]
    fn a_state_of_another_nova_keeps_what_can_be_read() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        let state = || -> serde_json::Value { serde_json::from_slice(&fs::read(p.data.join(STATE)).unwrap()).unwrap() };
        let odd = r#"{"on":false,"off":["claudeHooks","aNewPart"],"pc":"an-id","repo":"me/mine","branch":5,"savedAt":7,
            "leftOut":[{"rel":"x","why":"aNewWhy","path":"x"}],"trouble":"aNewTrouble","decide":null}"#;
        fs::write(p.data.join(STATE), odd).unwrap();
        let s = p.b.look();
        assert_eq!((s.on, &s.off[..], s.repo.as_deref(), s.saved_at), (false, &[Part::ClaudeHooks][..], Some("me/mine"), 7));
        assert_eq!((s.left_out, s.trouble, s.decide), (vec![], None, None));
        p.b.set(Some(Part::ClaudeMemory), false).unwrap();
        assert_eq!((state()["pc"].as_str(), state()["repo"].as_str(), &state()["on"]), (Some("an-id"), Some("me/mine"), &false.into()));
        // something waits for the user, whatever it is: nothing is uploaded
        fs::write(p.data.join(STATE), odd.replace(r#""decide":null"#, r#""decide":"aNewQuestion""#)).unwrap();
        assert!(p.b.look().decide.is_some());
        // no JSON at all: what Nova last read
        fs::write(p.data.join(STATE), "{\"on\":").unwrap();
        assert!(!p.b.look().on);
        p.b.set(Some(Part::ClaudeMemory), true).unwrap();
        assert_eq!((state()["pc"].as_str(), &state()["on"]), (Some("an-id"), &false.into()));

        // one file's entry that cannot be read costs no other one
        p.b.set(None, true).unwrap();
        p.b.set(Some(Part::ClaudeHooks), true).unwrap();
        p.save();
        p.restart();
        let mut seen: serde_json::Value = serde_json::from_slice(&fs::read(p.data.join(SEEN)).unwrap()).unwrap();
        seen["files"][".claude/hooks/h1.js"]["out"] = "aNewWhy".into();
        fs::write(p.data.join(SEEN), seen.to_string()).unwrap();
        p.del(".claude/hooks/h1.js").del(".claude/hooks/h2.js").save();
        assert_eq!((p.saved(".claude/hooks/h1.js"), p.saved(".claude/hooks/h2.js")), (None, None));
    }

    /// Nova started from a Git hook has these. The test starts itself again with them.
    #[test]
    fn git_does_not_get_the_variables_of_novas_own_start() {
        const AGAIN: &str = "NOVA_TEST_BACKUP_AGAIN";
        if std::env::var_os(AGAIN).is_none() {
            let d = tempfile::tempdir().unwrap();
            let odd = d.path().join("odd").to_str().unwrap().to_string();
            let me = std::env::current_exe().unwrap();
            let args = ["--exact", "agent_backup::tests::git_does_not_get_the_variables_of_novas_own_start"].map(String::from);
            let env = [
                (AGAIN, "1"),
                ("GIT_DIR", odd.as_str()),
                ("GIT_WORK_TREE", &odd),
                ("GIT_INDEX_FILE", &odd),
                ("GIT_OBJECT_DIRECTORY", &odd),
                ("GIT_DEFAULT_HASH", "sha256"),
                ("GIT_DEFAULT_REF_FORMAT", "reftable"),
                ("GIT_AUTHOR_NAME", "Someone"),
                ("GIT_COMMITTER_DATE", "2001-01-01T00:00:00Z"),
                ("GH_HOST", "github.example"),
                ("GH_REPO", "github.example/me/open"),
                ("GH_ENTERPRISE_TOKEN", "x"),
                ("GITHUB_ENTERPRISE_TOKEN", "x"),
            ];
            let r = crate::exec::run_program(me.to_str().unwrap(), &args, None, &env, 120_000);
            assert!(r.code == Some(0) && r.stdout.contains("1 passed"), "{}{}", r.stdout, r.stderr);
            assert!(!Path::new(&odd).exists());
            return;
        }
        // `gh` asks github.com, where the push goes
        let echo = "echo [%GH_HOST%][%GH_REPO%][%GH_ENTERPRISE_TOKEN%][%GITHUB_ENTERPRISE_TOKEN%]";
        let said = store::Programs.run("cmd.exe", &["/d", "/c", echo].map(String::from), None, 60_000).stdout;
        assert_eq!(said.trim(), "[github.com][%GH_REPO%][%GH_ENTERPRISE_TOKEN%][%GITHUB_ENTERPRISE_TOKEN%]");
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let bare = hub.make("me/mine", "main");
        assert_eq!(p.b.connect(Some("me/mine")).unwrap().trouble, None);
        assert_eq!((tip(&bare), names(&bare, "HEAD").len()), (p.head(), 11));
        let by = git(&bare, &["log", "-1", "--format=%an %cd", "--date=format:%Y"]);
        assert!(by.starts_with("The User ") && !by.ends_with("2001"), "{by}");
    }

    #[test]
    fn the_page_gets_camel_case() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let v = serde_json::to_value(p.b.look()).unwrap();
        for key in ["on", "off", "repo", "savedAt", "uploadedAt", "leftOut", "trouble", "decide", "claude", "codex"] {
            assert!(v.get(key).is_some(), "{key}");
        }
        assert_eq!(serde_json::to_value((Trouble::NoGh, Decide::OtherPc)).unwrap(), serde_json::json!(["noGh", "otherPc"]));
    }
}
