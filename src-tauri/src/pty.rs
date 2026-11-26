//! Terminals: shells running in a Windows pseudo console (ConPTY).
//!
//! Each terminal has threads of its own:
//! - the reader, which reads the console output and hands it to the pump;
//! - the pump, which batches that output into `Data` events (at most one per
//!   8 ms, or one per 64 KiB, whichever comes first), keeps UTF-8 characters
//!   split across reads whole, and sends `Exit` after the last `Data`;
//! - the waiter, which waits for the shell to end and then closes the console,
//!   so the reader reaches the end of the output;
//! - the input thread, which applies writes and resizes in the order they
//!   arrive, so a Tauri command never waits on the console.
//!
//! Every shell joins Helm's kill-on-close job and a job of its own, so `kill`
//! ends the shell and everything it started.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::ipc::Channel;

use crate::job::{self, Job};

/// Longest a `Data` event waits to collect more output.
const BATCH_INTERVAL: Duration = Duration::from_millis(8);
/// Most bytes in one `Data` event.
const BATCH_BYTES: usize = 64 * 1024;
/// Read size for the console output pipe.
const READ_BYTES: usize = 64 * 1024;
/// Reads queued between the reader and the pump. When it is full the reader
/// waits, which in turn makes the shell wait: back pressure, not unbounded memory.
const QUEUE_DEPTH: usize = 64;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
pub enum PtyEvent {
    #[serde(rename_all = "camelCase")]
    Data { text: String },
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
    /// Working folder; empty (or missing) means the user's home folder.
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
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
        let ended = self.tree.as_ref().is_some_and(|t| t.terminate(1).is_ok());
        if !ended {
            let mut k = self.killer.lock().unwrap_or_else(|e| e.into_inner());
            let _ = k.kill();
        }
    }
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

fn start_thread(pid: u32, name: &str, f: impl FnOnce() + Send + 'static) -> Result<(), String> {
    thread::Builder::new()
        .name(format!("pty-{pid}-{name}"))
        .spawn(f)
        .map(|_| ())
        .map_err(|e| format!("could not start a terminal thread: {e}"))
}

/// Starts a shell in a new pseudo console. Its process joins `outer` (Helm's
/// global job in the app) and a job of its own for `kill`.
pub fn spawn(opts: &SpawnOptions, outer: &Job, sink: Sink) -> Result<Pty, String> {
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
    if !opts.cwd.is_empty() && Path::new(&opts.cwd).is_dir() {
        cmd.cwd(&opts.cwd);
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
                eprintln!("helm: {e}");
            }
            Job::plain().and_then(|j| j.assign(h).map(|_| j)).ok()
        }
        None => None,
    };
    let pid = child.process_id().unwrap_or(0);
    let killer = child.clone_killer();

    let master = pair.master;
    let (reader, writer) = match (master.try_clone_reader(), master.take_writer()) {
        (Ok(r), Ok(w)) => (r, w),
        (Err(e), _) | (_, Err(e)) => {
            let _ = child.kill();
            return Err(format!("could not connect to the terminal: {e}"));
        }
    };
    let master: SharedMaster = Arc::new(Mutex::new(Some(master)));

    let (chunk_tx, chunk_rx) = mpsc::sync_channel::<Vec<u8>>(QUEUE_DEPTH);
    let (exit_tx, exit_rx) = mpsc::channel::<i32>();
    let (input_tx, input_rx) = mpsc::channel::<Input>();

    let s = sink.clone();
    start_thread(pid, "read", move || read_loop(reader, chunk_tx, s))?;
    let s = sink.clone();
    start_thread(pid, "pump", move || pump(chunk_rx, exit_rx, s))?;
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
    })?;

    Ok(Pty {
        pid,
        input: input_tx,
        killer: Mutex::new(killer),
        tree,
    })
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

