//! Helm's log: one readable file per day, written so it can be handed to
//! Claude to diagnose a problem.
//!
//! - `<dir>\helm-YYYY-MM-DD.log`, named by the local date (line timestamps
//!   stay UTC). A file that would pass `MAX_BYTES` continues in
//!   `helm-YYYY-MM-DD.1.log`, then `.2.log` and so on, up to `MAX_PARTS`
//!   parts; then one "log cap reached" line and nothing more that day. Files
//!   of the newest `KEEP_DAYS` days are kept; older Helm log files are deleted
//!   whenever a day's file is opened. A file that cannot be opened is tried
//!   again at most every 30 s.
//! - One line per event:
//!   `2026-11-26T14:03:22.481Z INFO  git  status done  top="C:\Code\x" ms=42 entries=7`
//!   (time, level, area, message, then `key=value` details; text values are
//!   quoted and kept on one line). A panic's backtrace follows on indented lines.
//! - Error, warn and info are always written; debug only with Detailed logs.
//! - Lines go straight to the file (no buffer, no background thread), so an
//!   error or a panic is on disk before anything else happens. Helm logs
//!   little, so this costs nothing noticeable.
//!
//! Privacy: callers log metadata only (paths, sizes, timings, exit codes,
//! counts), never terminal text, file contents, command output, clipboard
//! contents or anything typed.

use std::cell::Cell;
use std::fmt::{self, Write as _};
use std::fs::{File, OpenOptions};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tracing::field::{Field, Visit};
use tracing::subscriber::Interest;
use tracing::{Event, Level, Metadata, Subscriber};
use tracing_subscriber::Registry;
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};

/// Largest size of one log file before it continues in the next part.
pub const MAX_BYTES: u64 = 20 * 1024 * 1024;
/// Most parts per day (`MAX_BYTES` each); after that the day's log stops.
pub const MAX_PARTS: u32 = 10;
/// Wait before trying again to open a log file that could not be opened.
const RETRY_OPEN: Duration = Duration::from_secs(30);
/// Days of log files kept.
pub const KEEP_DAYS: usize = 14;
/// Actions slower than this are logged as a warning.
pub const SLOW_MS: u128 = 500;
/// Longest text value kept in a line (characters).
const MAX_VALUE: usize = 2000;
/// Longest message from the page (characters).
const MAX_MSG: usize = 500;
/// Most entries taken from one `log_write` call.
const MAX_JS_ENTRIES: usize = 1000;

// ---- formatting -------------------------------------------------------------

/// `2026-11-26T14:03:22.481Z`
pub fn fmt_ts(t: SystemTime) -> String {
    let ms = t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis()) as i64;
    let (secs, milli) = (ms.div_euclid(1000), ms.rem_euclid(1000));
    let (y, m, d) = civil(secs.div_euclid(86_400));
    let s = secs.rem_euclid(86_400);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{milli:03}Z",
        s / 3600,
        s % 3600 / 60,
        s % 60
    )
}

/// `2026-11-26`: the date at `t` in a time zone `offset_min` minutes east of UTC.
fn date_at(t: SystemTime, offset_min: i64) -> String {
    let ms = t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis()) as i64;
    let (y, m, d) = civil((ms.div_euclid(1000) + offset_min * 60).div_euclid(86_400));
    format!("{y:04}-{m:02}-{d:02}")
}

/// Minutes the local time is ahead of UTC at `t` (Windows' time zone,
/// daylight saving time included). 0 if Windows cannot say.
fn local_offset_min(t: SystemTime) -> i64 {
    use windows::Win32::Foundation::{FILETIME, SYSTEMTIME};
    use windows::Win32::System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime};
    // FILETIME counts 100 ns ticks since 1601-01-01.
    let ms = t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis()) as u64;
    let ticks = ms * 10_000 + 116_444_736_000_000_000;
    let ft = FILETIME {
        dwLowDateTime: ticks as u32,
        dwHighDateTime: (ticks >> 32) as u32,
    };
    let (mut utc, mut local) = (SYSTEMTIME::default(), SYSTEMTIME::default());
    let ok = unsafe {
        FileTimeToSystemTime(&ft, &mut utc).is_ok()
            && SystemTimeToTzSpecificLocalTime(None, &utc, &mut local).is_ok()
    };
    if !ok {
        return 0;
    }
    let minutes = |s: &SYSTEMTIME| {
        let days = days_from_civil(i64::from(s.wYear), u32::from(s.wMonth), u32::from(s.wDay));
        days * 1440 + i64::from(s.wHour) * 60 + i64::from(s.wMinute)
    };
    minutes(&local) - minutes(&utc)
}

/// `2026-11-26`: the local date at `t`, which names the day's log file.
fn local_date(t: SystemTime) -> String {
    date_at(t, local_offset_min(t))
}

/// Days since 1970-01-01 to (year, month, day), proleptic Gregorian.
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let y = yoe + era * 400 + i64::from(m <= 2);
    (y, m, d)
}

