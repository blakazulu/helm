//! The file watcher (Tauri only): watches the active projects and tells the
//! page which project changed, so git badges update without polling.
//!
//! One `notify` watcher (ReadDirectoryChangesW on Windows) behind a 300 ms
//! debouncer covers every watched project. `Watcher::set` replaces the set:
//! it unwatches projects that left and watches new ones, so a project that
//! stays watched never misses a change. Changes inside dependency and build
//! folders, and most of `.git`, are dropped here; `.git/HEAD`, `.git/index`
//! and `.git/refs/heads/*` (commits, checkouts, staging) are kept.
//!
//! Logged: start, stop, set changes, errors and per-batch counts. Never file
//! contents.

use std::path::{Component, Path};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use serde::Serialize;

/// Quiet time before a change is reported.
pub const DEBOUNCE: Duration = Duration::from_millis(300);
/// Most paths sent with one event (the page only needs the first).
const MAX_PATHS: usize = 50;
/// Folder names whose contents are churn for git status: dependencies,
/// build output and caches. Matched at any depth, ignoring case.
const CHURN: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    ".next",
    ".nuxt",
    ".turbo",
    ".cache",
    "__pycache__",
    ".venv",
];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchEvent {
    pub top: String,
    pub paths: Vec<String>,
}

/// True for a path (relative to a project's top, either separator) whose
/// changes never matter to git status: anything in a `CHURN` folder, the
/// top itself, and everything in `.git` except `HEAD`, `index` and
/// `refs/heads/*`. A nested project's `.git` is its own watch's business.
pub fn watch_ignored(rel: &str) -> bool {
    let parts: Vec<&str> = rel.split(['\\', '/']).filter(|p| !p.is_empty()).collect();
    let Some(first) = parts.first() else {
        return true;
    };
    let is = |p: &str, name: &str| p.eq_ignore_ascii_case(name);
    if parts.iter().any(|p| CHURN.iter().any(|c| is(p, c))) {
        return true;
    }
    if is(first, ".git") {
        let wanted = match &parts[1..] {
            [one] => is(one, "HEAD") || is(one, "index"),
            [refs, heads, _, ..] => is(refs, "refs") && is(heads, "heads"),
            _ => false,
        };
        return !wanted;
    }
    parts.iter().any(|p| is(p, ".git"))
}

/// `C:\Code\x` from `C:/Code/x/`: backslashes, no trailing separator.
fn clean(p: &str) -> String {
    p.replace('/', "\\").trim_end_matches('\\').to_string()
}

/// What tells two tops apart: Windows paths ignore case.
fn key(p: &str) -> String {
    clean(p).to_lowercase()
}

/// A watched project's top.
struct Top {
    given: String,
    key: String,
    depth: usize,
}

type Sink = Box<dyn Fn(WatchEvent) -> bool + Send + Sync>;

/// What the debouncer thread reads: the current tops and where to send.
#[derive(Default)]
struct Shared {
    tops: Vec<Top>,
    sink: Option<Sink>,
}

#[derive(Default)]
struct Inner {
    debouncer: Option<Debouncer<RecommendedWatcher>>,
    /// (key, top as given, cleaned)
    watched: Vec<(String, String)>,
}

/// The watcher behind `watch_set`.
#[derive(Default)]
pub struct Watcher {
    inner: Mutex<Inner>,
    shared: Arc<Mutex<Shared>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// The deepest top holding `path`, and `path` relative to it.
fn locate<'a>(tops: &'a [Top], path: &Path) -> Option<(&'a Top, String)> {
    let k = key(&path.to_string_lossy());
    let top = tops
        .iter()
        .filter(|t| k == t.key || k.starts_with(&format!("{}\\", t.key)))
        .max_by_key(|t| t.key.len())?;
    let rel: Vec<String> = path
        .components()
        .skip(top.depth)
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    Some((top, rel.join("\\")))
}

