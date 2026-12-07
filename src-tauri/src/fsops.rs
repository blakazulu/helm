//! File actions for the front end: list, stat, exists, read and write.
//!
//! Errors are strings that start with a Node style code ("ENOENT: ...") so the
//! JavaScript side can tell missing files from other failures.

use std::fs;
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use base64::Engine;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub is_file: bool,
    pub is_directory: bool,
    pub is_symbolic_link: bool,
    /// When it was created. Windows gives it with the listing, at no extra cost.
    pub created_ms: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stat {
    pub size: u64,
    pub mtime_ms: f64,
    pub is_file: bool,
    pub is_directory: bool,
    pub is_symbolic_link: bool,
}

/// Absolute paths longer than 259 characters get the `\\?\` prefix so Win32
/// accepts them. Anything else is returned unchanged.
pub fn long_path(path: &str) -> PathBuf {
    if path.chars().count() <= 259 || path.starts_with(r"\\?\") || path.starts_with(r"\\.\") {
        return PathBuf::from(path);
    }
    let p = Path::new(path);
    if !p.is_absolute() {
        return PathBuf::from(path);
    }
    // The prefix turns off Win32 normalization, so do it here: backslashes,
    // no "." and resolved "..".
    let mut prefix = String::new();
    let mut parts: Vec<String> = Vec::new();
    for c in p.components() {
        match c {
            Component::Prefix(pre) => {
                prefix = pre.as_os_str().to_string_lossy().replace('/', "\\");
            }
            Component::RootDir | Component::CurDir => {}
            Component::ParentDir => {
                parts.pop();
            }
            Component::Normal(s) => parts.push(s.to_string_lossy().into_owned()),
        }
    }
    let head = if let Some(unc) = prefix.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{unc}")
    } else {
        format!(r"\\?\{prefix}")
    };
    PathBuf::from(format!(r"{head}\{}", parts.join("\\")))
}

fn err(e: io::Error, op: &str, path: &str) -> String {
    let code = match e.kind() {
        io::ErrorKind::NotFound => "ENOENT",
        io::ErrorKind::PermissionDenied => "EACCES",
        io::ErrorKind::AlreadyExists => "EEXIST",
        io::ErrorKind::NotADirectory => "ENOTDIR",
        io::ErrorKind::IsADirectory => "EISDIR",
        io::ErrorKind::DirectoryNotEmpty => "ENOTEMPTY",
        io::ErrorKind::InvalidInput | io::ErrorKind::InvalidFilename => "EINVAL",
        _ => "EIO",
    };
    format!("{code}: {e}, {op} '{path}'")
}

pub fn read_dir(path: &str) -> Result<Vec<DirEntry>, String> {
    let rd = fs::read_dir(long_path(path)).map_err(|e| err(e, "scandir", path))?;
    let mut out = Vec::new();
    for entry in rd {
        let entry = entry.map_err(|e| err(e, "scandir", path))?;
        // file_type() does not follow links, like Node's Dirent.
        let ft = entry.file_type().map_err(|e| err(e, "scandir", path))?;
        out.push(DirEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            is_file: ft.is_file(),
            is_directory: ft.is_dir(),
            is_symbolic_link: ft.is_symlink(),
            created_ms: entry
                .metadata()
                .and_then(|m| m.created())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as f64),
        });
    }
    Ok(out)
}

/// Follows links for size, time and kind; `is_symbolic_link` says whether the
/// path itself is a link.
pub fn stat(path: &str) -> Result<Stat, String> {
    let p = long_path(path);
    let link = fs::symlink_metadata(&p).map_err(|e| err(e, "stat", path))?;
    let meta = if link.file_type().is_symlink() {
        fs::metadata(&p).map_err(|e| err(e, "stat", path))?
    } else {
        link.clone()
    };
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0);
    Ok(Stat {
        size: meta.len(),
        mtime_ms,
        is_file: meta.is_file(),
        is_directory: meta.is_dir(),
        is_symbolic_link: link.file_type().is_symlink(),
    })
}