/// (year, month, day) to days since 1970-01-01, the inverse of `civil`.
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let m = i64::from(m);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Escapes line breaks and other control characters so a value stays on one line.
fn one_line(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => {
                let _ = write!(out, "\\u{{{:x}}}", c as u32);
            }
            c => out.push(c),
        }
    }
    out
}

fn clip(s: &str, max: usize) -> String {
    match s.char_indices().nth(max) {
        Some((i, _)) => format!("{}...", &s[..i]),
        None => s.to_string(),
    }
}

/// `"text"` with quotes and control characters escaped; backslashes stay as
/// they are so Windows paths read naturally.
fn quote(s: &str) -> String {
    format!("\"{}\"", one_line(&clip(s, MAX_VALUE)).replace('"', "\\\""))
}

fn clean_key(k: &str, max: usize) -> String {
    k.chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        .take(max)
        .collect()
}

/// `key=value` details for a line, built by the caller.
#[derive(Debug, Default, Clone)]
pub struct Fields(String);

impl Fields {
    fn push(&mut self, key: &str, value: &str) {
        let key = clean_key(key, 32);
        if key.is_empty() {
            return;
        }
        if !self.0.is_empty() {
            self.0.push(' ');
        }
        self.0.push_str(&key);
        self.0.push('=');
        self.0.push_str(value);
    }

    fn push_raw(&mut self, kv: &str) {
        if kv.is_empty() {
            return;
        }
        if !self.0.is_empty() {
            self.0.push(' ');
        }
        self.0.push_str(kv);
    }

    /// A text value, quoted.
    pub fn str(&mut self, key: &str, value: &str) -> &mut Self {
        self.push(key, &quote(value));
        self
    }

    /// A number or flag, as is.
    pub fn num(&mut self, key: &str, value: impl fmt::Display) -> &mut Self {
        self.push(key, &one_line(&value.to_string()));
        self
    }
}

impl fmt::Display for Fields {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Collects an event's fields. `area`, `message` and `backtrace` are taken
/// apart; `kv` is a ready-made `Fields` string; anything else becomes a detail.
#[derive(Default)]
struct Visitor {
    area: Option<String>,
    message: String,
    fields: Fields,
    backtrace: Option<String>,
}

impl Visitor {
    fn take(&mut self, name: &str, value: String, text: bool) {
        match name {
            "message" => self.message = value,
            "area" => self.area = Some(value),
            "backtrace" => self.backtrace = Some(value),
            "kv" => self.fields.push_raw(&value),
            _ if text => {
                self.fields.str(name, &value);
            }
            _ => {
                self.fields.num(name, value);
            }
        }
    }
}

impl Visit for Visitor {
    fn record_str(&mut self, field: &Field, value: &str) {
        self.take(field.name(), value.to_string(), true);
    }
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        self.take(field.name(), format!("{value:?}"), false);
    }
}

fn level_name(level: &Level) -> &'static str {
    match *level {
        Level::ERROR => "ERROR",
        Level::WARN => "WARN",
        Level::INFO => "INFO",
        Level::DEBUG => "DEBUG",
        _ => "TRACE",
    }
}

fn render(t: SystemTime, level: &Level, area: &str, v: &Visitor) -> String {
    let mut line = format!(
        "{} {:<5} {}  {}",
        fmt_ts(t),
        level_name(level),
        clean_key(area, 24),
        one_line(&v.message)
    );
    if !v.fields.0.is_empty() {
        line.push_str("  ");
        line.push_str(&v.fields.0);
    }
    line.push('\n');
    if let Some(bt) = &v.backtrace {
        for l in bt.lines() {
            line.push_str("    ");
            line.push_str(l);
            line.push('\n');
        }
    }
    line
}

// ---- files ------------------------------------------------------------------

/// `helm-2026-11-26.log` -> ("2026-11-26", 0); `helm-2026-11-26.3.log` -> (.., 3).
fn parse_name(name: &str) -> Option<(String, u32)> {
    let rest = name.strip_prefix("helm-")?.strip_suffix(".log")?;
    let (day, part) = match rest.split_once('.') {
        Some((d, p)) => (d, p.parse().ok()?),
        None => (rest, 0),
    };
    let b = day.as_bytes();
    let ok = b.len() == 10
        && b.iter().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        });
    ok.then(|| (day.to_string(), part))
}

fn log_files(dir: &Path) -> Vec<(PathBuf, String, u32)> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    rd.flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            parse_name(&name).map(|(d, p)| (e.path(), d, p))
        })
        .collect()
}

