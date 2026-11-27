//! Scheduled jobs: the Windows scheduled tasks the user made (Task Scheduler,
//! not Windows' or other vendors' own), project bots among them (a task that
//! runs something inside one of the user's projects), and Claude Code's durable
//! cron tasks (`.claude/scheduled_tasks.json` in a project or the home folder).
//! Claude Code's `/loop` tasks live inside their session and cannot be read
//! from outside; the page says so.
//!
//! Windows tasks come from the Task Scheduler COM API (real dates and result
//! codes, nothing localized to parse); `schtasks /query /fo csv /v` is the
//! fallback when COM cannot start. Run now, pause and resume act on the task
//! itself and need the rights Windows asks for it.
//!
//! The log of a task's last run is read only from the path the task itself
//! names (a `.log` or `.txt` file in its arguments) or the newest `.log` in a
//! `logs` folder of its working folder; its lines are shown, never logged.
//!
//! Sandbox mode never touches Task Scheduler: a fake list, whose run and
//! pause calls are written to `<sandbox>\.helm-e2e\fake-tasks.log`.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

use crate::{e2e, exec};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    /// The task path (`\folder\name`) or, for Claude, `claude:<file>#<id>`.
    pub id: String,
    /// "win", "bot" or "cron"
    pub src: String,
    pub name: String,
    pub sched: String,
    /// Local date and time without a zone ("2026-11-27T22:30:00"), or None.
    pub next_at: Option<String>,
    pub last_at: Option<String>,
    /// The last run's result: 0 ok, otherwise the code; None: never ran, or stopped.
    pub last_result: Option<i64>,
    /// The last run was stopped (by the user or the task's time limit), not failed.
    pub stopped: bool,
    pub running: bool,
    pub enabled: bool,
    /// The project a bot works in.
    pub project: Option<String>,
    /// What it runs (program and arguments), for the tooltip.
    pub command: String,
    pub has_log: bool,
    /// A Claude cron expression ("0 9 * * 1"), for the page to compute the next run.
    pub cron: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Jobs {
    pub list: Vec<Job>,
    /// Why some source is missing (shown under the list).
    pub notes: Vec<String>,
}

// ---- pure parts (unit-tested) -------------------------------------------------

/// The text inside the first `<tag>...</tag>` (or None).
fn tag<'a>(xml: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}>");
    let close = format!("</{name}>");
    let a = xml.find(&open)? + open.len();
    let b = xml[a..].find(&close)? + a;
    Some(&xml[a..b])
}

