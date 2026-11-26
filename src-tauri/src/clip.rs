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
    use std::sync::{Mutex, MutexGuard};
    use std::time::Duration;

    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, POINT};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData,
        GetClipboardFormatNameW, IsClipboardFormatAvailable, OpenClipboard,
        RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GMEM_MOVEABLE, GMEM_ZEROINIT, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock,
    };
    use windows::Win32::System::Ole::{
        CF_HDROP, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE,
    };
    use windows::Win32::UI::Shell::{DROPFILES, DragQueryFileW, HDROP};
    use windows::core::w;

    use super::{ClipFiles, Snapshot};

    /// One clipboard user per process at a time. Windows does not keep two
    /// threads of one process apart when both open the clipboard without a
    /// window, so one could free memory the other is still reading.
    static LOCK: Mutex<()> = Mutex::new(());

    /// The clipboard, open for this thread until dropped. Another program
    /// may hold it for a moment, so opening is retried for about half a second.
    struct Open {
        _lock: MutexGuard<'static, ()>,
    }
    impl Open {
        fn new() -> Result<Self, String> {
            let lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let mut last = String::new();
            for _ in 0..25 {
                // SAFETY: plain Win32 call; closed again in Drop.
                match unsafe { OpenClipboard(None) } {
                    Ok(()) => return Ok(Open { _lock: lock }),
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

    /// The name of a registered format (`None` for the standard ones).
    fn format_name(format: u32) -> Option<String> {
        if format < 0xC000 {
            return None;
        }
        let mut buf = [0u16; 256];
        // SAFETY: the buffer is ours and its length is passed.
        let n = unsafe { GetClipboardFormatNameW(format, &mut buf) };
        (n > 0).then(|| String::from_utf16_lossy(&buf[..n as usize]))
    }

    /// Formats that are GDI handles or owner-drawn (no bytes to copy), or
    /// that Windows makes from another format by itself.
    fn not_copied(format: u32) -> Option<&'static str> {
        match format {
            2 => Some("CF_BITMAP"),
            3 => Some("CF_METAFILEPICT"),
            9 => Some("CF_PALETTE"),
            14 => Some("CF_ENHMETAFILE"),
            0x80 => Some("CF_OWNERDISPLAY"),
            0x81..=0x8F => Some("CF_DSP*"),
            0x200..=0x2FF => Some("CF_PRIVATE*"),
            0x300..=0x3FF => Some("CF_GDIOBJ*"),
            _ => None,
        }
    }

    /// Made by Windows from CF_UNICODETEXT: not kept, Windows makes them again.
    fn synthesized(format: u32) -> bool {
        matches!(format, 1 | 7 | 16) // CF_TEXT, CF_OEMTEXT, CF_LOCALE
    }

    /// Everything on the clipboard that is plain memory, in the clipboard's
    /// own order. What cannot be kept is listed in `skipped`.
    pub fn snapshot() -> Result<Snapshot, String> {
        let _open = Open::new()?;
        let mut out = Snapshot::default();
        let mut f = 0u32;
        loop {
            // SAFETY: the clipboard is open by this thread.
            f = unsafe { EnumClipboardFormats(f) };
            if f == 0 {
                break;
            }
            if synthesized(f) {
                continue;
            }
            // CF_DIB and CF_DIBV5: Windows makes each from the other. Only the
            // first one listed is the program's own (made ones come after);
            // putting back a made CF_DIBV5 too would change the colors.
            if (f == 8 || f == 17) && out.entries.iter().any(|e| e.0 == 8 || e.0 == 17) {
                continue;
            }
            let name = format_name(f);
            // OLE's own bookkeeping points at an object that will be gone.
            if matches!(name.as_deref(), Some("DataObject" | "Ole Private Data")) {
                continue;
            }
            if let Some(what) = not_copied(f) {
                out.skipped.push(format!("{what} ({f})"));
                continue;
            }
            match bytes_of(f) {
                Some(b) => out.entries.push((f, name, b)),
                None => out
                    .skipped
                    .push(name.unwrap_or_else(|| format!("format {f}"))),
            }
        }
        // Windows makes CF_BITMAP again from a kept CF_DIB or CF_DIBV5.
        if out.entries.iter().any(|e| e.0 == 8 || e.0 == 17) {
            out.skipped.retain(|s| !s.starts_with("CF_BITMAP "));
        }
        Ok(out)
    }

    /// Puts a snapshot back: one EmptyClipboard, then every format in order.
    pub fn restore(s: &Snapshot) -> Result<(), String> {
        let _open = Open::new()?;
        // SAFETY: the clipboard is open by this thread.
        unsafe { EmptyClipboard() }
            .map_err(|e| format!("EIO: could not clear the clipboard: {}", e.message()))?;
        let mut first = None;
        for (f, name, b) in &s.entries {
            // Registered formats by name, in case the number is not the same.
            let id = match name {
                Some(n) => {
                    let wide: Vec<u16> = n.encode_utf16().chain([0]).collect();
                    // SAFETY: a NUL-terminated name that outlives the call.
                    unsafe { RegisterClipboardFormatW(windows::core::PCWSTR(wide.as_ptr())) }
                }
                None => *f,
            };
            if let Err(e) = set_bytes(id, b) {
                first.get_or_insert(e);
            }
        }
        first.map_or(Ok(()), Err)
    }

    #[cfg(test)]
    pub fn format_bytes(format: u32) -> Option<Vec<u8>> {
        let _open = Open::new().ok()?;
        bytes_of(format)
    }
}

/// The whole clipboard as memory, to put back later (the end-to-end tests
/// and the clipboard unit tests use it so they never lose what the user had).
#[derive(Debug, Default)]
pub struct Snapshot {
    entries: Vec<(u32, Option<String>, Vec<u8>)>,
    /// Formats that could not be kept (GDI handles, owner-drawn, private).
    pub skipped: Vec<String>,
}

pub fn snapshot() -> Result<Snapshot, String> {
    win::snapshot()
}

pub fn restore(s: &Snapshot) -> Result<(), String> {
    win::restore(s)
}

/// End-to-end tests only (`helm.exe --e2e-clip-keeper` with `HELM_E2E=1`):
/// keeps the user's clipboard in memory while the tests use it. Prints
/// `ready` (and `skipped: ...` for formats it could not keep), waits until
/// its input ends, then puts the clipboard back and prints `restored`. If the
/// clipboard could not be saved it prints `save failed` and restores nothing.
/// Nothing is written to disk.
pub fn e2e_keeper() -> Option<i32> {
    use std::io::{BufRead, Write};
    if std::env::args().nth(1).as_deref() != Some("--e2e-clip-keeper")
        || std::env::var("HELM_E2E").as_deref() != Ok("1")
    {
        return None;
    }
    let mut out = std::io::stdout();
    let snap = match snapshot() {
        Ok(s) => s,
        Err(e) => {
            let _ = writeln!(out, "save failed: {e}");
            return Some(2);
        }
    };
    if !snap.skipped.is_empty() {
        let _ = writeln!(out, "skipped: {}", snap.skipped.join(", "));
    }
    let _ = writeln!(out, "ready {}", snap.entries.len());
    let _ = out.flush();
    for line in std::io::stdin().lock().lines() {
        if line.map_or(true, |l| l.trim() == "restore") {
            break;
        }
    }
    match restore(&snap) {
        Ok(()) => {
            let _ = writeln!(out, "restored");
            Some(0)
        }
        Err(e) => {
            let _ = writeln!(out, "restore failed: {e}");
            Some(3)
        }
    }
}

/// Keeps the user's whole clipboard across a unit test that uses it.
#[cfg(test)]
pub mod test_support {
    /// One clipboard test at a time (the tests run in parallel threads).
    pub fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
        static TESTS: std::sync::Mutex<()> = std::sync::Mutex::new(());
        TESTS.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn save() -> Option<super::Snapshot> {
        match super::snapshot() {
            Ok(s) => {
                if !s.skipped.is_empty() {
                    eprintln!(
                        "clipboard formats that cannot be kept: {}",
                        s.skipped.join(", ")
                    );
                }
                Some(s)
            }
            Err(e) => {
                eprintln!("could not save the clipboard, so it is left as the test leaves it: {e}");
                None
            }
        }
    }

    pub fn restore(s: Option<super::Snapshot>) {
        if let Some(s) = s
            && let Err(e) = super::restore(&s)
        {
            eprintln!("could not put the clipboard back: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clip_roundtrip() {
        let _one = test_support::one_at_a_time();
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

    /// A 2 x 1 pixel 24-bit DIB: header, then one padded row.
    fn dib() -> Vec<u8> {
        let mut b = Vec::new();
        for v in [40u32, 2, 1] {
            b.extend_from_slice(&v.to_le_bytes());
        }
        b.extend_from_slice(&1u16.to_le_bytes()); // planes
        b.extend_from_slice(&24u16.to_le_bytes()); // bits
        for v in [0u32, 8, 2835, 2835, 0, 0] {
            b.extend_from_slice(&v.to_le_bytes());
        }
        b.extend_from_slice(&[0, 0, 255, 0, 255, 0, 0, 0]);
        b
    }

    #[test]
    fn snapshot_puts_back_an_image_and_html() {
        let _one = test_support::one_at_a_time();
        let outer = test_support::save();
        let html = "Version:0.9\r\nStartHTML:-1\r\nEndHTML:-1\r\nStartFragment:0\r\nEndFragment:0\r\n<b>helm</b>";
        let html_id = {
            let w: Vec<u16> = "HTML Format".encode_utf16().chain([0]).collect();
            // SAFETY: a NUL-terminated name that outlives the call.
            unsafe {
                windows::Win32::System::DataExchange::RegisterClipboardFormatW(
                    windows::core::PCWSTR(w.as_ptr()),
                )
            }
        };
        let mut html_bytes = html.as_bytes().to_vec();
        html_bytes.push(0);
        let mine = Snapshot {
            entries: vec![
                (8, None, dib()),
                (html_id, Some("HTML Format".into()), html_bytes.clone()),
            ],
            skipped: vec![],
        };
        restore(&mine).unwrap();

        // A test that uses the clipboard, kept by a snapshot like the e2e run.
        let kept = snapshot().unwrap();
        write(&["C:\\Windows\\notepad.exe".to_string()], true).unwrap();
        assert_eq!(read().unwrap().paths.len(), 1);
        restore(&kept).unwrap();

        let back_dib = win::format_bytes(8).expect("the image is back");
        assert!(back_dib.starts_with(&dib()), "image bytes differ");
        let back_html = win::format_bytes(html_id).expect("the HTML is back");
        assert!(back_html.starts_with(&html_bytes), "HTML bytes differ");
        assert!(read().unwrap().paths.is_empty(), "no test files left");

        test_support::restore(outer);
    }
}
