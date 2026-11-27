//! Search, part one: the file name index behind Spotlight (Shift twice).
//!
//! Every file under the sidebar root, as a path relative to it, in one arena
//! string with 8-byte entries (offset, length, where the name starts) and one
//! 8-byte hash per entry for lookups: about 70 bytes per file for a C:\Code
//! tree. It is built off the main thread with `ignore`'s parallel walker,
//! skipping `.git`, dependency and build folders and `.gitignore`d files, and
//! kept current by its own `notify` watcher on the root (the git watcher only
//! covers the active projects): each change is applied in place, never a
//! rebuild, except after a watcher overflow, which loses changes.
//!
//! A query matches the fuzzy pattern (nucleo, fzf's scoring) against every
//! path on all cores and returns the top N with the matched letters; a match
//! inside the file name ranks higher than one spread over folders.
//!
//! Logged: builds (files, bytes, ms), watcher trouble and slow queries, as
//! counts and times. Never a query: it can hold anything the user typed.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, RwLock};
use std::time::{Duration, Instant};

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use ignore::{WalkBuilder, WalkState};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use nucleo_matcher::pattern::{AtomKind, CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use serde::Serialize;

/// Folders never indexed or searched, at any depth (case ignored): version
/// control, dependencies, build output and caches.
pub const SKIP_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "bower_components",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".turbo",
    ".cache",
    ".parcel-cache",
    "__pycache__",
    ".venv",
    ".gradle",
];

/// Quiet time before the watcher reports a batch of changes.
const DEBOUNCE: Duration = Duration::from_millis(200);
/// Changes kept while the index is being built; more than this and the build
/// runs once more instead.
const PENDING_MAX: usize = 200_000;
/// Below this many files one thread is quicker than starting several.
const PARALLEL_FROM: usize = 20_000;

pub fn skip_name(name: &str) -> bool {
    SKIP_DIRS.iter().any(|d| name.eq_ignore_ascii_case(d))
}

/// Helm's own folders (log, settings, WebView2 profile; in sandbox mode they sit
/// inside the root): never indexed or searched. Set once at startup.
static OWN: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();

pub fn set_own_dirs(dirs: &[PathBuf]) {
    let _ = OWN.set(
        dirs.iter()
            .map(|d| {
                d.to_string_lossy()
                    .trim_end_matches(['\\', '/'])
                    .to_lowercase()
            })
            .collect(),
    );
}

/// True for one of Helm's own folders or anything inside one.
pub fn own(p: &Path) -> bool {
    let Some(own) = OWN.get() else { return false };
    if own.is_empty() {
        return false;
    }
    let k = p.to_string_lossy().to_lowercase();
    own.iter().any(|d| {
        k == *d
            || (k.starts_with(d.as_str())
                && matches!(k.as_bytes().get(d.len()), Some(b'\\' | b'/')))
    })
}

/// The walker every search uses: `.gitignore` files are read everywhere
/// (inside a git project or not), dotfiles are kept, `SKIP_DIRS` are never
/// entered and links are not followed. `parents`: also read the
/// `.gitignore` files above `dir` (a walk of one subfolder of the root).
/// `see_git`: `.git` folders still come out (never entered by the caller,
/// which skips them), so the index learns where the git projects are.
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
            ((see_git && name.eq_ignore_ascii_case(".git")) || !skip_name(&name)) && !own(e.path())
        });
    b
}

/// FNV-1a over the path with ASCII case and separators folded (Windows
/// paths ignore case): equal paths, equal hashes.
fn path_hash(rel: &str) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in rel.as_bytes() {
        let b = if b == b'/' {
            b'\\'
        } else {
            b.to_ascii_lowercase()
        };
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h
}

fn same_path(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes().zip(b.bytes()).all(|(x, y)| {
            x.eq_ignore_ascii_case(&y) || (matches!(x, b'/' | b'\\') && matches!(y, b'/' | b'\\'))
        })
}

