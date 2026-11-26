//! Sandbox mode for the end-to-end tests (`e2e/`).
//!
//! With `HELM_E2E=1`, Helm works on a throwaway folder instead of the user's:
//!
//! - the sidebar root is `HELM_E2E_ROOT` (the page asks with `helm_e2e`);
//! - Helm's own data goes to `HELM_E2E_ROOT\.helm-e2e\`: logs in `logs\`, the
//!   WebView2 profile (localStorage, cache) in `webview\`, and the settings file
//!   (when `settings.rs` arrives) directly in it, through [`app_data_dir`];
//! - nothing is read from or written to `%LOCALAPPDATA%\Helm` or the normal
//!   WebView2 profile, so tests never see or change the user's settings;
//! - Helm never relaunches itself elevated: any relaunch code must check
//!   [`active`] first.
//!
//! Without `HELM_E2E=1` nothing here changes Helm's behavior.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;

use crate::logging;

/// Turns sandbox mode on when set to `1`.
pub const ENV_FLAG: &str = "HELM_E2E";
/// The sandbox folder.
pub const ENV_ROOT: &str = "HELM_E2E_ROOT";
/// WebView2 reads its profile folder from this variable before the app's own choice.
const ENV_WEBVIEW_DATA: &str = "WEBVIEW2_USER_DATA_FOLDER";

/// The sandbox of a test run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sandbox {
    root: PathBuf,
}

impl Sandbox {
    /// The folder the sidebar starts on.
    pub fn root(&self) -> &Path {
        &self.root
    }
    /// Helm's own data in sandbox mode: `<root>\.helm-e2e`.
    pub fn data_dir(&self) -> PathBuf {
        self.root.join(".helm-e2e")
    }
    pub fn logs_dir(&self) -> PathBuf {
        self.data_dir().join("logs")
    }
    pub fn webview_dir(&self) -> PathBuf {
        self.data_dir().join("webview")
    }
}

/// Sandbox mode from the two variables. A missing root falls back to
/// `<temp>\helm-e2e`, so a test can never land on the user's folders;
/// a relative root is taken from `cwd`.
fn from_vars(
    flag: Option<&OsStr>,
    root: Option<&OsStr>,
    cwd: &Path,
    temp: &Path,
) -> Option<Sandbox> {
    if flag? != "1" {
        return None;
    }
    let root = root
        .filter(|r| !r.is_empty())
        .map_or_else(|| temp.join("helm-e2e"), PathBuf::from);
    let root = if root.is_absolute() {
        root
    } else {
        cwd.join(root)
    };
    Some(Sandbox { root })
}

static SANDBOX: OnceLock<Option<Sandbox>> = OnceLock::new();

/// The sandbox, when Helm runs in sandbox mode.
pub fn sandbox() -> Option<&'static Sandbox> {
    SANDBOX
        .get_or_init(|| {
            let cwd = std::env::current_dir().unwrap_or_else(|_| std::env::temp_dir());
            from_vars(
                std::env::var_os(ENV_FLAG).as_deref(),
                std::env::var_os(ENV_ROOT).as_deref(),
                &cwd,
                &std::env::temp_dir(),
            )
        })
        .as_ref()
}

/// Tests only: `1` plays a declined UAC prompt at launch, so the page shows
/// "Running without admin". Honored in sandbox mode alone.
pub const ENV_ADMIN_DECLINED: &str = "HELM_E2E_ADMIN_DECLINED";

/// True in sandbox mode.
pub fn active() -> bool {
    sandbox().is_some()
}

/// `%LOCALAPPDATA%\Helm` (temp folder if LOCALAPPDATA is not set), or the
/// sandbox's data folder.
fn data_dir_for(sandbox: Option<&Sandbox>, local_app_data: Option<&OsStr>) -> PathBuf {
    match sandbox {
        Some(s) => s.data_dir(),
        None => local_app_data
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("Helm"),
    }
}

/// Where Helm keeps its own files (settings file, logs folder). The one place
/// that decides between the user's folder and the sandbox; `settings.rs`
/// stores its file here.
pub fn app_data_dir() -> PathBuf {
    data_dir_for(sandbox(), std::env::var_os("LOCALAPPDATA").as_deref())
}

/// True when the tests ask to play a declined UAC prompt (sandbox mode only).
pub fn simulate_admin_declined() -> bool {
    active() && std::env::var_os(ENV_ADMIN_DECLINED).is_some_and(|v| v == "1")
}

/// The log folder: `%LOCALAPPDATA%\Helm\logs`, or the sandbox's.
pub fn logs_dir() -> PathBuf {
    sandbox().map_or_else(logging::default_dir, Sandbox::logs_dir)
}

/// Gets the process ready for sandbox mode, if it is on: creates the data
/// folder and points WebView2 at a profile inside it. Returns the sandbox.
///
/// # Safety
/// Sets a process environment variable, so it must run before any other
/// thread starts (first thing in `run`).
pub unsafe fn prepare() -> Option<&'static Sandbox> {
    let sb = sandbox()?;
    // A failure shows up as a missing log folder; the logger reports it.
    let _ = std::fs::create_dir_all(sb.webview_dir());
    // SAFETY: the caller guarantees no other thread runs yet.
    unsafe { std::env::set_var(ENV_WEBVIEW_DATA, sb.webview_dir()) };
    Some(sb)
}

