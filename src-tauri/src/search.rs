//! Search, part one: the file name index behind Spotlight (Shift twice).
//!
//! Every file under the sidebar root, as a path relative to it, in one arena
//! string with 8-byte entries (offset, length, where the name starts), a hash
//! map from a path's hash to its entry and a count of files per folder (for
//! "is this folder known"), so every change the watcher reports is O(1) apart
//! from removing a whole folder, which is one pass however many folders went.
//! About 100 bytes per file on a C:\Code-like tree. Capped at `MAX_FILES` or
//! `MAX_BYTES`: past that the build stops and the page says so.
//!
//! The build runs on background-priority threads (about half the cores; CPU
//! and disk both yield to everything else) with `ignore`'s parallel walker,
//! skipping version control, dependency, build and cache folders (`SKIP_DIRS`),
//! hidden system folders, the home folder's AppData, Helm's own folders and
//! `.gitignore`d files. Its own `notify` watcher on the root keeps it current:
//! each batch is planned under a read lock (file system calls, walks of new
//! folders) and applied under a short write lock, so queries never wait on the
//! disk. A watcher overflow or a change to the root's `.gitignore` rebuilds it
//! in the background (at most one per `REBUILD_EVERY`, plus one trailing),
//! while the old index keeps answering.
//!
//! A query matches the fuzzy pattern (nucleo, fzf's scoring) against every
//! path on all cores and returns the top N with the matched letters; a match
//! inside the file name ranks higher than one spread over folders.
//!
//! Logged: builds (reason, files, bytes, ms), watcher trouble and slow queries,
//! as counts and times. Never a query: it can hold anything the user typed.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, RwLock};
use std::time::{Duration, Instant};

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use ignore::{DirEntry, WalkBuilder, WalkState};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use nucleo_matcher::pattern::{AtomKind, CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use serde::Serialize;

/// Folders never indexed or searched, at any depth (case ignored): version
/// control, dependencies, build output, caches and virtual environments.
/// (`bin` and `out` are left to `.gitignore`: some projects keep sources there.)
pub const SKIP_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "bower_components",
    ".yarn",
    ".pnpm-store",
    "target",
    "dist",
    "build",
    "obj",
    "coverage",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".turbo",
    ".cache",
    ".parcel-cache",
    ".dart_tool",
    ".gradle",
    "Pods",
    "__pycache__",
    "venv",
    ".venv",
    "site-packages",
    ".tox",
    ".mypy_cache",
    ".pytest_cache",
    "$Recycle.Bin",
    "System Volume Information",
];

/// Quiet time before the watcher reports a batch of changes.
const DEBOUNCE: Duration = Duration::from_millis(200);
/// Changes kept while the index is being built; more than this and the build
/// runs once more instead.
const PENDING_MAX: usize = 200_000;
/// Below this many files one thread is quicker than starting several.
const PARALLEL_FROM: usize = 20_000;
/// The index stops growing past this many files...
pub const MAX_FILES: usize = 2_000_000;
/// ...or this many bytes.
pub const MAX_BYTES: usize = 128 << 20;
/// At most one background rebuild (overflow, root `.gitignore`) per this, plus one trailing.
const REBUILD_EVERY: Duration = Duration::from_secs(45);
/// `.gitignore` matchers kept; past this the cache starts over.
const IGNORES_MAX: usize = 4096;
/// Bytes one file costs besides its path: its entry (8), its share of the path
/// map (a 16-byte slot plus a control byte, at most 7/8 full, a power of two)
/// and of the folder counts (a tree with about ten files per folder; a tree
/// with a folder per file costs up to twice this).
const PER_FILE: usize = 8 + 22 + 10;

pub fn skip_name(name: &str) -> bool {
    SKIP_DIRS.iter().any(|d| name.eq_ignore_ascii_case(d))
}

/// Helm's own folders (log, settings, WebView2 profile; in sandbox mode they sit
/// inside the root): never indexed or searched. Set once at startup.
static OWN: OnceLock<Vec<String>> = OnceLock::new();

pub fn set_own_dirs(dirs: &[PathBuf]) {
    let _ = OWN.set(dirs.iter().map(|d| key(&d.to_string_lossy())).collect());
}

/// A path as a comparable key: lower case, backslashes, no trailing separator.
fn key(p: &str) -> String {
    p.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

fn inside_key(k: &str, d: &str) -> bool {
    k == d || (k.starts_with(d) && k.as_bytes().get(d.len()) == Some(&b'\\'))
}

/// True for one of Helm's own folders or anything inside one.
pub fn own(p: &Path) -> bool {
    let Some(own) = OWN.get() else { return false };
    if own.is_empty() {
        return false;
    }
    let k = key(&p.to_string_lossy());
    own.iter().any(|d| inside_key(&k, d))
}

/// The home folder's AppData (when the root is the home folder, it would be
/// most of the index and none of the user's work).
fn home_appdata(p: &Path) -> bool {
    static H: OnceLock<Option<String>> = OnceLock::new();
    let h = H.get_or_init(|| {
        std::env::var_os("USERPROFILE").map(|h| key(&h.to_string_lossy()) + "\\appdata")
    });
    h.as_deref().is_some_and(|h| key(&p.to_string_lossy()) == h)
}

/// A folder Windows marks hidden and system ($Recycle.Bin, System Volume
/// Information, and the like on other drives).
#[cfg(windows)]
fn hidden_system(e: &DirEntry) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    e.metadata()
        .is_ok_and(|m| m.file_attributes() & (HIDDEN | SYSTEM) == HIDDEN | SYSTEM)
}
#[cfg(not(windows))]
fn hidden_system(_: &DirEntry) -> bool {
    false
}
/// The same for a folder known by its path.
#[cfg(windows)]
fn hidden_system_path(p: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    std::fs::symlink_metadata(p).is_ok_and(|m| m.file_attributes() & 0x6 == 0x6)
}
#[cfg(not(windows))]
fn hidden_system_path(_: &Path) -> bool {
    false
}

/// The walker's folder rule (`walker`'s filter) for one folder by its path, for
/// what reaches the index another way (the watcher, a walk of one folder).
fn folder_excluded(p: &Path) -> bool {
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    skip_name(&name) || own(p) || home_appdata(p) || hidden_system_path(p)
}

/// Whether `rel` lies inside a folder the walker never enters, checked from the
/// root down; `seen` remembers folders within one batch of changes.
fn inside_excluded(root: &Path, rel: &str, seen: &mut HashMap<String, bool>) -> bool {
    let parts: Vec<&str> = rel.split('\\').collect();
    let mut acc = String::new();
    for part in &parts[..parts.len().saturating_sub(1)] {
        if !acc.is_empty() {
            acc.push('\\');
        }
        acc.push_str(part);
        let ex = *seen
            .entry(acc.to_lowercase())
            .or_insert_with(|| folder_excluded(&root.join(&acc)));
        if ex {
            return true;
        }
    }
    false
}

/// Lowers the calling thread to background mode (CPU and disk priority), for
/// the index build: it must never compete with the shells and the page.
pub fn background_thread() {
    #[cfg(windows)]
    {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_BEGIN,
        };
        // SAFETY: only the calling thread's own priority changes; it ends with the thread.
        let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN) };
    }
}

/// Ends background mode on the calling thread (the build's merge runs at normal
/// priority: its memory work should not page slowly).
pub fn foreground_thread() {
    #[cfg(windows)]
    {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_END,
        };
        // SAFETY: only the calling thread's own priority changes.
        let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_END) };
    }
}