/// Deletes Helm log files outside the newest `keep` days (today always counts).
fn prune(dir: &Path, today: &str, keep: usize) {
    let files = log_files(dir);
    let mut days: Vec<&str> = files
        .iter()
        .map(|(_, d, _)| d.as_str())
        .filter(|d| *d != today)
        .collect();
    days.sort_unstable_by(|a, b| b.cmp(a));
    days.dedup();
    let kept = &days[..days.len().min(keep.saturating_sub(1))];
    for (path, day, _) in &files {
        if day != today && !kept.contains(&day.as_str()) {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// The day's log file, continued in a new part once it reaches `cap`.
/// After `max_parts` parts it writes one "log cap reached" line and then
/// nothing more until the next day. If the file cannot be opened it tries
/// again at most every `RETRY_OPEN`, dropping lines meanwhile.
struct RollingFile {
    dir: PathBuf,
    cap: u64,
    max_parts: u32,
    /// The day a time belongs to (the local date; fixed in tests).
    day_of: fn(SystemTime) -> String,
    day: String,
    part: u32,
    file: Option<File>,
    size: u64,
    capped: bool,
    /// When a failed open may be tried again.
    retry_at: Option<Instant>,
    /// Times the day's file was opened (for tests).
    opens: u32,
}

impl RollingFile {
    fn new(dir: &Path, cap: u64) -> RollingFile {
        RollingFile {
            dir: dir.to_path_buf(),
            cap,
            max_parts: MAX_PARTS,
            day_of: local_date,
            day: String::new(),
            part: 0,
            file: None,
            size: 0,
            capped: false,
            retry_at: None,
            opens: 0,
        }
    }

    fn path(&self) -> PathBuf {
        match self.part {
            0 => self.dir.join(format!("helm-{}.log", self.day)),
            n => self.dir.join(format!("helm-{}.{n}.log", self.day)),
        }
    }

    fn open_part(&mut self) {
        let _ = std::fs::create_dir_all(&self.dir);
        let opened = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.path());
        match opened {
            Ok(f) => {
                self.size = f.metadata().map_or(0, |m| m.len());
                self.file = Some(f);
                self.retry_at = None;
            }
            Err(e) => {
                self.file = None;
                self.size = 0;
                self.retry_at = Some(Instant::now() + RETRY_OPEN);
                eprintln!(
                    "helm: could not open the log file {}: {e} (trying again in {} s)",
                    self.path().display(),
                    RETRY_OPEN.as_secs()
                );
            }
        }
    }

    fn open_day(&mut self, day: String) {
        self.opens += 1;
        self.part = log_files(&self.dir)
            .iter()
            .filter(|(_, d, _)| *d == day)
            .map(|(_, _, p)| *p)
            .max()
            .unwrap_or(0);
        self.day = day;
        self.capped = false;
        self.open_part();
        if self.file.is_some() {
            prune(&self.dir, &self.day, KEEP_DAYS);
        }
    }

    fn write(&mut self, now: SystemTime, line: &str) {
        let day = (self.day_of)(now);
        if day != self.day {
            // A new day starts over, even right after a failed open.
            self.file = None;
            self.retry_at = None;
        }
        if self.file.is_none() {
            if self.retry_at.is_some_and(|t| Instant::now() < t) {
                return;
            }
            self.open_day(day);
        }
        if self.capped {
            return;
        }
        let len = line.len() as u64;
        if self.size > 0 && self.size + len > self.cap {
            if self.part + 1 >= self.max_parts {
                self.capped = true;
                let note = format!(
                    "{} WARN  log  log cap reached, nothing more is written today  parts={} part_bytes={}\n",
                    fmt_ts(now),
                    self.max_parts,
                    self.cap
                );
                if let Some(f) = &mut self.file {
                    let _ = f.write_all(note.as_bytes());
                }
                return;
            }
            self.part += 1;
            self.open_part();
        }
        if let Some(f) = &mut self.file
            && f.write_all(line.as_bytes()).is_ok()
        {
            self.size += len;
        }
    }
}

// ---- the tracing layer --------------------------------------------------------

thread_local! {
    /// Set while this thread writes a line, so a panic inside the writer
    /// cannot wait on its own lock.
    static IN_WRITE: Cell<bool> = const { Cell::new(false) };
}

struct FileLayer {
    file: Mutex<RollingFile>,
    detailed: Arc<AtomicBool>,
}

impl<S: Subscriber> Layer<S> for FileLayer {
    fn register_callsite(&self, _: &'static Metadata<'static>) -> Interest {
        // Detailed logs can be switched on and off at any time.
        Interest::sometimes()
    }

    fn enabled(&self, meta: &Metadata<'_>, _: Context<'_, S>) -> bool {
        // Other crates only reach the file with warnings and errors.
        let ours = meta.target().starts_with("helm");
        let level = *meta.level();
        level <= Level::WARN
            || (ours && level == Level::INFO)
            || (ours && level == Level::DEBUG && self.detailed.load(Ordering::Relaxed))
    }

    fn on_event(&self, event: &Event<'_>, _: Context<'_, S>) {
        if IN_WRITE.get() {
            return;
        }
        IN_WRITE.set(true);
        let mut v = Visitor::default();
        event.record(&mut v);
        let meta = event.metadata();
        let area = v.area.clone().unwrap_or_else(|| {
            meta.target()
                .rsplit("::")
                .next()
                .unwrap_or("helm")
                .to_string()
        });
        let now = SystemTime::now();
        let line = render(now, meta.level(), &area, &v);
        self.file
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .write(now, &line);
        IN_WRITE.set(false);
    }
}

/// Keeps the log open for as long as it lives. In tests it also holds the
/// thread's own logger.
pub struct LogGuard {
    #[cfg(test)]
    detailed: Arc<AtomicBool>,
    #[cfg(test)]
    _scope: Option<tracing::subscriber::DefaultGuard>,
}

#[cfg(test)]
impl LogGuard {
    pub fn set_detailed(&self, on: bool) {
        self.detailed.store(on, Ordering::Relaxed);
    }
}

struct Shared {
    dir: PathBuf,
    detailed: Arc<AtomicBool>,
}

static GLOBAL: OnceLock<Shared> = OnceLock::new();

fn layer(dir: &Path, detailed: bool, cap: u64) -> (FileLayer, Arc<AtomicBool>) {
    let flag = Arc::new(AtomicBool::new(detailed));
    let layer = FileLayer {
        file: Mutex::new(RollingFile::new(dir, cap)),
        detailed: flag.clone(),
    };
    (layer, flag)
}

/// `%LOCALAPPDATA%\Helm\logs` (under the temp folder if LOCALAPPDATA is not set).
pub fn default_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Helm")
        .join("logs")
}

/// Starts the log in `dir` for the whole process and installs the panic hook.
/// Call once, before anything else logs.
pub fn init(dir: &Path, detailed: bool) -> LogGuard {
    let (layer, flag) = layer(dir, detailed, MAX_BYTES);
    let _ = GLOBAL.set(Shared {
        dir: dir.to_path_buf(),
        detailed: flag.clone(),
    });
    let _ = tracing::subscriber::set_global_default(Registry::default().with(layer));
    install_panic_hook();
    tracing::info!(
        area = "app",
        version = env!("CARGO_PKG_VERSION"),
        pid = std::process::id(),
        folder = dir.to_string_lossy().as_ref(),
        detailed = detailed,
        "log started"
    );
    #[cfg(not(test))]
    let _ = flag;
    LogGuard {
        #[cfg(test)]
        detailed: flag,
        #[cfg(test)]
        _scope: None,
    }
}

/// A logger for the current thread only, with its own folder and size cap.
#[cfg(test)]
pub(crate) fn scoped(dir: &Path, detailed: bool, cap: u64) -> LogGuard {
    let (layer, flag) = layer(dir, detailed, cap);
    let scope = tracing::subscriber::set_default(Registry::default().with(layer));
    LogGuard {
        detailed: flag,
        _scope: Some(scope),
    }
}

/// The log folder, once `init` has run.
pub fn dir() -> Option<PathBuf> {
    GLOBAL.get().map(|s| s.dir.clone())
}

/// Turns debug lines on or off (Settings > Detailed logs).
pub fn set_detailed(on: bool) {
    if let Some(g) = GLOBAL.get()
        && g.detailed.swap(on, Ordering::Relaxed) != on
    {
        tracing::info!(
            area = "log",
            "detailed logs {}",
            if on { "on" } else { "off" }
        );
    }
}

/// Whether Detailed logs is on.
pub fn detailed() -> bool {
    GLOBAL
        .get()
        .is_some_and(|g| g.detailed.load(Ordering::Relaxed))
}

fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = info.payload();
        let reason = payload
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| payload.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "unknown panic".into());
        let at = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_default();
        let thread = std::thread::current();
        let backtrace = std::backtrace::Backtrace::force_capture().to_string();
        tracing::error!(
            area = "panic",
            at = at.as_str(),
            thread = thread.name().unwrap_or("unnamed"),
            reason = reason.as_str(),
            backtrace = backtrace.as_str(),
            "panic"
        );
        previous(info);
    }));
}

