//! Start as administrator: the one admin switch of the Helm app.
//!
//! At launch, before any window opens, `startup` reads the setting and, when
//! it is on and Helm is not elevated, starts Helm again through UAC (the
//! "runas" verb) and tells the caller to exit. A declined UAC prompt leaves
//! this process running unelevated; the page then says "Running without admin".
//!
//! Loops cannot happen: the elevated copy gets `--relaunched` and never asks
//! again, and sandbox mode (the end-to-end tests) never relaunches at all.
//!
//! `restart` starts a fresh Helm for the Restart now button. The new process
//! waits for this one to exit (`--wait-pid=`) before it opens its window, and
//! an elevated Helm starts it as the desktop user, so that turning the switch
//! off really gives a normal Helm. When that is not possible the new Helm is
//! started elevated with `--deelevate-failed`, and the page says so.

use std::ffi::{OsStr, OsString};
use std::sync::OnceLock;
use std::time::Instant;

use serde::Serialize;
use windows::Win32::Foundation::{
    CloseHandle, ERROR_CANCELLED, ERROR_INVALID_PARAMETER, HANDLE, WAIT_OBJECT_0,
};
use windows::Win32::Security::{
    DuplicateTokenEx, GetTokenInformation, SecurityImpersonation, TOKEN_ADJUST_DEFAULT,
    TOKEN_ADJUST_SESSIONID, TOKEN_ASSIGN_PRIMARY, TOKEN_DUPLICATE, TOKEN_ELEVATION, TOKEN_QUERY,
    TokenElevation, TokenPrimary,
};
use windows::Win32::System::Com::{
    COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
};
use windows::Win32::System::Threading::{
    CREATE_PROCESS_LOGON_FLAGS, CreateProcessWithTokenW, GetCurrentProcess, OpenProcess,
    OpenProcessToken, PROCESS_CREATION_FLAGS, PROCESS_INFORMATION,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, STARTUPINFOW, WaitForSingleObject,
};
use windows::Win32::UI::Shell::{
    SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW, ShellExecuteExW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetShellWindow, GetWindowThreadProcessId, SW_SHOWNORMAL,
};
use windows::core::{HSTRING, PCWSTR, PWSTR, w};

use crate::e2e;
use crate::settings;

/// Marks the elevated copy started by `relaunch_elevated`: it never asks again.
const RELAUNCHED: &str = "--relaunched";
/// `--wait-pid=<pid>`: wait for that process (the Helm being restarted) to exit first.
const WAIT_PID: &str = "--wait-pid=";
/// Tells a restarted Helm that it was meant to run without admin but could not.
const DEELEVATE_FAILED: &str = "--deelevate-failed";
/// How long a restarted Helm waits for the old one to exit.
const WAIT_MS: u32 = 15_000;

/// What to do at launch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Launch {
    /// Open the window in this process.
    Continue,
    /// Start an elevated copy, then exit.
    Relaunch,
}

/// The launch rule: relaunch only when the switch is on and Helm is not elevated yet.
pub fn launch_decision(start_admin: bool, elevated: bool) -> Launch {
    if start_admin && !elevated {
        Launch::Relaunch
    } else {
        Launch::Continue
    }
}

/// Why the elevated relaunch did not happen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RelaunchError {
    /// The user said No to UAC (`ERROR_CANCELLED`, 1223).
    Declined,
    /// Anything else, with the reason.
    Failed(String),
}

/// What the page learns from `admin_state`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct AdminState {
    /// This process runs elevated.
    pub elevated: bool,
    /// The Start as administrator setting now (read fresh from the settings file).
    pub start_admin: bool,
    /// The setting when this process started (what the launch decision used).
    pub launched_admin: bool,
    /// Helm wanted to start elevated and could not (UAC declined or failed).
    pub declined: bool,
    /// A restart meant to drop admin could not start Helm as the desktop user,
    /// so this Helm is still elevated (`--deelevate-failed`).
    pub deelevate_failed: bool,
}

