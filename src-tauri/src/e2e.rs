//! Sandbox mode for the end-to-end tests (`e2e/`).
//!
//! With `NOVA_E2E=1`, Nova works on a throwaway folder instead of the user's:
//!
//! - the sidebar root is `NOVA_E2E_ROOT` (the page asks with `nova_e2e`);
//! - Nova's own data goes to `NOVA_E2E_ROOT\.nova-e2e\`: logs in `logs\`, the
//!   WebView2 profile (localStorage, cache) in `webview\`, and the settings file
//!   (when `settings.rs` arrives) directly in it, through [`app_data_dir`];
//! - nothing is read from or written to `%LOCALAPPDATA%\Helm` or the normal
//!   WebView2 profile, so tests never see or change the user's settings;
//! - Nova never relaunches itself elevated: any relaunch code must check
//!   [`active`] first.
//!
//! Without `NOVA_E2E=1` nothing here changes Nova's behavior.
//!
//! A debug build outside sandbox mode (`cargo tauri dev`) keeps its own data
//! too: `%LOCALAPPDATA%\Helm-dev` (settings, logs, agents, wake files) with its
//! WebView2 profile in `webview\`, so a dev window never shares a profile or a
//! WebView2 browser process with the installed Nova. The first dev start copies
//! the installed Nova's settings, window place, wake files and localStorage
//! once ([`prepare`]), so it opens on the user's projects.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, HCBT_ACTIVATE, SetWindowsHookExW, WH_CBT,
};

use crate::logging;

/// Turns sandbox mode on when set to `1`.
pub const ENV_FLAG: &str = "NOVA_E2E";
/// The sandbox folder.
pub const ENV_ROOT: &str = "NOVA_E2E_ROOT";
/// WebView2 reads its profile folder from this variable before the app's own choice.
pub const ENV_WEBVIEW_DATA: &str = "WEBVIEW2_USER_DATA_FOLDER";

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
    /// Nova's own data in sandbox mode: `<root>\.nova-e2e`.
    pub fn data_dir(&self) -> PathBuf {
        self.root.join(".nova-e2e")
    }
    pub fn logs_dir(&self) -> PathBuf {
        self.data_dir().join("logs")
    }
    pub fn webview_dir(&self) -> PathBuf {
        self.data_dir().join("webview")
    }
    /// Nova AI's memory vault in sandbox mode, never the user's Documents.
    pub fn memory_dir(&self) -> PathBuf {
        self.data_dir().join("memory")
    }
}

/// Sandbox mode from the two variables. A missing root falls back to
/// `<temp>\nova-e2e`, so a test can never land on the user's folders;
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
        .map_or_else(|| temp.join("nova-e2e"), PathBuf::from);
    let root = if root.is_absolute() {
        root
    } else {
        cwd.join(root)
    };
    Some(Sandbox { root })
}

static SANDBOX: OnceLock<Option<Sandbox>> = OnceLock::new();

/// The sandbox, when Nova runs in sandbox mode.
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
pub const ENV_ADMIN_DECLINED: &str = "NOVA_E2E_ADMIN_DECLINED";

/// Tests only: the Claude Code folder the Claude popover reads (sessions in
/// `<it>\projects`). Honored in sandbox mode alone; without it the sandbox uses
/// `<sandbox>\.claude`, never the user's.
pub const ENV_CLAUDE_HOME: &str = "NOVA_E2E_CLAUDE_HOME";

/// True in sandbox mode.
pub fn active() -> bool {
    sandbox().is_some()
}

/// Tests only: `1` lets the wake word listener run without its model files, a loud
/// `nova_wake_feed` standing in for the phrase (`nova_wake::LevelScorer`). Honored in sandbox
/// mode alone.
pub const ENV_WAKE: &str = "NOVA_E2E_WAKE";

/// True when the tests ask for the stand-in wake word (sandbox mode only).
pub fn fake_wake() -> bool {
    active() && std::env::var_os(ENV_WAKE).is_some_and(|v| v == "1")
}

