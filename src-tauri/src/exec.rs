//! Runs shell commands through `cmd /C` with no console window.
//!
//! Every child joins Nova's global kill-on-close job, plus a job of its own so
//! a timeout can end the whole tree (cmd and whatever it started).

use std::io::{Read, Write};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Win32::Foundation::{HANDLE, WAIT_EVENT, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows::Win32::System::Threading::{CREATE_NO_WINDOW, INFINITE, WaitForSingleObject};

use crate::job::{self, Job};

pub const DEFAULT_TIMEOUT_MS: u64 = 30_000;
/// Most bytes kept per stream; the rest is read and dropped.
pub const OUTPUT_CAP: usize = 4 * 1024 * 1024;
/// How long to wait for the output pipes to close once cmd.exe has exited or
/// been ended. A process started in the background can hold them open for
/// as long as it runs; after this Nova returns what it has and lets the
/// reader threads finish on their own.
const PIPE_GRACE: Duration = Duration::from_millis(1500);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
    pub signal: Option<String>,
    pub truncated: bool,
    /// Why Nova could not run or wait for the command (for the log; the
    /// page sees the same text in `stderr`).
    #[serde(skip)]
    pub failure: Option<String>,
}

impl ExecResult {
    fn failed(message: String) -> ExecResult {
        ExecResult {
            stdout: String::new(),
            stderr: message.clone(),
            code: None,
            signal: None,
            truncated: false,
            failure: Some(message),
        }
    }
}

/// Output read so far from one stream, shared with its reader thread.
#[derive(Default)]
struct Captured {
    bytes: Vec<u8>,
    truncated: bool,
}

type Sink = Arc<Mutex<Captured>>;

/// Reads a stream to the end into `sink`, keeping at most `cap` bytes.
fn drain(mut stream: impl Read, sink: Sink, cap: usize) {
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let mut c = sink.lock().unwrap_or_else(|e| e.into_inner());
                let room = cap.saturating_sub(c.bytes.len());
                if n > room {
                    c.truncated = true;
                }
                c.bytes.extend_from_slice(&buf[..n.min(room)]);
            }
        }
    }
}

fn take(sink: &Sink) -> (String, bool) {
    let mut c = sink.lock().unwrap_or_else(|e| e.into_inner());
    let bytes = std::mem::take(&mut c.bytes);
    (String::from_utf8_lossy(&bytes).into_owned(), c.truncated)
}

/// Waits until `count` readers report done, or `grace` passes.
fn wait_readers(done: &Receiver<()>, count: usize, grace: Duration) {
    let until = Instant::now() + grace;
    for _ in 0..count {
        let left = until.saturating_duration_since(Instant::now());
        if done.recv_timeout(left).is_err() {
            return;
        }
    }
}

fn wait_process(child: &Child, ms: u32) -> WAIT_EVENT {
    unsafe { WaitForSingleObject(HANDLE(child.as_raw_handle()), ms) }
}

/// Runs `command` with `cmd /d /s /c "<command>"` (the form Node's exec uses,
/// which keeps quotes inside the command intact). `timeout_ms` 0 means no limit.
pub fn run_command(command: &str, cwd: Option<&str>, timeout_ms: u64) -> ExecResult {
    run(command, cwd, timeout_ms, true)
}

/// Runs `program` with `args` directly (no cmd.exe, so nothing in an argument
/// is ever read by a shell), with no console window and the same jobs,
/// output cap and timeout as `run_command`. `env` adds variables for it.
pub fn run_program(
    program: &str,
    args: &[String],
    cwd: Option<&str>,
    env: &[(&str, &str)],
    timeout_ms: u64,
) -> ExecResult {
    run_program_without(program, args, cwd, env, &[], OUTPUT_CAP, timeout_ms)
}

/// `run_program` for a program that must not see some of Nova's own variables
/// (`without`, taken out before `env` is added), keeping at most `cap` bytes
/// of each stream.
pub fn run_program_without(
    program: &str,
    args: &[String],
    cwd: Option<&str>,
    env: &[(&str, &str)],
    without: &[&str],
    cap: usize,
    timeout_ms: u64,
) -> ExecResult {
    run_with(command(program, args, env, without), program, cwd, None, timeout_ms, true, cap)
}