/// True when `rel` is `dir` itself or inside it.
fn under(rel: &str, dir: &str) -> bool {
    if dir.is_empty() {
        return true;
    }
    rel.len() > dir.len()
        && matches!(rel.as_bytes()[dir.len()], b'\\' | b'/')
        && same_path(&rel[..dir.len()], dir)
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
    hashes: Vec<u64>,
    live: usize,
    /// Git projects (folders holding `.git`), relative to the root ("" for the root itself).
    repos: Vec<String>,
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

impl Index {
    pub fn new(root: &Path) -> Index {
        Index {
            root: root.to_path_buf(),
            arena: String::new(),
            ents: Vec::new(),
            hashes: Vec::new(),
            live: 0,
            repos: Vec::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.live
    }

    pub fn is_empty(&self) -> bool {
        self.live == 0
    }

    /// Heap bytes the index holds (arena, entries, hashes, projects).
    pub fn bytes(&self) -> usize {
        self.arena.capacity()
            + self.ents.capacity() * std::mem::size_of::<Ent>()
            + self.hashes.capacity() * 8
            + self.repos.iter().map(|r| r.capacity() + 24).sum::<usize>()
    }

    fn rel(&self, e: Ent) -> &str {
        &self.arena[e.off as usize..e.off as usize + e.len as usize]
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

    pub fn find(&self, rel: &str) -> Option<usize> {
        let h = path_hash(rel);
        self.hashes
            .iter()
            .enumerate()
            .filter(|&(_, &x)| x == h)
            .map(|(i, _)| i)
            .find(|&i| self.ents[i].len > 0 && same_path(self.rel(self.ents[i]), rel))
    }

    pub fn contains(&self, rel: &str) -> bool {
        self.find(rel).is_some()
    }

    /// Adds a file (once); false when it was there already or the path is too long.
    pub fn add(&mut self, rel: &str) -> bool {
        if rel.is_empty() || self.contains(rel) {
            return false;
        }
        self.push(rel)
    }

    fn push(&mut self, rel: &str) -> bool {
        let Ok(len) = u16::try_from(rel.len()) else {
            return false;
        };
        let Ok(off) = u32::try_from(self.arena.len()) else {
            return false;
        };
        let name = rel.rfind(['\\', '/']).map_or(0, |i| i + 1) as u16;
        self.arena.push_str(rel);
        self.ents.push(Ent { off, len, name });
        self.hashes.push(path_hash(rel));
        self.live += 1;
        true
    }

    fn kill(&mut self, i: usize) {
        self.ents[i].len = 0;
        self.hashes[i] = 0;
        self.live -= 1;
    }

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

    /// Removes every file inside `dir` (relative); returns how many.
    pub fn remove_under(&mut self, dir: &str) -> usize {
        let mut n = 0;
        for i in 0..self.ents.len() {
            let e = self.ents[i];
            if e.len > 0 && under(self.rel(e), dir) {
                self.kill(i);
                n += 1;
            }
        }
        if n > 0 {
            self.maybe_compact();
        }
        n
    }

    pub fn has_under(&self, dir: &str) -> bool {
        self.ents
            .iter()
            .any(|&e| e.len > 0 && under(self.rel(e), dir))
    }

    /// Removed entries are dropped for good once they are a fifth of the index.
    fn maybe_compact(&mut self) {
        let dead = self.ents.len() - self.live;
        if dead < 1024 || dead * 5 < self.ents.len() {
            return;
        }
        let mut arena = String::with_capacity(self.arena.len());
        let mut ents = Vec::with_capacity(self.live);
        let mut hashes = Vec::with_capacity(self.live);
        for (i, &e) in self.ents.iter().enumerate() {
            if e.len == 0 {
                continue;
            }
            let off = arena.len() as u32;
            arena.push_str(self.rel(e));
            ents.push(Ent { off, ..e });
            hashes.push(self.hashes[i]);
        }
        self.arena = arena;
        self.ents = ents;
        self.hashes = hashes;
    }

    fn shrink(&mut self) {
        self.arena.shrink_to_fit();
        self.ents.shrink_to_fit();
        self.hashes.shrink_to_fit();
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

    /// Adds every file a walk of `dir` (absolute, inside the root) finds; returns how many were new.
    pub fn add_walk(&mut self, dir: &Path) -> usize {
        let root = self.root.clone();
        let found: Mutex<(Vec<String>, Vec<String>)> = Mutex::new((Vec::new(), Vec::new()));
        walker(dir, true, true).threads(2).build_parallel().run(|| {
            let (root, found) = (&root, &found);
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
        let (found, repos) = found.into_inner().unwrap_or_else(|e| e.into_inner());
        for r in repos {
            self.add_repo(&r);
        }
        self.add_many(found)
    }

    /// Adds files (once each); a set of the known hashes makes a large batch linear.
    pub fn add_many(&mut self, rels: Vec<String>) -> usize {
        if rels.len() < 64 {
            return rels.iter().map(|r| usize::from(self.add(r))).sum();
        }
        let mut known: std::collections::HashSet<u64> =
            self.hashes.iter().copied().filter(|&h| h != 0).collect();
        let mut n = 0;
        for r in rels {
            let h = path_hash(&r);
            if known.contains(&h) && self.contains(&r) {
                continue;
            }
            if self.push(&r) {
                known.insert(h);
                n += 1;
            }
        }
        n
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
                if !recent.is_empty() && recent.contains(&self.hashes[i]) {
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

/// `p` relative to `root` ("" never: the root itself is not a file), case ignored.
pub fn rel_of(root: &Path, p: &Path) -> Option<String> {
    let r = root.to_string_lossy();
    let r = r.trim_end_matches(['\\', '/']);
    let s = p.to_string_lossy();
    if s.len() <= r.len() + 1
        || !same_path(&s[..r.len()], r)
        || !matches!(s.as_bytes()[r.len()], b'\\' | b'/')
    {
        return None;
    }
    if !s.is_char_boundary(r.len()) {
        return None;
    }
    Some(s[r.len() + 1..].replace('/', "\\"))
}

fn parent_rel(rel: &str) -> String {
    rel.rfind('\\')
        .map_or(String::new(), |i| rel[..i].to_string())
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

/// Builds the index of `root` with a parallel walk; `stop` ends it early (a
/// newer root, Helm closing).
pub fn build(root: &Path, stop: &(dyn Fn() -> bool + Sync)) -> Index {
    let parts: Arc<Mutex<Vec<Collected>>> = Arc::new(Mutex::new(Vec::new()));
    let threads = std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .clamp(2, 12);
    walker(root, false, true)
        .threads(threads)
        .build_parallel()
        .run(|| {
            let mut part = Part {
                data: Collected::default(),
                out: parts.clone(),
            };
            Box::new(move |res| {
                if stop() {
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
                let name = rel.rfind('\\').map_or(0, |i| i + 1) as u16;
                d.arena.push_str(&rel);
                d.ents.push((off, len, name));
                WalkState::Continue
            })
        });
    let parts = std::mem::take(&mut *lock(&parts));
    let mut idx = Index::new(root);
    let total: usize = parts.iter().map(|p| p.arena.len()).sum();
    idx.arena.reserve_exact(total);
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
    idx.hashes = idx
        .ents
        .iter()
        .map(|&e| path_hash(&idx.arena[e.off as usize..e.off as usize + e.len as usize]))
        .collect();
    idx.live = idx.ents.len();
    idx.shrink();
    idx
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// `.gitignore` matchers by folder (relative, lower case), read on first use.
#[derive(Default)]
pub struct Ignores(HashMap<String, Option<Gitignore>>);

impl Ignores {
    fn get(&mut self, root: &Path, dir_rel: &str) -> Option<&Gitignore> {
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
                if b.add(&file).is_some() {
                    // a line it cannot read is skipped; the rest still counts
                }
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

/// Brings the index in line with the files at `paths` (what the watcher saw
/// change): new files are added, gone ones (and everything under a gone
/// folder) removed, a new folder is walked, a changed `.gitignore` re-reads its
/// folder. Returns how many entries changed.
pub fn apply(idx: &mut Index, ign: &mut Ignores, paths: &[PathBuf]) -> usize {
    let root = idx.root.clone();
    let before = (idx.live, idx.ents.len());
    let mut changed = 0usize;
    let mut resync: Vec<String> = Vec::new();
    for p in paths {
        if own(p) {
            continue;
        }
        let Some(rel) = rel_of(&root, p) else {
            continue;
        };
        let parts: Vec<&str> = rel.split('\\').collect();
        let (name, dirs) = parts.split_last().expect("not empty");
        if dirs.iter().any(|d| skip_name(d)) {
            continue;
        }
        if name.eq_ignore_ascii_case(".git") {
            if p.exists() {
                idx.add_repo(&parent_rel(&rel));
            } else {
                idx.remove_repo(&parent_rel(&rel));
            }
            continue;
        }
        match std::fs::symlink_metadata(p) {
            Err(_) => {
                changed += usize::from(idx.remove(&rel));
                changed += idx.remove_under(&rel);
                if name.eq_ignore_ascii_case(".gitignore") {
                    resync.push(parent_rel(&rel));
                }
            }
            Ok(md) if md.is_dir() => {
                if skip_name(name) {
                    continue;
                }
                if ign.ignored(&root, &rel, true) {
                    changed += idx.remove_under(&rel);
                    continue;
                }
                changed += reconcile_dir(idx, ign, &rel, p);
            }
            Ok(md) if md.is_file() => {
                if name.eq_ignore_ascii_case(".gitignore") {
                    resync.push(parent_rel(&rel));
                }
                if ign.ignored(&root, &rel, false) {
                    changed += usize::from(idx.remove(&rel));
                } else {
                    changed += usize::from(idx.add(&rel));
                }
            }
            Ok(_) => {}
        }
    }
    resync.sort();
    resync.dedup();
    for dir in resync {
        ign.forget(&dir);
        changed += idx.remove_under(&dir);
        let abs = if dir.is_empty() {
            root.clone()
        } else {
            root.join(&dir)
        };
        if dir.is_empty() || !ign.ignored(&root, &dir, true) {
            changed += idx.add_walk(&abs);
        }
    }
    if changed == 0 && (idx.live, idx.ents.len()) != before {
        changed = 1;
    }
    changed
}

/// A folder the watcher reported: one it has never seen is walked whole; a
/// known one only gets its direct files checked (Windows reports a folder
/// whenever a file in it is created), plus a walk of any new subfolder.
fn reconcile_dir(idx: &mut Index, ign: &mut Ignores, rel: &str, abs: &Path) -> usize {
    if !idx.has_under(rel) {
        return idx.add_walk(abs);
    }
    let root = idx.root.clone();
    let Ok(rd) = std::fs::read_dir(abs) else {
        return 0;
    };
    let mut n = 0;
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let child = format!("{rel}\\{name}");
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            if skip_name(&name) {
                if name.eq_ignore_ascii_case(".git") {
                    idx.add_repo(rel);
                }
                continue;
            }
            if !idx.has_under(&child) && !ign.ignored(&root, &child, true) {
                n += idx.add_walk(&e.path());
            }
        } else if ft.is_file() && !ign.ignored(&root, &child, false) {
            n += usize::from(idx.add(&child));
        }
    }
    n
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
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub root: String,
    pub files: usize,
    pub bytes: usize,
    pub building: bool,
    pub watching: bool,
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
    /// Build again when this one ends (a watcher overflow while building).
    again: bool,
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
    same_path(
        a.to_string_lossy().trim_end_matches(['\\', '/']),
        b.to_string_lossy().trim_end_matches(['\\', '/']),
    )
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
                if !ctl.building {
                    let (files, bytes) = read_index(&sh)
                        .as_ref()
                        .map_or((0, 0), |i| (i.len(), i.bytes()));
                    let ms = ctl.built_ms;
                    if let Some(s) = ctl.sink.as_ref() {
                        s(IndexEvent {
                            kind: "ready",
                            files,
                            bytes,
                            ms,
                        });
                    }
                }
                drop(ctl);
                return self.info();
            }
            let epoch = sh.epoch.fetch_add(1, Ordering::SeqCst) + 1;
            ctl.root = Some(root.to_path_buf());
            ctl.building = true;
            ctl.again = false;
            ctl.pending.clear();
            ctl.ignores = Ignores::default();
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
            lock(&sh.ctl).watching = watching;
            spawn_build(sh.clone(), epoch);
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
            if !lock(&self.shared.ctl).building {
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

fn spawn_build(sh: Arc<Shared>, epoch: u64) {
    let back = sh.clone();
    let spawned = std::thread::Builder::new()
        .name("helm index".into())
        .spawn(move || {
            let Some(root) = lock(&sh.ctl).root.clone() else {
                return;
            };
            let t = Instant::now();
            let stop = || sh.epoch.load(Ordering::SeqCst) != epoch;
            let idx = build(&root, &stop);
            if stop() {
                return;
            }
            let ms = t.elapsed().as_millis() as u64;
            let mut ctl = lock(&sh.ctl);
            if stop() {
                return;
            }
            let mut idx = idx;
            let pending = std::mem::take(&mut ctl.pending);
            if !pending.is_empty() {
                apply(&mut idx, &mut ctl.ignores, &pending);
            }
            let (files, bytes, projects) = (idx.len(), idx.bytes(), idx.repos.len());
            *sh.index.write().unwrap_or_else(|e| e.into_inner()) = Some(idx);
            ctl.built_ms = ms;
            tracing::info!(area = "search", files, bytes, ms, projects, "index built");
            if ctl.again {
                ctl.again = false;
                drop(ctl);
                spawn_build(sh.clone(), epoch);
                return;
            }
            ctl.building = false;
            if let Some(s) = ctl.sink.as_ref() {
                s(IndexEvent {
                    kind: "ready",
                    files,
                    bytes,
                    ms,
                });
            }
        });
    if let Err(e) = spawned {
        tracing::error!(
            area = "search",
            reason = e.to_string().as_str(),
            "could not start the index build"
        );
        lock(&back.ctl).building = false;
    }
}

/// The index's watcher batch (its own thread).
fn on_events(sh: &Arc<Shared>, epoch: u64, res: DebounceEventResult) {
    if sh.epoch.load(Ordering::SeqCst) != epoch {
        return;
    }
    let mut ctl = lock(&sh.ctl);
    match res {
        Ok(DebouncedEventBatch::Events(events)) => {
            let paths: Vec<PathBuf> = events.into_iter().map(|e| e.path).collect();
            if ctl.building {
                if ctl.pending.len() + paths.len() > PENDING_MAX {
                    ctl.pending.clear();
                    ctl.again = true;
                } else {
                    ctl.pending.extend(paths);
                }
                return;
            }
            let t = Instant::now();
            let mut guard = sh.index.write().unwrap_or_else(|e| e.into_inner());
            let Some(idx) = guard.as_mut() else { return };
            let n = apply(idx, &mut ctl.ignores, &paths);
            let (files, bytes) = (idx.len(), idx.bytes());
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
                });
            }
        }
        Ok(DebouncedEventBatch::Rescan) => {
            // changes were lost (a burst overflowed the watcher): the index is built again
            tracing::info!(area = "search", "index watcher overflow; building again");
            if ctl.building {
                ctl.again = true;
            } else {
                // the old index keeps answering until the new one is ready
                ctl.building = true;
                drop(ctl);
                spawn_build(sh.clone(), epoch);
            }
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
        let idx = build(d.path(), &|| false);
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
        assert!(idx.bytes() > 0);
    }

    #[test]
    fn add_remove_and_subtrees() {
        let mut idx = Index::new(Path::new(r"C:\Code"));
        assert!(idx.add(r"a\b\c.txt"));
        assert!(!idx.add(r"A\B\C.TXT"), "case is ignored");
        assert!(idx.add(r"a\b\d.txt"));
        assert!(idx.add(r"a\bc\e.txt"));
        assert!(idx.has_under(r"a\b"));
        assert_eq!(idx.remove_under(r"a\b"), 2);
        assert_eq!(idx.paths(), vec![r"a\bc\e.txt".to_string()]);
        assert!(idx.remove(r"a\bc\e.txt"));
        assert!(idx.is_empty());
        // many removals compact the arena
        for i in 0..5000 {
            idx.add(&format!(r"x\f{i}.txt"));
        }
        assert_eq!(idx.remove_under("x"), 5000);
        assert!(idx.ents.is_empty() && idx.arena.is_empty());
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
        // the marked letters are inside the name: P l (layer) C a r d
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
        // an exact name wins
        let (hits, _) = idx.query("watch.rs", 3, &[]);
        assert_eq!(hits[0].rel, r"Personal\helm\src-tauri\src\watch.rs");
        // folders count too ("/" works as a separator), and several words must all match
        let (hits, _) = idx.query("helm/docs road", 3, &[]);
        assert_eq!(hits[0].rel, r"Personal\helm\docs\ROADMAP.md");
        assert!(idx.query("zzzz", 5, &[]).0.is_empty());
        // a recent file ranks above an equal one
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
        let mut idx = build(r, &|| false);
        let mut ign = Ignores::default();
        // a new file, an ignored one, one in node_modules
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
        assert!(idx.contains(r"beta\new.ts"));
        assert!(!idx.contains(r"alpha\trace.log"));
        // a rename: old gone, new there
        fs::rename(r.join(r"beta\new.ts"), r.join(r"beta\renamed.ts")).unwrap();
        apply(
            &mut idx,
            &mut ign,
            &[r.join(r"beta\new.ts"), r.join(r"beta\renamed.ts")],
        );
        assert!(!idx.contains(r"beta\new.ts") && idx.contains(r"beta\renamed.ts"));
        // a folder moved in is walked; deleted, everything under it goes
        write(r, r"incoming\deep\a.txt", "x");
        write(r, r"incoming\b.txt", "x");
        apply(&mut idx, &mut ign, &[r.join("incoming")]);
        assert!(idx.contains(r"incoming\deep\a.txt") && idx.contains(r"incoming\b.txt"));
        fs::remove_dir_all(r.join("incoming")).unwrap();
        apply(&mut idx, &mut ign, &[r.join("incoming")]);
        assert!(!idx.has_under("incoming"));
        // a known folder reported (Windows does when a file in it is created): its new file is found
        write(r, r"notes\later.md", "x");
        apply(&mut idx, &mut ign, &[r.join("notes")]);
        assert!(idx.contains(r"notes\later.md"));
        // a changed .gitignore re-reads its folder
        write(r, r"alpha\.gitignore", "*.log\n");
        apply(&mut idx, &mut ign, &[r.join(r"alpha\.gitignore")]);
        assert!(idx.contains(r"alpha\secret\key.txt"));
        assert!(!idx.contains(r"alpha\debug.log"));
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
        assert_eq!((first.kind, first.files), ("ready", 6));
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
        let hits = names.query("todo", 5, &[]);
        assert_eq!(hits.items[0].rel, r"notes\todo.md");
    }

    /// A C:\Code-sized tree (300,000 paths, as deep and as long as real projects):
    /// name queries answer well under 20 ms and the index stays small.
    #[test]
    fn large_index_is_fast_and_small() {
        let mut idx = Index::new(Path::new(r"C:\Code"));
        let words = [
            "player", "card", "list", "header", "modal", "panel", "button", "form", "grid",
            "badge", "menu", "dialog", "view", "toolbar", "tabs", "chart",
        ];
        let exts = ["tsx", "ts", "css", "json", "md", "rs", "py", "js"];
        let mut n = 0u64;
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let mut rnd = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        while idx.len() < 300_000 {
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
            let w1 = words[(rnd() % 16) as usize];
            let w2 = words[(rnd() % 16) as usize];
            p.push_str(&format!(r"\{}{}{n}.{}", w1, w2, exts[(rnd() % 8) as usize]));
            idx.push(&p);
            n += 1;
        }
        for proj in 0..40 {
            idx.add_repo(&format!(
                r"{}\project-{proj}",
                if proj % 2 == 0 { "Work" } else { "Personal" }
            ));
        }
        idx.shrink();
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
            // warm once, then the best of three (the test machine may be busy)
            let _ = idx.query(q, 50, &[]);
            let best = (0..3)
                .map(|_| {
                    let t = Instant::now();
                    let (hits, total) = idx.query(q, 50, &[]);
                    std::hint::black_box((hits, total));
                    t.elapsed()
                })
                .min()
                .unwrap();
            eprintln!("query {q:?}: {:.2} ms", best.as_secs_f64() * 1000.0);
            assert!(best < Duration::from_millis(20), "{q:?} took {best:?}");
        }
    }
}
