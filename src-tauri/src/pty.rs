//! Terminals: shells running in a Windows pseudo console (ConPTY).
//!
//! Each terminal has threads of its own:
//! - the reader, which reads the console output and hands it to the pump;
//! - the pump, which batches that output into `Output` events (raw bytes) (at most one per
//!   8 ms, or one per 256 KiB, whichever comes first; raw bytes, the
//!   page's xterm decodes the UTF-8), and sends `Exit` after the last `Output`;
//! - the waiter, which waits for the shell to end and then closes the console,
//!   so the reader reaches the end of the output;
//! - the input thread, which applies writes and resizes in the order they
//!   arrive, so a Tauri command never waits on the console.
//!
//! Every shell joins Nova's kill-on-close job and a job of its own, so `kill`
//! ends the shell and everything it started.
//!
//! Flow control: the page acknowledges output once xterm has parsed it
//! (`pty_ack`). With more than `FLOW_HIGH` unacknowledged, the pump waits, the
//! reader stops reading and the shell's own writes block, the way a real
//! terminal slows a program that prints faster than it can be drawn. Without it
//! a flood (millions of lines) piled up in the page: gigabytes of memory, and
//! xterm dropping output ("write data discarded").

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};

use crate::job::{self, Job};
use crate::logging::{OkLevel, timed_with};

/// Longest an `Output` event waits to collect more output.
const BATCH_INTERVAL: Duration = Duration::from_millis(8);
/// Most bytes in one `Output` event. Large on purpose: each event costs the
/// page an IPC round trip whose garbage (Blink and V8) grows with the number
/// of events, not their size. In a 4-terminal flood, 256 KiB against 64 KiB
/// cut the renderer's peak from 930 to 730 MB and its CPU by half; 16 KiB
/// took 1.8 GB (e2e/stress, docs/STRESS.md).
const BATCH_BYTES: usize = 256 * 1024;
/// Read size for the console output pipe.
const READ_BYTES: usize = 64 * 1024;
/// Reads queued between the reader and the pump. When it is full the reader
/// waits for the pump, which bounds the memory between the two. The pump in
/// turn waits for the page (`Flow`), so a page that falls behind slows the
/// shell down instead of queueing its output.
const QUEUE_DEPTH: usize = 64;
/// Output (UTF-16 code units, as the page counts it) sent to the page and not
/// yet acknowledged, above which the pump waits.
const FLOW_HIGH: usize = 512 * 1024;
/// A page that acknowledges nothing for this long (hung, or gone) gets the next
/// batch anyway: a hung one slowly, a gone one so that the failed send ends the
/// terminal.
const FLOW_STALL: Duration = Duration::from_secs(2);

/// Output in flight between the pump and the page.
#[derive(Default)]
pub struct Flow {
    inflight: Mutex<usize>,
    room: Condvar,
    closed: AtomicBool,
}

impl Flow {
    fn lock(&self) -> std::sync::MutexGuard<'_, usize> {
        self.inflight.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Waits while more than `FLOW_HIGH` is unacknowledged: at most
    /// `FLOW_STALL` without any acknowledgement, and not at all once closed.
    /// Returns true when it stopped waiting because the page stalled.
    fn wait_room(&self) -> bool {
        let mut n = self.lock();
        let mut last = *n;
        let mut since = Instant::now();
        while *n > FLOW_HIGH && !self.closed.load(Ordering::SeqCst) {
            let (g, _) = self
                .room
                .wait_timeout(n, Duration::from_millis(100))
                .unwrap_or_else(|e| e.into_inner());
            n = g;
            if *n < last {
                last = *n;
                since = Instant::now();
            } else if since.elapsed() >= FLOW_STALL {
                return true;
            }
        }
        false
    }

    fn sent(&self, units: usize) {
        *self.lock() += units;
    }

    /// The page has parsed `units` more.
    pub fn ack(&self, units: usize) {
        let mut n = self.lock();
        *n = n.saturating_sub(units);
        drop(n);
        self.room.notify_all();
    }

    /// The terminal is ending: never wait again.
    fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
        self.room.notify_all();
    }

    #[cfg(test)]
    fn inflight(&self) -> usize {
        *self.lock()
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
pub enum PtyEvent {
    /// A batch of the shell's output as bytes. It never
    /// goes through serde: the Tauri sink sends it as a raw `ArrayBuffer`, and
    /// the page's xterm decodes the UTF-8 itself (even a character split
    /// across two batches). Flow control counts these bytes.
    #[serde(skip_serializing)]
    Output(Vec<u8>),
    #[serde(rename_all = "camelCase")]
    Exit { exit_code: i32 },
    #[serde(rename_all = "camelCase")]
    Error { message: String },
}

/// Where a terminal's events go (a Tauri channel in the app, a test channel in tests).
pub type Sink = Arc<dyn Fn(PtyEvent) + Send + Sync>;

pub struct SpawnOptions {
    /// The program; `None` means PowerShell 7 if installed, else Windows PowerShell.
    pub file: Option<String>,
    pub args: Vec<String>,
    /// Working folder; empty means the user's home folder. A folder that
    /// does not exist is an error, never a silent switch to home.
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
    /// Variables added for the shell: only names that start with `NOVA_`
    /// (which terminal and agent this is, for Claude Code hooks) and the two
    /// in `SHELL_ENV`.
    pub env: Vec<(String, String)>,
    /// Wait for the page's acknowledgements (`Pty::ack`); the app always does.
    pub flow_control: bool,
}

/// How a shell is told which folder to start in, so that the folder is never
/// part of a command line (a folder named `a&calc` must not run anything):
/// bash stays in the pty's folder (Git Bash, MSYS2, Cygwin), and Visual
/// Studio's VsDevCmd.bat ends in the folder named here.
/// The last three are for an agent Nova starts there (team.rs): the tool, for
/// OpenCode, how long Claude Code waits for it, and whether it works on
/// meanwhile.
const SHELL_ENV: [&str; 5] = [
    "CHERE_INVOKING",
    "VSCMD_START_DIR",
    "OPENCODE_CONFIG_CONTENT",
    "MCP_TOOL_TIMEOUT",
    "CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS",
];

/// True for a variable the page may set on a shell: `NOVA_` plus capitals,
/// digits and underscores, or one of `SHELL_ENV`.
pub fn env_allowed(name: &str) -> bool {
    SHELL_ENV.contains(&name)
        || name.len() <= 64
            && name.strip_prefix("NOVA_").is_some_and(|rest| {
                !rest.is_empty()
                    && rest
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
            })
}

enum Input {
    Write(Vec<u8>),
    Resize(u16, u16),
}

type SharedMaster = Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>;

/// A running terminal. Dropping it does not end the shell; call `kill`.
pub struct Pty {
    // The app names terminals by id; tests use the pid to find child processes.
    #[allow(dead_code)]
    pid: u32,
    input: Sender<Input>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    /// The shell's own job, so `kill` can end the whole tree.
    tree: Option<Job>,
    /// Output sent to the page and not yet acknowledged (`None`: no flow control).
    flow: Option<Arc<Flow>>,
}

impl Pty {
    #[allow(dead_code)]
    pub fn pid(&self) -> u32 {
        self.pid
    }

    /// Queues text for the shell. Never blocks.
    pub fn write(&self, data: &str) -> Result<(), String> {
        self.input
            .send(Input::Write(data.as_bytes().to_vec()))
            .map_err(|_| "the terminal has closed".to_string())
    }

    /// Queues a size change. Never blocks.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        self.input
            .send(Input::Resize(cols, rows))
            .map_err(|_| "the terminal has closed".to_string())
    }

    /// Ends the shell and every process it started. The pump then sends the
    /// remaining output and `Exit`.
    pub fn kill(&self) {
        if let Some(f) = &self.flow {
            f.close();
        }
        let mut k = self.killer.lock().unwrap_or_else(|e| e.into_inner());
        end_tree(self.tree.as_ref(), &mut **k);
    }

    /// The page has parsed `units` (UTF-16 code units) of output.
    pub fn ack(&self, units: usize) {
        if let Some(f) = &self.flow {
            f.ack(units);
        }
    }
}

