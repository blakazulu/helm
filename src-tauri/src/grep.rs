//! Search, part two: search in files (Spotlight's content mode, Ctrl+Shift+F),
//! with ripgrep's own crates: `ignore`'s parallel walker (every core, the same
//! skips as the name index) and `grep-searcher` + `grep-regex`. Binary files
//! (a NUL byte) and files over `MAX_FILE` are skipped.
//!
//! Results stream to the page in batches over a Channel while the search runs.
//! One search runs at a time: starting one cancels the one before (a new
//! keystroke), and every event carries its search id so the page can drop
//! late ones. At most `MAX_MATCHES` matches are reported.
//!
//! Logged: counts and times only. Never the query, the globs or a path: they
//! can hold anything the user typed.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use grep_matcher::Matcher as _;
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::sinks::Lossy;
use grep_searcher::{BinaryDetection, SearcherBuilder};
use ignore::WalkState;
use ignore::overrides::OverrideBuilder;
use serde::{Deserialize, Serialize};

use crate::search::{rel_of, walker};

/// Files larger than this are not searched.
pub const MAX_FILE: u64 = 4 * 1024 * 1024;
/// Matches reported per search; the rest are counted as "capped".
pub const MAX_MATCHES: usize = 20_000;
/// Matching lines kept per file.
const MAX_LINES_PER_FILE: usize = 500;
/// Ranges kept per line.
const MAX_RANGES: usize = 60;
/// Text of a line sent to the page, in chars around its first match.
const LINE_CHARS: usize = 400;
/// A batch goes out at least this often while results come in.
const BATCH_EVERY: Duration = Duration::from_millis(40);

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GrepOpts {
    /// The folder to search (the root, a project or one folder).
    pub dir: String,
    /// Paths in results are relative to this (the sidebar root).
    pub root: String,
    pub query: String,
    /// Match case.
    pub case: bool,
    /// Whole word.
    pub word: bool,
    /// The query is a regular expression (else a plain string).
    pub regex: bool,
    /// Globs, comma separated: `src/**, *.ts`.
    pub include: String,
    pub exclude: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineHit {
    /// Line number, from 1.
    pub n: u64,
    pub text: String,
    /// How many chars of the line were cut before `text` (0: it starts at the line's start).
    pub cut: u32,
    /// Match ranges in `text`, in UTF-16 units: [start, end).
    pub r: Vec<[u32; 2]>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHits {
    pub path: String,
    pub rel: String,
    /// Matches in this file (lines can hold several).
    pub n: usize,
    pub lines: Vec<LineHit>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum GrepEvent {
    Batch {
        id: u64,
        files: Vec<FileHits>,
    },
    Done {
        id: u64,
        files: usize,
        matches: usize,
        searched: usize,
        ms: u64,
        capped: bool,
        cancelled: bool,
        /// It ran out of time (`Pace::deadline`); what it found so far was sent.
        #[serde(rename = "timedOut")]
        timed_out: bool,
    },
    Error {
        id: u64,
        message: String,
    },
    /// Sent while nothing else is (every `Pace::alive`): a webview that is gone
    /// stops a search that finds nothing.
    Progress {
        id: u64,
        searched: usize,
    },
}

/// How a search checks on itself: how often one with nothing to report asks
/// whether the page still listens, and the most time it may take. A Tauri
/// Channel's send only fails once the webview is gone, not after a page reload
/// (it evaluates a callback the new page no longer has), so the deadline is
/// what ends a search a reloaded page left behind; a new search ends it sooner.
#[derive(Clone, Copy, Debug)]
pub struct Pace {
    pub alive: Duration,
    pub deadline: Duration,
}

impl Default for Pace {
    fn default() -> Pace {
        Pace {
            alive: Duration::from_millis(500),
            deadline: Duration::from_secs(120),
        }
    }
}

/// The running search (Tauri state): its id and its stop flag.
#[derive(Default)]
pub struct Greps {
    next: AtomicU64,
    current: Mutex<Option<(u64, Arc<AtomicBool>)>>,
}

impl Greps {
    /// Stops search `id` if it is still the running one (a late cancel never
    /// stops a newer search).
    pub fn cancel(&self, id: u64) {
        let mut cur = self.current.lock().unwrap_or_else(|e| e.into_inner());
        if cur.as_ref().is_some_and(|(c, _)| *c == id)
            && let Some((_, stop)) = cur.take()
        {
            stop.store(true, Ordering::SeqCst);
        }
    }

    /// Starts a search (cancelling the one before) on its own thread; returns its id.
    pub fn start(
        &self,
        opts: GrepOpts,
        sink: impl Fn(GrepEvent) -> bool + Send + Sync + 'static,
    ) -> u64 {
        let id = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        let stop = Arc::new(AtomicBool::new(false));
        {
            let mut cur = self.current.lock().unwrap_or_else(|e| e.into_inner());
            if let Some((_, old)) = cur.take() {
                old.store(true, Ordering::SeqCst);
            }
            *cur = Some((id, stop.clone()));
        }
        let spawned = std::thread::Builder::new()
            .name("helm grep".into())
            .spawn(move || run(id, &opts, &stop, &sink));
        if let Err(e) = spawned {
            tracing::error!(
                area = "search",
                reason = e.to_string().as_str(),
                "could not start a search"
            );
        }
        id
    }
}

/// The matcher for the options; an error names what is wrong with a regex.
pub fn matcher(o: &GrepOpts) -> Result<RegexMatcher, String> {
    RegexMatcherBuilder::new()
        .case_insensitive(!o.case)
        .word(o.word)
        .fixed_strings(!o.regex)
        .line_terminator(Some(b'\n'))
        // a pattern that would compile into something huge is refused, not built
        .size_limit(10 << 20)
        .dfa_size_limit(64 << 20)
        .build(&o.query)
        .map_err(|e| e.to_string())
}

/// Comma-separated globs, commas inside `{}` kept: `*.{ts,tsx}, src/**`.
fn split_globs(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut depth = 0i32;
    for c in s.chars() {
        match c {
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        if c == ',' && depth <= 0 {
            out.push(std::mem::take(&mut cur));
        } else {
            cur.push(c);
        }
    }
    out.push(cur);
    out.into_iter()
        .map(|g| g.trim().replace('\\', "/"))
        .filter(|g| !g.is_empty())
        .map(anywhere)
        .collect()
}

/// A glob with a folder in it (`src/**`) matches that folder at any depth, since the
/// root holds many projects; a leading `/` ties it to the searched folder instead.
fn anywhere(g: String) -> String {
    match g.strip_prefix('/') {
        Some(rooted) => format!("/{}", rooted.trim_start_matches('/')),
        None if g.contains('/') && !g.starts_with("**/") => format!("**/{g}"),
        None => g,
    }
}

/// One search, start to end, on the calling thread.
pub fn run(id: u64, o: &GrepOpts, stop: &AtomicBool, sink: &(dyn Fn(GrepEvent) -> bool + Sync)) {
    run_paced(id, o, stop, sink, Pace::default());
}

/// `run` with its own `Pace` (tests use short ones).
pub fn run_paced(
    id: u64,
    o: &GrepOpts,
    stop: &AtomicBool,
    sink: &(dyn Fn(GrepEvent) -> bool + Sync),
    pace: Pace,
) {
    let t = Instant::now();
    let mut timed_out = false;
    let m = match matcher(o) {
        Ok(m) => m,
        Err(message) => {
            sink(GrepEvent::Error { id, message });
            return;
        }
    };
    let dir = PathBuf::from(&o.dir);
    let mut ob = OverrideBuilder::new(&dir);
    ob.case_insensitive(true).ok();
    let mut bad = None;
    for g in split_globs(&o.include) {
        if let Err(e) = ob.add(&g) {
            bad = Some(e.to_string());
        }
    }
    for g in split_globs(&o.exclude) {
        if let Err(e) = ob.add(&format!("!{g}")) {
            bad = Some(e.to_string());
        }
    }
    let ov = match (bad, ob.build()) {
        (Some(message), _) => {
            sink(GrepEvent::Error {
                id,
                message: format!("Not a valid glob: {message}"),
            });
            return;
        }
        (None, Err(e)) => {
            sink(GrepEvent::Error {
                id,
                message: format!("Not a valid glob: {e}"),
            });
            return;
        }
        (None, Ok(ov)) => ov,
    };
    let root = PathBuf::from(if o.root.is_empty() { &o.dir } else { &o.root });
    let (tx, rx) = mpsc::channel::<FileHits>();
    let matches = AtomicUsize::new(0);
    let searched = AtomicUsize::new(0);
    let capped = AtomicBool::new(false);
    let threads = std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .clamp(2, 16);
    let mut files = 0usize;
    let (root, matches_r, searched_r, capped_r, dir_r) =
        (&root, &matches, &searched, &capped, &dir);
    std::thread::scope(|s| {
        let walk = s.spawn(move || {
            let mut wb = walker(dir_r, true, false);
            wb.threads(threads)
                .max_filesize(Some(MAX_FILE))
                .overrides(ov);
            wb.build_parallel().run(|| {
                let tx = tx.clone();
                let m = m.clone();
                let mut searcher = SearcherBuilder::new()
                    .line_number(true)
                    .binary_detection(BinaryDetection::quit(0))
                    .build();
                let (matches, searched, capped) = (matches_r, searched_r, capped_r);
                Box::new(move |res| {
                    if stop.load(Ordering::Relaxed) || capped.load(Ordering::Relaxed) {
                        return WalkState::Quit;
                    }
                    let Ok(e) = res else {
                        return WalkState::Continue;
                    };
                    if !e.file_type().is_some_and(|t| t.is_file()) {
                        return WalkState::Continue;
                    }
                    searched.fetch_add(1, Ordering::Relaxed);
                    let path = e.path();
                    let mut lines: Vec<LineHit> = Vec::new();
                    let mut n = 0usize;
                    let r = searcher.search_path(
                        &m,
                        path,
                        Lossy(|ln, line| {
                            if stop.load(Ordering::Relaxed) {
                                return Ok(false);
                            }
                            let line = line.trim_end_matches(['\n', '\r']);
                            let mut ranges: Vec<(usize, usize)> = Vec::new();
                            let _ = m.find_iter(line.as_bytes(), |mm| {
                                if mm.start() < mm.end() {
                                    ranges.push((mm.start(), mm.end()));
                                }
                                ranges.len() < MAX_RANGES
                            });
                            if ranges.is_empty() {
                                return Ok(true);
                            }
                            n += ranges.len();
                            let total =
                                matches.fetch_add(ranges.len(), Ordering::Relaxed) + ranges.len();
                            if total >= MAX_MATCHES {
                                capped.store(true, Ordering::Relaxed);
                            }
                            lines.push(line_hit(ln, line, &ranges));
                            Ok(lines.len() < MAX_LINES_PER_FILE && !capped.load(Ordering::Relaxed))
                        }),
                    );
                    if r.is_ok() && !lines.is_empty() {
                        let p = path.to_string_lossy().into_owned();
                        let rel = rel_of(root, path).unwrap_or_else(|| p.clone());
                        if tx
                            .send(FileHits {
                                path: p,
                                rel,
                                n,
                                lines,
                            })
                            .is_err()
                        {
                            return WalkState::Quit;
                        }
                    }
                    WalkState::Continue
                })
            });
            drop(tx);
        });
        // the batches: whatever came in, at least every BATCH_EVERY
        let mut batch: Vec<FileHits> = Vec::new();
        let mut last = Instant::now();
        // wake often enough for the batches, the sign-of-life check and the deadline
        let wake = BATCH_EVERY
            .min(pace.alive)
            .min(pace.deadline)
            .max(Duration::from_millis(1));
        loop {
            match rx.recv_timeout(wake) {
                Ok(f) => {
                    files += 1;
                    batch.push(f);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
            if stop.load(Ordering::Relaxed) {
                continue;
            }
            if t.elapsed() >= pace.deadline {
                timed_out = true;
                stop.store(true, Ordering::SeqCst);
                continue;
            }
            if !batch.is_empty() && (last.elapsed() >= BATCH_EVERY || batch.len() >= 200) {
                if !sink(GrepEvent::Batch {
                    id,
                    files: std::mem::take(&mut batch),
                }) {
                    stop.store(true, Ordering::SeqCst);
                }
                last = Instant::now();
            } else if batch.is_empty() && last.elapsed() >= pace.alive {
                if !sink(GrepEvent::Progress {
                    id,
                    searched: searched_r.load(Ordering::Relaxed),
                }) {
                    stop.store(true, Ordering::SeqCst);
                }
                last = Instant::now();
            }
        }
        let _ = walk.join();
        if !batch.is_empty() && (timed_out || !stop.load(Ordering::Relaxed)) {
            sink(GrepEvent::Batch { id, files: batch });
        }
    });
    let cancelled = stop.load(Ordering::SeqCst) && !timed_out;
    let ms = t.elapsed().as_millis() as u64;
    let (matches, searched, capped) = (
        matches.into_inner(),
        searched.into_inner(),
        capped.into_inner(),
    );
    tracing::debug!(
        area = "search",
        files,
        matches,
        searched,
        ms,
        capped,
        cancelled,
        "search in files"
    );
    if ms > 3000 && !cancelled {
        tracing::info!(
            area = "search",
            files,
            matches,
            searched,
            ms,
            "slow search in files"
        );
    }
    sink(GrepEvent::Done {
        id,
        files,
        matches: matches.min(MAX_MATCHES),
        searched,
        ms,
        capped: capped || timed_out,
        cancelled,
        timed_out,
    });
}

/// A matching line for the page: at most `LINE_CHARS` chars, starting a little
/// before the first match when the line is long, with the ranges in UTF-16 units.
fn line_hit(n: u64, line: &str, ranges: &[(usize, usize)]) -> LineHit {
    let first = ranges[0].0;
    let mut start = 0usize;
    if line.len() > LINE_CHARS && first > 80 {
        start = first - 60;
        while !line.is_char_boundary(start) {
            start -= 1;
        }
    }
    let end = line[start..]
        .char_indices()
        .nth(LINE_CHARS)
        .map_or(line.len(), |(i, _)| start + i);
    let text = &line[start..end];
    // a byte-level regex can end a match inside a character: widen it to whole characters
    let down = |mut b: usize| {
        while !text.is_char_boundary(b) {
            b -= 1;
        }
        b
    };
    let up = |mut b: usize| {
        while !text.is_char_boundary(b) {
            b += 1;
        }
        b
    };
    let u16_at = |b: usize| -> u32 { text[..b].encode_utf16().count() as u32 };
    let r = ranges
        .iter()
        .filter(|&&(a, _)| a >= start && a < end)
        .map(|&(a, b)| [u16_at(down(a - start)), u16_at(up(b.min(end) - start))])
        .collect();
    LineHit {
        n,
        text: text.to_string(),
        // UTF-16 units, as the page counts
        cut: line[..start].encode_utf16().count() as u32,
        r,
    }
}

/// For tests: run a search to the end and collect its events.
#[cfg(test)]
pub fn collect(o: &GrepOpts) -> (Vec<FileHits>, GrepEvent) {
    let out = Mutex::new(Vec::new());
    let done = Mutex::new(None);
    let stop = AtomicBool::new(false);
    run(1, o, &stop, &|e| {
        match e {
            GrepEvent::Batch { files, .. } => out.lock().unwrap().extend(files),
            GrepEvent::Progress { .. } => {}
            other => *done.lock().unwrap() = Some(other),
        }
        true
    });
    (
        out.into_inner().unwrap(),
        done.into_inner().unwrap().unwrap(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::Path;

    fn write(root: &Path, rel: &str, text: &[u8]) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    fn tree() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        write(
            r,
            r"a\src\app.ts",
            b"const Crowns = 1;\nlet crowns = crowns + 1; // crowns\nconst crownsTotal = 2;\n",
        );
        write(r, r"a\src\app.test.ts", b"expect(crowns).toBe(1);\n");
        write(r, r"a\docs\notes.md", b"# Crowns\nEarn crowns per hunt.\n");
        write(r, r"a\node_modules\x\index.js", b"crowns\n");
        write(r, r"a\.gitignore", b"*.log\n");
        write(r, r"a\trace.log", b"crowns\n");
        write(r, r"a\logo.png", b"\x89PNG\r\n\x1a\n\0\0crowns\0");
        write(r, r"b\readme.txt", b"no match here\n");
        d
    }

    fn opts(d: &Path, q: &str) -> GrepOpts {
        let s = d.to_string_lossy().into_owned();
        GrepOpts {
            dir: s.clone(),
            root: s,
            query: q.into(),
            ..GrepOpts::default()
        }
    }

    fn rels(files: &[FileHits]) -> Vec<String> {
        let mut v: Vec<String> = files.iter().map(|f| f.rel.clone()).collect();
        v.sort();
        v
    }

    #[test]
    fn finds_plain_text_case_insensitively_and_skips_binary_ignored_and_dependencies() {
        let d = tree();
        let (files, done) = collect(&opts(d.path(), "crowns"));
        assert_eq!(
            rels(&files),
            [r"a\docs\notes.md", r"a\src\app.test.ts", r"a\src\app.ts"]
        );
        let app = files.iter().find(|f| f.rel == r"a\src\app.ts").unwrap();
        // "Crowns", "crowns" x3 on line 2, "crowns" in crownsTotal
        assert_eq!(app.n, 5);
        assert_eq!(app.lines.iter().map(|l| l.n).collect::<Vec<_>>(), [1, 2, 3]);
        assert_eq!(app.lines[1].r, vec![[4, 10], [13, 19], [28, 34]]);
        let GrepEvent::Done {
            files,
            matches,
            capped,
            cancelled,
            ..
        } = done
        else {
            panic!()
        };
        assert_eq!((files, matches, capped, cancelled), (3, 8, false, false));
    }

    #[test]
    fn case_word_and_regex() {
        let d = tree();
        let mut o = opts(d.path(), "Crowns");
        o.case = true;
        let (files, _) = collect(&o);
        assert_eq!(files.iter().map(|f| f.n).sum::<usize>(), 2);
        let mut o = opts(d.path(), "crowns");
        o.word = true;
        let (files, _) = collect(&o);
        let app = files.iter().find(|f| f.rel == r"a\src\app.ts").unwrap();
        assert_eq!(app.n, 4, "crownsTotal is not the whole word");
        let mut o = opts(d.path(), r"crowns\w+");
        o.regex = true;
        let (files, _) = collect(&o);
        assert_eq!(rels(&files), [r"a\src\app.ts"]);
        // a plain string is not a regex
        let (files, _) = collect(&opts(d.path(), r"crowns\w+"));
        assert!(files.is_empty());
        // a broken regex is an error, not a crash
        let mut o = opts(d.path(), "crowns(");
        o.regex = true;
        let stop = AtomicBool::new(false);
        let got = Mutex::new(Vec::new());
        run(7, &o, &stop, &|e| {
            got.lock().unwrap().push(e);
            true
        });
        assert!(matches!(
            got.lock().unwrap()[0],
            GrepEvent::Error { id: 7, .. }
        ));
    }

    #[test]
    fn include_and_exclude_globs_and_scope() {
        let d = tree();
        let mut o = opts(d.path(), "crowns");
        o.include = "*.ts".into();
        o.exclude = "*.test.*".into();
        assert_eq!(rels(&collect(&o).0), [r"a\src\app.ts"]);
        let mut o = opts(d.path(), "crowns");
        o.include = "a/docs/**, *.{tsx,md}".into();
        assert_eq!(rels(&collect(&o).0), [r"a\docs\notes.md"]);
        // a folder glob matches at any depth (the root holds many projects); "/" first ties it to the top
        let mut o = opts(d.path(), "crowns");
        o.include = "src/**".into();
        assert_eq!(
            rels(&collect(&o).0),
            [r"a\src\app.test.ts", r"a\src\app.ts"]
        );
        o.include = "/src/**".into();
        assert!(collect(&o).0.is_empty());
        // one folder only, paths still relative to the root
        let mut o = opts(d.path(), "crowns");
        o.dir = d.path().join(r"a\docs").to_string_lossy().into_owned();
        assert_eq!(rels(&collect(&o).0), [r"a\docs\notes.md"]);
        assert_eq!(
            split_globs("*.{ts,tsx}, src\\**,, /top/*"),
            ["*.{ts,tsx}", "**/src/**", "/top/*"]
        );
    }

    #[test]
    fn long_lines_are_cut_around_the_match() {
        let line = format!("{}needle{}", "x".repeat(1000), "y".repeat(1000));
        let h = line_hit(3, &line, &[(1000, 1006)]);
        assert_eq!(h.text.chars().count(), LINE_CHARS);
        assert_eq!(h.cut, 940);
        assert_eq!(h.r, vec![[60, 66]]);
        assert_eq!(&h.text[60..66], "needle");
        let h = line_hit(1, "héllo wörld", &[(7, 13)]);
        assert_eq!(h.r, vec![[6, 11]]);
    }

    #[test]
    fn a_new_search_cancels_the_running_one() {
        // many files, so the first search is still running when the second starts
        let d = tempfile::tempdir().unwrap();
        for i in 0..3000 {
            write(
                d.path(),
                &format!(r"f\{}\{i}.txt", i % 50),
                format!("{}omega\n", "alpha\n".repeat(20)).as_bytes(),
            );
        }
        let greps = Greps::default();
        let (tx, rx) = mpsc::channel::<GrepEvent>();
        let tx = Mutex::new(tx);
        let tx = Arc::new(tx);
        let t1 = tx.clone();
        let first = greps.start(opts(d.path(), "alpha"), move |e| {
            t1.lock().unwrap().send(e).is_ok()
        });
        std::thread::sleep(Duration::from_millis(5));
        let t2 = tx.clone();
        let second = greps.start(opts(d.path(), "omega"), move |e| {
            t2.lock().unwrap().send(e).is_ok()
        });
        assert!(second > first);
        let mut done = std::collections::HashMap::new();
        let end = Instant::now() + Duration::from_secs(30);
        while done.len() < 2 && Instant::now() < end {
            if let Ok(GrepEvent::Done {
                id,
                files,
                cancelled,
                ..
            }) = rx.recv_timeout(Duration::from_secs(1))
            {
                done.insert(id, (files, cancelled));
            }
        }
        let (files2, cancelled2) = done[&second];
        assert!(!cancelled2);
        assert_eq!(files2, 3000);
        let (files1, cancelled1) = done[&first];
        assert!(cancelled1, "the first search was cancelled");
        assert!(files1 < 3000, "{files1}");
    }

    #[test]
    fn a_match_inside_a_character_is_widened_not_a_panic() {
        // "é" is two bytes; a range ending in its middle
        let h = line_hit(1, "café au lait", &[(0, 4)]);
        assert_eq!(h.r, vec![[0, 4]]);
        let d = tempfile::tempdir().unwrap();
        write(d.path(), "a.txt", "café au lait\n".as_bytes());
        let mut o = opts(d.path(), r"(?-u:\xC3)");
        o.regex = true;
        let (files, _) = collect(&o);
        assert_eq!(files[0].lines[0].r, vec![[3, 4]]);
    }

    #[test]
    fn a_closed_page_stops_a_search_that_finds_nothing() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..3000 {
            write(
                d.path(),
                &format!(r"f\{}\{i}.txt", i % 50),
                "nothing here\n".repeat(200).as_bytes(),
            );
        }
        // the webview is gone from the start: every send fails; the first sign-of-life
        // check (every millisecond here) stops the search long before all 3,000 files
        let ended = |pace: Pace, alive: bool| {
            let stop = AtomicBool::new(false);
            let done = Mutex::new(None);
            run_paced(
                1,
                &opts(d.path(), "zzz-never"),
                &stop,
                &|e| {
                    if let GrepEvent::Done {
                        searched,
                        cancelled,
                        timed_out,
                        ..
                    } = e
                    {
                        *done.lock().unwrap() = Some((searched, cancelled, timed_out));
                    }
                    alive
                },
                pace,
            );
            done.into_inner().unwrap().unwrap()
        };
        let quick = Pace {
            alive: Duration::from_millis(1),
            deadline: Duration::from_secs(600),
        };
        let (searched, cancelled, timed_out) = ended(quick, false);
        assert!(
            cancelled && !timed_out,
            "the search did not notice the page was gone"
        );
        assert!(searched < 3000, "it searched every file ({searched})");
        // a page that listens but left (a reload): the deadline ends it
        let short = Pace {
            alive: Duration::from_secs(600),
            deadline: Duration::from_millis(1),
        };
        let (searched, cancelled, timed_out) = ended(short, true);
        assert!(
            timed_out && !cancelled && searched < 3000,
            "{searched} {cancelled} {timed_out}"
        );
        // the full search, for comparison, does reach every file
        let (searched, cancelled, _) = ended(Pace::default(), true);
        assert!(!cancelled && searched == 3000);
        let greps = Greps::default();
        let id = greps.start(opts(d.path(), "zzz"), |_| true);
        greps.cancel(id + 1); // not the running one: nothing happens
        assert!(greps.current.lock().unwrap().is_some());
        greps.cancel(id);
        assert!(greps.current.lock().unwrap().is_none());
    }

    #[test]
    fn huge_patterns_are_refused() {
        let d = tempfile::tempdir().unwrap();
        let mut o = opts(d.path(), r"\w{1000}\w{1000}\w{1000}");
        o.regex = true;
        assert!(matcher(&o).is_err());
    }

    #[test]
    fn matches_are_capped() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..200 {
            write(
                d.path(),
                &format!("big{i}.txt"),
                "hit
"
                .repeat(400)
                .as_bytes(),
            );
        }
        let (files, done) = collect(&opts(d.path(), "hit"));
        let GrepEvent::Done {
            matches, capped, ..
        } = done
        else {
            panic!()
        };
        assert!(capped);
        assert_eq!(matches, MAX_MATCHES);
        assert!(files.len() < 200);
    }
}