// ---- timing actions -----------------------------------------------------------

/// What a successful action writes (errors and slow actions are always written).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OkLevel {
    Info,
    /// Only with Detailed logs (frequent actions).
    Debug,
    /// Nothing (actions too frequent even for debug, such as each keystroke).
    Silent,
}

/// Runs `f`, then logs `<action> done ms=..` at info, `<action> slow` at warn
/// above `SLOW_MS`, or `<action> failed reason=".."` at error.
pub fn timed<T>(
    area: &str,
    action: &str,
    f: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    timed_with(area, action, OkLevel::Info, |_| f())
}

/// `timed` with details: `f` adds `key=value` details (what it worked on and
/// what came out, never contents), and `ok` sets the level of a quick success.
pub fn timed_with<T>(
    area: &str,
    action: &str,
    ok: OkLevel,
    f: impl FnOnce(&mut Fields) -> Result<T, String>,
) -> Result<T, String> {
    timed_core(area, action, ok, SLOW_MS, false, false, f)
}

/// `timed_with` for a sidebar file action or a paste: a failure is logged
/// without its words, because they name the item ("X is already there", "Could
/// not delete X"). The page still gets them as the error.
pub fn timed_names<T>(
    area: &str,
    action: &str,
    ok: OkLevel,
    f: impl FnOnce(&mut Fields) -> Result<T, String>,
) -> Result<T, String> {
    timed_core(area, action, ok, SLOW_MS, false, true, f)
}