/// `run_program_without` for a program that reads `input` from its standard
/// input, which is closed after it.
#[allow(clippy::too_many_arguments)]
pub fn run_program_in(
    program: &str,
    args: &[String],
    cwd: Option<&str>,
    env: &[(&str, &str)],
    without: &[&str],
    input: &str,
    cap: usize,
    timeout_ms: u64,
) -> ExecResult {
    run_with(command(program, args, env, without), program, cwd, Some(input), timeout_ms, true, cap)
}

fn command(program: &str, args: &[String], env: &[(&str, &str)], without: &[&str]) -> Command {
    let mut cmd = Command::new(program);
    cmd.args(args);
    for k in without {
        cmd.env_remove(k);
    }
    for (k, v) in env {
        cmd.env(k, v);
    }
    cmd
}

/// `own_job` false skips the per-command job, so a timeout ends only cmd.exe
/// (the fallback path when that job cannot be created; tests use it).
fn run(command: &str, cwd: Option<&str>, timeout_ms: u64, own_job: bool) -> ExecResult {
    let mut cmd = Command::new("cmd.exe");
    cmd.raw_arg(format!("/d /s /c \"{command}\""));
    run_with(cmd, "cmd.exe", cwd, None, timeout_ms, own_job, OUTPUT_CAP)
}

