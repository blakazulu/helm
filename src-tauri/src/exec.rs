//! Runs shell commands through `cmd /C` with no console window.
//!
//! Every child joins Helm's global kill-on-close job, plus a job of its own so
//! a timeout can end the whole tree (cmd and whatever it started).

use std::io::Read;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{CREATE_NO_WINDOW, INFINITE, WaitForSingleObject};

use crate::job::{self, Job};

pub const DEFAULT_TIMEOUT_MS: u64 = 30_000;
/// Most bytes kept per stream; the rest is read and dropped.
pub const OUTPUT_CAP: usize = 4 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
    pub signal: Option<String>,
    pub truncated: bool,
}

impl ExecResult {
    fn failed(message: String) -> ExecResult {
        ExecResult {
            stdout: String::new(),
            stderr: message,
            code: None,
            signal: None,
            truncated: false,
        }
    }
}

/// Reads a stream to the end, keeping at most `OUTPUT_CAP` bytes.
fn drain(mut stream: impl Read) -> (Vec<u8>, bool) {
    let mut kept = Vec::new();
    let mut truncated = false;
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let room = OUTPUT_CAP - kept.len();
                if n > room {
                    truncated = true;
                }
                kept.extend_from_slice(&buf[..n.min(room)]);
            }
        }
    }
    (kept, truncated)
}

/// Runs `command` with `cmd /d /s /c "<command>"` (the form Node's exec uses,
/// which keeps quotes inside the command intact). `timeout_ms` 0 means no limit.
pub fn run_command(command: &str, cwd: Option<&str>, timeout_ms: u64) -> ExecResult {
    let mut cmd = Command::new("cmd.exe");
    cmd.raw_arg(format!("/d /s /c \"{command}\""))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW.0);
    if let Some(dir) = cwd.filter(|d| !d.is_empty()) {
        cmd.current_dir(dir);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return ExecResult::failed(format!("could not start cmd.exe: {e}")),
    };

    // Global job first, so the per-command job nests inside it.
    if let Err(e) = job::global().assign(child.as_raw_handle()) {
        eprintln!("helm: {e}");
    }
    let tree = Job::plain()
        .and_then(|j| j.assign(child.as_raw_handle()).map(|_| j))
        .ok();

    let (tx, rx) = mpsc::channel();
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let tx2 = tx.clone();
    thread::spawn(move || {
        let _ = tx.send((true, drain(out)));
    });
    thread::spawn(move || {
        let _ = tx2.send((false, drain(err)));
    });

    let deadline = (timeout_ms > 0).then(|| Instant::now() + Duration::from_millis(timeout_ms));
    let left = |d: Option<Instant>| match d {
        None => INFINITE,
        Some(d) => d
            .saturating_duration_since(Instant::now())
            .as_millis()
            .min(u32::MAX as u128 - 1) as u32,
    };

    let kill = |child: &mut std::process::Child| match &tree {
        Some(t) => {
            let _ = t.terminate(1);
        }
        None => {
            let _ = child.kill();
        }
    };

    let exited = unsafe { WaitForSingleObject(HANDLE(child.as_raw_handle()), left(deadline)) }
        == WAIT_OBJECT_0;
    let mut timed_out = !exited;
    if timed_out {
        kill(&mut child);
    }
    let status = child.wait().ok();

    // Output pipes close when cmd and anything it started are gone. Something
    // left running past the deadline still holding them gets ended.
    let mut stdout = (Vec::new(), false);
    let mut stderr = (Vec::new(), false);
    for _ in 0..2 {
        let got = match deadline {
            None => rx.recv().ok(),
            Some(_) => match rx.recv_timeout(Duration::from_millis(left(deadline) as u64)) {
                Ok(v) => Some(v),
                Err(_) => {
                    timed_out = true;
                    kill(&mut child);
                    rx.recv().ok()
                }
            },
        };
        match got {
            Some((true, v)) => stdout = v,
            Some((false, v)) => stderr = v,
            None => break,
        }
    }

    ExecResult {
        stdout: String::from_utf8_lossy(&stdout.0).into_owned(),
        stderr: String::from_utf8_lossy(&stderr.0).into_owned(),
        code: if timed_out {
            None
        } else {
            status.and_then(|s| s.code())
        },
        signal: timed_out.then(|| "SIGTERM".to_string()),
        truncated: stdout.1 || stderr.1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exec_echo_returns_stdout_and_code_0() {
        let r = run_command("echo hello", None, 30_000);
        assert_eq!(r.stdout.trim(), "hello");
        assert_eq!(r.code, Some(0));
        assert_eq!(r.signal, None);
        assert!(!r.truncated);
        let json = serde_json::to_value(&r).unwrap();
        assert!(json.get("truncated").is_some() && json.get("stderr").is_some());
    }

    #[test]
    fn exec_nonzero_exit_code() {
        let r = run_command("exit /b 3", None, 30_000);
        assert_eq!(r.code, Some(3));
    }

    #[test]
    fn exec_times_out() {
        let start = std::time::Instant::now();
        let r = run_command("ping -n 10 127.0.0.1", None, 300);
        assert_eq!(r.signal.as_deref(), Some("SIGTERM"));
        assert_eq!(r.code, None);
        assert!(
            start.elapsed().as_millis() < 5_000,
            "took {:?}",
            start.elapsed()
        );
    }

    #[test]
    fn exec_caps_output() {
        let dir = tempfile::tempdir().unwrap();
        let big = dir.path().join("big.txt");
        std::fs::write(&big, vec![b'x'; 5 * 1024 * 1024]).unwrap();
        let r = run_command(&format!("type \"{}\"", big.display()), None, 30_000);
        assert!(r.truncated);
        assert_eq!(r.stdout.len(), 4 * 1024 * 1024);
        assert_eq!(r.code, Some(0));
    }

    #[test]
    fn exec_runs_in_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path().to_string_lossy().into_owned();
        let r = run_command("cd", Some(&d), 30_000);
        assert_eq!(r.stdout.trim().to_lowercase(), d.to_lowercase());
    }

    #[test]
    fn exec_quotes_and_stderr() {
        let r = run_command("echo \"a b\" & echo oops 1>&2", None, 30_000);
        assert_eq!(r.stdout.trim(), "\"a b\"");
        assert_eq!(r.stderr.trim(), "oops");
    }
}
