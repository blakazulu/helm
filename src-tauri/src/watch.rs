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

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use serde::Serialize;

/// Quiet time before a change is reported.
pub const DEBOUNCE: Duration = Duration::from_millis(300);
/// At most one overflow rescan is forwarded per this interval, plus one
/// trailing rescan at its end so the final state is picked up.
pub const RESCAN_EVERY: Duration = Duration::from_secs(5);
/// A project notified this recently is skipped by an immediate rescan.
const FRESH: Duration = Duration::from_secs(3);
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

impl Top {
    fn new(p: &str) -> Top {
        Top {
            given: clean(p),
            key: key(p),
            depth: Path::new(p).components().count(),
        }
    }
}

type Sink = Box<dyn Fn(WatchEvent) -> bool + Send + Sync>;

/// What the debouncer thread reads: the current tops, where to send, and
/// what keeps overflow rescans and Helm's own writes from flooding the page.
struct Shared {
    tops: Vec<Top>,
    sink: Option<Sink>,
    /// Keys of Helm's own folders (log, settings, WebView2 profile).
    ignored: Vec<String>,
    /// At most one Rescan forwarded per this interval (plus one trailing).
    rescan_every: Duration,
    /// A project notified within this is skipped by an immediate rescan.
    fresh: Duration,
    last_rescan: Option<Instant>,
    trailing: bool,
    /// Top key -> when it was last notified.
    last_sent: HashMap<String, Instant>,
}

impl Shared {
    fn new(ignored: &[PathBuf]) -> Shared {
        Shared {
            tops: Vec::new(),
            sink: None,
            ignored: ignored.iter().map(|p| key(&p.to_string_lossy())).collect(),
            rescan_every: RESCAN_EVERY,
            fresh: FRESH,
            last_rescan: None,
            trailing: false,
            last_sent: HashMap::new(),
        }
    }
}

#[derive(Default)]
struct Inner {
    debouncer: Option<Debouncer<RecommendedWatcher>>,
    /// (key, top as given, cleaned)
    watched: Vec<(String, String)>,
}

/// The watcher behind `watch_set`.
pub struct Watcher {
    inner: Mutex<Inner>,
    shared: Arc<Mutex<Shared>>,
}

impl Default for Watcher {
    fn default() -> Watcher {
        Watcher::new(&[])
    }
}