/// Tests only: the folder the wake word's fake download copies the model files from (sandbox
/// mode never touches the network). Set but empty, or naming no folder, the download fails as
/// offline. Set at all, the files count as missing until fetched, also with `NOVA_E2E_WAKE=1`.
/// Honored in sandbox mode alone.
pub const ENV_WAKE_SRC: &str = "NOVA_E2E_WAKE_SRC";

/// Tests only: a pause in milliseconds after every 64 KB the fake download copies, so a test
/// can catch it half way. Honored in sandbox mode alone.
pub const ENV_WAKE_SLOW: &str = "NOVA_E2E_WAKE_SLOW";

/// True when the tests named a folder for the wake word's fake download (sandbox mode only),
/// even an empty name.
pub fn wake_src_set() -> bool {
    active() && std::env::var_os(ENV_WAKE_SRC).is_some()
}

/// The folder the fake download copies from (sandbox mode only).
pub fn wake_src() -> Option<PathBuf> {
    if !active() {
        return None;
    }
    std::env::var_os(ENV_WAKE_SRC).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// The fake download's pause after every piece (sandbox mode only; at most 2 s).
pub fn wake_slow() -> std::time::Duration {
    let ms = if active() { std::env::var(ENV_WAKE_SLOW).ok().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0) } else { 0 };
    std::time::Duration::from_millis(ms.min(2000))
}

/// The data folder. It keeps the name the app had before (Helm), so the user's settings and memory carry over.
const DATA_FOLDER: &str = "Helm";
/// The data folder of a debug build outside sandbox mode.
const DEV_FOLDER: &str = "Helm-dev";

/// `%LOCALAPPDATA%\Helm` (`Helm-dev` for a debug build; temp folder if
/// LOCALAPPDATA is not set), or the sandbox's data folder.
fn data_dir_for(sandbox: Option<&Sandbox>, local_app_data: Option<&OsStr>, debug: bool) -> PathBuf {
    match sandbox {
        Some(s) => s.data_dir(),
        None => local_app_data
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join(if debug { DEV_FOLDER } else { DATA_FOLDER }),
    }
}

/// Where Nova keeps its own files (settings file, logs folder). The one place
/// that decides between the user's folder, the dev folder and the sandbox;
/// `settings.rs` stores its file here.
pub fn app_data_dir() -> PathBuf {
    data_dir_for(
        sandbox(),
        std::env::var_os("LOCALAPPDATA").as_deref(),
        cfg!(debug_assertions),
    )
}

/// Nova AI's memory vault in sandbox mode (`<sandbox>\.nova-e2e\memory`); `None` outside it.
pub fn memory_dir() -> Option<PathBuf> {
    sandbox().map(Sandbox::memory_dir)
}

/// True when the tests ask to play a declined UAC prompt (sandbox mode only).
pub fn simulate_admin_declined() -> bool {
    active() && std::env::var_os(ENV_ADMIN_DECLINED).is_some_and(|v| v == "1")
}

/// The log folder: `%LOCALAPPDATA%\Helm\logs` (`Helm-dev\logs` for a debug
/// build), or the sandbox's.
pub fn logs_dir() -> PathBuf {
    match sandbox() {
        Some(s) => s.logs_dir(),
        None if cfg!(debug_assertions) => app_data_dir().join("logs"),
        None => logging::default_dir(),
    }
}

/// Gets the process ready for sandbox mode, if it is on: creates the data
/// folder and points WebView2 at a profile inside it. Returns the sandbox.
///
/// # Safety
/// Sets a process environment variable, so it must run before any other
/// thread starts (first thing in `run`).
pub unsafe fn prepare() -> Option<&'static Sandbox> {
    let Some(sb) = sandbox() else {
        if cfg!(debug_assertions) {
            // SAFETY: passed on from the caller.
            unsafe { prepare_dev() };
        }
        return None;
    };
    // A failure shows up as a missing log folder; the logger reports it.
    let _ = std::fs::create_dir_all(sb.webview_dir());
    // SAFETY: the caller guarantees no other thread runs yet.
    unsafe { std::env::set_var(ENV_WEBVIEW_DATA, sb.webview_dir()) };
    Some(sb)
}