pub fn exists(path: &str) -> bool {
    long_path(path).try_exists().unwrap_or(false)
}

/// Whether a path is there, as far as Helm can tell. `exists` answers false
/// for a path it could not ask about; this keeps the difference, for callers
/// that forget something when it is gone (a project leaves the rail).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Presence {
    There,
    /// Its drive or share answers and the path is not on it.
    Gone,
    /// Nobody can tell: the drive or share does not answer (a network drive
    /// that dropped, a removable drive that is out), or Windows refused.
    Unknown,
}

#[derive(Debug, Serialize)]
pub struct PathState {
    pub state: Presence,
    /// On a fixed disk. Anything else (network, removable, a share) can come
    /// and go, so one "gone" from it is not the last word.
    pub fixed: bool,
}

/// `found` is the question about the path, `root` the same question about
/// its drive or share (asked only when the path was not found; `None` when
/// the path names no drive or share). Windows reports a path on a drive that
/// is away as "not found" too, so only a root that answers makes it `Gone`.
pub fn presence(found: io::Result<bool>, root: Option<io::Result<bool>>) -> Presence {
    match (found, root) {
        (Ok(true), _) => Presence::There,
        (Ok(false), Some(Ok(true))) => Presence::Gone,
        _ => Presence::Unknown,
    }
}

/// The drive or share a path is on, with its separator: `C:\`, `\\server\share\`.
fn root_of(path: &str) -> Option<PathBuf> {
    let mut parts = Path::new(path).components();
    match (parts.next()?, parts.next()?) {
        (Component::Prefix(pre), Component::RootDir) => {
            let mut root = PathBuf::from(pre.as_os_str());
            root.push(std::path::MAIN_SEPARATOR_STR);
            Some(root)
        }
        _ => None,
    }
}

#[cfg(windows)]
fn on_fixed_disk(root: &Path) -> bool {
    use windows::Win32::Storage::FileSystem::GetDriveTypeW;
    use windows::core::HSTRING;
    /// `DRIVE_FIXED` of winbase.h.
    const FIXED: u32 = 3;
    // SAFETY: the string is a valid, terminated wide string for the call.
    unsafe { GetDriveTypeW(&HSTRING::from(root.as_os_str())) == FIXED }
}

#[cfg(not(windows))]
fn on_fixed_disk(_root: &Path) -> bool {
    true
}

pub fn path_state(path: &str) -> PathState {
    let root = root_of(path);
    let found = long_path(path).try_exists();
    let asked = match (&found, &root) {
        (Ok(false), Some(r)) => Some(r.try_exists()),
        _ => None,
    };
    PathState {
        state: presence(found, asked),
        fixed: root.as_deref().is_some_and(on_fixed_disk),
    }
}

/// `encoding` is "utf8" (invalid bytes become U+FFFD) or "base64".
pub fn read_file(path: &str, encoding: &str) -> Result<String, String> {
    let bytes = fs::read(long_path(path)).map_err(|e| err(e, "open", path))?;
    match encoding.to_ascii_lowercase().as_str() {
        "utf8" | "utf-8" => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        "base64" => Ok(base64::engine::general_purpose::STANDARD.encode(bytes)),
        other => Err(format!("EINVAL: unknown encoding '{other}'")),
    }
}

/// A text file for the file view. `lossy` is true when the file is not valid
/// UTF-8 (a Windows-1252 or other legacy file): its invalid bytes became U+FFFD
/// in `text`, so saving `text` back would destroy them. The page shows such a
/// file read-only.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct TextFile {
    pub text: String,
    pub lossy: bool,
}

pub fn read_text(path: &str) -> Result<TextFile, String> {
    let bytes = fs::read(long_path(path)).map_err(|e| err(e, "open", path))?;
    Ok(match String::from_utf8(bytes) {
        Ok(text) => TextFile { text, lossy: false },
        Err(e) => TextFile {
            text: String::from_utf8_lossy(e.as_bytes()).into_owned(),
            lossy: true,
        },
    })
}

