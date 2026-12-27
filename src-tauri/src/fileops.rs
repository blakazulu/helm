//! Sidebar file actions, the way Explorer does them (Tauri only): Delete to the
//! Recycle Bin, permanent delete, rename, New folder and New file.
//!
//! Safety rules, because these are the user's files:
//! - Delete goes to the Recycle Bin through the shell (`IFileOperation` with
//!   undo). When Windows cannot recycle an item (too big for the bin, a drive
//!   without one) it asks before deleting it for good, as Explorer does; a
//!   path on a network share is refused instead, since it never has a bin.
//! - A permanent delete never follows a junction or a symbolic link: the link
//!   itself is removed, never what it points to.
//! - Rename never replaces anything: a name that is taken is refused.
//!
//! Only metadata is logged by the caller: paths, counts, reasons.

use std::fs;
use std::io;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};

use crate::fsops::long_path;

const FILE_ATTRIBUTE_READONLY: u32 = 0x1;
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;

/// A message for the user (no error code in front: the page shows it as is).
fn say(e: io::Error, what: &str) -> String {
    let why = match e.kind() {
        io::ErrorKind::NotFound => "it is not there any more".to_string(),
        io::ErrorKind::PermissionDenied => {
            "access denied, or another program is using it".to_string()
        }
        io::ErrorKind::AlreadyExists => "that name is taken".to_string(),
        _ => e.to_string(),
    };
    format!("Could not {what}: {why}")
}

fn join(dir: &str, name: &str) -> String {
    format!("{}\\{name}", dir.trim_end_matches(['\\', '/']))
}

fn name_of(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

// ---- names ------------------------------------------------------------------

const RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// A file or folder name as Explorer takes it: spaces around it and dots at its
/// end are dropped; an empty name, a reserved one (`CON`, `nul.txt`...), one
/// with `\ / : * ? " < > |` or control characters, `.` or `..`, or one over
/// 255 characters is refused with a message for the user.
pub fn clean_name(name: &str) -> Result<String, String> {
    let n = name.trim().trim_end_matches(['.', ' ']).trim();
    if n.is_empty() {
        return Err("Type a name".into());
    }
    if n.chars().any(|c| {
        (c as u32) < 32 || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
    }) {
        return Err("A name cannot contain any of these characters: \\ / : * ? \" < > |".into());
    }
    let stem = n.split('.').next().unwrap_or(n).trim_end();
    if RESERVED.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        return Err(format!("{n} is a name Windows keeps for itself"));
    }
    if n.encode_utf16().count() > 255 {
        return Err("That name is too long".into());
    }
    Ok(n.to_string())
}

// ---- rename -----------------------------------------------------------------

/// Renames `path` to `name` in the same folder and returns the new path. A
/// name that is taken is refused (changing only the case of a name is fine).
pub fn rename(path: &str, name: &str) -> Result<String, String> {
    let name = clean_name(name)?;
    let src = Path::new(path);
    let old = name_of(path);
    let parent = src
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .ok_or_else(|| "Could not rename: no folder above it".to_string())?;
    let target = join(&parent, &name);
    if old == name {
        return Ok(path.to_string());
    }
    if fs::symlink_metadata(long_path(path)).is_err() {
        return Err(format!("Could not rename {old}: it is not there any more"));
    }
    if !same_name(&old, &name) && fs::symlink_metadata(long_path(&target)).is_ok() {
        return Err(format!("{name} is already there"));
    }
    move_no_replace(&long_path(path), &long_path(&target)).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => format!("{name} is already there"),
        _ => say(e, &format!("rename {old}")),
    })?;
    Ok(target)
}

/// Whether two names are the same file name to Windows (case ignored the way
/// NTFS does it, for every letter: "Ä.txt" and "ä.txt" are one name).
pub fn same_name(a: &str, b: &str) -> bool {
    use windows::Win32::Globalization::{CSTR_EQUAL, CompareStringOrdinal};
    let (x, y): (Vec<u16>, Vec<u16>) = (a.encode_utf16().collect(), b.encode_utf16().collect());
    // SAFETY: two slices with their lengths; nothing is kept.
    unsafe { CompareStringOrdinal(&x, &y, true) == CSTR_EQUAL }
}

