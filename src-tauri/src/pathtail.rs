//! A file in terminal output that an agent names by the end of its path ("evidence\a.jpg") or by its name alone
//! ("cart.js"): the files in the window's project it may be, newest first. Asked as the pointer rests on a line.
//! Git-ignored files count (agents keep their notes there), so this lists the project itself, within limits, and not the
//! search index. The last list is kept for a few seconds, longer when it was slow to make, so moving the pointer over
//! many lines costs little. Neither the words nor what was found is ever logged.

use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use ignore::WalkBuilder;

use crate::search::skip_name;

const MAX_ENTRIES: usize = 60_000;
/// How long a listing may take in a project, and in a folder that is in none (a home folder, a folder of projects).
const MAX_TIME: Duration = Duration::from_millis(1500);
const MAX_TIME_LOOSE: Duration = Duration::from_millis(400);
/// A listing is used again for this long, or for this many times what it took, whichever is longer.
const KEEP: Duration = Duration::from_secs(4);
const KEEP_TIMES: u32 = 20;
const MAX_TAILS: usize = 24;
const MAX_SAME: usize = 12;
const MAX_UP: usize = 12;

/// A folder's files: the name in lower case, and the path.
struct Listing {
    root: PathBuf,
    until: Instant,
    files: Vec<(String, PathBuf)>,
}
static LAST: Mutex<Option<Listing>> = Mutex::new(None);

/// The project `dir` is in (the nearest folder up with a `.git`), if any.
fn project(dir: &Path) -> Option<&Path> {
    dir.ancestors().take(MAX_UP).find(|d| d.join(".git").exists())
}

/// The parts of a tail, in lower case; None when it leads elsewhere (a drive, a way up).
fn parts(tail: &str) -> Option<Vec<String>> {
    let p: Option<Vec<String>> = Path::new(tail)
        .components()
        .map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_lowercase()),
            _ => None,
        })
        .collect();
    p.filter(|p| !p.is_empty())
}

fn list(root: &Path, limit: Duration) -> Vec<(String, PathBuf)> {
    let t0 = Instant::now();
    WalkBuilder::new(root)
        .standard_filters(false)
        .follow_links(false)
        .filter_entry(|e| e.depth() == 0 || !e.file_type().is_some_and(|t| t.is_dir()) || !skip_name(&e.file_name().to_string_lossy()))
        .build()
        .take(MAX_ENTRIES)
        .take_while(|_| t0.elapsed() < limit)
        .flatten()
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()))
        .map(|e| (e.file_name().to_string_lossy().to_lowercase(), e.into_path()))
        .collect()
}

fn ends_with(path: &Path, want: &[String]) -> bool {
    let mut have = path.iter().rev();
    want.iter().rev().all(|w| have.next().is_some_and(|h| h.to_string_lossy().to_lowercase() == *w))
}

/// For each tail the files that end with it, the one changed last first, at most `MAX_SAME`.
pub fn find(dir: &Path, tails: &[String]) -> Vec<Vec<PathBuf>> {
    let want: Vec<_> = tails.iter().enumerate().map(|(i, t)| if i < MAX_TAILS { parts(t) } else { None }).collect();
    if !dir.is_absolute() || want.iter().all(Option::is_none) {
        return vec![Vec::new(); tails.len()];
    }
    let (root, limit) = project(dir).map_or((dir, MAX_TIME_LOOSE), |p| (p, MAX_TIME));
    // held while listing: a second hover waits for the same list instead of making its own
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if !last.as_ref().is_some_and(|l| l.root == root && Instant::now() < l.until) {
        let t0 = Instant::now();
        let files = list(root, limit);
        *last = Some(Listing { root: root.to_path_buf(), until: Instant::now() + KEEP.max(t0.elapsed() * KEEP_TIMES), files });
    }
    let files = last.as_ref().map(|l| l.files.as_slice()).unwrap_or_default();
    want.iter()
        .map(|w| {
            let Some(w) = w else { return Vec::new() };
            let mut hits: Vec<(SystemTime, PathBuf)> = files
                .iter()
                .filter(|(name, path)| w.last() == Some(name) && ends_with(path, w))
                // gone since it was listed: no longer an answer
                .filter_map(|(_, path)| path.metadata().ok().map(|m| (m.modified().unwrap_or(SystemTime::UNIX_EPOCH), path.clone())))
                .collect();
            hits.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
            hits.into_iter().take(MAX_SAME).map(|(_, p)| p).collect()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_files_that_end_with_it_newest_first() {
        let t = tempfile::tempdir().unwrap();
        let put = |rel: &str, age: u64| {
            let p = t.path().join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, "x").unwrap();
            let f = std::fs::File::options().write(true).open(&p).unwrap();
            f.set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
            p
        };
        std::fs::create_dir_all(t.path().join(".git")).unwrap();
        std::fs::write(t.path().join(".gitignore"), ".notes/\n").unwrap();
        let old = put(r".notes\old\evidence\a.jpg", 900);
        let new = put(r".notes\new\evidence\a.jpg", 10);
        put(r"node_modules\x\evidence\only.jpg", 0);
        put(r"myevidence\b.jpg", 0);
        let main = put(r"src\app\main.ts", 0);
        for i in 0..20 {
            put(&format!(r"many\{i}\index.ts"), i);
        }
        let from = t.path().join(r"src\app");
        let one = |tail: &str| find(&from, &[tail.to_string()]).remove(0);
        // git-ignored counts, from a folder inside the project, either slash, any case; the newest of two
        assert_eq!(one(r"evidence\a.jpg"), [new.clone(), old.clone()]);
        assert_eq!(one("Evidence/A.JPG"), [new.clone(), old.clone()]);
        // whole names only, no heavy folders, nothing that is not there
        assert!(one(r"evidence\b.jpg").is_empty());
        assert!(one(r"evidence\only.jpg").is_empty());
        assert!(one(r"evidence\none.jpg").is_empty());
        // a name alone, at most MAX_SAME of them
        assert_eq!(one("Main.ts"), [main]);
        assert_eq!(one("a.jpg"), [new.clone(), old.clone()]);
        let many = one("index.ts");
        assert_eq!(many.len(), MAX_SAME);
        assert!(many[0].ends_with(r"many\0\index.ts"));
        // a way up and a rooted path are not tails
        assert!(one(r"..\evidence\a.jpg").is_empty());
        assert!(one(r"C:\evidence\a.jpg").is_empty());
        assert_eq!(find(&from, &["x/y.z".into(), "evidence/a.jpg".into()]), vec![vec![], vec![new.clone(), old.clone()]]);
        // a file deleted since the listing is no answer
        std::fs::remove_file(&new).unwrap();
        assert_eq!(one("a.jpg"), [old]);
    }
}