/// Batches output into `Data` events, then sends `Exit` once the reader is
/// done and the shell has ended.
fn pump(chunks: Receiver<Vec<u8>>, exit: Receiver<i32>, sink: Sink) {
    let mut pending: Vec<u8> = Vec::new();
    let mut carry = Utf8Carry::default();
    // When the last Data went out; None means long enough ago.
    let mut last: Option<Instant> = None;

    let send = |bytes: &[u8], carry: &mut Utf8Carry| {
        let text = carry.push(bytes);
        if !text.is_empty() {
            sink(PtyEvent::Data { text });
        }
    };

    loop {
        // A full batch goes out at once.
        while pending.len() >= BATCH_BYTES {
            let rest = pending.split_off(BATCH_BYTES);
            send(&pending, &mut carry);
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
                send(&pending, &mut carry);
                pending.clear();
                last = Some(Instant::now());
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    while !pending.is_empty() {
        let rest = pending.split_off(pending.len().min(BATCH_BYTES));
        send(&pending, &mut carry);
        pending = rest;
    }
    let tail = carry.finish();
    if !tail.is_empty() {
        sink(PtyEvent::Data { text: tail });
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

/// Turns a byte stream into text, holding back a character split across
/// reads until the rest of it arrives.
#[derive(Default)]
struct Utf8Carry {
    held: Vec<u8>,
}

impl Utf8Carry {
    fn push(&mut self, bytes: &[u8]) -> String {
        let mut buf = std::mem::take(&mut self.held);
        buf.extend_from_slice(bytes);
        let keep = incomplete_tail(&buf);
        self.held = buf.split_off(buf.len() - keep);
        match String::from_utf8(buf) {
            Ok(s) => s,
            Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
        }
    }

    /// Whatever is still held at the end of the stream.
    fn finish(&mut self) -> String {
        let held = std::mem::take(&mut self.held);
        String::from_utf8_lossy(&held).into_owned()
    }
}

/// How many bytes at the end of `b` are the start of a valid UTF-8 character
/// still missing its last bytes (0 to 3).
fn incomplete_tail(b: &[u8]) -> usize {
    for back in 1..=b.len().min(3) {
        if b[b.len() - back] & 0xC0 == 0x80 {
            continue; // a continuation byte; keep looking for the lead byte
        }
        return match std::str::from_utf8(&b[b.len() - back..]) {
            Err(e) if e.valid_up_to() == 0 && e.error_len().is_none() => back,
            _ => 0,
        };
    }
    0
}

// ---- Tauri commands -------------------------------------------------------

/// Live terminals by id. Removed when they exit or are killed.
#[derive(Default)]
pub struct Ptys {
    next: AtomicU32,
    live: Arc<Mutex<HashMap<u32, Arc<Pty>>>>,
}

impl Ptys {
    fn get(&self, id: u32) -> Result<Arc<Pty>, String> {
        self.live
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("no terminal {id}"))
    }
}

#[tauri::command]
pub async fn pty_spawn(
    state: tauri::State<'_, Ptys>,
    file: Option<String>,
    args: Vec<String>,
    cwd: String,
    cols: u16,
    rows: u16,
    on_event: Channel<PtyEvent>,
) -> Result<u32, String> {
    let id = state.next.fetch_add(1, Ordering::Relaxed) + 1;
    let live = state.live.clone();
    let exited = Arc::new(AtomicBool::new(false));
    let sink: Sink = {
        let live = live.clone();
        let exited = exited.clone();
        Arc::new(move |event: PtyEvent| {
            let is_exit = matches!(event, PtyEvent::Exit { .. });
            let _ = on_event.send(event);
            if is_exit {
                exited.store(true, Ordering::SeqCst);
                live.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
            }
        })
    };
    let opts = SpawnOptions {
        file,
        args,
        cwd,
        cols,
        rows,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let pty = Arc::new(spawn(&opts, job::global(), sink)?);
        let mut map = live.lock().unwrap_or_else(|e| e.into_inner());
        // A shell can exit before it is added here; then it is not added.
        if !exited.load(Ordering::SeqCst) {
            map.insert(id, pty);
        }
        Ok(id)
    })
    .await
    .map_err(|e| format!("could not start the terminal: {e}"))?
}

// Sync commands run on the main thread; these only queue work or make one
// quick system call, so they never wait on a shell.

#[tauri::command]
pub fn pty_write(state: tauri::State<'_, Ptys>, id: u32, data: String) -> Result<(), String> {
    state.get(id)?.write(&data)
}

#[tauri::command]
pub fn pty_resize(
    state: tauri::State<'_, Ptys>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.get(id)?.resize(cols, rows)
}

#[tauri::command]
pub fn pty_kill(state: tauri::State<'_, Ptys>, id: u32) -> Result<(), String> {
    let pty = state
        .live
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id)
        .ok_or_else(|| format!("no terminal {id}"))?;
    pty.kill();
    Ok(())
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
                Ok(PtyEvent::Data { text }) => {
                    answer(pty, &text);
                    if seen.exit.is_some() {
                        seen.after_exit += 1;
                    }
                    seen.data_count += 1;
                    seen.text.push_str(&text);
                }
                Ok(PtyEvent::Exit { exit_code }) => {
                    if seen.exit.is_some() {
                        seen.after_exit += 1;
                    }
                    seen.exit = Some(exit_code);
                }
                Ok(PtyEvent::Error { message }) => seen.errors.push(message),
                Err(_) => return seen,
            }
        }
    }

    /// Reads until the visible text contains `needle`.
    fn wait_for(pty: &Pty, rx: &Receiver<PtyEvent>, needle: &str, limit: Duration) -> String {
        let until = Instant::now() + limit;
        let mut text = String::new();
        while Instant::now() < until {
            let left = until.saturating_duration_since(Instant::now());
            if let Ok(PtyEvent::Data { text: t }) = rx.recv_timeout(left) {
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
    fn events_serialize_as_contract() {
        let j = |e: PtyEvent| serde_json::to_value(e).unwrap();
        assert_eq!(
            j(PtyEvent::Data { text: "a".into() }),
            serde_json::json!({"event": "data", "data": {"text": "a"}})
        );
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
    fn utf8_carry_keeps_split_characters() {
        let bytes = "שלום, a€\u{1F600}".as_bytes();
        // Every possible split point, fed one piece at a time.
        for cut in 0..=bytes.len() {
            let mut c = Utf8Carry::default();
            let mut out = c.push(&bytes[..cut]);
            out.push_str(&c.push(&bytes[cut..]));
            assert_eq!(out, "שלום, a€\u{1F600}", "cut at {cut}");
        }
        // One byte at a time.
        let mut c = Utf8Carry::default();
        let out: String = bytes.iter().map(|b| c.push(&[*b])).collect();
        assert_eq!(out, "שלום, a€\u{1F600}");
        // Truly invalid bytes are replaced, not held forever.
        let mut c = Utf8Carry::default();
        assert_eq!(c.push(b"a\xffb"), "a\u{fffd}b");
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
    // 64 KiB batches, which split characters too.
    #[test]
    fn pump_keeps_characters_split_across_reads_and_batches() {
        let original: String = (0..40_000).map(|i| format!("שלום{i} ")).collect();
        let (chunk_tx, chunk_rx) = mpsc::sync_channel::<Vec<u8>>(QUEUE_DEPTH);
        let (exit_tx, exit_rx) = mpsc::channel::<i32>();
        let (sink, rx) = sink();
        let pump = std::thread::spawn(move || pump(chunk_rx, exit_rx, sink));
        for piece in original.as_bytes().chunks(7) {
            chunk_tx.send(piece.to_vec()).unwrap();
        }
        drop(chunk_tx);
        exit_tx.send(0).unwrap();
        pump.join().unwrap();

        let events: Vec<PtyEvent> = rx.try_iter().collect();
        assert_eq!(events.last(), Some(&PtyEvent::Exit { exit_code: 0 }));
        let mut text = String::new();
        for e in &events[..events.len() - 1] {
            let PtyEvent::Data { text: t } = e else {
                panic!("unexpected {e:?}")
            };
            assert!(t.len() <= BATCH_BYTES + 3, "batch of {} bytes", t.len());
            text.push_str(t);
        }
        assert!(!text.contains('\u{fffd}'));
        assert_eq!(text, original);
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
