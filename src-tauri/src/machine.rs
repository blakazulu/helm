//! The machine strip and its dashboard: CPU and memory (Win32), the NVIDIA GPU
//! (NVML, loaded at run time), the top processes by RAM and VRAM, ending a
//! process, and GPU power limit presets.
//!
//! The page drives every sample; nothing here runs on a timer of its own. It
//! asks for a light `sample` once a second while the strip is in view and Nova
//! has the focus, and for `procs` only while the dashboard, the Control
//! center's Machine section or its window is open.
//!
//! - CPU: `GetSystemTimes` twice, the busy share between the two calls.
//! - Memory: `GlobalMemoryStatusEx`.
//! - GPU: NVML (`nvml.dll` from System32, by full path); without it,
//!   `nvidia-smi` at most every 3 s; without that, no GPU.
//! - CPU temperature: Windows has no reliable source without a driver (the
//!   ACPI thermal zone in WMI is absent or wrong on most desktop boards), so
//!   Nova says so instead of showing a made-up number.
//! - Per-process VRAM: NVML cannot tell under WDDM (Windows manages the
//!   memory), so it comes from the `GPU Process Memory` performance counters,
//!   the same ones Task Manager reads.
//!
//! Sandbox mode (the end-to-end tests) never loads NVML and never changes a
//! power limit: the GPU is a fake one (`NOVA_E2E_GPU=none`: no GPU;
//! `NOVA_E2E_GPU_ADMIN=0`: power changes refused as when not elevated), and
//! only Nova's own child processes are listed or may be ended.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Win32::Foundation::{CloseHandle, FILETIME};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::{
    K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2,
};
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::{
    GetProcessTimes, GetSystemTimes, OpenProcess, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, QueryFullProcessImageNameW,
    TerminateProcess,
};
use windows::core::PWSTR;

use crate::{admin, e2e, exec};

/// What the page shows when Nova cannot change the power limit for lack of rights.
pub const NOT_ADMIN: &str = "Nova is not running as administrator, and changing the GPU power limit needs it. Turn on Settings > General > Start as administrator, then restart Nova.";