/// What the first dev start copied from the installed Nova, for the log
/// (written before the log starts, so it is logged later by [`log_dev_seed`]).
static DEV_SEED: OnceLock<SeedCount> = OnceLock::new();

/// Files the dev seed copied, and the ones it could not.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct SeedCount {
    pub copied: usize,
    pub failed: usize,
}

/// A debug build outside sandbox mode: its own WebView2 profile under
/// `Helm-dev`, unless `WEBVIEW2_USER_DATA_FOLDER` already names one. The
/// first start copies the installed Nova's state.
///
/// # Safety
/// Sets a process environment variable: no other thread may run yet.
unsafe fn prepare_dev() {
    let dev = app_data_dir();
    let first = !dev.exists();
    let webview = dev.join("webview");
    if std::env::var_os(ENV_WEBVIEW_DATA).is_some_and(|v| !v.is_empty()) {
        return;
    }
    let _ = std::fs::create_dir_all(&webview);
    // SAFETY: the caller guarantees no other thread runs yet.
    unsafe { std::env::set_var(ENV_WEBVIEW_DATA, &webview) };
    if let (true, Some(lad)) = (first, std::env::var_os("LOCALAPPDATA")) {
        let lad = PathBuf::from(lad);
        let _ = DEV_SEED.set(seed_dev(&lad.join(DATA_FOLDER), &lad.join("com.helm.app"), &dev));
    }
}

/// Copies the installed Nova's state into a new dev folder: the settings file,
/// the window place, the wake model files and the WebView2 profile's
/// localStorage (the page's settings and projects). Best effort: a file that
/// cannot be copied (the installed Nova holds it) is counted and skipped.
fn seed_dev(installed: &Path, installed_webview: &Path, dev: &Path) -> SeedCount {
    let mut n = SeedCount::default();
    let mut copy = |from: &Path, to: &Path| {
        if !from.is_file() {
            return;
        }
        let ok = to.parent().is_some_and(|p| std::fs::create_dir_all(p).is_ok())
            && std::fs::copy(from, to).is_ok();
        if ok { n.copied += 1 } else { n.failed += 1 }
    };
    for f in ["settings.json", "window.json"] {
        copy(&installed.join(f), &dev.join(f));
    }
    // Top-level files only: `wake\heard` holds recordings, never copied.
    for (from, to, skip) in [
        (installed.join("wake"), dev.join("wake"), &[][..]),
        (
            installed_webview.join(r"EBWebView\Default\Local Storage\leveldb"),
            dev.join(r"webview\EBWebView\Default\Local Storage\leveldb"),
            // leveldb's lock belongs to the running Nova
            &["LOCK"][..],
        ),
    ] {
        let Ok(rd) = std::fs::read_dir(&from) else { continue };
        for e in rd.flatten() {
            let name = e.file_name();
            if skip.iter().any(|s| name == OsStr::new(s)) {
                continue;
            }
            copy(&e.path(), &to.join(&name));
        }
    }
    n
}

/// Logs what the first dev start copied (counts only), once the log is up.
pub fn log_dev_seed() {
    if let Some(n) = DEV_SEED.get() {
        tracing::info!(
            area = "app",
            copied = n.copied,
            failed = n.failed,
            "dev data folder made from the installed Nova"
        );
    }
}

