//! Nova AI's samples kept (Settings > Nova AI's Play and Hear it, round 44 A). A sample that played to
//! its end is kept as its decoded audio (24 kHz mono, `i16`), in memory and on disk under
//! `<app data>\nova\samples\` (sandbox mode: under the sandbox), so a replay plays at once with no
//! request to Google. A sample's key is a hash of what makes it: the model rung, the voice, the
//! language, the words, the personality, the humor and the user's own words (those only ever as
//! part of the hash: never in a file name, a file or the log). At most `MAX_FILES` files and
//! `MAX_BYTES` on disk; the least recently used go first (a file's modified time is its last use).
//!
//! Warming ahead: picking a voice (or a personality or humor) asks for the draft's sample in the
//! background (`WarmGate`): `WARM_WAIT` after the last pick, one at a time (a newer pick cancels
//! the one going on), at most `WARM_PER_MIN` a minute, never during a talk or without a key.
//! Logs: hit or miss, bytes, milliseconds; never a voice's words or the user's own words.

use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

/// At most this many sample files are kept on disk.
pub const MAX_FILES: usize = 40;
/// And at most this many bytes.
pub const MAX_BYTES: u64 = 30 * 1024 * 1024;
/// Samples kept in memory as well (the last ones played).
const MEM_MAX: usize = 8;
/// A sample longer than this (24 kHz samples, 30 s) is not kept.
pub const MAX_SAMPLES: usize = 24_000 * 30;
/// The folder, under Nova's data folder.
pub const DIR: &str = "nova\\samples";
const EXT: &str = "pcm";

/// Quiet time after the last pick before a warm-up starts.
pub const WARM_WAIT: Duration = Duration::from_millis(400);
/// At most this many warm-ups in any minute (each is a Gemini request).
pub const WARM_PER_MIN: usize = 6;

/// What makes a sample: everything that changes how it sounds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SampleId<'a> {
    pub model: &'a str,
    pub voice: &'a str,
    pub lang: &'a str,
    pub words: &'a str,
    pub persona: &'a str,
    pub humor: u8,
    pub custom: &'a str,
}

/// The key of a sample: hex of a SHA-256 over its parts, each with its length first (so no two
/// different samples can run together into the same text).
pub fn key(id: &SampleId<'_>) -> String {
    let mut h = Sha256::new();
    for part in [id.model, id.voice, id.lang, id.words, id.persona, &id.humor.to_string(), id.custom] {
        h.update((part.len() as u64).to_le_bytes());
        h.update(part.as_bytes());
    }
    h.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// A key is 32 lowercase hex digits (a file name made of anything else is not one of Nova's).
fn key_ok(k: &str) -> bool {
    k.len() == 32 && k.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The files to remove so that at most `max_files` files and `max_bytes` bytes stay: the least
/// recently used first. `files`: (key, bytes, last use).
pub fn evict_plan(mut files: Vec<(String, u64, SystemTime)>, max_files: usize, max_bytes: u64) -> Vec<String> {
    // newest first; what does not fit goes
    files.sort_by_key(|f| std::cmp::Reverse(f.2));
    let mut out = Vec::new();
    let (mut n, mut bytes) = (0usize, 0u64);
    for (k, size, _) in files {
        if n < max_files && bytes + size <= max_bytes {
            n += 1;
            bytes += size;
        } else {
            out.push(k);
        }
    }
    out
}

/// The kept samples: memory (the last `MEM_MAX` used) and, with a folder, the disk.
#[derive(Default)]
pub struct Cache {
    dir: Option<PathBuf>,
    mem: Mutex<VecDeque<(String, Arc<Vec<i16>>)>>,
}

pub fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

fn to_bytes(pcm: &[i16]) -> Vec<u8> {
    pcm.iter().flat_map(|s| s.to_le_bytes()).collect()
}

fn from_bytes(b: &[u8]) -> Vec<i16> {
    b.as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c)).collect()
}

impl Cache {
    /// Kept on disk in `dir` (made when the first sample is kept) and in memory.
    pub fn at(dir: PathBuf) -> Cache {
        Cache { dir: Some(dir), mem: Mutex::new(VecDeque::new()) }
    }

    fn file(&self, key: &str) -> Option<PathBuf> {
        self.dir.as_ref().map(|d| d.join(format!("{key}.{EXT}")))
    }