// ---- what the page gets ------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub vram_total: u64,
    /// The card's stock limit, and the range NVML accepts, in watts.
    pub power_default_w: Option<f64>,
    pub power_min_w: Option<f64>,
    pub power_max_w: Option<f64>,
    /// 60%, 90% and the stock limit, whole watts (empty when the stock limit is unknown).
    pub presets: Vec<u32>,
    /// "nvml", "nvidia-smi" or "test"
    pub source: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub cpu_name: String,
    pub cores: u32,
    pub threads: u32,
    pub ram_total: u64,
    pub gpu: Option<GpuInfo>,
    /// Why there is no GPU (no NVIDIA card, no driver).
    pub gpu_note: Option<String>,
    /// Always false: see the module comment.
    pub cpu_temp: bool,
    pub elevated: bool,
    /// Nova's own process id (its row cannot be ended).
    pub pid: u32,
    pub sandbox: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuSample {
    pub load: f64,
    pub vram_used: u64,
    pub vram_total: u64,
    pub temp: Option<f64>,
    pub power_w: Option<f64>,
    pub limit_w: Option<f64>,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    /// Share of all logical processors busy since the previous sample, 0 to 100.
    pub cpu: f64,
    pub ram_used: u64,
    pub ram_total: u64,
    pub gpu: Option<GpuSample>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Proc {
    pub pid: u32,
    pub name: String,
    /// Private working set (Task Manager's Memory column), bytes.
    pub ram: u64,
    /// Dedicated GPU memory, bytes.
    pub vram: u64,
    /// Share of all logical processors since the previous list, 0 to 100.
    pub cpu: f64,
    pub path: Option<String>,
    /// Why it cannot be ended from Nova (None: it can).
    pub sys: Option<String>,
    /// When it started (FILETIME, 100 ns ticks): the page sends it back with End, so a
    /// process id Windows has given to a newer process is never ended by mistake.
    /// As decimal text: the ticks are past 2^53, which a JavaScript number
    /// cannot hold exactly.
    pub started: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Procs {
    pub list: Vec<Proc>,
    /// Every process seen (the list holds the top ones only).
    pub total: usize,
    /// Whether per-process VRAM could be read.
    pub vram: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Killed {
    /// The process and the children it started that were ended.
    pub ended: usize,
}

// ---- pure parts (unit-tested) -------------------------------------------------

/// The busy share between two `(idle, total)` readings of `GetSystemTimes`.
pub fn cpu_percent(prev: (u64, u64), now: (u64, u64)) -> f64 {
    let idle = now.0.saturating_sub(prev.0) as f64;
    let total = now.1.saturating_sub(prev.1) as f64;
    if total <= 0.0 {
        return 0.0;
    }
    ((total - idle) / total * 100.0).clamp(0.0, 100.0)
}

/// The process id in a `GPU Process Memory` instance name
/// (`pid_1234_luid_0x00000000_0x0000D1F2_phys_0`).
pub fn pid_of_instance(name: &str) -> Option<u32> {
    let rest = name.strip_prefix("pid_")?;
    rest.split('_').next()?.parse().ok()
}

/// Processes Windows needs; ending one logs you off or crashes the machine.
const CRITICAL: &[&str] = &[
    "system",
    "registry",
    "memory compression",
    "secure system",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "lsaiso.exe",
    "svchost.exe",
    "dwm.exe",
    "fontdrvhost.exe",
    "sihost.exe",
    "ctfmon.exe",
    "audiodg.exe",
    "wudfhost.exe",
    "spoolsv.exe",
    "msmpeng.exe",
    "explorer.exe",
];

/// Why a process may not be ended from Nova, or None when it may.
/// `session` is its Windows session (0: a service; another than Nova's: another
/// user's), `nova_part` whether it is part of Nova (its window's WebView2
/// processes, a terminal's shell, any process Nova started itself), `sandbox_ok`
/// whether sandbox mode allows it (only Nova's own child processes; always true
/// outside).
pub fn refusal(
    name: &str,
    pid: u32,
    own: u32,
    session: Option<u32>,
    own_session: Option<u32>,
    nova_part: bool,
    sandbox_ok: bool,
) -> Option<&'static str> {
    let n = name.to_ascii_lowercase();
    if pid == own {
        return Some("This is Nova");
    }
    if nova_part {
        return Some("Part of Nova");
    }
    if pid == 0 || pid == 4 || CRITICAL.contains(&n.as_str()) {
        return Some("Windows needs this process");
    }
    if session == Some(0) {
        return Some("A Windows service");
    }
    if let (Some(a), Some(b)) = (session, own_session)
        && a != b
    {
        return Some("Another user's process");
    }
    if !sandbox_ok {
        return Some("Sandbox mode: only Nova's own child processes");
    }
    None
}

/// The processes `own` runs inside: its parent, the parent's parent, and so on
/// (a parent may not be younger than its child, or its id was reused).
pub fn ancestors(pairs: &[(u32, u32)], own: u32, started: &HashMap<u32, u64>) -> HashSet<u32> {
    let parent: HashMap<u32, u32> = pairs.iter().map(|&(p, pp)| (p, pp)).collect();
    let mut out = HashSet::new();
    let mut cur = own;
    while let Some(&pp) = parent.get(&cur) {
        if pp == cur || pp == 0 || out.contains(&pp) || !parent.contains_key(&pp) {
            break;
        }
        if let (Some(c), Some(a)) = (started.get(&cur), started.get(&pp))
            && a > c
        {
            break;
        }
        out.insert(pp);
        cur = pp;
    }
    out
}

/// What decides which processes Nova may end, read once per list or End.
pub struct Guard {
    pub own: u32,
    pub own_session: Option<u32>,
    pub sandbox: bool,
    /// Every process Nova started, directly or not.
    pub mine: HashSet<u32>,
    /// Nova itself, the processes it started directly (its window's WebView2,
    /// terminal shells, commands it runs) and everything under its window.
    pub core: HashSet<u32>,
    /// The processes Nova runs inside.
    pub above: HashSet<u32>,
}

impl Guard {
    pub fn new(
        own: u32,
        own_session: Option<u32>,
        sandbox: bool,
        pairs: &[(u32, u32)],
        started: &HashMap<u32, u64>,
        names: &HashMap<u32, String>,
    ) -> Guard {
        let mine = descendants(pairs, own, started);
        let mut core: HashSet<u32> = HashSet::from([own]);
        for &(pid, ppid) in pairs {
            if ppid == own && mine.contains(&pid) {
                core.insert(pid);
                if names
                    .get(&pid)
                    .is_some_and(|n| n.eq_ignore_ascii_case("msedgewebview2.exe"))
                {
                    core.extend(descendants(pairs, pid, started));
                }
            }
        }
        Guard {
            own,
            own_session,
            sandbox,
            mine,
            core,
            above: ancestors(pairs, own, started),
        }
    }

    pub fn why_not(&self, pid: u32, name: &str, session: Option<u32>) -> Option<&'static str> {
        if self.above.contains(&pid) {
            return Some("Nova runs inside it");
        }
        refusal(
            name,
            pid,
            self.own,
            session,
            self.own_session,
            self.core.contains(&pid),
            !self.sandbox || self.mine.contains(&pid),
        )
    }

    /// The processes to end for `target`, the ones it started first (deepest
    /// first), `target` last; an error when it or any of them may not be ended.
    pub fn plan(
        &self,
        target: u32,
        pairs: &[(u32, u32)],
        started: &HashMap<u32, u64>,
        names: &HashMap<u32, String>,
        session: impl Fn(u32) -> Option<u32>,
    ) -> Result<Vec<u32>, String> {
        let tname = names.get(&target).map_or("that process", |n| n.as_str());
        let tree = descendants(pairs, target, started);
        if tree.contains(&self.own) || self.above.contains(&target) {
            return Err(format!("Nova does not end {tname}: Nova runs inside it"));
        }
        if let Some(why) = self.why_not(target, tname, session(target)) {
            return Err(format!("Nova does not end {tname}: {}", why.to_lowercase()));
        }
        // depth of each member below the target
        let parent: HashMap<u32, u32> = pairs.iter().map(|&(p, pp)| (p, pp)).collect();
        let depth = |mut p: u32| {
            let mut d = 0;
            while p != target && d < 64 {
                match parent.get(&p) {
                    Some(&pp) => p = pp,
                    None => break,
                }
                d += 1;
            }
            d
        };
        let mut order: Vec<u32> = tree.iter().copied().collect();
        for m in &order {
            let n = names.get(m).map_or("a process", |n| n.as_str());
            if let Some(why) = self.why_not(*m, n, session(*m)) {
                return Err(format!(
                    "Nova does not end {tname}: it started {n}, which Nova does not end ({})",
                    why.to_lowercase()
                ));
            }
        }
        order.sort_by_key(|m| std::cmp::Reverse(depth(*m)));
        order.push(target);
        Ok(order)
    }
}

/// Every process started (directly or not) by `root`, from (pid, parent pid)
/// pairs. A parent id can be reused by a newer process, so a child must not
/// be older than its parent (`started` gives each process's start time when
/// known).
pub fn descendants(pairs: &[(u32, u32)], root: u32, started: &HashMap<u32, u64>) -> HashSet<u32> {
    let mut out = HashSet::new();
    let mut todo = vec![root];
    while let Some(p) = todo.pop() {
        let pt = started.get(&p).copied();
        for &(pid, ppid) in pairs {
            if ppid != p || pid == p || pid == root || out.contains(&pid) {
                continue;
            }
            if let (Some(a), Some(b)) = (pt, started.get(&pid))
                && *b < a
            {
                continue;
            }
            out.insert(pid);
            todo.push(pid);
        }
    }
    out
}

/// The 60%, 90% and stock presets for a card whose stock limit is `default`,
/// kept inside what the card accepts (a floor above 60% lifts the lower
/// presets; two that land on the same watts become one). Whole watts.
pub fn presets(default: f64, min: Option<f64>, max: Option<f64>) -> Vec<u32> {
    let lo = min.unwrap_or(0.0);
    let hi = max.unwrap_or(f64::MAX);
    let at = |pct: f64| (default * pct).clamp(lo, hi).round() as u32;
    let mut v = vec![at(0.6), at(0.9), default.round() as u32];
    v.dedup();
    v
}

/// One row of `nvidia-smi --query-gpu=... --format=csv,noheader,nounits`
/// in the order of `SMI_QUERY`.
#[derive(Debug, Clone, PartialEq)]
pub struct SmiRow {
    pub name: String,
    pub load: Option<f64>,
    pub vram_used_mib: Option<f64>,
    pub vram_total_mib: Option<f64>,
    pub temp: Option<f64>,
    pub power: Option<f64>,
    pub limit: Option<f64>,
    pub default_limit: Option<f64>,
    pub min_limit: Option<f64>,
    pub max_limit: Option<f64>,
}

pub const SMI_QUERY: &str = "name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit,power.default_limit,power.min_limit,power.max_limit";

/// The first GPU's row; "[N/A]" and "[Not Supported]" become None.
pub fn parse_smi(out: &str) -> Option<SmiRow> {
    let line = out.lines().map(str::trim).find(|l| !l.is_empty())?;
    let f: Vec<&str> = line.split(',').map(str::trim).collect();
    if f.len() < 10 || f[0].is_empty() {
        return None;
    }
    let num = |s: &str| s.parse::<f64>().ok().filter(|v| v.is_finite());
    Some(SmiRow {
        name: f[0].to_string(),
        load: num(f[1]),
        vram_used_mib: num(f[2]),
        vram_total_mib: num(f[3]),
        temp: num(f[4]),
        power: num(f[5]),
        limit: num(f[6]),
        default_limit: num(f[7]),
        min_limit: num(f[8]),
        max_limit: num(f[9]),
    })
}

// ---- the GPU ------------------------------------------------------------------

enum Gpu {
    None(String),
    Nvml(Box<nvml_wrapper::Nvml>),
    Smi(PathBuf),
    Fake(Mutex<f64>),
}

const FAKE_NAME: &str = "NVIDIA GeForce RTX 5070 Ti (test)";
const FAKE_VRAM: u64 = 16 * 1024 * 1024 * 1024;
const FAKE_DEFAULT_W: f64 = 300.0;

fn system32() -> PathBuf {
    let root =
        std::env::var_os("SystemRoot").map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from);
    root.join("System32")
}

