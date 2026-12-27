//! Replace in files (round 60 C, side by side): the plan behind the review, the
//! apply of the changes the user ticked, and Undo.
//!
//! The page runs search in files first (`grep.rs`); its files come here with the
//! same options and the replacement. `plan` reads each file once and finds every
//! match the same way search does (`grep::matcher`, line by line, the line's end
//! left out), and keeps what it found in memory: each file's SHA-256 and its
//! matches with their replacement (a regex's `$1` and `${name}` filled in). The
//! page gets the changed lines with a little context and ticks lines.
//!
//! `apply` writes only the ticked lines of files whose bytes are still what the
//! plan read (a file changed on disk since is named and left alone), each through
//! a temporary file beside it and a rename, so a file is never half written. A
//! file is locked (listed, never written) when it is read-only, binary (a NUL
//! byte), not UTF-8 text, too big, gone, outside the root or inside `.git`; the
//! page adds files with unsaved edits in Nova. What Undo needs (each changed
//! file's exact old bytes and the hash of what was written) stays in memory for
//! this run until the next replace; Undo puts back only files still as written.
//!
//! Logged: counts and times only. Never a path, the find text, the replacement or
//! file contents.

use std::fs;
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use grep_matcher::{Captures as _, Matcher as _};
use grep_regex::RegexMatcher;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::grep::{GrepOpts, MAX_FILE, matcher};
use crate::search::rel_of;

/// Files one plan takes (search in files reports at most 20,000 matches anyway).
pub const MAX_FILES: usize = 2000;
/// Changed lines one file may have; past it the file is locked ("too many").
pub const MAX_LINES: usize = 1000;
/// Matches one file may have; past it the file is locked ("too many").
pub const MAX_MATCHES: usize = 5000;
/// A line up to this many chars is shown whole; a longer one as a piece around
/// each match (every match is shown, none is left out).
const SHOW_CHARS: usize = 400;
/// Chars shown before and after each match of a long line.
const AROUND: usize = 40;
/// A match or a replacement longer than this (bytes) locks the file ("long"):
/// the review shows every match and replacement whole, so it must stay readable.
const LONG: usize = 1000;
/// Unchanged lines shown before and after a changed one.
const CONTEXT: usize = 2;