/// Nova's own folders, which the file watcher must never report: Nova's data
/// folder (settings and logs) and the WebView2 profile, which is
/// `WEBVIEW2_USER_DATA_FOLDER` when set (always in sandbox mode), otherwise
/// Tauri's default `%LOCALAPPDATA%\<identifier>`. Both sit under a
/// git-tracked home folder for some users, and Nova writes to them all the time.
fn own_dirs_for(
    sandbox: Option<&Sandbox>,
    local_app_data: Option<&OsStr>,
    webview_env: Option<&OsStr>,
    identifier: &str,
    debug: bool,
) -> Vec<PathBuf> {
    let mut dirs = vec![data_dir_for(sandbox, local_app_data, debug)];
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

/// Nova's own folders for this process (see `own_dirs_for`), plus the folder
/// the log is actually written to.
pub fn own_dirs(identifier: &str) -> Vec<PathBuf> {
    let mut dirs = own_dirs_for(
        sandbox(),
        std::env::var_os("LOCALAPPDATA").as_deref(),
        std::env::var_os(ENV_WEBVIEW_DATA).as_deref(),
        identifier,
        cfg!(debug_assertions),
    );
    dirs.push(logs_dir());
    dirs.extend(logging::dir());
    dirs
}

// ---- the screen the test window opens on ---------------------------------------

/// Tests only: the screen Nova's window opens on in sandbox mode, as a display
/// device name (`\\.\DISPLAY1`) or a 0-based index counted from the left.
pub const ENV_SCREEN: &str = "NOVA_E2E_SCREEN";
/// The smallest work area a test window may open on; smaller screens (such as
/// a status display inside the case) are never used.
const MIN_SCREEN: (u32, u32) = (1280, 800);

/// A rectangle in physical pixels: x, y, width, height.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// One monitor, as the picker sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Screen {
    pub name: String,
    pub primary: bool,
    pub bounds: Rect,
    /// The bounds minus the taskbar.
    pub work: Rect,
}

impl Screen {
    fn big_enough(&self) -> bool {
        self.work.w >= MIN_SCREEN.0 && self.work.h >= MIN_SCREEN.1
    }
    fn area(&self) -> u64 {
        u64::from(self.work.w) * u64::from(self.work.h)
    }
}

/// Picks the screen for the test window: the one `choice` names (a device
/// name, or a 0-based index from the left) if it is big enough; otherwise the
/// largest non-primary screen whose work area is at least 1280 x 800;
/// otherwise the primary screen. Returns its index in `screens` and why it
/// was picked. `e2e/fixtures/screen.ts` has the same rule for the tests.
pub fn pick_screen(screens: &[Screen], choice: Option<&str>) -> Option<(usize, &'static str)> {
    // Left to right (then top to bottom), so an index means the same on every run.
    let mut order: Vec<usize> = (0..screens.len()).collect();
    order.sort_by_key(|&i| (screens[i].bounds.x, screens[i].bounds.y));
    if let Some(c) = choice.map(str::trim).filter(|c| !c.is_empty()) {
        let named = screens
            .iter()
            .position(|s| s.name.eq_ignore_ascii_case(c))
            .or_else(|| c.parse::<usize>().ok().and_then(|n| order.get(n).copied()));
        match named {
            Some(i) if screens[i].big_enough() => return Some((i, "NOVA_E2E_SCREEN")),
            Some(_) => tracing::warn!(
                area = "window",
                "{ENV_SCREEN} names a screen smaller than 1280x800; not used"
            ),
            None => tracing::warn!(area = "window", "{ENV_SCREEN} matches no screen; not used"),
        }
    }
    let largest = order
        .iter()
        .copied()
        .filter(|&i| !screens[i].primary && screens[i].big_enough())
        .fold(None, |best: Option<usize>, i| match best {
            Some(b) if screens[b].area() >= screens[i].area() => Some(b),
            _ => Some(i),
        });
    if let Some(i) = largest {
        return Some((i, "largest other screen"));
    }
    screens
        .iter()
        .position(|s| s.primary)
        .or(order.first().copied())
        .map(|i| (i, "primary screen"))
}

/// Where a window of `want` physical pixels goes on `work`: its size clamped
/// to the work area, centered in it.
pub fn center_in(work: Rect, want: (u32, u32)) -> Rect {
    let w = want.0.min(work.w);
    let h = want.1.min(work.h);
    Rect {
        x: work.x + ((work.w - w) / 2) as i32,
        y: work.y + ((work.h - h) / 2) as i32,
        w,
        h,
    }
}