fn unescape(s: &str) -> String {
    s.replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

/// What a task's XML says it runs: (command, arguments, working folder, author).
pub fn task_action(xml: &str) -> (String, String, String, String) {
    let exec = tag(xml, "Exec").unwrap_or("");
    let get = |x: &str, n: &str| tag(x, n).map(unescape).unwrap_or_default();
    (
        get(exec, "Command"),
        get(exec, "Arguments"),
        get(exec, "WorkingDirectory"),
        get(xml, "Author"),
    )
}

/// "PT2H30M" -> "2 h 30 min"
fn duration_text(iso: &str) -> Option<String> {
    let t = iso.strip_prefix('P')?;
    let (days, time) = match t.split_once('T') {
        Some((d, t)) => (d, t),
        None => (t, ""),
    };
    let mut parts = Vec::new();
    if let Some(d) = days.strip_suffix('D').and_then(|d| d.parse::<u32>().ok()) {
        parts.push(format!("{d} d"));
    }
    let mut num = String::new();
    for c in time.chars() {
        if c.is_ascii_digit() {
            num.push(c);
        } else {
            let unit = match c {
                'H' => "h",
                'M' => "min",
                'S' => "s",
                _ => return None,
            };
            parts.push(format!("{num} {unit}"));
            num.clear();
        }
    }
    (!parts.is_empty()).then(|| parts.join(" "))
}

/// "HH:MM" of a StartBoundary ("2026-01-01T22:30:00").
fn clock(start: &str) -> String {
    start
        .split_once('T')
        .map_or_else(String::new, |(_, t)| t.chars().take(5).collect())
}

/// A short schedule for the first trigger: "Daily 22:30", "Sundays 03:00",
/// "Every 2 h", "At log on", ...
pub fn schedule_text(xml: &str) -> String {
    let Some(trig) = tag(xml, "Triggers") else {
        return "No trigger".into();
    };
    let rep = tag(trig, "Repetition")
        .and_then(|r| tag(r, "Interval"))
        .and_then(duration_text);
    if let Some(r) = &rep {
        return format!("Every {r}");
    }
    if let Some(cal) = tag(trig, "CalendarTrigger") {
        let at = clock(tag(cal, "StartBoundary").unwrap_or(""));
        if let Some(day) = tag(cal, "ScheduleByDay") {
            let n = tag(day, "DaysInterval")
                .and_then(|d| d.trim().parse::<u32>().ok())
                .unwrap_or(1);
            return if n == 1 {
                format!("Daily {at}")
            } else {
                format!("Every {n} days {at}")
            };
        }
        if let Some(week) = tag(cal, "ScheduleByWeek") {
            let days: Vec<&str> = [
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Saturday",
                "Sunday",
            ]
            .into_iter()
            .filter(|d| {
                week.contains(&format!("<{d} />"))
                    || week.contains(&format!("<{d}/>"))
                    || week.contains(&format!("<{d}></{d}>"))
            })
            .collect();
            return match days.len() {
                0 => format!("Weekly {at}"),
                1 => format!("{}s {at}", days[0]),
                7 => format!("Daily {at}"),
                _ => format!(
                    "{} {at}",
                    days.iter().map(|d| &d[..3]).collect::<Vec<_>>().join(", ")
                ),
            };
        }
        if tag(cal, "ScheduleByMonth").is_some() || tag(cal, "ScheduleByMonthDayOfWeek").is_some() {
            return format!("Monthly {at}");
        }
        return format!("At {at}");
    }
    if let Some(t) = tag(trig, "TimeTrigger") {
        let s = tag(t, "StartBoundary").unwrap_or("");
        return format!(
            "Once {}",
            s.replace('T', " ").chars().take(16).collect::<String>()
        );
    }
    for (t, text) in [
        ("LogonTrigger", "At log on"),
        ("BootTrigger", "At startup"),
        ("IdleTrigger", "When idle"),
        ("EventTrigger", "On an event"),
        ("SessionStateChangeTrigger", "On unlock or connect"),
        ("RegistrationTrigger", "When saved"),
    ] {
        if trig.contains(&format!("<{t}")) {
            return text.into();
        }
    }
    "Custom".into()
}

/// Vendors whose scheduled tasks are not the user's own.
const VENDORS: &[&str] = &[
    "microsoft",
    "onedrive",
    "googleupdate",
    "googlesystem",
    "google\\",
    "edgeupdate",
    "nvidia",
    "nvtm",
    "nvdriver",
    "nvprofile",
    "nvnode",
    "adobe",
    "opera",
    "brave",
    "mozilla",
    "firefox",
    "dropbox",
    "intel",
    "amd",
    "razer",
    "corsair",
    "logitech",
    "ccleaner",
    "avast",
    "avg",
    "norton",
    "mcafee",
    "zoom",
    "steam",
    "epic games",
    "asus",
    "gigabyte",
    "msi",
    "lenovo",
    "dell",
    "hp ",
    "hpaudio",
    "realtek",
    "apple",
    "itunes",
    "java",
    "oracle",
    "npcap",
    "office",
    "teams",
    "wpsystem",
    "user_feed",
];

/// Whether `v` starts a word of `name` (at the start or after a non-letter).
fn word_start(name: &str, v: &str) -> bool {
    name.match_indices(v).any(|(i, _)| {
        i == 0
            || !name[..i]
                .chars()
                .next_back()
                .is_some_and(char::is_alphanumeric)
    })
}

/// Whether a task is one the user made: not in Windows' own folder, not by
/// Microsoft, not a vendor's updater.
pub fn user_made(path: &str, author: &str, command: &str) -> bool {
    let p = path.to_ascii_lowercase();
    if p.starts_with("\\microsoft\\") || author.to_ascii_lowercase().contains("microsoft") {
        return false;
    }
    let name = p.rsplit('\\').next().unwrap_or(&p);
    let cmd = command.to_ascii_lowercase();
    // a program under Windows' folder with no user script is Windows' own
    if cmd.contains("\\windows\\system32\\")
        && !cmd.contains(".ps1")
        && !cmd.contains(".bat")
        && !cmd.contains(".cmd")
        && !cmd.contains(".py")
        && !cmd.contains(".js")
        && !cmd.contains(".mjs")
    {
        return false;
    }
    !VENDORS
        .iter()
        .any(|v| word_start(name, v) || p.starts_with(&format!("\\{v}")))
}

/// The project a task works in, when its command, arguments or folder is
/// inside one of `tops` (the deepest match wins). Returns the project's name.
pub fn project_of(tops: &[String], texts: &[&str]) -> Option<String> {
    let low: Vec<String> = texts
        .iter()
        .map(|t| t.to_ascii_lowercase().replace('/', "\\"))
        .collect();
    tops.iter()
        .filter(|t| t.len() > 3)
        .filter(|t| {
            let tl = t.to_ascii_lowercase().trim_end_matches('\\').to_string();
            low.iter()
                .any(|x| x.contains(&(tl.clone() + "\\")) || x.trim_end_matches('\\') == tl)
        })
        .max_by_key(|t| t.len())
        .map(|t| {
            Path::new(t)
                .file_name()
                .map_or_else(|| t.clone(), |n| n.to_string_lossy().into_owned())
        })
}

/// A log file the task names in its arguments (`> C:\x\run.log`, `-Log C:\x.txt`).
pub fn log_in_args(args: &str) -> Option<String> {
    let low = args.to_ascii_lowercase();
    for ext in [".log", ".txt"] {
        let mut from = 0;
        while let Some(i) = low[from..].find(ext) {
            let end = from + i + ext.len();
            let after = low[end..].chars().next();
            if after.is_none_or(|c| c == '"' || c == '\'' || c.is_whitespace()) {
                // back to the start of the path: a drive letter, after a quote, space or '>'
                let head = &args[..end];
                let start = head
                    .rfind(['"', '\'', '>'])
                    .map_or_else(|| head.rfind(' ').map_or(0, |s| s + 1), |s| s + 1);
                let p = head[start..].trim();
                if p.len() > 3 && p.as_bytes()[1] == b':' {
                    return Some(p.to_string());
                }
            }
            from = end;
        }
    }
    None
}

/// A Task Scheduler DATE (days since 1899-12-30, local time) as a local
/// "YYYY-MM-DDTHH:MM:SS"; None for "never" (0 or the 1899 base) .
pub fn ole_date(d: f64) -> Option<String> {
    if !d.is_finite() || d < 1.0 {
        return None;
    }
    let days = d.floor() as i64;
    let secs = ((d - d.floor()) * 86_400.0).round() as i64;
    // 1899-12-30 is day 0; 1970-01-01 is day 25569
    let (y, m, dd) = civil_from_days(days - 25_569);
    let (h, mi, s) = (secs / 3600, (secs % 3600) / 60, secs % 60);
    if h >= 24 {
        return ole_date(d.floor() + 1.0);
    }
    Some(format!("{y:04}-{m:02}-{dd:02}T{h:02}:{mi:02}:{s:02}"))
}

/// Days since 1970-01-01 to (year, month, day) (Howard Hinnant's algorithm).
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// Task Scheduler result codes that are not a failure of the last run.
pub fn last_result(code: i32) -> (Option<i64>, bool) {
    match code as u32 {
        0x0004_1303 => (None, false),                  // has not run yet
        STOPPED => (None, false),                      // stopped, not failed (see `stopped`)
        0x0004_1301 => (Some(0), true),                // running now
        0x0004_1300 | 0x0004_1325 => (Some(0), false), // ready / queued
        c => (Some(i64::from(c as i32)), false),
    }
}

/// SCHED_S_TASK_TERMINATED: the last run was stopped (the user or a time limit).
const STOPPED: u32 = 0x0004_1306;

/// Whether a result code says the last run was stopped rather than failed.
pub fn stopped(code: i32) -> bool {
    code as u32 == STOPPED
}

/// One CSV line (quoted fields with "" for a quote).
pub fn csv_fields(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut q = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, q) {
            ('"', true) if chars.peek() == Some(&'"') => {
                cur.push('"');
                chars.next();
            }
            ('"', _) => q = !q,
            (',', false) => out.push(std::mem::take(&mut cur)),
            _ => cur.push(c),
        }
    }
    out.push(cur);
    out
}