fn open_gpu() -> Gpu {
    if e2e::active() {
        return if std::env::var("NOVA_E2E_GPU").as_deref() == Ok("none") {
            Gpu::None("No NVIDIA GPU found (test)".into())
        } else {
            Gpu::Fake(Mutex::new(FAKE_DEFAULT_W))
        };
    }
    // By full path: a nvml.dll next to Nova or in the current folder is never loaded.
    let mut tried = Vec::new();
    for p in [
        system32().join("nvml.dll"),
        PathBuf::from(r"C:\Program Files\NVIDIA Corporation\NVSMI\nvml.dll"),
    ] {
        if !p.exists() {
            continue;
        }
        match nvml_wrapper::Nvml::builder().lib_path(p.as_os_str()).init() {
            Ok(n) if n.device_count().unwrap_or(0) > 0 => return Gpu::Nvml(Box::new(n)),
            Ok(_) => tried.push("no NVIDIA GPU".to_string()),
            Err(e) => tried.push(e.to_string()),
        }
    }
    let smi = system32().join("nvidia-smi.exe");
    if smi.exists() {
        return Gpu::Smi(smi);
    }
    Gpu::None(if tried.is_empty() {
        "No NVIDIA GPU or driver found".into()
    } else {
        format!("NVIDIA driver could not be read: {}", tried.join("; "))
    })
}

fn fake_sample(limit: f64) -> GpuSample {
    let t = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64());
    let load = (55.0 + 40.0 * (t / 6.0).sin()).clamp(0.0, 100.0);
    let power = 30.0 + load / 100.0 * (limit - 30.0);
    GpuSample {
        load,
        vram_used: (9.5 * 1024.0 * 1024.0 * 1024.0 + 0.8e9 * (t / 9.0).sin()) as u64,
        vram_total: FAKE_VRAM,
        temp: Some(40.0 + power * 0.1),
        power_w: Some(power),
        limit_w: Some(limit),
    }
}

// ---- processes ----------------------------------------------------------------

pub(crate) struct Entry {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
}

pub(crate) fn snapshot() -> Vec<Entry> {
    let mut out = Vec::new();
    // SAFETY: a process snapshot, read with a correctly sized entry and closed below.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return out;
        };
        let mut e = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                let len = e
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(e.szExeFile.len());
                out.push(Entry {
                    pid: e.th32ProcessID,
                    ppid: e.th32ParentProcessID,
                    name: String::from_utf16_lossy(&e.szExeFile[..len]),
                });
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    out
}

pub(crate) fn ticks(t: FILETIME) -> u64 {
    (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime)
}

/// What can be read of one process without special rights.
pub(crate) struct Detail {
    pub started: u64,
    pub cpu: u64,
    pub ram: u64,
    /// All it asked for itself, also what Windows moved out of the memory.
    pub private: u64,
    pub path: Option<String>,
}

pub(crate) fn detail(pid: u32, want_path: bool) -> Option<Detail> {
    // SAFETY: a query-only handle, closed before returning.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let (mut c, mut e, mut k, mut u) = Default::default();
        let times = GetProcessTimes(h, &mut c, &mut e, &mut k, &mut u).is_ok();
        let mut m = PROCESS_MEMORY_COUNTERS_EX2 {
            cb: size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32,
            ..Default::default()
        };
        let (ram, private) =
            if K32GetProcessMemoryInfo(h, &mut m as *mut _ as *mut PROCESS_MEMORY_COUNTERS, m.cb)
                .as_bool()
            {
                (m.PrivateWorkingSetSize as u64, m.PrivateUsage as u64)
            } else {
                (0, 0)
            };
        let path = if want_path {
            let mut buf = [0u16; 1024];
            let mut n = buf.len() as u32;
            QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n)
                .ok()
                .map(|_| String::from_utf16_lossy(&buf[..n as usize]))
        } else {
            None
        };
        let _ = CloseHandle(h);
        Some(Detail {
            started: if times { ticks(c) } else { 0 },
            cpu: if times { ticks(k) + ticks(u) } else { 0 },
            ram,
            private,
            path,
        })
    }
}

pub(crate) fn session_of(pid: u32) -> Option<u32> {
    let mut s = 0u32;
    // SAFETY: writes one u32.
    unsafe { windows::Win32::System::RemoteDesktop::ProcessIdToSessionId(pid, &mut s) }
        .ok()
        .map(|_| s)
}

/// Why one process of an End could not be ended.
#[derive(Debug, PartialEq)]
enum Ended {
    /// It has ended, or its id now belongs to another process.
    Gone,
    /// Windows refused (another user's, protected).
    Denied,
}

/// Ends `pid` only if, on the very handle used to end it, its start time is
/// `started` (0: not checked) and its image is `name`.
fn end_verified(pid: u32, started: u64, name: &str) -> Result<(), Ended> {
    // SAFETY: one handle, checked then used, closed before returning.
    unsafe {
        let h = OpenProcess(
            PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            pid,
        )
        .map_err(|e| {
            if e.code().0 as u32 == 0x8007_0057 {
                Ended::Gone
            } else {
                Ended::Denied
            }
        })?;
        let r = (|| {
            let (mut c, mut x, mut k, mut u) = Default::default();
            GetProcessTimes(h, &mut c, &mut x, &mut k, &mut u).map_err(|_| Ended::Denied)?;
            if started != 0 && ticks(c) != started {
                return Err(Ended::Gone);
            }
            let mut buf = [0u16; 1024];
            let mut n = buf.len() as u32;
            QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n)
                .map_err(|_| Ended::Denied)?;
            let path = String::from_utf16_lossy(&buf[..n as usize]);
            let base = path.rsplit(['\\', '/']).next().unwrap_or("");
            if !name.is_empty() && !base.eq_ignore_ascii_case(name) {
                return Err(Ended::Gone);
            }
            TerminateProcess(h, 1).map_err(|_| Ended::Denied)
        })();
        let _ = CloseHandle(h);
        r
    }
}