    /// In memory only (no disk read): whether it is kept there.
    pub fn in_memory(&self, key: &str) -> bool {
        lock(&self.mem).iter().any(|(k, _)| k == key)
    }

    fn remember(&self, key: &str, pcm: Arc<Vec<i16>>) {
        let mut m = lock(&self.mem);
        m.retain(|(k, _)| k != key);
        m.push_front((key.to_string(), pcm));
        m.truncate(MEM_MAX);
    }

    /// The sample, from memory or from disk (a disk hit is kept in memory too and its file
    /// marked as used now). Blocking: call it off the async threads.
    pub fn get(&self, key: &str) -> Option<Arc<Vec<i16>>> {
        if !key_ok(key) {
            return None;
        }
        {
            let mut m = lock(&self.mem);
            if let Some(i) = m.iter().position(|(k, _)| k == key) {
                let e = m.remove(i)?;
                let pcm = e.1.clone();
                m.push_front(e);
                drop(m);
                self.touch(key);
                return Some(pcm);
            }
        }
        let f = self.file(key)?;
        let b = std::fs::read(&f).ok()?;
        if b.is_empty() || b.len() % 2 != 0 {
            let _ = std::fs::remove_file(&f);
            return None;
        }
        let pcm = Arc::new(from_bytes(&b));
        self.remember(key, pcm.clone());
        self.touch(key);
        Some(pcm)
    }

    /// Marks a sample's file as used now (its place in the least-recently-used order).
    fn touch(&self, key: &str) {
        if let Some(f) = self.file(key)
            && let Ok(h) = std::fs::OpenOptions::new().write(true).open(&f)
        {
            let _ = h.set_modified(SystemTime::now());
        }
    }

    /// Keeps a sample that played (or was fetched) whole. Too long or empty: not kept. Then the
    /// folder is brought within its limits. Blocking. Returns the bytes kept on disk (0: memory
    /// only or not kept).
    pub fn put(&self, key: &str, pcm: Vec<i16>) -> u64 {
        if !key_ok(key) || pcm.is_empty() || pcm.len() > MAX_SAMPLES {
            return 0;
        }
        let bytes = to_bytes(&pcm);
        self.remember(key, Arc::new(pcm));
        let (Some(dir), Some(f)) = (self.dir.as_ref(), self.file(key)) else { return 0 };
        if std::fs::create_dir_all(dir).is_err() {
            return 0;
        }
        // a temp name of its own: two puts of one key (a Play and a warm-up) never share a file
        static PUTS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = PUTS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let tmp = dir.join(format!("{key}.{}-{n}.tmp", std::process::id()));
        if std::fs::write(&tmp, &bytes).is_err() || std::fs::rename(&tmp, &f).is_err() {
            let _ = std::fs::remove_file(&tmp);
            return 0;
        }
        self.trim(dir);
        bytes.len() as u64
    }

    /// Removes the least recently used files beyond `MAX_FILES` and `MAX_BYTES` (and stray temp
    /// files). Only Nova's own sample files are ever touched.
    fn trim(&self, dir: &Path) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        let mut files = Vec::new();
        for e in rd.flatten() {
            let p = e.path();
            let Some(name) = p.file_name().and_then(|s| s.to_str()).map(str::to_string) else { continue };
            let stem = name.split('.').next().unwrap_or("").to_string();
            if !key_ok(&stem) {
                continue;
            }
            if name.ends_with(".tmp") {
                // another put may be writing it now: only a temp file left for a minute is stray
                if stale_tmp(e.metadata().ok().and_then(|m| m.modified().ok()), SystemTime::now()) {
                    let _ = std::fs::remove_file(&p);
                }
                continue;
            }
            if name != format!("{stem}.{EXT}") {
                continue;
            }
            let Ok(md) = e.metadata() else { continue };
            files.push((stem, md.len(), md.modified().unwrap_or(SystemTime::UNIX_EPOCH)));
        }
        let gone = evict_plan(files, MAX_FILES, MAX_BYTES);
        if !gone.is_empty() {
            tracing::info!(area = "nova", files = gone.len(), "nova samples trimmed");
        }
        let mut m = lock(&self.mem);
        for k in gone {
            let _ = std::fs::remove_file(dir.join(format!("{k}.{EXT}")));
            m.retain(|(x, _)| *x != k);
        }
    }
}