/// Ends a shell and everything it started: its job first (the whole tree),
/// then the shell itself in case the job could not be made or joined.
fn end_tree(tree: Option<&Job>, killer: &mut dyn ChildKiller) {
    if let Some(t) = tree {
        let _ = t.terminate(1);
    }
    let _ = killer.kill();
}

fn size(cols: u16, rows: u16) -> PtySize {
    // ConPTY takes signed 16-bit sizes and rejects 0.
    PtySize {
        cols: cols.clamp(1, i16::MAX as u16),
        rows: rows.clamp(1, i16::MAX as u16),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// PowerShell 7 if it is on PATH or in its usual folder, else Windows PowerShell.
pub fn default_shell() -> String {
    let on_path = std::env::var_os("PATH")
        .map(|p| {
            std::env::split_paths(&p)
                .map(|d| d.join("pwsh.exe"))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let installed = std::env::var_os("ProgramFiles").map(|p| {
        PathBuf::from(p)
            .join("PowerShell")
            .join("7")
            .join("pwsh.exe")
    });
    on_path
        .into_iter()
        .chain(installed)
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "powershell.exe".to_string())
}

/// Longest working folder Windows accepts for a new process (MAX_PATH less
/// the trailing backslash and the terminating null).
const MAX_CWD: usize = 258;

/// The folder to start in: `None` for home, the folder itself, or for a path
/// longer than Windows allows, its short (8.3) form.
fn resolve_cwd(cwd: &str) -> Result<Option<String>, String> {
    if cwd.is_empty() {
        return Ok(None);
    }
    let full = crate::fsops::long_path(cwd);
    if !full.is_dir() {
        return Err(format!("the folder {cwd} does not exist"));
    }
    if cwd.encode_utf16().count() <= MAX_CWD {
        return Ok(Some(cwd.to_string()));
    }
    match short_path(&full) {
        Some(short) if short.encode_utf16().count() <= MAX_CWD => Ok(Some(short)),
        _ => Err(format!(
            "the folder path is too long to start a terminal in (over {MAX_CWD} characters, \
             and Windows has no short name for it): {cwd}"
        )),
    }
}

/// The short (8.3) form of an existing path, without a `\\?\` prefix.
fn short_path(path: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Storage::FileSystem::GetShortPathNameW;
    use windows::core::PCWSTR;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut buf = vec![0u16; 1024];
    let n = unsafe { GetShortPathNameW(PCWSTR(wide.as_ptr()), Some(&mut buf)) } as usize;
    if n == 0 || n >= buf.len() {
        return None;
    }
    let s = String::from_utf16(&buf[..n]).ok()?;
    Some(match s.strip_prefix(r"\\?\UNC\") {
        Some(unc) => format!(r"\\{unc}"),
        None => s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s),
    })
}

#[cfg(test)]
fn fail_point(stage: &str) -> Result<(), String> {
    if FAIL_AT.get() == Some(stage) {
        return Err(format!("test failure at {stage}"));
    }
    Ok(())
}

#[cfg(not(test))]
fn fail_point(_stage: &str) -> Result<(), String> {
    Ok(())
}

fn start_thread(pid: u32, name: &str, f: impl FnOnce() + Send + 'static) -> Result<(), String> {
    fail_point(name)?;
    thread::Builder::new()
        .name(format!("pty-{pid}-{name}"))
        .spawn(f)
        .map(|_| ())
        .map_err(|e| format!("could not start a terminal thread: {e}"))
}

/// Starts a shell in a new pseudo console. Its process joins `outer` (Nova's
/// global job in the app) and a job of its own for `kill`.
pub fn spawn(opts: &SpawnOptions, outer: &Job, sink: Sink) -> Result<Pty, String> {
    let cwd = resolve_cwd(&opts.cwd)?;
    let pair = native_pty_system()
        .openpty(size(opts.cols, opts.rows))
        .map_err(|e| format!("could not open a terminal: {e}"))?;

    let file = opts
        .file
        .clone()
        .filter(|f| !f.is_empty())
        .unwrap_or_else(default_shell);
    let mut cmd = CommandBuilder::new(&file);
    cmd.args(&opts.args);
    for (k, v) in &opts.env {
        if env_allowed(k) {
            cmd.env(k, v);
        }
    }
    if let Some(dir) = &cwd {
        cmd.cwd(dir);
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("could not start {file}: {e}"))?;
    // The console must close once the shell ends, so nothing else may keep
    // the slave side alive.
    drop(pair.slave);

    // Join the jobs right away, before the shell has had time to start anything.
    let tree = match child.as_raw_handle() {
        Some(h) => {
            if let Err(e) = outer.assign(h) {
                tracing::warn!(
                    area = "pty",
                    pid = child.process_id().unwrap_or(0),
                    reason = e.as_str(),
                    "could not join the kill-on-close job"
                );
            }
            Job::plain().and_then(|j| j.assign(h).map(|_| j)).ok()
        }
        None => None,
    };
    let pid = child.process_id().unwrap_or(0);
    #[cfg(test)]
    LAST_PID.set(pid);
    let (input_tx, input_rx) = mpsc::channel::<Input>();
    let flow = opts.flow_control.then(|| Arc::new(Flow::default()));
    let pty = Pty {
        pid,
        input: input_tx,
        killer: Mutex::new(child.clone_killer()),
        tree,
        flow: flow.clone(),
    };

    // From here on the shell is running: any failure must end it, or it
    // would live on with nobody able to reach it.
    let connected = (|| {
        fail_point("connect")?;
        let master = pair.master;
        let reader = master
            .try_clone_reader()
            .map_err(|e| format!("could not connect to the terminal: {e}"))?;
        let writer = master
            .take_writer()
            .map_err(|e| format!("could not connect to the terminal: {e}"))?;
        let master: SharedMaster = Arc::new(Mutex::new(Some(master)));

        let (chunk_tx, chunk_rx) = mpsc::sync_channel::<Vec<u8>>(QUEUE_DEPTH);
        let (exit_tx, exit_rx) = mpsc::channel::<i32>();

        let s = sink.clone();
        start_thread(pid, "read", move || read_loop(reader, chunk_tx, s))?;
        let s = sink.clone();
        start_thread(pid, "pump", move || pump(chunk_rx, exit_rx, s, flow))?;
        let m = master.clone();
        start_thread(pid, "wait", move || {
            let code = match child.wait() {
                Ok(status) => status.exit_code() as i32,
                Err(_) => -1,
            };
            // Closing the console ends the output, so the reader finishes.
            // Take it out of the lock first: closing can take a moment.
            let console = m.lock().unwrap_or_else(|e| e.into_inner()).take();
            drop(console);
            let _ = exit_tx.send(code);
        })?;
        start_thread(pid, "input", move || {
            input_loop(input_rx, writer, master, sink)
        })
    })();

    match connected {
        Ok(()) => Ok(pty),
        Err(e) => {
            pty.kill();
            Err(e)
        }
    }
}

fn read_loop(mut reader: Box<dyn Read + Send>, out: SyncSender<Vec<u8>>, sink: Sink) {
    let mut buf = vec![0u8; READ_BYTES];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if out.send(buf[..n].to_vec()).is_err() {
                    break;
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::BrokenPipe => break,
            Err(e) => {
                sink(PtyEvent::Error {
                    message: format!("could not read the terminal: {e}"),
                });
                break;
            }
        }
    }
}

/// Batches output into `Output` events, then sends `Exit` once the reader is
/// done and the shell has ended.
fn pump(chunks: Receiver<Vec<u8>>, exit: Receiver<i32>, sink: Sink, flow: Option<Arc<Flow>>) {
    let mut pending: Vec<u8> = Vec::new();
    // When the last Output went out; None means long enough ago.
    let mut last: Option<Instant> = None;
    let mut stalled = false;

    let mut send = |bytes: &[u8]| {
        if bytes.is_empty() {
            return;
        }
        if let Some(f) = &flow {
            if f.wait_room() && !stalled {
                stalled = true;
                tracing::debug!(
                    area = "pty",
                    "the page stopped acknowledging output; sending anyway"
                );
            }
            // the unit is a byte (the page acknowledges `byteLength`);
            // counted before it goes, so an acknowledgement never comes first
            f.sent(bytes.len());
        }
        sink(PtyEvent::Output(bytes.to_vec()));
    };

    loop {
        // A full batch goes out at once.
        while pending.len() >= BATCH_BYTES {
            let rest = pending.split_off(BATCH_BYTES);
            send(&pending);
            pending = rest;
            last = Some(Instant::now());
        }
        let got = if pending.is_empty() {
            chunks.recv().map_err(|_| RecvTimeoutError::Disconnected)
        } else {
            let now = Instant::now();
            let due = last.map_or(now, |t| t + BATCH_INTERVAL);
            if due <= now {
                Err(RecvTimeoutError::Timeout)
            } else {
                chunks.recv_timeout(due - now)
            }
        };
        match got {
            Ok(bytes) => pending.extend_from_slice(&bytes),
            Err(RecvTimeoutError::Timeout) => {
                send(&pending);
                pending.clear();
                last = Some(Instant::now());
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    while !pending.is_empty() {
        let rest = pending.split_off(pending.len().min(BATCH_BYTES));
        send(&pending);
        pending = rest;
    }
    // The waiter sends the code once the shell has ended (the output only
    // ends after that, when it closes the console).
    let exit_code = exit.recv().unwrap_or(-1);
    sink(PtyEvent::Exit { exit_code });
}

fn input_loop(
    input: Receiver<Input>,
    mut writer: Box<dyn Write + Send>,
    master: SharedMaster,
    sink: Sink,
) {
    let mut write_failed = false;
    for msg in input {
        match msg {
            Input::Write(bytes) => {
                if write_failed {
                    continue;
                }
                if let Err(e) = writer.write_all(&bytes).and_then(|_| writer.flush()) {
                    write_failed = true;
                    // Once the shell has ended the console is gone; a failed
                    // write then is expected, not worth showing.
                    let open = master.lock().unwrap_or_else(|e| e.into_inner()).is_some();
                    if open {
                        sink(PtyEvent::Error {
                            message: format!("could not write to the terminal: {e}"),
                        });
                    }
                }
            }
            Input::Resize(cols, rows) => {
                let guard = master.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(Err(e)) = guard.as_ref().map(|m| m.resize(size(cols, rows))) {
                    sink(PtyEvent::Error {
                        message: format!("could not resize the terminal: {e}"),
                    });
                }
            }
        }
    }
}

/// How often a terminal with output reports its throughput.
const METER_WINDOW: Duration = Duration::from_secs(60);

/// Output counters for one terminal (sizes and counts only, never text).
struct Meter {
    started: Instant,
    window: Instant,
    win_bytes: u64,
    win_msgs: u64,
    bytes: u64,
    msgs: u64,
}

impl Meter {
    fn new(now: Instant) -> Meter {
        Meter {
            started: now,
            window: now,
            win_bytes: 0,
            win_msgs: 0,
            bytes: 0,
            msgs: 0,
        }
    }

    /// Counts one `Output` event. Once a minute has passed since the window
    /// started, returns the window's (bytes, messages) and starts a new one.
    fn data(&mut self, bytes: usize, now: Instant) -> Option<(u64, u64)> {
        self.win_bytes += bytes as u64;
        self.win_msgs += 1;
        self.bytes += bytes as u64;
        self.msgs += 1;
        if now.duration_since(self.window) < METER_WINDOW {
            return None;
        }
        let out = (self.win_bytes, self.win_msgs);
        self.window = now;
        self.win_bytes = 0;
        self.win_msgs = 0;
        Some(out)
    }

    /// (bytes, messages, seconds) since the terminal started.
    fn totals(&self, now: Instant) -> (u64, u64, u64) {
        (
            self.bytes,
            self.msgs,
            now.duration_since(self.started).as_secs(),
        )
    }
}

// ---- Tauri commands -------------------------------------------------------

type Live = Arc<Mutex<HashMap<u32, Arc<Pty>>>>;

/// Live terminals by id. Removed when they exit, are killed, or their window
/// stops listening.
#[derive(Default)]
pub struct Ptys {
    next: AtomicU32,
    live: Live,
}

impl Ptys {
    /// Every live terminal's shell, as process id to terminal id (dev servers:
    /// a listening process under one of them belongs to that window).
    pub fn shells(&self) -> HashMap<u32, u32> {
        self.live
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|(_, p)| p.pid != 0)
            .map(|(id, p)| (p.pid, *id))
            .collect()
    }

    /// Ends every terminal, with all it started: the page that showed them is
    /// gone. A channel to a page whose process ended still takes events, so
    /// `start_tracked` does not notice, and the programs (agents too) would go
    /// on working where nobody sees them. Gives how many there were.
    pub fn end_all(&self) -> usize {
        // Taken out first: a pump that sends its `Exit` needs the lock.
        let all = std::mem::take(&mut *self.live.lock().unwrap_or_else(|e| e.into_inner()));
        for pty in all.values() {
            pty.kill();
        }
        all.len()
    }

    fn get(&self, id: u32) -> Result<Arc<Pty>, String> {
        self.live
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("no terminal {id}"))
    }
}

/// Logs what a terminal event says about the terminal (sizes, counts and
/// exit codes; never its text).
fn log_event(id: u32, event: &PtyEvent, meter: &Mutex<Meter>) {
    let now = Instant::now();
    let mut m = meter.lock().unwrap_or_else(|e| e.into_inner());
    match event {
        PtyEvent::Output(raw) => {
            if let Some((bytes, msgs)) = m.data(raw.len(), now) {
                tracing::info!(
                    area = "pty",
                    id = id,
                    bytes = bytes,
                    msgs = msgs,
                    "output last minute"
                );
            }
        }
        PtyEvent::Exit { exit_code } => {
            let (bytes, msgs, secs) = m.totals(now);
            tracing::info!(
                area = "pty",
                id = id,
                code = exit_code,
                secs = secs,
                bytes = bytes,
                msgs = msgs,
                "exit"
            );
        }
        PtyEvent::Error { message } => {
            tracing::error!(
                area = "pty",
                id = id,
                reason = message.as_str(),
                "terminal error"
            );
        }
    }
}

/// The program's file name, without its folder (`pwsh.exe`).
fn program_name(file: &Option<String>) -> String {
    match file.as_deref().filter(|f| !f.is_empty()) {
        Some(f) => Path::new(f)
            .file_name()
            .map_or_else(|| f.to_string(), |n| n.to_string_lossy().into_owned()),
        None => "default".into(),
    }
}

/// Starts a terminal and keeps it in `live` under `id` until it exits.
/// `deliver` passes an event on and returns false when nobody can receive it
/// any more (the window closed or reloaded): the terminal is then ended and
/// forgotten, since nothing could ever reach it again.
fn start_tracked(
    live: &Live,
    id: u32,
    opts: &SpawnOptions,
    outer: &Job,
    deliver: impl Fn(PtyEvent) -> bool + Send + Sync + 'static,
) -> Result<(), String> {
    let exited = Arc::new(AtomicBool::new(false));
    let orphaned = Arc::new(AtomicBool::new(false));
    let meter = Mutex::new(Meter::new(Instant::now()));
    let sink: Sink = {
        let live = live.clone();
        let exited = exited.clone();
        let orphaned = orphaned.clone();
        Arc::new(move |event: PtyEvent| {
            let is_exit = matches!(event, PtyEvent::Exit { .. });
            log_event(id, &event, &meter);
            let delivered = deliver(event);
            if is_exit {
                exited.store(true, Ordering::SeqCst);
            }
            if !delivered && !orphaned.swap(true, Ordering::SeqCst) {
                tracing::warn!(
                    area = "pty",
                    id = id,
                    "window stopped listening, terminal ended"
                );
            }
            if is_exit || !delivered {
                let pty = live.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                if let (false, Some(pty)) = (delivered, pty) {
                    pty.kill();
                }
            }
        })
    };
    let pty = Arc::new(spawn(opts, outer, sink)?);
    let mut map = live.lock().unwrap_or_else(|e| e.into_inner());
    // The flags are set before the sink takes the lock, so whichever side
    // comes second sees what the other did.
    if orphaned.load(Ordering::SeqCst) {
        drop(map);
        pty.kill();
    } else if !exited.load(Ordering::SeqCst) {
        map.insert(id, pty);
    }
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // a Tauri command's arguments are the page's named fields
pub async fn pty_spawn(
    state: tauri::State<'_, Ptys>,
    file: Option<String>,
    args: Vec<String>,
    cwd: String,
    cols: u16,
    rows: u16,
    env: Option<std::collections::HashMap<String, String>>,
    on_event: Channel<InvokeResponseBody>,
) -> Result<u32, String> {
    let id = state.next.fetch_add(1, Ordering::Relaxed) + 1;
    let live = state.live.clone();
    let opts = SpawnOptions {
        file,
        args,
        cwd,
        cols,
        rows,
        env: env
            .unwrap_or_default()
            .into_iter()
            .filter(|(k, _)| env_allowed(k))
            .collect(),
        // the page acknowledges what xterm has parsed (pty_ack)
        flow_control: true,
    };
    tauri::async_runtime::spawn_blocking(move || {
        timed_with("pty", "spawn", OkLevel::Info, |kv| {
            kv.num("id", id)
                .str("shell", &program_name(&opts.file))
                .num("args", opts.args.len())
                .str("cwd", &opts.cwd)
                .num("cols", opts.cols)
                .num("rows", opts.rows);
            start_tracked(&live, id, &opts, job::global(), move |event| {
                // output goes as raw bytes (an ArrayBuffer in the page),
                // exit and error as the same JSON as before
                let body = match event {
                    PtyEvent::Output(bytes) => InvokeResponseBody::Raw(bytes),
                    other => match serde_json::to_string(&other) {
                        Ok(json) => InvokeResponseBody::Json(json),
                        Err(_) => return true,
                    },
                };
                on_event.send(body).is_ok()
            })?;
            Ok(id)
        })
    })
    .await
    .map_err(|e| {
        tracing::error!(
            area = "pty",
            reason = e.to_string().as_str(),
            "spawn worker failed"
        );
        format!("could not start the terminal: {e}")
    })?
}

// Sync commands run on the main thread; these only queue work or make one
// quick system call, so they never wait on a shell.

#[tauri::command]
pub fn pty_write(state: tauri::State<'_, Ptys>, id: u32, data: String) -> Result<(), String> {
    // One call per keystroke: only failures and slow calls are logged, and
    // never what was typed.
    timed_with("pty", "write", OkLevel::Silent, |kv| {
        kv.num("id", id);
        state.get(id)?.write(&data)
    })
}

#[tauri::command]
pub fn pty_resize(
    state: tauri::State<'_, Ptys>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    timed_with("pty", "resize", OkLevel::Debug, |kv| {
        kv.num("id", id).num("cols", cols).num("rows", rows);
        state.get(id)?.resize(cols, rows)
    })
}

/// The page has parsed `units` (UTF-16 code units) of this terminal's output.
/// Called a few times a second while output flows; never logged.
#[tauri::command]
pub fn pty_ack(state: tauri::State<'_, Ptys>, id: u32, units: usize) {
    if let Ok(pty) = state.get(id) {
        pty.ack(units);
    }
}

#[tauri::command]
pub fn pty_kill(state: tauri::State<'_, Ptys>, id: u32) -> Result<(), String> {
    timed_with("pty", "kill", OkLevel::Info, |kv| {
        kv.num("id", id);
        let pty = state
            .live
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id)
            .ok_or_else(|| format!("no terminal {id}"))?;
        pty.kill();
        Ok(())
    })
}