/// Ends `pid` (named `name`, started at `started_at` when given) and every process
/// under it, through the same checks as End in the Machine dropdown. `sandbox_free`
/// lifts sandbox mode's "only Nova's own child processes" rule for a process the
/// caller has verified belongs to the sandbox (dev servers: a listener whose command
/// line or folder is in the sandbox); Windows' own processes, services, other
/// users' processes, Nova and Nova's parts stay refused.
pub(crate) fn end_tree(
    pid: u32,
    name: &str,
    started_at: Option<u64>,
    sandbox_free: bool,
) -> Result<Killed, String> {
    let own = std::process::id();
    let all = snapshot();
    let Some(e) = all.iter().find(|e| e.pid == pid) else {
        return Err("That process has already ended".into());
    };
    if !e.name.eq_ignore_ascii_case(name) {
        return Err("That process has already ended (another one has its id now)".into());
    }
    let pairs: Vec<(u32, u32)> = all.iter().map(|e| (e.pid, e.ppid)).collect();
    let names: HashMap<u32, String> = all.iter().map(|e| (e.pid, e.name.clone())).collect();
    let mut started = HashMap::new();
    for e in &all {
        if let Some(d) = detail(e.pid, false) {
            started.insert(e.pid, d.started);
        }
    }
    if let Some(s) = started_at
        && started.get(&pid).is_some_and(|t| *t != s)
    {
        return Err("That process has already ended (another one has its id now)".into());
    }
    let guard = Guard::new(
        own,
        session_of(own),
        e2e::active() && !sandbox_free,
        &pairs,
        &started,
        &names,
    );
    let order = guard.plan(pid, &pairs, &started, &names, session_of)?;
    let mut ended = 0;
    for p in order {
        let want = if p == pid {
            started_at.or(started.get(&p).copied())
        } else {
            started.get(&p).copied()
        };
        match end_verified(
            p,
            want.unwrap_or(0),
            names.get(&p).map_or("", |n| n.as_str()),
        ) {
            Ok(()) => ended += 1,
            Err(Ended::Gone) if p == pid => {
                return Err("That process has already ended (another one has its id now)".into());
            }
            Err(Ended::Denied) if p == pid => {
                return Err(format!(
                    "Windows did not let Nova end {}{}",
                    e.name,
                    if admin::is_elevated() {
                        ""
                    } else {
                        ". It may belong to an administrator: run Nova as administrator"
                    }
                ));
            }
            // a child that ended on its own meanwhile, or that Windows protects
            Err(_) => {}
        }
    }
    Ok(Killed { ended })
}

/// The `GPU Process Memory` counters (dedicated VRAM per process), kept open.
struct Pdh {
    query: usize,
    counter: usize,
}

// SAFETY: PDH handles may be used from any thread; Machine serializes access.
unsafe impl Send for Pdh {}

impl Pdh {
    fn open() -> Option<Pdh> {
        use windows::Win32::System::Performance::*;
        // SAFETY: plain PDH calls with out-parameters; the query is closed on drop.
        unsafe {
            let mut q = PDH_HQUERY::default();
            if PdhOpenQueryW(None, 0, &mut q) != 0 {
                return None;
            }
            let mut c = PDH_HCOUNTER::default();
            if PdhAddEnglishCounterW(
                q,
                windows::core::w!("\\GPU Process Memory(*)\\Dedicated Usage"),
                0,
                &mut c,
            ) != 0
            {
                let _ = PdhCloseQuery(q);
                return None;
            }
            Some(Pdh {
                query: q.0 as usize,
                counter: c.0 as usize,
            })
        }
    }

    /// Dedicated VRAM per process id, summed over adapters.
    fn read(&self) -> Option<HashMap<u32, u64>> {
        use windows::Win32::System::Performance::*;
        // SAFETY: the buffer is sized by PDH's first call and 8-byte aligned.
        unsafe {
            let q = PDH_HQUERY(self.query as *mut _);
            let c = PDH_HCOUNTER(self.counter as *mut _);
            if PdhCollectQueryData(q) != 0 {
                return None;
            }
            let (mut bytes, mut count) = (0u32, 0u32);
            let r = PdhGetFormattedCounterArrayW(c, PDH_FMT_LARGE, &mut bytes, &mut count, None);
            if r != PDH_MORE_DATA || bytes == 0 {
                return if r == 0 { Some(HashMap::new()) } else { None };
            }
            let mut buf = vec![0u64; (bytes as usize).div_ceil(8)];
            let items = buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
            if PdhGetFormattedCounterArrayW(c, PDH_FMT_LARGE, &mut bytes, &mut count, Some(items))
                != 0
            {
                return None;
            }
            let mut out = HashMap::new();
            for i in 0..count as usize {
                let it = &*items.add(i);
                if it.FmtValue.CStatus > PDH_CSTATUS_NEW_DATA {
                    continue;
                }
                let name = it.szName.to_string().unwrap_or_default();
                if let Some(pid) = pid_of_instance(&name) {
                    let v = it.FmtValue.Anonymous.largeValue.max(0) as u64;
                    *out.entry(pid).or_insert(0) += v;
                }
            }
            Some(out)
        }
    }
}

impl Drop for Pdh {
    fn drop(&mut self) {
        // SAFETY: the query opened in `open`.
        unsafe {
            let _ = windows::Win32::System::Performance::PdhCloseQuery(
                windows::Win32::System::Performance::PDH_HQUERY(self.query as *mut _),
            );
        }
    }
}

// ---- the machine ----------------------------------------------------------------

type ProcTimes = (HashMap<(u32, u64), u64>, Option<Instant>);

#[derive(Default)]
pub struct Machine {
    /// The GPU and when it was opened; a failed open is tried again after a minute.
    gpu: Mutex<Option<(Arc<Gpu>, Instant)>>,
    cpu_prev: Mutex<Option<((u64, u64), Instant)>>,
    /// (pid, start time) -> CPU time at the last list, and when that was.
    proc_prev: Mutex<ProcTimes>,
    pdh: Mutex<Option<Pdh>>,
    smi: Mutex<Option<(Instant, Option<SmiRow>)>>,
}

fn threads() -> u32 {
    std::thread::available_parallelism().map_or(1, |n| n.get() as u32)
}

fn cores() -> u32 {
    use windows::Win32::System::SystemInformation::{
        GetLogicalProcessorInformation, RelationProcessorCore, SYSTEM_LOGICAL_PROCESSOR_INFORMATION,
    };
    let mut len = 0u32;
    // SAFETY: sized by the first call, then filled.
    unsafe {
        let _ = GetLogicalProcessorInformation(None, &mut len);
        let n = len as usize / size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION>();
        if n == 0 {
            return threads();
        }
        let mut buf = vec![SYSTEM_LOGICAL_PROCESSOR_INFORMATION::default(); n];
        if GetLogicalProcessorInformation(Some(buf.as_mut_ptr()), &mut len).is_err() {
            return threads();
        }
        buf.iter()
            .filter(|i| i.Relationship == RelationProcessorCore)
            .count()
            .max(1) as u32
    }
}

fn cpu_name() -> String {
    use windows::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};
    let mut buf = [0u16; 256];
    let mut len = (buf.len() * 2) as u32;
    // SAFETY: a string value into a buffer of the given size.
    let ok = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            windows::core::w!("HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0"),
            windows::core::w!("ProcessorNameString"),
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr() as *mut _),
            Some(&mut len),
        )
    }
    .is_ok();
    if !ok {
        return "CPU".into();
    }
    let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..n]).trim().to_string()
}

/// What is used and all there is, in bytes; zeros when it cannot be read.
pub(crate) fn memory() -> (u64, u64) {
    let mut m = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: a correctly sized struct.
    if unsafe { GlobalMemoryStatusEx(&mut m) }.is_ok() {
        (m.ullTotalPhys - m.ullAvailPhys, m.ullTotalPhys)
    } else {
        (0, 0)
    }
}

/// The memory installed (48 GB), where `memory` gives what Windows can use (47.1 GB).
fn installed_memory() -> Option<u64> {
    let mut kb = 0u64;
    // SAFETY: writes one u64.
    unsafe {
        windows::Win32::System::SystemInformation::GetPhysicallyInstalledSystemMemory(&mut kb)
    }
    .ok()?;
    (kb > 0).then_some(kb * 1024)
}