impl Watcher {
    /// `ignored`: Helm's own folders (log, settings, WebView2 profile), whose
    /// changes never wake the page, even inside a watched project.
    pub fn new(ignored: &[PathBuf]) -> Watcher {
        Watcher {
            inner: Mutex::default(),
            shared: Arc::new(Mutex::new(Shared::new(ignored))),
        }
    }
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

/// True when `k` (a path key) is one of Helm's own folders or inside one.
fn own_folder(ignored: &[String], k: &str) -> bool {
    ignored
        .iter()
        .any(|d| k == d || (k.starts_with(d.as_str()) && k[d.len()..].starts_with('\\')))
}

/// Sends one event and notes when its project was last notified.
fn send(sh: &mut Shared, top: usize, paths: Vec<String>, now: Instant) -> bool {
    let Some(sink) = sh.sink.as_ref() else {
        return false;
    };
    let t = &sh.tops[top];
    let sent = sink(WatchEvent {
        top: t.given.clone(),
        paths,
    });
    sh.last_sent.insert(t.key.clone(), now);
    if !sent {
        tracing::debug!(area = "watch", "the page is gone; change not sent");
    }
    sent
}

/// One "check everything" event per project (`paths` = the top). `skip_fresh`
/// leaves out projects notified within `fresh` (`FRESH`). Returns how many were sent.
fn send_rescan(sh: &mut Shared, now: Instant, skip_fresh: bool) -> usize {
    let mut n = 0;
    for i in 0..sh.tops.len() {
        let fresh = sh
            .last_sent
            .get(&sh.tops[i].key)
            .is_some_and(|t| now.duration_since(*t) < sh.fresh);
        if skip_fresh && fresh {
            continue;
        }
        let top = sh.tops[i].given.clone();
        send(sh, i, vec![top], now);
        n += 1;
    }
    n
}

/// Runs on the debouncer's thread for every batch.
fn deliver(shared: &Arc<Mutex<Shared>>, res: DebounceEventResult) {
    let mut guard = lock(shared);
    let sh = &mut *guard;
    if sh.sink.is_none() {
        return;
    }
    let now = Instant::now();
    match res {
        Ok(DebouncedEventBatch::Events(events)) => {
            let mut groups: Vec<(usize, Vec<String>)> = Vec::new();
            let mut kept = 0usize;
            for ev in &events {
                let p = ev.path.to_string_lossy().into_owned();
                if own_folder(&sh.ignored, &key(&p)) {
                    continue;
                }
                let Some((top, rel)) = locate(&sh.tops, &ev.path) else {
                    continue;
                };
                if watch_ignored(&rel) {
                    continue;
                }
                kept += 1;
                let i = sh
                    .tops
                    .iter()
                    .position(|t| std::ptr::eq(t, top))
                    .expect("located in tops");
                match groups.iter_mut().find(|(t, _)| *t == i) {
                    Some((_, paths)) if paths.len() < MAX_PATHS => paths.push(p),
                    Some(_) => {}
                    None => groups.push((i, vec![p])),
                }
            }
            tracing::debug!(
                area = "watch",
                changes = events.len(),
                ignored = events.len() - kept,
                projects = groups.len(),
                "changes"
            );
            for (i, paths) in groups {
                send(sh, i, paths, now);
            }
        }
        Ok(DebouncedEventBatch::Rescan) => {
            // Changes were lost: a burst (npm install, a build, a big
            // checkout) overflowed the buffer, and it usually does so again
            // and again. At most one rescan per RESCAN_EVERY goes out at once
            // (skipping projects that were just notified); later ones become
            // one trailing rescan at the end of the interval, which sees the
            // final state.
            let since = sh.last_rescan.map(|t| now.duration_since(t));
            match since {
                Some(d) if d < sh.rescan_every => {
                    if sh.trailing {
                        tracing::debug!(area = "watch", "rescan folded into the trailing one");
                        return;
                    }
                    sh.trailing = true;
                    let wait = sh.rescan_every - d;
                    let shared = shared.clone();
                    let spawned = std::thread::Builder::new()
                        .name("helm watch rescan".into())
                        .spawn(move || {
                            std::thread::sleep(wait);
                            let mut guard = lock(&shared);
                            let sh = &mut *guard;
                            sh.trailing = false;
                            if sh.sink.is_none() {
                                return;
                            }
                            let now = Instant::now();
                            sh.last_rescan = Some(now);
                            let n = send_rescan(sh, now, false);
                            tracing::info!(area = "watch", projects = n, "rescan (trailing)");
                        });
                    if let Err(e) = spawned {
                        sh.trailing = false;
                        tracing::warn!(
                            area = "watch",
                            reason = e.to_string().as_str(),
                            "could not schedule the trailing rescan"
                        );
                    }
                }
                _ => {
                    sh.last_rescan = Some(now);
                    let n = send_rescan(sh, now, true);
                    tracing::info!(
                        area = "watch",
                        projects = n,
                        skipped = sh.tops.len() - n,
                        "rescan"
                    );
                }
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

/// How `set` went: for the log, and for the page, which keeps the fast
/// timer for projects that could not be watched.
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetResult {
    pub watching: usize,
    pub added: usize,
    pub removed: usize,
    /// Tops that could not be watched.
    pub failed: Vec<String>,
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
                    out.failed.push(p);
                }
            }
        }
        out.watching = watched.len();

        let mut sh = lock(&self.shared);
        sh.tops = watched.iter().map(|(_, p)| Top::new(p)).collect();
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

    /// A Shared with `tops`, a sink that collects events, and the given
    /// Rescan interval.
    fn shared_with(
        tops: &[&str],
        ignored: &[&str],
        rescan_every: Duration,
    ) -> (Arc<Mutex<Shared>>, mpsc::Receiver<WatchEvent>) {
        let mut sh = Shared::new(
            &ignored
                .iter()
                .map(std::path::PathBuf::from)
                .collect::<Vec<_>>(),
        );
        sh.rescan_every = rescan_every;
        sh.fresh = rescan_every / 2;
        sh.tops = tops.iter().map(|t| Top::new(t)).collect();
        let (tx, rx) = mpsc::channel();
        sh.sink = Some(Box::new(move |e| tx.send(e).is_ok()));
        (Arc::new(Mutex::new(sh)), rx)
    }

    fn drain(rx: &mpsc::Receiver<WatchEvent>, wait: Duration) -> Vec<WatchEvent> {
        let end = Instant::now() + wait;
        let mut out = Vec::new();
        while let Ok(e) = rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
            out.push(e);
        }
        out
    }

    fn changed(paths: &[&str]) -> DebounceEventResult {
        Ok(DebouncedEventBatch::Events(
            paths
                .iter()
                .map(|p| {
                    notify_debouncer_mini::DebouncedEvent::new(
                        std::path::PathBuf::from(p),
                        notify_debouncer_mini::DebouncedEventKind::Any,
                    )
                })
                .collect(),
        ))
    }

    // An npm install overflows the buffer again and again: the projects get
    // one check at once and one trailing check, not one per overflow.
    #[test]
    fn rescan_bursts_are_throttled_with_one_trailing_send() {
        let every = Duration::from_millis(500);
        let (sh, rx) = shared_with(&[r"C:\Code\a", r"C:\Code\b"], &[], every);
        for _ in 0..10 {
            deliver(&sh, Ok(DebouncedEventBatch::Rescan));
        }
        let first = drain(&rx, Duration::from_millis(150));
        let mut tops: Vec<_> = first.iter().map(|e| e.top.as_str()).collect();
        tops.sort();
        assert_eq!(tops, [r"C:\Code\a", r"C:\Code\b"]);
        // The trailing send, after the interval, picks up the final state.
        let trailing = drain(&rx, every + Duration::from_millis(300));
        assert_eq!(trailing.len(), 2, "{trailing:?}");
        assert!(trailing.iter().all(|e| e.paths == [e.top.clone()]));
        // Then quiet.
        assert!(drain(&rx, every + Duration::from_millis(200)).is_empty());
        // A later overflow is sent at once again.
        deliver(&sh, Ok(DebouncedEventBatch::Rescan));
        assert_eq!(drain(&rx, Duration::from_millis(150)).len(), 2);
    }

    // The immediate Rescan skips a project that was just notified anyway.
    #[test]
    fn rescan_skips_projects_just_notified() {
        let (sh, rx) = shared_with(&[r"C:\Code\a", r"C:\Code\b"], &[], Duration::from_secs(2));
        deliver(&sh, changed(&[r"C:\Code\a\x.txt"]));
        assert_eq!(drain(&rx, Duration::from_millis(100)).len(), 1);
        deliver(&sh, Ok(DebouncedEventBatch::Rescan));
        let got = drain(&rx, Duration::from_millis(100));
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].top, r"C:\Code\b");
    }

    // A git-tracked home folder holds Helm's log and WebView2 folders: Helm's
    // own writes there must not wake the watcher.
    #[test]
    fn helms_own_folders_are_ignored() {
        let (sh, rx) = shared_with(
            &[r"C:\Users\me"],
            &[
                r"C:\Users\me\AppData\Local\Helm",
                r"C:\Users\me\AppData\Local\com.helm.app",
            ],
            Duration::from_millis(400),
        );
        deliver(
            &sh,
            changed(&[
                r"C:\Users\me\AppData\Local\Helm\logs\helm-2026-11-26.log",
                r"C:\Users\me\AppData\Local\com.helm.app\EBWebView\Default\Cache\x",
                r"c:\users\me\appdata\local\helm",
            ]),
        );
        assert!(drain(&rx, Duration::from_millis(100)).is_empty());
        deliver(
            &sh,
            changed(&[
                r"C:\Users\me\AppData\Local\Helm\logs\a.log",
                r"C:\Users\me\AppData\Local\Helmet\x.txt",
                r"C:\Users\me\notes.txt",
            ]),
        );
        let got = drain(&rx, Duration::from_millis(100));
        assert_eq!(got.len(), 1);
        assert_eq!(
            got[0].paths,
            [
                r"C:\Users\me\AppData\Local\Helmet\x.txt",
                r"C:\Users\me\notes.txt"
            ]
        );
    }

    #[test]
    fn locate_picks_the_deepest_top_ignoring_case() {
        let tops = [Top::new(r"C:\Code\Parent"), Top::new(r"C:\Code\Parent\sub")];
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
        let r = w
            .set(&[tb.clone(), gone.clone()], move |e| {
                t2.lock().unwrap().send(e).is_ok()
            })
            .unwrap();
        // The page learns which project could not be watched (it keeps the
        // fast timer for it).
        assert_eq!((r.watching, r.added, r.removed), (1, 1, 1));
        assert_eq!(r.failed, vec![gone]);
        std::fs::write(a.path().join("old.txt"), "x").unwrap();
        std::fs::write(b.path().join("new.txt"), "x").unwrap();
        let e = rx
            .recv_timeout(Duration::from_secs(2))
            .expect("event from b");
        assert_eq!(e.top, tb);
        assert!(rx.recv_timeout(Duration::from_millis(700)).is_err());
    }
}
