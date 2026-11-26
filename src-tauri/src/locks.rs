//! "What is locking this": the programs that hold files open, from the
//! Windows Restart Manager (Tauri only). Used when a delete, rename, move or
//! paste fails, so the message can say which program is in the way.
//!
//! A folder stands for the files under it (at most `MAX_FILES`, links not
//! followed). The query is time-boxed: a slow Restart Manager never holds a
//! message back for long. Nothing is closed or ended here.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use serde::Serialize;

use crate::fsops::long_path;

/// Files of a folder registered at most (the first ones found).
const MAX_FILES: usize = 200;
/// How long the page waits for an answer.
const TIME_BOX: Duration = Duration::from_secs(2);

/// One program holding a file: its exe name (or the name Windows gives it) and pid.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Locker {
    pub name: String,
    pub pid: u32,
}

/// The files `paths` stands for: files as they are, folders as the files
/// under them, at most `max` in all. Links are not followed.
pub fn files_of(paths: &[String], max: usize) -> Vec<PathBuf> {
    fn walk(p: &Path, out: &mut Vec<PathBuf>, max: usize) {
        if out.len() >= max {
            return;
        }
        let Ok(m) = fs::symlink_metadata(p) else {
            return;
        };
        if m.file_type().is_symlink() || !m.is_dir() {
            out.push(p.to_path_buf());
            return;
        }
        if let Ok(rd) = fs::read_dir(p) {
            for e in rd.flatten() {
                if out.len() >= max {
                    return;
                }
                walk(&e.path(), out, max);
            }
        }
    }
    let mut out = Vec::new();
    for p in paths {
        walk(&long_path(p), &mut out, max);
    }
    out
}

/// The programs holding any of `paths` open (one entry per process). Errors
/// when the Restart Manager fails or does not answer within two seconds.
pub fn lockers(paths: &[String]) -> Result<Vec<Locker>, String> {
    let paths = paths.to_vec();
    let (tx, rx) = mpsc::channel();
    // The folder walk runs inside the time box too (a huge or slow folder).
    std::thread::spawn(move || {
        let files = files_of(&paths, MAX_FILES);
        let r = if files.is_empty() {
            Ok(Vec::new())
        } else {
            win::query(&files)
        };
        let _ = tx.send(r);
    });
    rx.recv_timeout(TIME_BOX)
        .map_err(|_| "the Restart Manager did not answer in time".to_string())?
}

mod win {
    use std::path::PathBuf;

    use windows::Win32::Foundation::{CloseHandle, ERROR_MORE_DATA, ERROR_SUCCESS};
    use windows::Win32::System::RestartManager::{
        CCH_RM_SESSION_KEY, RM_PROCESS_INFO, RmEndSession, RmGetList, RmRegisterResources,
        RmStartSession,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::core::{HSTRING, PCWSTR, PWSTR};

    use super::Locker;

    /// The exe name of a process (`Code.exe`), if Helm may look at it.
    fn exe_name(pid: u32) -> Option<String> {
        // SAFETY: the handle is closed before returning; the buffer and its
        // length are ours.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let r = QueryFullProcessImageNameW(
                h,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            );
            let _ = CloseHandle(h);
            r.ok()?;
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            full.rsplit(['\\', '/']).next().map(str::to_string)
        }
    }

    pub fn query(files: &[PathBuf]) -> Result<Vec<Locker>, String> {
        let names: Vec<HSTRING> = files.iter().map(|f| HSTRING::from(f.as_os_str())).collect();
        let ptrs: Vec<PCWSTR> = names.iter().map(|h| PCWSTR(h.as_ptr())).collect();
        let mut session = 0u32;
        let mut key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
        // SAFETY: plain Restart Manager calls on buffers owned here; the
        // session is always ended.
        unsafe {
            let r = RmStartSession(&mut session, None, PWSTR(key.as_mut_ptr()));
            if r != ERROR_SUCCESS {
                return Err(format!("RmStartSession failed ({})", r.0));
            }
            let out = (|| {
                let r = RmRegisterResources(session, Some(&ptrs), None, None);
                if r != ERROR_SUCCESS {
                    return Err(format!("RmRegisterResources failed ({})", r.0));
                }
                let mut infos: Vec<RM_PROCESS_INFO> = Vec::new();
                for _ in 0..5 {
                    let mut needed = 0u32;
                    let mut count = infos.len() as u32;
                    let mut reasons = 0u32;
                    let r = RmGetList(
                        session,
                        &mut needed,
                        &mut count,
                        if infos.is_empty() {
                            None
                        } else {
                            Some(infos.as_mut_ptr())
                        },
                        &mut reasons,
                    );
                    if r == ERROR_SUCCESS {
                        infos.truncate(count as usize);
                        return Ok(infos);
                    }
                    if r != ERROR_MORE_DATA {
                        return Err(format!("RmGetList failed ({})", r.0));
                    }
                    infos = vec![RM_PROCESS_INFO::default(); needed as usize + 2];
                }
                Err("RmGetList kept changing".into())
            })();
            let _ = RmEndSession(session);
            let infos = out?;
            let mut list: Vec<Locker> = Vec::new();
            for i in infos {
                let pid = i.Process.dwProcessId;
                if list.iter().any(|l| l.pid == pid) {
                    continue;
                }
                let app = {
                    let n = i
                        .strAppName
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(i.strAppName.len());
                    String::from_utf16_lossy(&i.strAppName[..n])
                };
                let name = exe_name(pid).unwrap_or(if app.is_empty() {
                    "a program".into()
                } else {
                    app
                });
                list.push(Locker { name, pid });
            }
            Ok(list)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_held_open_lists_the_process_that_holds_it() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("held.txt");
        fs::write(&p, "x").unwrap();
        let free = lockers(&[p.to_string_lossy().into_owned()]).unwrap();
        assert!(free.iter().all(|l| l.pid != std::process::id()), "{free:?}");

        let _held = fs::File::open(&p).unwrap();
        let me = std::process::id();
        let by_file = lockers(&[p.to_string_lossy().into_owned()]).unwrap();
        let mine = by_file
            .iter()
            .find(|l| l.pid == me)
            .expect("this test process is listed");
        assert!(mine.name.to_lowercase().ends_with(".exe"), "{mine:?}");
        // The folder stands for the files in it.
        let by_dir = lockers(&[d.path().to_string_lossy().into_owned()]).unwrap();
        assert!(by_dir.iter().any(|l| l.pid == me), "{by_dir:?}");
    }

    #[test]
    fn folders_expand_to_their_files_up_to_the_cap() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir(d.path().join("sub")).unwrap();
        for i in 0..5 {
            fs::write(d.path().join("sub").join(format!("{i}.txt")), "x").unwrap();
        }
        let root = d.path().to_string_lossy().into_owned();
        assert_eq!(files_of(std::slice::from_ref(&root), 100).len(), 5);
        assert_eq!(files_of(&[root], 3).len(), 3);
        assert!(
            lockers(&[d.path().join("none").to_string_lossy().into_owned()])
                .unwrap()
                .is_empty()
        );
    }
}