fn system_times() -> Option<(u64, u64)> {
    let (mut i, mut k, mut u) = Default::default();
    // SAFETY: three out-parameters.
    unsafe { GetSystemTimes(Some(&mut i), Some(&mut k), Some(&mut u)) }.ok()?;
    // kernel time includes idle time
    Some((ticks(i), ticks(k) + ticks(u)))
}

const MIB: f64 = 1024.0 * 1024.0;
/// How long "no GPU" stands before Nova looks again (a driver being installed or updated).
const GPU_RETRY: Duration = Duration::from_secs(60);
/// A gap longer than this between two samples (Nova was in the background) starts a new baseline.
const CPU_GAP: Duration = Duration::from_secs(3);

impl Machine {
    fn gpu(&self) -> Arc<Gpu> {
        let mut g = self.gpu.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((x, at)) = g.as_ref()
            && (!matches!(**x, Gpu::None(_)) || at.elapsed() < GPU_RETRY)
        {
            return x.clone();
        }
        let x = Arc::new(open_gpu());
        *g = Some((x.clone(), Instant::now()));
        x
    }

    pub fn info(&self) -> Info {
        let g = self.gpu();
        let (gpu, note) = match &*g {
            Gpu::None(why) => (None, Some(why.clone())),
            Gpu::Fake(_) => (
                Some(GpuInfo {
                    name: FAKE_NAME.into(),
                    vram_total: FAKE_VRAM,
                    power_default_w: Some(FAKE_DEFAULT_W),
                    power_min_w: Some(150.0),
                    power_max_w: Some(350.0),
                    presets: presets(FAKE_DEFAULT_W, Some(150.0), Some(350.0)),
                    source: "test",
                }),
                None,
            ),
            Gpu::Nvml(n) => match n.device_by_index(0) {
                Ok(d) => {
                    let lim = d.power_management_limit_constraints().ok();
                    let def = d
                        .power_management_limit_default()
                        .ok()
                        .map(|v| f64::from(v) / 1000.0);
                    let (lo, hi) = (
                        lim.as_ref().map(|l| f64::from(l.min_limit) / 1000.0),
                        lim.as_ref().map(|l| f64::from(l.max_limit) / 1000.0),
                    );
                    (
                        Some(GpuInfo {
                            name: d.name().unwrap_or_else(|_| "NVIDIA GPU".into()),
                            vram_total: d.memory_info().map_or(0, |m| m.total),
                            power_default_w: def,
                            power_min_w: lo,
                            power_max_w: hi,
                            presets: def.map(|d| presets(d, lo, hi)).unwrap_or_default(),
                            source: "nvml",
                        }),
                        None,
                    )
                }
                Err(e) => (None, Some(format!("NVIDIA GPU could not be read: {e}"))),
            },
            Gpu::Smi(_) => match self.smi_row() {
                Some(r) => (
                    Some(GpuInfo {
                        name: r.name.clone(),
                        vram_total: (r.vram_total_mib.unwrap_or(0.0) * MIB) as u64,
                        power_default_w: r.default_limit,
                        power_min_w: r.min_limit,
                        power_max_w: r.max_limit,
                        presets: r
                            .default_limit
                            .map(|d| presets(d, r.min_limit, r.max_limit).to_vec())
                            .unwrap_or_default(),
                        source: "nvidia-smi",
                    }),
                    None,
                ),
                None => (None, Some("nvidia-smi did not answer".into())),
            },
        };
        Info {
            cpu_name: cpu_name(),
            cores: cores(),
            threads: threads(),
            ram_total: installed_memory().unwrap_or_else(|| memory().1),
            gpu,
            gpu_note: note,
            cpu_temp: false,
            elevated: admin::is_elevated(),
            pid: std::process::id(),
            sandbox: e2e::active(),
        }
    }