/// Flags Helm itself adds to its command line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct Flags {
    relaunched: bool,
    wait_pid: Option<u32>,
    deelevate_failed: bool,
}

fn flags(args: &[OsString]) -> Flags {
    let mut f = Flags::default();
    for a in args {
        let a = a.to_string_lossy();
        if a == RELAUNCHED {
            f.relaunched = true;
        } else if a == DEELEVATE_FAILED {
            f.deelevate_failed = true;
        } else if let Some(pid) = a.strip_prefix(WAIT_PID) {
            f.wait_pid = pid.parse().ok();
        }
    }
    f
}

fn is_own_flag(a: &OsStr) -> bool {
    let a = a.to_string_lossy();
    a == RELAUNCHED || a == DEELEVATE_FAILED || a.starts_with(WAIT_PID)
}

/// The user's own arguments, without Helm's flags.
fn own_args(args: &[OsString]) -> Vec<OsString> {
    args.iter().filter(|a| !is_own_flag(a)).cloned().collect()
}

/// Arguments for the elevated copy: the user's arguments plus `--relaunched`.
fn relaunch_args(args: &[OsString]) -> Vec<OsString> {
    let mut v = own_args(args);
    v.push(RELAUNCHED.into());
    v
}

/// Arguments for a restart: the user's arguments plus `--wait-pid=<pid>`.
/// No `--relaunched`: the new Helm follows the setting, with one UAC prompt if it is on.
/// `deelevate_failed` adds `--deelevate-failed` (see `restart`).
fn restart_args(args: &[OsString], pid: u32, deelevate_failed: bool) -> Vec<OsString> {
    let mut v = own_args(args);
    v.push(format!("{WAIT_PID}{pid}").into());
    if deelevate_failed {
        v.push(DEELEVATE_FAILED.into());
    }
    v
}

/// The state `admin_state` reports: the launch facts, with the setting as it is now.
fn report(at_launch: AdminState, setting_now: bool) -> AdminState {
    AdminState {
        start_admin: setting_now,
        ..at_launch
    }
}

/// One argument quoted for a Windows command line (the CommandLineToArgvW rules).
pub(crate) fn quote_arg(arg: &OsStr) -> String {
    let a = arg.to_string_lossy();
    if !a.is_empty() && !a.contains([' ', '\t', '\n', '\x0b', '"']) {
        return a.into_owned();
    }
    let mut out = String::from('"');
    let mut slashes = 0usize;
    for c in a.chars() {
        match c {
            '\\' => slashes += 1,
            '"' => {
                // Backslashes before a quote are doubled, and the quote escaped.
                out.extend(std::iter::repeat_n('\\', slashes * 2 + 1));
                out.push('"');
                slashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat_n('\\', slashes));
                out.push(c);
                slashes = 0;
            }
        }
    }
    // Backslashes before the closing quote are doubled.
    out.extend(std::iter::repeat_n('\\', slashes * 2));
    out.push('"');
    out
}

fn join_args(args: &[OsString]) -> String {
    args.iter()
        .map(|a| quote_arg(a))
        .collect::<Vec<_>>()
        .join(" ")
}

/// True when this process runs elevated (its token is the full admin token).
pub fn is_elevated() -> bool {
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut info = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut info as *mut _ as *mut core::ffi::c_void),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && info.TokenIsElevated != 0
    }
}

/// Starts this exe again through UAC ("runas"), with the same arguments plus
/// `--relaunched` and the same working folder. Returns once Windows has
/// started it (or the user declined).
pub fn relaunch_elevated() -> Result<(), RelaunchError> {
    let exe = std::env::current_exe().map_err(|e| RelaunchError::Failed(e.to_string()))?;
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let params = HSTRING::from(join_args(&relaunch_args(&args)));
    let file = HSTRING::from(exe.as_os_str());
    let dir = std::env::current_dir()
        .map(|d| HSTRING::from(d.as_os_str()))
        .unwrap_or_default();
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        lpVerb: w!("runas"),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        lpDirectory: if dir.is_empty() {
            PCWSTR::null()
        } else {
            PCWSTR(dir.as_ptr())
        },
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    unsafe {
        // ShellExecute wants COM on the calling thread.
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let r = ShellExecuteExW(&mut info);
        if com.is_ok() {
            CoUninitialize();
        }
        r
    }
    .map_err(|e| {
        if e.code() == ERROR_CANCELLED.to_hresult() {
            RelaunchError::Declined
        } else {
            RelaunchError::Failed(e.to_string())
        }
    })
}