/// `timed_with` for an action whose usual time is well above `SLOW_MS`
/// (a network round, git on a busy disk): only slower than `slow_ms` warns.
pub fn timed_slow<T>(
    area: &str,
    action: &str,
    ok: OkLevel,
    slow_ms: u128,
    f: impl FnOnce(&mut Fields) -> Result<T, String>,
) -> Result<T, String> {
    timed_core(area, action, ok, slow_ms, false, false, f)
}

/// `timed_with` for a question whose answer may be "not there" (a stat, a
/// folder listing): an `ENOENT` failure is an answer, not an error, so it is
/// written as `<action> not found` at debug (Detailed logs only).
pub fn timed_maybe_missing<T>(
    area: &str,
    action: &str,
    ok: OkLevel,
    f: impl FnOnce(&mut Fields) -> Result<T, String>,
) -> Result<T, String> {
    timed_core(area, action, ok, SLOW_MS, true, false, f)
}

fn timed_core<T>(
    area: &str,
    action: &str,
    ok: OkLevel,
    slow_ms: u128,
    missing_ok: bool,
    private: bool,
    f: impl FnOnce(&mut Fields) -> Result<T, String>,
) -> Result<T, String> {
    let mut kv = Fields::default();
    let start = Instant::now();
    let result = f(&mut kv);
    let ms = start.elapsed().as_millis();
    kv.num("ms", ms);
    match (&result, ok) {
        (Err(e), _) if missing_ok && e.starts_with("ENOENT") => {
            tracing::debug!(area = area, kv = %kv, "{action} not found")
        }
        (Err(_), _) if private => tracing::error!(area = area, kv = %kv, "{action} failed"),
        (Err(e), _) => {
            tracing::error!(area = area, kv = %kv, reason = e.as_str(), "{action} failed")
        }
        (Ok(_), _) if ms > slow_ms => tracing::warn!(area = area, kv = %kv, "{action} slow"),
        (Ok(_), OkLevel::Info) => tracing::info!(area = area, kv = %kv, "{action} done"),
        (Ok(_), OkLevel::Debug) => tracing::debug!(area = area, kv = %kv, "{action} done"),
        (Ok(_), OkLevel::Silent) => {}
    }
    result
}

// ---- entries from the page ------------------------------------------------------

/// One line from the page's `log` object.
#[derive(Debug, Clone, Deserialize)]
pub struct LogEntry {
    pub level: String,
    pub area: String,
    pub msg: String,
    #[serde(default)]
    pub data: Option<serde_json::Value>,
}

fn js_fields(data: &serde_json::Value, kv: &mut Fields) {
    use serde_json::Value;
    let mut one = |k: &str, v: &Value| match v {
        Value::Null => {}
        Value::Bool(b) => {
            kv.num(k, b);
        }
        Value::Number(n) => {
            kv.num(k, n);
        }
        Value::String(s) => {
            kv.str(k, s);
        }
        other => {
            kv.str(k, &other.to_string());
        }
    };
    match data {
        Value::Object(map) => map.iter().for_each(|(k, v)| one(k, v)),
        other => one("data", other),
    }
}