    /// nvidia-smi, at most every 3 s (a process start each time).
    fn smi_row(&self) -> Option<SmiRow> {
        let g = self.gpu();
        let Gpu::Smi(path) = &*g else {
            return None;
        };
        let mut c = self.smi.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, row)) = c.as_ref()
            && at.elapsed() < Duration::from_secs(3)
        {
            return row.clone();
        }
        let args = [
            format!("--query-gpu={SMI_QUERY}"),
            "--format=csv,noheader,nounits".into(),
        ];
        let r = exec::run_program(&path.to_string_lossy(), &args, None, &[], 5_000);
        let row = if r.code == Some(0) {
            parse_smi(&r.stdout)
        } else {
            None
        };
        *c = Some((Instant::now(), row.clone()));
        row
    }

    fn gpu_sample(&self) -> Option<GpuSample> {
        let g = self.gpu();
        match &*g {
            Gpu::None(_) => None,
            Gpu::Fake(lim) => Some(fake_sample(*lim.lock().unwrap_or_else(|e| e.into_inner()))),
            Gpu::Nvml(n) => {
                let d = n.device_by_index(0).ok()?;
                let mem = d.memory_info().ok();
                Some(GpuSample {
                    load: d.utilization_rates().map_or(0.0, |u| f64::from(u.gpu)),
                    vram_used: mem.as_ref().map_or(0, |m| m.used),
                    vram_total: mem.as_ref().map_or(0, |m| m.total),
                    temp: d
                        .temperature(nvml_wrapper::enum_wrappers::device::TemperatureSensor::Gpu)
                        .ok()
                        .map(f64::from),
                    power_w: d.power_usage().ok().map(|v| f64::from(v) / 1000.0),
                    limit_w: d.enforced_power_limit().ok().map(|v| f64::from(v) / 1000.0),
                })
            }
            Gpu::Smi(_) => {
                let r = self.smi_row()?;
                Some(GpuSample {
                    load: r.load.unwrap_or(0.0),
                    vram_used: (r.vram_used_mib.unwrap_or(0.0) * MIB) as u64,
                    vram_total: (r.vram_total_mib.unwrap_or(0.0) * MIB) as u64,
                    temp: r.temp,
                    power_w: r.power,
                    limit_w: r.limit,
                })
            }
        }
    }

    /// One light sample: a few system calls and NVML reads.
    pub fn sample(&self) -> Sample {
        let mut now = system_times();
        let cpu = {
            let mut prev = self.cpu_prev.lock().unwrap_or_else(|e| e.into_inner());
            // the first sample, or the first after a gap (Nova was in the background): a
            // short fresh baseline, so the value is now's and not the gap's average
            let base = match *prev {
                Some((p, at)) if at.elapsed() <= CPU_GAP => Some(p),
                _ => {
                    std::thread::sleep(Duration::from_millis(200));
                    let b = now;
                    now = system_times();
                    b
                }
            };
            let v = match (base, now) {
                (Some(p), Some(n)) => cpu_percent(p, n),
                _ => 0.0,
            };
            if let Some(n) = now {
                *prev = Some((n, Instant::now()));
            }
            v
        };
        let (ram_used, ram_total) = memory();
        Sample {
            cpu,
            ram_used,
            ram_total,
            gpu: self.gpu_sample(),
        }
    }

    /// The top processes by RAM and by VRAM (`top` of each), with why each
    /// one may not be ended.
    pub fn procs(&self, top: usize) -> Procs {
        let own = std::process::id();
        let all = snapshot();
        let pairs: Vec<(u32, u32)> = all.iter().map(|e| (e.pid, e.ppid)).collect();
        let mut details: HashMap<u32, Detail> = HashMap::new();
        let sandbox = e2e::active();
        // Nova's own descendants: its window's WebView2 processes are Nova; in
        // sandbox mode they are the only processes listed.
        let mut started: HashMap<u32, u64> = HashMap::new();
        for e in &all {
            if let Some(d) = detail(e.pid, false) {
                started.insert(e.pid, d.started);
                details.insert(e.pid, d);
            }
        }
        let names: HashMap<u32, String> = all.iter().map(|e| (e.pid, e.name.clone())).collect();
        let guard = Guard::new(own, session_of(own), sandbox, &pairs, &started, &names);
        let mine = &guard.mine;
        let vram = self.pdh_read();
        let now = Instant::now();
        let mut prev = self.proc_prev.lock().unwrap_or_else(|e| e.into_inner());
        // a list after a gap (the dashboard was shut) starts a new baseline
        let secs = prev
            .1
            .map(|t| now.duration_since(t).as_secs_f64())
            .filter(|s| *s <= CPU_GAP.as_secs_f64())
            .unwrap_or(0.0);
        let cores = f64::from(threads());
        let mut next = HashMap::new();
        let mut list: Vec<Proc> = Vec::new();
        for e in &all {
            if sandbox && e.pid != own && !mine.contains(&e.pid) {
                continue;
            }
            let d = details.get(&e.pid);
            let key = (e.pid, d.map_or(0, |d| d.started));
            let cpu_t = d.map_or(0, |d| d.cpu);
            next.insert(key, cpu_t);
            let cpu = match prev.0.get(&key) {
                Some(&p) if secs > 0.0 => ((cpu_t.saturating_sub(p)) as f64 / 1e7 / secs / cores
                    * 100.0)
                    .clamp(0.0, 100.0),
                _ => 0.0,
            };
            let sys = guard.why_not(e.pid, &e.name, session_of(e.pid));
            list.push(Proc {
                pid: e.pid,
                name: e.name.clone(),
                ram: d.map_or(0, |d| d.ram),
                vram: vram
                    .as_ref()
                    .and_then(|m| m.get(&e.pid))
                    .copied()
                    .unwrap_or(0),
                cpu,
                path: None,
                sys: sys.map(str::to_string),
                started: key.1.to_string(),
            });
        }
        *prev = (next, Some(now));
        drop(prev);
        let total = list.len();
        keep_top(&mut list, top);
        for p in &mut list {
            p.path = detail(p.pid, true).and_then(|d| d.path);
        }
        Procs {
            list,
            total,
            vram: vram.is_some(),
        }
    }

    fn pdh_read(&self) -> Option<HashMap<u32, u64>> {
        let mut g = self.pdh.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_none() {
            *g = Pdh::open();
        }
        let r = g.as_ref()?.read();
        if r.is_none() {
            // reopened next time (a driver update can invalidate the counters)
            *g = None;
        }
        r
    }

    /// Ends `pid` and the processes it started (those first), after checking
    /// it is still the process the page showed (`name`, and `started`, which the
    /// command always passes; tests may leave it out) and that
    /// Nova may end it and every process under it. Each one is ended through a
    /// handle on which its start time and image name were checked, so an id
    /// Windows has reused is never ended.
    pub fn kill(&self, pid: u32, name: &str, started_at: Option<u64>) -> Result<Killed, String> {
        end_tree(pid, name, started_at, false)
    }

    /// Sets the GPU power limit to `watts`. Needs administrator rights.
    pub fn set_power(&self, watts: u32) -> Result<f64, String> {
        let w = f64::from(watts);
        let g = self.gpu();
        match &*g {
            Gpu::None(why) => Err(why.clone()),
            Gpu::Fake(lim) => {
                if std::env::var("NOVA_E2E_GPU_ADMIN").as_deref() == Ok("0") {
                    return Err(NOT_ADMIN.into());
                }
                if !(150.0..=350.0).contains(&w) {
                    return Err(format!("The card accepts 150 to 350 W, not {watts} W"));
                }
                *lim.lock().unwrap_or_else(|e| e.into_inner()) = w;
                Ok(w)
            }
            Gpu::Nvml(n) => {
                if !admin::is_elevated() {
                    return Err(NOT_ADMIN.into());
                }
                let mw = watts
                    .checked_mul(1000)
                    .ok_or_else(|| format!("{watts} W is not a power limit"))?;
                let mut d = n.device_by_index(0).map_err(|e| e.to_string())?;
                if let Ok(l) = d.power_management_limit_constraints()
                    && (mw < l.min_limit || mw > l.max_limit)
                {
                    return Err(format!(
                        "The card accepts {} to {} W, not {watts} W",
                        l.min_limit / 1000,
                        l.max_limit / 1000
                    ));
                }
                d.set_power_management_limit(mw)
                    .map_err(|e| format!("NVIDIA driver refused: {e}"))?;
                Ok(d.enforced_power_limit()
                    .map_or(w, |v| f64::from(v) / 1000.0))
            }
            Gpu::Smi(path) => {
                if !admin::is_elevated() {
                    return Err(NOT_ADMIN.into());
                }
                let row = self.smi_row();
                let lo = row.as_ref().and_then(|r| r.min_limit);
                let hi = row.as_ref().and_then(|r| r.max_limit);
                if lo.is_some_and(|l| w < l.floor()) || hi.is_some_and(|h| w > h.ceil()) {
                    return Err(format!(
                        "The card accepts {} to {} W, not {watts} W",
                        lo.map_or(0.0, f64::round),
                        hi.map_or(0.0, f64::round)
                    ));
                }
                let r = exec::run_program(
                    &path.to_string_lossy(),
                    &["-pl".into(), watts.to_string()],
                    None,
                    &[],
                    15_000,
                );
                if r.code == Some(0) {
                    *self.smi.lock().unwrap_or_else(|e| e.into_inner()) = None;
                    Ok(w)
                } else {
                    Err(format!(
                        "nvidia-smi -pl failed (exit {})",
                        r.code.map_or("none".into(), |c| c.to_string())
                    ))
                }
            }
        }
    }
}