fn rect_text(r: Rect) -> String {
    format!("{},{} {}x{}", r.x, r.y, r.w, r.h)
}

/// The hook of [`never_take_focus`]: a nonzero answer to `HCBT_ACTIVATE` keeps
/// Windows from activating the window.
unsafe extern "system" fn refuse_activation(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if code == HCBT_ACTIVATE as i32 {
        return LRESULT(1);
    }
    // SAFETY: passes the hook's own arguments on.
    unsafe { CallNextHookEx(None, code, wp, lp) }
}

/// Sandbox mode only, on the main thread: no window of this thread is ever
/// activated, so what the user types while tests run never lands in a test
/// window. `WS_EX_NOACTIVATE` (Tauri's `focusable: false`) is not enough: a
/// window with it is still activated when the program itself shows or restores
/// it. The window shows, minimizes and takes the mouse as usual, and the page
/// has Playwright's emulated focus. The hook ends with the thread.
fn never_take_focus() {
    // SAFETY: a hook for this thread only, with a procedure in this program.
    let hook =
        unsafe { SetWindowsHookExW(WH_CBT, Some(refuse_activation), None, GetCurrentThreadId()) };
    match hook {
        Ok(_) => tracing::info!(area = "window", "test window takes no focus"),
        Err(e) => tracing::warn!(
            area = "window",
            reason = e.to_string().as_str(),
            "the test window may take the focus"
        ),
    }
}

/// Sandbox mode only: moves the (still hidden) main window to the test screen
/// (see [`pick_screen`]), centered at its configured size, then shows it, so
/// it never appears on the primary screen first, and never with the focus
/// ([`never_take_focus`]). `logical` is the configured size in logical pixels.
/// The window is shown even when placing it fails.
pub fn place_window<R: tauri::Runtime>(win: &tauri::WebviewWindow<R>, logical: (f64, f64)) {
    use tauri::{PhysicalPosition, PhysicalSize};
    never_take_focus();
    let _ = logging::timed("window", "place on the test screen", || {
        let monitors = win.available_monitors().map_err(|e| e.to_string())?;
        let primary = win
            .primary_monitor()
            .ok()
            .flatten()
            .and_then(|m| m.name().cloned());
        let screens: Vec<Screen> = monitors
            .iter()
            .map(|m| {
                let name = m.name().cloned().unwrap_or_default();
                let (p, s, wa) = (m.position(), m.size(), m.work_area());
                Screen {
                    primary: primary.as_deref() == Some(name.as_str())
                        || (primary.is_none() && p.x == 0 && p.y == 0),
                    name,
                    bounds: Rect {
                        x: p.x,
                        y: p.y,
                        w: s.width,
                        h: s.height,
                    },
                    work: Rect {
                        x: wa.position.x,
                        y: wa.position.y,
                        w: wa.size.width,
                        h: wa.size.height,
                    },
                }
            })
            .collect();
        let choice = std::env::var(ENV_SCREEN).ok();
        let (i, why) = pick_screen(&screens, choice.as_deref()).ok_or("no screens")?;
        let (screen, scale) = (&screens[i], monitors[i].scale_factor());
        let want = (
            (logical.0 * scale).round() as u32,
            (logical.1 * scale).round() as u32,
        );
        let target = center_in(screen.work, want);
        // Move first: crossing to a screen with another scale makes Windows
        // rescale the window, so the size is set on the new screen and the
        // position set again from the size the window really has.
        let pos = PhysicalPosition::new(target.x, target.y);
        win.set_position(pos).map_err(|e| e.to_string())?;
        win.set_size(PhysicalSize::new(target.w, target.h))
            .map_err(|e| e.to_string())?;
        let size = win.outer_size().map_err(|e| e.to_string())?;
        let at = center_in(screen.work, (size.width, size.height));
        win.set_position(PhysicalPosition::new(at.x, at.y))
            .map_err(|e| e.to_string())?;
        let got = win.outer_position().map_err(|e| e.to_string())?;
        tracing::info!(
            area = "window",
            screen = screen.name.as_str(),
            bounds = rect_text(screen.bounds).as_str(),
            work = rect_text(screen.work).as_str(),
            scale = scale,
            why = why,
            window = rect_text(Rect {
                x: got.x,
                y: got.y,
                w: size.width,
                h: size.height
            })
            .as_str(),
            "test window placed"
        );
        Ok(())
    });
    if let Err(e) = win.show() {
        tracing::error!(
            area = "window",
            reason = e.to_string().as_str(),
            "show failed"
        );
    }
}