/// Waits (up to `WAIT_MS`) for process `pid` to exit. A process that is
/// already gone counts as exited.
fn wait_for_exit(pid: u32) {
    let t = Instant::now();
    unsafe {
        let h = match OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            Ok(h) => h,
            // Already gone.
            Err(e) if e.code() == ERROR_INVALID_PARAMETER.to_hresult() => {
                tracing::info!(
                    area = "admin",
                    pid = pid,
                    ms = t.elapsed().as_millis(),
                    "previous Helm already gone"
                );
                return;
            }
            // Still there but out of reach (an elevated Helm seen from a normal
            // one, for example): give it a moment to finish exiting.
            Err(e) => {
                std::thread::sleep(std::time::Duration::from_millis(2000));
                tracing::warn!(
                    area = "admin",
                    pid = pid,
                    reason = e.to_string().as_str(),
                    ms = t.elapsed().as_millis(),
                    "cannot wait for the previous Helm; paused instead"
                );
                return;
            }
        };
        let r = WaitForSingleObject(h, WAIT_MS);
        let _ = CloseHandle(h);
        let ms = t.elapsed().as_millis();
        if r == WAIT_OBJECT_0 {
            tracing::info!(
                area = "admin",
                pid = pid,
                ms = ms,
                "waited for the previous Helm to exit"
            );
        } else {
            tracing::warn!(
                area = "admin",
                pid = pid,
                ms = ms,
                "the previous Helm did not exit in time"
            );
        }
    }
}

static STATE: OnceLock<AdminState> = OnceLock::new();

/// The admin state of this process, with the setting read fresh from its file.
pub fn state() -> AdminState {
    let at_launch = STATE.get().copied().unwrap_or(AdminState {
        elevated: is_elevated(),
        start_admin: true,
        launched_admin: true,
        declined: false,
        deelevate_failed: false,
    });
    report(at_launch, settings::load().start_admin)
}

/// The launch check, run before the window opens. Returns `Launch::Relaunch`
/// when an elevated copy has started and this process must exit.
pub fn startup() -> Launch {
    let t0 = Instant::now();
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let f = flags(&args);
    if let Some(pid) = f.wait_pid {
        wait_for_exit(pid);
    }
    let start_admin = settings::load().start_admin;
    let elevated = is_elevated();
    let sandbox = e2e::active();
    let mut declined = false;
    let decision = if sandbox || f.relaunched {
        Launch::Continue
    } else {
        launch_decision(start_admin, elevated)
    };
    if decision == Launch::Relaunch {
        // ms includes the time the UAC prompt was on screen.
        let t = Instant::now();
        let r = relaunch_elevated();
        let ms = t.elapsed().as_millis();
        match r {
            Ok(()) => {
                tracing::info!(
                    area = "admin",
                    ms = ms,
                    total_ms = t0.elapsed().as_millis(),
                    "started elevated copy; this one exits"
                );
                return Launch::Relaunch;
            }
            Err(RelaunchError::Declined) => {
                declined = true;
                tracing::warn!(
                    area = "admin",
                    ms = ms,
                    "admin approval declined; running without admin"
                );
            }
            Err(RelaunchError::Failed(reason)) => {
                declined = true;
                tracing::error!(
                    area = "admin",
                    reason = reason.as_str(),
                    ms = ms,
                    "elevated relaunch failed; running without admin"
                );
            }
        }
    }
    // Tests only: play a declined UAC prompt (honored in sandbox mode alone).
    if e2e::simulate_admin_declined() {
        declined = true;
    }
    let state = AdminState {
        elevated,
        start_admin,
        launched_admin: start_admin,
        declined,
        deelevate_failed: f.deelevate_failed,
    };
    let _ = STATE.set(state);
    tracing::info!(
        area = "admin",
        elevated = elevated,
        start_admin = start_admin,
        declined = declined,
        relaunched = f.relaunched,
        deelevate_failed = f.deelevate_failed,
        sandbox = sandbox,
        ms = t0.elapsed().as_millis(),
        "admin state"
    );
    Launch::Continue
}