/// The walker every search uses: `.gitignore` files are read everywhere
/// (inside a git project or not), dotfiles are kept, `SKIP_DIRS`, hidden
/// system folders, the home folder's AppData and Helm's own folders are never
/// entered, and links are not followed. `parents`: also read the `.gitignore`
/// files above `dir` (a walk of one subfolder of the root). `see_git`: `.git`
/// folders still come out (the caller skips them with `WalkState::Skip`), so
/// the index learns where the git projects are.
pub fn walker(dir: &Path, parents: bool, see_git: bool) -> WalkBuilder {
    let mut b = WalkBuilder::new(dir);
    b.hidden(false)
        .parents(parents)
        .ignore(false)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(false)
        .require_git(false)
        .follow_links(false)
        .filter_entry(move |e| {
            if e.depth() == 0 || !e.file_type().is_some_and(|t| t.is_dir()) {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            if see_git && name.eq_ignore_ascii_case(".git") {
                return true;
            }
            !skip_name(&name) && !own(e.path()) && !home_appdata(e.path()) && !hidden_system(e)
        });
    b
}

/// FNV-1a over the path with ASCII case and separators folded (Windows
/// paths ignore case): equal paths, equal hashes.
const FNV0: u64 = 0xcbf2_9ce4_8422_2325;
fn fnv(h: u64, b: u8) -> u64 {
    let b = if b == b'/' {
        b'\\'
    } else {
        b.to_ascii_lowercase()
    };
    (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
}
fn path_hash(rel: &str) -> u64 {
    rel.bytes().fold(FNV0, fnv)
}
/// Calls `f` with the hash of every folder above `rel` ("a", "a\b" for "a\b\c.txt").
fn folder_hashes(rel: &str, mut f: impl FnMut(u64)) {
    let mut h = FNV0;
    for b in rel.bytes() {
        if b == b'\\' || b == b'/' {
            f(h);
        }
        h = fnv(h, b);
    }
}

/// Equal paths, ignoring ASCII case and the kind of separator; on bytes, so a
/// multi-byte character never splits.
fn same_bytes(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|(x, y)| {
            x.eq_ignore_ascii_case(y) || (matches!(x, b'/' | b'\\') && matches!(y, b'/' | b'\\'))
        })
}
fn same_path(a: &str, b: &str) -> bool {
    same_bytes(a.as_bytes(), b.as_bytes())
}

/// True when `rel` is inside `dir` ("" holds everything).
fn under(rel: &str, dir: &str) -> bool {
    if dir.is_empty() {
        return true;
    }
    let (r, d) = (rel.as_bytes(), dir.as_bytes());
    r.len() > d.len() && matches!(r[d.len()], b'\\' | b'/') && same_bytes(&r[..d.len()], d)
}

/// One file: where its relative path sits in the arena, its length (0 for a
/// removed entry) and where its name starts in it.
#[derive(Clone, Copy, Debug)]
struct Ent {
    off: u32,
    len: u16,
    name: u16,
}

/// The index of one root.
pub struct Index {
    root: PathBuf,
    arena: String,
    ents: Vec<Ent>,
    live: usize,
    /// Path hash -> entry (the first with that hash; a second one goes to `extra`).
    map: HashMap<u64, u32>,
    extra: Vec<u32>,
    /// Folder hash -> files under it.
    dirs: HashMap<u64, u32>,
    /// Git projects (folders holding `.git`), relative to the root ("" for the root itself).
    repos: Vec<String>,
    /// It reached its limit and stopped growing.
    capped: bool,
    max_files: usize,
    max_bytes: usize,
}

/// A scored entry: score, shorter path first on a tie, its index.
type Ranked = (u32, Reverse<u16>, u32);

/// One file found by a name query.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameHit {
    pub path: String,
    /// The path relative to the root.
    pub rel: String,
    /// Where the file name starts in `rel` (UTF-16 units, as the page counts).
    pub name: u32,
    /// The matched letters in `rel` (UTF-16 units).
    pub pos: Vec<u32>,
    /// The git project holding it, as a full path ("" for none).
    pub proj: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameHits {
    pub items: Vec<NameHit>,
    /// How many files matched (the items are the best of them).
    pub total: usize,
    /// Files in the index.
    pub indexed: usize,
    pub ms: f64,
    /// No index yet (it is being built).
    pub building: bool,
}

/// What the watcher changes come to, worked out with the file system before
/// the index is locked for writing (`plan`), then applied at once (`commit`).
#[derive(Debug, Default)]
pub struct Plan {
    /// Paths that are gone (a file, or a folder and everything in it).
    remove: Vec<String>,
    /// Files to add.
    add: Vec<String>,
    /// Files whose name only changed case (the new spelling).
    recase: Vec<String>,
    /// Folders whose name only changed case (the new spelling): every file under them follows.
    recase_dirs: Vec<String>,
    repos_add: Vec<String>,
    repos_remove: Vec<String>,
    /// The root's `.gitignore` changed: build again.
    pub rebuild: bool,
}

impl Index {
    pub fn new(root: &Path) -> Index {
        Index {
            root: root.to_path_buf(),
            arena: String::new(),
            ents: Vec::new(),
            live: 0,
            map: HashMap::new(),
            extra: Vec::new(),
            dirs: HashMap::new(),
            repos: Vec::new(),
            capped: false,
            max_files: MAX_FILES,
            max_bytes: MAX_BYTES,
        }
    }

    pub fn len(&self) -> usize {
        self.live
    }

    pub fn is_empty(&self) -> bool {
        self.live == 0
    }

    pub fn capped(&self) -> bool {
        self.capped
    }

    /// Heap bytes the index holds (arena, entries, maps, projects).
    pub fn bytes(&self) -> usize {
        self.arena.capacity()
            + self.ents.capacity() * std::mem::size_of::<Ent>()
            + map_bytes(&self.map)
            + map_bytes(&self.dirs)
            + self.extra.capacity() * 4
            + self.repos.iter().map(|r| r.capacity() + 24).sum::<usize>()
    }

    fn full(&self) -> bool {
        self.live >= self.max_files || self.arena.len() + self.live * PER_FILE >= self.max_bytes
    }

    fn rel(&self, e: Ent) -> &str {
        &self.arena[e.off as usize..e.off as usize + e.len as usize]
    }

    fn rel_at(&self, i: u32) -> &str {
        self.rel(self.ents[i as usize])
    }

    /// Every live relative path (tests).
    #[cfg(test)]
    pub fn paths(&self) -> Vec<String> {
        self.ents
            .iter()
            .filter(|e| e.len > 0)
            .map(|&e| self.rel(e).to_string())
            .collect()
    }

    pub fn repos(&self) -> Vec<String> {
        self.repos.iter().map(|r| self.abs(r)).collect()
    }

    fn abs(&self, rel: &str) -> String {
        let root = self.root.to_string_lossy();
        let root = root.trim_end_matches(['\\', '/']);
        if rel.is_empty() {
            root.to_string()
        } else {
            format!("{root}\\{rel}")
        }
    }

    pub fn find(&self, rel: &str) -> Option<u32> {
        let h = path_hash(rel);
        if let Some(&i) = self.map.get(&h)
            && same_path(self.rel_at(i), rel)
        {
            return Some(i);
        }
        self.extra
            .iter()
            .copied()
            .find(|&i| same_path(self.rel_at(i), rel))
    }

    pub fn contains(&self, rel: &str) -> bool {
        self.find(rel).is_some()
    }

    /// Adds a file (once); false when it was there already, the path is too
    /// long, or the index is full (then `capped`).
    pub fn add(&mut self, rel: &str) -> bool {
        if rel.is_empty() || self.contains(rel) {
            return false;
        }
        if self.full() {
            self.capped = true;
            return false;
        }
        self.push(rel)
    }

    fn push(&mut self, rel: &str) -> bool {
        let (Ok(len), Ok(off)) = (u16::try_from(rel.len()), u32::try_from(self.arena.len())) else {
            return false;
        };
        let name = rel.rfind(['\\', '/']).map_or(0, |i| i + 1) as u16;
        self.arena.push_str(rel);
        self.ents.push(Ent { off, len, name });
        self.live += 1;
        self.link((self.ents.len() - 1) as u32);
        true
    }

    /// Puts entry `i` into the lookup maps.
    fn link(&mut self, i: u32) {
        let rel = self.rel_at(i);
        let h = path_hash(rel);
        let mut folders = Vec::new();
        folder_hashes(rel, |d| folders.push(d));
        match self.map.entry(h) {
            std::collections::hash_map::Entry::Vacant(v) => {
                v.insert(i);
            }
            std::collections::hash_map::Entry::Occupied(_) => self.extra.push(i),
        }
        for d in folders {
            *self.dirs.entry(d).or_insert(0) += 1;
        }
    }

    fn kill(&mut self, i: u32) {
        let e = self.ents[i as usize];
        if e.len == 0 {
            return;
        }
        let rel = self.rel(e);
        let h = path_hash(rel);
        let mut folders = Vec::new();
        folder_hashes(rel, |d| folders.push(d));
        if self.map.get(&h) == Some(&i) {
            self.map.remove(&h);
            // another entry with the same hash takes its place
            if let Some(pos) = self
                .extra
                .iter()
                .position(|&j| path_hash(self.rel_at(j)) == h)
            {
                let j = self.extra.swap_remove(pos);
                self.map.insert(h, j);
            }
        } else {
            self.extra.retain(|&j| j != i);
        }
        for d in folders {
            if let Some(n) = self.dirs.get_mut(&d) {
                *n -= 1;
                if *n == 0 {
                    self.dirs.remove(&d);
                }
            }
        }
        self.ents[i as usize].len = 0;
        self.live -= 1;
    }

    #[cfg(test)]
    pub fn remove(&mut self, rel: &str) -> bool {
        match self.find(rel) {
            Some(i) => {
                self.kill(i);
                self.maybe_compact();
                true
            }
            None => false,
        }
    }

    /// Removes every file inside any of `dirs` (relative), in one pass; returns how many.
    pub fn remove_under_many(&mut self, dirs: &[String]) -> usize {
        let gone: HashSet<u64> = dirs
            .iter()
            .filter(|d| self.has_under(d))
            .map(|d| path_hash(d))
            .collect();
        let all = dirs.iter().any(|d| d.is_empty());
        if gone.is_empty() && !all {
            return 0;
        }
        let mut doomed = Vec::new();
        for (i, &e) in self.ents.iter().enumerate() {
            if e.len == 0 {
                continue;
            }
            let mut hit = all;
            if !hit {
                folder_hashes(self.rel(e), |d| hit |= gone.contains(&d));
            }
            if hit {
                doomed.push(i as u32);
            }
        }
        for &i in &doomed {
            self.kill(i);
        }
        self.maybe_compact();
        doomed.len()
    }

    #[cfg(test)]
    pub fn remove_under(&mut self, dir: &str) -> usize {
        self.remove_under_many(&[dir.to_string()])
    }

    /// Whether any file inside `dir` is indexed.
    pub fn has_under(&self, dir: &str) -> bool {
        if dir.is_empty() {
            return self.live > 0;
        }
        self.dirs.contains_key(&path_hash(dir))
    }

    /// Removed entries are dropped for good once they are a fifth of the index.
    fn maybe_compact(&mut self) {
        let dead = self.ents.len() - self.live;
        if dead < 1024 || dead * 5 < self.ents.len() {
            return;
        }
        let mut arena = String::with_capacity(self.arena.len() - dead * 8);
        let mut ents = Vec::with_capacity(self.live);
        for &e in &self.ents {
            if e.len == 0 {
                continue;
            }
            let off = arena.len() as u32;
            arena.push_str(self.rel(e));
            ents.push(Ent { off, ..e });
        }
        self.arena = arena;
        self.ents = ents;
        self.relink();
        self.shrink();
    }

    /// Rebuilds the lookup maps from the entries.
    fn relink(&mut self) {
        self.map = HashMap::with_capacity(self.live);
        self.dirs = HashMap::new();
        self.extra = Vec::new();
        for i in 0..self.ents.len() as u32 {
            if self.ents[i as usize].len > 0 {
                self.link(i);
            }
        }
    }

    fn shrink(&mut self) {
        self.arena.shrink_to_fit();
        self.ents.shrink_to_fit();
        self.map.shrink_to_fit();
        self.dirs.shrink_to_fit();
        self.extra.shrink_to_fit();
        self.repos.sort_by_key(|r| r.to_lowercase());
        self.repos.dedup_by(|a, b| same_path(a, b));
    }

    pub fn add_repo(&mut self, rel: &str) {
        if !self.repos.iter().any(|r| same_path(r, rel)) {
            self.repos.push(rel.to_string());
        }
    }

    pub fn remove_repo(&mut self, rel: &str) {
        self.repos.retain(|r| !same_path(r, rel));
    }

    /// The deepest project holding `rel`.
    fn repo_of(&self, rel: &str) -> Option<&str> {
        self.repos
            .iter()
            .filter(|r| r.is_empty() || under(rel, r))
            .max_by_key(|r| r.len())
            .map(String::as_str)
    }

    /// Applies a plan; returns how many entries changed.
    pub fn commit(&mut self, p: Plan) -> usize {
        let mut n = 0;
        for r in &p.repos_add {
            self.add_repo(r);
        }
        for r in &p.repos_remove {
            self.remove_repo(r);
        }
        let mut folders = Vec::new();
        for r in &p.remove {
            match self.find(r) {
                Some(i) => {
                    self.kill(i);
                    n += 1;
                }
                None => folders.push(r.clone()),
            }
        }
        n += self.remove_under_many(&folders);
        for r in &p.add {
            n += usize::from(self.add(r));
        }
        for r in &p.recase {
            if let Some(i) = self.find(r)
                && self.rel_at(i) != r
            {
                self.kill(i);
                self.push(r);
                n += 1;
            }
        }
        for d in &p.recase_dirs {
            n += self.recase_under(d);
        }
        self.maybe_compact();
        n
    }

    /// Files under folder `real` spelled with another case of it take its spelling.
    fn recase_under(&mut self, real: &str) -> usize {
        if !self.has_under(real) {
            return 0;
        }
        let mut moved = Vec::new();
        for (i, &e) in self.ents.iter().enumerate() {
            if e.len == 0 {
                continue;
            }
            let r = self.rel(e);
            // `under` makes the byte after the folder a separator, so this is a character boundary
            if under(r, real) && &r.as_bytes()[..real.len()] != real.as_bytes() {
                moved.push((i as u32, format!("{real}{}", &r[real.len()..])));
            }
        }
        for (i, new) in &moved {
            self.kill(*i);
            self.push(new);
        }
        moved.len()
    }

    /// The `limit` best files for `q` (fuzzy, case ignored; spaces split it into
    /// words that must all match), and how many matched. `recent`: full paths of
    /// recently opened files, which rank a little higher.
    pub fn query(&self, q: &str, limit: usize, recent: &[String]) -> (Vec<NameHit>, usize) {
        let q = q.replace('/', "\\");
        let pat = Pattern::new(
            q.trim(),
            CaseMatching::Ignore,
            Normalization::Smart,
            AtomKind::Fuzzy,
        );
        if pat.atoms.is_empty() || self.is_empty() {
            return (Vec::new(), 0);
        }
        let ql = q.trim().to_lowercase();
        let recent: Vec<u64> = recent
            .iter()
            .filter_map(|p| rel_of(&self.root, Path::new(p)))
            .map(|r| path_hash(&r))
            .collect();
        let n = self.ents.len();
        let threads = if n < PARALLEL_FROM {
            1
        } else {
            std::thread::available_parallelism()
                .map_or(4, |n| n.get())
                .clamp(1, 16)
        };
        let chunk = n.div_ceil(threads);
        let scan = |from: usize, to: usize| -> (Vec<Ranked>, usize) {
            let mut m = Matcher::new(Config::DEFAULT.match_paths());
            let mut buf: Vec<char> = Vec::new();
            let mut nbuf: Vec<char> = Vec::new();
            let mut heap: BinaryHeap<Reverse<Ranked>> = BinaryHeap::new();
            let mut count = 0usize;
            for i in from..to {
                let e = self.ents[i];
                if e.len == 0 {
                    continue;
                }
                let s = self.rel(e);
                let Some(score) = pat.score(utf32(s, &mut buf), &mut m) else {
                    continue;
                };
                count += 1;
                let name = &s[e.name as usize..];
                let mut sc = score;
                if let Some(ns) = pat.score(utf32(name, &mut nbuf), &mut m) {
                    sc += ns;
                    let nl = name.to_lowercase();
                    let stem = nl.split('.').next().unwrap_or("");
                    if nl == ql || stem == ql {
                        sc += 120;
                    } else if nl.starts_with(&ql) {
                        sc += 40;
                    }
                }
                if !recent.is_empty() && recent.contains(&path_hash(s)) {
                    sc += 60;
                }
                let item = (sc, Reverse(e.len), i as u32);
                if heap.len() < limit {
                    heap.push(Reverse(item));
                } else if let Some(Reverse(min)) = heap.peek()
                    && item > *min
                {
                    heap.pop();
                    heap.push(Reverse(item));
                }
            }
            (heap.into_iter().map(|Reverse(x)| x).collect(), count)
        };
        let parts: Vec<(Vec<Ranked>, usize)> = if threads == 1 {
            vec![scan(0, n)]
        } else {
            std::thread::scope(|s| {
                let hs: Vec<_> = (0..threads)
                    .map(|t| {
                        let scan = &scan;
                        s.spawn(move || scan(t * chunk, ((t + 1) * chunk).min(n)))
                    })
                    .collect();
                hs.into_iter()
                    .map(|h| h.join().unwrap_or_default())
                    .collect()
            })
        };
        let total = parts.iter().map(|p| p.1).sum();
        let mut best: Vec<Ranked> = parts.into_iter().flat_map(|p| p.0).collect();
        best.sort_unstable_by(|a, b| b.cmp(a));
        best.truncate(limit);

        let mut m = Matcher::new(Config::DEFAULT.match_paths());
        let mut buf: Vec<char> = Vec::new();
        let mut idx: Vec<u32> = Vec::new();
        let items = best
            .into_iter()
            .map(|(_, _, i)| {
                let e = self.ents[i as usize];
                let s = self.rel(e);
                let name_chars = s[..e.name as usize].chars().count() as u32;
                idx.clear();
                // the letters inside the name when the name matches on its own, else along the path
                let on_name = pat
                    .indices(utf32(&s[e.name as usize..], &mut buf), &mut m, &mut idx)
                    .is_some();
                if on_name {
                    idx.iter_mut().for_each(|x| *x += name_chars);
                } else {
                    idx.clear();
                    let _ = pat.indices(utf32(s, &mut buf), &mut m, &mut idx);
                }
                idx.sort_unstable();
                idx.dedup();
                NameHit {
                    path: self.abs(s),
                    rel: s.to_string(),
                    name: utf16_at(s, name_chars),
                    pos: idx.iter().map(|&c| utf16_at(s, c)).collect(),
                    proj: self.repo_of(s).map(|r| self.abs(r)).unwrap_or_default(),
                }
            })
            .collect();
        (items, total)
    }
}

/// What a hash map holds: a power-of-two number of slots (at most 7/8 used),
/// each the key and value plus one control byte, and a group of control bytes.
fn map_bytes<K, V>(m: &HashMap<K, V>) -> usize {
    if m.capacity() == 0 {
        return 0;
    }
    let slots = (m.capacity() * 8 / 7).next_power_of_two();
    slots * (std::mem::size_of::<(K, V)>() + 1) + 16
}

/// The haystack nucleo matches: bytes for ASCII, else one entry per char (so
/// the indices it returns are char indices).
fn utf32<'a>(s: &'a str, buf: &'a mut Vec<char>) -> Utf32Str<'a> {
    if s.is_ascii() {
        Utf32Str::Ascii(s.as_bytes())
    } else {
        buf.clear();
        buf.extend(s.chars());
        Utf32Str::Unicode(buf)
    }
}

/// The UTF-16 offset of char `c` in `s`.
fn utf16_at(s: &str, c: u32) -> u32 {
    s.chars()
        .take(c as usize)
        .map(|ch| ch.len_utf16() as u32)
        .sum()
}

/// `p` relative to `root` ("" never: the root itself is not a file), case
/// ignored. Compared as bytes, so a path whose multi-byte characters straddle
/// the root's length is simply not inside it.
pub fn rel_of(root: &Path, p: &Path) -> Option<String> {
    let r = root.to_string_lossy();
    let r = r.trim_end_matches(['\\', '/']);
    let s = p.to_string_lossy();
    let (rb, sb) = (r.as_bytes(), s.as_bytes());
    if sb.len() <= rb.len() + 1
        || !matches!(sb[rb.len()], b'\\' | b'/')
        || !same_bytes(&sb[..rb.len()], rb)
    {
        return None;
    }
    // the byte after the root is a separator (ASCII), so this is a character boundary
    Some(s[rb.len() + 1..].replace('/', "\\"))
}

fn parent_rel(rel: &str) -> String {
    rel.rfind('\\')
        .map_or(String::new(), |i| rel[..i].to_string())
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// What one walker thread collects.
#[derive(Default)]
struct Collected {
    arena: String,
    ents: Vec<(u32, u16, u16)>,
    repos: Vec<String>,
}

/// One walker thread's visitor state: handed over for the merge when the thread ends.
struct Part {
    data: Collected,
    out: Arc<Mutex<Vec<Collected>>>,
}

impl Drop for Part {
    fn drop(&mut self) {
        let d = std::mem::take(&mut self.data);
        if !d.ents.is_empty() || !d.repos.is_empty() {
            lock(&self.out).push(d);
        }
    }
}

/// The build's limits (tests use small ones).
#[derive(Clone, Copy)]
pub struct Limits {
    pub files: usize,
    pub bytes: usize,
    /// Walker threads.
    pub threads: usize,
}

impl Default for Limits {
    fn default() -> Limits {
        let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
        Limits {
            files: MAX_FILES,
            bytes: MAX_BYTES,
            threads: (cores / 2).clamp(1, 8),
        }
    }
}

/// Builds the index of `root` with a parallel walk on background-priority
/// threads; `stop` ends it early (a newer root, Helm closing). Past the limits
/// the walk stops and the index is marked `capped`.
pub fn build(root: &Path, stop: &(dyn Fn() -> bool + Sync), lim: Limits) -> Index {
    let parts: Arc<Mutex<Vec<Collected>>> = Arc::new(Mutex::new(Vec::new()));
    let (files, bytes, capped) = (
        AtomicUsize::new(0),
        AtomicUsize::new(0),
        AtomicBool::new(false),
    );
    walker(root, false, true)
        .threads(lim.threads)
        .build_parallel()
        .run(|| {
            let mut part = Part {
                data: Collected::default(),
                out: parts.clone(),
            };
            let mut low = false;
            let (files, bytes, capped) = (&files, &bytes, &capped);
            Box::new(move |res| {
                if !low {
                    background_thread();
                    low = true;
                }
                if stop() || capped.load(Ordering::Relaxed) {
                    return WalkState::Quit;
                }
                let Ok(e) = res else {
                    return WalkState::Continue;
                };
                if e.depth() == 0 {
                    return WalkState::Continue;
                }
                let Some(rel) = rel_of(root, e.path()) else {
                    return WalkState::Continue;
                };
                let d = &mut part.data;
                if e.file_name().eq_ignore_ascii_case(".git") {
                    d.repos.push(parent_rel(&rel));
                    return WalkState::Skip;
                }
                if !e.file_type().is_some_and(|t| t.is_file()) {
                    return WalkState::Continue;
                }
                let (Ok(len), Ok(off)) = (u16::try_from(rel.len()), u32::try_from(d.arena.len()))
                else {
                    return WalkState::Continue;
                };
                let n = files.fetch_add(1, Ordering::Relaxed) + 1;
                let b =
                    bytes.fetch_add(rel.len() + PER_FILE, Ordering::Relaxed) + rel.len() + PER_FILE;
                if n > lim.files || b > lim.bytes {
                    capped.store(true, Ordering::Relaxed);
                    return WalkState::Quit;
                }
                let name = rel.rfind('\\').map_or(0, |i| i + 1) as u16;
                d.arena.push_str(&rel);
                d.ents.push((off, len, name));
                WalkState::Continue
            })
        });
    foreground_thread();
    let parts = std::mem::take(&mut *lock(&parts));
    let mut idx = Index::new(root);
    idx.max_files = lim.files;
    idx.max_bytes = lim.bytes;
    idx.capped = capped.load(Ordering::Relaxed);
    idx.arena
        .reserve_exact(parts.iter().map(|p| p.arena.len()).sum());
    idx.ents
        .reserve_exact(parts.iter().map(|p| p.ents.len()).sum());
    for mut p in parts {
        let base = idx.arena.len() as u32;
        idx.arena.push_str(&p.arena);
        for &(off, len, name) in &p.ents {
            idx.ents.push(Ent {
                off: base + off,
                len,
                name,
            });
        }
        idx.repos.append(&mut p.repos);
    }
    idx.live = idx.ents.len();
    idx.relink();
    idx.shrink();
    idx
}

/// Every file a walk of `dir` (inside the root) finds, and the projects in it.
fn walk_files(root: &Path, dir: &Path) -> (Vec<String>, Vec<String>) {
    if folder_excluded(dir) {
        return (Vec::new(), Vec::new());
    }
    let found: Mutex<(Vec<String>, Vec<String>)> = Mutex::new((Vec::new(), Vec::new()));
    walker(dir, true, true).threads(2).build_parallel().run(|| {
        let found = &found;
        Box::new(move |e| {
            let Ok(e) = e else { return WalkState::Continue };
            let Some(rel) = rel_of(root, e.path()) else {
                return WalkState::Continue;
            };
            if e.file_name().eq_ignore_ascii_case(".git") {
                lock(found).1.push(parent_rel(&rel));
                return WalkState::Skip;
            }
            if e.file_type().is_some_and(|t| t.is_file()) {
                lock(found).0.push(rel);
            }
            WalkState::Continue
        })
    });
    found.into_inner().unwrap_or_else(|e| e.into_inner())
}

/// `.gitignore` matchers by folder (relative, lower case), read on first use.
#[derive(Default)]
pub struct Ignores(HashMap<String, Option<Gitignore>>);

impl Ignores {
    fn get(&mut self, root: &Path, dir_rel: &str) -> Option<&Gitignore> {
        if self.0.len() > IGNORES_MAX {
            self.0.clear();
        }
        let k = dir_rel.to_lowercase();
        self.0
            .entry(k)
            .or_insert_with(|| {
                let dir = if dir_rel.is_empty() {
                    root.to_path_buf()
                } else {
                    root.join(dir_rel)
                };
                let file = dir.join(".gitignore");
                if !file.is_file() {
                    return None;
                }
                let mut b = GitignoreBuilder::new(&dir);
                // a line it cannot read is skipped; the rest still counts
                let _ = b.add(&file);
                b.build().ok()
            })
            .as_ref()
    }

    fn forget(&mut self, dir_rel: &str) {
        self.0.remove(&dir_rel.to_lowercase());
    }

    /// Whether a `.gitignore` from the root down to `rel`'s folder ignores it
    /// (the deepest one that has a say wins).
    pub fn ignored(&mut self, root: &Path, rel: &str, is_dir: bool) -> bool {
        let parts: Vec<&str> = rel.split('\\').collect();
        if parts[..parts.len().saturating_sub(1)]
            .iter()
            .any(|p| skip_name(p))
            || (is_dir && parts.last().is_some_and(|p| skip_name(p)))
        {
            return true;
        }
        let abs = root.join(rel);
        for depth in (0..parts.len()).rev() {
            let dir_rel = parts[..depth].join("\\");
            if let Some(gi) = self.get(root, &dir_rel) {
                let m = gi.matched_path_or_any_parents(&abs, is_dir);
                if m.is_ignore() {
                    return true;
                }
                if m.is_whitelist() {
                    return false;
                }
            }
        }
        false
    }
}

/// The name `rel` really has on disk (a case-only rename reports both spellings).
fn true_case(root: &Path, rel: &str) -> Option<String> {
    let abs = root.join(rel);
    let want = abs.file_name()?.to_string_lossy().into_owned();
    let found = std::fs::read_dir(abs.parent()?)
        .ok()?
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .find(|n| n.eq_ignore_ascii_case(&want) || n.to_lowercase() == want.to_lowercase())?;
    Some(match rel.rfind('\\') {
        Some(i) => format!("{}\\{found}", &rel[..i]),
        None => found,
    })
}

/// Works out what the watcher's `paths` mean for the index, with the file
/// system (stats, folder walks) but without changing it: new files to add,
/// gone paths to remove (a gone folder takes everything in it), a new folder
/// walked, a known folder Windows reported (it does when a file in it is
/// created) checked one level deep, a changed `.gitignore` re-reading its
/// folder (the root's: a rebuild instead), case-only renames.
pub fn plan(idx: &Index, ign: &mut Ignores, paths: &[PathBuf]) -> Plan {
    let root = idx.root.clone();
    let mut p = Plan::default();
    let mut gitignores: Vec<String> = Vec::new();
    let mut seen: HashMap<String, bool> = HashMap::new();
    for path in paths {
        if own(path) {
            continue;
        }
        let Some(rel) = rel_of(&root, path) else {
            continue;
        };
        // inside a folder the walker never enters (dependencies, AppData of a home root,
        // hidden system folders, Helm's own folders): never indexed, so nothing to do
        if inside_excluded(&root, &rel, &mut seen) {
            continue;
        }
        let parts: Vec<&str> = rel.split('\\').collect();
        let name = *parts.last().expect("not empty");
        if name.eq_ignore_ascii_case(".git") {
            if path.exists() {
                p.repos_add.push(parent_rel(&rel));
            } else {
                p.repos_remove.push(parent_rel(&rel));
            }
            continue;
        }
        if name.eq_ignore_ascii_case(".gitignore") {
            gitignores.push(parent_rel(&rel));
        }
        match std::fs::symlink_metadata(path) {
            Err(_) => p.remove.push(rel.clone()),
            Ok(md) if md.is_dir() => {
                if folder_excluded(path) {
                    // a folder that became hidden and system takes its files with it
                    p.remove.push(rel.clone());
                    continue;
                }
                if ign.ignored(&root, &rel, true) {
                    p.remove.push(rel.clone());
                } else if !idx.has_under(&rel) {
                    let (files, repos) = walk_files(&root, path);
                    p.add.extend(files);
                    p.repos_add.extend(repos);
                } else if let Ok(rd) = std::fs::read_dir(path) {
                    // a case-only rename of a known folder: its files take the new spelling
                    if let Some(real) = true_case(&root, &rel)
                        && real != rel
                    {
                        p.recase_dirs.push(real);
                    }
                    for e in rd.flatten() {
                        let n = e.file_name().to_string_lossy().into_owned();
                        let child = format!("{rel}\\{n}");
                        let Ok(ft) = e.file_type() else { continue };
                        if ft.is_dir() {
                            if n.eq_ignore_ascii_case(".git") {
                                p.repos_add.push(rel.clone());
                            } else if !folder_excluded(&e.path())
                                && !idx.has_under(&child)
                                && !ign.ignored(&root, &child, true)
                            {
                                let (files, repos) = walk_files(&root, &e.path());
                                p.add.extend(files);
                                p.repos_add.extend(repos);
                            }
                        } else if ft.is_file()
                            && !idx.contains(&child)
                            && !ign.ignored(&root, &child, false)
                        {
                            p.add.push(child);
                        }
                    }
                }
            }
            Ok(md) if md.is_file() => {
                if ign.ignored(&root, &rel, false) {
                    p.remove.push(rel.clone());
                } else if let Some(i) = idx.find(&rel) {
                    if idx.rel_at(i) != rel
                        && let Some(real) = true_case(&root, &rel)
                        && real != idx.rel_at(i)
                    {
                        p.recase.push(real);
                    }
                } else {
                    p.add.push(rel.clone());
                }
            }
            Ok(_) => {}
        }
    }
    gitignores.sort();
    gitignores.dedup();
    for dir in gitignores {
        ign.forget(&dir);
        if dir.is_empty() {
            p.rebuild = true;
            continue;
        }
        p.remove.push(dir.clone());
        let abs = root.join(&dir);
        if abs.is_dir() && !ign.ignored(&root, &dir, true) {
            let (files, repos) = walk_files(&root, &abs);
            p.add.extend(files);
            p.repos_add.extend(repos);
        }
    }
    p
}

/// `plan` then `commit` (tests).
#[cfg(test)]
pub fn apply(idx: &mut Index, ign: &mut Ignores, paths: &[PathBuf]) -> usize {
    let p = plan(idx, ign, paths);
    idx.commit(p)
}

/// What the page hears about the index (over a Channel).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexEvent {
    /// "ready" (built), "changed" (the watcher updated it)
    pub kind: &'static str,
    pub files: usize,
    pub bytes: usize,
    pub ms: u64,
    /// The index reached its limit and does not hold every file.
    pub capped: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub root: String,
    pub files: usize,
    pub bytes: usize,
    pub building: bool,
    pub watching: bool,
    pub capped: bool,
    /// Build time of the current index.
    pub ms: u64,
    /// Git projects found under the root (full paths).
    pub repos: Vec<String>,
}

type Sink = Box<dyn Fn(IndexEvent) -> bool + Send + Sync>;

#[derive(Default)]
struct Ctl {
    root: Option<PathBuf>,
    building: bool,
    /// Build again when this one ends (an overflow while building).
    again: bool,
    /// A rebuild waits for the end of the current `REBUILD_EVERY`.
    trailing: bool,
    last_build: Option<Instant>,
    pending: Vec<PathBuf>,
    ignores: Ignores,
    sink: Option<Sink>,
    built_ms: u64,
    watching: bool,
}

#[derive(Default)]
struct Shared {
    index: RwLock<Option<Index>>,
    ctl: Mutex<Ctl>,
    /// Bumped for every new root: builds and watcher batches of an older one stop.
    epoch: AtomicU64,
}

/// The file name index of the sidebar root and its watcher (Tauri state).
#[derive(Default)]
pub struct Names {
    shared: Arc<Shared>,
    watch: Mutex<Option<Debouncer<RecommendedWatcher>>>,
}

fn same_root(a: &Path, b: &Path) -> bool {
    key(&a.to_string_lossy()) == key(&b.to_string_lossy())
}

impl Names {
    /// Indexes `root` (off the calling thread) and keeps it current; the same
    /// root again only swaps where events go (a reloaded page). `sink` hears
    /// when it is ready and when the watcher changes it.
    pub fn start(
        &self,
        root: &Path,
        sink: impl Fn(IndexEvent) -> bool + Send + Sync + 'static,
    ) -> IndexInfo {
        let sh = self.shared.clone();
        {
            let mut ctl = lock(&sh.ctl);
            ctl.sink = Some(Box::new(sink));
            if ctl.root.as_deref().is_some_and(|r| same_root(r, root)) {
                if read_index(&sh).is_some()
                    && let Some(s) = ctl.sink.as_ref()
                {
                    let idx = read_index(&sh);
                    let i = idx.as_ref().expect("checked");
                    s(IndexEvent {
                        kind: "ready",
                        files: i.len(),
                        bytes: i.bytes(),
                        ms: ctl.built_ms,
                        capped: i.capped,
                    });
                }
                drop(ctl);
                return self.info();
            }
            let epoch = sh.epoch.fetch_add(1, Ordering::SeqCst) + 1;
            ctl.root = Some(root.to_path_buf());
            ctl.again = false;
            ctl.trailing = false;
            ctl.last_build = None;
            ctl.pending.clear();
            *sh.index.write().unwrap_or_else(|e| e.into_inner()) = None;
            drop(ctl);

            // the old root's watcher goes first
            let mut w = lock(&self.watch);
            *w = None;
            let wsh = sh.clone();
            let watching = match new_debouncer(DEBOUNCE, move |res: DebounceEventResult| {
                on_events(&wsh, epoch, res)
            }) {
                Ok(mut d) => match d.watcher().watch(root, RecursiveMode::Recursive) {
                    Ok(()) => {
                        *w = Some(d);
                        true
                    }
                    Err(e) => {
                        tracing::warn!(
                            area = "search",
                            reason = e.to_string().as_str(),
                            "index watcher could not watch the root"
                        );
                        false
                    }
                },
                Err(e) => {
                    tracing::warn!(
                        area = "search",
                        reason = e.to_string().as_str(),
                        "index watcher could not start"
                    );
                    false
                }
            };
            drop(w);
            let mut ctl = lock(&sh.ctl);
            ctl.watching = watching;
            start_build(&sh, &mut ctl, epoch, "start");
        }
        self.info()
    }

    pub fn info(&self) -> IndexInfo {
        let ctl = lock(&self.shared.ctl);
        let idx = read_index(&self.shared);
        IndexInfo {
            root: ctl
                .root
                .as_ref()
                .map(|r| r.to_string_lossy().into_owned())
                .unwrap_or_default(),
            files: idx.as_ref().map_or(0, Index::len),
            bytes: idx.as_ref().map_or(0, Index::bytes),
            building: ctl.building,
            watching: ctl.watching,
            capped: idx.as_ref().is_some_and(Index::capped),
            ms: ctl.built_ms,
            repos: idx.as_ref().map(Index::repos).unwrap_or_default(),
        }
    }

    pub fn query(&self, q: &str, limit: usize, recent: &[String]) -> NameHits {
        let t = Instant::now();
        let idx = read_index(&self.shared);
        let Some(idx) = idx.as_ref() else {
            return NameHits {
                building: true,
                ..NameHits::default()
            };
        };
        let (items, total) = idx.query(q, limit.clamp(1, 500), recent);
        NameHits {
            items,
            total,
            indexed: idx.len(),
            ms: t.elapsed().as_secs_f64() * 1000.0,
            building: false,
        }
    }

    /// Waits (tests) until no build is running.
    #[cfg(test)]
    pub fn wait_ready(&self, max: Duration) -> bool {
        let end = Instant::now() + max;
        while Instant::now() < end {
            if !lock(&self.shared.ctl).building && read_index(&self.shared).is_some() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    #[cfg(test)]
    pub fn paths(&self) -> Vec<String> {
        read_index(&self.shared)
            .as_ref()
            .map(Index::paths)
            .unwrap_or_default()
    }
}

fn read_index(sh: &Shared) -> std::sync::RwLockReadGuard<'_, Option<Index>> {
    sh.index.read().unwrap_or_else(|e| e.into_inner())
}

/// A rebuild on request (overflow, the root's `.gitignore`): at once when the
/// last build ended more than `REBUILD_EVERY` ago, else one trailing rebuild at
/// the end of that time; while a build runs, one more after it.
fn request_rebuild(sh: &Arc<Shared>, ctl: &mut Ctl, epoch: u64, reason: &'static str) {
    if ctl.building {
        ctl.again = true;
        return;
    }
    let since = ctl.last_build.map(|t| t.elapsed());
    match since {
        Some(d) if d < REBUILD_EVERY => {
            if ctl.trailing {
                return;
            }
            ctl.trailing = true;
            let wait = REBUILD_EVERY - d;
            let sh = sh.clone();
            let spawned = std::thread::Builder::new()
                .name("helm index wait".into())
                .spawn(move || {
                    std::thread::sleep(wait);
                    if sh.epoch.load(Ordering::SeqCst) != epoch {
                        return;
                    }
                    let mut ctl = lock(&sh.ctl);
                    ctl.trailing = false;
                    if ctl.building {
                        ctl.again = true;
                    } else {
                        start_build(&sh, &mut ctl, epoch, reason);
                    }
                });
            if spawned.is_err() {
                ctl.trailing = false;
            }
        }
        _ => start_build(sh, ctl, epoch, reason),
    }
}

/// Starts a build on its own background thread; the old index (if any) keeps
/// answering until the new one is ready.
fn start_build(sh: &Arc<Shared>, ctl: &mut Ctl, epoch: u64, reason: &'static str) {
    ctl.building = true;
    let sh = sh.clone();
    let spawned = std::thread::Builder::new()
        .name("helm index".into())
        .spawn(move || {
            background_thread();
            let Some(root) = lock(&sh.ctl).root.clone() else {
                return;
            };
            let t = Instant::now();
            let stop = || sh.epoch.load(Ordering::SeqCst) != epoch;
            let mut idx = build(&root, &stop, Limits::default());
            let ms = t.elapsed().as_millis() as u64;
            // changes the watcher saw meanwhile: taken under the lock, worked out on
            // the disk without it, until none are left; then the swap, under the lock
            let mut ign = Ignores::default();
            let mut ctl = loop {
                let mut ctl = lock(&sh.ctl);
                if stop() {
                    return;
                }
                let pending = std::mem::take(&mut ctl.pending);
                if pending.is_empty() {
                    break ctl;
                }
                drop(ctl);
                let p = plan(&idx, &mut ign, &pending);
                idx.commit(p);
            };
            ctl.ignores = ign;
            let (files, bytes, projects, capped) =
                (idx.len(), idx.bytes(), idx.repos.len(), idx.capped);
            *sh.index.write().unwrap_or_else(|e| e.into_inner()) = Some(idx);
            ctl.built_ms = ms;
            ctl.building = false;
            // the throttle counts from the end of a build
            ctl.last_build = Some(Instant::now());
            tracing::info!(
                area = "search",
                reason,
                files,
                bytes,
                ms,
                projects,
                capped,
                "index built"
            );
            if ctl.again {
                ctl.again = false;
                request_rebuild(&sh, &mut ctl, epoch, "overflow");
            }
            if let Some(s) = ctl.sink.as_ref() {
                s(IndexEvent {
                    kind: "ready",
                    files,
                    bytes,
                    ms,
                    capped,
                });
            }
        });
    if let Err(e) = spawned {
        tracing::error!(
            area = "search",
            reason = e.to_string().as_str(),
            "could not start the index build"
        );
        ctl.building = false;
    }
}

/// Queues a batch for the build that is running; past `PENDING_MAX` the queue
/// is dropped and one more build runs after this one instead.
fn queue_pending(ctl: &mut Ctl, paths: &[PathBuf]) {
    if ctl.again {
        return;
    }
    if ctl.pending.len() + paths.len() > PENDING_MAX {
        ctl.pending = Vec::new();
        ctl.again = true;
    } else {
        ctl.pending.extend(paths.iter().cloned());
    }
}

/// The index's watcher batch (its own thread). The plan is made without the
/// control lock and under a read lock on the index (queries go on meanwhile);
/// only the commit takes the write lock.
fn on_events(sh: &Arc<Shared>, epoch: u64, res: DebounceEventResult) {
    let mut ctl = lock(&sh.ctl);
    if sh.epoch.load(Ordering::SeqCst) != epoch {
        return;
    }
    match res {
        Ok(DebouncedEventBatch::Events(events)) => {
            let paths: Vec<PathBuf> = events.into_iter().map(|e| e.path).collect();
            if ctl.building {
                // the build being made takes it after; the old index (if any) now
                queue_pending(&mut ctl, &paths);
                if read_index(sh).is_none() {
                    return;
                }
            }
            let t = Instant::now();
            let mut ign = std::mem::take(&mut ctl.ignores);
            drop(ctl);
            let p = {
                let guard = read_index(sh);
                let Some(idx) = guard.as_ref() else { return };
                plan(idx, &mut ign, &paths)
            };
            let mut ctl = lock(&sh.ctl);
            if sh.epoch.load(Ordering::SeqCst) != epoch {
                return;
            }
            ctl.ignores = ign;
            let rebuild = p.rebuild;
            let mut guard = sh.index.write().unwrap_or_else(|e| e.into_inner());
            let Some(idx) = guard.as_mut() else { return };
            let n = idx.commit(p);
            let (files, bytes, capped) = (idx.len(), idx.bytes(), idx.capped);
            drop(guard);
            let ms = t.elapsed().as_millis() as u64;
            tracing::debug!(
                area = "search",
                changes = paths.len(),
                applied = n,
                files,
                ms,
                "index updated"
            );
            if n > 0
                && let Some(s) = ctl.sink.as_ref()
            {
                s(IndexEvent {
                    kind: "changed",
                    files,
                    bytes,
                    ms,
                    capped,
                });
            }
            if rebuild {
                request_rebuild(sh, &mut ctl, epoch, "gitignore");
            }
        }
        Ok(DebouncedEventBatch::Rescan) => {
            // changes were lost (a burst overflowed the watcher): build again, throttled
            tracing::debug!(area = "search", "index watcher overflow");
            request_rebuild(sh, &mut ctl, epoch, "overflow");
        }
        Ok(_) => {}
        Err(e) => tracing::warn!(
            area = "search",
            reason = e.to_string().as_str(),
            "index watcher error"
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, rel: &str, text: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    fn sorted(mut v: Vec<String>) -> Vec<String> {
        v.sort();
        v
    }

    fn built(root: &Path) -> Index {
        build(root, &|| false, Limits::default())
    }

    fn tree() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        write(r, r"alpha\README.md", "# a");
        write(r, r"alpha\src\app.js", "x");
        write(r, r"alpha\.gitignore", "*.log\nsecret/\n");
        write(r, r"alpha\debug.log", "x");
        write(r, r"alpha\secret\key.txt", "x");
        write(r, r"alpha\node_modules\react\index.js", "x");
        write(r, r"alpha\target\debug\app.exe", "x");
        write(r, r"alpha\dist\bundle.js", "x");
        write(r, r"alpha\build\out.js", "x");
        write(r, r"alpha\venv\lib\site.py", "x");
        write(r, r"alpha\obj\Debug\a.dll", "x");
        write(r, r"alpha\.yarn\cache\x.zip", "x");
        write(r, r"alpha\coverage\lcov.info", "x");
        fs::create_dir_all(r.join(r"alpha\.git\objects")).unwrap();
        write(r, r"alpha\.git\HEAD", "ref");
        write(r, r"beta\PlayerCard.tsx", "x");
        write(r, r"beta\docs\ROADMAP.md", "x");
        write(r, r"notes\todo.md", "x");
        d
    }

    #[test]
    fn build_skips_git_dependencies_build_folders_and_gitignored_files() {
        let d = tree();
        let idx = built(d.path());
        assert_eq!(
            sorted(idx.paths()),
            [
                r"alpha\.gitignore",
                r"alpha\README.md",
                r"alpha\src\app.js",
                r"beta\PlayerCard.tsx",
                r"beta\docs\ROADMAP.md",
                r"notes\todo.md"
            ]
        );
        assert_eq!(idx.repos, vec!["alpha".to_string()]);
        assert!(idx.bytes() > 0 && !idx.capped());
    }

    #[cfg(windows)]
    #[test]
    fn hidden_system_folders_are_skipped() {
        use windows::Win32::Storage::FileSystem::{
            FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM, SetFileAttributesW,
        };
        use windows::core::HSTRING;
        let d = tempfile::tempdir().unwrap();
        write(d.path(), r"sys\inside.txt", "x");
        write(d.path(), r"hidden-only\kept.txt", "x");
        write(d.path(), r"plain\kept.txt", "x");
        // SAFETY: plain attribute changes on folders this test made.
        unsafe {
            SetFileAttributesW(
                &HSTRING::from(d.path().join("sys").as_os_str()),
                FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM,
            )
            .unwrap();
            SetFileAttributesW(
                &HSTRING::from(d.path().join("hidden-only").as_os_str()),
                FILE_ATTRIBUTE_HIDDEN,
            )
            .unwrap();
        }
        assert_eq!(
            sorted(built(d.path()).paths()),
            [r"hidden-only\kept.txt", r"plain\kept.txt"]
        );
    }

    #[test]
    fn the_cap_stops_the_build_and_further_adds() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..50 {
            write(d.path(), &format!(r"f\{i}.txt"), "x");
        }
        let idx = build(
            d.path(),
            &|| false,
            Limits {
                files: 10,
                bytes: MAX_BYTES,
                threads: 2,
            },
        );
        assert!(idx.capped());
        assert!(idx.len() <= 10, "{}", idx.len());
        let mut idx = idx;
        let n = idx.len();
        while idx.add(&format!(r"g\{}.txt", idx.len())) {}
        assert!(idx.len() <= 10 && idx.len() >= n);
    }

    #[test]
    fn rel_of_never_splits_a_character() {
        let root = Path::new(r"C:\Code");
        // "C:\שלום\x.txt": byte 7 is inside a Hebrew letter
        assert_eq!(rel_of(root, Path::new(r"C:\שלום\x.txt")), None);
        assert_eq!(rel_of(root, Path::new(r"C:\Cod\שלום.txt")), None);
        assert_eq!(
            rel_of(root, Path::new(r"c:\code\שלום\a.md")).as_deref(),
            Some(r"שלום\a.md")
        );
        assert_eq!(
            rel_of(Path::new(r"C:\קוד"), Path::new(r"C:\קודם\a.txt")),
            None
        );
        assert_eq!(
            rel_of(Path::new(r"C:\קוד"), Path::new(r"C:\קוד\a.txt")).as_deref(),
            Some("a.txt")
        );
        assert_eq!(rel_of(Path::new(r"C:\קוד"), Path::new(r"C:\ק")), None);
        // recent files outside the root do not break a query
        let mut idx = Index::new(root);
        idx.add(r"notes\todo.md");
        let (hits, _) = idx.query(
            "todo",
            5,
            &[r"C:\שלום\todo.md".into(), r"C:\Codeש\x".into()],
        );
        assert_eq!(hits.len(), 1);
    }

    #[test]
    fn add_remove_and_subtrees() {
        let mut idx = Index::new(Path::new(r"C:\Code"));
        assert!(idx.add(r"a\b\c.txt"));
        assert!(!idx.add(r"A\B\C.TXT"), "case is ignored");
        assert!(idx.add(r"a\b\d.txt"));
        assert!(idx.add(r"a\bc\e.txt"));
        assert!(idx.has_under(r"a\b") && idx.has_under("a") && !idx.has_under(r"a\x"));
        assert_eq!(idx.remove_under(r"a\b"), 2);
        assert!(!idx.has_under(r"a\b") && idx.has_under("a"));
        assert_eq!(idx.paths(), vec![r"a\bc\e.txt".to_string()]);
        assert!(idx.remove(r"a\bc\e.txt"));
        assert!(idx.is_empty() && !idx.has_under("a"));
        // many removals compact the arena and the maps
        for i in 0..5000 {
            idx.add(&format!(r"x\f{i}.txt"));
        }
        assert_eq!(idx.remove_under_many(&["x".into(), "nothing".into()]), 5000);
        assert!(
            idx.ents.is_empty()
                && idx.arena.is_empty()
                && idx.map.is_empty()
                && idx.dirs.is_empty()
        );
        assert!(idx.add(r"x\f1.txt") && idx.contains(r"X\F1.TXT"));
    }

    #[test]
    fn hash_collisions_still_find_each_path() {
        let mut idx = Index::new(Path::new(r"C:\Code"));
        idx.add("a.txt");
        idx.add("b.txt");
        // force the second into the overflow list, as a colliding hash would
        let hb = path_hash("b.txt");
        let ib = idx.map.remove(&hb).unwrap();
        idx.extra.push(ib);
        assert!(idx.contains("b.txt"));
        assert!(idx.remove("b.txt") && !idx.contains("b.txt") && idx.contains("a.txt"));
    }

    #[test]
    fn ranking_prefers_name_matches_and_marks_letters() {
        let mut idx = Index::new(Path::new(r"C:\Code"));
        for p in [
            r"Work\songhunt\src\components\player\PlayerCard.tsx",
            r"Work\songhunt\src\components\player\PlayerList.tsx",
            r"Work\poc\server\routes\playlists.js",
            r"Personal\helm\docs\ROADMAP.md",
            r"Personal\helm\src-tauri\src\watch.rs",
            r"Personal\plcard\notes\other.txt",
        ] {
            idx.add(p);
        }
        idx.add_repo(r"Work\songhunt");
        let (hits, total) = idx.query("plcard", 10, &[]);
        assert!(total >= 2);
        assert_eq!(
            hits[0].rel,
            r"Work\songhunt\src\components\player\PlayerCard.tsx"
        );
        assert_eq!(hits[0].proj, r"C:\Code\Work\songhunt");
        let name = hits[0].name as usize;
        let marked: String = hits[0]
            .pos
            .iter()
            .map(|&i| hits[0].rel.as_bytes()[i as usize] as char)
            .collect();
        assert!(
            hits[0].pos.iter().all(|&i| i as usize >= name),
            "{:?}",
            hits[0].pos
        );
        assert_eq!(marked.to_lowercase(), "plcard");
        let (hits, _) = idx.query("watch.rs", 3, &[]);
        assert_eq!(hits[0].rel, r"Personal\helm\src-tauri\src\watch.rs");
        let (hits, _) = idx.query("helm/docs road", 3, &[]);
        assert_eq!(hits[0].rel, r"Personal\helm\docs\ROADMAP.md");
        assert!(idx.query("zzzz", 5, &[]).0.is_empty());
        let (a, _) = idx.query("player", 2, &[]);
        let other = if a[0].rel.ends_with("PlayerCard.tsx") {
            r"C:\Code\Work\songhunt\src\components\player\PlayerList.tsx"
        } else {
            r"C:\Code\Work\songhunt\src\components\player\PlayerCard.tsx"
        };
        let (b, _) = idx.query("player", 2, &[other.to_string()]);
        assert_eq!(b[0].path, other);
    }

    #[test]
    fn unicode_names_get_utf16_positions() {
        let mut idx = Index::new(Path::new(r"C:\Code"));
        idx.add(r"שלום\קובץ-notes.md");
        let (hits, _) = idx.query("notes", 1, &[]);
        let h = &hits[0];
        let units: Vec<u16> = h.rel.encode_utf16().collect();
        let marked: String = h
            .pos
            .iter()
            .map(|&i| char::from_u32(u32::from(units[i as usize])).unwrap())
            .collect();
        assert_eq!(marked, "notes");
        assert_eq!(h.name, 5);
    }

    #[test]
    fn apply_adds_removes_renames_and_respects_gitignore() {
        let d = tree();
        let r = d.path();
        let mut idx = built(r);
        let mut ign = Ignores::default();
        write(r, r"beta\new.ts", "x");
        write(r, r"alpha\trace.log", "x");
        write(r, r"alpha\node_modules\x\y.js", "x");
        let n = apply(
            &mut idx,
            &mut ign,
            &[
                r.join(r"beta\new.ts"),
                r.join(r"alpha\trace.log"),
                r.join(r"alpha\node_modules\x\y.js"),
            ],
        );
        assert_eq!(n, 1);
        assert!(idx.contains(r"beta\new.ts") && !idx.contains(r"alpha\trace.log"));
        fs::rename(r.join(r"beta\new.ts"), r.join(r"beta\renamed.ts")).unwrap();
        apply(
            &mut idx,
            &mut ign,
            &[r.join(r"beta\new.ts"), r.join(r"beta\renamed.ts")],
        );
        assert!(!idx.contains(r"beta\new.ts") && idx.contains(r"beta\renamed.ts"));
        // a case-only rename takes the new spelling
        fs::rename(r.join(r"beta\renamed.ts"), r.join(r"beta\Renamed.ts")).unwrap();
        apply(
            &mut idx,
            &mut ign,
            &[r.join(r"beta\renamed.ts"), r.join(r"beta\Renamed.ts")],
        );
        assert!(idx.paths().contains(&r"beta\Renamed.ts".to_string()));
        assert!(!idx.paths().contains(&r"beta\renamed.ts".to_string()));
        // a folder moved in is walked; deleted, everything under it goes
        write(r, r"incoming\deep\a.txt", "x");
        write(r, r"incoming\b.txt", "x");
        apply(&mut idx, &mut ign, &[r.join("incoming")]);
        assert!(idx.contains(r"incoming\deep\a.txt") && idx.contains(r"incoming\b.txt"));
        fs::remove_dir_all(r.join("incoming")).unwrap();
        apply(&mut idx, &mut ign, &[r.join("incoming")]);
        assert!(!idx.has_under("incoming"));
        write(r, r"notes\later.md", "x");
        apply(&mut idx, &mut ign, &[r.join("notes")]);
        assert!(idx.contains(r"notes\later.md"));
        // a changed .gitignore re-reads its folder
        write(r, r"alpha\.gitignore", "*.log\n");
        apply(&mut idx, &mut ign, &[r.join(r"alpha\.gitignore")]);
        assert!(idx.contains(r"alpha\secret\key.txt") && !idx.contains(r"alpha\debug.log"));
        // the root's own .gitignore asks for a rebuild instead of a walk under the lock
        write(r, ".gitignore", "notes/\n");
        let p = plan(&idx, &mut ign, &[r.join(".gitignore")]);
        assert!(p.rebuild && p.add.len() <= 1);
    }

    #[test]
    fn changes_inside_excluded_folders_never_reach_the_index() {
        let d = tree();
        let r = d.path();
        let mut idx = built(r);
        let mut ign = Ignores::default();
        // a dependency folder, a new folder inside one, a file deep in one
        write(r, r"alpha\node_modules\pkg\deep\x.js", "x");
        write(r, r"beta\venv\new\lib\y.py", "x");
        let n = apply(
            &mut idx,
            &mut ign,
            &[
                r.join(r"alpha\node_modules\pkg\deep\x.js"),
                r.join(r"alpha\node_modules\pkg"),
                r.join(r"beta\venv\new"),
                r.join(r"beta\venv\new\lib\y.py"),
            ],
        );
        assert_eq!(n, 0, "{:?}", idx.paths());
        // walking a folder that is itself excluded finds nothing
        assert!(walk_files(r, &r.join(r"alpha\node_modules")).0.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn changes_inside_hidden_system_folders_never_reach_the_index() {
        use windows::Win32::Storage::FileSystem::{
            FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM, SetFileAttributesW,
        };
        use windows::core::HSTRING;
        let d = tree();
        let r = d.path();
        let mut idx = built(r);
        let mut ign = Ignores::default();
        write(r, r"sys\a.txt", "x");
        write(r, r"sys\inner\b.txt", "x");
        // SAFETY: plain attribute changes on a folder this test made.
        unsafe {
            SetFileAttributesW(
                &HSTRING::from(r.join("sys").as_os_str()),
                FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM,
            )
            .unwrap();
        }
        let n = apply(
            &mut idx,
            &mut ign,
            &[
                r.join("sys"),
                r.join(r"sys\a.txt"),
                r.join(r"sys\inner"),
                r.join(r"sys\inner\b.txt"),
            ],
        );
        assert_eq!(n, 0, "{:?}", idx.paths());
        // a known folder that becomes hidden and system leaves
        write(r, r"notes\later\c.txt", "x");
        apply(&mut idx, &mut ign, &[r.join(r"notes\later")]);
        assert!(idx.contains(r"notes\later\c.txt"));
        // SAFETY: as above.
        unsafe {
            SetFileAttributesW(
                &HSTRING::from(r.join(r"notes\later").as_os_str()),
                FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM,
            )
            .unwrap();
        }
        apply(&mut idx, &mut ign, &[r.join(r"notes\later")]);
        assert!(!idx.contains(r"notes\later\c.txt"));
    }

    #[test]
    fn helms_own_folders_and_home_appdata_never_reach_the_index() {
        let d = tree();
        let r = d.path();
        let mut idx = built(r);
        let mut ign = Ignores::default();
        // the home AppData rule works on a path: a fake home under the root
        let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap();
        assert!(home_appdata(&home.join("AppData")) && home_appdata(&home.join("appdata")));
        assert!(
            !home_appdata(&home.join("AppData").join("Local")) && !home_appdata(&r.join("AppData"))
        );
        assert!(folder_excluded(&home.join("AppData")));
        // Helm's own folders (set once for the process; only this test sets them)
        let own_dir = r.join(".helm-own");
        set_own_dirs(std::slice::from_ref(&own_dir));
        if own(&own_dir) {
            write(r, ".helm-own/logs/a.log", "x");
            write(r, ".helm-own/profile/b.txt", "x");
            assert!(!built(r).paths().iter().any(|p| p.starts_with(".helm-own")));
            let n = apply(
                &mut idx,
                &mut ign,
                &[own_dir.join("logs").join("a.log"), own_dir.join("profile")],
            );
            assert_eq!(n, 0);
        }
    }

    #[test]
    fn a_folder_renamed_in_case_only_takes_its_files_along() {
        let d = tree();
        let r = d.path();
        let mut idx = built(r);
        let mut ign = Ignores::default();
        fs::rename(r.join(r"beta\docs"), r.join(r"beta\Docs")).unwrap();
        apply(
            &mut idx,
            &mut ign,
            &[r.join(r"beta\docs"), r.join(r"beta\Docs")],
        );
        assert!(
            idx.paths().contains(&r"beta\Docs\ROADMAP.md".to_string()),
            "{:?}",
            idx.paths()
        );
        assert!(!idx.paths().contains(&r"beta\docs\ROADMAP.md".to_string()));
        assert_eq!(idx.len(), 6);
    }

    #[test]
    fn pending_changes_are_bounded() {
        let mut ctl = Ctl::default();
        let many: Vec<PathBuf> = (0..PENDING_MAX / 2 + 1)
            .map(|i| PathBuf::from(format!(r"C:\x\{i}")))
            .collect();
        queue_pending(&mut ctl, &many);
        assert_eq!(ctl.pending.len(), many.len());
        queue_pending(&mut ctl, &many);
        assert!(ctl.again && ctl.pending.is_empty());
        queue_pending(&mut ctl, &many[..3]);
        assert!(
            ctl.pending.is_empty(),
            "nothing more is kept once a rebuild is due"
        );
    }

    #[test]
    fn bytes_count_what_the_maps_hold() {
        let idx = big(Path::new(r"C:\Code"), 50_000);
        let floor = idx.arena.len() + idx.live * (8 + 17);
        assert!(idx.bytes() >= floor, "{} < {floor}", idx.bytes());
        let per = (idx.bytes() - idx.arena.len()) / idx.live;
        // nearly a folder per file: the worst shape
        assert!(per <= PER_FILE * 2, "{per}");
        // about ten files per folder, as real projects have: the estimate the limits use
        let mut real = Index::new(Path::new(r"C:\Code"));
        for k in 0..50_000 {
            real.push(&format!(
                "Work/proj-{}/src/mod-{}/file-{k}.ts",
                k / 5000,
                k / 10
            ));
        }
        real.shrink();
        let per_real = (real.bytes() - real.arena.len()) / real.live;
        eprintln!(
            "bytes per file besides the path: {per_real} (ten per folder), {per} (one per folder); PER_FILE {PER_FILE}"
        );
        assert!(
            per_real <= PER_FILE + 8 && per_real + 12 >= PER_FILE,
            "{per_real}"
        );
    }

    #[test]
    fn watcher_keeps_the_index_current() {
        let d = tree();
        let r = d.path().to_path_buf();
        let names = Names::default();
        let (tx, rx) = std::sync::mpsc::channel();
        let tx = Mutex::new(tx);
        names.start(&r, move |e| lock(&tx).send(e).is_ok());
        assert!(names.wait_ready(Duration::from_secs(10)));
        let first = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!((first.kind, first.files, first.capped), ("ready", 6, false));
        write(&r, r"notes\fresh.md", "x");
        let ev = rx
            .recv_timeout(Duration::from_secs(3))
            .expect("a change event");
        assert_eq!(ev.kind, "changed");
        assert!(names.paths().contains(&r"notes\fresh.md".to_string()));
        fs::rename(r.join(r"notes\fresh.md"), r.join(r"notes\moved.md")).unwrap();
        let end = Instant::now() + Duration::from_secs(3);
        while Instant::now() < end && !names.paths().contains(&r"notes\moved.md".to_string()) {
            std::thread::sleep(Duration::from_millis(50));
        }
        let ps = names.paths();
        assert!(
            ps.contains(&r"notes\moved.md".to_string())
                && !ps.contains(&r"notes\fresh.md".to_string())
        );
        fs::remove_file(r.join(r"notes\moved.md")).unwrap();
        let end = Instant::now() + Duration::from_secs(3);
        while Instant::now() < end && names.paths().contains(&r"notes\moved.md".to_string()) {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(!names.paths().contains(&r"notes\moved.md".to_string()));
        assert_eq!(names.query("todo", 5, &[]).items[0].rel, r"notes\todo.md");
    }

    #[test]
    fn rebuilds_are_throttled_with_one_trailing() {
        let d = tree();
        let names = Names::default();
        names.start(d.path(), |_| true);
        assert!(names.wait_ready(Duration::from_secs(10)));
        let sh = &names.shared;
        let epoch = sh.epoch.load(Ordering::SeqCst);
        let mut ctl = lock(&sh.ctl);
        // the start build was just now: a request waits, and more requests fold into it
        request_rebuild(sh, &mut ctl, epoch, "overflow");
        assert!(ctl.trailing && !ctl.building);
        request_rebuild(sh, &mut ctl, epoch, "overflow");
        assert!(ctl.trailing && !ctl.building);
        // an old last build: at once
        ctl.trailing = false;
        ctl.last_build = Some(Instant::now() - REBUILD_EVERY - Duration::from_secs(1));
        request_rebuild(sh, &mut ctl, epoch, "overflow");
        assert!(ctl.building);
        drop(ctl);
        assert!(names.wait_ready(Duration::from_secs(10)));
    }

    /// A synthetic C:\Code-sized index (300,000 paths, as deep and as long as real projects).
    fn big(root: &Path, n: usize) -> Index {
        let mut idx = Index::new(root);
        let words = [
            "player", "card", "list", "header", "modal", "panel", "button", "form", "grid",
            "badge", "menu", "dialog", "view", "toolbar", "tabs", "chart",
        ];
        let exts = ["tsx", "ts", "css", "json", "md", "rs", "py", "js"];
        let mut k = 0u64;
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let mut rnd = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        while idx.len() < n {
            let proj = rnd() % 40;
            let depth = 2 + rnd() % 4;
            let mut p = format!(
                r"{}\project-{proj}\src",
                if proj % 2 == 0 { "Work" } else { "Personal" }
            );
            for _ in 0..depth {
                p.push('\\');
                p.push_str(words[(rnd() % 16) as usize]);
            }
            let (w1, w2) = (words[(rnd() % 16) as usize], words[(rnd() % 16) as usize]);
            p.push_str(&format!(r"\{w1}{w2}{k}.{}", exts[(rnd() % 8) as usize]));
            idx.push(&p);
            k += 1;
        }
        for proj in 0..40 {
            idx.add_repo(&format!(
                r"{}\project-{proj}",
                if proj % 2 == 0 { "Work" } else { "Personal" }
            ));
        }
        idx.shrink();
        idx
    }

    /// Name queries answer well under 20 ms and the index stays small.
    #[test]
    fn large_index_is_fast_and_small() {
        let idx = big(Path::new(r"C:\Code"), 300_000);
        let bytes = idx.bytes();
        let per = bytes / idx.len();
        eprintln!(
            "index: {} files, {} bytes ({} per file, {} of them path text)",
            idx.len(),
            bytes,
            per,
            idx.arena.len() / idx.len()
        );
        assert!(bytes < 40 * 1024 * 1024, "{bytes} bytes");
        assert!(per < 140, "{per} bytes per file");
        for q in [
            "plcard",
            "player",
            "a",
            "toolbar/menu",
            "zzqq",
            "badge chart json",
        ] {
            let _ = idx.query(q, 50, &[]);
            let best = (0..3)
                .map(|_| {
                    let t = Instant::now();
                    std::hint::black_box(idx.query(q, 50, &[]));
                    t.elapsed()
                })
                .min()
                .unwrap();
            eprintln!("query {q:?}: {:.2} ms", best.as_secs_f64() * 1000.0);
            assert!(best < Duration::from_millis(20), "{q:?} took {best:?}");
        }
    }

    /// 10,000 new files land in one watcher batch on a 300,000-file index: the
    /// plan runs beside the queries, the write lock is short, no query waits over 50 ms.
    #[test]
    fn a_burst_of_changes_never_stalls_queries() {
        let d = tempfile::tempdir().unwrap();
        let mut paths = Vec::new();
        for i in 0..10_000 {
            let rel = format!(r"burst\{}\new-file-{i}.ts", i % 100);
            write(d.path(), &rel, "");
            paths.push(d.path().join(rel));
        }
        let shared = Arc::new(RwLock::new(big(d.path(), 300_000)));
        let done = Arc::new(AtomicBool::new(false));
        let q = {
            let (shared, done) = (shared.clone(), done.clone());
            std::thread::spawn(move || {
                let mut worst = Duration::ZERO;
                let mut n = 0;
                while !done.load(Ordering::SeqCst) || n < 5 {
                    let t = Instant::now();
                    let g = shared.read().unwrap();
                    std::hint::black_box(g.query("newfile", 20, &[]));
                    drop(g);
                    worst = worst.max(t.elapsed());
                    n += 1;
                    // keystrokes, not a busy loop (a reader that never lets go starves the writer)
                    std::thread::sleep(Duration::from_millis(3));
                }
                (worst, n)
            })
        };
        std::thread::sleep(Duration::from_millis(30));
        let mut ign = Ignores::default();
        let t = Instant::now();
        let p = plan(&shared.read().unwrap(), &mut ign, &paths);
        let planned = t.elapsed();
        let mut g = shared.write().unwrap();
        let t = Instant::now();
        let n = g.commit(p);
        let locked = t.elapsed();
        drop(g);
        done.store(true, Ordering::SeqCst);
        let (worst, queries) = q.join().unwrap();
        eprintln!(
            "burst: {n} files, plan {planned:?}, write lock {locked:?}, {queries} queries, slowest {worst:?}"
        );
        assert_eq!(n, 10_000);
        assert!(
            shared.read().unwrap().query("new-file-9999", 1, &[]).0[0]
                .rel
                .ends_with("new-file-9999.ts")
        );
        assert!(locked < Duration::from_millis(40), "{locked:?}");
        assert!(worst < Duration::from_millis(50), "{worst:?}");
    }

    /// A real 300,000-file tree on disk, built at background priority: time, CPU and memory.
    /// `cargo test --release -- --ignored build_of_a_large_tree --nocapture` (makes and removes the files).
    #[cfg(windows)]
    #[test]
    #[ignore = "makes 300,000 files; run by hand for the numbers"]
    fn build_of_a_large_tree() {
        use windows::Win32::Foundation::FILETIME;
        use windows::Win32::System::ProcessStatus::{
            GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
        };
        use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
        let d = tempfile::tempdir().unwrap();
        let t = Instant::now();
        let mut k = 0;
        'outer: for a in 0..60 {
            for b in 0..50 {
                let dir = d.path().join(format!(r"proj-{a}\src\mod-{b}"));
                fs::create_dir_all(&dir).unwrap();
                for c in 0..100 {
                    fs::write(dir.join(format!("component-{a}-{b}-{c}.tsx")), "").unwrap();
                    k += 1;
                    if k == 300_000 {
                        break 'outer;
                    }
                }
            }
        }
        eprintln!("made {k} files in {:?}", t.elapsed());
        let cpu = || {
            let (mut c, mut e, mut kt, mut ut) = (
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
            );
            // SAFETY: plain queries on this process.
            unsafe {
                GetProcessTimes(GetCurrentProcess(), &mut c, &mut e, &mut kt, &mut ut).unwrap()
            };
            let f = |t: FILETIME| {
                (u64::from(t.dwHighDateTime) << 32 | u64::from(t.dwLowDateTime)) as f64 / 1e7
            };
            f(kt) + f(ut)
        };
        let mem = || {
            let mut m = PROCESS_MEMORY_COUNTERS::default();
            // SAFETY: plain query on this process.
            unsafe {
                GetProcessMemoryInfo(
                    GetCurrentProcess(),
                    &mut m,
                    std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                )
                .unwrap()
            };
            (m.WorkingSetSize, m.PeakWorkingSetSize)
        };
        let (ws0, _) = mem();
        let c0 = cpu();
        let t = Instant::now();
        let idx = std::thread::spawn({
            let root = d.path().to_path_buf();
            move || {
                background_thread();
                build(&root, &|| false, Limits::default())
            }
        })
        .join()
        .unwrap();
        let wall = t.elapsed().as_secs_f64();
        let used = cpu() - c0;
        let (ws1, peak) = mem();
        let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
        eprintln!(
            "build: {} files in {:.2} s on {} threads, CPU {:.2} s = {:.1} cores on average ({:.0}% of {cores}), index {} MB, working set +{} MB, peak {} MB",
            idx.len(),
            wall,
            Limits::default().threads,
            used,
            used / wall,
            used / wall / cores as f64 * 100.0,
            idx.bytes() >> 20,
            (ws1.saturating_sub(ws0)) >> 20,
            peak >> 20
        );
        assert_eq!(idx.len(), 300_000);
    }
}