/// One line the review shows: its number, its text (a long line as the pieces
/// around its matches, "…" between them), and for a changed line every match
/// (UTF-16 ranges in `t`) and what each becomes.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Row {
    pub n: u64,
    pub t: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub m: Vec<[u32; 2]>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub w: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlanFile {
    pub path: String,
    pub rel: String,
    /// Why it cannot change ("" when it can): readonly, binary, encoding, big,
    /// gone, outside, many, long.
    pub lock: &'static str,
    /// Matches in the file.
    pub n: usize,
    /// Changed lines (each one tick).
    pub lines: usize,
    pub rows: Vec<Row>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Plan {
    pub id: u64,
    pub files: Vec<PlanFile>,
    pub matches: usize,
    pub ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Pick {
    pub path: String,
    /// Line numbers the user ticked.
    pub lines: Vec<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Done {
    pub path: String,
    /// done, changed (on disk since the plan), readonly, gone, failed, none
    /// (nothing ticked matched); for undo also unsaved (skipped: edits in Nova).
    pub st: &'static str,
    /// Matches written.
    pub n: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct Applied {
    pub files: Vec<Done>,
    /// Files written.
    pub written: usize,
    /// Matches written.
    pub matches: usize,
    pub ms: u64,
}

/// One match: its line, its bytes in the file, what it becomes.
#[derive(Debug, Clone, PartialEq)]
pub struct Hit {
    pub line: u64,
    pub start: usize,
    pub end: usize,
    pub rep: Vec<u8>,
}

struct Held {
    path: PathBuf,
    sum: Vec<u8>,
    hits: Vec<Hit>,
}

struct Wrote {
    path: PathBuf,
    orig: Vec<u8>,
    sum: Vec<u8>,
}

#[derive(Default)]
struct St {
    next: u64,
    plan: Option<(u64, Vec<Held>)>,
    undo: Vec<Wrote>,
}

/// The plan of the open review and what Undo puts back (Tauri state).
#[derive(Default)]
pub struct Replaces {
    st: Mutex<St>,
}

fn sum(b: &[u8]) -> Vec<u8> {
    Sha256::digest(b).to_vec()
}

/// Every match of `m` in `text`, line by line (a line's "\r\n" or "\n" is never
/// part of one; empty matches are skipped, as search does), with what each
/// becomes: `replace` as written, or with a regex its `$1` / `${name}` filled in.
pub fn find_hits(m: &RegexMatcher, regex: bool, text: &str, replace: &str) -> Vec<Hit> {
    let mut out = Vec::new();
    let mut off = 0usize;
    let mut caps = match m.new_captures() {
        Ok(c) => c,
        Err(_) => return out,
    };
    for (i, raw) in text.split('\n').enumerate() {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        let lb = line.as_bytes();
        let n = i as u64 + 1;
        let _ = m.captures_iter(lb, &mut caps, |c| {
            if let Some(mm) = c.get(0)
                && mm.start() < mm.end()
            {
                let rep = if regex {
                    let mut dst = Vec::new();
                    c.interpolate(
                        |name| m.capture_index(name),
                        lb,
                        replace.as_bytes(),
                        &mut dst,
                    );
                    dst
                } else {
                    replace.as_bytes().to_vec()
                };
                out.push(Hit {
                    line: n,
                    start: off + mm.start(),
                    end: off + mm.end(),
                    rep,
                });
            }
            true
        });
        off += raw.len() + 1;
    }
    out
}

/// `bytes` with `hits` (in order, not overlapping) replaced.
pub fn apply_hits(bytes: &[u8], hits: &[&Hit]) -> Vec<u8> {
    let mut out = Vec::with_capacity(bytes.len());
    let mut p = 0usize;
    for h in hits {
        if h.start < p || h.end > bytes.len() {
            continue;
        }
        out.extend_from_slice(&bytes[p..h.start]);
        out.extend_from_slice(&h.rep);
        p = h.end;
    }
    out.extend_from_slice(&bytes[p..]);
    out
}

/// `s` moved back `n` chars from byte `b` (at most to its start).
fn back(s: &str, b: usize, n: usize) -> usize {
    s[..b]
        .char_indices()
        .rev()
        .take(n)
        .last()
        .map_or(b, |(i, _)| i)
}

/// `s` moved on `n` chars from byte `b` (at most to its end).
fn fwd(s: &str, b: usize, n: usize) -> usize {
    s[b..].char_indices().nth(n).map_or(s.len(), |(i, _)| b + i)
}

/// A line for the page with every one of `ranges` (byte ranges, in order, not
/// overlapping) in UTF-16 units. A line up to `SHOW_CHARS` chars is whole; a
/// longer one with matches is the pieces `AROUND` each match (joined when they
/// touch, "…" where text is left out), so no match is ever left out; a longer one
/// without matches (context) is its first `SHOW_CHARS` chars and "…".
fn show(line: &str, ranges: &[(usize, usize)]) -> (String, Vec<[u32; 2]>) {
    let u16s = |a: usize, b: usize| line[a..b].encode_utf16().count() as u32;
    if line.chars().nth(SHOW_CHARS).is_none() {
        return (
            line.to_string(),
            ranges
                .iter()
                .map(|&(a, b)| [u16s(0, a), u16s(0, b)])
                .collect(),
        );
    }
    if ranges.is_empty() {
        let end = fwd(line, 0, SHOW_CHARS);
        return (format!("{}…", &line[..end]), Vec::new());
    }
    let mut wins: Vec<(usize, usize)> = Vec::new();
    for &(a, b) in ranges {
        let w = (back(line, a, AROUND), fwd(line, b, AROUND));
        match wins.last_mut() {
            Some(last) if w.0 <= last.1 => last.1 = last.1.max(w.1),
            _ => wins.push(w),
        }
    }
    let (mut text, mut at, mut out) = (String::new(), 0u32, Vec::with_capacity(ranges.len()));
    let mut ri = 0;
    for (k, &(ws, we)) in wins.iter().enumerate() {
        if k > 0 || ws > 0 {
            text.push('…');
            at += 1;
        }
        while ri < ranges.len() && ranges[ri].0 < we {
            let (a, b) = ranges[ri];
            out.push([at + u16s(ws, a), at + u16s(ws, b)]);
            ri += 1;
        }
        text.push_str(&line[ws..we]);
        at += u16s(ws, we);
    }
    if wins.last().is_some_and(|w| w.1 < line.len()) {
        text.push('…');
    }
    (text, out)
}

/// The review's rows: every changed line with `CONTEXT` lines around it.
fn rows_of(text: &str, hits: &[Hit]) -> Vec<Row> {
    let mut lines: Vec<&str> = text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .collect();
    // the end of the last line is not the start of another
    if text.ends_with('\n') {
        lines.pop();
    }
    let mut starts = Vec::with_capacity(lines.len());
    let mut off = 0usize;
    for raw in text.split('\n') {
        starts.push(off);
        off += raw.len() + 1;
    }
    let mut changed: Vec<u64> = hits.iter().map(|h| h.line).collect();
    changed.dedup();
    let mut want = std::collections::BTreeSet::new();
    for &n in &changed {
        let i = n as usize - 1;
        for k in i.saturating_sub(CONTEXT)..=(i + CONTEXT).min(lines.len().saturating_sub(1)) {
            want.insert(k);
        }
    }
    let mut out = Vec::with_capacity(want.len());
    for k in want {
        let n = k as u64 + 1;
        let line = lines[k];
        let mine: Vec<&Hit> = hits.iter().filter(|h| h.line == n).collect();
        if mine.is_empty() {
            let (t, _) = show(line, &[]);
            out.push(Row {
                n,
                t,
                m: Vec::new(),
                w: Vec::new(),
            });
            continue;
        }
        let ranges: Vec<(usize, usize)> = mine
            .iter()
            .map(|h| (h.start - starts[k], h.end - starts[k]))
            .collect();
        let (t, m) = show(line, &ranges);
        // what each match becomes, in order (each one whole: a long one locks the file)
        let w = mine
            .iter()
            .map(|h| String::from_utf8_lossy(&h.rep).into_owned())
            .collect();
        out.push(Row { n, t, m, w });
    }
    out
}

/// Inside `.git`, or a `..` anywhere: never changed.
fn bad_path(p: &Path) -> bool {
    p.components().any(|c| match c {
        Component::ParentDir => true,
        Component::Normal(s) => s.eq_ignore_ascii_case(".git"),
        _ => false,
    })
}

/// The same file, as Windows names it: case and slashes aside.
fn same_path(a: &Path, b: &Path) -> bool {
    let k = |p: &Path| {
        p.to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    k(a) == k(b)
}

fn readonly(p: &Path) -> bool {
    fs::metadata(p).is_ok_and(|m| m.permissions().readonly())
}

/// One file of a plan: what the page shows, and what apply needs (none when locked).
fn plan_file(
    path: &str,
    root: &Path,
    m: &RegexMatcher,
    regex: bool,
    replace: &str,
) -> (PlanFile, Option<Held>) {
    let p = PathBuf::from(path);
    let rel = rel_of(root, &p);
    let mut f = PlanFile {
        path: path.to_string(),
        rel: rel.clone().unwrap_or_else(|| path.to_string()),
        lock: "",
        n: 0,
        lines: 0,
        rows: Vec::new(),
    };
    if rel.is_none() || bad_path(&p) {
        f.lock = "outside";
        return (f, None);
    }
    let meta = match fs::metadata(&p) {
        Ok(m) if m.is_file() => m,
        _ => {
            f.lock = "gone";
            return (f, None);
        }
    };
    if meta.len() > MAX_FILE {
        f.lock = "big";
        return (f, None);
    }
    let Ok(bytes) = fs::read(&p) else {
        f.lock = "gone";
        return (f, None);
    };
    let lossy;
    let text: &str = match std::str::from_utf8(&bytes) {
        Ok(t) => t,
        Err(_) => {
            lossy = String::from_utf8_lossy(&bytes).into_owned();
            f.lock = "encoding";
            &lossy
        }
    };
    if bytes.contains(&0) {
        f.lock = "binary";
    } else if meta.permissions().readonly() && f.lock.is_empty() {
        f.lock = "readonly";
    }
    let hits = find_hits(m, regex, text, replace);
    f.n = hits.len();
    let mut ls: Vec<u64> = hits.iter().map(|h| h.line).collect();
    ls.dedup();
    f.lines = ls.len();
    if f.lock.is_empty() && (f.lines > MAX_LINES || f.n > MAX_MATCHES) {
        f.lock = "many";
    } else if f.lock.is_empty()
        && hits
            .iter()
            .any(|h| h.end - h.start > LONG || h.rep.len() > LONG)
    {
        f.lock = "long";
    }
    if !f.lock.is_empty() || hits.is_empty() {
        return (f, None);
    }
    f.rows = rows_of(text, &hits);
    let held = Held {
        path: p,
        sum: sum(&bytes),
        hits,
    };
    (f, Some(held))
}

static TMP: AtomicU64 = AtomicU64::new(0);

/// Writes `bytes` to `path` through a temporary file in the same folder and a
/// rename over it, so the file is either the old or the new one, never half; the
/// old file's permissions are kept.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    write_atomic_if(path, bytes, || true).map(drop)
}

/// The same for a file that another program may write, too: `still` is asked when
/// the new file is ready and only the rename is left. False: nothing was replaced.
pub fn write_atomic_if(path: &Path, bytes: &[u8], still: impl FnOnce() -> bool) -> std::io::Result<bool> {
    let dir = path
        .parent()
        .ok_or_else(|| std::io::Error::other("no folder"))?;
    let name = path
        .file_name()
        .map_or_else(String::new, |n| n.to_string_lossy().into_owned());
    let tmp = dir.join(format!(
        ".{name}.nova-replace-{}-{}.tmp",
        std::process::id(),
        TMP.fetch_add(1, Ordering::Relaxed)
    ));
    let res = (|| {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        if let Ok(m) = fs::metadata(path) {
            let _ = fs::set_permissions(&tmp, m.permissions());
        }
        if !still() {
            return Ok(false);
        }
        fs::rename(&tmp, path).map(|()| true)
    })();
    if !matches!(res, Ok(true)) {
        let _ = fs::remove_file(&tmp);
    }
    res
}

fn ms(t: Instant) -> u64 {
    t.elapsed().as_millis() as u64
}

impl Replaces {
    /// Reads `files` and finds their matches with `o` (the search's options); the
    /// plan replaces the one before (its id goes with apply).
    pub fn plan(&self, o: &GrepOpts, replace: &str, files: &[String]) -> Result<Plan, String> {
        let t = Instant::now();
        if o.query.is_empty() {
            return Err("Nothing to find.".into());
        }
        if files.len() > MAX_FILES {
            return Err(format!(
                "Too many files to review at once (over {MAX_FILES}). Narrow the search."
            ));
        }
        // the matcher's own error quotes the pattern, and this error is logged:
        // a fixed sentence instead
        let m = matcher(o).map_err(|_| {
            if o.regex {
                "That is not a valid regular expression.".to_string()
            } else {
                "Nova could not search for that text.".to_string()
            }
        })?;
        let root = PathBuf::from(if o.root.is_empty() { &o.dir } else { &o.root });
        let mut out = Vec::new();
        let mut held = Vec::new();
        let mut matches = 0;
        for path in files {
            let (f, h) = plan_file(path, &root, &m, o.regex, replace);
            if f.n == 0 && f.lock.is_empty() {
                continue;
            }
            matches += f.n;
            out.push(f);
            if let Some(h) = h {
                held.push(h);
            }
        }
        let mut st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        st.next += 1;
        let id = st.next;
        st.plan = Some((id, held));
        Ok(Plan {
            id,
            files: out,
            matches,
            ms: ms(t),
        })
    }

    /// Writes the ticked lines of plan `id`. Each file is read again first: one
    /// whose bytes are not what the plan read is left alone ("changed"). What was
    /// written becomes Undo's (replacing the last replace's). The plan is used up.
    pub fn apply(&self, id: u64, picks: &[Pick]) -> Result<Applied, String> {
        let t = Instant::now();
        let mut st = self.st.lock().unwrap_or_else(|e| e.into_inner());
        let held = match st.plan.take() {
            Some((pid, h)) if pid == id => h,
            other => {
                st.plan = other;
                return Err("The review is out of date. Review the changes again.".into());
            }
        };
        let mut files = Vec::new();
        let mut undo = Vec::new();
        let (mut written, mut matches) = (0, 0);
        for pk in picks {
            let p = PathBuf::from(&pk.path);
            let Some(h) = held.iter().find(|h| h.path == p) else {
                continue;
            };
            let want: std::collections::HashSet<u64> = pk.lines.iter().copied().collect();
            let mine: Vec<&Hit> = h.hits.iter().filter(|x| want.contains(&x.line)).collect();
            let mut d = Done {
                path: pk.path.clone(),
                st: "none",
                n: 0,
            };
            if mine.is_empty() {
                files.push(d);
                continue;
            }
            d.st = match fs::read(&p) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => "gone",
                Err(_) => "failed",
                Ok(b) if sum(&b) != h.sum => "changed",
                Ok(_) if readonly(&p) => "readonly",
                Ok(b) => {
                    let new = apply_hits(&b, &mine);
                    match write_atomic(&p, &new) {
                        Ok(()) => {
                            undo.push(Wrote {
                                path: p.clone(),
                                sum: sum(&new),
                                orig: b,
                            });
                            d.n = mine.len();
                            written += 1;
                            matches += mine.len();
                            "done"
                        }
                        Err(_) => "failed",
                    }
                }
            };
            files.push(d);
        }
        if !undo.is_empty() {
            st.undo = undo;
        }
        Ok(Applied {
            files,
            written,
            matches,
            ms: ms(t),
        })
    }

    /// Puts back every file the last replace wrote that is still as written; one
    /// changed since (or gone) is named and left alone, and dropped. A file in
    /// `skip` (unsaved edits in Nova) is named "unsaved" and not touched, and one
    /// that could not be read or written is "failed": both keep their old bytes, so
    /// a later Undo can still put them back (unless a newer replace wrote meanwhile).
    pub fn undo(&self, skip: &[String]) -> Applied {
        let t = Instant::now();
        let list = std::mem::take(&mut self.st.lock().unwrap_or_else(|e| e.into_inner()).undo);
        let mut files = Vec::new();
        let mut keep = Vec::new();
        let mut written = 0;
        for w in list {
            let st = if skip.iter().any(|s| same_path(Path::new(s), &w.path)) {
                "unsaved"
            } else {
                match fs::read(&w.path) {
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => "gone",
                    Err(_) => "failed",
                    Ok(b) if sum(&b) != w.sum => "changed",
                    Ok(_) => match write_atomic(&w.path, &w.orig) {
                        Ok(()) => {
                            written += 1;
                            "done"
                        }
                        Err(_) => "failed",
                    },
                }
            };
            files.push(Done {
                path: w.path.to_string_lossy().into_owned(),
                st,
                n: 0,
            });
            if st == "unsaved" || st == "failed" {
                keep.push(w);
            }
        }
        let mut g = self.st.lock().unwrap_or_else(|e| e.into_inner());
        if g.undo.is_empty() {
            g.undo = keep;
        }
        Applied {
            files,
            written,
            matches: 0,
            ms: ms(t),
        }
    }

    /// Files Undo would put back (0: nothing to undo).
    #[cfg(test)]
    pub fn undo_count(&self) -> usize {
        self.st.lock().unwrap_or_else(|e| e.into_inner()).undo.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(root: &Path, q: &str) -> GrepOpts {
        let s = root.to_string_lossy().into_owned();
        GrepOpts {
            dir: s.clone(),
            root: s,
            query: q.into(),
            ..GrepOpts::default()
        }
    }

    fn put(root: &Path, rel: &str, text: &[u8]) -> String {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, text).unwrap();
        p.to_string_lossy().into_owned()
    }

    fn lines_of(f: &PlanFile) -> Vec<u64> {
        f.rows
            .iter()
            .filter(|r| !r.m.is_empty())
            .map(|r| r.n)
            .collect()
    }

    #[test]
    fn finds_and_applies_a_set_of_matches_to_text() {
        let mut o = opts(Path::new("."), "getUser");
        let m = matcher(&o).unwrap();
        let text = "a getUser(1)\r\nb GETUSER getUser\nc none\n";
        let hits = find_hits(&m, false, text, "fetchProfile");
        assert_eq!(hits.iter().map(|h| h.line).collect::<Vec<_>>(), [1, 2, 2]);
        // all: the line ends are kept as they were
        let all: Vec<&Hit> = hits.iter().collect();
        assert_eq!(
            String::from_utf8(apply_hits(text.as_bytes(), &all)).unwrap(),
            "a fetchProfile(1)\r\nb fetchProfile fetchProfile\nc none\n"
        );
        // only line 2
        let two: Vec<&Hit> = hits.iter().filter(|h| h.line == 2).collect();
        assert_eq!(
            String::from_utf8(apply_hits(text.as_bytes(), &two)).unwrap(),
            "a getUser(1)\r\nb fetchProfile fetchProfile\nc none\n"
        );
        // match case, whole word and a regex with a group, as search runs them
        o.case = true;
        let m = matcher(&o).unwrap();
        assert_eq!(find_hits(&m, false, text, "x").len(), 2);
        let mut o = opts(Path::new("."), r"get(\w+)\(");
        o.regex = true;
        let m = matcher(&o).unwrap();
        let hits = find_hits(&m, true, text, "fetch${1}Now(");
        let all: Vec<&Hit> = hits.iter().collect();
        assert_eq!(
            String::from_utf8(apply_hits(text.as_bytes(), &all)).unwrap(),
            "a fetchUserNow(1)\r\nb GETUSER getUser\nc none\n"
        );
        // a "$" in a plain replacement is written as it is
        let o = opts(Path::new("."), "none");
        let m = matcher(&o).unwrap();
        let hits = find_hits(&m, false, text, "$1");
        assert_eq!(hits[0].rep, b"$1");
        // a regex never matches across a line end, and "\s" never takes the "\r"
        let mut o = opts(Path::new("."), r"\)\s*");
        o.regex = true;
        let m = matcher(&o).unwrap();
        let hits = find_hits(&m, true, text, ")");
        let all: Vec<&Hit> = hits.iter().collect();
        assert_eq!(
            String::from_utf8(apply_hits(text.as_bytes(), &all)).unwrap(),
            text
        );
    }

    #[test]
    fn the_review_shows_changed_lines_with_context_and_what_each_becomes() {
        let o = opts(Path::new("."), "foo");
        let m = matcher(&o).unwrap();
        let text = "1\n2\n3\n4 foo\n5\n6\n7\n8\n9\n10 foo foo\n";
        let hits = find_hits(&m, false, text, "bar");
        let rows = rows_of(text, &hits);
        assert_eq!(
            rows.iter().map(|r| r.n).collect::<Vec<_>>(),
            [2, 3, 4, 5, 6, 8, 9, 10]
        );
        let r = rows.iter().find(|r| r.n == 10).unwrap();
        assert_eq!(r.m, vec![[3, 6], [7, 10]]);
        assert_eq!(r.w, ["bar", "bar"]);
        // a long line shows the pieces around every match, none left out, "…"
        // where text is left out, the ranges moved with them
        let long = format!(
            "{}foo{}é foo{}foo{}\n",
            "x".repeat(1000),
            "y".repeat(500),
            "z".repeat(10),
            "w".repeat(100)
        );
        let hits = find_hits(&m, false, &long, "bar");
        assert_eq!(hits.len(), 3);
        let rows = rows_of(&long, &hits);
        assert!(rows[0].t.starts_with('…') && rows[0].t.ends_with('…'));
        assert!(rows[0].t.chars().count() < 300);
        assert_eq!(rows[0].m.len(), 3);
        assert_eq!(rows[0].w, ["bar", "bar", "bar"]);
        let u: Vec<u16> = rows[0].t.encode_utf16().collect();
        for [a, b] in &rows[0].m {
            assert_eq!(
                String::from_utf16(&u[*a as usize..*b as usize]).unwrap(),
                "foo"
            );
        }
        // the two near ones share a piece, the far one has its own
        assert_eq!(rows[0].t.matches('…').count(), 3);
        // a long line without a match (context) is its start and "…"
        let (t, r) = show(&"q".repeat(1000), &[]);
        assert_eq!((t.chars().count(), r.len()), (SHOW_CHARS + 1, 0));
    }

    #[test]
    fn plan_apply_and_undo_restore_the_exact_bytes() {
        let d = tempfile::tempdir().unwrap();
        let a = put(
            d.path(),
            r"p\a.ts",
            b"let getUser = 1;\r\n// getUser\r\nend\r\n",
        );
        let b = put(d.path(), r"p\b.md", "Call getUser (é).\n".as_bytes());
        let orig_a = fs::read(&a).unwrap();
        let r = Replaces::default();
        let plan = r
            .plan(
                &opts(d.path(), "getUser"),
                "fetchProfile",
                &[a.clone(), b.clone()],
            )
            .unwrap();
        assert_eq!(plan.matches, 3);
        let fa = plan.files.iter().find(|f| f.path == a).unwrap();
        assert_eq!((fa.lock, fa.n, fa.lines), ("", 2, 2));
        assert_eq!(lines_of(fa), [1, 2]);
        // only line 1 of a.ts, all of b.md
        let out = r
            .apply(
                plan.id,
                &[
                    Pick {
                        path: a.clone(),
                        lines: vec![1],
                    },
                    Pick {
                        path: b.clone(),
                        lines: vec![1],
                    },
                ],
            )
            .unwrap();
        assert_eq!((out.written, out.matches), (2, 2));
        assert_eq!(
            fs::read_to_string(&a).unwrap(),
            "let fetchProfile = 1;\r\n// getUser\r\nend\r\n"
        );
        assert_eq!(fs::read_to_string(&b).unwrap(), "Call fetchProfile (é).\n");
        // no temporary file is left beside them
        assert_eq!(fs::read_dir(d.path().join("p")).unwrap().count(), 2);
        // the plan is used up
        assert!(r.apply(plan.id, &[]).is_err());
        assert_eq!(r.undo_count(), 2);
        // b.md changed again since: Undo leaves it and puts a.ts back byte for byte
        fs::write(&b, "mine now\n").unwrap();
        let u = r.undo(&[]);
        assert_eq!(u.written, 1);
        assert_eq!(u.files.iter().find(|f| f.path == b).unwrap().st, "changed");
        assert_eq!(fs::read(&a).unwrap(), orig_a);
        assert_eq!(fs::read_to_string(&b).unwrap(), "mine now\n");
        assert_eq!(r.undo_count(), 0);
        assert_eq!(r.undo(&[]).written, 0);
    }

    #[test]
    fn a_file_changed_on_disk_since_the_review_is_refused() {
        let d = tempfile::tempdir().unwrap();
        let a = put(d.path(), "a.txt", b"one foo\n");
        let b = put(d.path(), "b.txt", b"two foo\n");
        let r = Replaces::default();
        let plan = r
            .plan(&opts(d.path(), "foo"), "bar", &[a.clone(), b.clone()])
            .unwrap();
        fs::write(&a, "one foo, edited\n").unwrap();
        let out = r
            .apply(
                plan.id,
                &[
                    Pick {
                        path: a.clone(),
                        lines: vec![1],
                    },
                    Pick {
                        path: b.clone(),
                        lines: vec![1],
                    },
                ],
            )
            .unwrap();
        assert_eq!(out.files[0].st, "changed");
        assert_eq!(out.files[1].st, "done");
        assert_eq!(fs::read_to_string(&a).unwrap(), "one foo, edited\n");
        assert_eq!(fs::read_to_string(&b).unwrap(), "two bar\n");
        // an older plan's id is refused and the newer plan stays
        let p1 = r
            .plan(&opts(d.path(), "bar"), "baz", std::slice::from_ref(&b))
            .unwrap();
        let p2 = r
            .plan(&opts(d.path(), "bar"), "qux", std::slice::from_ref(&b))
            .unwrap();
        assert!(
            r.apply(
                p1.id,
                &[Pick {
                    path: b.clone(),
                    lines: vec![1]
                }]
            )
            .is_err()
        );
        let out = r
            .apply(
                p2.id,
                &[Pick {
                    path: b.clone(),
                    lines: vec![1],
                }],
            )
            .unwrap();
        assert_eq!(out.written, 1);
        assert_eq!(fs::read_to_string(&b).unwrap(), "two qux\n");
    }

    #[test]
    fn locked_files_are_listed_and_never_written() {
        let d = tempfile::tempdir().unwrap();
        let ro = put(d.path(), "ro.txt", b"foo\n");
        let mut perm = fs::metadata(&ro).unwrap().permissions();
        perm.set_readonly(true);
        fs::set_permissions(&ro, perm).unwrap();
        let bin = put(d.path(), "x.bin", b"foo\0foo\n");
        let latin = put(d.path(), "l.txt", b"foo caf\xe9\n");
        let git = put(d.path(), r".git\config", b"foo\n");
        let outside = tempfile::tempdir().unwrap();
        let out = put(outside.path(), "o.txt", b"foo\n");
        let r = Replaces::default();
        let files = [
            ro.clone(),
            bin.clone(),
            latin.clone(),
            git.clone(),
            out.clone(),
        ];
        let plan = r.plan(&opts(d.path(), "foo"), "bar", &files).unwrap();
        let lock = |p: &str| plan.files.iter().find(|f| f.path == p).unwrap().lock;
        assert_eq!(
            [lock(&ro), lock(&bin), lock(&latin), lock(&git), lock(&out)],
            ["readonly", "binary", "encoding", "outside", "outside"]
        );
        assert!(plan.files.iter().all(|f| f.rows.is_empty()));
        let picks: Vec<Pick> = files
            .iter()
            .map(|p| Pick {
                path: p.clone(),
                lines: vec![1],
            })
            .collect();
        let a = r.apply(plan.id, &picks).unwrap();
        assert_eq!(a.written, 0);
        assert_eq!(fs::read(&bin).unwrap(), b"foo\0foo\n");
        assert_eq!(fs::read(&ro).unwrap(), b"foo\n");
        let mut perm = fs::metadata(&ro).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(false);
        fs::set_permissions(&ro, perm).unwrap();
    }

    #[test]
    fn undo_skips_a_file_with_unsaved_edits_and_keeps_its_original() {
        let d = tempfile::tempdir().unwrap();
        let a = put(d.path(), "a.txt", b"one foo\n");
        let b = put(d.path(), "b.txt", b"two foo\n");
        let r = Replaces::default();
        let plan = r
            .plan(&opts(d.path(), "foo"), "bar", &[a.clone(), b.clone()])
            .unwrap();
        let picks = [a.clone(), b.clone()].map(|p| Pick {
            path: p,
            lines: vec![1],
        });
        assert_eq!(r.apply(plan.id, &picks).unwrap().written, 2);
        // a.txt is open with unsaved edits in Nova (named as the page may name it)
        let u = r.undo(&[a.to_uppercase().replace('\\', "/")]);
        assert_eq!(u.written, 1);
        assert_eq!(u.files.iter().find(|f| f.path == a).unwrap().st, "unsaved");
        assert_eq!(fs::read_to_string(&a).unwrap(), "one bar\n");
        assert_eq!(fs::read_to_string(&b).unwrap(), "two foo\n");
        // it is kept: a later Undo puts it back
        assert_eq!(r.undo_count(), 1);
        let u = r.undo(&[]);
        assert_eq!((u.written, u.files.len()), (1, 1));
        assert_eq!(fs::read_to_string(&a).unwrap(), "one foo\n");
        assert_eq!(r.undo_count(), 0);
    }

    #[cfg(windows)]
    #[test]
    fn a_restore_that_failed_keeps_its_original_for_another_undo() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = tempfile::tempdir().unwrap();
        let a = put(d.path(), "a.txt", b"one foo\n");
        let r = Replaces::default();
        let plan = r
            .plan(&opts(d.path(), "foo"), "bar", std::slice::from_ref(&a))
            .unwrap();
        let pick = Pick {
            path: a.clone(),
            lines: vec![1],
        };
        assert_eq!(r.apply(plan.id, &[pick]).unwrap().written, 1);
        // another program holds the file with no sharing: neither read nor written
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&a)
            .unwrap();
        let u = r.undo(&[]);
        assert_eq!((u.written, u.files[0].st), (0, "failed"));
        assert_eq!(r.undo_count(), 1);
        drop(held);
        assert_eq!(r.undo(&[]).written, 1);
        assert_eq!(fs::read_to_string(&a).unwrap(), "one foo\n");
    }

    #[test]
    fn a_bad_pattern_fails_with_a_fixed_sentence_never_the_pattern() {
        let d = tempfile::tempdir().unwrap();
        let a = put(d.path(), "a.txt", b"x\n");
        let mut o = opts(d.path(), "secretWord(");
        o.regex = true;
        let e = Replaces::default()
            .plan(&o, "y", std::slice::from_ref(&a))
            .unwrap_err();
        assert_eq!(e, "That is not a valid regular expression.");
        assert!(!e.contains("secretWord"));
    }

    #[test]
    fn a_match_or_replacement_too_long_to_show_locks_the_file() {
        let d = tempfile::tempdir().unwrap();
        let a = put(
            d.path(),
            "a.txt",
            format!("{}\n", "k".repeat(2000)).as_bytes(),
        );
        let b = put(d.path(), "b.txt", b"short k\n");
        let mut o = opts(d.path(), "k+");
        o.regex = true;
        let r = Replaces::default();
        let p = r.plan(&o, "v", &[a.clone(), b.clone()]).unwrap();
        assert_eq!(p.files.iter().find(|f| f.path == a).unwrap().lock, "long");
        let p = r
            .plan(
                &opts(d.path(), "short"),
                &"v".repeat(2000),
                std::slice::from_ref(&b),
            )
            .unwrap();
        assert_eq!(p.files[0].lock, "long");
    }
}