#[cfg(test)]
thread_local! {
    static FAIL_AT: std::cell::Cell<Option<&'static str>> = const { std::cell::Cell::new(None) };
    static LAST_PID: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::{self, Receiver};
    use std::time::{Duration, Instant};

    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject,
    };

    fn opts(file: &str, args: &[&str], cwd: &str) -> SpawnOptions {
        SpawnOptions {
            file: Some(file.to_string()),
            args: args.iter().map(|s| s.to_string()).collect(),
            cwd: cwd.to_string(),
            cols: 200,
            rows: 50,
            env: Vec::new(),
            flow_control: false,
        }
    }

    #[test]
    fn flow_waits_for_acknowledgements_and_resumes() {
        let flow = Arc::new(Flow::default());
        flow.sent(FLOW_HIGH + 10);
        let f = flow.clone();
        let t0 = Instant::now();
        let waiter = std::thread::spawn(move || f.wait_room());
        std::thread::sleep(Duration::from_millis(300));
        assert!(!waiter.is_finished(), "waits while over the mark");
        flow.ack(100);
        let stalled = waiter.join().unwrap();
        assert!(!stalled);
        assert!(t0.elapsed() >= Duration::from_millis(300));
        assert_eq!(flow.inflight(), FLOW_HIGH - 90);
    }

    #[test]
    fn flow_gives_up_on_a_stalled_page_and_never_waits_once_closed() {
        let flow = Flow::default();
        flow.sent(FLOW_HIGH * 2);
        let t0 = Instant::now();
        assert!(flow.wait_room(), "a page that acknowledges nothing stalls");
        assert!(t0.elapsed() >= FLOW_STALL && t0.elapsed() < FLOW_STALL * 2);
        flow.close();
        let t1 = Instant::now();
        assert!(!flow.wait_room());
        assert!(t1.elapsed() < Duration::from_millis(50));
    }

    #[test]
    fn pump_holds_output_until_the_page_catches_up() {
        // 4 MB of output and a page that acknowledges once: the pump sends a
        // little over FLOW_HIGH, waits, and after the acknowledgement as much again
        let (chunk_tx, chunk_rx) = mpsc::sync_channel::<Vec<u8>>(QUEUE_DEPTH);
        let (exit_tx, exit_rx) = mpsc::channel::<i32>();
        let (sink, rx) = sink();
        let flow = Arc::new(Flow::default());
        let f = flow.clone();
        let pump = std::thread::spawn(move || pump(chunk_rx, exit_rx, sink, Some(f)));
        let feeder = std::thread::spawn(move || {
            for _ in 0..64 {
                if chunk_tx.send(vec![b'x'; 64 * 1024]).is_err() {
                    break;
                }
            }
        });
        std::thread::sleep(Duration::from_millis(500));
        let sent = |rx: &Receiver<PtyEvent>| -> usize {
            rx.try_iter()
                .map(|e| match e {
                    PtyEvent::Output(b) => b.len(),
                    _ => 0,
                })
                .sum()
        };
        let first = sent(&rx);
        assert!(
            first > FLOW_HIGH && first <= FLOW_HIGH + BATCH_BYTES,
            "sent {first}"
        );
        flow.ack(1024 * 1024);
        std::thread::sleep(Duration::from_millis(500));
        let second = sent(&rx);
        // everything was acknowledged: up to the mark again, then it waits
        assert!(
            second > FLOW_HIGH && second <= FLOW_HIGH + BATCH_BYTES,
            "then {second}"
        );
        // the terminal ends: the rest goes out without waiting
        flow.close();
        feeder.join().unwrap();
        exit_tx.send(0).unwrap();
        pump.join().unwrap();
        assert_eq!(first + second + sent(&rx), 64 * 64 * 1024);
    }

    #[test]
    fn only_nova_variables_reach_a_shell() {
        assert!(env_allowed("NOVA_AGENT_ID"));
        assert!(env_allowed("NOVA_AGENT_DIR"));
        // the two a shell needs to start in its folder without a command
        assert!(env_allowed("CHERE_INVOKING"));
        assert!(env_allowed("VSCMD_START_DIR"));
        assert!(env_allowed("OPENCODE_CONFIG_CONTENT"));
        assert!(env_allowed("CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS"));
        for bad in [
            "PATH",
            "NOVA_",
            "nova_x",
            "NOVA_a",
            "NOVA_X-Y",
            "COMSPEC",
            "",
            "chere_invoking",
            "VSCMD_START_DIR ",
            "VSCMD_ARG_HOST_ARCH",
        ] {
            assert!(!env_allowed(bad), "{bad}");
        }
    }

    fn sink() -> (Sink, Receiver<PtyEvent>) {
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        let sink: Sink = Arc::new(move |e| {
            let _ = tx.lock().unwrap().send(e);
        });
        (sink, rx)
    }

    /// What a pty sent until it exited (or `limit` passed).
    #[derive(Default, Debug)]
    struct Seen {
        bytes: Vec<u8>,
        text: String,
        data_count: usize,
        exit: Option<i32>,
        errors: Vec<String>,
        after_exit: usize,
    }

    /// Plays the terminal's part: ConPTY asks where the cursor is (`ESC[6n`)
    /// before it shows anything, and waits for the answer. xterm.js answers
    /// in the app; here the tests do.
    fn answer(pty: &Pty, text: &str) {
        for _ in 0..text.matches("[6n").count() {
            pty.write("[1;1R").unwrap();
        }
    }

    fn collect(pty: &Pty, rx: &Receiver<PtyEvent>, limit: Duration) -> Seen {
        let until = Instant::now() + limit;
        let mut seen = Seen::default();
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let wait = if seen.exit.is_some() {
                // Make sure nothing follows Exit.
                Duration::from_millis(200).min(left)
            } else {
                left
            };
            match rx.recv_timeout(wait) {
                Ok(PtyEvent::Output(b)) => {
                    let text = String::from_utf8_lossy(&b);
                    answer(pty, &text);
                    if seen.exit.is_some() {
                        seen.after_exit += 1;
                    }
                    seen.data_count += 1;
                    seen.bytes.extend_from_slice(&b);
                }
                Ok(PtyEvent::Exit { exit_code }) => {
                    if seen.exit.is_some() {
                        seen.after_exit += 1;
                    }
                    seen.exit = Some(exit_code);
                }
                Ok(PtyEvent::Error { message }) => seen.errors.push(message),
                Err(_) => {
                    seen.text = String::from_utf8_lossy(&seen.bytes).into_owned();
                    return seen;
                }
            }
        }
    }

    /// Reads until the visible text contains `needle`.
    fn wait_for(pty: &Pty, rx: &Receiver<PtyEvent>, needle: &str, limit: Duration) -> String {
        let until = Instant::now() + limit;
        let mut text = String::new();
        while Instant::now() < until {
            let left = until.saturating_duration_since(Instant::now());
            if let Ok(PtyEvent::Output(b)) = rx.recv_timeout(left) {
                let t = String::from_utf8_lossy(&b);
                answer(pty, &t);
                text.push_str(&t);
                if strip_vt(&text).contains(needle) {
                    return text;
                }
            }
        }
        panic!("never saw {needle:?}; got {:?}", strip_vt(&text));
    }

    /// Removes VT escape sequences (CSI, OSC and two-byte escapes).
    fn strip_vt(s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        let mut it = s.chars().peekable();
        while let Some(c) = it.next() {
            if c != '\x1b' {
                out.push(c);
                continue;
            }
            match it.next() {
                Some('[') => {
                    for c in it.by_ref() {
                        if ('\x40'..='\x7e').contains(&c) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    while let Some(c) = it.next() {
                        if c == '\x07' {
                            break;
                        }
                        if c == '\x1b' {
                            it.next();
                            break;
                        }
                    }
                }
                _ => {}
            }
        }
        out
    }

    /// Process ids whose parent is `parent` and whose image is `exe`.
    fn children_named(parent: u32, exe: &str) -> Vec<u32> {
        let mut found = Vec::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).unwrap();
            let mut e = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            let mut ok = Process32FirstW(snap, &mut e).is_ok();
            while ok {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(0);
                let name = String::from_utf16_lossy(&e.szExeFile[..len]);
                if e.th32ParentProcessID == parent && name.eq_ignore_ascii_case(exe) {
                    found.push(e.th32ProcessID);
                }
                ok = Process32NextW(snap, &mut e).is_ok();
            }
            let _ = CloseHandle(snap);
        }
        found
    }

    /// True when the process has ended within `ms` (or is already gone).
    fn ends_within(pid: u32, ms: u32) -> bool {
        unsafe {
            match OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                Err(_) => true,
                Ok(h) => {
                    let r = WaitForSingleObject(h, ms);
                    let _ = CloseHandle(h);
                    r == WAIT_OBJECT_0
                }
            }
        }
    }

    /// Waits for a ping started by `parent` to show up.
    fn ping_children(parent: u32) -> Vec<u32> {
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            let pings = children_named(parent, "PING.EXE");
            if !pings.is_empty() || Instant::now() > until {
                return pings;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn meter_reports_once_a_minute_while_output_flows() {
        let t0 = Instant::now();
        let mut m = Meter::new(t0);
        assert_eq!(m.data(100, t0 + Duration::from_secs(1)), None);
        assert_eq!(m.data(50, t0 + Duration::from_secs(30)), None);
        assert_eq!(m.data(10, t0 + Duration::from_secs(61)), Some((160, 3)));
        assert_eq!(m.data(5, t0 + Duration::from_secs(62)), None);
        assert_eq!(m.data(5, t0 + Duration::from_secs(150)), Some((10, 2)));
        assert_eq!(m.totals(t0 + Duration::from_secs(200)), (170, 5, 200));
    }

    #[test]
    fn events_serialize_as_contract() {
        let j = |e: PtyEvent| serde_json::to_value(e).unwrap();
        assert_eq!(
            j(PtyEvent::Exit { exit_code: 3 }),
            serde_json::json!({"event": "exit", "data": {"exitCode": 3}})
        );
        assert_eq!(
            j(PtyEvent::Error {
                message: "x".into()
            }),
            serde_json::json!({"event": "error", "data": {"message": "x"}})
        );
    }

    #[test]
    fn default_shell_is_powershell() {
        let s = default_shell().to_lowercase();
        assert!(
            s.ends_with("pwsh.exe") || s.ends_with("powershell.exe"),
            "{s}"
        );
    }

    #[test]
    fn spawn_echo_streams_text_then_exit() {
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "echo", "hello"], ""),
            crate::job::global(),
            sink,
        )
        .unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        assert!(strip_vt(&seen.text).contains("hello"), "{seen:?}");
        assert_eq!(seen.exit, Some(0), "{seen:?}");
        assert_eq!(seen.after_exit, 0, "events after Exit: {seen:?}");
    }

    #[test]
    fn spawn_in_cwd_with_spaces() {
        let dir = tempfile::tempdir().unwrap();
        let spaced = dir.path().join("has some spaces");
        std::fs::create_dir(&spaced).unwrap();
        let cwd = spaced.to_string_lossy().into_owned();
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "cd"], &cwd),
            crate::job::global(),
            sink,
        )
        .unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        let text = strip_vt(&seen.text).to_lowercase();
        assert!(text.contains(&cwd.to_lowercase()), "{text:?}");
        assert_eq!(seen.exit, Some(0));
    }

    #[test]
    fn spawn_in_non_latin_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let hebrew = dir.path().join("שלום עולם");
        std::fs::create_dir(&hebrew).unwrap();
        std::fs::write(hebrew.join("marker-file.txt"), "x").unwrap();
        let cwd = hebrew.to_string_lossy().into_owned();
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "dir", "/b"], &cwd),
            crate::job::global(),
            sink,
        )
        .unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        assert!(strip_vt(&seen.text).contains("marker-file.txt"), "{seen:?}");
        assert_eq!(seen.exit, Some(0));
    }

    #[test]
    fn spawn_in_cwd_over_259_characters() {
        let dir = tempfile::tempdir().unwrap();
        let mut long = dir.path().to_path_buf();
        for i in 0..5 {
            long.push(format!("folder-{}-{i}", "x".repeat(50)));
        }
        let cwd = long.to_string_lossy().into_owned();
        assert!(cwd.chars().count() > 259, "{}", cwd.len());
        std::fs::create_dir_all(crate::fsops::long_path(&cwd)).unwrap();
        let marker = long.join("marker-file.txt");
        std::fs::write(crate::fsops::long_path(&marker.to_string_lossy()), "x").unwrap();
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "dir", "/b"], &cwd),
            crate::job::global(),
            sink,
        )
        .unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        assert!(strip_vt(&seen.text).contains("marker-file.txt"), "{seen:?}");
        assert_eq!(seen.exit, Some(0));
    }

    #[test]
    fn spawn_in_missing_cwd_fails_instead_of_using_home() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("not here");
        let cwd = missing.to_string_lossy().into_owned();
        let (missing_sink, _rx) = sink();
        let err = spawn(
            &opts("cmd.exe", &["/c", "cd"], &cwd),
            crate::job::global(),
            missing_sink,
        )
        .err()
        .expect("spawn in a missing folder should fail");
        assert!(err.contains(&cwd), "{err}");
        // A file is not a folder either.
        let file = dir.path().join("file.txt");
        std::fs::write(&file, "x").unwrap();
        let (file_sink, _file_rx) = sink();
        let path = file.to_string_lossy().into_owned();
        let r = spawn(
            &opts("cmd.exe", &["/c", "cd"], &path),
            crate::job::global(),
            file_sink,
        );
        assert!(r.is_err());
    }

    #[test]
    fn setup_failure_after_start_kills_the_shell() {
        for stage in ["connect", "read", "pump", "wait", "input"] {
            FAIL_AT.set(Some(stage));
            let (sink, _rx) = sink();
            let r = spawn(
                &opts("PING.EXE", &["-t", "127.0.0.1"], ""),
                crate::job::global(),
                sink,
            );
            FAIL_AT.set(None);
            assert!(r.is_err(), "{stage}: spawn should fail");
            let pid = LAST_PID.get();
            assert!(pid != 0, "{stage}: no pid recorded");
            assert!(ends_within(pid, 3_000), "{stage}: shell {pid} still alive");
        }
    }

    #[test]
    fn end_all_ends_every_terminal_and_what_it_started() {
        let ptys = Ptys::default();
        assert_eq!(ptys.end_all(), 0);
        let mut pids = Vec::new();
        for id in [1, 2] {
            let (tx, rx) = mpsc::channel();
            let tx = std::sync::Mutex::new(tx);
            start_tracked(
                &ptys.live,
                id,
                &opts("cmd.exe", &["/c", "ping", "-t", "127.0.0.1"], ""),
                crate::job::global(),
                // like the channel to a page that is gone: it always takes the event
                move |e| {
                    let _ = tx.lock().unwrap().send(e);
                    true
                },
            )
            .unwrap();
            let pty = ptys.get(id).unwrap();
            wait_for(&pty, &rx, "127.0.0.1", Duration::from_secs(10));
            let pings = ping_children(pty.pid());
            assert!(!pings.is_empty());
            pids.push(pty.pid());
            pids.extend(pings);
        }
        assert_eq!(ptys.end_all(), 2);
        assert!(ptys.shells().is_empty());
        for p in pids {
            assert!(ends_within(p, 3_000), "process {p} still alive");
        }
    }

    #[test]
    fn undeliverable_event_kills_and_forgets_the_terminal() {
        let live: Live = Arc::default();
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        let broken = Arc::new(AtomicBool::new(false));
        let gone = broken.clone();
        start_tracked(
            &live,
            7,
            &opts("cmd.exe", &["/c", "ping", "-t", "127.0.0.1"], ""),
            crate::job::global(),
            move |e| {
                if gone.load(Ordering::SeqCst) {
                    return false; // the window that listened is gone
                }
                tx.lock().unwrap().send(e).is_ok()
            },
        )
        .unwrap();
        let pty = live
            .lock()
            .unwrap()
            .get(&7)
            .cloned()
            .expect("terminal tracked");
        wait_for(&pty, &rx, "127.0.0.1", Duration::from_secs(10));
        let pings = ping_children(pty.pid());
        assert!(!pings.is_empty());
        broken.store(true, Ordering::SeqCst);
        // ping prints once a second; that next event cannot be delivered.
        let until = Instant::now() + Duration::from_secs(5);
        while live.lock().unwrap().contains_key(&7) && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(
            !live.lock().unwrap().contains_key(&7),
            "terminal still tracked"
        );
        assert!(ends_within(pty.pid(), 3_000), "cmd still alive");
        for p in pings {
            assert!(ends_within(p, 3_000), "PING.EXE {p} still alive");
        }
    }

    #[test]
    fn burst_is_batched_and_ordered() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("lines.txt");
        let body: String = (1..=50_000).map(|n| format!("row{n}.\r\n")).collect();
        std::fs::write(&file, body).unwrap();
        let (sink, rx) = sink();
        let path = file.to_string_lossy().into_owned();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "type", &path], ""),
            crate::job::global(),
            sink,
        )
        .unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(60));
        assert_eq!(seen.exit, Some(0));
        let text = strip_vt(&seen.text);
        let mut numbers = Vec::new();
        let mut rest = text.as_str();
        while let Some(at) = rest.find("row") {
            rest = &rest[at + 3..];
            let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if rest[digits.len()..].starts_with('.') {
                numbers.push(digits.parse::<u32>().unwrap());
            }
        }
        assert_eq!(numbers.len(), 50_000, "lines received");
        assert!(
            numbers.iter().enumerate().all(|(i, n)| *n == i as u32 + 1),
            "out of order"
        );
        assert!(seen.data_count < 5_000, "{} Data messages", seen.data_count);
    }

    #[test]
    fn utf8_split_is_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shalom.txt");
        let line = ["שלום"; 10].join(" ");
        let body: String = (0..2_000).map(|_| format!("{line}\r\n")).collect();
        std::fs::write(&file, body).unwrap();
        let path = file.to_string_lossy().into_owned();
        let (sink, rx) = sink();
        // PowerShell writes through the console's Unicode API, so the console
        // itself never splits a character (cmd's `type` under code page 65001
        // does, and the console then emits U+FFFD on its own). ConPTY turns
        // it into a UTF-8 stream of about 200 KB that reaches the reader in
        // pieces, split wherever the pipe reads end.
        let script = format!("Get-Content -Encoding UTF8 -Raw '{path}' | Write-Host -NoNewline");
        let pty = spawn(
            &opts(
                "powershell.exe",
                &[
                    "-NoLogo",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    &script,
                ],
                "",
            ),
            crate::job::global(),
            sink,
        )
        .unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(60));
        assert_eq!(seen.exit, Some(0));
        assert!(
            !seen.text.contains('\u{fffd}'),
            "replacement character in output"
        );
        let text = strip_vt(&seen.text);
        assert_eq!(
            text.matches("שלום").count(),
            20_000,
            "{:?}",
            text.chars().take(300).collect::<String>()
        );
    }

    // ConPTY tends to hand over whole frames, so the test above may never see
    // a read end inside a character. Here the pump gets the same kind of text
    // in 7-byte reads (splitting most characters), fast enough to fill whole
    // batches, which split characters too.
    #[test]
    fn pump_passes_every_byte_in_order_across_reads_and_batches() {
        let original: String = (0..40_000).map(|i| format!("שלום{i} ")).collect();
        let (chunk_tx, chunk_rx) = mpsc::sync_channel::<Vec<u8>>(QUEUE_DEPTH);
        let (exit_tx, exit_rx) = mpsc::channel::<i32>();
        let (sink, rx) = sink();
        let pump = std::thread::spawn(move || pump(chunk_rx, exit_rx, sink, None));
        for piece in original.as_bytes().chunks(7) {
            chunk_tx.send(piece.to_vec()).unwrap();
        }
        drop(chunk_tx);
        exit_tx.send(0).unwrap();
        pump.join().unwrap();

        let events: Vec<PtyEvent> = rx.try_iter().collect();
        assert_eq!(events.last(), Some(&PtyEvent::Exit { exit_code: 0 }));
        let mut bytes = Vec::new();
        for e in &events[..events.len() - 1] {
            let PtyEvent::Output(b) = e else {
                panic!("unexpected {e:?}")
            };
            assert!(b.len() <= BATCH_BYTES, "batch of {} bytes", b.len());
            bytes.extend_from_slice(b);
        }
        // raw bytes: a character may be split between batches, the page's xterm joins it
        assert_eq!(bytes, original.as_bytes());
        assert!(events.len() < 200, "{} events", events.len());
    }

    #[test]
    fn write_reaches_shell_and_exit_ends_it() {
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/q", "/k"], ""),
            crate::job::global(),
            sink,
        )
        .unwrap();
        pty.resize(120, 40).unwrap();
        // The caret keeps "marker42" out of the echoed command line.
        pty.write("echo mark^er42\r\n").unwrap();
        wait_for(&pty, &rx, "marker42", Duration::from_secs(10));
        pty.write("exit 7\r\n").unwrap();
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        assert_eq!(seen.exit, Some(7), "{seen:?}");
    }

    #[test]
    fn kill_ends_process_tree() {
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "ping", "-t", "127.0.0.1"], ""),
            crate::job::global(),
            sink,
        )
        .unwrap();
        wait_for(&pty, &rx, "127.0.0.1", Duration::from_secs(10));
        let pings = ping_children(pty.pid());
        assert!(!pings.is_empty(), "no ping under cmd {}", pty.pid());
        pty.kill();
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        assert!(seen.exit.is_some(), "no Exit after kill: {seen:?}");
        assert!(ends_within(pty.pid(), 3_000), "cmd still alive");
        for p in pings {
            assert!(ends_within(p, 3_000), "PING.EXE {p} still alive");
        }
    }

    #[test]
    fn job_kills_children_on_drop() {
        let outer = Job::new().unwrap();
        let (sink, rx) = sink();
        let pty = spawn(
            &opts("cmd.exe", &["/c", "ping", "-t", "127.0.0.1"], ""),
            &outer,
            sink,
        )
        .unwrap();
        wait_for(&pty, &rx, "127.0.0.1", Duration::from_secs(10));
        let pings = ping_children(pty.pid());
        assert!(!pings.is_empty(), "no ping under cmd {}", pty.pid());
        drop(outer);
        assert!(ends_within(pty.pid(), 3_000), "cmd still alive");
        for p in pings {
            assert!(ends_within(p, 3_000), "PING.EXE {p} still alive");
        }
        let seen = collect(&pty, &rx, Duration::from_secs(10));
        assert!(seen.exit.is_some(), "no Exit after job closed: {seen:?}");
    }
}