/// Helm's own folders, which the file watcher must never report: Helm's data
/// folder (settings and logs) and the WebView2 profile, which is
/// `WEBVIEW2_USER_DATA_FOLDER` when set (always in sandbox mode), otherwise
/// Tauri's default `%LOCALAPPDATA%\<identifier>`. Both sit under a
/// git-tracked home folder for some users, and Helm writes to them all the time.
fn own_dirs_for(
    sandbox: Option<&Sandbox>,
    local_app_data: Option<&OsStr>,
    webview_env: Option<&OsStr>,
    identifier: &str,
) -> Vec<PathBuf> {
    let mut dirs = vec![data_dir_for(sandbox, local_app_data)];
    if let Some(s) = sandbox {
        dirs.push(s.logs_dir());
        dirs.push(s.webview_dir());
    }
    match webview_env.filter(|v| !v.is_empty()) {
        Some(v) => dirs.push(PathBuf::from(v)),
        None => dirs.push(
            local_app_data
                .map(PathBuf::from)
                .unwrap_or_else(std::env::temp_dir)
                .join(identifier),
        ),
    }
    dirs
}

/// Helm's own folders for this process (see `own_dirs_for`), plus the folder
/// the log is actually written to.
pub fn own_dirs(identifier: &str) -> Vec<PathBuf> {
    let mut dirs = own_dirs_for(
        sandbox(),
        std::env::var_os("LOCALAPPDATA").as_deref(),
        std::env::var_os(ENV_WEBVIEW_DATA).as_deref(),
        identifier,
    );
    dirs.push(logs_dir());
    dirs.extend(logging::dir());
    dirs
}

/// What `helm_e2e` tells the page.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct E2eInfo {
    pub root: String,
}

/// Sandbox info for the page, `None` outside sandbox mode.
pub fn info() -> Option<E2eInfo> {
    sandbox().map(|s| E2eInfo {
        root: s.root().to_string_lossy().into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars(flag: Option<&str>, root: Option<&str>) -> Option<Sandbox> {
        from_vars(
            flag.map(OsStr::new),
            root.map(OsStr::new),
            Path::new(r"C:\work"),
            Path::new(r"C:\tmp"),
        )
    }

    #[test]
    fn own_dirs_cover_helm_data_and_the_webview_profile() {
        let lad = Some(OsStr::new(r"C:\Users\me\AppData\Local"));
        assert_eq!(
            own_dirs_for(None, lad, None, "com.helm.app"),
            vec![
                PathBuf::from(r"C:\Users\me\AppData\Local\Helm"),
                PathBuf::from(r"C:\Users\me\AppData\Local\com.helm.app"),
            ]
        );
        let sb = vars(Some("1"), Some(r"C:\sb")).unwrap();
        let wv = sb.webview_dir();
        assert_eq!(
            own_dirs_for(Some(&sb), lad, Some(wv.as_os_str()), "com.helm.app"),
            vec![
                PathBuf::from(r"C:\sb\.helm-e2e"),
                PathBuf::from(r"C:\sb\.helm-e2e\logs"),
                PathBuf::from(r"C:\sb\.helm-e2e\webview"),
                PathBuf::from(r"C:\sb\.helm-e2e\webview"),
            ]
        );
    }

    #[test]
    fn off_unless_the_flag_is_1() {
        assert_eq!(vars(None, Some(r"C:\sb")), None);
        assert_eq!(vars(Some("0"), Some(r"C:\sb")), None);
        assert_eq!(vars(Some("true"), Some(r"C:\sb")), None);
        assert_eq!(vars(Some(""), Some(r"C:\sb")), None);
    }

    #[test]
    fn uses_the_given_root() {
        let sb = vars(Some("1"), Some(r"C:\sb")).unwrap();
        assert_eq!(sb.root(), Path::new(r"C:\sb"));
        assert_eq!(sb.data_dir(), Path::new(r"C:\sb\.helm-e2e"));
        assert_eq!(sb.logs_dir(), Path::new(r"C:\sb\.helm-e2e\logs"));
        assert_eq!(sb.webview_dir(), Path::new(r"C:\sb\.helm-e2e\webview"));
    }

    #[test]
    fn relative_root_is_taken_from_the_current_folder() {
        let sb = vars(Some("1"), Some("sb")).unwrap();
        assert_eq!(sb.root(), Path::new(r"C:\work\sb"));
    }

    #[test]
    fn missing_root_falls_back_to_temp_never_the_user_folders() {
        assert_eq!(
            vars(Some("1"), None).unwrap().root(),
            Path::new(r"C:\tmp\helm-e2e")
        );
        assert_eq!(
            vars(Some("1"), Some("")).unwrap().root(),
            Path::new(r"C:\tmp\helm-e2e")
        );
    }

    #[test]
    fn data_folder_is_the_sandbox_or_local_app_data() {
        let sb = vars(Some("1"), Some(r"C:\sb")).unwrap();
        let lad = Some(OsStr::new(r"C:\Users\u\AppData\Local"));
        assert_eq!(data_dir_for(Some(&sb), lad), Path::new(r"C:\sb\.helm-e2e"));
        assert_eq!(
            data_dir_for(None, lad),
            Path::new(r"C:\Users\u\AppData\Local\Helm")
        );
    }

    #[test]
    fn info_serializes_as_root() {
        let json = serde_json::to_string(&E2eInfo {
            root: r"C:\sb".into(),
        })
        .unwrap();
        assert_eq!(json, r#"{"root":"C:\\sb"}"#);
    }
}