/// `schtasks /query /fo csv /v` (the fallback). Columns by position, since the
/// header and the words are in the user's Windows language: 1 TaskName,
/// 2 Next Run Time, 3 Status, 5 Last Run Time, 6 Last Result, 7 Author,
/// 8 Task To Run, 9 Start In, 11 Scheduled Task State, 17 Schedule. The dates
/// stay as Windows wrote them. Header lines (repeated per folder) are skipped.
pub fn parse_schtasks_csv(out: &str, tops: &[String]) -> Vec<Job> {
    let mut list = Vec::new();
    let mut header: Option<String> = None;
    for line in out.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let f = csv_fields(line);
        if f.len() < 18 {
            continue;
        }
        if header.is_none() {
            header = Some(f[1].clone());
        }
        if Some(&f[1]) == header.as_ref() {
            continue;
        }
        let path = f[1].clone();
        let (author, cmd, dir) = (&f[7], &f[8], &f[9]);
        if !user_made(&path, author, cmd) || list.iter().any(|j: &Job| j.id == path) {
            continue;
        }
        let project = project_of(tops, &[cmd, dir]);
        let code = f[6].trim().parse::<i64>().ok();
        let enabled = !f[11].to_ascii_lowercase().contains("disabled");
        list.push(Job {
            id: path.clone(),
            src: if project.is_some() {
                "bot".into()
            } else {
                "win".into()
            },
            name: path.rsplit('\\').next().unwrap_or(&path).to_string(),
            sched: f[17].trim().to_string(),
            next_at: Some(f[2].clone()).filter(|s| s.chars().any(|c| c.is_ascii_digit())),
            last_at: Some(f[5].clone())
                .filter(|s| s.chars().any(|c| c.is_ascii_digit()) && !s.starts_with("11/30/1999")),
            last_result: code.map(|c| last_result(c as i32).0).unwrap_or(None),
            stopped: code.is_some_and(|c| stopped(c as i32)),
            running: f[3].eq_ignore_ascii_case("running"),
            enabled,
            project,
            command: cmd.clone(),
            has_log: log_in_args(cmd).is_some(),
            cron: None,
        });
    }
    list
}

/// Claude Code's durable cron tasks from one `scheduled_tasks.json` (a list,
/// or `{ "tasks": [...] }`; fields `id`, `cron`, `prompt`).
pub fn parse_claude_tasks(text: &str, file: &str, project: Option<&str>) -> Vec<Job> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let items = v
        .get("tasks")
        .and_then(|t| t.as_array())
        .or_else(|| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut out = Vec::new();
    for (i, t) in items.iter().enumerate() {
        let s = |k: &str| t.get(k).and_then(|x| x.as_str()).map(str::to_string);
        let Some(cron) = s("cron").or_else(|| s("schedule")) else {
            continue;
        };
        let prompt = s("prompt").unwrap_or_default();
        let name = prompt
            .lines()
            .next()
            .unwrap_or("")
            .trim()
            .chars()
            .take(60)
            .collect::<String>();
        let id = s("id").unwrap_or_else(|| i.to_string());
        out.push(Job {
            id: format!("claude:{file}#{id}"),
            src: "cron".into(),
            name: if name.is_empty() {
                format!("Claude task {id}")
            } else {
                name
            },
            sched: cron.clone(),
            next_at: None,
            last_at: t
                .get("lastFiredAt")
                .and_then(|x| x.as_str())
                .map(str::to_string),
            last_result: None,
            stopped: false,
            running: false,
            enabled: t.get("paused").and_then(|x| x.as_bool()) != Some(true),
            project: project.map(str::to_string),
            command: String::new(),
            has_log: false,
            cron: Some(cron),
        });
    }
    out
}