/// Runs on the debouncer's thread for every batch.
fn deliver(shared: &Mutex<Shared>, res: DebounceEventResult) {
    let sh = lock(shared);
    let Some(sink) = sh.sink.as_ref() else {
        return;
    };
    match res {
        Ok(DebouncedEventBatch::Events(events)) => {
            let mut groups: Vec<(&Top, Vec<String>)> = Vec::new();
            let mut kept = 0usize;
            for ev in &events {
                let Some((top, rel)) = locate(&sh.tops, &ev.path) else {
                    continue;
                };
                if watch_ignored(&rel) {
                    continue;
                }
                kept += 1;
                let p = ev.path.to_string_lossy().into_owned();
                match groups.iter_mut().find(|(t, _)| std::ptr::eq(*t, top)) {
                    Some((_, paths)) if paths.len() < MAX_PATHS => paths.push(p),
                    Some(_) => {}
                    None => groups.push((top, vec![p])),
                }
            }
            tracing::debug!(
                area = "watch",
                changes = events.len(),
                ignored = events.len() - kept,
                projects = groups.len(),
                "changes"
            );
            for (top, paths) in groups {
                let event = WatchEvent {
                    top: top.given.clone(),
                    paths,
                };
                if !sink(event) {
                    tracing::debug!(area = "watch", "the page is gone; change not sent");
                }
            }
        }
        Ok(DebouncedEventBatch::Rescan) => {
            // Changes were lost (a burst overflowed the buffer): every project
            // gets checked again.
            tracing::info!(area = "watch", projects = sh.tops.len(), "rescan");
            for top in &sh.tops {
                sink(WatchEvent {
                    top: top.given.clone(),
                    paths: vec![top.given.clone()],
                });
            }
        }
        Ok(_) => {}
        Err(e) => tracing::warn!(
            area = "watch",
            reason = e.to_string().as_str(),
            "watcher error"
        ),
    }
}

/// How `set` went, for the log.
#[derive(Debug, Default, PartialEq)]
pub struct SetResult {
    pub watching: usize,
    pub added: usize,
    pub removed: usize,
    pub failed: usize,
}

impl Watcher {
    /// Replaces the watched set with `tops`; `sink` gets every change from
    /// now on and returns false once the page has gone. A folder that cannot
    /// be watched (one that does not exist, for example) is skipped and
    /// logged. An empty set stops the watcher and its thread.
    pub fn set(
        &self,
        tops: &[String],
        sink: impl Fn(WatchEvent) -> bool + Send + Sync + 'static,
    ) -> Result<SetResult, String> {
        let mut inner = lock(&self.inner);
        let mut want: Vec<(String, String)> = Vec::new();
        for t in tops.iter().filter(|t| !t.trim().is_empty()) {
            let k = key(t);
            if !want.iter().any(|(w, _)| *w == k) {
                want.push((k, clean(t)));
            }
        }
        let mut out = SetResult::default();

        if want.is_empty() {
            out.removed = inner.watched.len();
            inner.watched.clear();
            if inner.debouncer.take().is_some() {
                tracing::info!(area = "watch", "watcher stopped");
            }
            let mut sh = lock(&self.shared);
            sh.tops.clear();
            sh.sink = None;
            return Ok(out);
        }

        if inner.debouncer.is_none() {
            let shared = self.shared.clone();
            let d = new_debouncer(DEBOUNCE, move |res: DebounceEventResult| {
                deliver(&shared, res)
            })
            .map_err(|e| format!("could not start the file watcher: {e}"))?;
            inner.debouncer = Some(d);
            tracing::info!(area = "watch", "watcher started");
        }
        let Inner { debouncer, watched } = &mut *inner;
        let watcher = debouncer.as_mut().expect("started above").watcher();

        let mut i = 0;
        while i < watched.len() {
            if want.iter().any(|(k, _)| *k == watched[i].0) {
                i += 1;
                continue;
            }
            let (_, p) = watched.remove(i);
            if let Err(e) = watcher.unwatch(Path::new(&p)) {
                tracing::debug!(
                    area = "watch",
                    top = p.as_str(),
                    reason = e.to_string().as_str(),
                    "unwatch failed"
                );
            }
            out.removed += 1;
        }
        for (k, p) in want {
            if watched.iter().any(|(w, _)| *w == k) {
                continue;
            }
            match watcher.watch(Path::new(&p), RecursiveMode::Recursive) {
                Ok(()) => {
                    watched.push((k, p));
                    out.added += 1;
                }
                Err(e) => {
                    tracing::warn!(
                        area = "watch",
                        top = p.as_str(),
                        reason = e.to_string().as_str(),
                        "could not watch a project"
                    );
                    out.failed += 1;
                }
            }
        }
        out.watching = watched.len();

        let mut sh = lock(&self.shared);
        sh.tops = watched
            .iter()
            .map(|(k, p)| Top {
                given: p.clone(),
                key: k.clone(),
                depth: Path::new(p).components().count(),
            })
            .collect();
        sh.sink = Some(Box::new(sink));
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[test]
    fn ignores_node_modules_target_dist_and_git_internals() {
        for rel in [
            r"node_modules\react\index.js",
            "node_modules/react/index.js",
            r"packages\web\node_modules\x.js",
            r"target\debug\helm.exe",
            r"src-tauri\target\debug\build\x.o",
            r"dist\index.html",
            r"web\dist",
            ".git",
            r".git\objects\ab\cdef",
            r".git\logs\HEAD",
            r".git\index.lock",
            ".git/FETCH_HEAD",
            r".git\refs\remotes\origin\main",
            r"sub\.git\index",
        ] {
            assert!(watch_ignored(rel), "{rel} should be ignored");
        }
        for rel in [
            "README.md",
            r"src\app.js",
            r"src\distance.rs",
            r"targets\a.txt",
            ".gitignore",
            r".github\workflows\ci.yml",
            "שלום.txt",
        ] {
            assert!(!watch_ignored(rel), "{rel} should not be ignored");
        }
    }

    #[test]
    fn does_not_ignore_git_head_and_index() {
        for rel in [
            r".git\HEAD",
            ".git/HEAD",
            r".git\index",
            ".git/index",
            r".git\refs\heads\main",
            ".git/refs/heads/feature/x",
        ] {
            assert!(!watch_ignored(rel), "{rel} should not be ignored");
        }
    }

    #[test]
    fn watch_set_reports_a_change() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("node_modules")).unwrap();
        let top = dir.path().to_string_lossy().into_owned();
        let w = Watcher::default();
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        assert_eq!(
            w.set(std::slice::from_ref(&top), move |e| tx
                .lock()
                .unwrap()
                .send(e)
                .is_ok())
                .unwrap()
                .watching,
            1
        );
        // Churn first (ignored), then a real change.
        std::fs::write(dir.path().join("node_modules").join("x.js"), "x").unwrap();
        let file = dir.path().join("a.txt");
        let start = Instant::now();
        std::fs::write(&file, "hello").unwrap();
        let e = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("one event within 2 s");
        assert!(start.elapsed() < Duration::from_secs(2));
        assert_eq!(e.top, top);
        assert_eq!(e.paths, vec![file.to_string_lossy().into_owned()]);
        // Nothing else: the node_modules write was ignored.
        assert!(rx.recv_timeout(Duration::from_millis(700)).is_err());