/// A temp file of a put is stray once it is a minute old (or its time cannot be read).
pub fn stale_tmp(modified: Option<SystemTime>, now: SystemTime) -> bool {
    modified.is_none_or(|m| now.duration_since(m).is_ok_and(|d| d >= Duration::from_secs(60)))
}

/// When warm-ups may run: one at a time, the newest pick wins, at most `WARM_PER_MIN` a minute.
#[derive(Default)]
pub struct WarmGate {
    /// The newest pick's number: a wait that ends with another number was superseded.
    seq: u64,
    /// When the last warm-ups started (for the minute's limit).
    started: VecDeque<Instant>,
    /// The warm-up going on: its key and the way to stop it.
    pub running: Option<(String, tokio::sync::watch::Sender<bool>)>,
}

impl WarmGate {
    /// A new pick: its number (an older wait is superseded; a warm-up of another sample going on
    /// is stopped).
    pub fn pick(&mut self, key: &str) -> u64 {
        self.seq += 1;
        if let Some((k, stop)) = &self.running
            && k != key
        {
            let _ = stop.send(true);
        }
        self.seq
    }

    /// After the wait: whether pick `seq` of `key` may start now (`now` for the minute's limit).
    /// Counts it and makes it the running one at once (`stop` stops it), under the same lock, so a
    /// pick or a talk starting right after always finds it. Never two of one sample at a time.
    pub fn may_start(&mut self, seq: u64, key: &str, stop: tokio::sync::watch::Sender<bool>, now: Instant) -> Result<(), &'static str> {
        if seq != self.seq {
            return Err("superseded");
        }
        if self.running.as_ref().is_some_and(|(k, _)| k == key) {
            return Err("busy");
        }
        while self.started.front().is_some_and(|t| now.duration_since(*t) >= Duration::from_secs(60)) {
            self.started.pop_front();
        }
        if self.started.len() >= WARM_PER_MIN {
            return Err("limit");
        }
        self.started.push_back(now);
        // another sample's warm-up was told to stop by the pick; this one is the warm-up now
        if let Some((_, old)) = self.running.replace((key.to_string(), stop)) {
            let _ = old.send(true);
        }
        Ok(())
    }

    /// The warm-up of `key` is over: it is no longer the running one (a newer one stays).
    pub fn done(&mut self, key: &str) {
        if self.running.as_ref().is_some_and(|(k, _)| k == key) {
            self.running = None;
        }
    }
}

/// The app's kept samples and its warm-up gate (managed by Tauri, one per run).
pub struct Samples {
    pub cache: Cache,
    pub gate: Mutex<WarmGate>,
    /// The newest Play's number: every Play, a stop and a talk starting raise it, so an older Play
    /// (also one still waiting on a warm-up) gives up and never stops a newer one.
    plays: std::sync::atomic::AtomicU64,
}

impl Samples {
    /// Under Nova's data folder (`e2e::app_data_dir`, so sandbox mode keeps them in the sandbox).
    pub fn at(data: &Path) -> Samples {
        Samples { cache: Cache::at(data.join(DIR)), gate: Mutex::new(WarmGate::default()), plays: Default::default() }
    }

    /// Stops a warm-up going on (a talk starts, or a Play of another sample). Answers its key.
    pub fn stop_warm(&self) -> Option<String> {
        let g = lock(&self.gate);
        g.running.as_ref().map(|(k, stop)| {
            let _ = stop.send(true);
            k.clone()
        })
    }

    /// A new Play: its number (older Plays are superseded from now on).
    pub fn play_begin(&self) -> u64 {
        self.plays.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1
    }

    /// Every Play so far is superseded (the stop button, a talk starting).
    pub fn plays_off(&self) {
        self.plays.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    }

    /// Whether Play `n` is still the newest.
    pub fn play_current(&self, n: u64) -> bool {
        self.plays.load(std::sync::atomic::Ordering::SeqCst) == n
    }

    /// The key of the warm-up going on.
    pub fn warming(&self) -> Option<String> {
        lock(&self.gate).running.as_ref().map(|(k, _)| k.clone())
    }

