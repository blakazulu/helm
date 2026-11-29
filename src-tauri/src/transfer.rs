//! Copy and move for the Explorer clipboard paste (Tauri only).
//!
//! Safety rules, because these are the user's files:
//! - A file is copied to a temporary name in the destination folder first and
//!   renamed into place only once the copy is complete, so Replace never
//!   leaves a half-written file where the old one was.
//! - A move is a rename when the volume allows it; otherwise (another drive,
//!   or a rename that fails) it is a copy, and the source is deleted only
//!   after every file of it was copied.
//! - A folder is never pasted into itself or into one of its own subfolders.
//! - One item failing (a locked file, a folder without write access) never
//!   stops the others.
//!
//! Only metadata is logged by the caller: counts, paths, timings, reasons.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};

use crate::fsops::long_path;

/// One clipboard entry to paste and what to do if its name is already taken.
#[derive(Debug, Clone, Deserialize)]
pub struct TransferItem {
    pub src: String,
    /// "replace", "keepBoth" or "skip"; only used when the name clashes.
    pub action: String,
}

/// Sent while a paste runs: entries (files and folders) done out of `total`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Progress {
    pub done: u32,
    pub total: u32,
    /// The top-level item being pasted (its name).
    pub current: String,
    /// Set when an item failed: "name: reason".
    pub error: Option<String>,
}

/// What a paste did, counted in top-level items.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
pub struct TransferSummary {
    pub copied: u32,
    pub moved: u32,
    pub skipped: u32,
    /// "name: reason" for each item that could not be pasted.
    pub failed: Vec<String>,
}

/// The name a pasted item gets when the user picks Keep both:
/// `report.pdf` gives `report (2).pdf`, then `report (3).pdf`, and so on.
/// A name without an extension (or a dot file such as `.env`) gets the
/// number at the end.
pub fn keep_both_name(dest: &Path, name: &str) -> PathBuf {
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (2u32..)
        .map(|n| dest.join(format!("{stem} ({n}){ext}")))
        .find(|p| fs::symlink_metadata(lp(p)).is_err())
        .expect("some number is free")
}

/// `\\?\` for long paths, as everywhere else in Helm.
fn lp(p: &Path) -> PathBuf {
    long_path(&p.to_string_lossy())
}

/// A path for comparing: resolved when it exists, lower case, backslashes,
/// no `\\?\` prefix and no trailing separator.
fn key(p: &Path) -> String {
    let full = fs::canonicalize(lp(p)).unwrap_or_else(|_| p.to_path_buf());
    let s = full.to_string_lossy().replace('/', "\\");
    let s = match s.strip_prefix(r"\\?\UNC\") {
        Some(r) => format!(r"\\{r}"),
        None => s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s),
    };
    s.trim_end_matches('\\').to_lowercase()
}

/// Whether `dest` is `src` or inside it (pasting `src` there would never end).
fn inside(dest: &Path, src: &Path) -> bool {
    let (d, s) = (key(dest), key(src));
    d == s || d.starts_with(&format!("{s}\\"))
}

fn name_of(src: &Path) -> Result<String, String> {
    src.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or_else(|| "EINVAL: not a file or folder".to_string())
}

fn into_itself(name: &str) -> String {
    format!("Cannot paste {name} into itself")
}

fn over_its_parent(name: &str) -> String {
    format!("Cannot paste {name} over a folder that contains it")
}

/// Whether pasting the folder `src` onto `target` (which is there) would
/// merge it with a folder that contains it or that it contains: the merge
/// would copy the source onto itself, and a move would then delete both.
fn over_container(src: &Path, target: &Path) -> bool {
    lp(src).is_dir() && key(src) != key(target) && (inside(src, target) || inside(target, src))
}

/// The names among `paths` that already exist in `dest`. Refuses (with a
/// message for the user) a folder pasted into itself or its own subfolder.
pub fn plan(dest: &str, paths: &[String]) -> Result<Vec<String>, String> {
    let dest = Path::new(dest);
    if !lp(dest).is_dir() {
        return Err(format!("The folder {} is not there", dest.display()));
    }
    let mut clashes = Vec::new();
    for p in paths {
        let src = Path::new(p);
        let name = name_of(src)?;
        if lp(src).is_dir() && inside(dest, src) {
            return Err(into_itself(&name));
        }
        let target = dest.join(&name);
        let there = fs::symlink_metadata(lp(&target)).is_ok();
        if there && over_container(src, &target) {
            return Err(over_its_parent(&name));
        }
        if there && !clashes.contains(&name) {
            clashes.push(name);
        }
    }
    Ok(clashes)
}

