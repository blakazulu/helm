//! Helm's own window frame (no Windows title bar): rounded corners as Windows
//! 11 gives normal windows, and a read-out of the backdrop Windows is drawing
//! (Mica or none), so Settings > Reduce effects can be checked end to end.
//! The Mica effect itself is set by Tauri (tauri.conf.json, and the page's
//! `setEffects` / `clearEffects`).

use serde::Serialize;

/// What Windows draws behind the window and how it shapes its corners.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FrameState {
    /// `mica`, `none`, `auto`, `acrylic`, `tabbed`, or `unknown(n)`.
    pub backdrop: String,
    /// `round`, `default`, `square`, `small`, or `unknown(n)`; `None` when
    /// Windows does not report it.
    pub corners: Option<String>,
}

/// DWM_SYSTEMBACKDROP_TYPE values.
pub fn backdrop_name(v: u32) -> String {
    match v {
        0 => "auto".into(),
        1 => "none".into(),
        2 => "mica".into(),
        3 => "acrylic".into(),
        4 => "tabbed".into(),
        n => format!("unknown({n})"),
    }
}

/// DWM_WINDOW_CORNER_PREFERENCE values.
pub fn corners_name(v: u32) -> String {
    match v {
        0 => "default".into(),
        1 => "square".into(),
        2 => "round".into(),
        3 => "small".into(),
        n => format!("unknown({n})"),
    }
}

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
        DWMWINDOWATTRIBUTE, DwmGetWindowAttribute, DwmSetWindowAttribute,
    };

    fn get_u32(hwnd: HWND, attr: DWMWINDOWATTRIBUTE) -> Result<u32, String> {
        let mut v: u32 = 0;
        // SAFETY: `v` is a valid, writable u32 for the size passed.
        unsafe { DwmGetWindowAttribute(hwnd, attr, &mut v as *mut u32 as *mut c_void, 4) }
            .map_err(|e| e.message().to_string())?;
        Ok(v)
    }

    pub fn round_corners(hwnd: HWND) -> Result<(), String> {
        let pref = DWMWCP_ROUND;
        // SAFETY: `pref` is a valid DWM_WINDOW_CORNER_PREFERENCE for the size passed.
        unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const _ as *const c_void,
                std::mem::size_of_val(&pref) as u32,
            )
        }
        .map_err(|e| e.message().to_string())
    }

    pub fn backdrop(hwnd: HWND) -> Result<u32, String> {
        get_u32(hwnd, DWMWA_SYSTEMBACKDROP_TYPE)
    }

    pub fn corners(hwnd: HWND) -> Option<u32> {
        get_u32(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE).ok()
    }
}

/// Asks Windows 11 to round the corners of Helm's undecorated window, as it
/// does for windows with a title bar (maximized windows stay square).
#[cfg(windows)]
pub fn round_corners(window: &tauri::WebviewWindow) -> Result<(), String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    imp::round_corners(hwnd)
}

#[cfg(not(windows))]
pub fn round_corners(_window: &tauri::WebviewWindow) -> Result<(), String> {
    Ok(())
}

/// The backdrop and corners Windows reports for the window right now.
#[cfg(windows)]
pub fn state(window: &tauri::WebviewWindow) -> Result<FrameState, String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    Ok(FrameState {
        backdrop: backdrop_name(imp::backdrop(hwnd)?),
        corners: imp::corners(hwnd).map(corners_name),
    })
}

#[cfg(not(windows))]
pub fn state(_window: &tauri::WebviewWindow) -> Result<FrameState, String> {
    Ok(FrameState {
        backdrop: "unsupported".into(),
        corners: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backdrop_values_have_names() {
        assert_eq!(backdrop_name(2), "mica");
        assert_eq!(backdrop_name(1), "none");
        assert_eq!(backdrop_name(0), "auto");
        assert_eq!(backdrop_name(3), "acrylic");
        assert_eq!(backdrop_name(4), "tabbed");
        assert_eq!(backdrop_name(9), "unknown(9)");
    }

    #[test]
    fn corner_values_have_names() {
        assert_eq!(corners_name(2), "round");
        assert_eq!(corners_name(0), "default");
        assert_eq!(corners_name(1), "square");
        assert_eq!(corners_name(3), "small");
        assert_eq!(corners_name(7), "unknown(7)");
    }

    #[test]
    fn frame_state_serializes_with_plain_field_names() {
        let s = FrameState {
            backdrop: "mica".into(),
            corners: Some("round".into()),
        };
        assert_eq!(
            serde_json::to_value(&s).unwrap(),
            serde_json::json!({"backdrop": "mica", "corners": "round"})
        );
    }
}