/// The most `read_bytes` ever returns, whatever the page asks for (256 MiB).
pub const BYTES_HARD_CAP: u64 = 256 * 1024 * 1024;

/// The first `max` bytes of a file (all of it when it is shorter), for the
/// file previews (PDF, Word, Excel, and the head of a large CSV). `max` is
/// clamped to `BYTES_HARD_CAP`. Errors carry the Node style code but not the
/// path, since they are logged and the preview log keeps sizes only.
pub fn read_bytes(path: &str, max: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let code = |e: io::Error| {
        let c = match e.kind() {
            io::ErrorKind::NotFound => "ENOENT",
            io::ErrorKind::PermissionDenied => "EACCES",
            io::ErrorKind::IsADirectory => "EISDIR",
            _ => "EIO",
        };
        format!("{c}: {e}")
    };
    let f = fs::File::open(long_path(path)).map_err(code)?;
    if f.metadata().map_err(code)?.is_dir() {
        return Err("EISDIR: is a folder".into());
    }
    let cap = max.min(BYTES_HARD_CAP);
    let len = f.metadata().map(|m| m.len()).unwrap_or(0).min(cap);
    let mut out = Vec::with_capacity(len as usize);
    f.take(cap).read_to_end(&mut out).map_err(code)?;
    Ok(out)
}

static TMP: AtomicU64 = AtomicU64::new(0);

/// Writes UTF-8 text, replacing the file. The folder must exist.
///
/// The text goes to a temporary file in the same folder first, which then
/// takes the file's place in one step (ReplaceFileW), so a failed or cut-off
/// save never leaves a half-written file. Replacing keeps the file's
/// attributes (hidden, for example), its permissions and its creation time.
/// A read-only file is refused, as before. A link is followed: the file it
/// points to is replaced, never the link. When another program holds the file
/// open in a way that stops the swap, the file is written in place instead
/// (the old behavior), so saving still works.
pub fn write_file(path: &str, data: &str) -> Result<(), String> {
    let given = long_path(path);
    let target = match fs::symlink_metadata(&given) {
        Ok(m) if m.file_type().is_symlink() => fs::canonicalize(&given).unwrap_or(given),
        _ => given,
    };
    let existing = match fs::metadata(&target) {
        Ok(m) => Some(m),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(err(e, "open", path)),
    };
    if let Some(m) = &existing {
        if m.is_dir() {
            return Err(err(
                io::Error::from(io::ErrorKind::IsADirectory),
                "open",
                path,
            ));
        }
        if m.permissions().readonly() {
            return Err(err(
                io::Error::from(io::ErrorKind::PermissionDenied),
                "open",
                path,
            ));
        }
    }
    let (Some(dir), Some(name)) = (target.parent(), target.file_name()) else {
        return Err(format!("EINVAL: not a file path, open '{path}'"));
    };
    // Longer than the file's own name, so it may need the long-path prefix where the file did not.
    let tmp = long_path(
        &dir.join(format!(
            ".{}.helm-{}-{}.tmp",
            name.to_string_lossy(),
            std::process::id(),
            TMP.fetch_add(1, Ordering::Relaxed)
        ))
        .to_string_lossy(),
    );
    let written = (|| {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        f.write_all(data.as_bytes())?;
        f.sync_all()
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&tmp);
        return Err(err(e, "open", path));
    }
    let swapped = if existing.is_some() {
        replace(&target, &tmp)
    } else {
        fs::rename(&tmp, &target)
    };
    match swapped {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            if existing.is_some() && held_open(&e) {
                return fs::write(&target, data).map_err(|e| err(e, "open", path));
            }
            Err(err(e, "open", path))
        }
    }
}