/// Entries (files and folders) under and including `p`, for progress.
fn count(p: &Path) -> u32 {
    let Ok(m) = fs::symlink_metadata(lp(p)) else {
        return 1;
    };
    if !m.is_dir() {
        return 1;
    }
    1 + fs::read_dir(lp(p))
        .map(|rd| rd.flatten().map(|e| count(&p.join(e.file_name()))).sum())
        .unwrap_or(0)
}

/// Progress for one run: counts entries and reports each one. `copied`
/// lists the source entries of the current item that were copied, children
/// before their folder, so a move deletes exactly those and nothing else.
struct Ctx<'a> {
    done: u32,
    total: u32,
    current: String,
    on: &'a mut dyn FnMut(&Progress),
    copied: Vec<(PathBuf, bool)>,
    /// What this paste has put in place so far (`key` of each target). Two
    /// clipboard items with the same name never overwrite each other: the
    /// second one is kept beside the first, whatever was asked for the clash.
    written: HashSet<String>,
}

impl Ctx<'_> {
    fn tick(&mut self, n: u32) {
        self.done = (self.done + n).min(self.total);
        let p = Progress {
            done: self.done,
            total: self.total,
            current: self.current.clone(),
            error: None,
        };
        (self.on)(&p);
    }

    fn error(&mut self, msg: &str) {
        let p = Progress {
            done: self.done,
            total: self.total,
            current: self.current.clone(),
            error: Some(msg.to_string()),
        };
        (self.on)(&p);
    }
}

static PART: AtomicU64 = AtomicU64::new(0);

/// A temporary name next to `target`, unique to this process and call.
fn part_name(target: &Path) -> PathBuf {
    let n = PART.fetch_add(1, Ordering::Relaxed);
    let name = target
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    target.with_file_name(format!(".{name}.helm-{}-{n}.part", std::process::id()))
}

fn io_msg(e: &io::Error) -> String {
    match e.kind() {
        io::ErrorKind::PermissionDenied => format!("no access ({e})"),
        io::ErrorKind::NotFound => format!("not found ({e})"),
        _ => e.to_string(),
    }
}

/// Clears the read-only attribute of a file (not a folder). True when it was
/// read-only and is now writable.
fn make_writable(p: &Path) -> bool {
    match fs::symlink_metadata(lp(p)) {
        Ok(m) if !m.is_dir() && m.permissions().readonly() => {
            let mut perm = m.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            perm.set_readonly(false);
            fs::set_permissions(lp(p), perm).is_ok()
        }
        _ => false,
    }
}

fn set_readonly(p: &Path) {
    if let Ok(m) = fs::symlink_metadata(lp(p)) {
        let mut perm = m.permissions();
        perm.set_readonly(true);
        let _ = fs::set_permissions(lp(p), perm);
    }
}

/// Removes a temporary part file, read-only or not (a copy keeps the
/// source's read-only attribute).
fn discard(part: &Path) {
    make_writable(part);
    let _ = fs::remove_file(lp(part));
}

/// Copies one file: to a temporary name in the target folder first, then
/// renamed into place (replacing what is there only once the copy is whole).
/// A read-only file being replaced is made writable just before the rename,
/// as Explorer does, and read-only again if the rename fails.
fn copy_file(src: &Path, target: &Path) -> Result<(), String> {
    let part = part_name(target);
    if let Err(e) = fs::copy(lp(src), lp(&part)) {
        discard(&part);
        return Err(io_msg(&e));
    }
    let was_readonly = make_writable(target);
    if let Err(e) = fs::rename(lp(&part), lp(target)) {
        if was_readonly {
            set_readonly(target);
        }
        discard(&part);
        return Err(io_msg(&e));
    }
    Ok(())
}