        // An empty set stops watching.
        assert_eq!(w.set(&[], |_| true).unwrap().watching, 0);
        std::fs::write(&file, "again").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err());
    }

    #[test]
    fn locate_picks_the_deepest_top_ignoring_case() {
        let top = |p: &str| Top {
            given: clean(p),
            key: key(p),
            depth: Path::new(p).components().count(),
        };
        let tops = [top(r"C:\Code\Parent"), top(r"C:\Code\Parent\sub")];
        let at = |p: &str| locate(&tops, Path::new(p)).map(|(t, rel)| (t.given.clone(), rel));
        assert_eq!(
            at(r"c:\code\parent\SUB\.git\index"),
            Some((r"C:\Code\Parent\sub".into(), r".git\index".into()))
        );
        assert_eq!(
            at(r"C:\Code\Parent\src\a.rs"),
            Some((r"C:\Code\Parent".into(), r"src\a.rs".into()))
        );
        assert_eq!(
            at(r"C:\Code\Parent\subway\x.txt"),
            Some((r"C:\Code\Parent".into(), r"subway\x.txt".into()))
        );
        assert_eq!(at(r"C:\Code\Other\a.rs"), None);
    }

    #[test]
    fn watch_set_replaces_the_set_and_maps_events_to_their_top() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let ta = a.path().to_string_lossy().into_owned();
        let tb = b.path().to_string_lossy().into_owned();
        let w = Watcher::default();
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        let tx = std::sync::Arc::new(tx);
        let t1 = tx.clone();
        w.set(std::slice::from_ref(&ta), move |e| {
            t1.lock().unwrap().send(e).is_ok()
        })
        .unwrap();
        // Swap a for b (and a folder that does not exist, which is skipped).
        let gone = a.path().join("missing").to_string_lossy().into_owned();
        let t2 = tx.clone();
        assert_eq!(
            w.set(&[tb.clone(), gone], move |e| t2
                .lock()
                .unwrap()
                .send(e)
                .is_ok())
                .unwrap()
                .watching,
            1
        );
        std::fs::write(a.path().join("old.txt"), "x").unwrap();
        std::fs::write(b.path().join("new.txt"), "x").unwrap();
        let e = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("event from b");
        assert_eq!(e.top, tb);
        assert!(rx.recv_timeout(Duration::from_millis(700)).is_err());
    }
}