// ---- reading the real ones ----------------------------------------------------------

struct Raw {
    path: String,
    xml: String,
    enabled: bool,
    running: bool,
    last: f64,
    next: f64,
    result: i32,
}

/// Every task outside `\Microsoft\` through the Task Scheduler COM API.
fn read_com() -> Result<Vec<Raw>, String> {
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
        CoUninitialize,
    };
    use windows::Win32::System::TaskScheduler::{
        ITaskFolder, ITaskService, TASK_STATE_RUNNING, TaskScheduler,
    };
    use windows::Win32::System::Variant::VARIANT;
    use windows::core::BSTR;
    // SAFETY: COM on this worker thread, released before CoUninitialize.
    unsafe {
        let init = CoInitializeEx(None, COINIT_MULTITHREADED);
        let res = (|| -> windows::core::Result<Vec<Raw>> {
            let svc: ITaskService = CoCreateInstance(&TaskScheduler, None, CLSCTX_INPROC_SERVER)?;
            let e = VARIANT::default();
            svc.Connect(&e, &e, &e, &e)?;
            let mut out = Vec::new();
            let mut todo: Vec<ITaskFolder> = vec![svc.GetFolder(&BSTR::from("\\"))?];
            while let Some(f) = todo.pop() {
                let fpath = f.Path().map(|b| b.to_string()).unwrap_or_default();
                if fpath.to_ascii_lowercase().starts_with("\\microsoft") {
                    continue;
                }
                if let Ok(subs) = f.GetFolders(0) {
                    for i in 1..=subs.Count().unwrap_or(0) {
                        if let Ok(s) = subs.get_Item(&VARIANT::from(i)) {
                            todo.push(s);
                        }
                    }
                }
                // 1 = TASK_ENUM_HIDDEN: hidden tasks are the user's too
                let Ok(tasks) = f.GetTasks(1) else { continue };
                for i in 1..=tasks.Count().unwrap_or(0) {
                    let Ok(t) = tasks.get_Item(&VARIANT::from(i)) else {
                        continue;
                    };
                    out.push(Raw {
                        path: t.Path().map(|b| b.to_string()).unwrap_or_default(),
                        xml: t.Xml().map(|b| b.to_string()).unwrap_or_default(),
                        enabled: t.Enabled().is_ok_and(|b| b.as_bool()),
                        running: t.State().is_ok_and(|s| s == TASK_STATE_RUNNING),
                        last: t.LastRunTime().unwrap_or(0.0),
                        next: t.NextRunTime().unwrap_or(0.0),
                        result: t.LastTaskResult().unwrap_or(0x0004_1303),
                    });
                }
            }
            Ok(out)
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        res.map_err(|e| e.to_string())
    }
}

fn job_of(r: &Raw, tops: &[String]) -> Option<Job> {
    let (cmd, args, dir, author) = task_action(&r.xml);
    if !user_made(&r.path, &author, &cmd) {
        return None;
    }
    let project = project_of(tops, &[&cmd, &args, &dir]);
    let (result, running_code) = last_result(r.result);
    let command = if args.is_empty() {
        cmd.clone()
    } else {
        format!("{cmd} {args}")
    };
    Some(Job {
        id: r.path.clone(),
        src: if project.is_some() {
            "bot".into()
        } else {
            "win".into()
        },
        name: r.path.rsplit('\\').next().unwrap_or(&r.path).to_string(),
        sched: schedule_text(&r.xml),
        next_at: if r.enabled { ole_date(r.next) } else { None },
        last_at: ole_date(r.last),
        last_result: if ole_date(r.last).is_some() {
            result
        } else {
            None
        },
        stopped: ole_date(r.last).is_some() && stopped(r.result),
        running: r.running || running_code,
        enabled: r.enabled,
        project,
        has_log: log_path(&args, &dir).is_some(),
        command,
        cron: None,
    })
}

/// The log a task writes: named in its arguments, or the newest .log in
/// `<working folder>\logs`.
fn log_path(args: &str, dir: &str) -> Option<PathBuf> {
    if let Some(p) = log_in_args(args) {
        return Some(PathBuf::from(p));
    }
    if dir.is_empty() {
        return None;
    }
    let logs = Path::new(dir.trim_matches('"')).join("logs");
    std::fs::read_dir(logs)
        .ok()?
        .flatten()
        .filter(|e| {
            e.path()
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("log"))
        })
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
        .map(|e| e.path())
}

/// The last `lines` lines of a text file (the end of it only, at most 64 KB).
fn tail(path: &Path, lines: usize) -> Result<Vec<String>, String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(path).map_err(|e| format!("cannot read the log: {e}"))?;
    let len = f.metadata().map_or(0, |m| m.len());
    let from = len.saturating_sub(64 * 1024);
    f.seek(SeekFrom::Start(from)).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    f.take(64 * 1024)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&buf);
    let all: Vec<&str> = text.lines().collect();
    let skip = all.len().saturating_sub(lines);
    Ok(all[skip..]
        .iter()
        .map(|l| l.chars().take(400).collect())
        .collect())
}