/// Copies a file or a whole folder to `target`. A folder that is already
/// there is merged into (files with the same name are replaced). Every entry
/// is tried; the first problem is returned once all were tried.
fn copy_entry(src: &Path, target: &Path, ctx: &mut Ctx) -> Result<(), String> {
    let meta = fs::symlink_metadata(lp(src)).map_err(|e| io_msg(&e))?;
    let ft = meta.file_type();
    if ft.is_symlink() && fs::metadata(lp(src)).is_ok_and(|m| m.is_dir()) {
        ctx.tick(1);
        return Err(format!(
            "{} is a link to a folder, which is not copied",
            src.display()
        ));
    }
    if ft.is_dir() {
        match fs::symlink_metadata(lp(target)) {
            Ok(m) if m.is_dir() => {}
            Ok(_) => {
                ctx.tick(count(src));
                return Err(format!("a file named {} is in the way", target.display()));
            }
            Err(_) => {
                if let Err(e) = fs::create_dir(lp(target)) {
                    ctx.tick(count(src));
                    return Err(io_msg(&e));
                }
            }
        }
        ctx.tick(1);
        let mut first: Option<String> = None;
        let mut failed = 0u32;
        let rd = fs::read_dir(lp(src)).map_err(|e| io_msg(&e))?;
        for e in rd {
            let r = match e {
                Ok(e) => copy_entry(&src.join(e.file_name()), &target.join(e.file_name()), ctx),
                Err(e) => Err(io_msg(&e)),
            };
            if let Err(why) = r {
                failed += 1;
                first.get_or_insert(why);
            }
        }
        return match first {
            None => {
                ctx.copied.push((src.to_path_buf(), true));
                Ok(())
            }
            Some(why) if failed == 1 => Err(why),
            Some(why) => Err(format!(
                "{failed} entries could not be copied, the first: {why}"
            )),
        };
    }
    if fs::symlink_metadata(lp(target)).is_ok_and(|m| m.is_dir()) {
        ctx.tick(1);
        return Err(format!("a folder named {} is in the way", target.display()));
    }
    let r = copy_file(src, target);
    if r.is_ok() {
        ctx.copied.push((src.to_path_buf(), false));
    }
    ctx.tick(1);
    r
}

/// Removes a moved source once its copy is complete: only the entries that
/// were copied (children first), so a file that appeared in the source while
/// it was being copied stays, and so does its folder. Read-only files are
/// made writable first (Explorer deletes them too).
fn remove_copied(copied: &[(PathBuf, bool)]) -> Result<(), String> {
    let mut first: Option<String> = None;
    let mut failed = 0u32;
    // Folders kept because something not moved is in them (a file that
    // appeared during the move); their parents are kept for the same reason.
    let mut kept = 0u32;
    for (p, dir) in copied {
        let r = if *dir {
            match fs::remove_dir(lp(p)) {
                Err(e) if e.kind() == io::ErrorKind::DirectoryNotEmpty => {
                    kept += 1;
                    Ok(())
                }
                other => other.map_err(|e| io_msg(&e)),
            }
        } else {
            fs::remove_file(lp(p))
                .or_else(|e| {
                    if e.kind() == io::ErrorKind::PermissionDenied && make_writable(p) {
                        fs::remove_file(lp(p))
                    } else {
                        Err(e)
                    }
                })
                .map_err(|e| io_msg(&e))
        };
        if let Err(why) = r {
            failed += 1;
            first.get_or_insert(why);
        }
    }
    match first {
        None if kept == 0 => Ok(()),
        None => Err(
            "copied, but files added to the original while it was being moved were left there"
                .to_string(),
        ),
        Some(why) => Err(format!(
            "copied, but {failed} of the original could not be removed, the first: {why}"
        )),
    }
}

enum Done {
    Copied,
    Moved,
    Skipped,
}