/// ReplaceFileW: `replacement` takes the place of `target`, which keeps its
/// attributes, permissions and creation time.
fn replace(target: &Path, replacement: &Path) -> io::Result<()> {
    use windows::Win32::Storage::FileSystem::{REPLACEFILE_IGNORE_MERGE_ERRORS, ReplaceFileW};
    use windows::core::HSTRING;
    let t = HSTRING::from(target.as_os_str());
    let r = HSTRING::from(replacement.as_os_str());
    unsafe { ReplaceFileW(&t, &r, None, REPLACEFILE_IGNORE_MERGE_ERRORS, None, None) }
        .map_err(|e| io::Error::from_raw_os_error((e.code().0 as u32 & 0xFFFF) as i32))
}

/// The swap failed because another program has the file open (sharing
/// violation, or it could not be removed or renamed).
fn held_open(e: &io::Error) -> bool {
    // ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION, ERROR_UNABLE_TO_REMOVE_REPLACED,
    // ERROR_UNABLE_TO_MOVE_REPLACEMENT
    matches!(e.raw_os_error(), Some(32 | 33 | 1175 | 1176))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn p(path: &std::path::Path) -> String {
        path.to_string_lossy().into_owned()
    }

    #[test]
    fn readdir_lists_flags() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("f.txt"), "x").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();
        let mut entries = read_dir(&p(dir.path())).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "f.txt");
        assert!(entries[0].is_file && !entries[0].is_directory && !entries[0].is_symbolic_link);
        assert_eq!(entries[1].name, "sub");
        assert!(!entries[1].is_file && entries[1].is_directory);
        let json = serde_json::to_value(&entries[0]).unwrap();
        assert!(json.get("isFile").is_some() && json.get("isSymbolicLink").is_some());
    }

    #[test]
    fn stat_reports_size_and_mtime() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("five.txt");
        fs::write(&f, "hello").unwrap();
        let s = stat(&p(&f)).unwrap();
        assert_eq!(s.size, 5);
        assert!(s.is_file && !s.is_directory);
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as f64;
        assert!(
            (now - s.mtime_ms).abs() < 60_000.0,
            "mtime {} vs now {}",
            s.mtime_ms,
            now
        );
        let json = serde_json::to_value(&s).unwrap();
        assert!(json.get("mtimeMs").is_some());
        assert!(stat(&p(&dir.path().join("missing"))).is_err());
    }

    #[test]
    fn exists_true_and_false() {
        let dir = tempfile::tempdir().unwrap();
        assert!(exists(&p(dir.path())));
        assert!(!exists(&p(&dir.path().join("nope"))));
    }

    #[test]
    fn presence_is_gone_only_when_the_drive_answers() {
        let fail = || Err(io::Error::from(io::ErrorKind::PermissionDenied));
        assert_eq!(presence(Ok(true), None), Presence::There);
        assert_eq!(presence(Ok(false), Some(Ok(true))), Presence::Gone);
        // the drive or share is away: Windows says "not found" for the path too
        assert_eq!(presence(Ok(false), Some(Ok(false))), Presence::Unknown);
        assert_eq!(presence(Ok(false), Some(fail())), Presence::Unknown);
        // a path that names no drive, and a question Windows refused
        assert_eq!(presence(Ok(false), None), Presence::Unknown);
        assert_eq!(presence(fail(), None), Presence::Unknown);
        assert_eq!(presence(fail(), Some(Ok(true))), Presence::Unknown);
    }

    #[test]
    fn path_state_of_real_paths() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(path_state(&p(dir.path())).state, Presence::There);
        assert_eq!(path_state(&p(&dir.path().join("nope"))).state, Presence::Gone);
        assert_eq!(path_state(r"nope\relative").state, Presence::Unknown);
        assert!(!path_state(r"nope\relative").fixed);
        assert_eq!(root_of(r"C:\a\b"), Some(PathBuf::from(r"C:\")));
        assert_eq!(root_of(r"\\server\share\a"), Some(PathBuf::from(r"\\server\share\")));
        assert_eq!(root_of(r"a\b"), None);
        // a drive letter nothing is mounted on: nobody can tell, and it is no fixed disk
        if let Some(free) = ('D'..='Z').map(|c| format!(r"{c}:\")).find(|r| !Path::new(r).exists()) {
            let st = path_state(&format!(r"{free}helm-nope\x"));
            assert_eq!(st.state, Presence::Unknown);
            assert!(!st.fixed);
        }
    }

    #[test]
    fn read_bytes_stops_at_the_cap() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("data.bin");
        let data: Vec<u8> = (0..=255u8).cycle().take(5000).collect();
        fs::write(&f, &data).unwrap();
        assert_eq!(read_bytes(&p(&f), 10_000).unwrap(), data);
        assert_eq!(read_bytes(&p(&f), 5000).unwrap(), data);
        assert_eq!(read_bytes(&p(&f), 1000).unwrap(), &data[..1000]);
        assert!(read_bytes(&p(&f), 0).unwrap().is_empty());
        // more than the hard cap is asked for: the file is still read whole (it is small)
        assert_eq!(read_bytes(&p(&f), u64::MAX).unwrap(), data);
    }

    #[test]
    fn read_bytes_reports_missing_files_and_folders() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("gone.pdf");
        let e = read_bytes(&p(&missing), 100).unwrap_err();
        assert!(e.starts_with("ENOENT: "), "{e}");
        // the error never names the path (it is logged)
        assert!(!e.contains("gone.pdf"), "{e}");
        assert!(read_bytes(&p(dir.path()), 100).is_err());
    }

    #[test]
    fn read_file_lossy_on_invalid_utf8() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("bad.txt");
        fs::write(&f, [0x48, 0xE9, 0x6C]).unwrap();
        assert_eq!(read_file(&p(&f), "utf8").unwrap(), "H\u{FFFD}l");
        assert_eq!(read_file(&p(&f), "base64").unwrap(), "SOls");
    }

    #[test]
    fn read_text_flags_files_that_are_not_utf8() {
        let dir = tempfile::tempdir().unwrap();
        // Windows-1252: "café naïve"
        let legacy = dir.path().join("legacy.txt");
        fs::write(&legacy, b"caf\xe9 na\xefve\r\n").unwrap();
        let t = read_text(&p(&legacy)).unwrap();
        assert!(t.lossy);
        assert_eq!(t.text, "caf\u{FFFD} na\u{FFFD}ve\r\n");
        let good = dir.path().join("good.txt");
        fs::write(&good, "café שלום\n").unwrap();
        assert_eq!(
            read_text(&p(&good)).unwrap(),
            TextFile {
                text: "café שלום\n".into(),
                lossy: false
            }
        );
        let json = serde_json::to_value(read_text(&p(&legacy)).unwrap()).unwrap();
        assert_eq!(json["lossy"], true);
        assert!(
            read_text(&p(&dir.path().join("missing")))
                .unwrap_err()
                .starts_with("ENOENT")
        );
    }

    /// Names in `dir` that are Helm temporary files.
    fn temps(dir: &std::path::Path) -> Vec<String> {
        fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|n| n.contains(".helm-"))
            .collect()
    }

    fn attrs(path: &std::path::Path) -> u32 {
        use std::os::windows::fs::MetadataExt;
        fs::metadata(path).unwrap().file_attributes()
    }

    #[test]
    fn write_replaces_through_a_temporary_file_and_keeps_attributes() {
        const HIDDEN: u32 = 0x2;
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("notes.txt");
        fs::write(&f, "old text that is longer than the new one\n").unwrap();
        let created = fs::metadata(&f).unwrap().created().unwrap();
        let ok = std::process::Command::new("attrib")
            .arg("+h")
            .arg(&f)
            .status()
            .unwrap()
            .success();
        assert!(ok);
        std::thread::sleep(std::time::Duration::from_millis(30));
        write_file(&p(&f), "new\n").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "new\n");
        assert_ne!(attrs(&f) & HIDDEN, 0, "the hidden attribute was lost");
        assert_eq!(fs::metadata(&f).unwrap().created().unwrap(), created);
        assert!(temps(dir.path()).is_empty(), "{:?}", temps(dir.path()));
        // A new file is created the same way.
        let n = dir.path().join("new.txt");
        write_file(&p(&n), "fresh").unwrap();
        assert_eq!(fs::read_to_string(&n).unwrap(), "fresh");
        assert!(temps(dir.path()).is_empty());
    }

    #[test]
    fn write_refuses_a_read_only_file_and_leaves_it_alone() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("locked.txt");
        fs::write(&f, "keep me").unwrap();
        let mut perm = fs::metadata(&f).unwrap().permissions();
        perm.set_readonly(true);
        fs::set_permissions(&f, perm.clone()).unwrap();
        let e = write_file(&p(&f), "changed").unwrap_err();
        assert!(e.starts_with("EACCES"), "{e}");
        assert_eq!(fs::read_to_string(&f).unwrap(), "keep me");
        assert!(temps(dir.path()).is_empty());
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(false);
        fs::set_permissions(&f, perm).unwrap();
        // A missing folder and a folder in the way are errors too.
        let e = write_file(&p(&dir.path().join("nope").join("x.txt")), "x").unwrap_err();
        assert!(e.starts_with("ENOENT"), "{e}");
        assert!(
            write_file(&p(dir.path()), "x")
                .unwrap_err()
                .starts_with("EISDIR")
        );
    }

    #[test]
    fn write_still_saves_a_file_another_program_holds_open() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("open.txt");
        fs::write(&f, "before").unwrap();
        // An editor that shares read and write, but not delete: the swap cannot happen.
        let _held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1 | 0x2)
            .open(&f)
            .unwrap();
        write_file(&p(&f), "after").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "after");
        assert!(temps(dir.path()).is_empty());
    }

    #[test]
    fn read_write_roundtrip_with_spaces_and_unicode() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("a b")).unwrap();
        let f = format!("{}/a b/שלום.txt", p(dir.path()));
        write_file(&f, "שלום world\n").unwrap();
        assert_eq!(read_file(&f, "utf8").unwrap(), "שלום world\n");
    }

    #[test]
    fn long_path_over_260_works() {
        let dir = tempfile::tempdir().unwrap();
        let mut deep = dir.path().to_path_buf();
        for i in 0..6 {
            deep.push(format!("{}{}", "d".repeat(50), i));
        }
        let file = deep.join("long.txt");
        let file_s = p(&file);
        assert!(file_s.len() > 260);
        let deep_s = p(&deep);
        fs::create_dir_all(long_path(&deep_s)).unwrap();
        write_file(&file_s, "deep").unwrap();
        assert!(exists(&file_s));
        assert_eq!(read_file(&file_s, "utf8").unwrap(), "deep");
        // Saving over it again goes through a temporary file with an even longer name.
        write_file(&file_s, "deep").unwrap();
        assert_eq!(stat(&file_s).unwrap().size, 4);
        assert_eq!(read_dir(&deep_s).unwrap().len(), 1);
    }

    #[test]
    fn long_path_prefix_rules() {
        let short = r"C:\a\b.txt";
        assert_eq!(long_path(short), std::path::PathBuf::from(short));
        let long = format!(r"C:\{}\x.txt", "a".repeat(300));
        assert!(p(&long_path(&long)).starts_with(r"\\?\C:\"));
        let fwd = format!("C:/{}/./b/../x.txt", "a".repeat(300));
        assert_eq!(
            p(&long_path(&fwd)),
            format!(r"\\?\C:\{}\x.txt", "a".repeat(300))
        );
        let unc = format!(r"\\server\share\{}", "a".repeat(300));
        assert!(p(&long_path(&unc)).starts_with(r"\\?\UNC\server\share\"));
    }
}
