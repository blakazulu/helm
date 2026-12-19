//! Operating system facts and opening files in their default app.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use serde::Serialize;
use windows::Win32::System::Com::{
    COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

use crate::admin;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OsInfo {
    pub platform: String,
    pub homedir: String,
}

pub fn os_info() -> OsInfo {
    let homedir = std::env::home_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    OsInfo {
        platform: "win32".into(),
        homedir,
    }
}

/// How "Open in its app" starts the default app.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenVia {
    /// ShellExecute from Helm itself: the app runs as Helm runs.
    Shell,
    /// Through Explorer, started with the desktop user's token: an elevated
    /// Helm must not hand its admin rights to whatever app opens the file.
    DesktopUser,
}

pub fn open_via(elevated: bool) -> OpenVia {
    if elevated {
        OpenVia::DesktopUser
    } else {
        OpenVia::Shell
    }
}

/// The command line that has Explorer open `path` with its default app:
/// backslashes, and no trailing separator (Explorer reads `"C:\dir\"` badly)
/// except on a drive root.
fn explorer_line(explorer: &Path, path: &str) -> String {
    let mut p = path.replace('/', "\\");
    while p.len() > 3 && p.ends_with('\\') {
        p.pop();
    }
    format!(
        "{} {}",
        admin::quote_arg(explorer.as_os_str()),
        admin::quote_arg(OsStr::new(&p))
    )
}

fn explorer_exe() -> PathBuf {
    std::env::var_os("SystemRoot")
        .map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from)
        .join("explorer.exe")
}

/// Opens a file or folder with its default app. When Helm runs elevated the
/// app is started as the desktop user (through Explorer), never elevated.
pub fn open_path(path: &str) -> Result<(), String> {
    if !Path::new(path).exists() {
        return Err(format!("ENOENT: no such file or directory, open '{path}'"));
    }
    match open_via(admin::is_elevated()) {
        OpenVia::Shell => shell_open(path),
        OpenVia::DesktopUser => {
            let exe = explorer_exe();
            admin::spawn_as_desktop_user(exe.as_os_str(), &explorer_line(&exe, path), None)
                .map_err(|e| format!("EIO: could not open '{path}' without admin rights ({e})"))
        }
    }
}

/// Opens an http address in the default browser (the caller has checked it is
/// one): ShellExecute, or Explorer started as the desktop user when Helm runs
/// elevated, so the browser never runs as administrator.
pub fn open_url(url: &str, elevated: bool) -> Result<(), String> {
    match open_via(elevated) {
        OpenVia::Shell => shell_open(url),
        OpenVia::DesktopUser => {
            let exe = explorer_exe();
            let line = format!(
                "{} {}",
                admin::quote_arg(exe.as_os_str()),
                admin::quote_arg(OsStr::new(url))
            );
            admin::spawn_as_desktop_user(exe.as_os_str(), &line, None)
                .map_err(|e| format!("EIO: could not open the address without admin rights ({e})"))
        }
    }
}

/// ShellExecute "open".
pub(crate) fn shell_open(path: &str) -> Result<(), String> {
    let file = HSTRING::from(path);
    let result = unsafe {
        // ShellExecute wants COM on the calling thread.
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let r = ShellExecuteW(
            None,
            w!("open"),
            &file,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
        if com.is_ok() {
            CoUninitialize();
        }
        r
    };
    // Values above 32 mean success.
    if result.0 as usize > 32 {
        Ok(())
    } else {
        Err(format!(
            "EIO: could not open '{path}' (ShellExecute error {})",
            result.0 as usize
        ))
    }
}

/// Windows' "Always show scrollbars" (Settings > Accessibility > Visual
/// effects): `HKCU\Control Panel\Accessibility\DynamicScrollbars` is 0
/// when it is on. Missing or unreadable means the default (bars may hide).
#[cfg(windows)]
pub fn scrollbars_always() -> bool {
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW};
    use windows::core::w;
    let mut v: u32 = 1;
    let mut n = std::mem::size_of::<u32>() as u32;
    // SAFETY: a DWORD read into a u32 of the stated size.
    let r = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Control Panel\\Accessibility"),
            w!("DynamicScrollbars"),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut v as *mut u32).cast()),
            Some(&mut n),
        )
    };
    r.is_ok() && v == 0
}

#[cfg(not(windows))]
pub fn scrollbars_always() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrollbar_setting_reads_without_failing() {
        // either answer is fine (it is the user's setting); it must not panic or block
        let _ = scrollbars_always();
    }

    #[test]
    fn os_info_is_win32_with_home() {
        let info = os_info();
        assert_eq!(info.platform, "win32");
        assert!(Path::new(&info.homedir).is_dir());
    }

    #[test]
    fn an_elevated_helm_opens_files_as_the_desktop_user() {
        assert_eq!(open_via(true), OpenVia::DesktopUser);
        assert_eq!(open_via(false), OpenVia::Shell);
    }

    #[test]
    fn explorer_gets_one_quoted_path() {
        let ex = Path::new(r"C:\Windows\explorer.exe");
        assert_eq!(
            explorer_line(ex, r"C:\a b\c.txt"),
            r#"C:\Windows\explorer.exe "C:\a b\c.txt""#
        );
        assert_eq!(
            explorer_line(ex, r"C:\a b\dir\"),
            r#"C:\Windows\explorer.exe "C:\a b\dir""#
        );
        assert_eq!(
            explorer_line(ex, "C:/x/y.md"),
            r"C:\Windows\explorer.exe C:\x\y.md"
        );
        assert_eq!(explorer_line(ex, r"C:\"), r"C:\Windows\explorer.exe C:\");
        assert_eq!(
            explorer_line(
                Path::new(r"C:\Win dows\explorer.exe"),
                r"C:\it's & 100%.txt"
            ),
            r#""C:\Win dows\explorer.exe" "C:\it's & 100%.txt""#
        );
    }

    #[test]
    fn open_missing_path_fails_without_ui() {
        assert!(
            open_path(r"C:\definitely\not\here.txt")
                .unwrap_err()
                .starts_with("ENOENT")
        );
    }
}