// ---- the fake (sandbox mode) ------------------------------------------------------

struct FakeTask {
    path: &'static str,
    enabled: bool,
    runs: u32,
}

fn fake_log_file() -> PathBuf {
    e2e::app_data_dir().join("fake-tasks.log")
}

fn fake_note(line: &str) {
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(fake_log_file())
    {
        let _ = writeln!(f, "{line}");
    }
}

#[derive(Default)]
pub struct Tasks {
    fake: Mutex<Option<Vec<FakeTask>>>,
}

impl Tasks {
    fn with_fake<T>(&self, f: impl FnOnce(&mut Vec<FakeTask>) -> T) -> T {
        let mut g = self.fake.lock().unwrap_or_else(|e| e.into_inner());
        let list = g.get_or_insert_with(|| {
            vec![
                FakeTask {
                    path: "\\Helm test\\Clean Downloads",
                    enabled: true,
                    runs: 0,
                },
                FakeTask {
                    path: "\\Helm test\\job-hunter scan",
                    enabled: true,
                    runs: 0,
                },
                FakeTask {
                    path: "\\Helm test\\Weekly backup",
                    enabled: false,
                    runs: 0,
                },
            ]
        });
        f(list)
    }

    fn fake_list(&self, tops: &[String]) -> Vec<Job> {
        let root = e2e::sandbox()
            .map(|s| s.root().to_string_lossy().into_owned())
            .unwrap_or_default();
        self.with_fake(|l| {
            l.iter()
                .enumerate()
                .map(|(i, t)| {
                    let bot = t.path.contains("job-hunter");
                    let cmd = if bot {
                        format!("node {root}\\alpha\\scan.mjs")
                    } else {
                        "pwsh -File C:\\Scripts\\task.ps1".into()
                    };
                    let project = if bot {
                        project_of(tops, &[&cmd]).or(Some("alpha".into()))
                    } else {
                        None
                    };
                    Job {
                        id: t.path.into(),
                        src: if bot { "bot".into() } else { "win".into() },
                        name: t.path.rsplit('\\').next().unwrap_or(t.path).into(),
                        sched: ["Sundays 03:00", "Every 2 h", "Daily 22:30"][i].into(),
                        next_at: t.enabled.then(|| "2030-01-06T03:00:00".to_string()),
                        last_at: Some("2026-11-22T03:00:00".into()),
                        last_result: Some(if i == 0 && t.runs == 0 { 1 } else { 0 }),
                        stopped: false,
                        running: false,
                        enabled: t.enabled,
                        project,
                        command: cmd,
                        has_log: bot,
                        cron: None,
                    }
                })
                .collect()
        })
    }

    /// Everything scheduled, for the projects in `tops` (bots and Claude tasks).
    pub fn list(&self, tops: &[String], home: &Path) -> Jobs {
        let mut notes = Vec::new();
        let mut list = if e2e::active() {
            self.fake_list(tops)
        } else {
            match read_com() {
                Ok(raw) => raw.iter().filter_map(|r| job_of(r, tops)).collect(),
                Err(e) => {
                    tracing::warn!(
                        area = "jobs",
                        reason = e.as_str(),
                        "Task Scheduler unavailable; trying schtasks"
                    );
                    let args = [
                        "/query".to_string(),
                        "/fo".into(),
                        "csv".into(),
                        "/v".into(),
                    ];
                    let r = exec::run_program("schtasks.exe", &args, None, &[], 30_000);
                    if r.code == Some(0) {
                        parse_schtasks_csv(&r.stdout, tops)
                    } else {
                        notes.push("Windows scheduled tasks could not be read.".into());
                        Vec::new()
                    }
                }
            }
        };
        // Claude Code's durable cron tasks
        let mut files: Vec<(PathBuf, Option<String>)> =
            vec![(home.join(".claude").join("scheduled_tasks.json"), None)];
        for t in tops {
            let name = Path::new(t)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned());
            files.push((
                Path::new(t).join(".claude").join("scheduled_tasks.json"),
                name,
            ));
        }
        let mut found = false;
        for (f, project) in files {
            if let Ok(text) = std::fs::read_to_string(&f) {
                found = true;
                list.extend(parse_claude_tasks(
                    &text,
                    &f.to_string_lossy(),
                    project.as_deref(),
                ));
            }
        }
        if !found {
            notes.push("Claude /loop tasks live inside their Claude session, so Helm cannot list them. Durable Claude cron tasks show here (from .claude/scheduled_tasks.json).".into());
        }
        Jobs { list, notes }
    }

    fn find(&self, id: &str) -> Result<Raw, String> {
        read_com()?
            .into_iter()
            .find(|r| r.path == id)
            .ok_or_else(|| "That task is gone".to_string())
    }

    /// The task, only when it is one Helm lists (the user's own): Windows' and
    /// other vendors' tasks are never run, paused or read, whatever id the page sends.
    fn own(&self, id: &str) -> Result<Raw, String> {
        let raw = self.find(id)?;
        job_of(&raw, &[]).ok_or_else(|| "Helm only changes your own tasks".to_string())?;
        Ok(raw)
    }

    /// Starts a Windows task now.
    pub fn run(&self, id: &str) -> Result<(), String> {
        if e2e::active() {
            return self.with_fake(|l| match l.iter_mut().find(|t| t.path == id) {
                Some(t) => {
                    t.runs += 1;
                    fake_note(&format!("run {id}"));
                    Ok(())
                }
                None => Err("That task is gone".into()),
            });
        }
        if id.starts_with("claude:") {
            return Err("Claude tasks run inside Claude Code".into());
        }
        self.own(id)?;
        com_task(id, |t| unsafe {
            t.Run(&windows::Win32::System::Variant::VARIANT::default())
                .map(|_| ())
        })
    }

    /// Pauses (disables) or resumes (enables) a Windows task.
    pub fn set_enabled(&self, id: &str, on: bool) -> Result<(), String> {
        if e2e::active() {
            return self.with_fake(|l| match l.iter_mut().find(|t| t.path == id) {
                Some(t) => {
                    t.enabled = on;
                    fake_note(&format!("{} {id}", if on { "enable" } else { "disable" }));
                    Ok(())
                }
                None => Err("That task is gone".into()),
            });
        }
        if id.starts_with("claude:") {
            return Err("Pause a Claude task in Claude Code".into());
        }
        self.own(id)?;
        com_task(id, |t| unsafe {
            t.SetEnabled(windows::Win32::Foundation::VARIANT_BOOL::from(on))
        })
    }

    /// The end of the log of a task's last run.
    pub fn log(&self, id: &str) -> Result<Vec<String>, String> {
        if e2e::active() {
            let p = fake_log_file().with_file_name("fake-bot.log");
            if !p.exists() {
                let _ = std::fs::write(
                    &p,
                    "scan.mjs --source test\nFetched 12 posts\n3 new since the last scan\nSaved to data/matches.json\n",
                );
            }
            return tail(&p, 40);
        }
        let raw = self.own(id)?;
        let (_, args, dir, _) = task_action(&raw.xml);
        let p = log_path(&args, &dir).ok_or_else(|| "This task names no log file".to_string())?;
        tail(&p, 40)
    }
}