/// Refuses a drive root, a share root or a path with no folder above it: Nova
/// never deletes a whole drive.
fn not_a_root(path: &str) -> Result<(), String> {
    let p = Path::new(path.trim_end_matches(['\\', '/']));
    match p.parent() {
        Some(parent) if !parent.as_os_str().is_empty() && p.file_name().is_some() => Ok(()),
        _ => Err(format!(
            "Nova does not delete {path}: it is a drive or has no folder above it"
        )),
    }
}

/// MoveFileExW without MOVEFILE_REPLACE_EXISTING (std's rename would replace).
pub(crate) fn move_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    use windows::Win32::Storage::FileSystem::{MOVE_FILE_FLAGS, MoveFileExW};
    use windows::core::HSTRING;
    let (a, b) = (
        HSTRING::from(from.as_os_str()),
        HSTRING::from(to.as_os_str()),
    );
    // SAFETY: both strings are NUL-terminated and outlive the call.
    unsafe { MoveFileExW(&a, &b, MOVE_FILE_FLAGS(0)) }
        .map_err(|e| io::Error::from_raw_os_error(e.code().0 & 0xFFFF))
}

// ---- new folder -------------------------------------------------------------

/// Creates "New folder" in `dir` ("New folder (2)", "(3)"... when taken) and
/// returns its path.
pub fn new_folder(dir: &str) -> Result<String, String> {
    if !long_path(dir).is_dir() {
        return Err(format!("The folder {} is not there", name_of(dir)));
    }
    for n in 1..10_000u32 {
        let name = if n == 1 {
            "New folder".to_string()
        } else {
            format!("New folder ({n})")
        };
        let p = join(dir, &name);
        if fs::symlink_metadata(long_path(&p)).is_ok() {
            continue;
        }
        match fs::create_dir(long_path(&p)) {
            Ok(()) => return Ok(p),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(say(e, "create the folder")),
        }
    }
    Err("Could not create the folder: too many named New folder".into())
}

/// Creates the folder `name` in `dir` (Nova AI's New folder: the name is said, not
/// typed afterwards) and returns its path. The name is cleaned as Rename does;
/// a name that is taken is refused, never reused.
pub fn new_folder_named(dir: &str, name: &str) -> Result<String, String> {
    let name = clean_name(name)?;
    if !long_path(dir).is_dir() {
        return Err(format!("The folder {} is not there", name_of(dir)));
    }
    let p = join(dir, &name);
    if fs::symlink_metadata(long_path(&p)).is_ok() {
        return Err(format!("{name} is already there"));
    }
    match fs::create_dir(long_path(&p)) {
        Ok(()) => Ok(p),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            Err(format!("{name} is already there"))
        }
        Err(e) => Err(say(e, "create the folder")),
    }
}

// ---- new file ---------------------------------------------------------------

/// Creates an empty "New file" in `dir` ("New file (2)", "(3)"... when taken)
/// and returns its path. No extension: the name is typed next, extension and all.
pub fn new_file(dir: &str) -> Result<String, String> {
    if !long_path(dir).is_dir() {
        return Err(format!("The folder {} is not there", name_of(dir)));
    }
    for n in 1..10_000u32 {
        let name = if n == 1 {
            "New file".to_string()
        } else {
            format!("New file ({n})")
        };
        let p = join(dir, &name);
        if fs::symlink_metadata(long_path(&p)).is_ok() {
            continue;
        }
        match fs::OpenOptions::new().write(true).create_new(true).open(long_path(&p)) {
            Ok(_) => return Ok(p),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(say(e, "create the file")),
        }
    }
    Err("Could not create the file: too many named New file".into())
}

/// Creates the file `name` in `dir` with `text` in it (Nova AI's New file: the name
/// is said, not typed afterwards) and returns its path. The name is cleaned as
/// Rename does; a name that is taken is refused, never written over: the file
/// is made with `create_new`, so one that appears meanwhile is refused too. A
/// file that could not take its text is removed again (it was made just now).
pub fn new_file_named(dir: &str, name: &str, text: &str) -> Result<String, String> {
    use std::io::Write;
    let name = clean_name(name)?;
    if !long_path(dir).is_dir() {
        return Err(format!("The folder {} is not there", name_of(dir)));
    }
    let p = join(dir, &name);
    if fs::symlink_metadata(long_path(&p)).is_ok() {
        return Err(format!("{name} is already there"));
    }
    let mut f = match fs::OpenOptions::new().write(true).create_new(true).open(long_path(&p)) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            return Err(format!("{name} is already there"));
        }
        Err(e) => return Err(say(e, "create the file")),
    };
    if let Err(e) = f.write_all(text.as_bytes()).and_then(|()| f.flush()) {
        drop(f);
        let _ = fs::remove_file(long_path(&p));
        return Err(say(e, "write the file"));
    }
    Ok(p)
}