fn run_with(
    mut cmd: Command,
    name: &str,
    cwd: Option<&str>,
    input: Option<&str>,
    timeout_ms: u64,
    own_job: bool,
    cap: usize,
) -> ExecResult {
    cmd.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW.0);
    if let Some(dir) = cwd.filter(|d| !d.is_empty()) {
        cmd.current_dir(dir);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return ExecResult::failed(format!("could not start {name}: {e}")),
    };

    // Global job first, so the per-command job nests inside it.
    if let Err(e) = job::global().assign(child.as_raw_handle()) {
        tracing::warn!(
            area = "exec",
            reason = e.as_str(),
            "could not join the kill-on-close job"
        );
    }
    let tree = if own_job {
        Job::plain()
            .and_then(|j| j.assign(child.as_raw_handle()).map(|_| j))
            .ok()
    } else {
        None
    };

    // From a thread of its own: the pipe holds little, and the program may
    // write before it has read all. Nothing waits for this thread. It ends
    // with an error when the program goes away without reading.
    if let (Some(input), Some(mut pipe)) = (input, child.stdin.take()) {
        let input = input.as_bytes().to_vec();
        thread::spawn(move || {
            let _ = pipe.write_all(&input);
        });
    }

    let (done_tx, done) = mpsc::channel();
    let out_sink = Sink::default();
    let err_sink = Sink::default();
    for (stream, sink) in [
        (
            Box::new(child.stdout.take().unwrap()) as Box<dyn Read + Send>,
            out_sink.clone(),
        ),
        (Box::new(child.stderr.take().unwrap()), err_sink.clone()),
    ] {
        let tx = done_tx.clone();
        thread::spawn(move || {
            drain(stream, sink, cap);
            let _ = tx.send(());
        });
    }

    let wait_ms = match timeout_ms {
        0 => INFINITE,
        ms => ms.min(INFINITE as u64 - 1) as u32,
    };
    let waited = wait_process(&child, wait_ms);

    let mut code = None;
    let mut signal = None;
    let mut note = String::new();
    let mut failure = None;
    if waited == WAIT_OBJECT_0 {
        code = child.wait().ok().and_then(|s| s.code());
    } else {
        if waited == WAIT_TIMEOUT {
            signal = Some("SIGTERM".to_string());
        } else {
            let why = format!(
                "could not wait for {name}: {}",
                std::io::Error::last_os_error()
            );
            note = format!("\nnova: {why}");
            failure = Some(why);
        }
        match &tree {
            Some(t) => {
                let _ = t.terminate(1);
            }
            None => {
                let _ = child.kill();
            }
        }
    }

    // The pipes close once cmd.exe and everything holding them are gone.
    // Never wait for them longer than the grace period.
    wait_readers(&done, 2, PIPE_GRACE);
    let (stdout, out_cut) = take(&out_sink);
    let (mut stderr, err_cut) = take(&err_sink);
    stderr.push_str(&note);
    ExecResult {
        stdout,
        stderr,
        code,
        signal,
        truncated: out_cut || err_cut,
        failure,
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

    // cmd.exe exits with 4 at once, but a background ping keeps stdout open
    // for about 3 s, well past the 1 s timeout. The command did not time out,
    // so its exit code comes back, along with the output read so far, after
    // the pipe grace period rather than after the ping.
    #[test]
    fn exec_exit_before_deadline_keeps_code_when_grandchild_holds_pipe() {
        let start = Instant::now();
        let r = run_command("start /b ping -n 4 127.0.0.1 & exit /b 4", None, 1_000);
        let took = start.elapsed();
        assert_eq!(r.code, Some(4));
        assert_eq!(r.signal, None);
        assert!(
            took < PIPE_GRACE + Duration::from_millis(1_000),
            "took {took:?}"
        );
    }

    #[test]
    fn run_program_passes_arguments_untouched() {
        // No shell: & and % stay literal.
        let r = run_program(
            "git",
            &["--version".to_string()],
            None,
            &[("NOVA_X", "1")],
            30_000,
        );
        assert_eq!(r.code, Some(0));
        assert!(r.stdout.starts_with("git version"), "{}", r.stdout);
        let r = run_program("no-such-program-nova", &[], None, &[], 5_000);
        assert_eq!(r.code, None);
        assert!(r.failure.is_some());
    }

    #[test]
    fn run_program_without_hides_a_variable_and_has_its_own_cap() {
        let args = ["/d", "/c", "echo [%USERNAME%][%NOVA_X%]"].map(String::from);
        let run = |without: &[&str], cap| {
            run_program_without("cmd.exe", &args, None, &[("NOVA_X", "1")], without, cap, 30_000)
        };
        assert!(!run(&[], 1024).stdout.contains("%USERNAME%"));
        assert_eq!(run(&["USERNAME", "NOVA_X"], 1024).stdout.trim(), "[%USERNAME%][1]");
        let cut = run(&[], 3);
        assert!(cut.truncated && cut.stdout.len() == 3);
    }

    #[test]
    fn run_program_in_hands_over_the_input() {
        let args = ["/d", "/c", "findstr x"].map(String::from);
        let run = |args: &[String], input: &str| run_program_in("cmd.exe", args, None, &[], &[], input, OUTPUT_CAP, 30_000);
        // it ends by itself, so its input was closed
        let r = run(&args, "x1\r\ny\r\n");
        assert_eq!((r.stdout.trim(), r.code), ("x1", Some(0)));
        // more than a pipe holds, while the program writes as much back
        let big = "x234567\r\n".repeat(100_000);
        assert_eq!(run(&args, &big).stdout.len(), big.len());
        // a program that never reads it is not waited for
        let r = run(&["/d", "/c", "exit /b 3"].map(String::from), &big);
        assert_eq!(r.code, Some(3));
    }

    // A command that exits shortly before its deadline reports its exit code.
    #[test]
    fn exec_exit_just_before_deadline_reports_code() {
        let r = run_command("ping -n 2 127.0.0.1 >nul & exit /b 5", None, 1_800);
        assert_eq!(r.code, Some(5));
        assert_eq!(r.signal, None);
    }

    // Without the per-command job a timeout ends only cmd.exe, and two pings
    // keep the pipes open for about 5 s. The call still returns within the
    // timeout plus the grace period, with whatever output it has.
    #[test]
    fn exec_timeout_without_tree_job_returns_within_grace() {
        let start = Instant::now();
        let r = run(
            "start /b ping -n 6 127.0.0.1 & ping -n 6 127.0.0.1",
            None,
            300,
            false,
        );
        let took = start.elapsed();
        assert_eq!(r.signal.as_deref(), Some("SIGTERM"));
        assert_eq!(r.code, None);
        assert!(
            took < Duration::from_millis(300) + PIPE_GRACE + Duration::from_millis(1_000),
            "took {took:?}"
        );
    }
}
