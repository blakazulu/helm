//! Helm's own CPU and memory, sampled every `INTERVAL` and written to the log.
//!
//! Each sample costs two system calls (process times and memory counters)
//! plus one process snapshot for the WebView2 processes (the page's memory),
//! so the sampler adds nothing measurable.

use std::time::{Duration, Instant};

use windows::Win32::Foundation::FILETIME;
use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};

/// Time between samples.
pub const INTERVAL: Duration = Duration::from_secs(300);

pub struct Sample {
    /// Share of the whole machine's CPU used by Helm's process since the last
    /// sample (100 means every core busy).
    pub cpu_percent: f64,
    /// Working set (physical memory in use), in MB.
    pub working_set_mb: f64,
}

pub struct Sampler {
    at: Instant,
    cpu: Duration,
    cores: u32,
}

/// Kernel plus user time Helm's process has used so far.
fn cpu_time() -> Duration {
    let (mut c, mut e, mut k, mut u) = Default::default();
    let ok = unsafe { GetProcessTimes(GetCurrentProcess(), &mut c, &mut e, &mut k, &mut u) };
    if ok.is_err() {
        return Duration::ZERO;
    }
    let ticks = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    // FILETIME counts 100 ns ticks.
    Duration::from_nanos((ticks(k) + ticks(u)).saturating_mul(100))
}

fn working_set() -> usize {
    let mut pmc = PROCESS_MEMORY_COUNTERS {
        cb: size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        ..Default::default()
    };
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut pmc, pmc.cb) };
    if ok.as_bool() { pmc.WorkingSetSize } else { 0 }
}

impl Sampler {
    pub fn new() -> Sampler {
        Sampler {
            at: Instant::now(),
            cpu: cpu_time(),
            cores: std::thread::available_parallelism().map_or(1, |n| n.get() as u32),
        }
    }

    pub fn sample(&mut self) -> Sample {
        let (now, cpu) = (Instant::now(), cpu_time());
        let wall = now.duration_since(self.at).as_secs_f64() * f64::from(self.cores);
        let used = cpu.saturating_sub(self.cpu).as_secs_f64();
        self.at = now;
        self.cpu = cpu;
        Sample {
            cpu_percent: if wall > 0.0 {
                (used / wall * 100.0).min(100.0)
            } else {
                0.0
            },
            working_set_mb: working_set() as f64 / (1024.0 * 1024.0),
        }
    }
}

/// The page's memory: the WebView2 processes Helm started (browser, renderer,
/// GPU, utilities), which `helm.exe`'s own working set does not include.
pub struct WebViews {
    pub procs: usize,
    /// Private working set of all of them, in MB.
    pub total_mb: f64,
    /// The largest one (usually the renderer, which holds the page and the
    /// terminals' history, or the GPU process with the WebGL terminals), in MB.
    pub max_mb: f64,
}

pub fn webviews() -> WebViews {
    use crate::machine::{descendants, detail, snapshot};
    let me = std::process::id();
    let all: Vec<_> = snapshot()
        .into_iter()
        .filter(|e| e.pid == me || e.name.eq_ignore_ascii_case("msedgewebview2.exe"))
        .collect();
    // start times, so a process whose parent id was reused by Helm is not counted
    let details: std::collections::HashMap<u32, _> = all
        .iter()
        .filter_map(|e| detail(e.pid, false).map(|d| (e.pid, d)))
        .collect();
    let started = details.iter().map(|(p, d)| (*p, d.started)).collect();
    let pairs: Vec<(u32, u32)> = all.iter().map(|e| (e.pid, e.ppid)).collect();
    let mine = descendants(&pairs, me, &started);
    let mut w = WebViews { procs: 0, total_mb: 0.0, max_mb: 0.0 };
    for pid in mine {
        let Some(d) = details.get(&pid) else { continue };
        let mb = d.ram as f64 / (1024.0 * 1024.0);
        w.procs += 1;
        w.total_mb += mb;
        w.max_mb = w.max_mb.max(mb);
    }
    w
}

/// Logs Helm's CPU and memory every `INTERVAL`, for as long as Helm runs.
pub fn start_sampler() {
    let started = std::thread::Builder::new()
        .name("helm-perf".into())
        .spawn(|| {
            let mut s = Sampler::new();
            loop {
                std::thread::sleep(INTERVAL);
                let got = s.sample();
                let wv = webviews();
                tracing::info!(
                    area = "perf",
                    cpu = %format!("{:.1}", got.cpu_percent),
                    mem_mb = %format!("{:.0}", got.working_set_mb),
                    webview_mb = %format!("{:.0}", wv.total_mb),
                    webview_max_mb = %format!("{:.0}", wv.max_mb),
                    webview_procs = wv.procs,
                    "process (cpu is percent of all cores)"
                );
            }
        });
    if let Err(e) = started {
        tracing::warn!(
            area = "perf",
            reason = e.to_string().as_str(),
            "sampler not started"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn webviews_counts_only_this_processs_webview2() {
        // the test process starts no WebView2
        let w = webviews();
        assert_eq!(w.procs, 0);
        assert_eq!(w.total_mb, 0.0);
    }

    #[test]
    fn sample_reports_memory_and_cpu() {
        let mut s = Sampler::new();
        // Burn some CPU so the second sample has something to show.
        let until = Instant::now() + Duration::from_millis(300);
        let mut x = 0u64;
        while Instant::now() < until {
            x = x.wrapping_mul(31).wrapping_add(7);
        }
        std::hint::black_box(x);
        let got = s.sample();
        assert!(got.working_set_mb > 1.0, "{}", got.working_set_mb);
        assert!(
            got.cpu_percent > 0.0 && got.cpu_percent <= 100.0,
            "{}",
            got.cpu_percent
        );
    }
}