// ---- permanent delete -------------------------------------------------------

/// Deletes `path` for good (Shift+Delete). A junction or symbolic link is
/// removed as a link; what it points to is never touched. Read-only files go
/// too, like in Explorer. Keeps going past an entry it cannot delete and
/// reports the first failure.
pub fn delete_permanent(path: &str) -> Result<(), String> {
    not_a_root(path)?;
    let p = long_path(path);
    let m = fs::symlink_metadata(&p).map_err(|e| say(e, &format!("delete {}", name_of(path))))?;
    remove_entry(&p, &m).map_err(|e| say(e, &format!("delete {}", name_of(path))))
}

fn is_dir_attr(m: &fs::Metadata) -> bool {
    m.file_attributes() & FILE_ATTRIBUTE_DIRECTORY != 0
}

fn remove_entry(p: &Path, m: &fs::Metadata) -> io::Result<()> {
    // A link (junction, symbolic link): remove the link, never walk into it.
    if m.file_type().is_symlink() {
        return if is_dir_attr(m) {
            retry_writable(p, m, || fs::remove_dir(p))
        } else {
            retry_writable(p, m, || fs::remove_file(p))
        };
    }
    if m.is_dir() {
        let mut first: Option<io::Error> = None;
        for e in fs::read_dir(p)? {
            let r = e.and_then(|e| {
                let child: PathBuf = e.path();
                let cm = fs::symlink_metadata(&child)?;
                remove_entry(&child, &cm)
            });
            if let Err(e) = r {
                first.get_or_insert(e);
            }
        }
        if let Some(e) = first {
            return Err(e);
        }
        return retry_writable(p, m, || fs::remove_dir(p));
    }
    retry_writable(p, m, || fs::remove_file(p))
}

/// Runs `op`; if it is refused and the entry is read-only, clears that and tries once more.
fn retry_writable(p: &Path, m: &fs::Metadata, op: impl Fn() -> io::Result<()>) -> io::Result<()> {
    match op() {
        Err(e)
            if e.kind() == io::ErrorKind::PermissionDenied
                && m.file_attributes() & FILE_ATTRIBUTE_READONLY != 0 =>
        {
            let mut perm = m.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            perm.set_readonly(false);
            fs::set_permissions(p, perm)?;
            op()
        }
        r => r,
    }
}

// ---- Recycle Bin ------------------------------------------------------------

/// Sends `path` to the Recycle Bin, like Delete in Explorer: no question
/// asked, except Windows's own one when the item cannot be recycled (then it
/// would be deleted for good). Paths on network shares are refused.
pub fn recycle(path: &str, owner: isize) -> Result<(), String> {
    not_a_root(path)?;
    let name = name_of(path);
    if path.starts_with(r"\\") {
        return Err(format!(
            "{name} is on a network share, which has no Recycle Bin. Shift+Delete deletes it for good"
        ));
    }
    if fs::symlink_metadata(long_path(path)).is_err() {
        return Err(format!("Could not delete {name}: it is not there any more"));
    }
    let p = path.to_string();
    // The shell wants a single-threaded COM apartment: a thread of its own.
    let r = std::thread::spawn(move || shell_recycle(&p, owner))
        .join()
        .map_err(|_| "Could not delete: the Recycle Bin call failed".to_string())?;
    r?;
    if fs::symlink_metadata(long_path(path)).is_ok() {
        return Err(format!("{name} was not deleted"));
    }
    Ok(())
}