    /// Whether a sample is kept (memory or disk), without reading it.
    pub fn kept(&self, key: &str) -> bool {
        self.cache.in_memory(key) || self.cache.file(key).is_some_and(|f| f.is_file())
    }
}

/// What a sample's speaker heard: the audio (to keep it) and when the first of it came.
#[derive(Default)]
pub struct Capture {
    pub pcm: Mutex<Vec<i16>>,
    /// More came than a sample may be: not kept.
    pub over: std::sync::atomic::AtomicBool,
    first: Mutex<Option<Box<dyn FnOnce() + Send>>>,
}

impl Capture {
    /// `first` runs once, when the first audio comes (the page's "playing", the press-to-sound time).
    pub fn new(first: Box<dyn FnOnce() + Send>) -> Arc<Capture> {
        Arc::new(Capture { first: Mutex::new(Some(first)), ..Capture::default() })
    }

    /// The audio heard, when it is whole and not too long.
    pub fn take(&self) -> Option<Vec<i16>> {
        if self.over.load(std::sync::atomic::Ordering::Relaxed) {
            return None;
        }
        let pcm = std::mem::take(&mut *lock(&self.pcm));
        (!pcm.is_empty()).then_some(pcm)
    }
}

/// A speaker that keeps what it is given and hands it on to a real one (Play), or to none at all
/// (a warm-up: it never sounds, so the sample ends as soon as its reply is complete).
pub struct CaptureSpeaker {
    pub inner: Option<Box<dyn crate::nova_audio::Speaker>>,
    pub cap: Arc<Capture>,
}