/// Runs `f` on the registered task at `path`, with a readable error for a
/// task Windows will not let this user change.
fn com_task(
    path: &str,
    f: impl FnOnce(&windows::Win32::System::TaskScheduler::IRegisteredTask) -> windows::core::Result<()>,
) -> Result<(), String> {
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
        CoUninitialize,
    };
    use windows::Win32::System::TaskScheduler::{ITaskService, TaskScheduler};
    use windows::Win32::System::Variant::VARIANT;
    use windows::core::BSTR;
    // SAFETY: COM on this worker thread, released before CoUninitialize.
    unsafe {
        let init = CoInitializeEx(None, COINIT_MULTITHREADED);
        let r = (|| -> windows::core::Result<()> {
            let svc: ITaskService = CoCreateInstance(&TaskScheduler, None, CLSCTX_INPROC_SERVER)?;
            let e = VARIANT::default();
            svc.Connect(&e, &e, &e, &e)?;
            let (folder, name) = path.rsplit_once('\\').unwrap_or(("", path));
            let folder =
                svc.GetFolder(&BSTR::from(if folder.is_empty() { "\\" } else { folder }))?;
            let task = folder.GetTask(&BSTR::from(name))?;
            f(&task)
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        r.map_err(|e| {
            if e.code().0 as u32 == 0x8007_0005 {
                "Windows did not allow it: this task belongs to an administrator or another user. Run Helm as administrator to change it.".to_string()
            } else {
                e.message().to_string()
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>PC\Liraz</Author><URI>\Clean Downloads</URI></RegistrationInfo>
  <Triggers><CalendarTrigger><StartBoundary>2026-01-04T03:00:00</StartBoundary><Enabled>true</Enabled>
    <ScheduleByWeek><DaysOfWeek><Sunday /></DaysOfWeek><WeeksInterval>1</WeeksInterval></ScheduleByWeek></CalendarTrigger></Triggers>
  <Actions Context="Author"><Exec><Command>pwsh.exe</Command><Arguments>-File C:\Scripts\clean-downloads.ps1 -OlderThan 30 *&gt; "C:\Scripts\logs\clean.log"</Arguments><WorkingDirectory>C:\Scripts</WorkingDirectory></Exec></Actions>
</Task>"#;

    #[test]
    fn what_a_task_runs() {
        let (cmd, args, dir, author) = task_action(XML);
        assert_eq!(cmd, "pwsh.exe");
        assert_eq!(
            args,
            r#"-File C:\Scripts\clean-downloads.ps1 -OlderThan 30 *> "C:\Scripts\logs\clean.log""#
        );
        assert_eq!(dir, "C:\\Scripts");
        assert_eq!(author, "PC\\Liraz");
        assert_eq!(
            log_in_args(&args).as_deref(),
            Some("C:\\Scripts\\logs\\clean.log")
        );
    }

    #[test]
    fn schedules_in_words() {
        assert_eq!(schedule_text(XML), "Sundays 03:00");
        let daily = "<Triggers><CalendarTrigger><StartBoundary>2026-01-01T22:30:00</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger></Triggers>";
        assert_eq!(schedule_text(daily), "Daily 22:30");
        let rep = "<Triggers><TimeTrigger><Repetition><Interval>PT2H</Interval></Repetition><StartBoundary>2026-01-01T08:00:00</StartBoundary></TimeTrigger></Triggers>";
        assert_eq!(schedule_text(rep), "Every 2 h");
        let rep2 = "<Triggers><CalendarTrigger><Repetition><Interval>PT1H30M</Interval></Repetition></CalendarTrigger></Triggers>";
        assert_eq!(schedule_text(rep2), "Every 1 h 30 min");
        assert_eq!(
            schedule_text(
                "<Triggers><LogonTrigger><Enabled>true</Enabled></LogonTrigger></Triggers>"
            ),
            "At log on"
        );
        assert_eq!(
            schedule_text("<Triggers><BootTrigger /></Triggers>"),
            "At startup"
        );
        let two = "<Triggers><CalendarTrigger><StartBoundary>2026-01-01T09:00:00</StartBoundary><ScheduleByWeek><DaysOfWeek><Monday /><Thursday /></DaysOfWeek></ScheduleByWeek></CalendarTrigger></Triggers>";
        assert_eq!(schedule_text(two), "Mon, Thu 09:00");
        assert_eq!(schedule_text("<Task></Task>"), "No trigger");
    }

    #[test]
    fn only_the_users_own_tasks() {
        assert!(user_made("\\Clean Downloads", "PC\\Liraz", "pwsh.exe"));
        assert!(user_made("\\job-hunter\\LinkedIn scan", "", "node.exe"));
        assert!(!user_made(
            "\\Microsoft\\Windows\\Defrag\\ScheduledDefrag",
            "",
            "defrag.exe"
        ));
        assert!(!user_made(
            "\\OneDrive Standalone Update Task-S-1-5-21",
            "",
            "OneDriveStandaloneUpdater.exe"
        ));
        assert!(!user_made(
            "\\GoogleUpdateTaskMachineCore",
            "",
            "GoogleUpdate.exe"
        ));
        assert!(!user_made(
            "\\MicrosoftEdgeUpdateTaskMachineUA",
            "",
            "MicrosoftEdgeUpdate.exe"
        ));
        assert!(!user_made(
            "\\NvTmRep_CrashReport1",
            "NVIDIA Corporation",
            "NvTmRep.exe"
        ));
        assert!(!user_made("\\Some task", "Microsoft Corporation", "x.exe"));
        // a Windows program with no script of the user's is Windows' own
        assert!(!user_made(
            "\\CreateExplorerShellUnelevatedTask",
            "",
            "C:\\Windows\\System32\\explorer.exe /NOUACCHECK"
        ));
        // but a script run through a Windows program is the user's
        assert!(user_made(
            "\\capture",
            "",
            "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -File C:\\Code\\x\\capture.ps1"
        ));
    }

    #[test]
    fn bots_are_tasks_inside_a_project() {
        let tops = vec![
            "C:\\Code".to_string(),
            "C:\\Code\\Personal\\job-hunter".to_string(),
            "C:\\Code\\Work\\songhunt".to_string(),
        ];
        assert_eq!(
            project_of(
                &tops,
                &[
                    "node.exe",
                    "C:\\Code\\Personal\\job-hunter\\scan.mjs --source linkedin",
                    ""
                ]
            )
            .as_deref(),
            Some("job-hunter")
        );
        assert_eq!(
            project_of(&tops, &["", "", "c:/code/work/songhunt"]).as_deref(),
            Some("songhunt")
        );
        assert_eq!(
            project_of(
                &tops,
                &["pwsh.exe", "-File C:\\Scripts\\x.ps1", "C:\\Scripts"]
            ),
            None
        );
        // a folder that only starts with a project's name is another folder
        assert_eq!(
            project_of(&tops[2..], &["C:\\Code\\Work\\songhunt-old\\x.ps1"]),
            None
        );
    }

    #[test]
    fn task_scheduler_dates_and_codes() {
        // 2026-11-27 22:30:00 local
        assert_eq!(
            ole_date(46_353.0 + 22.5 / 24.0).as_deref(),
            Some("2026-11-27T22:30:00")
        );
        assert_eq!(ole_date(25_569.0).as_deref(), Some("1970-01-01T00:00:00"));
        assert_eq!(ole_date(0.0), None);
        assert_eq!(ole_date(f64::NAN), None);
        assert_eq!(last_result(0), (Some(0), false));
        assert_eq!(last_result(0x41303), (None, false));
        assert_eq!(last_result(0x41301), (Some(0), true));
        assert_eq!(last_result(1), (Some(1), false));
        // stopped is not failed
        assert_eq!(last_result(0x41306), (None, false));
        assert!(stopped(0x41306) && !stopped(1) && !stopped(0));
        assert_eq!(
            last_result(0x8007_0002_u32 as i32),
            (Some(-2_147_024_894), false)
        );
    }

    #[test]
    fn schtasks_csv_fallback() {
        let csv = "\"HostName\",\"TaskName\",\"Next Run Time\",\"Status\",\"Logon Mode\",\"Last Run Time\",\"Last Result\",\"Author\",\"Task To Run\",\"Start In\",\"Comment\",\"Scheduled Task State\",\"Idle Time\",\"Power Management\",\"Run As User\",\"Delete Task If Not Rescheduled\",\"Stop Task If Runs X Hours and X Mins\",\"Schedule\",\"Schedule Type\"\r\n\
\"PC\",\"\\Clean Downloads\",\"11/30/2026 3:00:00 AM\",\"Ready\",\"Interactive only\",\"11/23/2026 3:00:00 AM\",\"1\",\"PC\\Liraz\",\"pwsh.exe -File C:\\Scripts\\clean.ps1 > C:\\Scripts\\clean.log\",\"C:\\Scripts\",\"N/A\",\"Enabled\",\"Disabled\",\"\",\"Liraz\",\"Disabled\",\"72:00:00\",\"Scheduling data is not available in this format.\",\"Weekly\"\r\n\
\"PC\",\"\\job-hunter scan\",\"N/A\",\"Disabled\",\"Interactive only\",\"11/27/2026 8:00:00 AM\",\"0\",\"PC\\Liraz\",\"node C:\\Code\\Personal\\job-hunter\\scan.mjs\",\"N/A\",\"N/A\",\"Disabled\",\"Disabled\",\"\",\"Liraz\",\"Disabled\",\"72:00:00\",\"Scheduling data is not available in this format.\",\"Daily\"\r\n\
\"PC\",\"\\GoogleUpdateTaskMachineCore\",\"11/28/2026 9:00:00 AM\",\"Ready\",\"Interactive/Background\",\"11/27/2026 9:00:00 AM\",\"0\",\"\",\"C:\\Program Files (x86)\\Google\\Update\\GoogleUpdate.exe /c\",\"N/A\",\"N/A\",\"Enabled\",\"Disabled\",\"\",\"SYSTEM\",\"Disabled\",\"72:00:00\",\"Scheduling data is not available in this format.\",\"Daily\"\r\n\
\"HostName\",\"TaskName\",\"Next Run Time\",\"Status\",\"Logon Mode\",\"Last Run Time\",\"Last Result\",\"Author\",\"Task To Run\",\"Start In\",\"Comment\",\"Scheduled Task State\",\"Idle Time\",\"Power Management\",\"Run As User\",\"Delete Task If Not Rescheduled\",\"Stop Task If Runs X Hours and X Mins\",\"Schedule\",\"Schedule Type\"\r\n";
        let tops = vec!["C:\\Code\\Personal\\job-hunter".to_string()];
        let l = parse_schtasks_csv(csv, &tops);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].name, "Clean Downloads");
        assert_eq!(l[0].src, "win");
        assert_eq!(l[0].last_result, Some(1));
        assert!(l[0].enabled);
        assert!(l[0].has_log);
        assert_eq!(l[0].next_at.as_deref(), Some("11/30/2026 3:00:00 AM"));
        assert_eq!(l[1].src, "bot");
        assert_eq!(l[1].project.as_deref(), Some("job-hunter"));
        assert!(!l[1].enabled);
        assert_eq!(l[1].next_at, None);
        assert_eq!(
            csv_fields("\"a \"\"b\"\"\",c,,\"d,e\""),
            vec!["a \"b\"", "c", "", "d,e"]
        );
    }

    #[test]
    fn only_the_users_own_tasks_are_changed() {
        let raw = |path: &str, author: &str| Raw {
            path: path.into(),
            xml: XML.replace(r"PC\Liraz", author),
            enabled: true,
            running: false,
            last: 0.0,
            next: 0.0,
            result: 0,
        };
        assert!(job_of(&raw(r"\Clean Downloads", r"PC\Liraz"), &[]).is_some());
        assert!(job_of(&raw(r"\Microsoft\Windows\Defrag\ScheduledDefrag", ""), &[]).is_none());
        assert!(job_of(&raw(r"\Some task", "Microsoft Corporation"), &[]).is_none());
        assert!(job_of(&raw(r"\GoogleUpdateTaskMachineCore", ""), &[]).is_none());
    }

    #[test]
    fn claude_cron_tasks() {
        let text = r#"{"tasks":[{"id":"a1b2","cron":"0 9 * * 1","prompt":"/audit-deps\nthen open a PR","recurring":true},{"id":"x","prompt":"no schedule"}]}"#;
        let l = parse_claude_tasks(
            text,
            "C:\\Code\\nebula-app\\.claude\\scheduled_tasks.json",
            Some("nebula-app"),
        );
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].name, "/audit-deps");
        assert_eq!(l[0].cron.as_deref(), Some("0 9 * * 1"));
        assert_eq!(l[0].src, "cron");
        assert_eq!(l[0].project.as_deref(), Some("nebula-app"));
        assert!(l[0].id.ends_with("#a1b2"));
        // a plain list works too; anything else is nothing
        assert_eq!(
            parse_claude_tasks(r#"[{"cron":"*/10 * * * *","prompt":"check"}]"#, "f", None).len(),
            1
        );
        assert!(parse_claude_tasks("not json", "f", None).is_empty());
    }

    #[test]
    fn the_log_tail() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("run.log");
        let text: String = (1..=100).map(|i| format!("line {i}\n")).collect();
        std::fs::write(&p, text).unwrap();
        let t = tail(&p, 3).unwrap();
        assert_eq!(t, vec!["line 98", "line 99", "line 100"]);
        std::fs::create_dir_all(d.path().join("logs")).unwrap();
        std::fs::write(d.path().join("logs").join("a.log"), "x").unwrap();
        assert!(
            log_path("", &d.path().to_string_lossy())
                .unwrap()
                .ends_with("a.log")
        );
        assert_eq!(log_path("", ""), None);
    }
}