/// Words for the shell's copy-engine errors, which come with no message of
/// their own ("error 0x80270027" says nothing). "in use" lets the page ask
/// which programs hold the item and name Nova's own terminals in the folder.
fn shell_error_text(code: windows::core::HRESULT) -> Option<&'static str> {
    use windows::Win32::UI::Shell::{
        COPYENGINE_E_ACCESS_DENIED_SRC, COPYENGINE_E_CANCELLED, COPYENGINE_E_PATH_NOT_FOUND_SRC,
        COPYENGINE_E_PATH_TOO_DEEP_SRC, COPYENGINE_E_REQUIRES_ELEVATION,
        COPYENGINE_E_SHARING_VIOLATION_SRC, COPYENGINE_E_USER_CANCELLED,
    };
    Some(match code {
        c if c == COPYENGINE_E_SHARING_VIOLATION_SRC => "it is in use",
        c if c == COPYENGINE_E_ACCESS_DENIED_SRC => "access is denied",
        c if c == COPYENGINE_E_REQUIRES_ELEVATION => "it needs administrator rights",
        c if c == COPYENGINE_E_PATH_NOT_FOUND_SRC => "it is not there any more",
        c if c == COPYENGINE_E_PATH_TOO_DEEP_SRC => "its path is too long",
        c if c == COPYENGINE_E_USER_CANCELLED || c == COPYENGINE_E_CANCELLED => "it was cancelled",
        _ => return None,
    })
}