fn one(dest: &Path, it: &TransferItem, cut: bool, ctx: &mut Ctx) -> Result<Done, String> {
    let src = Path::new(&it.src);
    let name = name_of(src)?;
    let meta = fs::symlink_metadata(lp(src)).map_err(|_| "it is no longer there".to_string())?;
    let entries = count(src);
    if meta.is_dir() && inside(dest, src) {
        ctx.tick(entries);
        return Err(into_itself(&name));
    }
    let mut target = dest.join(&name);
    let mut there = fs::symlink_metadata(lp(&target)).is_ok();
    if there {
        // Pasted where it already is: only Keep both makes a copy.
        if key(src) == key(&target) && (cut || it.action != "keepBoth") {
            ctx.tick(entries);
            return Ok(Done::Skipped);
        }
        // Put there by this same paste (another item with this name): never
        // replaced or merged, or a moved original would be lost.
        let action = if ctx.written.contains(&key(&target)) {
            "keepBoth"
        } else {
            it.action.as_str()
        };
        match action {
            "skip" => {
                ctx.tick(entries);
                return Ok(Done::Skipped);
            }
            "keepBoth" => {
                target = keep_both_name(dest, &name);
                there = false;
            }
            "replace" => {
                if over_container(src, &target) {
                    ctx.tick(entries);
                    return Err(over_its_parent(&name));
                }
            }
            other => return Err(format!("EINVAL: unknown action '{other}'")),
        }
    }
    if cut {
        // Same volume: a rename moves it whole or not at all. A file may
        // replace a file this way; a folder that is there is merged by copying.
        let file_over_file =
            !meta.is_dir() && fs::symlink_metadata(lp(&target)).is_ok_and(|m| !m.is_dir());
        if (!there || file_over_file) && fs::rename(lp(src), lp(&target)).is_ok() {
            ctx.written.insert(key(&target));
            ctx.tick(entries);
            return Ok(Done::Moved);
        }
        // Another drive, or the rename was refused: copy, then delete the
        // source only once all of it was copied, and only what was copied.
        ctx.copied.clear();
        let r = copy_entry(src, &target, ctx);
        ctx.written.insert(key(&target));
        r?;
        let copied = std::mem::take(&mut ctx.copied);
        remove_copied(&copied)?;
        return Ok(Done::Moved);
    }
    let r = copy_entry(src, &target, ctx);
    ctx.written.insert(key(&target));
    r?;
    Ok(Done::Copied)
}

