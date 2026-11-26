//! File actions for the front end: list, stat, exists, read and write.
//!
//! Errors are strings that start with a Node style code ("ENOENT: ...") so the
//! JavaScript side can tell missing files from other failures.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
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

/// `encoding` is "utf8" (invalid bytes become U+FFFD) or "base64".
pub fn read_file(path: &str, encoding: &str) -> Result<String, String> {
    let bytes = fs::read(long_path(path)).map_err(|e| err(e, "open", path))?;
    match encoding.to_ascii_lowercase().as_str() {
        "utf8" | "utf-8" => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        "base64" => Ok(base64::engine::general_purpose::STANDARD.encode(bytes)),
        other => Err(format!("EINVAL: unknown encoding '{other}'")),
    }
}

/// Writes UTF-8 text, replacing the file. The folder must exist.
pub fn write_file(path: &str, data: &str) -> Result<(), String> {
    fs::write(long_path(path), data).map_err(|e| err(e, "open", path))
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
    fn read_file_lossy_on_invalid_utf8() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("bad.txt");
        fs::write(&f, [0x48, 0xE9, 0x6C]).unwrap();
        assert_eq!(read_file(&p(&f), "utf8").unwrap(), "H\u{FFFD}l");
        assert_eq!(read_file(&p(&f), "base64").unwrap(), "SOls");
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