/// Keeps the `top` processes by RAM, by VRAM (those using some) and by CPU (those using
/// some), each process once; the list ends ordered by VRAM, as the panels have it. By CPU
/// too, so a busy program with little memory (a script, a compiler worker) is in the list
/// Nova AI reads for "why is my PC slow?"; the panels show the top few by RAM or VRAM, which
/// are always kept, so they look the same.
fn keep_top(list: &mut Vec<Proc>, top: usize) {
    let mut keep: HashSet<u32> = HashSet::new();
    list.sort_by_key(|p| std::cmp::Reverse(p.ram));
    keep.extend(list.iter().take(top).map(|p| p.pid));
    list.sort_by(|a, b| b.cpu.total_cmp(&a.cpu));
    keep.extend(list.iter().take(top).filter(|p| p.cpu > 0.0).map(|p| p.pid));
    list.sort_by_key(|p| std::cmp::Reverse(p.vram));
    keep.extend(list.iter().take(top).filter(|p| p.vram > 0).map(|p| p.pid));
    list.retain(|p| keep.contains(&p.pid));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_keeps_the_top_by_ram_vram_and_cpu() {
        let p = |pid: u32, ram: u64, vram: u64, cpu: f64| Proc {
            pid,
            name: format!("p{pid}.exe"),
            ram,
            vram,
            cpu,
            path: None,
            sys: None,
            started: "0".into(),
        };
        let mut l = vec![
            p(1, 900, 0, 0.0),
            p(2, 800, 0, 1.0),
            p(3, 10, 0, 60.0), // a CPU hog with little memory
            p(4, 20, 500, 0.0),
            p(5, 30, 0, 0.0),
            p(6, 40, 0, 0.0),
        ];
        keep_top(&mut l, 2);
        let mut ids: Vec<u32> = l.iter().map(|x| x.pid).collect();
        // ordered by VRAM first, as the panels read it
        assert_eq!(ids[0], 4);
        ids.sort_unstable();
        assert_eq!(ids, vec![1, 2, 3, 4]);
        // a process at 0% CPU or 0 VRAM is never kept for those
        let mut z = vec![p(1, 900, 0, 0.0), p(2, 5, 0, 0.0), p(3, 4, 0, 0.0)];
        keep_top(&mut z, 1);
        assert_eq!(z.iter().map(|x| x.pid).collect::<Vec<_>>(), vec![1]);
    }

    #[test]
    fn cpu_share_between_two_readings() {
        assert_eq!(cpu_percent((100, 1000), (150, 1100)), 50.0);
        assert_eq!(cpu_percent((100, 1000), (200, 1100)), 0.0);
        assert_eq!(cpu_percent((100, 1000), (100, 1100)), 100.0);
        // no time passed, or the counters went back: nothing to say
        assert_eq!(cpu_percent((100, 1000), (100, 1000)), 0.0);
        assert_eq!(cpu_percent((100, 1000), (50, 900)), 0.0);
    }

    #[test]
    fn gpu_memory_instance_names_give_the_pid() {
        assert_eq!(
            pid_of_instance("pid_18244_luid_0x00000000_0x0000D1F2_phys_0"),
            Some(18244)
        );
        assert_eq!(pid_of_instance("pid_4_luid_0x0_0x1_phys_0"), Some(4));
        assert_eq!(pid_of_instance("luid_0x00000000_0x0000D1F2_phys_0"), None);
        assert_eq!(pid_of_instance("pid_x_luid"), None);
    }

    #[test]
    fn system_processes_and_nova_are_never_ended() {
        let own = 11780;
        let r = |name, pid, session, part, ok| refusal(name, pid, own, session, Some(1), part, ok);
        assert_eq!(
            r("nova.exe", own, Some(1), false, true),
            Some("This is Nova")
        );
        assert_eq!(
            r("dwm.exe", 1388, Some(1), false, true),
            Some("Windows needs this process")
        );
        assert_eq!(
            r("CSRSS.EXE", 700, Some(1), false, true),
            Some("Windows needs this process")
        );
        assert_eq!(
            r("explorer.exe", 5200, Some(1), false, true),
            Some("Windows needs this process")
        );
        assert_eq!(
            r("System", 4, Some(0), false, true),
            Some("Windows needs this process")
        );
        assert_eq!(
            r("Idle", 0, Some(0), false, true),
            Some("Windows needs this process")
        );
        assert_eq!(
            r("nvcontainer.exe", 3000, Some(0), false, true),
            Some("A Windows service")
        );
        assert_eq!(
            r("notepad.exe", 3100, Some(2), false, true),
            Some("Another user's process")
        );
        assert_eq!(
            r("msedgewebview2.exe", 9000, Some(1), true, true),
            Some("Part of Nova")
        );
        assert_eq!(
            r("python.exe", 18244, Some(1), false, false),
            Some("Sandbox mode: only Nova's own child processes")
        );
        // an ordinary program of the user's may be ended
        assert_eq!(r("python.exe", 18244, Some(1), false, true), None);
        assert_eq!(r("chrome.exe", 6604, None, false, true), None);
    }

    /// A made-up machine: explorer (50) > launcher (60) > nova (100) > WebView2 (101 > 102),
    /// pwsh (103) > python (104) > its worker (105); python 106 started svchost-named 107;
    /// chrome (200 > 201); notepad of another user (500, session 2).
    type Machine3 = (Vec<(u32, u32)>, HashMap<u32, u64>, HashMap<u32, String>);

    fn fake_machine() -> Machine3 {
        let procs: &[(u32, u32, &str)] = &[
            (10, 4, "winlogon.exe"),
            (50, 10, "explorer.exe"),
            (60, 50, "launcher.exe"),
            (100, 60, "nova.exe"),
            (101, 100, "msedgewebview2.exe"),
            (102, 101, "msedgewebview2.exe"),
            (103, 100, "pwsh.exe"),
            (104, 103, "python.exe"),
            (105, 104, "python.exe"),
            (106, 103, "python.exe"),
            (107, 106, "svchost.exe"),
            (200, 50, "chrome.exe"),
            (201, 200, "chrome.exe"),
            (500, 10, "notepad.exe"),
        ];
        let pairs = procs.iter().map(|&(p, pp, _)| (p, pp)).collect();
        let started = procs.iter().map(|&(p, _, _)| (p, u64::from(p))).collect();
        let names = procs.iter().map(|&(p, _, n)| (p, n.to_string())).collect();
        (pairs, started, names)
    }

    #[test]
    fn end_never_reaches_nova_its_parents_or_its_parts() {
        let (pairs, started, names) = fake_machine();
        let session = |p: u32| Some(if p == 500 { 2 } else { 1 });
        let g = Guard::new(100, Some(1), false, &pairs, &started, &names);
        let plan = |t| g.plan(t, &pairs, &started, &names, session);
        // an ancestor of Nova: Nova runs inside it (and its tree holds Nova)
        assert!(plan(60).unwrap_err().contains("Nova runs inside it"));
        assert!(plan(50).unwrap_err().contains("Nova runs inside it"));
        // Nova, its window's processes, a terminal's shell
        assert!(plan(100).unwrap_err().contains("this is nova"));
        assert!(plan(101).unwrap_err().contains("part of nova"));
        assert!(plan(102).unwrap_err().contains("part of nova"));
        assert!(plan(103).unwrap_err().contains("part of nova"));
        // a program run in a terminal: its worker first, then it
        assert_eq!(plan(104).unwrap(), vec![105, 104]);
        // a tree with a process Nova may not end is refused whole
        let e = plan(106).unwrap_err();
        assert!(e.contains("it started svchost.exe"), "{e}");
        // the user's own programs; another user's
        assert_eq!(plan(200).unwrap(), vec![201, 200]);
        assert!(plan(500).unwrap_err().contains("another user's process"));
        // the list says the same
        assert_eq!(
            g.why_not(60, "launcher.exe", Some(1)),
            Some("Nova runs inside it")
        );
        assert_eq!(g.why_not(104, "python.exe", Some(1)), None);
        // sandbox mode: only Nova's own children
        let sb = Guard::new(100, Some(1), true, &pairs, &started, &names);
        assert!(
            sb.plan(200, &pairs, &started, &names, session)
                .unwrap_err()
                .contains("sandbox mode")
        );
        assert_eq!(
            sb.plan(104, &pairs, &started, &names, session).unwrap(),
            vec![105, 104]
        );
        // a parent younger than its child is another process with a reused id
        let mut younger = started.clone();
        younger.insert(60, 1000);
        assert!(!ancestors(&pairs, 100, &younger).contains(&60));
    }

    #[test]
    fn descendants_follow_parents_and_skip_reused_ids() {
        // 1 -> 2 -> 3, 1 -> 4; 5 claims parent 2 but is older than 2 (2's id was reused)
        let pairs = [(2, 1), (3, 2), (4, 1), (5, 2), (6, 9)];
        let started: HashMap<u32, u64> =
            [(1, 10), (2, 20), (3, 30), (4, 40), (5, 5), (6, 1)].into();
        let d = descendants(&pairs, 1, &started);
        assert_eq!(d, [2, 3, 4].into());
        assert!(descendants(&pairs, 3, &started).is_empty());
        // unknown start times: by parent ids alone
        let d = descendants(&pairs, 2, &HashMap::new());
        assert_eq!(d, [3, 5].into());
        // a process listed as its own parent (pid 0 does that) does not loop
        assert!(descendants(&[(0, 0)], 0, &HashMap::new()).is_empty());
    }

    #[test]
    fn presets_are_60_and_90_percent_and_the_stock_limit() {
        assert_eq!(presets(300.0, Some(150.0), Some(350.0)), [180, 270, 300]);
        // kept inside what the card accepts (an RTX 5070 Ti takes 250 to 300 W)
        assert_eq!(presets(300.0, Some(250.0), Some(300.0)), [250, 270, 300]);
        assert_eq!(presets(450.0, None, None), [270, 405, 450]);
        // a floor above 90% leaves two presets, not two equal ones
        assert_eq!(presets(300.0, Some(280.0), Some(300.0)), [280, 300]);
    }

    #[test]
    fn nvidia_smi_csv() {
        let out = "NVIDIA GeForce RTX 5070 Ti, 97, 13824, 16303, 67, 285.12, 300.00, 300.00, 250.00, 350.00\r\n";
        let r = parse_smi(out).unwrap();
        assert_eq!(r.name, "NVIDIA GeForce RTX 5070 Ti");
        assert_eq!(r.load, Some(97.0));
        assert_eq!(r.vram_used_mib, Some(13824.0));
        assert_eq!(r.vram_total_mib, Some(16303.0));
        assert_eq!(r.temp, Some(67.0));
        assert_eq!(r.power, Some(285.12));
        assert_eq!(r.limit, Some(300.0));
        assert_eq!(r.min_limit, Some(250.0));
        assert_eq!(r.max_limit, Some(350.0));
        // laptops and older cards answer [N/A] for what they cannot report
        let r = parse_smi(
            "NVIDIA GeForce GTX 1650, 3, 512, 4096, 41, [N/A], [N/A], [N/A], [N/A], [N/A]\n",
        )
        .unwrap();
        assert_eq!(r.power, None);
        assert_eq!(r.default_limit, None);
        assert_eq!(r.load, Some(3.0));
        // the first GPU only; nothing for an empty or short answer
        assert_eq!(
            parse_smi("A, 1, 2, 3, 4, 5, 6, 7, 8, 9\nB, 1, 2, 3, 4, 5, 6, 7, 8, 9")
                .unwrap()
                .name,
            "A"
        );
        assert!(parse_smi("").is_none());
        assert!(
            parse_smi(
                "NVIDIA-SMI has failed because it couldn't communicate with the NVIDIA driver."
            )
            .is_none()
        );
    }

    #[test]
    fn a_light_sample_reads_cpu_and_memory() {
        let m = Machine::default();
        let _ = m.sample();
        std::thread::sleep(Duration::from_millis(50));
        let s = m.sample();
        assert!(s.ram_total > 0 && s.ram_used > 0 && s.ram_used <= s.ram_total);
        assert!((0.0..=100.0).contains(&s.cpu));
    }

    #[test]
    fn the_process_list_has_this_process_and_refuses_it() {
        let m = Machine::default();
        let p = m.procs(10_000);
        assert!(p.total > 10);
        let me = p
            .list
            .iter()
            .find(|x| x.pid == std::process::id())
            .expect("own process listed");
        assert_eq!(me.sys.as_deref(), Some("This is Nova"));
        assert!(me.ram > 0 && me.started.parse::<u64>().unwrap() > 1 << 53);
        assert!(m.kill(std::process::id(), &me.name, None).is_err());
    }

    #[test]
    fn kill_ends_a_grandchild_and_refuses_a_child_or_a_stale_name_or_start() {
        use std::os::windows::process::CommandExt;
        // cmd is this process's own child (part of "Nova" here); the ping it starts is not
        let mut cmd = std::process::Command::new("cmd.exe")
            .args(["/d", "/c", "ping -n 30 127.0.0.1 >NUL"])
            .creation_flags(0x0800_0000)
            .spawn()
            .unwrap();
        let ping = (0..50)
            .find_map(|_| {
                std::thread::sleep(Duration::from_millis(100));
                snapshot()
                    .into_iter()
                    .find(|e| e.ppid == cmd.id() && e.name.eq_ignore_ascii_case("PING.EXE"))
            })
            .expect("ping started");
        let m = Machine::default();
        assert!(
            m.kill(cmd.id(), "cmd.exe", None)
                .unwrap_err()
                .contains("part of nova")
        );
        // a name or a start time that does not match: the id may belong to another process by now
        assert!(m.kill(ping.pid, "notping.exe", None).is_err());
        assert!(m.kill(ping.pid, "PING.EXE", Some(1)).is_err());
        let started = detail(ping.pid, false).unwrap().started;
        let done = m.kill(ping.pid, "PING.EXE", Some(started)).unwrap();
        assert_eq!(done.ended, 1);
        let start = Instant::now();
        cmd.wait().unwrap();
        assert!(start.elapsed() < Duration::from_secs(5));
    }

    /// The cost of sampling on this machine (real NVML, read only): `cargo test --lib machine -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn sampling_cost() {
        let m = Machine::default();
        let t = Instant::now();
        let info = m.info();
        println!(
            "info: {:?} in {:?}",
            info.gpu.as_ref().map(|g| (&g.name, g.source, &g.presets)),
            t.elapsed()
        );
        let _ = m.sample();
        let t = Instant::now();
        for _ in 0..50 {
            let _ = m.sample();
        }
        println!("sample: {:?} per call; {:?}", t.elapsed() / 50, m.sample());
        let t = Instant::now();
        let p = m.procs(12);
        println!(
            "procs (first, opens the counters): {:?}, {} processes, vram={}",
            t.elapsed(),
            p.total,
            p.vram
        );
        let t = Instant::now();
        for _ in 0..5 {
            let _ = m.procs(12);
        }
        println!("procs: {:?} per call", t.elapsed() / 5);
        let p = m.procs(12);
        for x in p.list.iter().take(6) {
            println!(
                "  {} ram={} vram={} cpu={:.1} sys={:?}",
                x.name,
                x.ram / 1048576,
                x.vram / 1048576,
                x.cpu,
                x.sys
            );
        }
    }
}