/// What `nova_e2e` tells the page.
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
    fn own_dirs_cover_nova_data_and_the_webview_profile() {
        let lad = Some(OsStr::new(r"C:\Users\me\AppData\Local"));
        assert_eq!(
            own_dirs_for(None, lad, None, "com.helm.app", false),
            vec![
                PathBuf::from(r"C:\Users\me\AppData\Local\Helm"),
                PathBuf::from(r"C:\Users\me\AppData\Local\com.helm.app"),
            ]
        );
        let dev_wv = OsStr::new(r"C:\Users\me\AppData\Local\Helm-dev\webview");
        assert_eq!(
            own_dirs_for(None, lad, Some(dev_wv), "com.helm.app", true),
            vec![
                PathBuf::from(r"C:\Users\me\AppData\Local\Helm-dev"),
                PathBuf::from(r"C:\Users\me\AppData\Local\Helm-dev\webview"),
            ]
        );
        let sb = vars(Some("1"), Some(r"C:\sb")).unwrap();
        let wv = sb.webview_dir();
        assert_eq!(
            own_dirs_for(Some(&sb), lad, Some(wv.as_os_str()), "com.helm.app", true),
            vec![
                PathBuf::from(r"C:\sb\.nova-e2e"),
                PathBuf::from(r"C:\sb\.nova-e2e\logs"),
                PathBuf::from(r"C:\sb\.nova-e2e\webview"),
                PathBuf::from(r"C:\sb\.nova-e2e\webview"),
            ]
        );
    }

    #[test]
    fn dev_seed_copies_state_but_not_locks_or_recordings() {
        let tmp = tempfile::tempdir().unwrap();
        let (inst, wv, dev) = (tmp.path().join("Helm"), tmp.path().join("com.helm.app"), tmp.path().join("Helm-dev"));
        let ls = wv.join(r"EBWebView\Default\Local Storage\leveldb");
        for d in [inst.join(r"wake\heard"), ls.clone()] {
            std::fs::create_dir_all(d).unwrap();
        }
        for f in [inst.join("settings.json"), inst.join(r"wake\a.onnx"), inst.join(r"wake\heard\x.wav"), ls.join("000003.log"), ls.join("LOCK")] {
            std::fs::write(f, "x").unwrap();
        }
        let n = seed_dev(&inst, &wv, &dev);
        assert_eq!(n, SeedCount { copied: 3, failed: 0 });
        assert!(dev.join("settings.json").is_file());
        assert!(dev.join(r"wake\a.onnx").is_file());
        assert!(!dev.join(r"wake\heard").exists());
        let dls = dev.join(r"webview\EBWebView\Default\Local Storage\leveldb");
        assert!(dls.join("000003.log").is_file());
        assert!(!dls.join("LOCK").exists());
        assert!(!dev.join("window.json").exists());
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
        assert_eq!(sb.data_dir(), Path::new(r"C:\sb\.nova-e2e"));
        assert_eq!(sb.logs_dir(), Path::new(r"C:\sb\.nova-e2e\logs"));
        assert_eq!(sb.webview_dir(), Path::new(r"C:\sb\.nova-e2e\webview"));
        assert_eq!(sb.memory_dir(), Path::new(r"C:\sb\.nova-e2e\memory"));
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
            Path::new(r"C:\tmp\nova-e2e")
        );
        assert_eq!(
            vars(Some("1"), Some("")).unwrap().root(),
            Path::new(r"C:\tmp\nova-e2e")
        );
    }

    #[test]
    fn data_folder_is_the_sandbox_or_local_app_data() {
        let sb = vars(Some("1"), Some(r"C:\sb")).unwrap();
        let lad = Some(OsStr::new(r"C:\Users\u\AppData\Local"));
        assert_eq!(data_dir_for(Some(&sb), lad, true), Path::new(r"C:\sb\.nova-e2e"));
        assert_eq!(
            data_dir_for(None, lad, false),
            Path::new(r"C:\Users\u\AppData\Local\Helm")
        );
        assert_eq!(
            data_dir_for(None, lad, true),
            Path::new(r"C:\Users\u\AppData\Local\Helm-dev")
        );
    }

    fn screen(name: &str, primary: bool, x: i32, w: u32, h: u32) -> Screen {
        let bounds = Rect { x, y: 0, w, h };
        Screen {
            name: name.into(),
            primary,
            bounds,
            work: Rect {
                h: h.saturating_sub(48),
                ..bounds
            },
        }
    }

    /// The development PC: primary in the middle, a same-size screen on the
    /// left and a 1920x480 status display inside the case on the right.
    fn three() -> Vec<Screen> {
        vec![
            screen(r"\\.\DISPLAY2", true, 0, 2560, 1440),
            screen(r"\\.\DISPLAY1", false, -2560, 2560, 1440),
            screen(r"\\.\DISPLAY26", false, 2560, 1920, 480),
        ]
    }

    #[test]
    fn picks_the_largest_other_screen_never_a_small_one() {
        assert_eq!(
            pick_screen(&three(), None),
            Some((1, "largest other screen"))
        );
        let mut s = three();
        s.push(screen(r"\\.\DISPLAY3", false, 4480, 3840, 2160));
        assert_eq!(pick_screen(&s, None), Some((3, "largest other screen")));
    }

    #[test]
    fn falls_back_to_the_primary_screen() {
        let only = vec![screen(r"\\.\DISPLAY1", true, 0, 1920, 1080)];
        assert_eq!(pick_screen(&only, None), Some((0, "primary screen")));
        let mut s = three();
        s.remove(1);
        assert_eq!(pick_screen(&s, None), Some((0, "primary screen")));
        assert_eq!(pick_screen(&[], None), None);
    }

    #[test]
    fn the_variable_names_a_screen_by_name_or_index_from_the_left() {
        let s = three();
        assert_eq!(
            pick_screen(&s, Some(r"\\.\display2")),
            Some((0, "NOVA_E2E_SCREEN"))
        );
        assert_eq!(pick_screen(&s, Some("0")), Some((1, "NOVA_E2E_SCREEN")));
        assert_eq!(pick_screen(&s, Some("1")), Some((0, "NOVA_E2E_SCREEN")));
        // the status display and unknown names are ignored: the normal rule applies
        assert_eq!(
            pick_screen(&s, Some("2")),
            Some((1, "largest other screen"))
        );
        assert_eq!(
            pick_screen(&s, Some(r"\\.\DISPLAY26")),
            Some((1, "largest other screen"))
        );
        assert_eq!(
            pick_screen(&s, Some("nope")),
            Some((1, "largest other screen"))
        );
        assert_eq!(
            pick_screen(&s, Some(" ")),
            Some((1, "largest other screen"))
        );
    }

    #[test]
    fn centers_in_the_work_area_and_clamps_the_size() {
        let work = Rect {
            x: -2560,
            y: 0,
            w: 2560,
            h: 1392,
        };
        assert_eq!(
            center_in(work, (1280, 820)),
            Rect {
                x: -1920,
                y: 286,
                w: 1280,
                h: 820
            }
        );
        assert_eq!(center_in(work, (3000, 2000)), work);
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