/// Starts `cmdline` as the desktop user (the token of the shell, Explorer),
/// which an elevated process needs to start a normal one.
pub(crate) fn spawn_as_desktop_user(
    exe: &OsStr,
    cmdline: &str,
    cwd: Option<&OsStr>,
) -> Result<(), String> {
    unsafe {
        let shell = GetShellWindow();
        if shell.is_invalid() {
            return Err("no desktop shell window".into());
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(shell, Some(&mut pid));
        if pid == 0 {
            return Err("no desktop shell process".into());
        }
        let proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
            .map_err(|e| format!("OpenProcess(shell) failed: {e}"))?;
        let mut token = HANDLE::default();
        let r = OpenProcessToken(proc, TOKEN_DUPLICATE, &mut token);
        let _ = CloseHandle(proc);
        r.map_err(|e| format!("OpenProcessToken(shell) failed: {e}"))?;
        let mut primary = HANDLE::default();
        let r = DuplicateTokenEx(
            token,
            TOKEN_QUERY
                | TOKEN_ASSIGN_PRIMARY
                | TOKEN_DUPLICATE
                | TOKEN_ADJUST_DEFAULT
                | TOKEN_ADJUST_SESSIONID,
            None,
            SecurityImpersonation,
            TokenPrimary,
            &mut primary,
        );
        let _ = CloseHandle(token);
        r.map_err(|e| format!("DuplicateTokenEx failed: {e}"))?;
        let app = HSTRING::from(exe);
        let mut line: Vec<u16> = cmdline.encode_utf16().chain(std::iter::once(0)).collect();
        let dir = cwd.map(HSTRING::from);
        let si = STARTUPINFOW {
            cb: std::mem::size_of::<STARTUPINFOW>() as u32,
            ..Default::default()
        };
        let mut pi = PROCESS_INFORMATION::default();
        let r = CreateProcessWithTokenW(
            primary,
            CREATE_PROCESS_LOGON_FLAGS(0),
            &app,
            Some(PWSTR(line.as_mut_ptr())),
            PROCESS_CREATION_FLAGS(0),
            None,
            dir.as_ref().map_or(PCWSTR::null(), |d| PCWSTR(d.as_ptr())),
            &si,
            &mut pi,
        );
        let _ = CloseHandle(primary);
        r.map_err(|e| format!("CreateProcessWithTokenW failed: {e}"))?;
        let _ = CloseHandle(pi.hThread);
        let _ = CloseHandle(pi.hProcess);
        Ok(())
    }
}

/// Starts a new Helm for Restart now. The caller exits this one right after.
/// Never in sandbox mode.
pub fn restart() -> Result<&'static str, String> {
    if e2e::active() {
        return Err("restart is off in sandbox mode".into());
    }
    let exe = std::env::current_exe().map_err(|e| format!("no exe path: {e}"))?;
    let own: Vec<OsString> = std::env::args_os().skip(1).collect();
    let pid = std::process::id();
    let cwd = std::env::current_dir().ok();
    let mut deelevate_failed = false;
    if is_elevated() {
        // A plain spawn would inherit this elevated token.
        let mut line = quote_arg(exe.as_os_str());
        line.push(' ');
        line.push_str(&join_args(&restart_args(&own, pid, false)));
        match spawn_as_desktop_user(
            exe.as_os_str(),
            &line,
            cwd.as_deref().map(|d| d.as_os_str()),
        ) {
            Ok(()) => return Ok("desktop user"),
            Err(reason) => {
                // The new Helm says so on screen (`--deelevate-failed`).
                deelevate_failed = true;
                tracing::warn!(
                    area = "admin",
                    reason = reason.as_str(),
                    "could not start Helm as the desktop user; starting it elevated"
                )
            }
        }
    }
    let mut cmd = std::process::Command::new(&exe);
    cmd.args(restart_args(&own, pid, deelevate_failed));
    if let Some(d) = &cwd {
        cmd.current_dir(d);
    }
    cmd.spawn()
        .map_err(|e| format!("could not start Helm: {e}"))?;
    Ok(if deelevate_failed {
        "elevated (could not drop admin)"
    } else {
        "plain"
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn os(v: &[&str]) -> Vec<OsString> {
        v.iter().map(OsString::from).collect()
    }

    #[test]
    fn launch_decision_matrix() {
        assert_eq!(launch_decision(true, false), Launch::Relaunch);
        assert_eq!(launch_decision(true, true), Launch::Continue);
        assert_eq!(launch_decision(false, false), Launch::Continue);
        assert_eq!(launch_decision(false, true), Launch::Continue);
    }

    #[test]
    fn flags_are_read_from_the_command_line() {
        assert_eq!(flags(&os(&[])), Flags::default());
        assert_eq!(
            flags(&os(&["a.txt", "--relaunched", "--wait-pid=42"])),
            Flags {
                relaunched: true,
                wait_pid: Some(42),
                deelevate_failed: false,
            }
        );
        assert!(flags(&os(&["--deelevate-failed"])).deelevate_failed);
        assert_eq!(flags(&os(&["--wait-pid=x"])).wait_pid, None);
    }

    #[test]
    fn the_elevated_copy_keeps_the_arguments_and_never_asks_again() {
        assert_eq!(relaunch_args(&os(&[])), os(&["--relaunched"]));
        assert_eq!(
            relaunch_args(&os(&[
                "C:\\a b",
                "--wait-pid=7",
                "--relaunched",
                "--deelevate-failed"
            ])),
            os(&["C:\\a b", "--relaunched"])
        );
    }

    #[test]
    fn a_restart_waits_for_this_helm_and_may_ask_again() {
        assert_eq!(
            restart_args(
                &os(&["x", "--relaunched", "--wait-pid=3", "--deelevate-failed"]),
                99,
                false
            ),
            os(&["x", "--wait-pid=99"])
        );
        // An elevated Helm that could not start the new one without admin says so.
        assert_eq!(
            restart_args(&os(&["x"]), 99, true),
            os(&["x", "--wait-pid=99", "--deelevate-failed"])
        );
        assert_eq!(own_args(&os(&["--relaunched", "y"])), os(&["y"]));
    }

    #[test]
    fn admin_state_keeps_the_launch_setting_apart_from_the_current_one() {
        let at_launch = AdminState {
            elevated: false,
            start_admin: true,
            launched_admin: true,
            declined: true,
            deelevate_failed: false,
        };
        // Switched off since launch: the setting follows the file, the rest stays.
        assert_eq!(
            report(at_launch, false),
            AdminState {
                start_admin: false,
                ..at_launch
            }
        );
        assert_eq!(report(at_launch, true), at_launch);
        let json = serde_json::to_value(report(at_launch, false)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "elevated": false,
                "start_admin": false,
                "launched_admin": true,
                "declined": true,
                "deelevate_failed": false
            })
        );
    }

    #[test]
    fn arguments_are_quoted_for_windows() {
        assert_eq!(quote_arg(OsStr::new("plain")), "plain");
        assert_eq!(quote_arg(OsStr::new("")), "\"\"");
        assert_eq!(quote_arg(OsStr::new("a b")), "\"a b\"");
        assert_eq!(quote_arg(OsStr::new("C:\\a b\\")), "\"C:\\a b\\\\\"");
        assert_eq!(quote_arg(OsStr::new("say \"hi\"")), "\"say \\\"hi\\\"\"");
        assert_eq!(quote_arg(OsStr::new("C:\\no\\space")), "C:\\no\\space");
        assert_eq!(
            join_args(&os(&["a b", "c", "--relaunched"])),
            "\"a b\" c --relaunched"
        );
    }
}