impl crate::nova_audio::Speaker for CaptureSpeaker {
    fn start(&mut self, device: Option<&str>) -> Result<crate::nova_audio::DeviceUse, String> {
        match self.inner.as_mut() {
            Some(s) => s.start(device),
            None => Ok(crate::nova_audio::DeviceUse::Picked),
        }
    }
    fn push(&self, pcm24k: &[i16]) {
        if !pcm24k.is_empty() {
            if let Some(f) = lock(&self.cap.first).take() {
                f();
            }
            let mut b = lock(&self.cap.pcm);
            if b.len() + pcm24k.len() > MAX_SAMPLES {
                self.cap.over.store(true, std::sync::atomic::Ordering::Relaxed);
            } else {
                b.extend_from_slice(pcm24k);
            }
        }
        if let Some(s) = self.inner.as_ref() {
            s.push(pcm24k);
        }
    }
    fn flush(&self) {
        // (the session flushes at every end: whether the sample is whole is its end reason)
        if let Some(s) = self.inner.as_ref() {
            s.flush();
        }
    }
    fn playing(&self) -> bool {
        self.inner.as_ref().is_some_and(|s| s.playing())
    }
    fn level(&self) -> f32 {
        self.inner.as_ref().map_or(0.0, |s| s.level())
    }
    fn stop(&mut self) {
        if let Some(s) = self.inner.as_mut() {
            s.stop();
        }
    }
    fn end_turn(&self) {
        if let Some(s) = self.inner.as_ref() {
            s.end_turn();
        }
    }
    fn lost(&self) -> bool {
        self.inner.as_ref().is_some_and(|s| s.lost())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id<'a>(voice: &'a str, custom: &'a str) -> SampleId<'a> {
        SampleId { model: "gemini-4-live", voice, lang: "en", words: "Good morning", persona: "plain", humor: 1, custom }
    }

    #[test]
    fn the_key_changes_with_every_part_and_hides_the_words() {
        let a = key(&id("charon", ""));
        assert_eq!(a.len(), 32);
        assert!(key_ok(&a));
        assert_eq!(a, key(&id("charon", "")), "stable");
        assert_ne!(a, key(&id("kore", "")));
        assert_ne!(a, key(&id("charon", "talk like a pirate")));
        let mut b = id("charon", "");
        b.humor = 2;
        assert_ne!(a, key(&b));
        b = id("charon", "");
        b.lang = "he";
        assert_ne!(a, key(&b));
        b = id("charon", "");
        b.model = "gemini-3.8-live";
        assert_ne!(a, key(&b));
        b = id("charon", "");
        b.persona = "wise";
        assert_ne!(a, key(&b));
        // parts never run together: ("ab","c") is not ("a","bc")
        let x = SampleId { voice: "ab", persona: "c", ..id("", "") };
        let y = SampleId { voice: "a", persona: "bc", ..id("", "") };
        assert_ne!(key(&x), key(&y));
        assert!(!key(&id("charon", "pirate")).contains("pirate"));
    }

    #[test]
    fn eviction_keeps_the_newest_within_both_limits() {
        let t = |s: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(s);
        let files = vec![("old".into(), 10, t(1)), ("new".into(), 10, t(3)), ("mid".into(), 10, t(2))];
        assert_eq!(evict_plan(files.clone(), 2, 1_000), vec!["old".to_string()]);
        assert_eq!(evict_plan(files.clone(), 5, 20), vec!["old".to_string()]);
        assert_eq!(evict_plan(files.clone(), 5, 1_000), Vec::<String>::new());
        let mut gone = evict_plan(files, 1, 1_000);
        gone.sort();
        assert_eq!(gone, vec!["mid".to_string(), "old".to_string()]);
    }

    #[test]
    fn a_kept_sample_comes_back_from_memory_and_from_disk() {
        let d = tempfile::tempdir().unwrap();
        let c = Cache::at(d.path().join("nova").join("samples"));
        let k = key(&id("charon", ""));
        assert!(c.get(&k).is_none());
        assert_eq!(c.put(&k, vec![1, -2, 3]), 6);
        assert!(c.in_memory(&k));
        assert_eq!(*c.get(&k).unwrap(), vec![1, -2, 3]);
        // a new run: only the disk
        let c2 = Cache::at(d.path().join("nova").join("samples"));
        assert!(!c2.in_memory(&k));
        assert_eq!(*c2.get(&k).unwrap(), vec![1, -2, 3]);
        assert!(c2.in_memory(&k));
        // nothing that is not a key is read or kept
        assert!(c.get("../settings").is_none());
        assert_eq!(c.put("x", vec![1]), 0);
        assert_eq!(c.put(&key(&id("kore", "")), vec![]), 0);
    }

    #[test]
    fn the_folder_keeps_at_most_forty_files_least_recently_used_out() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("s");
        let c = Cache::at(dir.clone());
        let keys: Vec<String> = (0..MAX_FILES).map(|i| key(&id(&format!("v{i}"), ""))).collect();
        for (i, k) in keys.iter().enumerate() {
            c.put(k, vec![i as i16; 10]);
            // file times one second apart, oldest first
            let f = dir.join(format!("{k}.{EXT}"));
            let h = std::fs::OpenOptions::new().write(true).open(&f).unwrap();
            h.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(1_000 + i as u64)).unwrap();
        }
        // the first one is used again, so it is kept and the next oldest go
        let c2 = Cache::at(dir.clone());
        assert!(c2.get(&keys[0]).is_some());
        c.put(&key(&id("last", "")), vec![7; 10]);
        c.put(&key(&id("last 2", "")), vec![7; 10]);
        let n = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(n, MAX_FILES);
        assert!(dir.join(format!("{}.{EXT}", keys[0])).exists(), "used again: kept");
        assert!(!dir.join(format!("{}.{EXT}", keys[1])).exists(), "the least recently used went");
        assert!(!dir.join(format!("{}.{EXT}", keys[2])).exists());
        assert!(dir.join(format!("{}.{EXT}", keys[3])).exists());
        // a file Nova did not make stays
        std::fs::write(dir.join("notes.txt"), "x").unwrap();
        c.put(&key(&id("one more", "")), vec![1; 10]);
        assert!(dir.join("notes.txt").exists());
    }

    #[test]
    fn warm_ups_wait_for_the_last_pick_cancel_the_older_and_keep_to_six_a_minute() {
        let mut g = WarmGate::default();
        let t0 = Instant::now();
        let stop = || tokio::sync::watch::channel(false);
        let a = g.pick("a");
        let b = g.pick("b");
        assert_eq!(g.may_start(a, "a", stop().0, t0), Err("superseded"));
        // b starts and is the running one at once (a pick right after finds it)
        let (tx, rx) = stop();
        assert_eq!(g.may_start(b, "b", tx, t0), Ok(()));
        assert_eq!(g.running.as_ref().map(|(k, _)| k.as_str()), Some("b"));
        // the same sample again while it runs: never two at once
        let b2 = g.pick("b");
        assert!(!*rx.borrow(), "a pick of the same sample does not stop it");
        assert_eq!(g.may_start(b2, "b", stop().0, t0), Err("busy"));
        // another sample's pick stops it, and the new one replaces it
        let c = g.pick("c");
        assert!(*rx.borrow());
        let (tc, rc) = stop();
        assert_eq!(g.may_start(c, "c", tc, t0), Ok(()));
        // the old one ending does not clear the new one
        g.done("b");
        assert_eq!(g.running.as_ref().map(|(k, _)| k.as_str()), Some("c"));
        assert!(!*rc.borrow());
        g.done("c");
        assert!(g.running.is_none());
        // the minute's limit
        let mut g = WarmGate::default();
        for i in 0..WARM_PER_MIN {
            let k = format!("k{i}");
            let n = g.pick(&k);
            assert_eq!(g.may_start(n, &k, stop().0, t0 + Duration::from_secs(i as u64)), Ok(()));
            g.done(&k);
        }
        let n = g.pick("more");
        assert_eq!(g.may_start(n, "more", stop().0, t0 + Duration::from_secs(10)), Err("limit"));
        let n = g.pick("more");
        assert_eq!(g.may_start(n, "more", stop().0, t0 + Duration::from_secs(61)), Ok(()), "a minute after the first");
    }

    #[test]
    fn a_newer_play_or_a_stop_supersedes_every_older_play() {
        let d = tempfile::tempdir().unwrap();
        let s = Samples::at(d.path());
        let a = s.play_begin();
        assert!(s.play_current(a));
        let b = s.play_begin();
        assert!(!s.play_current(a), "a newer Play supersedes the older");
        assert!(s.play_current(b));
        s.plays_off();
        assert!(!s.play_current(b), "the stop button (or a talk starting) supersedes every Play");
        let c = s.play_begin();
        assert!(s.play_current(c));
    }

    #[test]
    fn puts_write_their_own_temp_files_and_only_old_temp_files_are_stray() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("s");
        let c = Cache::at(dir.clone());
        let k = key(&id("v", ""));
        // a put of the same key going on elsewhere: its fresh temp file stays, an old one goes
        std::fs::create_dir_all(&dir).unwrap();
        let fresh = dir.join(format!("{k}.1-1.tmp"));
        let old = dir.join(format!("{k}.1-2.tmp"));
        std::fs::write(&fresh, [0u8; 4]).unwrap();
        std::fs::write(&old, [0u8; 4]).unwrap();
        let h = std::fs::OpenOptions::new().write(true).open(&old).unwrap();
        h.set_modified(SystemTime::now() - Duration::from_secs(120)).unwrap();
        drop(h);
        assert!(c.put(&k, vec![1; 10]) > 0);
        assert!(fresh.exists(), "another put's temp file is left alone");
        assert!(!old.exists(), "a temp file left for a minute is stray");
        assert_eq!(c.get(&k).as_deref(), Some(&vec![1i16; 10]));
        let now = SystemTime::now();
        assert!(stale_tmp(None, now));
        assert!(!stale_tmp(Some(now), now));
        assert!(stale_tmp(Some(now - Duration::from_secs(61)), now));
    }

    #[test]
    fn a_capture_keeps_what_played_and_says_when_it_began() {
        use crate::nova_audio::Speaker;
        let began = Arc::new(std::sync::atomic::AtomicU32::new(0));
        let b = began.clone();
        let cap = Capture::new(Box::new(move || {
            b.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }));
        let mut s = CaptureSpeaker { inner: None, cap: cap.clone() };
        assert!(s.start(None).is_ok());
        s.push(&[]);
        assert_eq!(began.load(std::sync::atomic::Ordering::Relaxed), 0);
        s.push(&[1, 2]);
        s.push(&[3]);
        assert_eq!(began.load(std::sync::atomic::Ordering::Relaxed), 1);
        assert!(!s.playing(), "a warm-up never sounds");
        assert_eq!(cap.take(), Some(vec![1, 2, 3]));
        // longer than a sample may be: not kept
        let cap = Capture::new(Box::new(|| {}));
        let s = CaptureSpeaker { inner: None, cap: cap.clone() };
        s.push(&vec![1; MAX_SAMPLES]);
        s.push(&[1]);
        assert_eq!(cap.take(), None);
    }
}