fn shell_recycle(path: &str, owner: isize) -> Result<(), String> {
    use windows::Win32::System::Com::{
        CLSCTX_ALL, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
        CoInitializeEx, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING,
        FOFX_EARLYFAILURE, FOFX_RECYCLEONDELETE, FileOperation, IFileOperation, IShellItem,
        SHCreateItemFromParsingName,
    };
    use windows::core::HSTRING;

    let name = name_of(path);
    // SAFETY: COM is set up and torn down on this thread only; every interface
    // is released (dropped) before CoUninitialize.
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let r = (|| -> windows::core::Result<bool> {
            let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
            op.SetOperationFlags(
                FOF_ALLOWUNDO
                    | FOF_NOCONFIRMATION
                    | FOF_WANTNUKEWARNING
                    | FOF_SILENT
                    | FOF_NOERRORUI
                    | FOFX_RECYCLEONDELETE
                    | FOFX_EARLYFAILURE,
            )?;
            // Any prompt Windows shows (an item too big for the bin) sits in front of Nova.
            if owner != 0 {
                op.SetOwnerWindow(windows::Win32::Foundation::HWND(
                    owner as *mut core::ffi::c_void,
                ))?;
            }
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None)?;
            op.DeleteItem(&item, None)?;
            op.PerformOperations()?;
            Ok(op.GetAnyOperationsAborted()?.as_bool())
        })();
        if com.is_ok() {
            CoUninitialize();
        }
        match r {
            Ok(false) => Ok(()),
            Ok(true) => Err(format!("{name} was not deleted")),
            Err(e) => {
                let m = e.message();
                let why = if let Some(words) = shell_error_text(e.code()) {
                    words.to_string()
                } else if m.trim().is_empty() {
                    format!("error 0x{:08X}", e.code().0 as u32)
                } else {
                    m.trim().to_string()
                };
                Err(format!("Could not delete {name}: {why}"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_engine_errors_get_words() {
        let hr = |c: u32| windows::core::HRESULT(c as i32);
        // a folder a terminal is open in (seen in the logs as "error 0x80270027")
        assert!(shell_error_text(hr(0x8027_0027)).unwrap().contains("in use"));
        assert_eq!(shell_error_text(hr(0x8027_0021)), Some("access is denied"));
        assert_eq!(shell_error_text(hr(0x8000_4005)), None);
    }

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    #[test]
    fn names_are_cleaned_and_checked_like_explorer() {
        assert_eq!(clean_name("  report.txt  ").unwrap(), "report.txt");
        assert_eq!(clean_name("notes...").unwrap(), "notes");
        assert_eq!(clean_name(".env").unwrap(), ".env");
        assert_eq!(clean_name("שלום").unwrap(), "שלום");
        assert_eq!(clean_name("   ").unwrap_err(), "Type a name");
        assert_eq!(clean_name("...").unwrap_err(), "Type a name");
        assert!(clean_name("a/b").unwrap_err().contains("cannot contain"));
        assert!(clean_name("a:b").is_err());
        assert!(clean_name("what?").is_err());
        assert!(clean_name("tab\there").is_err());
        assert!(clean_name("con").unwrap_err().contains("keeps for itself"));
        assert!(clean_name("NUL.txt").is_err());
        assert!(clean_name("com1 .log").is_err());
        assert_eq!(clean_name("console").unwrap(), "console");
        assert!(clean_name(&"x".repeat(256)).is_err());
        assert!(clean_name(&"x".repeat(255)).is_ok());
    }

    #[test]
    fn rename_never_replaces_and_allows_a_case_change() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("a.txt");
        let b = d.path().join("b.txt");
        fs::write(&a, "A").unwrap();
        fs::write(&b, "B").unwrap();
        assert_eq!(
            rename(&s(&a), "b.txt").unwrap_err(),
            "b.txt is already there"
        );
        assert_eq!(fs::read_to_string(&b).unwrap(), "B");
        assert_eq!(rename(&s(&a), "a.txt").unwrap(), s(&a));
        let up = rename(&s(&a), "A.txt").unwrap();
        assert!(up.ends_with("A.txt"));
        let names: Vec<String> = fs::read_dir(d.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.contains(&"A.txt".to_string()), "{names:?}");
        let c = rename(&up, " c.md. ").unwrap();
        assert_eq!(c, s(&d.path().join("c.md")));
        assert_eq!(fs::read_to_string(&c).unwrap(), "A");
        assert!(rename(&c, "bad|name").is_err());
        assert!(
            rename(&s(&d.path().join("gone.txt")), "x.txt")
                .unwrap_err()
                .contains("not there")
        );
        // A folder renames too.
        let f = d.path().join("dir");
        fs::create_dir(&f).unwrap();
        fs::write(f.join("in.txt"), "in").unwrap();
        let g = rename(&s(&f), "dir2").unwrap();
        assert_eq!(
            fs::read_to_string(Path::new(&g).join("in.txt")).unwrap(),
            "in"
        );
    }

    #[test]
    fn new_folder_picks_the_next_free_name() {
        let d = tempfile::tempdir().unwrap();
        let root = s(d.path());
        let a = new_folder(&root).unwrap();
        assert_eq!(a, s(&d.path().join("New folder")));
        fs::write(d.path().join("New folder (2)"), "a file").unwrap();
        let b = new_folder(&root).unwrap();
        assert_eq!(b, s(&d.path().join("New folder (3)")));
        assert!(Path::new(&b).is_dir());
        assert!(new_folder(&s(&d.path().join("missing"))).is_err());
    }

    #[test]
    fn a_named_new_folder_is_made_once_and_never_reuses_a_name() {
        let d = tempfile::tempdir().unwrap();
        let root = s(d.path());
        let a = new_folder_named(&root, "  Reports. ").unwrap();
        assert_eq!(a, s(&d.path().join("Reports")));
        assert!(Path::new(&a).is_dir());
        // taken (any case), a file of that name, a bad name, a missing folder: refused, nothing made
        assert_eq!(
            new_folder_named(&root, "reports").unwrap_err(),
            "reports is already there"
        );
        fs::write(d.path().join("x.txt"), "a file").unwrap();
        assert!(new_folder_named(&root, "x.txt").is_err());
        assert!(new_folder_named(&root, "a/b").is_err());
        assert!(new_folder_named(&root, "..").is_err());
        assert!(new_folder_named(&root, "nul").is_err());
        assert!(new_folder_named(&s(&d.path().join("missing")), "x").is_err());
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 2);
    }

    #[test]
    fn new_file_picks_the_next_free_name_and_is_empty() {
        let d = tempfile::tempdir().unwrap();
        let root = s(d.path());
        let a = new_file(&root).unwrap();
        assert_eq!(a, s(&d.path().join("New file")));
        assert_eq!(fs::read(&a).unwrap().len(), 0);
        fs::create_dir(d.path().join("New file (2)")).unwrap();
        let b = new_file(&root).unwrap();
        assert_eq!(b, s(&d.path().join("New file (3)")));
        assert!(Path::new(&b).is_file());
        assert!(new_file(&s(&d.path().join("missing"))).is_err());
    }

    #[test]
    fn a_named_new_file_gets_its_text_and_never_replaces_anything() {
        let d = tempfile::tempdir().unwrap();
        let root = s(d.path());
        let a = new_file_named(&root, "test.txt", "hello\nשלום\n").unwrap();
        assert_eq!(a, s(&d.path().join("test.txt")));
        assert_eq!(fs::read_to_string(&a).unwrap(), "hello\nשלום\n");
        // no text: an empty file; no extension is fine
        let b = new_file_named(&root, "Makefile", "").unwrap();
        assert_eq!(fs::read(&b).unwrap().len(), 0);
        // taken (any case, or by a folder): refused, the old file keeps its text
        assert_eq!(
            new_file_named(&root, "TEST.txt", "other").unwrap_err(),
            "TEST.txt is already there"
        );
        assert_eq!(fs::read_to_string(&a).unwrap(), "hello\nשלום\n");
        fs::create_dir(d.path().join("sub")).unwrap();
        assert!(new_file_named(&root, "sub", "x").is_err());
        assert!(d.path().join("sub").is_dir());
        // bad names and a missing folder: refused, nothing made
        for bad in ["", "  ", "a/b.txt", "a\\b.txt", "..", "a:b", "what?.txt", "nul", "CON.txt", "lpt1.log"] {
            assert!(new_file_named(&root, bad, "x").is_err(), "{bad:?}");
        }
        assert!(new_file_named(&root, &"x".repeat(256), "x").is_err());
        assert!(new_file_named(&s(&d.path().join("missing")), "x.txt", "x").is_err());
        let mut names: Vec<String> = fs::read_dir(d.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(names, vec!["Makefile", "sub", "test.txt"]);
    }

    #[test]
    fn a_permanent_delete_removes_links_but_never_their_targets() {
        let d = tempfile::tempdir().unwrap();
        let outside = d.path().join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("keep.txt"), "keep").unwrap();
        let tree = d.path().join("tree");
        fs::create_dir_all(tree.join("sub")).unwrap();
        fs::write(tree.join("sub").join("a.txt"), "a").unwrap();
        fs::write(tree.join("ro.txt"), "ro").unwrap();
        let mut perm = fs::metadata(tree.join("ro.txt")).unwrap().permissions();
        perm.set_readonly(true);
        fs::set_permissions(tree.join("ro.txt"), perm).unwrap();
        // A junction inside the tree pointing outside it (no admin needed).
        let st = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(tree.join("link"))
            .arg(&outside)
            .output()
            .unwrap();
        assert!(st.status.success(), "mklink: {st:?}");
        assert!(tree.join("link").join("keep.txt").exists());

        delete_permanent(&s(&tree)).unwrap();
        assert!(!tree.exists());
        assert_eq!(
            fs::read_to_string(outside.join("keep.txt")).unwrap(),
            "keep"
        );

        // A junction deleted by itself goes as a link, too.
        let st = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(d.path().join("j2"))
            .arg(&outside)
            .output()
            .unwrap();
        assert!(st.status.success());
        delete_permanent(&s(&d.path().join("j2"))).unwrap();
        assert!(!d.path().join("j2").exists());
        assert_eq!(
            fs::read_to_string(outside.join("keep.txt")).unwrap(),
            "keep"
        );

        assert!(delete_permanent(&s(&d.path().join("nope"))).is_err());
    }

    #[test]
    fn recycling_refuses_network_shares_and_missing_items() {
        assert!(
            recycle(r"\\server\share\x.txt", 0)
                .unwrap_err()
                .contains("no Recycle Bin")
        );
        let d = tempfile::tempdir().unwrap();
        assert!(
            recycle(&s(&d.path().join("missing.txt")), 0)
                .unwrap_err()
                .contains("not there")
        );
    }

    #[test]
    fn a_drive_or_a_path_without_a_parent_is_never_deleted() {
        for p in [r"C:\", "C:", r"C:\\", r"\\server\share\", "/", ""] {
            assert!(
                recycle(p, 0).unwrap_err().contains("Nova does not delete"),
                "recycle {p:?}"
            );
            assert!(
                delete_permanent(p)
                    .unwrap_err()
                    .contains("Nova does not delete"),
                "delete {p:?}"
            );
        }
    }

    #[test]
    fn a_case_only_rename_works_for_every_letter() {
        assert!(same_name("Ä.txt", "ä.txt"));
        assert!(same_name("ÉCOLE", "école"));
        assert!(same_name("Readme.MD", "readme.md"));
        assert!(!same_name("a.txt", "b.txt"));
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("Ä.txt");
        fs::write(&a, "umlaut").unwrap();
        let to = rename(&s(&a), "ä.txt").unwrap();
        assert!(to.ends_with("ä.txt"), "{to}");
        let names: Vec<String> = fs::read_dir(d.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["ä.txt".to_string()]);
        assert_eq!(fs::read_to_string(&to).unwrap(), "umlaut");
    }
}
