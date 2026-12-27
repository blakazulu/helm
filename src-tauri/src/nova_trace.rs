//! Nova AI's talk record, for development builds only (the user, 2026-12-16): what the user said,
//! what Nova AI said, her tool calls with their arguments and answers, and the talk's turning
//! points (barge, interrupted, turn end, nudge), one line each with the time, in
//! `<logs>\nova-talk-<date>.log` (`Helm-dev\logs`). It exists to investigate talks that went
//! wrong (repeats, a "stop" she did not hear).
//!
//! This is the one exception to "never log what is said": never in a release build
//! (`cfg!(debug_assertions)`), never in sandbox mode (the e2e app is a debug build), never in
//! Nova's own log (`tracing`), and never anything but the talk itself (no keys, no audio).

use std::fs::OpenOptions;
use std::io::Write;
use std::sync::Mutex;
use std::time::SystemTime;

/// Kept files (newest first); older ones are removed when a new day's file opens.
const KEEP: usize = 14;
/// One line's text at most (a long tool answer is cut).
const LINE_MAX: usize = 4_000;

static DAY: Mutex<String> = Mutex::new(String::new());

/// The record is kept: a debug build outside sandbox mode and outside the unit tests.
pub fn on() -> bool {
    cfg!(debug_assertions) && !cfg!(test) && !crate::e2e::active()
}

/// One line of the record: `kind` is a fixed word (`heard`, `said`, `call`, ...), `text` the
/// talk's words or a tool's JSON, kept on one line and cut at `LINE_MAX`.
pub fn line(kind: &str, text: &str) {
    if !on() {
        return;
    }
    let now = SystemTime::now();
    let ts = crate::logging::fmt_ts(now);
    let day = ts[..10].to_string();
    let mut t: String = text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    if t.len() > LINE_MAX {
        let mut cut = LINE_MAX;
        while !t.is_char_boundary(cut) {
            cut -= 1;
        }
        t.truncate(cut);
        t.push_str(" ...");
    }
    let dir = crate::e2e::logs_dir();
    let mut seen = DAY.lock().unwrap_or_else(|e| e.into_inner());
    if *seen != day {
        *seen = day.clone();
        prune(&dir);
    }
    let path = dir.join(format!("nova-talk-{day}.log"));
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{} {kind:<11} {t}", &ts[11..23]);
    }
}

/// Keeps the newest `KEEP` record files.
fn prune(dir: &std::path::Path) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<_> = rd
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("nova-talk-") && n.ends_with(".log"))
        .collect();
    files.sort();
    let extra = files.len().saturating_sub(KEEP);
    for n in &files[..extra] {
        let _ = std::fs::remove_file(dir.join(n));
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_unit_tests_never_write_a_record() {
        assert!(!super::on());
    }
}
