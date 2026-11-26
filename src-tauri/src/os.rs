//! Operating system facts and opening files in their default app.

use std::path::Path;

use serde::Serialize;
use windows::Win32::System::Com::{
    COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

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

/// Opens a file or folder with its default app (ShellExecute "open").
pub fn open_path(path: &str) -> Result<(), String> {
    if !Path::new(path).exists() {
        return Err(format!("ENOENT: no such file or directory, open '{path}'"));
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_info_is_win32_with_home() {
        let info = os_info();
        assert_eq!(info.platform, "win32");
        assert!(Path::new(&info.homedir).is_dir());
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