/// Pastes `items` into `dest`: copies, or moves when `cut`. `on` gets
/// progress after every file or folder, and each failed item with its reason.
pub fn run(
    dest: &str,
    items: &[TransferItem],
    cut: bool,
    on: &mut dyn FnMut(&Progress),
) -> TransferSummary {
    let dest = Path::new(dest);
    let sizes: Vec<u32> = items.iter().map(|i| count(Path::new(&i.src))).collect();
    let mut ctx = Ctx {
        done: 0,
        total: sizes.iter().sum(),
        current: String::new(),
        on,
        copied: Vec::new(),
        written: HashSet::new(),
    };
    let mut sum = TransferSummary::default();
    for (it, size) in items.iter().zip(sizes) {
        ctx.current = name_of(Path::new(&it.src)).unwrap_or_else(|_| it.src.clone());
        ctx.copied.clear();
        let expected = (ctx.done + size).min(ctx.total);
        let r = if lp(dest).is_dir() {
            one(dest, it, cut, &mut ctx)
        } else {
            Err(format!("the folder {} is not there", dest.display()))
        };
        // The count stays right however far a failed item got.
        ctx.done = expected;
        match r {
            Ok(Done::Copied) => sum.copied += 1,
            Ok(Done::Moved) => sum.moved += 1,
            Ok(Done::Skipped) => sum.skipped += 1,
            Err(why) => {
                let msg = format!("{}: {why}", ctx.current);
                ctx.error(&msg);
                sum.failed.push(msg);
            }
        }
    }
    sum
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    fn item(src: &Path, action: &str) -> TransferItem {
        TransferItem {
            src: s(src),
            action: action.into(),
        }
    }

    fn write(p: &Path, text: &str) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    fn read(p: &Path) -> String {
        fs::read_to_string(p).unwrap()
    }

    /// No temporary `.helm-` parts left behind anywhere under `dir`.
    fn no_parts(dir: &Path) {
        for e in fs::read_dir(dir).unwrap() {
            let e = e.unwrap();
            let n = e.file_name().to_string_lossy().into_owned();
            assert!(!n.contains(".helm-"), "temporary file left: {n}");
            if e.file_type().unwrap().is_dir() {
                no_parts(&e.path());
            }
        }
    }

    /// Denies everyone write and delete access to `dir` (like a read-only
    /// share); `allow` takes it back so the temp folder can be removed.
    struct Denied(PathBuf);
    impl Denied {
        fn new(dir: &Path) -> Self {
            let ok = Command::new("icacls")
                .arg(dir)
                .args(["/deny", "*S-1-1-0:(OI)(CI)(W,D,DC)"])
                .output()
                .unwrap()
                .status
                .success();
            assert!(ok, "icacls /deny failed");
            Denied(dir.to_path_buf())
        }
    }
    impl Drop for Denied {
        fn drop(&mut self) {
            let _ = Command::new("icacls")
                .arg(&self.0)
                .args(["/remove:d", "*S-1-1-0", "/T", "/C", "/Q"])
                .output();
        }
    }

    fn run_all(dest: &Path, items: &[TransferItem], cut: bool) -> (TransferSummary, Vec<Progress>) {
        let mut seen = Vec::new();
        let sum = run(&s(dest), items, cut, &mut |p| seen.push(p.clone()));
        (sum, seen)
    }

    #[test]
    fn keep_both_name_counts_up() {
        let d = tempfile::tempdir().unwrap();
        let dest = d.path();
        write(&dest.join("report.pdf"), "1");
        assert_eq!(
            keep_both_name(dest, "report.pdf"),
            dest.join("report (2).pdf")
        );
        write(&dest.join("report (2).pdf"), "2");
        assert_eq!(
            keep_both_name(dest, "report.pdf"),
            dest.join("report (3).pdf")
        );
        // No extension, a dot file, and a folder name with dots.
        assert_eq!(keep_both_name(dest, "README"), dest.join("README (2)"));
        assert_eq!(keep_both_name(dest, ".env"), dest.join(".env (2)"));
        assert_eq!(keep_both_name(dest, "a.tar.gz"), dest.join("a.tar (2).gz"));
    }

    #[test]
    fn copy_file_and_folder_recursive() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        fs::create_dir_all(&dest).unwrap();
        write(&src.join("a.txt"), "A");
        write(&src.join("f").join("b.txt"), "B");
        write(&src.join("f").join("g").join("שלום c.txt"), "C");
        fs::create_dir_all(src.join("f").join("empty")).unwrap();
        let (sum, seen) = run_all(
            &dest,
            &[
                item(&src.join("a.txt"), "keepBoth"),
                item(&src.join("f"), "keepBoth"),
            ],
            false,
        );
        assert_eq!(
            sum,
            TransferSummary {
                copied: 2,
                ..Default::default()
            }
        );
        assert_eq!(read(&dest.join("a.txt")), "A");
        assert_eq!(read(&dest.join("f").join("b.txt")), "B");
        assert_eq!(read(&dest.join("f").join("g").join("שלום c.txt")), "C");
        assert!(dest.join("f").join("empty").is_dir());
        // Copy keeps the source.
        assert_eq!(read(&src.join("f").join("b.txt")), "B");
        // Progress ends at the total: a.txt, f, b.txt, g, c.txt, empty.
        let last = seen.last().unwrap();
        assert_eq!((last.done, last.total), (6, 6));
        assert!(seen.iter().all(|p| p.error.is_none()));
        no_parts(&dest);
    }

    #[test]
    fn move_same_drive_removes_source() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        fs::create_dir_all(&dest).unwrap();
        write(&src.join("a.txt"), "A");
        write(&src.join("f").join("b.txt"), "B");
        let (sum, _) = run_all(
            &dest,
            &[
                item(&src.join("a.txt"), "keepBoth"),
                item(&src.join("f"), "keepBoth"),
            ],
            true,
        );
        assert_eq!(
            sum,
            TransferSummary {
                moved: 2,
                ..Default::default()
            }
        );
        assert_eq!(read(&dest.join("a.txt")), "A");
        assert_eq!(read(&dest.join("f").join("b.txt")), "B");
        assert!(!src.join("a.txt").exists());
        assert!(!src.join("f").exists());
    }

    #[test]
    fn move_keeps_source_when_copy_fails() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        fs::create_dir_all(&dest).unwrap();
        write(&src.join("a.txt"), "A");
        write(&src.join("f").join("b.txt"), "B");
        let sum = {
            let _deny = Denied::new(&dest);
            // An elevated administrator is not stopped by the deny rule on every machine (Helm itself may run
            // elevated): then there is no failing copy to test, and saying so beats a false failure.
            write(&d.path().join("probe.txt"), "x");
            if fs::rename(d.path().join("probe.txt"), dest.join("probe.txt")).is_ok() {
                let _ = fs::remove_file(dest.join("probe.txt"));
                eprintln!("skipped: this process is not stopped by a deny rule (elevated)");
                return;
            }
            run_all(
                &dest,
                &[
                    item(&src.join("a.txt"), "keepBoth"),
                    item(&src.join("f"), "keepBoth"),
                ],
                true,
            )
            .0
        };
        assert_eq!(sum.moved, 0);
        assert_eq!(sum.failed.len(), 2, "{:?}", sum.failed);
        // Nothing was lost: both sources are still there, whole.
        assert_eq!(read(&src.join("a.txt")), "A");
        assert_eq!(read(&src.join("f").join("b.txt")), "B");
        no_parts(&dest);
    }

    #[test]
    fn move_falls_back_to_copy_then_delete() {
        // A merge into an existing folder cannot be a rename: it is copied,
        // then the source is deleted.
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        write(&src.join("f").join("new.txt"), "N");
        write(&src.join("f").join("same.txt"), "new");
        write(&dest.join("f").join("same.txt"), "old");
        write(&dest.join("f").join("theirs.txt"), "T");
        let (sum, _) = run_all(&dest, &[item(&src.join("f"), "replace")], true);
        assert_eq!(
            sum,
            TransferSummary {
                moved: 1,
                ..Default::default()
            }
        );
        assert_eq!(read(&dest.join("f").join("new.txt")), "N");
        assert_eq!(read(&dest.join("f").join("same.txt")), "new");
        assert_eq!(read(&dest.join("f").join("theirs.txt")), "T");
        assert!(!src.join("f").exists());
        no_parts(&dest);
    }

    #[test]
    fn skip_and_replace_actions() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        for n in ["a.txt", "b.txt", "c.txt"] {
            write(&src.join(n), "new");
        }
        write(&dest.join("a.txt"), "old");
        write(&dest.join("b.txt"), "old");
        write(&dest.join("c.txt"), "old");
        let plan_names = plan(&s(&dest), &[s(&src.join("a.txt")), s(&src.join("d.txt"))]).unwrap();
        assert_eq!(plan_names, vec!["a.txt".to_string()]);
        let (sum, _) = run_all(
            &dest,
            &[
                item(&src.join("a.txt"), "skip"),
                item(&src.join("b.txt"), "replace"),
                item(&src.join("c.txt"), "keepBoth"),
            ],
            false,
        );
        assert_eq!(
            sum,
            TransferSummary {
                copied: 2,
                skipped: 1,
                ..Default::default()
            }
        );
        assert_eq!(read(&dest.join("a.txt")), "old");
        assert_eq!(read(&dest.join("b.txt")), "new");
        assert_eq!(read(&dest.join("c.txt")), "old");
        assert_eq!(read(&dest.join("c (2).txt")), "new");
        // A file pasted onto itself with Replace is left alone.
        let (sum, _) = run_all(&dest, &[item(&dest.join("b.txt"), "replace")], false);
        assert_eq!(sum.skipped, 1);
        assert_eq!(read(&dest.join("b.txt")), "new");
        no_parts(&dest);
    }

    #[test]
    fn two_items_with_the_same_name_never_overwrite_each_other() {
        let d = tempfile::tempdir().unwrap();
        let (a, b, dest) = (
            d.path().join("a"),
            d.path().join("b"),
            d.path().join("dest"),
        );
        write(&a.join("x.txt"), "from a");
        write(&b.join("x.txt"), "from b");
        write(&a.join("f").join("one.txt"), "a1");
        write(&b.join("f").join("one.txt"), "b1");
        write(&dest.join("x.txt"), "old");
        write(&dest.join("f").join("one.txt"), "old");
        // Cut, Replace (Merge for the folder) for every clash: the first of each
        // name replaces what was there, the second is kept beside it.
        let items = [
            item(&a.join("x.txt"), "replace"),
            item(&b.join("x.txt"), "replace"),
            item(&a.join("f"), "replace"),
            item(&b.join("f"), "replace"),
        ];
        let (sum, _) = run_all(&dest, &items, true);
        assert_eq!(
            sum,
            TransferSummary {
                moved: 4,
                ..Default::default()
            }
        );
        assert_eq!(read(&dest.join("x.txt")), "from a");
        assert_eq!(read(&dest.join("x (2).txt")), "from b");
        assert_eq!(read(&dest.join("f").join("one.txt")), "a1");
        assert_eq!(read(&dest.join("f (2)").join("one.txt")), "b1");
        assert!(!a.join("x.txt").exists() && !b.join("x.txt").exists());
        assert!(!a.join("f").exists() && !b.join("f").exists());
        // Copy, no clash in the destination: the second is kept beside the first too.
        let dest2 = d.path().join("dest2");
        fs::create_dir_all(&dest2).unwrap();
        write(&a.join("y.txt"), "ya");
        write(&b.join("y.txt"), "yb");
        let (sum, _) = run_all(
            &dest2,
            &[
                item(&a.join("y.txt"), "replace"),
                item(&b.join("y.txt"), "replace"),
            ],
            false,
        );
        assert_eq!(sum.copied, 2);
        assert_eq!(read(&dest2.join("y.txt")), "ya");
        assert_eq!(read(&dest2.join("y (2).txt")), "yb");
        no_parts(&dest);
        no_parts(&dest2);
    }

    #[test]
    fn folder_into_itself_is_refused() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("f");
        write(&f.join("sub").join("x.txt"), "X");
        let err = plan(&s(&f.join("sub")), &[s(&f)]).unwrap_err();
        assert!(err.contains("into itself"), "{err}");
        assert!(plan(&s(&f), &[s(&f)]).is_err());
        let (sum, _) = run_all(&f.join("sub"), &[item(&f, "keepBoth")], false);
        assert_eq!(sum.failed.len(), 1);
        assert!(sum.failed[0].contains("into itself"), "{:?}", sum.failed);
        let (sum, _) = run_all(&f.join("sub"), &[item(&f, "keepBoth")], true);
        assert_eq!(sum.failed.len(), 1);
        assert_eq!(read(&f.join("sub").join("x.txt")), "X");
        assert!(!f.join("sub").join("f").exists());
    }

    #[test]
    fn locked_or_denied_item_fails_alone() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        write(&src.join("x.txt"), "X");
        write(&src.join("locked").join("in.txt"), "I");
        write(&src.join("busy.txt"), "B");
        write(&src.join("y.txt"), "Y");
        fs::create_dir_all(dest.join("locked")).unwrap();
        // busy.txt is open with no sharing (like a file another program holds).
        let _hold = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(src.join("busy.txt"))
            .unwrap();
        let (sum, seen) = {
            let _deny = Denied::new(&dest.join("locked"));
            run_all(
                &dest,
                &[
                    item(&src.join("x.txt"), "keepBoth"),
                    item(&src.join("locked"), "replace"),
                    item(&src.join("busy.txt"), "keepBoth"),
                    item(&src.join("y.txt"), "keepBoth"),
                ],
                true,
            )
        };
        assert_eq!(sum.moved, 2, "{sum:?}");
        assert_eq!(sum.failed.len(), 2, "{sum:?}");
        assert!(
            sum.failed.iter().any(|f| f.starts_with("locked:")),
            "{sum:?}"
        );
        assert!(
            sum.failed.iter().any(|f| f.starts_with("busy.txt:")),
            "{sum:?}"
        );
        assert_eq!(seen.iter().filter(|p| p.error.is_some()).count(), 2);
        assert_eq!(read(&dest.join("x.txt")), "X");
        assert_eq!(read(&dest.join("y.txt")), "Y");
        // The failed ones keep their source.
        assert_eq!(read(&src.join("locked").join("in.txt")), "I");
        assert!(src.join("busy.txt").exists());
        no_parts(&dest);
    }

    fn readonly(p: &Path, on: bool) {
        let mut perm = fs::metadata(p).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(on);
        fs::set_permissions(p, perm).unwrap();
    }

    #[test]
    fn replace_over_a_folder_that_contains_the_source_is_refused() {
        // p\x\x\x\b.txt: cut p\x\x, paste into p, Replace the clash on x.
        // Merging p\x\x into p\x would copy it onto itself, and the move
        // would then delete both copies of b.txt.
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("p");
        let b = p.join("x").join("x").join("x").join("b.txt");
        write(&b, "B");
        let src = p.join("x").join("x");
        let err = plan(&s(&p), &[s(&src)]).unwrap_err();
        assert!(err.contains("over a folder that contains it"), "{err}");
        for cut in [true, false] {
            let (sum, seen) = run_all(&p, &[item(&src, "replace")], cut);
            assert_eq!(sum.failed.len(), 1, "cut={cut} {sum:?}");
            assert!(
                sum.failed[0].contains("over a folder that contains it"),
                "{sum:?}"
            );
            assert!(seen.iter().any(|p| p.error.is_some()));
            assert_eq!(read(&b), "B", "cut={cut}");
            assert_eq!(fs::read_dir(p.join("x")).unwrap().count(), 1);
        }
        // Keep both is fine: it becomes a new folder next to x.
        let (sum, _) = run_all(&p, &[item(&src, "keepBoth")], false);
        assert_eq!(sum.copied, 1, "{sum:?}");
        assert_eq!(read(&p.join("x (2)").join("x").join("b.txt")), "B");
        assert_eq!(read(&b), "B");
        no_parts(&p);
    }

    #[test]
    fn move_keeps_files_added_during_the_copy() {
        // The move has to copy (it merges into an existing folder). A file
        // that appears in the source after its folder was copied is not
        // moved, so it must not be deleted either.
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        write(&src.join("f").join("a_sub").join("one.txt"), "1");
        write(&src.join("f").join("z.txt"), "Z");
        fs::create_dir_all(dest.join("f")).unwrap();
        let late = src.join("f").join("a_sub").join("late.txt");
        let mut seen = Vec::new();
        let sum = run(
            &s(&dest),
            &[item(&src.join("f"), "replace")],
            true,
            &mut |p| {
                // After the last file, a_sub was copied long ago.
                if p.done == p.total && !late.exists() {
                    fs::write(&late, "LATE").unwrap();
                }
                seen.push(p.clone());
            },
        );
        assert_eq!(read(&dest.join("f").join("a_sub").join("one.txt")), "1");
        assert_eq!(read(&dest.join("f").join("z.txt")), "Z");
        assert_eq!(read(&late), "LATE");
        // What was copied is gone from the source; the folder holding the
        // new file is kept, and the item says so.
        assert!(!src.join("f").join("z.txt").exists());
        assert!(!src.join("f").join("a_sub").join("one.txt").exists());
        assert_eq!(sum.moved, 0, "{sum:?}");
        assert_eq!(sum.failed.len(), 1, "{sum:?}");
        assert!(sum.failed[0].contains("were left there"), "{sum:?}");
        no_parts(&dest);
    }

    #[test]
    fn read_only_source_and_target() {
        use std::os::windows::fs::OpenOptionsExt;
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("src");
        let dest = d.path().join("dest");
        // Like .git/objects: read-only files in a folder tree.
        let obj = src.join("objects").join("ab").join("cdef");
        write(&obj, "blob");
        readonly(&obj, true);
        write(&src.join("a.txt"), "new");
        readonly(&src.join("a.txt"), true);
        write(&dest.join("a.txt"), "old");
        readonly(&dest.join("a.txt"), true);

        // Copy, with Replace over a read-only file (Explorer replaces it).
        let (sum, _) = run_all(
            &dest,
            &[
                item(&src.join("objects"), "keepBoth"),
                item(&src.join("a.txt"), "replace"),
            ],
            false,
        );
        assert_eq!(
            sum,
            TransferSummary {
                copied: 2,
                ..Default::default()
            }
        );
        assert_eq!(read(&dest.join("objects").join("ab").join("cdef")), "blob");
        assert_eq!(read(&dest.join("a.txt")), "new");
        no_parts(&dest);

        // Moving the read-only tree onto the copy (a merge, so copy then
        // delete) removes the read-only source files.
        let (sum, _) = run_all(&dest, &[item(&src.join("objects"), "replace")], true);
        assert_eq!(
            sum,
            TransferSummary {
                moved: 1,
                ..Default::default()
            }
        );
        assert!(!src.join("objects").exists());
        no_parts(&dest);

        // A read-only source whose copy cannot be put in place (the target is
        // in use): the item fails and its read-only part file is not left.
        write(&src.join("r.txt"), "R new");
        readonly(&src.join("r.txt"), true);
        write(&dest.join("r.txt"), "R old");
        let hold = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(dest.join("r.txt"))
            .unwrap();
        let (sum, _) = run_all(&dest, &[item(&src.join("r.txt"), "replace")], false);
        drop(hold);
        assert_eq!(sum.failed.len(), 1, "{sum:?}");
        assert_eq!(read(&dest.join("r.txt")), "R old");
        no_parts(&dest);
        // Let the temp folder go.
        for p in [src.join("a.txt"), src.join("r.txt"), dest.join("a.txt")] {
            let _ = fs::metadata(&p).map(|_| readonly(&p, false));
        }
        let _ = fs::metadata(dest.join("objects").join("ab").join("cdef"))
            .map(|_| readonly(&dest.join("objects").join("ab").join("cdef"), false));
    }
}
