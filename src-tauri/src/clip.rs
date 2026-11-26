//! The Windows file clipboard (Tauri only): the file list Explorer copies and
//! pastes (`CF_HDROP`) and its cut or copy marker (`Preferred DropEffect`).
//! A web page cannot see either, so Rust reads and writes them.
//!
//! Plain Win32: no process is started. Nothing on the clipboard is logged by
//! this module; the caller logs counts only.

use serde::Serialize;

/// Files on the clipboard; `cut` when they were cut (the paste moves them).
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
pub struct ClipFiles {
    pub paths: Vec<String>,
    pub cut: bool,
}

/// The files on the clipboard (empty when it holds no files).
pub fn read() -> Result<ClipFiles, String> {
    win::read_files()
}

/// Puts `paths` on the clipboard as files, marked cut or copied, so Explorer
/// pastes (or moves) them. An empty list just clears the clipboard.
pub fn write(paths: &[String], cut: bool) -> Result<(), String> {
    win::write_files(paths, cut)
}

mod win {
    use std::time::Duration;

    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, POINT};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable,
        OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GMEM_MOVEABLE, GMEM_ZEROINIT, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock,
    };
    #[cfg(test)]
    use windows::Win32::System::Ole::CF_UNICODETEXT;
    use windows::Win32::System::Ole::{
        CF_HDROP, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE,
    };
    use windows::Win32::UI::Shell::{DROPFILES, DragQueryFileW, HDROP};
    use windows::core::w;

    use super::ClipFiles;

    /// The clipboard, open for this thread until dropped. Another program
    /// may hold it for a moment, so opening is retried for about half a second.
    struct Open;
    impl Open {
        fn new() -> Result<Self, String> {
            let mut last = String::new();
            for _ in 0..25 {
                // SAFETY: plain Win32 call; closed again in Drop.
                match unsafe { OpenClipboard(None) } {
                    Ok(()) => return Ok(Open),
                    Err(e) => last = e.message(),
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(format!(
                "EBUSY: the clipboard is in use by another program ({last})"
            ))
        }
    }
    impl Drop for Open {
        fn drop(&mut self) {
            // SAFETY: this thread opened the clipboard in Open::new.
            let _ = unsafe { CloseClipboard() };
        }
    }

    fn drop_effect_format() -> u32 {
        // SAFETY: registering a named format is idempotent.
        unsafe { RegisterClipboardFormatW(w!("Preferred DropEffect")) }
    }

    /// Bytes of a clipboard format, if it is there.
    fn bytes_of(format: u32) -> Option<Vec<u8>> {
        // SAFETY: the clipboard is open (callers hold `Open`); the global
        // memory is only read between GlobalLock and GlobalUnlock.
        unsafe {
            IsClipboardFormatAvailable(format).ok()?;
            let h = GetClipboardData(format).ok()?;
            let g = HGLOBAL(h.0);
            let size = GlobalSize(g);
            let p = GlobalLock(g) as *const u8;
            if p.is_null() {
                return None;
            }
            let out = std::slice::from_raw_parts(p, size).to_vec();
            let _ = GlobalUnlock(g);
            Some(out)
        }
    }

    /// Moves `bytes` into new global memory and hands it to the clipboard.
    fn set_bytes(format: u32, bytes: &[u8]) -> Result<(), String> {
        // SAFETY: the clipboard is open and emptied by the caller; the memory
        // is filled while locked, and owned by the clipboard once set (freed
        // here only if SetClipboardData refuses it).
        unsafe {
            let g = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len())
                .map_err(|e| format!("ENOMEM: {}", e.message()))?;
            let p = GlobalLock(g) as *mut u8;
            if p.is_null() {
                let _ = GlobalFree(Some(g));
                return Err("ENOMEM: could not lock clipboard memory".into());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
            let _ = GlobalUnlock(g);
            if let Err(e) = SetClipboardData(format, Some(HANDLE(g.0))) {
                let _ = GlobalFree(Some(g));
                return Err(format!("EIO: could not set the clipboard: {}", e.message()));
            }
            Ok(())
        }
    }

    pub fn read_files() -> Result<ClipFiles, String> {
        let _open = Open::new()?;
        let mut out = ClipFiles::default();
        // SAFETY: the clipboard is open; the HDROP belongs to the clipboard
        // and is only read here.
        unsafe {
            if IsClipboardFormatAvailable(CF_HDROP.0 as u32).is_err() {
                return Ok(out);
            }
            let Ok(h) = GetClipboardData(CF_HDROP.0 as u32) else {
                return Ok(out);
            };
            let drop = HDROP(h.0);
            let n = DragQueryFileW(drop, u32::MAX, None);
            for i in 0..n {
                let len = DragQueryFileW(drop, i, None) as usize;
                let mut buf = vec![0u16; len + 1];
                let got = DragQueryFileW(drop, i, Some(&mut buf)) as usize;
                if got > 0 {
                    out.paths.push(String::from_utf16_lossy(&buf[..got]));
                }
            }
        }
        if let Some(b) = bytes_of(drop_effect_format())
            && b.len() >= 4
        {
            let effect = u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
            out.cut = effect & DROPEFFECT_MOVE.0 != 0;
        }
        Ok(out)
    }

    pub fn write_files(paths: &[String], cut: bool) -> Result<(), String> {
        let _open = Open::new()?;
        // SAFETY: the clipboard is open by this thread.
        unsafe { EmptyClipboard() }
            .map_err(|e| format!("EIO: could not clear the clipboard: {}", e.message()))?;
        if paths.is_empty() {
            return Ok(());
        }
        // DROPFILES, then each path as UTF-16 with its own NUL, then one more NUL.
        let head = std::mem::size_of::<DROPFILES>();
        let df = DROPFILES {
            pFiles: head as u32,
            pt: POINT::default(),
            fNC: false.into(),
            fWide: true.into(),
        };
        let mut bytes =
            Vec::with_capacity(head + paths.iter().map(|p| p.len() * 2 + 2).sum::<usize>() + 2);
        // SAFETY: DROPFILES is plain old data.
        bytes.extend_from_slice(unsafe {
            std::slice::from_raw_parts(&df as *const DROPFILES as *const u8, head)
        });
        for p in paths {
            for u in p.replace('/', "\\").encode_utf16().chain([0]) {
                bytes.extend_from_slice(&u.to_le_bytes());
            }
        }
        bytes.extend_from_slice(&[0, 0]);
        set_bytes(CF_HDROP.0 as u32, &bytes)?;
        // Explorer's own markers: move for cut, copy or link for copy.
        let effect = if cut {
            DROPEFFECT_MOVE.0
        } else {
            DROPEFFECT_COPY.0 | DROPEFFECT_LINK.0
        };
        set_bytes(drop_effect_format(), &effect.to_le_bytes())
    }

    #[cfg(test)]
    pub fn read_text() -> Result<Option<String>, String> {
        let _open = Open::new()?;
        let Some(b) = bytes_of(CF_UNICODETEXT.0 as u32) else {
            return Ok(None);
        };
        let units: Vec<u16> = b
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        let end = units.iter().position(|&u| u == 0).unwrap_or(units.len());
        Ok(Some(String::from_utf16_lossy(&units[..end])))
    }

    #[cfg(test)]
    pub fn write_text(text: &str) -> Result<(), String> {
        let _open = Open::new()?;
        // SAFETY: the clipboard is open by this thread.
        unsafe { EmptyClipboard() }.map_err(|e| e.message())?;
        let bytes: Vec<u8> = text
            .encode_utf16()
            .chain([0])
            .flat_map(|u| u.to_le_bytes())
            .collect();
        set_bytes(CF_UNICODETEXT.0 as u32, &bytes)
    }
}

/// Keeps the user's clipboard (text or files) across a test that uses it.
#[cfg(test)]
pub mod test_support {
    pub enum Saved {
        Files(super::ClipFiles),
        Text(String),
        Nothing,
    }

    pub fn save() -> Saved {
        if let Ok(f) = super::read()
            && !f.paths.is_empty()
        {
            return Saved::Files(f);
        }
        match super::win::read_text() {
            Ok(Some(t)) => Saved::Text(t),
            _ => Saved::Nothing,
        }
    }

    pub fn restore(s: Saved) {
        let _ = match s {
            Saved::Files(f) => super::write(&f.paths, f.cut),
            Saved::Text(t) => super::win::write_text(&t),
            Saved::Nothing => super::write(&[], false),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clip_roundtrip() {
        let saved = test_support::save();
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("with space.txt");
        let b = d.path().join("שלום");
        std::fs::write(&a, "x").unwrap();
        std::fs::create_dir(&b).unwrap();
        let paths = vec![
            a.to_string_lossy().into_owned(),
            b.to_string_lossy().into_owned(),
        ];

        write(&paths, true).unwrap();
        assert_eq!(
            read().unwrap(),
            ClipFiles {
                paths: paths.clone(),
                cut: true
            }
        );
        write(&paths[..1], false).unwrap();
        assert_eq!(
            read().unwrap(),
            ClipFiles {
                paths: paths[..1].to_vec(),
                cut: false
            }
        );
        write(&[], false).unwrap();
        assert_eq!(read().unwrap(), ClipFiles::default());

        test_support::restore(saved);
    }
}