/// Writes entries sent by the page (`log_write`).
pub fn write_js(entries: &[LogEntry]) {
    for e in entries.iter().take(MAX_JS_ENTRIES) {
        let mut area = clean_key(&e.area, 24);
        if area.is_empty() {
            area = "page".into();
        }
        let msg = clip(&e.msg, MAX_MSG);
        let mut kv = Fields::default();
        if let Some(d) = &e.data {
            js_fields(d, &mut kv);
        }
        let area = area.as_str();
        match e.level.as_str() {
            "error" => tracing::error!(area = area, kv = %kv, "{msg}"),
            "warn" => tracing::warn!(area = area, kv = %kv, "{msg}"),
            "debug" => tracing::debug!(area = area, kv = %kv, "{msg}"),
            _ => tracing::info!(area = area, kv = %kv, "{msg}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(dir: &Path) -> Vec<String> {
        let mut names: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        names.sort();
        names
            .iter()
            .flat_map(|p| {
                std::fs::read_to_string(p)
                    .unwrap()
                    .lines()
                    .map(String::from)
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    /// Lines that start with a timestamp (skips backtrace lines).
    fn entries(dir: &Path) -> Vec<String> {
        lines(dir)
            .into_iter()
            .filter(|l| l.len() > 24 && l.as_bytes()[23] == b'Z')
            .collect()
    }

    #[test]
    fn line_format_has_time_level_area_and_fields() {
        let t = UNIX_EPOCH + Duration::from_millis(1_795_701_802_481);
        assert_eq!(fmt_ts(t), "2026-11-26T14:03:22.481Z");

        let tmp = tempfile::tempdir().unwrap();
        let _g = scoped(tmp.path(), false, MAX_BYTES);
        tracing::info!(
            area = "git",
            top = "C:\\Code\\x",
            ms = 42,
            entries = 7,
            "status done"
        );
        let got = entries(tmp.path());
        assert_eq!(got.len(), 1, "{got:?}");
        let line = &got[0];
        assert_eq!(line.as_bytes()[10], b'T', "{line}");
        assert_eq!(
            &line[25..],
            "INFO  git  status done  top=\"C:\\Code\\x\" ms=42 entries=7"
        );
        // Today's file name.
        let name = std::fs::read_dir(tmp.path())
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .file_name();
        let name = name.to_string_lossy();
        assert!(
            name.starts_with("helm-") && name.ends_with(".log") && name.len() == 19,
            "{name}"
        );
    }

    #[test]
    fn values_are_quoted_and_kept_on_one_line() {
        let mut f = Fields::default();
        f.str("path", "a \"b\"\nc").num("n", 3);
        assert_eq!(f.0, "path=\"a \\\"b\\\"\\nc\" n=3");
    }

    #[test]
    fn timed_logs_info_with_ms() {
        let tmp = tempfile::tempdir().unwrap();
        let _g = scoped(tmp.path(), false, MAX_BYTES);
        let r = timed("fs", "read_file", || Ok::<_, String>(5));
        assert_eq!(r, Ok(5));
        let got = entries(tmp.path());
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(
            got[0].contains("INFO  fs  read_file done  ms="),
            "{}",
            got[0]
        );
    }

    #[test]
    fn timed_warns_above_500ms() {
        let tmp = tempfile::tempdir().unwrap();
        let _g = scoped(tmp.path(), false, MAX_BYTES);
        let r = timed("fs", "slow_thing", || {
            std::thread::sleep(Duration::from_millis(600));
            Ok::<_, String>(())
        });
        assert!(r.is_ok());
        let got = entries(tmp.path());
        let warns: Vec<_> = got.iter().filter(|l| l.contains(" WARN ")).collect();
        assert_eq!(warns.len(), 1, "{got:?}");
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(
            warns[0].contains("WARN  fs  slow_thing slow  ms=6"),
            "{}",
            warns[0]
        );
    }

    #[test]
    fn timed_logs_error_reason() {
        let tmp = tempfile::tempdir().unwrap();
        let _g = scoped(tmp.path(), false, MAX_BYTES);
        let r: Result<(), String> = timed_with("fs", "read_file", OkLevel::Info, |kv| {
            kv.str("path", "C:\\nope.txt");
            Err("ENOENT: no such file or directory".into())
        });
        assert!(r.is_err());
        let got = entries(tmp.path());
        assert_eq!(got.len(), 1, "{got:?}");
        let l = &got[0];
        assert!(
            l.contains("ERROR fs  read_file failed  path=\"C:\\nope.txt\""),
            "{l}"
        );
        assert!(
            l.contains("reason=\"ENOENT: no such file or directory\""),
            "{l}"
        );
        assert!(l.contains(" ms="), "{l}");
    }

    #[test]
    fn timed_slow_warns_only_above_its_own_limit() {
        let tmp = tempfile::tempdir().unwrap();
        let _g = scoped(tmp.path(), false, MAX_BYTES);
        let nap = |ms| {
            move |_: &mut Fields| {
                std::thread::sleep(Duration::from_millis(ms));
                Ok::<_, String>(())
            }
        };
        let _ = timed_slow("remote", "status", OkLevel::Info, 2000, nap(600));
        let _ = timed_slow("remote", "status", OkLevel::Info, 300, nap(400));
        let got = entries(tmp.path());
        assert_eq!(got.len(), 2, "{got:?}");
        assert!(got[0].contains("INFO  remote  status done"), "{}", got[0]);
        assert!(got[1].contains("WARN  remote  status slow"), "{}", got[1]);
    }

    #[test]
    fn a_missing_path_is_an_answer_not_an_error() {
        let tmp = tempfile::tempdir().unwrap();
        let g = scoped(tmp.path(), false, MAX_BYTES);
        let missing = |kv: &mut Fields| -> Result<(), String> {
            kv.str("path", "C:\\nope");
            Err("ENOENT: The system cannot find the path specified.".into())
        };
        let denied = |_: &mut Fields| -> Result<(), String> { Err("EPERM: denied".into()) };
        let _ = timed_maybe_missing("fs", "stat", OkLevel::Debug, missing);
        let _ = timed_maybe_missing("fs", "stat", OkLevel::Debug, denied);
        let got = entries(tmp.path());
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(got[0].contains("ERROR fs  stat failed"), "{}", got[0]);
        g.set_detailed(true);
        let _ = timed_maybe_missing("fs", "stat", OkLevel::Debug, missing);
        let got = entries(tmp.path());
        assert!(got[1].contains("DEBUG fs  stat not found"), "{}", got[1]);
    }

    #[test]
    fn quiet_actions_log_only_when_detailed() {
        let tmp = tempfile::tempdir().unwrap();
        let g = scoped(tmp.path(), false, MAX_BYTES);
        let _ = timed_with("pty", "resize", OkLevel::Debug, |_| Ok::<_, String>(()));
        let _ = timed_with("pty", "write", OkLevel::Silent, |_| Ok::<_, String>(()));
        assert_eq!(entries(tmp.path()).len(), 0);
        g.set_detailed(true);
        let _ = timed_with("pty", "resize", OkLevel::Debug, |_| Ok::<_, String>(()));
        let _ = timed_with("pty", "write", OkLevel::Silent, |_| Ok::<_, String>(()));
        let got = entries(tmp.path());
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(got[0].contains("DEBUG pty  resize done"), "{}", got[0]);
    }

    #[test]
    fn file_rolls_over_size_cap() {
        let tmp = tempfile::tempdir().unwrap();
        let _g = scoped(tmp.path(), false, 1000);
        for i in 0..40 {
            tracing::info!(area = "test", n = i, "a line of about sixty bytes or so");
        }
        let mut names: Vec<String> = std::fs::read_dir(tmp.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert!(names.len() >= 2, "{names:?}");
        assert!(names.iter().any(|n| n.ends_with(".1.log")), "{names:?}");
        for e in std::fs::read_dir(tmp.path()).unwrap() {
            let len = e.unwrap().metadata().unwrap().len();
            assert!(len <= 1000, "file of {len} bytes");
        }
        assert_eq!(entries(tmp.path()).len(), 40);
    }

    fn at(ms: u64) -> SystemTime {
        UNIX_EPOCH + Duration::from_millis(ms)
    }

    #[test]
    fn file_names_follow_the_local_day() {
        // 2026-11-26T22:30:00Z
        let late = at(1_795_732_200_000);
        assert_eq!(date_at(late, 0), "2026-11-26");
        assert_eq!(date_at(late, 120), "2026-11-27"); // Israel, winter
        assert_eq!(date_at(late, 90), "2026-11-27");
        assert_eq!(date_at(late, 89), "2026-11-26");
        // 2026-11-27T01:00:00Z, five hours west of UTC
        assert_eq!(date_at(at(1_795_741_200_000), -300), "2026-11-26");
        // Line timestamps stay UTC.
        assert_eq!(fmt_ts(late), "2026-11-26T22:30:00.000Z");

        // This machine's local day, as Windows reports it.
        let st = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        let today = format!("{:04}-{:02}-{:02}", st.wYear, st.wMonth, st.wDay);
        assert_eq!(local_date(SystemTime::now()), today);
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut n: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        n.sort();
        n
    }

    #[test]
    fn parts_per_day_are_capped() {
        let tmp = tempfile::tempdir().unwrap();
        let mut f = RollingFile::new(tmp.path(), 200);
        f.max_parts = 3;
        f.day_of = |t| date_at(t, 0);
        let day1 = at(1_795_701_802_481);
        let line = format!("{}\n", "x".repeat(59));
        for _ in 0..40 {
            f.write(day1, &line);
        }
        let got = names(tmp.path());
        assert_eq!(
            got,
            [
                "helm-2026-11-26.1.log",
                "helm-2026-11-26.2.log",
                "helm-2026-11-26.log"
            ],
            "{got:?}"
        );
        let all = lines(tmp.path());
        let caps: Vec<_> = all
            .iter()
            .filter(|l| l.contains("log cap reached"))
            .collect();
        assert_eq!(caps.len(), 1, "{all:#?}");
        assert!(
            caps[0].contains("WARN  log  log cap reached"),
            "{}",
            caps[0]
        );
        let last = std::fs::read_to_string(tmp.path().join("helm-2026-11-26.2.log")).unwrap();
        assert!(
            last.trim_end().ends_with(caps[0].as_str()),
            "cap line is not last: {last}"
        );
        // The next day writes again.
        f.write(day1 + Duration::from_secs(86_400), &line);
        assert!(names(tmp.path()).contains(&"helm-2026-11-27.log".to_string()));
    }

    #[test]
    fn unopenable_folder_is_retried_at_most_every_30s() {
        let tmp = tempfile::tempdir().unwrap();
        // A file where the folder should be: nothing can be created inside it.
        let blocked = tmp.path().join("blocked");
        std::fs::write(&blocked, "not a folder").unwrap();
        let mut f = RollingFile::new(&blocked, MAX_BYTES);
        for _ in 0..50 {
            f.write(SystemTime::now(), "line\n");
        }
        assert_eq!(f.opens, 1, "open attempts");
        // Once the wait is over it tries again.
        f.retry_at = Some(Instant::now());
        f.write(SystemTime::now(), "line\n");
        assert_eq!(f.opens, 2, "open attempts after the wait");
    }

    #[test]
    fn old_files_pruned_to_14() {
        let tmp = tempfile::tempdir().unwrap();
        for d in 1..=20 {
            std::fs::write(tmp.path().join(format!("helm-2020-01-{d:02}.log")), "old\n").unwrap();
        }
        std::fs::write(tmp.path().join("helm-2020-01-20.1.log"), "old\n").unwrap();
        std::fs::write(tmp.path().join("notes.txt"), "keep me").unwrap();
        let _g = scoped(tmp.path(), false, MAX_BYTES);
        tracing::info!(area = "test", "today");
        let mut names: Vec<String> = std::fs::read_dir(tmp.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        let days: std::collections::BTreeSet<String> = names
            .iter()
            .filter(|n| n.starts_with("helm-"))
            .map(|n| n[5..15].to_string())
            .collect();
        assert_eq!(days.len(), KEEP_DAYS, "{names:?}");
        assert!(
            !names.contains(&"helm-2020-01-07.log".to_string()),
            "{names:?}"
        );
        assert!(
            names.contains(&"helm-2020-01-08.log".to_string()),
            "{names:?}"
        );
        assert!(
            names.contains(&"helm-2020-01-20.1.log".to_string()),
            "{names:?}"
        );
        assert!(names.contains(&"notes.txt".to_string()), "{names:?}");
    }

    /// Runs only as the child process of `panic_hook_writes_error_with_backtrace`.
    #[test]
    fn panic_child() {
        let Some(dir) = std::env::var_os("HELM_PANIC_CHILD_DIR") else {
            return;
        };
        let _g = init(Path::new(&dir), false);
        panic!("test panic 42");
    }

    #[test]
    fn panic_hook_writes_error_with_backtrace() {
        let tmp = tempfile::tempdir().unwrap();
        let out = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "logging::tests::panic_child",
                "--nocapture",
                "--test-threads=1",
            ])
            .env("HELM_PANIC_CHILD_DIR", tmp.path())
            .output()
            .unwrap();
        assert!(!out.status.success(), "child did not panic");
        let all = lines(tmp.path());
        let err = all
            .iter()
            .position(|l| l.contains("ERROR panic") && l.contains("test panic 42"))
            .unwrap_or_else(|| panic!("no panic line: {all:#?}"));
        assert!(all[err].contains("logging.rs"), "{}", all[err]);
        let bt = &all[err + 1..];
        assert!(
            bt.iter().any(|l| l.starts_with("    ")),
            "no backtrace: {all:#?}"
        );
        // The default hook still ran after ours.
        let stderr = String::from_utf8_lossy(&out.stderr);
        let stdout = String::from_utf8_lossy(&out.stdout);
        assert!(stderr.contains("test panic 42") || stdout.contains("test panic 42"));
    }

    #[test]
    fn log_write_accepts_js_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let g = scoped(tmp.path(), false, MAX_BYTES);
        let js: Vec<LogEntry> = serde_json::from_str(
            r#"[
              {"level":"error","area":"page","msg":"uncaught error","data":{"message":"x is not defined","line":12,"ok":false,"stack":"a\nb"}},
              {"level":"warn","area":"page","msg":"long task","data":{"ms":250}},
              {"level":"info","area":"boot","msg":"boot","data":null},
              {"level":"debug","area":"page","msg":"hidden unless detailed"},
              {"level":"bogus","area":"bad area!\n","msg":"two\nlines"}
            ]"#,
        )
        .unwrap();
        write_js(&js);
        let got = entries(tmp.path());
        assert_eq!(got.len(), 4, "{got:?}");
        // serde_json keeps object keys sorted, so only check each detail.
        assert!(
            got[0].contains("ERROR page  uncaught error  "),
            "{}",
            got[0]
        );
        for part in [
            "message=\"x is not defined\"",
            " line=12",
            " ok=false",
            "stack=\"a\\nb\"",
        ] {
            assert!(got[0].contains(part), "{part} in {}", got[0]);
        }
        assert!(
            got[1].contains("WARN  page  long task  ms=250"),
            "{}",
            got[1]
        );
        assert!(got[2].ends_with("INFO  boot  boot"), "{}", got[2]);
        assert!(got[3].ends_with("INFO  badarea  two\\nlines"), "{}", got[3]);
        g.set_detailed(true);
        write_js(&js[3..4]);
        let got = entries(tmp.path());
        assert!(
            got[4].ends_with("DEBUG page  hidden unless detailed"),
            "{}",
            got[4]
        );
    }
}
