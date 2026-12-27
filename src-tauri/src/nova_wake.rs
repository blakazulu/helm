//! "Hey Nova": the wake word listener.
//!
//! While the switch in Settings > Nova AI is on, one thread keeps the microphone open (shared mode,
//! through cpal), resamples it to 16 kHz and runs openWakeWord's three small ONNX models on every
//! 80 ms of it, in pure Rust (tract): `melspectrogram.onnx` (audio to 32 mel bins, 8 frames per
//! 80 ms), `embedding_model.onnx` (the last 76 mel frames to 96 numbers) and the word's
//! classifier `hey_nova.onnx` (the last 16 embeddings to a score from 0 to 1). A score at or
//! over the threshold for `patience` frames in a row is a wake: the page gets one event and
//! starts the same talk a click does. The listener never talks to the network, and no audio is
//! kept, logged or written: the log gets counts, rounded scores, timings and states only.
//!
//! The models are not part of Nova (the word's model is trained on non-commercial data, so it
//! is neither in the repo nor in the installer): Nova reads the three files from
//! `<app data>\wake\` and downloads the missing ones on first use (`fetch`): the two shared
//! models from openWakeWord's own release, `hey_nova.onnx` from a release of Nova's repo, each
//! pinned by size and SHA-256 (`PINNED`), over HTTPS to GitHub only (update.rs's policy). A file
//! already there is never fetched again. With the switch on, Nova starts the download by itself
//! a moment after its start (`fetch_at_start`, once per run); the switch, Try again and Nova AI's
//! `nova_settings` start it too. One at a time; turning the switch off stops it. The log gets
//! file names, sizes, timings and reason words, never an address. Sandbox mode copies from the
//! tests' folder instead (`CopySource`, `NOVA_E2E_WAKE_SRC`).
//!
//! Off costs nothing: no thread, no stream, no models in memory. The listener closes the
//! microphone while a talk or a sample runs (`Nova::busy`: the talk owns it), while the page
//! holds it (Claude's dictation records, Nova AI is switched off, the tour) and for
//! `refractory_ms` after a wake, and starts clean when it opens it again. The audio callback
//! only mixes to mono into a fixed ring (no lock, no allocation); the thread does the rest, at
//! normal priority (it takes about 2 ms of every 80: below normal, a busy PC could starve it
//! until the ring overran and the phrase was missed).
//!
//! After a wake the microphone stays open for a moment more (`Tail`): what is said right after
//! the phrase is kept, unscored, and handed to the talk the page starts (`Wake::claim`,
//! `Claim::take` when the talk's own microphone brings its first frame), so "Hey Nova, what
//! time is it" loses nothing while that microphone opens. Unclaimed, it is dropped after
//! `TAIL_UNCLAIMED`.
//!
//! Nova is not single-instance: the listener holds a named mutex (`LEASE_NAME`), so one Nova
//! on the PC listens; another waits (`other`), tries again every `LEASE_RETRY` and takes over
//! when the owner stops or exits.
//!
//! The pure parts carry the tests: `Pipeline` (against the real models when they are in
//! `tests/fixtures/wake/models`, a folder git ignores; without them those tests skip and say
//! so), `Detector`, `Core` (threshold, patience, the quiet time after a wake, pauses), `Ring`
//! and the model folder check. Sandbox mode never opens a microphone: its ears hear only what
//! `nova_wake_feed` feeds them, and with `NOVA_E2E_WAKE=1` a loud feed stands in for the phrase
//! (`LevelScorer`), so the tests reach the wake without the models.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::panic::AssertUnwindSafe;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample};
use serde::Serialize;
use tract_onnx::prelude::*;
use tract_onnx::tract_hir::infer::Factoid;
use tract_onnx::tract_hir::internal::DimLike;

use crate::e2e;
use crate::nova_audio::{self, MIC_RATE};
use crate::settings::{self, NovaWake};

/// The folder of the models inside Nova's data folder.
pub const DIR: &str = "wake";
/// Audio to mel bins (openWakeWord's, Apache-2.0).
pub const MEL_FILE: &str = "melspectrogram.onnx";
/// Mel frames to an embedding (Google's speech embedding as openWakeWord ships it, Apache-2.0).
pub const EMB_FILE: &str = "embedding_model.onnx";
/// The word's classifier. Another openWakeWord classifier under this name works the same.
pub const WORD_FILE: &str = "hey_nova.onnx";
pub const FILES: [&str; 3] = [MEL_FILE, EMB_FILE, WORD_FILE];

/// One step of the models: 80 ms at 16 kHz.
pub const CHUNK: usize = 1280;
/// The audio before a chunk that the mel model gets with it (three hops of 160 samples), so
/// its windows run on across chunks.
const LOOKBACK: usize = 480;
const MEL_BINS: usize = 32;
/// The mel frames one embedding looks at (775 ms).
const MEL_WIN: usize = 76;
/// The numbers of one embedding.
const EMB: usize = 96;
/// The embeddings a classifier looks at when its file does not say (1.28 s).
const FEATS: usize = 16;
/// The most embeddings a classifier may ask for.
const FEATS_MAX: usize = 64;
/// The first scores after a fresh start count for nothing (openWakeWord does the same: the
/// classifier still looks at the noise its history starts from).
pub const WARM: u8 = 5;
/// How often the thread takes what the microphone brought.
const POLL: Duration = Duration::from_millis(60);
/// How often a paused listener looks whether it may listen again.
const IDLE_POLL: Duration = Duration::from_millis(200);
/// A microphone that did not open, or went away, is tried again this often.
const RETRY: Duration = Duration::from_secs(5);
/// The ring between the audio callback and the thread: this long at the device's rate.
const RING_SECS: usize = 2;
/// An open microphone that brought nothing this long is opened again (a live capture stream
/// brings silence too, so nothing at all is a dead stream).
const STALL: Duration = Duration::from_secs(3);
/// How often the thread takes what the microphone brought after a wake (the hand-over).
const TAIL_POLL: Duration = Duration::from_millis(20);
/// After a wake the microphone stays open this long for a talk to claim what is said.
const TAIL_UNCLAIMED: Duration = Duration::from_secs(2);
/// A claimed hand-over that the talk never took ends after this.
const TAIL_CLAIMED: Duration = Duration::from_secs(5);
/// The most that is handed over: the last 3 s (the talk's early audio holds as much).
const TAIL_MAX: usize = MIC_RATE as usize * 3;
/// A talk that starts within this of a wake is that wake's talk.
const CLAIM_WAIT: Duration = Duration::from_secs(5);
/// How long the talk waits for the listener's last samples (the listener answers within its
/// next step, `TAIL_POLL`; this is the limit when it does not).
const TAKE_WAIT: Duration = Duration::from_millis(100);
/// The mutex of the one listening Nova on this PC (per Windows session). The name is Helm's, so a Helm that is still
/// installed and Nova never both answer the same "Hey Nova".
const LEASE_NAME: &str = "Local\\Helm.NovaWake";
/// A Nova that is not the listening one tries again this often.
const LEASE_RETRY: Duration = Duration::from_secs(3);

/// A score for the log, to two places.
fn round2(v: f32) -> f64 {
    (f64::from(v) * 100.0).round() / 100.0
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

// ---- settings and files ---------------------------------------------------------------------

/// The wake settings within their limits (the file is the user's to edit).
pub fn clean(w: NovaWake) -> NovaWake {
    NovaWake {
        on: w.on,
        chosen: w.chosen,
        threshold: w.threshold.clamp(5, 99),
        patience: w.patience.clamp(1, 10),
        refractory_ms: w.refractory_ms.clamp(500, 10_000),
        keep_sound: w.keep_sound,
    }
}

/// Whether the listener runs: the switch on (on until the user chose), the three model files
/// there, and a Google AI key saved (a wake could start no talk without one).
pub fn wants(w: &NovaWake, installed: bool, keyless: bool) -> bool {
    w.is_on() && installed && !keyless
}

/// The settings as the detector uses them.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cfg {
    /// A frame counts at this score or over it.
    pub threshold: f32,
    /// This many frames in a row are a wake.
    pub patience: u8,
    /// No listening for this long after a wake.
    pub refractory: Duration,
    /// Keep the sound behind each wake (`NovaWake::keep_sound`).
    pub keep_sound: bool,
}

impl Cfg {
    pub fn of(w: &NovaWake) -> Cfg {
        let w = clean(w.clone());
        Cfg {
            threshold: f32::from(w.threshold) / 100.0,
            patience: w.patience,
            refractory: Duration::from_millis(u64::from(w.refractory_ms)),
            keep_sound: w.keep_sound,
        }
    }
}

/// How many samples (2.5 s at 16 kHz) the listener keeps when `keep_sound` is on.
pub const HEARD_SAMPLES: usize = 40_000;
/// How many kept sounds stay in `<app data>\wake\heard`.
pub const HEARD_KEEP: usize = 20;

/// A 16 kHz mono 16-bit PCM WAV of `samples` (16-bit scale, clamped).
fn wav_bytes(samples: &[f32]) -> Vec<u8> {
    let data = (samples.len() * 2) as u32;
    let mut w = Vec::with_capacity(44 + samples.len() * 2);
    w.extend_from_slice(b"RIFF");
    w.extend_from_slice(&(36 + data).to_le_bytes());
    w.extend_from_slice(b"WAVEfmt ");
    w.extend_from_slice(&16u32.to_le_bytes());
    w.extend_from_slice(&1u16.to_le_bytes());
    w.extend_from_slice(&1u16.to_le_bytes());
    w.extend_from_slice(&MIC_RATE.to_le_bytes());
    w.extend_from_slice(&(MIC_RATE * 2).to_le_bytes());
    w.extend_from_slice(&2u16.to_le_bytes());
    w.extend_from_slice(&16u16.to_le_bytes());
    w.extend_from_slice(b"data");
    w.extend_from_slice(&data.to_le_bytes());
    for s in samples {
        w.extend_from_slice(&(s.clamp(-32768.0, 32767.0) as i16).to_le_bytes());
    }
    w
}

/// `YYYYMMDD-HHMMSS-<score in percent>.wav` for a wake at `secs` since 1970 (UTC).
fn heard_name(secs: u64, score: f32) -> String {
    let (days, rem) = ((secs / 86_400) as i64, secs % 86_400);
    // civil date from days since 1970-01-01 (Howard Hinnant's algorithm)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}{m:02}{d:02}-{:02}{:02}{:02}-{}.wav",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60,
        (f64::from(score) * 100.0) as u32
    )
}

/// Writes `samples` as `name` in `folder` (created), then deletes the oldest `.wav` files by
/// name until `HEARD_KEEP` remain. Returns how many `.wav` files are there. The error is the
/// kind of failure only, never a path.
fn keep_heard(folder: &Path, name: &str, samples: &[f32]) -> Result<usize, String> {
    let kind = |e: std::io::Error| format!("{:?}", e.kind());
    std::fs::create_dir_all(folder).map_err(kind)?;
    std::fs::write(folder.join(name), wav_bytes(samples)).map_err(kind)?;
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .map_err(kind)?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.ends_with(".wav"))
        .collect();
    names.sort();
    let extra = names.len().saturating_sub(HEARD_KEEP);
    for old in &names[..extra] {
        let _ = std::fs::remove_file(folder.join(old));
    }
    Ok(names.len() - extra)
}

/// `<app data>\wake`: where Nova looks for the three model files.
pub fn dir() -> PathBuf {
    e2e::app_data_dir().join(DIR)
}

/// The model files that are not in `dir` (an empty file counts as missing).
pub fn missing_in(dir: &Path) -> Vec<&'static str> {
    FILES
        .into_iter()
        .filter(|f| !std::fs::metadata(dir.join(f)).is_ok_and(|m| m.is_file() && m.len() > 0))
        .collect()
}

// ---- the download (first use) ---------------------------------------------------------------

/// One model file as Nova downloads it: where it comes from, and the size and SHA-256 it must
/// have. A file that does not match is deleted and the download fails.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pin {
    pub name: &'static str,
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

/// openWakeWord's own release of the two shared models (Nova never redistributes them).
const OWW_RELEASE: &str = "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/";
/// The release of Nova's repo made once for the word's model (CC BY-NC-SA 4.0, see the README).
const NOVA_RELEASE: &str = "https://github.com/blakazulu/nova/releases/download/wake-model-v1/";
const PINNED: [(&str, &str, u64, &str); 3] = [
    (MEL_FILE, OWW_RELEASE, 1_087_958, "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f"),
    (EMB_FILE, OWW_RELEASE, 1_326_578, "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f"),
    (WORD_FILE, NOVA_RELEASE, 859_403, "26b5f3233775aafbae741de94ca13c29cf638888f6c85b5d4df6cbeaa327f870"),
];
/// The page hears of a download's progress at most this often (and once at its end).
const PROGRESS_EVERY: Duration = Duration::from_millis(100);
/// Nova's start never waits on the network: the download of a new PC starts this long after the
/// page is up.
const START_DELAY: Duration = Duration::from_secs(3);
/// The piece a download reads at a time.
const PIECE: usize = 64 * 1024;

/// The three files as Nova downloads them.
pub fn pins() -> Vec<Pin> {
    PINNED
        .iter()
        .map(|&(name, base, size, sha)| Pin { name, url: format!("{base}{name}"), size, sha256: sha.to_string() })
        .collect()
}

/// Sandbox mode: the pins the tests give in `<from>\pins.json` (`{"<file>": {"size": n,
/// "sha256": "<hex>"}}`), each file it does not name keeping its real pin.
fn pins_in(from: &Path) -> Vec<Pin> {
    let mut all = pins();
    let Ok(text) = std::fs::read_to_string(from.join("pins.json")) else { return all };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { return all };
    for p in &mut all {
        let Some(e) = v.get(p.name) else { continue };
        if let Some(n) = e.get("size").and_then(|n| n.as_u64()) {
            p.size = n;
        }
        if let Some(h) = e.get("sha256").and_then(|h| h.as_str()) {
            p.sha256 = h.to_ascii_lowercase();
        }
    }
    all
}

/// Why a download did not bring the files: the page's reason word.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    /// No connection, or it broke off.
    Offline,
    /// The address or a redirect is not allowed, or the server refused (a proxy, a missing file).
    Blocked,
    /// The file is not the pinned one (its size or its SHA-256).
    Mismatch,
    /// The wake folder could not be written.
    Disk,
    /// The switch was turned off, or Nova is closing.
    Cancelled,
}

impl Reason {
    pub fn word(self) -> &'static str {
        match self {
            Reason::Offline => "offline",
            Reason::Blocked => "blocked",
            Reason::Mismatch => "mismatch",
            Reason::Disk => "disk",
            Reason::Cancelled => "cancelled",
        }
    }
}

/// Where a download takes a file from: it writes the file to `part`, calling `got` with the
/// bytes so far, and stops when `cancel` is set.
pub trait Source: Send + Sync {
    fn get(&self, pin: &Pin, part: &Path, cancel: &AtomicBool, got: &mut dyn FnMut(u64)) -> Result<(), Reason>;
}

/// The real download: HTTPS to GitHub only, every redirect checked (update.rs's policy).
pub struct HttpSource {
    pub policy: crate::update::Policy,
}

impl Source for HttpSource {
    fn get(&self, pin: &Pin, part: &Path, cancel: &AtomicBool, got: &mut dyn FnMut(u64)) -> Result<(), Reason> {
        use crate::update::DownloadError as E;
        crate::update::fetch_pinned(&pin.url, pin.size, &pin.sha256, part, &self.policy, cancel, got).map_err(|e| match e {
            E::Refused | E::Status => Reason::Blocked,
            E::Network => Reason::Offline,
            E::Size | E::Checksum => Reason::Mismatch,
            E::Disk => Reason::Disk,
            E::Cancelled => Reason::Cancelled,
        })
    }
}

/// Sandbox mode's download: a copy from the tests' folder (`NOVA_E2E_WAKE_SRC`), never the
/// network. No folder, or no such file in it, is `offline`.
pub struct CopySource {
    pub from: Option<PathBuf>,
    /// A pause after every piece (`NOVA_E2E_WAKE_SLOW`).
    pub slow: Duration,
}

impl Source for CopySource {
    fn get(&self, pin: &Pin, part: &Path, cancel: &AtomicBool, got: &mut dyn FnMut(u64)) -> Result<(), Reason> {
        use std::io::{Read, Write};
        let from = self.from.as_ref().ok_or(Reason::Offline)?;
        let mut src = std::fs::File::open(from.join(pin.name)).map_err(|_| Reason::Offline)?;
        let mut out = std::fs::File::create(part).map_err(|_| Reason::Disk)?;
        let mut buf = vec![0u8; PIECE];
        let mut total = 0u64;
        loop {
            if cancel.load(Ordering::Acquire) {
                return Err(Reason::Cancelled);
            }
            let n = src.read(&mut buf).map_err(|_| Reason::Offline)?;
            if n == 0 {
                break;
            }
            total += n as u64;
            if total > pin.size {
                return Err(Reason::Mismatch);
            }
            out.write_all(&buf[..n]).map_err(|_| Reason::Disk)?;
            got(total);
            if !self.slow.is_zero() {
                std::thread::sleep(self.slow);
            }
        }
        out.flush().map_err(|_| Reason::Disk)
    }
}

/// Downloads the files of `pins` that are missing in `dir` (a file already there is never
/// fetched again, whatever it holds), one by one: each to `<name>.part`, checked against its
/// size and SHA-256, then renamed into place. Any failure removes the `.part` file and ends the
/// download (with the file it was on). `progress` gets the file, the bytes so far of all of them
/// and the total. Answers the bytes fetched.
pub fn fetch_into(
    dir: &Path,
    pins: &[Pin],
    source: &dyn Source,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(&'static str, u64, u64),
) -> Result<u64, (Reason, Option<&'static str>)> {
    let missing = missing_in(dir);
    let todo: Vec<&Pin> = pins.iter().filter(|p| missing.contains(&p.name)).collect();
    if todo.is_empty() {
        return Ok(0);
    }
    std::fs::create_dir_all(dir).map_err(|_| (Reason::Disk, None))?;
    let total: u64 = todo.iter().map(|p| p.size).sum();
    let mut base = 0u64;
    for pin in todo {
        if cancel.load(Ordering::Acquire) {
            return Err((Reason::Cancelled, Some(pin.name)));
        }
        let part = dir.join(format!("{}.part", pin.name));
        let t = Instant::now();
        let r = source
            .get(pin, &part, cancel, &mut |n| progress(pin.name, base + n.min(pin.size), total))
            .and_then(|()| if crate::update::file_matches(&part, &pin.sha256, pin.size) { Ok(()) } else { Err(Reason::Mismatch) })
            .and_then(|()| {
                let to = dir.join(pin.name);
                // an empty file of that name counted as missing
                let _ = std::fs::remove_file(&to);
                std::fs::rename(&part, &to).map_err(|_| Reason::Disk)
            });
        if let Err(r) = r {
            let _ = std::fs::remove_file(&part);
            return Err((r, Some(pin.name)));
        }
        base += pin.size;
        progress(pin.name, base, total);
        tracing::info!(area = "nova", file = pin.name, bytes = pin.size, ms = t.elapsed().as_millis() as u64, "nova wake file fetched");
    }
    Ok(base)
}

// ---- the models -----------------------------------------------------------------------------

/// What scores 80 ms of audio.
pub trait Scorer {
    /// `chunk`: `CHUNK` samples at 16 kHz in 16-bit scale. The score, 0 to 1.
    fn score(&mut self, chunk: &[f32]) -> Result<f32, String>;
    /// Forgets everything heard.
    fn reset(&mut self);
}

/// A loaded model with its run state, kept from chunk to chunk (nothing is built per chunk).
type Plan = TypedSimpleState;

/// A short reason for the log and the page: the file's name and the first line of what went
/// wrong (never a path).
fn model_err(name: &str, e: impl std::fmt::Display) -> String {
    let text = e.to_string();
    let line: String = text.lines().next().unwrap_or("").chars().take(160).collect();
    format!("EWAKE: {name}: {line}")
}

/// The model in `dir\name` as tract reads it. Nova opens the file itself and hands tract the
/// bytes, so no path ever reaches an error text (and through it the log).
fn read_model(dir: &Path, name: &str) -> Result<InferenceModel, String> {
    let bytes = std::fs::read(dir.join(name)).map_err(|e| model_err(name, format!("could not be read ({:?})", e.kind())))?;
    tract_onnx::onnx().model_for_read(&mut &bytes[..]).map_err(|e| model_err(name, e))
}

fn plan(model: InferenceModel, name: &str, shape: &[usize]) -> Result<Plan, String> {
    model
        .with_input_fact(0, f32::fact(shape).into())
        .and_then(|m| m.into_optimized())
        .and_then(|m| m.into_runnable())
        .and_then(|p| p.spawn())
        .map_err(|e| model_err(name, e))
}

/// How many embeddings a classifier looks at (its input is `[1, n, 96]`).
fn word_frames(model: &InferenceModel) -> usize {
    model
        .input_fact(0)
        .ok()
        .and_then(|f| f.shape.concretize())
        .and_then(|dims| dims.get(1).and_then(|d| d.to_usize().ok()))
        .filter(|n| (1..=FEATS_MAX).contains(n))
        .unwrap_or(FEATS)
}

/// The first output of a run as numbers.
fn numbers(out: &TVec<TValue>, name: &str) -> Result<Vec<f32>, String> {
    let t = out.first().ok_or_else(|| model_err(name, "no output"))?;
    let view = t.to_plain_array_view::<f32>().map_err(|e| model_err(name, e))?;
    Ok(view.iter().copied().collect())
}

/// openWakeWord's streaming pipeline: audio in, 80 ms at a time, a score out.
pub struct Pipeline {
    mel: Plan,
    emb: Plan,
    word: Plan,
    /// The embeddings the classifier looks at.
    n: usize,
    /// The last `LOOKBACK` samples of the chunk before.
    look: Vec<f32>,
    /// The mel model's input: `look` then the chunk.
    audio: Vec<f32>,
    /// The last `MEL_WIN` mel frames.
    mels: Vec<f32>,
    /// The last `n` embeddings.
    feats: Vec<f32>,
    /// The embeddings of noise a fresh history starts from.
    seed: Vec<f32>,
}

impl Pipeline {
    /// Loads the three models from `dir`, the classifier from `word` there.
    pub fn load_word(dir: &Path, word: &str) -> Result<Pipeline, String> {
        let mel = plan(read_model(dir, MEL_FILE)?, MEL_FILE, &[1, LOOKBACK + CHUNK])?;
        let emb = plan(read_model(dir, EMB_FILE)?, EMB_FILE, &[1, MEL_WIN, MEL_BINS, 1])?;
        let model = read_model(dir, word)?;
        let n = word_frames(&model);
        let mut p = Pipeline {
            mel,
            emb,
            word: plan(model, word, &[1, n, EMB])?,
            n,
            look: vec![0.0; LOOKBACK],
            audio: vec![0.0; LOOKBACK + CHUNK],
            mels: vec![1.0; MEL_WIN * MEL_BINS],
            feats: vec![0.0; n * EMB],
            seed: Vec::new(),
        };
        p.make_seed()?;
        Ok(p)
    }

    /// Loads the three models from `dir` (`FILES`).
    pub fn load(dir: &Path) -> Result<Pipeline, String> {
        Self::load_word(dir, WORD_FILE)
    }

    /// The embeddings a classifier looks at.
    #[cfg(test)]
    pub fn frames(&self) -> usize {
        self.n
    }

    /// openWakeWord starts its history from the embeddings of a few seconds of quiet noise, so
    /// a classifier never looks at an empty one. Made once (the same noise every time).
    fn make_seed(&mut self) -> Result<(), String> {
        let mut x: u32 = 0x9E37_79B9;
        let mut chunk = [0f32; CHUNK];
        // enough to fill the mel window, then one embedding per chunk
        for _ in 0..(MEL_WIN / 8 + 1 + self.n) {
            for s in chunk.iter_mut() {
                x ^= x << 13;
                x ^= x >> 17;
                x ^= x << 5;
                *s = (x % 2001) as f32 - 1000.0;
            }
            self.features(&chunk)?;
        }
        self.seed = self.feats.clone();
        self.reset();
        Ok(())
    }

    /// One chunk through the mel and embedding models: `mels` and `feats` move on by it.
    fn features(&mut self, chunk: &[f32]) -> Result<(), String> {
        if chunk.len() != CHUNK {
            return Err(format!("EWAKE: a chunk of {} samples", chunk.len()));
        }
        self.audio[..LOOKBACK].copy_from_slice(&self.look);
        self.audio[LOOKBACK..].copy_from_slice(chunk);
        self.look.copy_from_slice(&chunk[CHUNK - LOOKBACK..]);
        let input = Tensor::from_shape(&[1, LOOKBACK + CHUNK], &self.audio).map_err(|e| model_err(MEL_FILE, e))?;
        let out = self.mel.run(tvec!(input.into())).map_err(|e| model_err(MEL_FILE, e))?;
        let mel = numbers(&out, MEL_FILE)?;
        let frames = mel.len() / MEL_BINS;
        if frames == 0 || frames > MEL_WIN || mel.len() % MEL_BINS != 0 {
            return Err(model_err(MEL_FILE, format!("{} numbers out", mel.len())));
        }
        // the window moves on by the new frames (8 for 80 ms), scaled as openWakeWord does
        self.mels.copy_within(frames * MEL_BINS.., 0);
        let at = (MEL_WIN - frames) * MEL_BINS;
        for (d, s) in self.mels[at..].iter_mut().zip(&mel) {
            *d = s / 10.0 + 2.0;
        }
        let input = Tensor::from_shape(&[1, MEL_WIN, MEL_BINS, 1], &self.mels).map_err(|e| model_err(EMB_FILE, e))?;
        let out = self.emb.run(tvec!(input.into())).map_err(|e| model_err(EMB_FILE, e))?;
        let e = numbers(&out, EMB_FILE)?;
        if e.len() != EMB {
            return Err(model_err(EMB_FILE, format!("{} numbers out", e.len())));
        }
        self.feats.copy_within(EMB.., 0);
        let at = (self.n - 1) * EMB;
        self.feats[at..].copy_from_slice(&e);
        Ok(())
    }
}

impl Scorer for Pipeline {
    fn score(&mut self, chunk: &[f32]) -> Result<f32, String> {
        self.features(chunk)?;
        let input = Tensor::from_shape(&[1, self.n, EMB], &self.feats).map_err(|e| model_err(WORD_FILE, e))?;
        let out = self.word.run(tvec!(input.into())).map_err(|e| model_err(WORD_FILE, e))?;
        numbers(&out, WORD_FILE)?
            .first()
            .copied()
            .filter(|s| s.is_finite())
            .ok_or_else(|| model_err(WORD_FILE, "no score"))
    }

    fn reset(&mut self) {
        self.look.fill(0.0);
        self.mels.fill(1.0);
        self.feats.copy_from_slice(&self.seed);
    }
}

/// Sandbox mode's stand-in for the models (`NOVA_E2E_WAKE=1`): the score is the chunk's peak,
/// so a loud feed is the phrase and a quiet one is not.
pub struct LevelScorer;

impl Scorer for LevelScorer {
    fn score(&mut self, chunk: &[f32]) -> Result<f32, String> {
        Ok((chunk.iter().fold(0f32, |m, s| m.max(s.abs())) / 32767.0).clamp(0.0, 1.0))
    }
    fn reset(&mut self) {}
}

// ---- the decision ---------------------------------------------------------------------------

/// Scores in, a wake out: `patience` scores in a row at or over the threshold.
#[derive(Debug, Clone)]
pub struct Detector {
    threshold: f32,
    patience: u8,
    run: u8,
    warm: u8,
}

impl Detector {
    pub fn new(cfg: Cfg) -> Detector {
        Detector { threshold: cfg.threshold, patience: cfg.patience.max(1), run: 0, warm: WARM }
    }

    /// One score; true when it completes a wake (the count then starts again).
    pub fn see(&mut self, score: f32) -> bool {
        if self.warm > 0 {
            self.warm -= 1;
            return false;
        }
        if score >= self.threshold {
            self.run += 1;
        } else {
            self.run = 0;
        }
        if self.run >= self.patience {
            self.run = 0;
            return true;
        }
        false
    }

    /// A fresh start: nothing counted, the first `WARM` scores ignored.
    pub fn reset(&mut self) {
        self.run = 0;
        self.warm = WARM;
    }
}

/// What a listener did, for the log: counts, the highest score and the time the models took.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Stats {
    pub chunks: u64,
    pub wakes: u32,
    /// The highest score since the listener's last log line.
    pub peak: f32,
    /// The highest score ever.
    pub top: f32,
    /// The time the models took.
    pub spent: Duration,
}

/// The listener without a device or a clock of its own: when it may listen, and what it hears.
pub struct Core {
    cfg: Cfg,
    det: Detector,
    /// Samples waiting for a whole chunk.
    acc: Vec<f32>,
    /// No listening before this (the quiet time after a wake).
    quiet_until: Option<Instant>,
    /// With `keep_sound`: the last `HEARD_SAMPLES` heard, a ring allocated once.
    heard: Vec<f32>,
    /// Where the next heard sample goes in `heard`.
    heard_at: usize,
    /// Whether `heard` went all the way round.
    heard_full: bool,
    pub stats: Stats,
}

impl Core {
    pub fn new(cfg: Cfg) -> Core {
        Core { cfg, det: Detector::new(cfg), acc: Vec::with_capacity(CHUNK * 4), quiet_until: None,
            heard: if cfg.keep_sound { vec![0.0; HEARD_SAMPLES] } else { Vec::new() },
            heard_at: 0,
            heard_full: false,
            stats: Stats::default(),
        }
    }

    /// The last 2.5 s heard, oldest first (empty unless `keep_sound` is on).
    pub fn kept(&self) -> Vec<f32> {
        if self.heard_full {
            [&self.heard[self.heard_at..], &self.heard[..self.heard_at]].concat()
        } else {
            self.heard[..self.heard_at].to_vec()
        }
    }

    /// Writes `samples` into the ring (no allocation).
    fn remember(&mut self, samples: &[f32]) {
        let cap = self.heard.len();
        let samples = &samples[samples.len().saturating_sub(cap)..];
        let first = samples.len().min(cap - self.heard_at);
        self.heard[self.heard_at..self.heard_at + first].copy_from_slice(&samples[..first]);
        self.heard[..samples.len() - first].copy_from_slice(&samples[first..]);
        let at = self.heard_at + samples.len();
        self.heard_full |= at >= cap;
        self.heard_at = at % cap;
    }

    /// Keeps the sound behind a wake in `<app data>\wake\heard` (when `keep_sound` is on);
    /// logs the count and the time, never the name or the path.
    pub fn keep_sound(&self, score: f32) {
        if !self.cfg.keep_sound {
            return;
        }
        let t = Instant::now();
        let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
        match keep_heard(&dir().join("heard"), &heard_name(secs, score), &self.kept()) {
            Ok(kept) => tracing::info!(area = "nova", kept, ms = t.elapsed().as_millis() as u64, "nova wake sound kept"),
            Err(reason) => tracing::warn!(area = "nova", reason = reason.as_str(), "nova wake sound not kept"),
        }
    }

    /// The microphone may be open at `now`: nothing blocks it (a talk, the page's hold) and the
    /// quiet time after a wake is over.
    pub fn may_listen(&self, now: Instant, blocked: bool) -> bool {
        !blocked && self.quiet_until.is_none_or(|t| now >= t)
    }

    /// The microphone was opened: nothing heard before counts.
    pub fn fresh(&mut self, scorer: &mut dyn Scorer) {
        self.acc.clear();
        self.det.reset();
        scorer.reset();
    }

    /// Samples as they come (16 kHz, 16-bit scale); every whole chunk is scored. `Some(score)`
    /// on a wake: the quiet time starts at `now`, and what was heard after the waking chunk is
    /// never scored (`rest` has it, for the talk that starts).
    pub fn hear(&mut self, samples: &[f32], scorer: &mut dyn Scorer, now: Instant) -> Result<Option<f32>, String> {
        if self.cfg.keep_sound {
            self.remember(samples);
        }
        self.acc.extend_from_slice(samples);
        let mut at = 0;
        while self.acc.len() - at >= CHUNK {
            let t = Instant::now();
            let score = scorer.score(&self.acc[at..at + CHUNK])?;
            self.stats.spent += t.elapsed();
            self.stats.chunks += 1;
            self.stats.peak = self.stats.peak.max(score);
            self.stats.top = self.stats.top.max(score);
            at += CHUNK;
            if self.det.see(score) {
                self.stats.wakes += 1;
                self.acc.drain(..at);
                self.quiet_until = Some(now + self.cfg.refractory);
                return Ok(Some(score));
            }
        }
        self.acc.drain(..at);
        Ok(None)
    }

    /// What was heard and not scored (after a wake: the samples that came with the waking
    /// chunk), taken out.
    pub fn rest(&mut self) -> std::vec::Drain<'_, f32> {
        self.acc.drain(..)
    }
}

// ---- the microphone -------------------------------------------------------------------------

/// What brings the listener its audio.
pub trait Ears {
    /// Opens the microphone. An error is tried again later.
    fn open(&mut self) -> Result<(), String>;
    /// Closes it; nothing keeps running.
    fn close(&mut self);
    /// Adds what was heard since the last call to `out` (16 kHz, 16-bit scale). An error: the
    /// device is gone (`ESTALL`: it is there and brings nothing, so it is opened again at once).
    fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String>;
    /// Samples lost to overruns since the listener started (the thread came too late).
    fn lost_samples(&self) -> u64 {
        0
    }
}

/// Mono samples from the audio callback to the listener thread: a fixed ring, one writer and
/// one reader, no lock and no allocation. A reader that falls a whole ring behind loses the
/// oldest samples.
pub struct Ring {
    buf: Box<[AtomicU32]>,
    /// How many samples were ever written.
    head: AtomicUsize,
}

impl Ring {
    pub fn new(cap: usize) -> Ring {
        Ring { buf: (0..cap.max(1)).map(|_| AtomicU32::new(0)).collect(), head: AtomicUsize::new(0) }
    }

    /// The audio callback: interleaved frames mixed down to mono.
    pub fn write<T>(&self, data: &[T], channels: usize)
    where
        T: SizedSample,
        f32: FromSample<T>,
    {
        let (cap, ch) = (self.buf.len(), channels.max(1));
        let mut h = self.head.load(Ordering::Relaxed);
        for frame in data.chunks_exact(ch) {
            let sum: f32 = frame.iter().map(|s| s.to_sample::<f32>()).sum();
            self.buf[h % cap].store((sum / ch as f32).to_bits(), Ordering::Relaxed);
            h = h.wrapping_add(1);
        }
        self.head.store(h, Ordering::Release);
    }

    /// The thread: what came since `tail` is added to `out` and `tail` moves on. Returns how
    /// many samples were lost to an overrun.
    pub fn read(&self, tail: &mut usize, out: &mut Vec<f32>) -> usize {
        let cap = self.buf.len();
        let h = self.head.load(Ordering::Acquire);
        let lost = h.wrapping_sub(*tail).saturating_sub(cap);
        *tail = tail.wrapping_add(lost);
        while *tail != h {
            out.push(f32::from_bits(self.buf[*tail % cap].load(Ordering::Relaxed)));
            *tail = tail.wrapping_add(1);
        }
        lost
    }
}

fn build_stream(
    dev: &cpal::Device,
    cfg: cpal::StreamConfig,
    fmt: SampleFormat,
    ring: Arc<Ring>,
    lost: Arc<AtomicBool>,
) -> Result<cpal::Stream, String> {
    fn go<T>(
        dev: &cpal::Device,
        cfg: cpal::StreamConfig,
        ring: Arc<Ring>,
        lost: Arc<AtomicBool>,
    ) -> Result<cpal::Stream, cpal::Error>
    where
        T: SizedSample,
        f32: FromSample<T>,
    {
        let channels = cfg.channels as usize;
        dev.build_input_stream::<T, _, _>(
            cfg,
            // the callback only mixes into the ring: no lock, no allocation, no call out
            move |data: &[T], _: &_| ring.write(data, channels),
            move |e: cpal::Error| {
                if nova_audio::fatal(e.kind()) && !lost.swap(true, Ordering::AcqRel) {
                    tracing::warn!(area = "nova", kind = ?e.kind(), "nova wake mic lost");
                }
            },
            None,
        )
    }
    let r = match fmt {
        SampleFormat::F32 => go::<f32>(dev, cfg, ring, lost),
        SampleFormat::I16 => go::<i16>(dev, cfg, ring, lost),
        SampleFormat::I32 => go::<i32>(dev, cfg, ring, lost),
        SampleFormat::U16 => go::<u16>(dev, cfg, ring, lost),
        SampleFormat::U8 => go::<u8>(dev, cfg, ring, lost),
        SampleFormat::I8 => go::<i8>(dev, cfg, ring, lost),
        SampleFormat::F64 => go::<f64>(dev, cfg, ring, lost),
        other => return Err(format!("EMIC: the microphone's sample format is not supported ({other:?})")),
    };
    r.map_err(|e| format!("EMIC: the microphone did not open ({:?})", e.kind()))
}

/// The real microphone: the one Nova AI listens with (Settings > Nova AI), in shared mode.
struct MicEars {
    device: Option<String>,
    open: Option<MicOpen>,
    /// What the ring gave, before resampling.
    raw: Vec<f32>,
    /// What the resampler gave, before scaling.
    res: Vec<f32>,
    /// Samples lost to overruns since the listener started.
    lost_samples: u64,
}

struct MicOpen {
    /// Dropping it closes the device.
    _stream: cpal::Stream,
    ring: Arc<Ring>,
    tail: usize,
    rate: nova_audio::Rate,
    lost: Arc<AtomicBool>,
    /// When the device last brought samples.
    fed: Instant,
}

/// What the ring got since the last call, resampled to 16 kHz and in 16-bit scale (as the
/// models take it), added to `out`. Returns the samples lost to an overrun.
fn pull(ring: &Ring, tail: &mut usize, rate: &mut nova_audio::Rate, raw: &mut Vec<f32>, res: &mut Vec<f32>, out: &mut Vec<f32>) -> usize {
    raw.clear();
    let lost = ring.read(tail, raw);
    res.clear();
    rate.push(raw, res);
    out.extend(res.iter().map(|s| (s * 32767.0).round().clamp(-32768.0, 32767.0)));
    lost
}

impl MicEars {
    fn new(device: Option<String>) -> MicEars {
        MicEars { device, open: None, raw: Vec::new(), res: Vec::new(), lost_samples: 0 }
    }
}

impl Ears for MicEars {
    fn open(&mut self) -> Result<(), String> {
        self.close();
        let (dev, _) = nova_audio::find(true, self.device.as_deref())?;
        let cfg = dev
            .default_input_config()
            .map_err(|e| format!("EMIC: the microphone has no format ({:?})", e.kind()))?;
        let fmt = cfg.sample_format();
        let config: cpal::StreamConfig = cfg.into();
        let (rate, channels) = (config.sample_rate, config.channels);
        let resampler = nova_audio::Rate::new(rate, MIC_RATE)?;
        let ring = Arc::new(Ring::new(rate as usize * RING_SECS));
        let lost = Arc::new(AtomicBool::new(false));
        let stream = build_stream(&dev, config, fmt, ring.clone(), lost.clone())?;
        stream
            .play()
            .map_err(|e| format!("EMIC: the microphone did not start ({:?})", e.kind()))?;
        // room for a poll's worth and more, so reading never grows them
        self.raw.reserve(rate as usize);
        self.res.reserve(MIC_RATE as usize);
        self.open = Some(MicOpen { _stream: stream, ring, tail: 0, rate: resampler, lost, fed: Instant::now() });
        tracing::info!(area = "nova", rate, channels, "nova wake mic open");
        Ok(())
    }

    fn close(&mut self) {
        self.open = None;
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String> {
        let Some(o) = self.open.as_mut() else { return Ok(()) };
        if o.lost.load(Ordering::Acquire) {
            return Err("EMIC: the microphone went away".into());
        }
        self.lost_samples += pull(&o.ring, &mut o.tail, &mut o.rate, &mut self.raw, &mut self.res, out) as u64;
        if !self.raw.is_empty() {
            o.fed = Instant::now();
        } else if o.fed.elapsed() >= STALL {
            return Err("ESTALL: the microphone brings nothing".into());
        }
        Ok(())
    }

    fn lost_samples(&self) -> u64 {
        self.lost_samples
    }
}

/// Sandbox mode's ears: only what `nova_wake_feed` put in the queue, never a device.
struct FeedEars {
    feed: Arc<Mutex<VecDeque<f32>>>,
}

impl Ears for FeedEars {
    fn open(&mut self) -> Result<(), String> {
        // like a microphone: nothing from before it was opened
        lock(&self.feed).clear();
        Ok(())
    }
    fn close(&mut self) {
        lock(&self.feed).clear();
    }
    fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String> {
        out.extend(lock(&self.feed).drain(..));
        Ok(())
    }
}

// ---- the listener ---------------------------------------------------------------------------

/// What the page hears from the listener.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum WakeEvent {
    /// The phrase was heard: the page starts a talk as a click does.
    Wake,
    /// The listener's state changed (the words of `WakeInfo::state` but `nomodel`), so
    /// Settings > Nova AI shows it at once.
    State { s: &'static str },
    /// The model files' download goes on: the file it is on, the bytes so far of all of them and
    /// their total (at most every `PROGRESS_EVERY`, and at the end).
    Fetch { file: &'static str, done: u64, total: u64 },
    /// The download brought every file; the listener starts as the switch says.
    #[serde(rename = "fetch_ok")]
    FetchOk,
    /// The download ended without the files: `offline`, `blocked`, `mismatch`, `disk`, or
    /// `cancelled` (the switch went off; nothing to show).
    #[serde(rename = "fetch_failed")]
    FetchFailed { reason: &'static str },
}

/// The page's channel; false once it is gone.
pub type Sink = Box<dyn FnMut(WakeEvent) -> bool + Send>;
/// A talk or a sample runs (`Nova::busy`): it owns the microphone.
pub type Busy = Arc<dyn Fn() -> bool + Send + Sync>;

const ST_OFF: u8 = 0;
const ST_STARTING: u8 = 1;
const ST_LISTENING: u8 = 2;
const ST_PAUSED: u8 = 3;
const ST_NOMIC: u8 = 4;
const ST_ERROR: u8 = 5;
/// Another Nova on this PC is the listening one.
const ST_OTHER: u8 = 6;
/// On, the files there, but no Google AI key saved: nothing listens until one is.
const ST_NOKEY: u8 = 7;

fn state_word(s: u8) -> &'static str {
    match s {
        ST_STARTING => "starting",
        ST_LISTENING => "listening",
        ST_PAUSED => "paused",
        ST_NOMIC => "nomic",
        ST_ERROR => "error",
        ST_OTHER => "other",
        ST_NOKEY => "nokey",
        _ => "off",
    }
}

/// What Settings > Nova AI shows of the wake word.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WakeInfo {
    /// The switch as it counts (`NovaWake::is_on`: on until the user chose).
    pub on: bool,
    /// The three model files are there.
    pub installed: bool,
    /// The ones that are not, by file name.
    pub missing: Vec<&'static str>,
    /// `off`, `nomodel` (on, files missing), `nokey` (on, files there, no Google AI key saved), `starting`, `listening`, `paused` (a talk, the
    /// page's hold, the quiet time after a wake), `nomic`, `error` (the models did not load),
    /// `other` (another Nova on this PC is the listening one).
    pub state: &'static str,
    /// Wakes since Nova started.
    pub wakes: u32,
    /// The 80 ms pieces scored since Nova started (a count; the tests wait on it).
    pub chunks: u64,
    /// The model files' download.
    pub fetch: FetchInfo,
}

/// The model files' download, as Settings > Nova AI shows it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct FetchInfo {
    /// A download runs.
    pub running: bool,
    /// Its bytes so far, and the total of the files it fetches.
    pub done: u64,
    pub total: u64,
    /// Why the last one failed (its reason word), until the next one starts.
    pub failed: Option<&'static str>,
}

/// The download the commands share with its thread.
#[derive(Default)]
struct FetchState {
    running: bool,
    /// Set to stop the running one.
    cancel: Option<Arc<AtomicBool>>,
    done: u64,
    total: u64,
    failed: Option<Reason>,
}

/// A wake brings Nova's window to the front before the page hears of it.
pub type Front = Box<dyn Fn() + Send + Sync>;

/// The microphone after a wake, for the talk the wake starts.
#[derive(Default)]
struct Tail {
    /// When the phrase was heard, until a talk claims it (`Wake::claim`).
    woke: Option<Instant>,
    /// Which wake this is (a late claim of an older one changes nothing).
    turn: u64,
    /// The listener still takes what is said.
    capturing: bool,
    /// A talk claimed it (`nova_start` came).
    claimed: bool,
    /// The talk's own microphone is open: it wants what there is.
    want: bool,
    /// The talk did not start after all.
    release: bool,
    /// What was said since the phrase (16 kHz), the last `TAIL_MAX` of it.
    samples: VecDeque<i16>,
}

/// What the listener thread and the commands share.
struct Shared {
    /// The page says not now (Claude's dictation records, Nova AI is off, the tour).
    hold: AtomicBool,
    state: AtomicU8,
    wakes: AtomicU32,
    /// The 80 ms pieces scored.
    chunks: AtomicU64,
    /// The listener's thread runs.
    alive: AtomicBool,
    sink: Mutex<Option<Sink>>,
    front: Mutex<Option<Front>>,
    /// The listener's thread, to wake it at once (never held while it is joined).
    waker: Mutex<Option<std::thread::Thread>>,
    tail: Mutex<Tail>,
    tail_cv: Condvar,
    /// Sandbox mode's audio (`nova_wake_feed`).
    feed: Arc<Mutex<VecDeque<f32>>>,
    /// The model files' download (at most one).
    fetch: Mutex<FetchState>,
    /// The download of Nova's start was looked at (once per run).
    start_tried: AtomicBool,
    /// Nova is closing: no download starts.
    closed: AtomicBool,
}

impl Shared {
    /// The listener's state; a change is told to the page. True when it changed.
    fn set_state(&self, s: u8) -> bool {
        let changed = self.state.swap(s, Ordering::AcqRel) != s;
        if changed {
            self.tell(WakeEvent::State { s: state_word(s) });
        }
        changed
    }

    /// Tells the page; a page that is gone is forgotten. True when it was told.
    fn tell(&self, e: WakeEvent) -> bool {
        let mut sink = lock(&self.sink);
        let told = sink.as_mut().is_some_and(|s| s(e));
        if !told {
            *sink = None;
        }
        told
    }

    /// Wakes the thread so it looks at once (a hold, a stop, a hand-over).
    fn nudge(&self) {
        if let Some(t) = lock(&self.waker).as_ref() {
            t.unpark();
        }
    }

    /// A wake: counted, the window brought to the front, the page told, logged (the score
    /// rounded).
    fn fire(&self, score: f32) {
        let wakes = self.wakes.fetch_add(1, Ordering::AcqRel) + 1;
        if let Some(front) = lock(&self.front).as_ref() {
            front();
        }
        let told = self.tell(WakeEvent::Wake);
        tracing::info!(area = "nova", score = round2(score), wakes, told, "nova wake");
    }

    /// A wake at `now`: what is said from here on is kept for the talk; `rest` came with the
    /// waking chunk.
    fn tail_begin(&self, now: Instant, rest: impl Iterator<Item = f32>) {
        let mut t = lock(&self.tail);
        t.woke = Some(now);
        t.turn += 1;
        (t.capturing, t.claimed, t.want, t.release) = (true, false, false, false);
        t.samples.clear();
        t.samples.extend(rest.map(|s| s as i16));
    }

    /// The listener's step after a wake: `heard` joins what is kept. False once the capture is
    /// over: the talk took it, nobody claimed it in `TAIL_UNCLAIMED`, the talk did not start,
    /// or the page holds.
    fn tail_feed(&self, heard: &[f32], now: Instant, hold: bool) -> bool {
        let mut t = lock(&self.tail);
        if !t.capturing {
            return false;
        }
        let age = t.woke.map_or(Duration::ZERO, |w| now.saturating_duration_since(w));
        if t.release || hold || (!t.claimed && age >= TAIL_UNCLAIMED) || age >= TAIL_CLAIMED {
            t.capturing = false;
            t.samples.clear();
            self.tail_cv.notify_all();
            return false;
        }
        t.samples.extend(heard.iter().map(|s| *s as i16));
        let over = t.samples.len().saturating_sub(TAIL_MAX);
        t.samples.drain(..over);
        if t.want {
            t.capturing = false;
            self.tail_cv.notify_all();
            return false;
        }
        true
    }

    /// The capture is over and nothing of it is kept (the listener stops, the device is gone).
    fn tail_end(&self) {
        let mut t = lock(&self.tail);
        if t.capturing {
            t.capturing = false;
            t.samples.clear();
        }
        self.tail_cv.notify_all();
    }
}

/// A talk that starts right after a wake (`Wake::claim`): it is that wake's talk, and it gets
/// what was said since the phrase. Dropped untaken (the talk did not start), the listener lets
/// go of the microphone and of what it kept.
pub struct Claim {
    shared: Arc<Shared>,
    turn: u64,
    woke: Instant,
    taken: bool,
}

impl Claim {
    /// What was said since the phrase (16 kHz mono), up to now. Call it when the talk's own
    /// microphone brings its first frame (a device that opens can take half a second to bring
    /// sound): the listener gives its last samples and closes its own.
    pub fn take(mut self) -> Vec<i16> {
        self.taken = true;
        let sh = &self.shared;
        let mut t = lock(&sh.tail);
        if t.turn != self.turn {
            return Vec::new();
        }
        if t.capturing {
            t.want = true;
            sh.nudge();
            let end = Instant::now() + TAKE_WAIT;
            while t.capturing {
                let left = end.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    // the listener did not answer: it lets go on its next step
                    t.release = true;
                    break;
                }
                t = sh.tail_cv.wait_timeout(t, left).unwrap_or_else(|p| p.into_inner()).0;
            }
        }
        let samples: Vec<i16> = t.samples.drain(..).collect();
        drop(t);
        tracing::info!(
            area = "nova",
            since_wake_ms = self.woke.elapsed().as_millis() as u64,
            handed_ms = (samples.len() * 1000 / MIC_RATE as usize) as u64,
            "nova wake handed over"
        );
        samples
    }
}

impl Drop for Claim {
    fn drop(&mut self) {
        if self.taken {
            return;
        }
        let mut t = lock(&self.shared.tail);
        if t.turn == self.turn {
            t.release = true;
            t.samples.clear();
        }
        drop(t);
        self.shared.nudge();
    }
}

struct Running {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

/// The app's wake word listener: at most one thread, only while the switch is on.
pub struct Wake {
    shared: Arc<Shared>,
    run: Mutex<Option<Running>>,
}

impl Default for Wake {
    fn default() -> Self {
        Wake {
            shared: Arc::new(Shared {
                hold: AtomicBool::new(false),
                state: AtomicU8::new(ST_OFF),
                wakes: AtomicU32::new(0),
                chunks: AtomicU64::new(0),
                alive: AtomicBool::new(false),
                sink: Mutex::new(None),
                front: Mutex::new(None),
                waker: Mutex::new(None),
                tail: Mutex::new(Tail::default()),
                tail_cv: Condvar::new(),
                feed: Arc::new(Mutex::new(VecDeque::new())),
                fetch: Mutex::new(FetchState::default()),
                start_tried: AtomicBool::new(false),
                closed: AtomicBool::new(false),
            }),
            run: Mutex::new(None),
        }
    }
}

/// The files Nova would load: sandbox mode with `NOVA_E2E_WAKE=1` needs none, unless the tests
/// gave a folder for the fake download (`NOVA_E2E_WAKE_SRC`): then they are fetched first.
fn missing_now() -> Vec<&'static str> {
    if e2e::fake_wake() && !e2e::wake_src_set() { Vec::new() } else { missing_in(&dir()) }
}

/// The one listening Nova on this PC: a named mutex, held by the listener's thread for as long
/// as it runs. Windows hands it on when the thread lets go, and when its process dies.
struct Lease(windows::Win32::Foundation::HANDLE);

impl Lease {
    /// `Ok(Some)`: this thread holds it now. `Ok(None)`: another Nova (or thread) does. An
    /// error: Windows gave no mutex at all.
    fn take(name: &str) -> Result<Option<Lease>, String> {
        use windows::Win32::Foundation::{CloseHandle, E_ACCESSDENIED, WAIT_ABANDONED, WAIT_OBJECT_0};
        use windows::Win32::System::Threading::{CreateMutexW, WaitForSingleObject};
        let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
        // SAFETY: `wide` is a NUL-terminated UTF-16 string that outlives the call.
        let h = match unsafe { CreateMutexW(None, false, windows::core::PCWSTR(wide.as_ptr())) } {
            Ok(h) => h,
            // made by a Nova with other rights (one of the two runs as administrator): it listens
            Err(e) if e.code() == E_ACCESSDENIED => return Ok(None),
            Err(e) => return Err(format!("EWAKE: no mutex ({:#x})", e.code().0)),
        };
        // SAFETY: `h` is the valid handle just made; a zero wait never blocks.
        let got = unsafe { WaitForSingleObject(h, 0) };
        if got == WAIT_OBJECT_0 || got == WAIT_ABANDONED {
            return Ok(Some(Lease(h)));
        }
        // SAFETY: `h` is ours and used nowhere else.
        let _ = unsafe { CloseHandle(h) };
        Ok(None)
    }
}

impl Drop for Lease {
    fn drop(&mut self) {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::ReleaseMutex;
        // SAFETY: the handle is ours, and the thread that took the mutex is the one dropping it
        // (a `Lease` never leaves its thread: `HANDLE` is not `Send`).
        unsafe {
            let _ = ReleaseMutex(self.0);
            let _ = CloseHandle(self.0);
        }
    }
}

/// Waits until this Nova is the listening one. `None` when `stop` came first; `Some(None)`
/// when Windows gave no mutex (the listener then runs without one).
fn lease(shared: &Shared, stop: &AtomicBool, name: &str) -> Option<Option<Lease>> {
    let mut waited = false;
    loop {
        if stop.load(Ordering::Acquire) {
            return None;
        }
        match Lease::take(name) {
            Ok(Some(l)) => {
                if waited {
                    tracing::info!(area = "nova", "nova wake takes over: the other Nova stopped listening");
                }
                return Some(Some(l));
            }
            Ok(None) => {
                if shared.set_state(ST_OTHER) {
                    tracing::info!(area = "nova", "nova wake waits: another Nova listens");
                }
                waited = true;
                std::thread::park_timeout(LEASE_RETRY);
            }
            Err(e) => {
                tracing::warn!(area = "nova", reason = e.as_str(), "nova wake listens without its mutex");
                return Some(None);
            }
        }
    }
}

/// Runs the listener thread's body. A panic in it (the models, the device) ends the listener
/// with `error`, never Nova; either way nothing is kept and the thread counts as gone.
fn guarded(shared: &Shared, body: impl FnOnce()) {
    if std::panic::catch_unwind(AssertUnwindSafe(body)).is_err() {
        shared.set_state(ST_ERROR);
        tracing::error!(area = "nova", "nova wake listener panicked");
    }
    shared.tail_end();
    shared.alive.store(false, Ordering::Release);
}

/// The listener thread's whole life: the mutex, the models, the loop.
fn thread_body(shared: &Shared, stop: &AtomicBool, busy: &(dyn Fn() -> bool + Send + Sync), cfg: Cfg) {
    let sandbox = e2e::active();
    // sandbox mode runs many Novas side by side: each hears only its own feed
    let _lease = if sandbox {
        None
    } else {
        match lease(shared, stop, LEASE_NAME) {
            Some(l) => l,
            None => return,
        }
    };
    shared.set_state(ST_STARTING);
    let mut ears: Box<dyn Ears> = if sandbox {
        Box::new(FeedEars { feed: shared.feed.clone() })
    } else {
        Box::new(MicEars::new(crate::nova::prefs_get().mic))
    };
    let t = Instant::now();
    let scorer: Result<Box<dyn Scorer>, String> = if e2e::fake_wake() {
        Ok(Box::new(LevelScorer))
    } else {
        Pipeline::load(&dir()).map(|p| Box::new(p) as Box<dyn Scorer>)
    };
    match scorer {
        Ok(mut scorer) => {
            tracing::info!(
                area = "nova",
                ms = t.elapsed().as_millis() as u64,
                threshold = round2(cfg.threshold),
                patience = cfg.patience,
                "nova wake models loaded"
            );
            listen(shared, stop, busy, cfg, ears.as_mut(), scorer.as_mut());
        }
        Err(e) => {
            shared.set_state(ST_ERROR);
            tracing::warn!(area = "nova", reason = e.as_str(), "nova wake models did not load");
        }
    }
}

impl Wake {
    /// The page's channel for wakes (a new one replaces the old).
    pub fn watch(&self, sink: Sink) {
        *lock(&self.shared.sink) = Some(sink);
    }

    /// What brings Nova's window to the front on a wake (before the page hears of it).
    pub fn on_wake(&self, front: Front) {
        *lock(&self.shared.front) = Some(front);
    }

    /// The page says not now (true) or go on (false). Answers whether that changed anything.
    /// Never waits for the listener (the page's hold comes on Nova's main thread).
    pub fn hold(&self, on: bool) -> bool {
        let changed = self.shared.hold.swap(on, Ordering::AcqRel) != on;
        if changed {
            self.shared.nudge();
        }
        changed
    }

    /// A talk starts: when the phrase was heard a moment ago (`CLAIM_WAIT`) and no talk took
    /// that wake yet, it is the wake's talk.
    pub fn claim(&self) -> Option<Claim> {
        let mut t = lock(&self.shared.tail);
        let woke = t.woke.take()?;
        if woke.elapsed() > CLAIM_WAIT {
            return None;
        }
        t.claimed = true;
        Some(Claim { shared: self.shared.clone(), turn: t.turn, woke, taken: false })
    }

    /// The switch, the files and the listener's state.
    pub fn info(&self) -> WakeInfo {
        let s = settings::load();
        let on = s.nova_wake.is_on();
        let missing = missing_now();
        let installed = missing.is_empty();
        let running = self.shared.alive.load(Ordering::Acquire);
        let st = self.shared.state.load(Ordering::Acquire);
        let state = if !on {
            "off"
        } else if !installed {
            "nomodel"
        } else if s.nova_keys.is_empty() {
            "nokey"
        } else if running || st == ST_ERROR {
            state_word(st)
        } else {
            "off"
        };
        WakeInfo {
            on,
            installed,
            missing,
            state,
            wakes: self.shared.wakes.load(Ordering::Acquire),
            chunks: self.shared.chunks.load(Ordering::Acquire),
            fetch: self.fetch_info(),
        }
    }

    fn fetch_info(&self) -> FetchInfo {
        let f = lock(&self.shared.fetch);
        FetchInfo { running: f.running, done: f.done, total: f.total, failed: f.failed.map(Reason::word) }
    }

    /// Saves the switch as the user's choice (it stays so across restarts). Turned on without
    /// the model files, it downloads them (`fetch`); turned off, a running download stops.
    pub fn set(self: &Arc<Self>, on: bool, busy: Busy) -> Result<WakeInfo, String> {
        settings::update(|s| {
            s.nova_wake.on = on;
            s.nova_wake.chosen = true;
            Ok(())
        })?;
        if !on {
            self.fetch_cancel();
        }
        let i = self.apply(busy.clone(), false);
        if on && !i.installed {
            return Ok(self.fetch(busy));
        }
        Ok(i)
    }

    /// Downloads the missing model files (the switch on, Try again, Nova AI's `nova_settings`),
    /// then starts the listener as the switch says. One download at a time: a second request
    /// joins the running one. Nothing happens while the switch is off, when nothing is missing
    /// or when Nova is closing. Sandbox mode never touches the network (`CopySource`).
    pub fn fetch(self: &Arc<Self>, busy: Busy) -> WakeInfo {
        if self.shared.closed.load(Ordering::Acquire) || !settings::load().nova_wake.is_on() || missing_now().is_empty() {
            return self.info();
        }
        let (pins, source): (Vec<Pin>, Box<dyn Source>) = if e2e::active() {
            let from = e2e::wake_src();
            let pins = from.as_deref().map(pins_in).unwrap_or_else(pins);
            (pins, Box::new(CopySource { from, slow: e2e::wake_slow() }))
        } else {
            (pins(), Box::new(HttpSource { policy: crate::update::Policy::real() }))
        };
        let me = self.clone();
        if !self.fetch_in(dir(), pins, source, Box::new(move |ok| if ok { me.apply(busy, false); })) {
            tracing::info!(area = "nova", "nova wake fetch joins the running one");
        }
        self.info()
    }

    /// Nova's start: with the switch on and a file missing, the download starts by itself a
    /// moment later (`START_DELAY`, so the start never waits on it), once per run; a failure
    /// waits for Try again or the next start.
    pub fn fetch_at_start(self: &Arc<Self>, busy: Busy) {
        if self.shared.start_tried.swap(true, Ordering::AcqRel) {
            return;
        }
        if !settings::load().nova_wake.is_on() || missing_now().is_empty() {
            return;
        }
        let me = self.clone();
        let delay = if e2e::active() { Duration::ZERO } else { START_DELAY };
        let spawned = std::thread::Builder::new().name("nova-wake-start".into()).spawn(move || {
            std::thread::sleep(delay);
            tracing::info!(area = "nova", "nova wake fetch at start");
            me.fetch(busy);
        });
        if spawned.is_err() {
            tracing::warn!(area = "nova", "nova wake fetch at start did not start");
        }
    }

    /// Stops a running download. True when one ran.
    pub fn fetch_cancel(&self) -> bool {
        let f = lock(&self.shared.fetch);
        let Some(c) = f.cancel.as_ref() else { return false };
        c.store(true, Ordering::Release);
        drop(f);
        tracing::info!(area = "nova", "nova wake fetch cancelled");
        true
    }

    /// Starts a download of the files of `pins` missing in `dir` on its own thread; `then` gets
    /// whether all came. False when one runs already (this one joins it) or no thread started.
    fn fetch_in(&self, dir: PathBuf, pins: Vec<Pin>, source: Box<dyn Source>, then: Box<dyn FnOnce(bool) + Send>) -> bool {
        let cancel = Arc::new(AtomicBool::new(false));
        let missing = missing_in(&dir);
        let todo: Vec<&Pin> = pins.iter().filter(|p| missing.contains(&p.name)).collect();
        let (files, total) = (todo.len(), todo.iter().map(|p| p.size).sum::<u64>());
        {
            let mut f = lock(&self.shared.fetch);
            if f.running {
                return false;
            }
            *f = FetchState { running: true, cancel: Some(cancel.clone()), done: 0, total, failed: None };
        }
        tracing::info!(area = "nova", files, bytes = total, "nova wake fetch");
        let shared = self.shared.clone();
        let spawned = std::thread::Builder::new().name("nova-wake-fetch".into()).spawn(move || {
            let t = Instant::now();
            let mut told: Option<Instant> = None;
            let r = std::panic::catch_unwind(AssertUnwindSafe(|| {
                fetch_into(&dir, &pins, &*source, &cancel, &mut |file, done, total| {
                    lock(&shared.fetch).done = done;
                    // the page hears at most every PROGRESS_EVERY, and the end
                    let now = Instant::now();
                    if done >= total || told.is_none_or(|w| now.duration_since(w) >= PROGRESS_EVERY) {
                        told = Some(now);
                        shared.tell(WakeEvent::Fetch { file, done, total });
                    }
                })
            }))
            .unwrap_or(Err((Reason::Disk, None)));
            // the log first, so a test that sees the end finds its line
            let ms = t.elapsed().as_millis() as u64;
            match r {
                Ok(bytes) => tracing::info!(area = "nova", bytes, ms, "nova wake fetch done"),
                Err((Reason::Cancelled, file)) => tracing::info!(area = "nova", file = file.unwrap_or("-"), ms, "nova wake fetch stopped"),
                Err((reason, file)) => {
                    tracing::warn!(area = "nova", reason = reason.word(), file = file.unwrap_or("-"), ms, "nova wake fetch failed")
                }
            }
            {
                let mut f = lock(&shared.fetch);
                f.running = false;
                f.cancel = None;
                f.failed = match r {
                    Err((reason, _)) if reason != Reason::Cancelled => Some(reason),
                    _ => None,
                };
            }
            then(r.is_ok());
            shared.tell(match r {
                Ok(_) => WakeEvent::FetchOk,
                Err((reason, _)) => WakeEvent::FetchFailed { reason: reason.word() },
            });
        });
        if spawned.is_err() {
            let mut f = lock(&self.shared.fetch);
            (f.running, f.cancel, f.failed) = (false, None, Some(Reason::Disk));
            tracing::warn!(area = "nova", "nova wake fetch thread did not start");
            return false;
        }
        true
    }

    /// Ends the running listener and waits for it (the caller holds `run`).
    fn end(&self, run: &mut Option<Running>) {
        if let Some(r) = run.take() {
            r.stop.store(true, Ordering::Release);
            r.thread.thread().unpark();
            let _ = r.thread.join();
        }
        *lock(&self.shared.waker) = None;
    }

    /// Starts or stops the listener by the settings file (the switch, a Google AI key saved) and
    /// the model files; `restart` starts a running one again (the microphone changed). Called
    /// again when a key is added or removed.
    pub fn apply(&self, busy: Busy, restart: bool) -> WakeInfo {
        let s = settings::load();
        let w = clean(s.nova_wake);
        let installed = missing_now().is_empty();
        let keyless = s.nova_keys.is_empty();
        let want = wants(&w, installed, keyless);
        let mut run = lock(&self.run);
        let alive = run.as_ref().is_some_and(|r| !r.thread.is_finished());
        if alive && want && !restart {
            drop(run);
            return self.info();
        }
        self.end(&mut run);
        if want {
            self.shared.set_state(ST_STARTING);
            self.shared.alive.store(true, Ordering::Release);
            let stop = Arc::new(AtomicBool::new(false));
            let (shared, flag, cfg) = (self.shared.clone(), stop.clone(), Cfg::of(&w));
            let spawned = std::thread::Builder::new()
                .name("nova-wake".into())
                .spawn(move || guarded(&shared, || thread_body(&shared, &flag, &*busy, cfg)));
            match spawned {
                Ok(thread) => {
                    *lock(&self.shared.waker) = Some(thread.thread().clone());
                    *run = Some(Running { stop, thread });
                }
                Err(e) => {
                    self.shared.alive.store(false, Ordering::Release);
                    self.shared.set_state(ST_ERROR);
                    tracing::warn!(area = "nova", reason = e.to_string().as_str(), "nova wake thread did not start");
                }
            }
        } else {
            self.shared.set_state(if w.is_on() && installed && keyless { ST_NOKEY } else { ST_OFF });
        }
        drop(run);
        self.info()
    }

    /// Nova is closing: the listener ends, and so does a download.
    pub fn stop(&self) {
        self.shared.closed.store(true, Ordering::Release);
        self.fetch_cancel();
        self.end(&mut lock(&self.run));
        self.shared.set_state(ST_OFF);
    }

    /// Sandbox mode only: `ms` of a tone at `level` (0 to 1) for the listener's ears.
    pub fn feed(&self, ms: u32, level: f32) -> Result<(), String> {
        if !e2e::active() {
            return Err("EPERM: only in sandbox mode".into());
        }
        let n = (MIC_RATE as usize * ms.min(10_000) as usize) / 1000;
        let amp = level.clamp(0.0, 1.0) * 32767.0;
        let mut q = lock(&self.shared.feed);
        // a square wave: its peak is the level in every chunk
        q.extend((0..n).map(|i| if (i / 18) % 2 == 0 { amp } else { -amp }));
        drop(q);
        self.shared.nudge();
        Ok(())
    }
}

/// The listener's loop: opens the microphone while it may listen, scores what it hears, fires
/// on a wake and keeps what is said after it for the talk (`Tail`), and closes the microphone
/// while something blocks it. Ends when `stop` is set or the models fail; answers what it did.
fn listen(
    shared: &Shared,
    stop: &AtomicBool,
    busy: &(dyn Fn() -> bool + Send + Sync),
    cfg: Cfg,
    ears: &mut dyn Ears,
    scorer: &mut dyn Scorer,
) -> Stats {
    let mut core = Core::new(cfg);
    let mut open = false;
    // after a wake: the microphone stays open, unscored, for the talk the wake starts
    let mut tail = false;
    let mut retry_at: Option<Instant> = None;
    let mut buf: Vec<f32> = Vec::with_capacity(MIC_RATE as usize);
    let mut logged = Stats::default();
    let mut lost_logged = 0u64;
    // the counts since the last such line: chunks, the highest score, the models' time per
    // chunk, and the samples lost to overruns (a count)
    let mut report = |core: &mut Core, lost_now: u64, stopped: bool| {
        let s = core.stats;
        let chunks = s.chunks - logged.chunks;
        let chunk_us = if chunks == 0 { 0 } else { ((s.spent - logged.spent).as_micros() / u128::from(chunks)) as u64 };
        let (wakes, peak, lost) = (s.wakes, round2(s.peak), lost_now - lost_logged);
        if stopped {
            tracing::info!(area = "nova", chunks, wakes, peak, chunk_us, lost, "nova wake stopped");
        } else {
            tracing::info!(area = "nova", chunks, wakes, peak, chunk_us, lost, "nova wake paused");
        }
        core.stats.peak = 0.0;
        logged = core.stats;
        lost_logged = lost_now;
    };
    while !stop.load(Ordering::Acquire) {
        let now = Instant::now();
        let hold = shared.hold.load(Ordering::Acquire);
        if tail {
            std::thread::park_timeout(TAIL_POLL);
            buf.clear();
            let read = ears.read(&mut buf);
            if read.is_ok() && shared.tail_feed(&buf, Instant::now(), hold) {
                continue;
            }
            shared.tail_end();
            ears.close();
            (open, tail) = (false, false);
            if let Err(e) = read {
                retry_at = Some(Instant::now() + RETRY);
                tracing::warn!(area = "nova", reason = e.as_str(), "nova wake lost the microphone");
            }
            continue;
        }
        let blocked = hold || busy();
        let may = core.may_listen(now, blocked);
        let want = may && retry_at.is_none_or(|t| now >= t);
        if want && !open {
            match ears.open() {
                Ok(()) => {
                    open = true;
                    retry_at = None;
                    core.fresh(scorer);
                    if shared.set_state(ST_LISTENING) {
                        tracing::info!(area = "nova", "nova wake listening");
                    }
                }
                Err(e) => {
                    retry_at = Some(now + RETRY);
                    if shared.set_state(ST_NOMIC) {
                        tracing::warn!(area = "nova", reason = e.as_str(), "nova wake has no microphone");
                    }
                }
            }
        } else if !may && open {
            ears.close();
            open = false;
            shared.set_state(ST_PAUSED);
            report(&mut core, ears.lost_samples(), false);
        } else if !may {
            shared.set_state(ST_PAUSED);
        }
        if !open {
            std::thread::park_timeout(IDLE_POLL);
            continue;
        }
        std::thread::park_timeout(POLL);
        buf.clear();
        if let Err(e) = ears.read(&mut buf) {
            ears.close();
            open = false;
            if e.starts_with("ESTALL") {
                // the device is there and brings nothing: opened again at once
                tracing::warn!(area = "nova", "nova wake microphone brings nothing, opening it again");
            } else {
                retry_at = Some(Instant::now() + RETRY);
                shared.set_state(ST_NOMIC);
                tracing::warn!(area = "nova", reason = e.as_str(), "nova wake lost the microphone");
            }
            continue;
        }
        let before = core.stats.chunks;
        let heard = core.hear(&buf, scorer, Instant::now());
        shared.chunks.fetch_add(core.stats.chunks - before, Ordering::AcqRel);
        match heard {
            Ok(Some(score)) => {
                // the microphone stays open for the moment the page takes to start the talk:
                // what is said right after the phrase goes to that talk
                shared.tail_begin(Instant::now(), core.rest());
                tail = true;
                shared.fire(score);
                shared.set_state(ST_PAUSED);
                core.keep_sound(score);
                report(&mut core, ears.lost_samples(), false);
            }
            Ok(None) => {}
            Err(e) => {
                shared.set_state(ST_ERROR);
                tracing::warn!(area = "nova", reason = e.as_str(), "nova wake models failed");
                break;
            }
        }
    }
    shared.tail_end();
    if open {
        ears.close();
    }
    if shared.state.load(Ordering::Acquire) != ST_ERROR {
        shared.set_state(ST_OFF);
    }
    report(&mut core, ears.lost_samples(), true);
    core.stats
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(threshold: f32, patience: u8, refractory_ms: u64) -> Cfg {
        Cfg { threshold, patience, refractory: Duration::from_millis(refractory_ms), keep_sound: false }
    }

    /// Scores from a script, one per chunk (0 once it ran out); counts its resets.
    struct Script {
        scores: VecDeque<f32>,
        resets: u32,
        seen: u32,
    }

    impl Script {
        fn new(scores: &[f32]) -> Script {
            Script { scores: scores.iter().copied().collect(), resets: 0, seen: 0 }
        }
    }

    impl Scorer for Script {
        fn score(&mut self, chunk: &[f32]) -> Result<f32, String> {
            assert_eq!(chunk.len(), CHUNK);
            self.seen += 1;
            Ok(self.scores.pop_front().unwrap_or(0.0))
        }
        fn reset(&mut self) {
            self.resets += 1;
        }
    }

    #[test]
    fn it_listens_when_on_with_the_files_and_a_key() {
        let fresh = NovaWake::default();
        assert!(wants(&fresh, true, false), "on until the user chooses");
        assert!(!wants(&fresh, false, false), "no model files: nothing listens");
        assert!(!wants(&fresh, true, true), "no key: nothing listens");
        // the old default saved before the user could choose: on
        assert!(wants(&NovaWake { on: false, ..NovaWake::default() }, true, false));
        // an off the user chose stays off; an on they chose is on
        assert!(!wants(&NovaWake { on: false, chosen: true, ..NovaWake::default() }, true, false));
        assert!(wants(&NovaWake { on: true, chosen: true, ..NovaWake::default() }, true, false));
    }

    #[test]
    fn settings_stay_within_their_limits() {
        let d = NovaWake::default();
        assert!(d.is_on() && !d.chosen, "on until the user chooses");
        assert_eq!((d.threshold, d.patience, d.refractory_ms), (50, 3, 2000));
        assert_eq!(clean(d.clone()), d);
        let wild = clean(NovaWake { on: true, chosen: true, threshold: 0, patience: 0, refractory_ms: 0, keep_sound: false });
        assert_eq!((wild.threshold, wild.patience, wild.refractory_ms), (5, 1, 500));
        let wild = clean(NovaWake { on: true, chosen: true, threshold: 255, patience: 200, refractory_ms: u32::MAX, keep_sound: true });
        assert_eq!((wild.threshold, wild.patience, wild.refractory_ms), (99, 10, 10_000));
        let c = Cfg::of(&d);
        assert_eq!(c, cfg(0.5, 3, 2000));
    }

    #[test]
    fn the_folder_check_names_each_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(missing_in(&dir.path().join("nowhere")), FILES.to_vec());
        assert_eq!(missing_in(dir.path()), FILES.to_vec());
        std::fs::write(dir.path().join(MEL_FILE), b"x").unwrap();
        std::fs::write(dir.path().join(EMB_FILE), b"x").unwrap();
        assert_eq!(missing_in(dir.path()), vec![WORD_FILE]);
        // an empty file is not a model, and a folder of that name is not a file
        std::fs::write(dir.path().join(WORD_FILE), b"").unwrap();
        assert_eq!(missing_in(dir.path()), vec![WORD_FILE]);
        std::fs::remove_file(dir.path().join(WORD_FILE)).unwrap();
        std::fs::create_dir(dir.path().join(WORD_FILE)).unwrap();
        assert_eq!(missing_in(dir.path()), vec![WORD_FILE]);
        std::fs::remove_dir(dir.path().join(WORD_FILE)).unwrap();
        std::fs::write(dir.path().join(WORD_FILE), b"x").unwrap();
        assert!(missing_in(dir.path()).is_empty());
    }

    // ---- the download: no test here reaches the network -----------------------------------------

    fn sha_hex(bytes: &[u8]) -> String {
        use sha2::{Digest, Sha256};
        Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
    }

    /// A pin for `bytes` under `name` (an address no test ever asks for).
    fn pin_for(name: &'static str, bytes: &[u8]) -> Pin {
        Pin { name, url: format!("https://github.com/test/{name}"), size: bytes.len() as u64, sha256: sha_hex(bytes) }
    }

    /// A download from memory: what each file brings, how often it was asked, and a gate that
    /// holds it until opened (or cancelled).
    struct Mem {
        bytes: std::collections::HashMap<&'static str, Vec<u8>>,
        calls: Arc<AtomicU32>,
        gate: Arc<(Mutex<bool>, Condvar)>,
    }

    impl Mem {
        fn new(files: &[(&'static str, &[u8])]) -> Mem {
            Mem {
                bytes: files.iter().map(|(n, b)| (*n, b.to_vec())).collect(),
                calls: Arc::default(),
                gate: Arc::new((Mutex::new(true), Condvar::new())),
            }
        }
        fn shut(self) -> Mem {
            *lock(&self.gate.0) = false;
            self
        }
    }

    fn open_gate(gate: &(Mutex<bool>, Condvar)) {
        *lock(&gate.0) = true;
        gate.1.notify_all();
    }

    impl Source for Mem {
        fn get(&self, pin: &Pin, part: &Path, cancel: &AtomicBool, got: &mut dyn FnMut(u64)) -> Result<(), Reason> {
            self.calls.fetch_add(1, Ordering::AcqRel);
            let mut open = lock(&self.gate.0);
            while !*open {
                if cancel.load(Ordering::Acquire) {
                    return Err(Reason::Cancelled);
                }
                open = self.gate.1.wait_timeout(open, Duration::from_millis(10)).unwrap().0;
            }
            drop(open);
            let b = self.bytes.get(pin.name).ok_or(Reason::Offline)?;
            std::fs::write(part, b).map_err(|_| Reason::Disk)?;
            got(b.len() as u64);
            Ok(())
        }
    }

    const MEL: &[u8] = b"mel model bytes";
    const EMBB: &[u8] = b"embedding model bytes";
    const WORD: &[u8] = b"hey nova model";

    fn test_pins() -> Vec<Pin> {
        vec![pin_for(MEL_FILE, MEL), pin_for(EMB_FILE, EMBB), pin_for(WORD_FILE, WORD)]
    }

    fn no_parts(dir: &Path) -> bool {
        std::fs::read_dir(dir).map(|r| r.flatten().all(|e| !e.file_name().to_string_lossy().ends_with(".part"))).unwrap_or(true)
    }

    #[test]
    fn the_pins_are_the_three_files_from_github_over_https() {
        let p = pins();
        assert_eq!(p.iter().map(|p| p.name).collect::<Vec<_>>(), FILES.to_vec());
        for pin in &p {
            assert!(crate::update::host_allowed(&pin.url, &crate::update::Policy::real()), "{}", pin.name);
            assert!(pin.url.ends_with(&format!("/{}", pin.name)), "{}", pin.url);
            assert!(pin.sha256.len() == 64 && pin.sha256.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        }
        assert!(p[0].url.starts_with("https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/"));
        assert!(p[2].url.starts_with("https://github.com/blakazulu/nova/releases/download/wake-model-v1/"));
        // about 3.3 MB in all, as the row says
        assert_eq!(p.iter().map(|p| p.size).sum::<u64>(), 3_273_939);
    }

    #[test]
    fn the_download_puts_every_missing_file_in_place_and_says_how_far_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let wake = dir.path().join("wake");
        let src = Mem::new(&[(MEL_FILE, MEL), (EMB_FILE, EMBB), (WORD_FILE, WORD)]);
        let mut seen = Vec::new();
        let got = fetch_into(&wake, &test_pins(), &src, &AtomicBool::new(false), &mut |f, d, t| seen.push((f, d, t)));
        let total = (MEL.len() + EMBB.len() + WORD.len()) as u64;
        assert_eq!(got, Ok(total));
        assert!(missing_in(&wake).is_empty());
        assert_eq!(std::fs::read(wake.join(WORD_FILE)).unwrap(), WORD);
        assert!(no_parts(&wake));
        assert_eq!(seen.last(), Some(&(WORD_FILE, total, total)));
        assert!(seen.windows(2).all(|w| w[0].1 <= w[1].1), "never goes back");
    }

    #[test]
    fn files_already_there_are_never_fetched_again() {
        let dir = tempfile::tempdir().unwrap();
        // the user's own classifier under the word's name: kept as it is, though it is not the pinned one
        std::fs::write(dir.path().join(WORD_FILE), b"my own classifier").unwrap();
        std::fs::write(dir.path().join(MEL_FILE), MEL).unwrap();
        std::fs::write(dir.path().join(EMB_FILE), EMBB).unwrap();
        let src = Mem::new(&[]);
        assert_eq!(fetch_into(dir.path(), &test_pins(), &src, &AtomicBool::new(false), &mut |_, _, _| {}), Ok(0));
        assert_eq!(src.calls.load(Ordering::Acquire), 0);
        assert_eq!(std::fs::read(dir.path().join(WORD_FILE)).unwrap(), b"my own classifier");
        // one missing: only that one
        std::fs::remove_file(dir.path().join(EMB_FILE)).unwrap();
        let src = Mem::new(&[(EMB_FILE, EMBB)]);
        assert_eq!(fetch_into(dir.path(), &test_pins(), &src, &AtomicBool::new(false), &mut |_, _, _| {}), Ok(EMBB.len() as u64));
        assert_eq!(src.calls.load(Ordering::Acquire), 1);
        assert!(missing_in(dir.path()).is_empty());
    }

    #[test]
    fn a_file_that_is_not_the_pinned_one_is_removed_and_the_download_fails() {
        let dir = tempfile::tempdir().unwrap();
        // the right size, other bytes: the hash does not match
        let src = Mem::new(&[(MEL_FILE, MEL), (EMB_FILE, b"embedding model BYTES"), (WORD_FILE, WORD)]);
        let r = fetch_into(dir.path(), &test_pins(), &src, &AtomicBool::new(false), &mut |_, _, _| {});
        assert_eq!(r, Err((Reason::Mismatch, Some(EMB_FILE))));
        assert!(no_parts(dir.path()), "the .part file is removed");
        assert!(!dir.path().join(EMB_FILE).exists());
        assert_eq!(missing_in(dir.path()), vec![EMB_FILE, WORD_FILE], "the first stays, the rest is not fetched");
        // another size: the same
        let src = Mem::new(&[(EMB_FILE, b"short")]);
        let r = fetch_into(dir.path(), &test_pins(), &src, &AtomicBool::new(false), &mut |_, _, _| {});
        assert_eq!(r, Err((Reason::Mismatch, Some(EMB_FILE))));
        assert!(no_parts(dir.path()));
        // a file that does not come: offline, nothing left behind
        let r = fetch_into(dir.path(), &test_pins(), &Mem::new(&[]), &AtomicBool::new(false), &mut |_, _, _| {});
        assert_eq!(r, Err((Reason::Offline, Some(EMB_FILE))));
        assert!(no_parts(dir.path()));
    }

    #[test]
    fn an_address_outside_the_policy_is_refused_before_any_request() {
        let dir = tempfile::tempdir().unwrap();
        let http = HttpSource { policy: crate::update::Policy::real() };
        for url in ["https://evil.example/hey_nova.onnx", "http://github.com/x/hey_nova.onnx", "https://github.com.evil.io/x", "https://github.com:8443/x"] {
            let pin = Pin { url: url.into(), ..pin_for(WORD_FILE, WORD) };
            let r = fetch_into(dir.path(), &[pin], &http, &AtomicBool::new(false), &mut |_, _, _| {});
            assert_eq!(r, Err((Reason::Blocked, Some(WORD_FILE))), "{url}");
            assert!(no_parts(dir.path()) && !dir.path().join(WORD_FILE).exists());
        }
    }

    #[test]
    fn the_sandbox_copies_from_the_tests_folder_and_without_it_is_offline() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("src"), dir.path().join("wake"));
        std::fs::create_dir_all(&from).unwrap();
        // no folder named: offline
        let none = CopySource { from: None, slow: Duration::ZERO };
        assert_eq!(fetch_into(&to, &test_pins(), &none, &AtomicBool::new(false), &mut |_, _, _| {}), Err((Reason::Offline, Some(MEL_FILE))));
        // a folder without the files: offline
        let copy = CopySource { from: Some(from.clone()), slow: Duration::ZERO };
        assert_eq!(fetch_into(&to, &test_pins(), &copy, &AtomicBool::new(false), &mut |_, _, _| {}), Err((Reason::Offline, Some(MEL_FILE))));
        // the files and their pins.json: copied, checked and in place
        std::fs::write(from.join(MEL_FILE), MEL).unwrap();
        std::fs::write(from.join(EMB_FILE), EMBB).unwrap();
        std::fs::write(from.join(WORD_FILE), WORD).unwrap();
        let json = serde_json::json!({
            MEL_FILE: {"size": MEL.len(), "sha256": sha_hex(MEL)},
            EMB_FILE: {"size": EMBB.len(), "sha256": sha_hex(EMBB).to_uppercase()},
            WORD_FILE: {"size": WORD.len(), "sha256": sha_hex(WORD)},
        });
        std::fs::write(from.join("pins.json"), json.to_string()).unwrap();
        let p = pins_in(&from);
        let sums = |v: &[Pin]| v.iter().map(|p| (p.name, p.size, p.sha256.clone())).collect::<Vec<_>>();
        assert_eq!(sums(&p), sums(&test_pins()), "the tests' sizes and hashes, lower case");
        assert!(fetch_into(&to, &p, &copy, &AtomicBool::new(false), &mut |_, _, _| {}).is_ok());
        assert!(missing_in(&to).is_empty() && no_parts(&to));
        // without pins.json the real pins hold
        std::fs::remove_file(from.join("pins.json")).unwrap();
        assert_eq!(pins_in(&from), pins());
    }

    /// Waits for the download's end and answers the events the page got.
    fn fetched(wake: &Wake, events: &Arc<Mutex<Vec<WakeEvent>>>) -> Vec<WakeEvent> {
        until("the download's end", || !wake.fetch_info().running);
        until("its last event", || lock(events).iter().any(|e| matches!(e, WakeEvent::FetchOk | WakeEvent::FetchFailed { .. })));
        lock(events).clone()
    }

    fn watched() -> (Wake, Arc<Mutex<Vec<WakeEvent>>>) {
        let wake = Wake::default();
        let events: Arc<Mutex<Vec<WakeEvent>>> = Arc::default();
        let e = events.clone();
        wake.watch(Box::new(move |ev| {
            lock(&e).push(ev);
            true
        }));
        (wake, events)
    }

    #[test]
    fn a_second_download_joins_the_running_one() {
        let dir = tempfile::tempdir().unwrap();
        let (wake, events) = watched();
        let src = Mem::new(&[(MEL_FILE, MEL), (EMB_FILE, EMBB), (WORD_FILE, WORD)]).shut();
        let (calls, gate) = (src.calls.clone(), src.gate.clone());
        let thens = Arc::new(AtomicU32::new(0));
        let t = thens.clone();
        let then = move || -> Box<dyn FnOnce(bool) + Send> {
            let t = t.clone();
            Box::new(move |ok| {
                assert!(ok);
                t.fetch_add(1, Ordering::AcqRel);
            })
        };
        assert!(wake.fetch_in(dir.path().to_path_buf(), test_pins(), Box::new(src), then()));
        until("the first file asked for", || calls.load(Ordering::Acquire) == 1);
        let info = wake.fetch_info();
        assert!(info.running && info.total == (MEL.len() + EMBB.len() + WORD.len()) as u64 && info.failed.is_none(), "{info:?}");
        // a second request while it runs starts nothing of its own
        let again = Mem::new(&[]);
        let again_calls = again.calls.clone();
        assert!(!wake.fetch_in(dir.path().to_path_buf(), test_pins(), Box::new(again), then()));
        open_gate(&gate);
        let ev = fetched(&wake, &events);
        assert_eq!((calls.load(Ordering::Acquire), again_calls.load(Ordering::Acquire), thens.load(Ordering::Acquire)), (3, 0, 1));
        assert_eq!(ev.last(), Some(&WakeEvent::FetchOk));
        let total = (MEL.len() + EMBB.len() + WORD.len()) as u64;
        assert!(ev.contains(&WakeEvent::Fetch { file: WORD_FILE, done: total, total }), "the end is told: {ev:?}");
        assert_eq!(wake.fetch_info(), FetchInfo { running: false, done: total, total, failed: None });
        assert!(missing_in(dir.path()).is_empty());
        // all there: a new request has nothing to fetch and asks nobody
        let idle = Mem::new(&[]);
        let idle_calls = idle.calls.clone();
        lock(&events).clear();
        assert!(wake.fetch_in(dir.path().to_path_buf(), test_pins(), Box::new(idle), Box::new(|_| {})));
        assert_eq!(fetched(&wake, &events).last(), Some(&WakeEvent::FetchOk));
        assert_eq!(idle_calls.load(Ordering::Acquire), 0);
    }

    #[test]
    fn a_failed_download_says_why_and_a_cancelled_one_says_nothing_is_wrong() {
        let dir = tempfile::tempdir().unwrap();
        let (wake, events) = watched();
        assert!(wake.fetch_in(dir.path().to_path_buf(), test_pins(), Box::new(Mem::new(&[])), Box::new(|ok| assert!(!ok))));
        assert_eq!(fetched(&wake, &events).last(), Some(&WakeEvent::FetchFailed { reason: "offline" }));
        assert_eq!(wake.fetch_info().failed, Some("offline"));
        // the switch goes off half way: it stops, nothing is left behind, and no failure shows
        lock(&events).clear();
        let src = Mem::new(&[(MEL_FILE, MEL)]).shut();
        let calls = src.calls.clone();
        assert!(wake.fetch_in(dir.path().to_path_buf(), test_pins(), Box::new(src), Box::new(|ok| assert!(!ok))));
        assert_eq!(wake.fetch_info().failed, None, "a new download forgets the old failure");
        until("the download runs", || calls.load(Ordering::Acquire) == 1);
        assert!(wake.fetch_cancel());
        assert_eq!(fetched(&wake, &events).last(), Some(&WakeEvent::FetchFailed { reason: "cancelled" }));
        assert_eq!(wake.fetch_info().failed, None);
        assert!(!wake.fetch_cancel(), "nothing runs now");
        assert!(no_parts(dir.path()) && missing_in(dir.path()) == FILES.to_vec());
    }

    #[test]
    fn the_page_hears_the_download_as_json_words() {
        let j = |e: WakeEvent| serde_json::to_value(e).unwrap();
        assert_eq!(j(WakeEvent::Fetch { file: WORD_FILE, done: 5, total: 9 }), serde_json::json!({"t": "fetch", "file": "hey_nova.onnx", "done": 5, "total": 9}));
        assert_eq!(j(WakeEvent::FetchOk), serde_json::json!({"t": "fetch_ok"}));
        assert_eq!(j(WakeEvent::FetchFailed { reason: "mismatch" }), serde_json::json!({"t": "fetch_failed", "reason": "mismatch"}));
        assert_eq!(j(WakeEvent::Wake), serde_json::json!({"t": "wake"}));
    }

    #[test]
    fn files_that_are_not_models_do_not_load() {
        let dir = tempfile::tempdir().unwrap();
        // nothing there
        let e = Pipeline::load(dir.path()).err().expect("no models");
        assert!(e.starts_with("EWAKE: melspectrogram.onnx"), "{e}");
        for f in FILES {
            std::fs::write(dir.path().join(f), b"not a model").unwrap();
        }
        let e = Pipeline::load(dir.path()).err().expect("not models");
        assert!(e.starts_with("EWAKE: melspectrogram.onnx: "), "{e}");
        let no_path = |e: &str| {
            let d = dir.path().to_string_lossy();
            let folder = dir.path().file_name().unwrap().to_string_lossy();
            assert!(!e.contains(&*d) && !e.contains(&*folder) && !e.contains('\\') && !e.contains('/'), "the reason names the file, never its path: {e}");
        };
        no_path(&e);
        // a file that cannot be opened (a folder of its name): the kind of failure, no path
        std::fs::remove_file(dir.path().join(MEL_FILE)).unwrap();
        std::fs::create_dir(dir.path().join(MEL_FILE)).unwrap();
        let e = Pipeline::load(dir.path()).err().expect("not a file");
        assert!(e.starts_with("EWAKE: melspectrogram.onnx: could not be read ("), "{e}");
        no_path(&e);
        // and one that is not there
        std::fs::remove_dir(dir.path().join(MEL_FILE)).unwrap();
        let e = Pipeline::load(dir.path()).err().expect("gone");
        assert_eq!(e, "EWAKE: melspectrogram.onnx: could not be read (NotFound)");
    }

    #[test]
    fn a_wake_needs_patience_scores_in_a_row() {
        let mut d = Detector::new(cfg(0.5, 3, 2000));
        // the first WARM scores count for nothing
        for _ in 0..WARM {
            assert!(!d.see(1.0));
        }
        assert!(!d.see(0.9));
        assert!(!d.see(0.9));
        assert!(!d.see(0.2), "a dip starts the count again");
        assert!(!d.see(0.5), "at the threshold counts");
        assert!(!d.see(0.7));
        assert!(d.see(0.6));
        // the count starts again after a wake
        assert!(!d.see(0.9));
        assert!(!d.see(0.9));
        assert!(d.see(0.9));
        d.reset();
        for _ in 0..WARM {
            assert!(!d.see(1.0));
        }
        // patience 1: the first score over it
        let mut one = Detector::new(cfg(0.8, 1, 2000));
        for _ in 0..WARM {
            one.see(0.0);
        }
        assert!(!one.see(0.79));
        assert!(one.see(0.8));
    }

    fn warm_then(scores: &[f32]) -> Vec<f32> {
        let mut v = vec![0.0; WARM as usize];
        v.extend_from_slice(scores);
        v
    }

    #[test]
    fn whole_chunks_are_scored_and_the_rest_waits() {
        let mut core = Core::new(cfg(0.5, 2, 2000));
        let mut s = Script::new(&[]);
        let t = Instant::now();
        core.fresh(&mut s);
        assert_eq!(s.resets, 1);
        assert_eq!(core.hear(&vec![0.0; CHUNK - 1], &mut s, t), Ok(None));
        assert_eq!(s.seen, 0, "not a whole chunk yet");
        assert_eq!(core.hear(&[0.0], &mut s, t), Ok(None));
        assert_eq!(s.seen, 1);
        assert_eq!(core.hear(&vec![0.0; CHUNK * 3 + 7], &mut s, t), Ok(None));
        assert_eq!(s.seen, 4);
        assert_eq!(core.hear(&vec![0.0; CHUNK - 7], &mut s, t), Ok(None));
        assert_eq!((s.seen, core.stats.chunks), (5, 5));
    }

    #[test]
    fn a_wake_starts_the_quiet_time() {
        let mut core = Core::new(cfg(0.5, 2, 2000));
        let mut s = Script::new(&warm_then(&[0.1, 0.9, 0.95, 0.99, 0.99, 0.99]));
        let t0 = Instant::now();
        assert!(core.may_listen(t0, false));
        core.fresh(&mut s);
        // seven chunks at once: the wake comes at the second high score, the rest is dropped
        let woke = core.hear(&vec![0.0; CHUNK * (WARM as usize + 6)], &mut s, t0).unwrap();
        assert_eq!(woke, Some(0.95));
        assert_eq!(s.seen, u32::from(WARM) + 3, "nothing is scored after the wake");
        // what came after the waking chunk is kept for the talk, once
        assert_eq!(core.rest().count(), CHUNK * 3);
        assert_eq!(core.rest().count(), 0);
        assert_eq!((core.stats.wakes, core.stats.peak), (1, 0.95));
        // no listening for the quiet time, then again
        assert!(!core.may_listen(t0, false));
        assert!(!core.may_listen(t0 + Duration::from_millis(1999), false));
        assert!(core.may_listen(t0 + Duration::from_millis(2000), false));
        // a fresh start forgets the high scores before: no second wake from the same phrase
        core.fresh(&mut s);
        assert_eq!(s.resets, 2);
        let t1 = t0 + Duration::from_secs(3);
        assert_eq!(core.hear(&vec![0.0; CHUNK * 3], &mut s, t1), Ok(None), "the leftover high scores fall in the warm-up");
        assert_eq!(core.stats.wakes, 1);
    }

    #[test]
    fn nothing_is_heard_while_a_talk_runs_or_the_page_holds() {
        let core = Core::new(cfg(0.5, 2, 2000));
        let t = Instant::now();
        assert!(core.may_listen(t, false));
        assert!(!core.may_listen(t, true), "a talk owns the microphone");
        // the loop: a busy talk closes the ears, and they open fresh when it ends
        struct Counting {
            opens: u32,
            closes: u32,
            feed: Arc<Mutex<VecDeque<f32>>>,
        }
        impl Ears for Counting {
            fn open(&mut self) -> Result<(), String> {
                self.opens += 1;
                Ok(())
            }
            fn close(&mut self) {
                self.closes += 1;
            }
            fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String> {
                out.extend(lock(&self.feed).drain(..));
                Ok(())
            }
        }
        let wake = Wake::default();
        let shared = wake.shared.clone();
        let fired = Arc::new(AtomicU32::new(0));
        let f = fired.clone();
        wake.watch(Box::new(move |e| {
            if e == WakeEvent::Wake {
                f.fetch_add(1, Ordering::AcqRel);
            }
            true
        }));
        let talk = Arc::new(AtomicBool::new(true));
        let (stop, busy_flag) = (Arc::new(AtomicBool::new(false)), talk.clone());
        let (sh, st) = (shared.clone(), stop.clone());
        let th = std::thread::spawn(move || {
            let mut ears = Counting { opens: 0, closes: 0, feed: sh.feed.clone() };
            let mut scorer = LevelScorer;
            let busy = move || busy_flag.load(Ordering::Acquire);
            listen(&sh, &st, &busy, cfg(0.5, 2, 500), &mut ears, &mut scorer);
            (ears.opens, ears.closes)
        });
        let wait = |want: u8| {
            let end = Instant::now() + Duration::from_secs(5);
            while shared.state.load(Ordering::Acquire) != want {
                assert!(Instant::now() < end, "state {} never came", state_word(want));
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        let loud = |chunks: usize| lock(&shared.feed).extend(std::iter::repeat_n(30_000.0, CHUNK * chunks));
        // a talk runs: paused, and what is said meanwhile is never scored
        wait(ST_PAUSED);
        loud(WARM as usize + 4);
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(fired.load(Ordering::Acquire), 0);
        lock(&shared.feed).clear();
        // the talk ends: listening again, and the phrase wakes
        talk.store(false, Ordering::Release);
        wait(ST_LISTENING);
        loud(WARM as usize + 4);
        wait(ST_PAUSED);
        assert_eq!(fired.load(Ordering::Acquire), 1);
        // the quiet time ends on its own: listening again; the page's hold pauses it
        wait(ST_LISTENING);
        shared.hold.store(true, Ordering::Release);
        wait(ST_PAUSED);
        shared.hold.store(false, Ordering::Release);
        wait(ST_LISTENING);
        stop.store(true, Ordering::Release);
        let (opens, closes) = th.join().unwrap();
        assert_eq!((opens, closes), (3, 3), "opened after the talk, the wake and the hold; closed each time");
        assert_eq!(shared.state.load(Ordering::Acquire), ST_OFF);
        assert_eq!(shared.wakes.load(Ordering::Acquire), 1);
    }

    /// Ears a test feeds; counts how often they were opened and closed.
    struct Fed {
        feed: Arc<Mutex<VecDeque<f32>>>,
        opens: Arc<AtomicU32>,
        closes: Arc<AtomicU32>,
    }

    impl Ears for Fed {
        fn open(&mut self) -> Result<(), String> {
            self.opens.fetch_add(1, Ordering::AcqRel);
            Ok(())
        }
        fn close(&mut self) {
            self.closes.fetch_add(1, Ordering::AcqRel);
        }
        fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String> {
            out.extend(lock(&self.feed).drain(..));
            Ok(())
        }
    }

    fn until(what: &str, ok: impl Fn() -> bool) {
        let end = Instant::now() + Duration::from_secs(5);
        while !ok() {
            assert!(Instant::now() < end, "{what} never came");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    #[test]
    fn what_is_said_after_the_phrase_goes_to_the_talk_that_claims_the_wake() {
        let wake = Wake::default();
        let shared = wake.shared.clone();
        wake.watch(Box::new(|_| true));
        // the window comes to the front before the page hears of the wake
        let order = Arc::new(Mutex::new(Vec::new()));
        let (o1, o2) = (order.clone(), order.clone());
        wake.on_wake(Box::new(move || lock(&o1).push("front")));
        let states = Arc::new(Mutex::new(Vec::new()));
        let seen = states.clone();
        wake.watch(Box::new(move |e| {
            match e {
                WakeEvent::Wake => lock(&o2).push("event"),
                WakeEvent::State { s } => lock(&seen).push(s),
                WakeEvent::Fetch { .. } | WakeEvent::FetchOk | WakeEvent::FetchFailed { .. } => {}
            }
            true
        }));
        let (opens, closes) = (Arc::new(AtomicU32::new(0)), Arc::new(AtomicU32::new(0)));
        let stop = Arc::new(AtomicBool::new(false));
        let (sh, st, op, cl) = (shared.clone(), stop.clone(), opens.clone(), closes.clone());
        let th = std::thread::spawn(move || {
            let mut ears = Fed { feed: sh.feed.clone(), opens: op, closes: cl };
            *lock(&sh.waker) = Some(std::thread::current());
            listen(&sh, &st, &|| false, cfg(0.5, 2, 500), &mut ears, &mut LevelScorer)
        });
        let state = |s: u8| shared.state.load(Ordering::Acquire) == s;
        // the phrase (loud), and 1000 samples that came with its last chunk
        let phrase = |rest: f32| {
            let mut q = lock(&shared.feed);
            q.extend(std::iter::repeat_n(30_000.0, CHUNK * (WARM as usize + 2)));
            q.extend(std::iter::repeat_n(rest, 1000));
        };
        until("listening", || state(ST_LISTENING));
        assert!(wake.claim().is_none(), "no wake, nothing to claim");
        phrase(1234.0);
        until("the wake", || state(ST_PAUSED));
        assert_eq!(*lock(&order), vec!["front", "event"]);
        // the page hears every change of the state, in order, and the pieces scored are counted
        until("both states told", || lock(&states).len() == 2);
        assert_eq!(*lock(&states), vec!["listening", "paused"]);
        assert_eq!(shared.chunks.load(Ordering::Acquire), u64::from(WARM) + 2);
        // said right after the phrase: kept, never scored
        lock(&shared.feed).extend(std::iter::repeat_n(500.0, 3200));
        until("the tail took it", || lock(&shared.tail).samples.len() == 4200);
        assert_eq!(closes.load(Ordering::Acquire), 0, "the microphone stays open for the talk");
        // the talk starts: it is the wake's talk, once
        let claim = wake.claim().expect("the wake's talk");
        assert!(wake.claim().is_none(), "one talk per wake");
        lock(&shared.feed).extend(std::iter::repeat_n(700.0, 800));
        let got = claim.take();
        let mut want = vec![1234i16; 1000];
        want.extend(std::iter::repeat_n(500, 3200));
        want.extend(std::iter::repeat_n(700, 800));
        assert_eq!(got.len(), want.len());
        assert!(got == want, "everything since the phrase, in order, up to the take");
        // handed over: the listener let go of the microphone at once and keeps nothing
        until("the microphone closed", || closes.load(Ordering::Acquire) == 1);
        assert!(lock(&shared.tail).samples.is_empty());
        let stats_wakes = shared.wakes.load(Ordering::Acquire);
        assert_eq!(stats_wakes, 1, "what was said after the phrase is never scored");
        // a second wake whose talk does not start (the claim is dropped): let go at once
        until("listening again", || state(ST_LISTENING));
        phrase(900.0);
        until("the second wake", || state(ST_PAUSED));
        let t = Instant::now();
        drop(wake.claim().expect("claimed"));
        until("the microphone closed again", || closes.load(Ordering::Acquire) == 2);
        assert!(t.elapsed() < Duration::from_millis(1500), "not only after the unclaimed time: {:?}", t.elapsed());
        assert!(lock(&shared.tail).samples.is_empty());
        // a third wake nobody claims: the microphone closes on its own, and a late talk is no wake talk
        until("listening a third time", || state(ST_LISTENING));
        phrase(900.0);
        until("the third wake", || state(ST_PAUSED));
        let t = Instant::now();
        until("the microphone closed on its own", || closes.load(Ordering::Acquire) == 3);
        assert!(t.elapsed() >= TAIL_UNCLAIMED - Duration::from_millis(300), "{:?}", t.elapsed());
        assert!(lock(&shared.tail).samples.is_empty());
        lock(&shared.tail).woke = Instant::now().checked_sub(CLAIM_WAIT + Duration::from_secs(1));
        assert!(wake.claim().is_none(), "a talk long after the wake is not its talk");
        stop.store(true, Ordering::Release);
        th.thread().unpark();
        let stats = th.join().unwrap();
        assert_eq!(stats.wakes, 3);
    }

    #[test]
    fn the_page_s_hold_drops_what_was_kept_after_a_wake() {
        let shared = Wake::default().shared;
        let t0 = Instant::now();
        shared.tail_begin(t0, [1.0f32, 2.0].into_iter());
        assert!(shared.tail_feed(&[3.0], t0, false));
        assert_eq!(lock(&shared.tail).samples.iter().copied().collect::<Vec<_>>(), vec![1, 2, 3]);
        // only the last three seconds are kept
        assert!(shared.tail_feed(&vec![9.0; TAIL_MAX], t0, false));
        assert_eq!(lock(&shared.tail).samples.len(), TAIL_MAX);
        assert_eq!(lock(&shared.tail).samples.front(), Some(&9));
        // Claude's dictation starts, Nova AI is switched off: nothing is kept
        assert!(!shared.tail_feed(&[4.0], t0, true));
        assert!(lock(&shared.tail).samples.is_empty());
        assert!(!shared.tail_feed(&[5.0], t0, false), "over stays over");
        // a claimed one the talk never takes ends too
        shared.tail_begin(t0, std::iter::empty());
        lock(&shared.tail).claimed = true;
        assert!(shared.tail_feed(&[1.0], t0 + TAIL_UNCLAIMED, false), "claimed: it waits for the talk's microphone");
        assert!(!shared.tail_feed(&[1.0], t0 + TAIL_CLAIMED, false));
    }

    #[test]
    fn one_nova_listens_and_another_takes_over_when_it_stops() {
        let name = format!("Local\\Nova.NovaWake.test.{}", std::process::id());
        let mine = Lease::take(&name).unwrap().expect("nobody holds it");
        // another thread stands for another Nova (Windows lets a thread take its own mutex twice)
        let n = name.clone();
        assert!(std::thread::spawn(move || Lease::take(&n).unwrap().is_none()).join().unwrap(), "held: the other does not listen");
        // the other waits, says so, and takes over as soon as this one lets go
        let shared = Wake::default().shared;
        let stop = Arc::new(AtomicBool::new(false));
        let (sh, st, n) = (shared.clone(), stop.clone(), name.clone());
        let other = std::thread::spawn(move || lease(&sh, &st, &n).map(|l| l.is_some()));
        until("the other waits", || shared.state.load(Ordering::Acquire) == ST_OTHER);
        drop(mine);
        other.thread().unpark();
        assert_eq!(other.join().unwrap(), Some(true), "took over");
        // a waiting Nova whose switch goes off stops waiting
        let mine = Lease::take(&name).unwrap().expect("free again: the other's thread ended");
        let (sh, st, n) = (shared.clone(), stop.clone(), name.clone());
        shared.set_state(ST_STARTING);
        let other = std::thread::spawn(move || lease(&sh, &st, &n).map(|l| l.is_some()));
        until("the other waits again", || shared.state.load(Ordering::Acquire) == ST_OTHER);
        stop.store(true, Ordering::Release);
        other.thread().unpark();
        assert_eq!(other.join().unwrap(), None);
        drop(mine);
        // a Nova that died holding it (its thread never let go): the next one takes it
        let n = name.clone();
        std::thread::spawn(move || std::mem::forget(Lease::take(&n).unwrap().expect("free")))
            .join()
            .unwrap();
        assert!(Lease::take(&name).unwrap().is_some(), "an abandoned mutex is taken over");
    }

    #[test]
    fn a_panic_in_the_listener_ends_it_and_never_nova() {
        let shared = Wake::default().shared;
        shared.alive.store(true, Ordering::Release);
        shared.set_state(ST_LISTENING);
        shared.tail_begin(Instant::now(), [1.0f32].into_iter());
        guarded(&shared, || panic!("a model went wrong"));
        assert_eq!(state_word(shared.state.load(Ordering::Acquire)), "error");
        assert!(!shared.alive.load(Ordering::Acquire));
        assert!(!lock(&shared.tail).capturing && lock(&shared.tail).samples.is_empty());
        // a body that ends by itself leaves its own state
        shared.alive.store(true, Ordering::Release);
        shared.set_state(ST_OFF);
        guarded(&shared, || {});
        assert_eq!(state_word(shared.state.load(Ordering::Acquire)), "off");
        assert!(!shared.alive.load(Ordering::Acquire));
    }

    #[test]
    fn the_ring_mixes_to_mono_and_survives_an_overrun() {
        let ring = Ring::new(8);
        let (mut tail, mut out) = (0usize, Vec::new());
        // stereo: the mean of each frame
        ring.write::<f32>(&[0.2, 0.4, -1.0, 1.0, 0.5, 0.5], 2);
        assert_eq!(ring.read(&mut tail, &mut out), 0);
        assert_eq!(out.len(), 3);
        assert!((out[0] - 0.3).abs() < 1e-6 && out[1].abs() < 1e-6 && (out[2] - 0.5).abs() < 1e-6, "{out:?}");
        // 16-bit samples come out as -1..1
        out.clear();
        ring.write::<i16>(&[i16::MAX, i16::MIN], 1);
        ring.read(&mut tail, &mut out);
        assert!((out[0] - 1.0).abs() < 1e-3 && (out[1] + 1.0).abs() < 1e-3, "{out:?}");
        // twelve samples into a ring of eight: the oldest four are lost, the rest come in order
        out.clear();
        let twelve: Vec<f32> = (0..12).map(|i| i as f32).collect();
        ring.write::<f32>(&twelve, 1);
        assert_eq!(ring.read(&mut tail, &mut out), 4);
        assert_eq!(out, (4..12).map(|i| i as f32).collect::<Vec<_>>());
        out.clear();
        assert_eq!(ring.read(&mut tail, &mut out), 0);
        assert!(out.is_empty());
    }

    #[test]
    fn the_stand_in_scorer_follows_the_level() {
        let mut s = LevelScorer;
        assert_eq!(s.score(&[0.0; CHUNK]).unwrap(), 0.0);
        assert!((s.score(&[-29_490.0; CHUNK]).unwrap() - 0.9).abs() < 0.01);
        assert_eq!(s.score(&[40_000.0; CHUNK]).unwrap(), 1.0);
    }

    // ---- the real models (tests/fixtures/wake/models, not in the repo) ------------------------

    fn fixtures() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests").join("fixtures").join("wake")
    }

    /// The folder of the real models, or `None` (the test then skips and says so): the three
    /// files are not in the repo. `NOVA_WAKE_MODELS` names another folder.
    fn models(word: &str) -> Option<PathBuf> {
        let dir = std::env::var_os("NOVA_WAKE_MODELS").map(PathBuf::from).unwrap_or_else(|| fixtures().join("models"));
        let have = [MEL_FILE, EMB_FILE, word].iter().all(|f| dir.join(f).is_file());
        if !have {
            eprintln!("SKIPPED: no {word} with the feature models in {} (they are not in the repo)", dir.display());
        }
        have.then_some(dir)
    }

    /// A 16 kHz mono 16-bit WAV as the models take it.
    fn wav(name: &str) -> Vec<f32> {
        let bytes = std::fs::read(fixtures().join(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(&bytes[..4], b"RIFF", "{name}");
        assert_eq!(&bytes[8..12], b"WAVE", "{name}");
        let (mut at, mut fmt_ok, mut data) = (12, false, None);
        while at + 8 <= bytes.len() {
            let len = u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize;
            let body = &bytes[at + 8..(at + 8 + len).min(bytes.len())];
            match &bytes[at..at + 4] {
                b"fmt " => {
                    let u16_at = |i: usize| u16::from_le_bytes(body[i..i + 2].try_into().unwrap());
                    let rate = u32::from_le_bytes(body[4..8].try_into().unwrap());
                    assert_eq!((u16_at(0), u16_at(2), rate, u16_at(14)), (1, 1, 16_000, 16), "{name}: 16 kHz mono 16-bit PCM");
                    fmt_ok = true;
                }
                b"data" => data = Some(body),
                _ => {}
            }
            at += 8 + len + (len & 1);
        }
        assert!(fmt_ok, "{name}: no fmt chunk");
        data.expect("a data chunk").as_chunks::<2>().0.iter().map(|b| f32::from(i16::from_le_bytes(*b))).collect()
    }

    /// Every chunk's score for `audio` from a fresh start.
    fn scores(p: &mut Pipeline, audio: &[f32]) -> Vec<f32> {
        p.reset();
        audio.as_chunks::<CHUNK>().0.iter().map(|c| p.score(c).unwrap()).collect()
    }

    /// The longest run of scores at or over `threshold`.
    fn longest_run(scores: &[f32], threshold: f32) -> usize {
        let (mut best, mut run) = (0, 0);
        for &s in scores {
            run = if s >= threshold { run + 1 } else { 0 };
            best = best.max(run);
        }
        best
    }

    fn peak(scores: &[f32]) -> f32 {
        scores.iter().fold(0f32, |m, &s| m.max(s))
    }

    /// Wakes with the default settings for `audio`, heard in 60 ms pieces as the thread does.
    fn wakes(p: &mut Pipeline, audio: &[f32]) -> u32 {
        let mut core = Core::new(Cfg::of(&NovaWake::default()));
        core.fresh(p);
        let mut t = Instant::now();
        let mut n = 0;
        for piece in audio.chunks(960) {
            t += Duration::from_millis(60);
            if !core.may_listen(t, false) {
                continue; // the microphone is closed for the quiet time
            }
            if core.hear(piece, p, t).unwrap().is_some() {
                n += 1;
                core.fresh(p);
            }
        }
        n
    }

    fn noise(samples: usize, amp: f32) -> Vec<f32> {
        let mut x: u32 = 12345;
        (0..samples)
            .map(|_| {
                x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                ((x >> 8) as f32 / 8_388_608.0 - 1.0) * amp
            })
            .collect()
    }

    #[test]
    fn the_models_give_the_shapes_the_pipeline_expects() {
        let Some(dir) = models(WORD_FILE) else { return };
        let mut p = Pipeline::load(&dir).expect("the models load");
        assert_eq!(p.frames(), 16, "hey_nova.onnx looks at 16 embeddings");
        assert_eq!((p.mels.len(), p.feats.len(), p.seed.len()), (MEL_WIN * MEL_BINS, 16 * EMB, 16 * EMB));
        assert!(p.seed.iter().any(|v| *v != 0.0), "the history starts from noise, not from nothing");
        // one chunk: 8 mel frames in, one embedding in, a score from 0 to 1 out
        let before = p.mels.clone();
        let s = p.score(&noise(CHUNK, 500.0)).unwrap();
        assert!((0.0..=1.0).contains(&s), "{s}");
        assert_eq!(&p.mels[..(MEL_WIN - 8) * MEL_BINS], &before[8 * MEL_BINS..], "the mel window moved on by 8 frames");
        assert_ne!(&p.mels[(MEL_WIN - 8) * MEL_BINS..], &before[..8 * MEL_BINS]);
        assert!(p.score(&[0.0; CHUNK - 1]).is_err(), "only whole chunks");
        // a reset gives the same scores again
        let audio = noise(CHUNK * 20, 3000.0);
        assert_eq!(scores(&mut p, &audio), scores(&mut p, &audio));
    }

    #[test]
    fn hey_nova_scores_high_and_everything_else_low() {
        let Some(dir) = models(WORD_FILE) else { return };
        let mut p = Pipeline::load(&dir).expect("the models load");
        let c = Cfg::of(&NovaWake::default());
        for name in ["hey-nova-1.wav", "hey-nova-2.wav"] {
            let audio = wav(name);
            let s = scores(&mut p, &audio);
            assert!(peak(&s) > 0.9, "{name} peaks at {}", peak(&s));
            assert!(longest_run(&s, c.threshold) >= usize::from(c.patience), "{name}: {} frames in a row", longest_run(&s, c.threshold));
            assert_eq!(wakes(&mut p, &audio), 1, "{name} wakes once");
        }
        // twice with a pause: two wakes, the quiet time between them
        let mut twice = wav("hey-nova-1.wav");
        twice.extend(vec![0.0; MIC_RATE as usize * 2]);
        twice.extend(wav("hey-nova-2.wav"));
        assert_eq!(wakes(&mut p, &twice), 2);
        // silence, noise, a tone and other speech never come near
        let quiet = vec![0.0; MIC_RATE as usize * 5];
        let hiss = noise(MIC_RATE as usize * 5, 2000.0);
        let loud = noise(MIC_RATE as usize * 5, 20_000.0);
        let tone: Vec<f32> = (0..MIC_RATE as usize * 3).map(|i| (i as f32 * 0.1727).sin() * 8000.0).collect();
        for (name, audio) in [("silence", quiet), ("quiet noise", hiss), ("loud noise", loud), ("a tone", tone), ("speech", wav("speech.wav"))] {
            let s = scores(&mut p, &audio);
            assert!(peak(&s) < 0.3, "{name} peaks at {}", peak(&s));
            assert_eq!(wakes(&mut p, &audio), 0, "{name}");
        }
    }

    /// The stand-in: a stock openWakeWord classifier under its own name scores its own phrase
    /// through the same pipeline (the classifier file is swappable).
    #[test]
    fn a_stock_classifier_works_through_the_same_pipeline() {
        let word = "hey_jarvis_v0.1.onnx";
        let Some(dir) = models(word) else { return };
        let mut p = Pipeline::load_word(&dir, word).expect("the models load");
        let s = scores(&mut p, &wav("hey-jarvis.wav"));
        assert!(peak(&s) > 0.8, "hey jarvis peaks at {}", peak(&s));
        let s = scores(&mut p, &wav("hey-nova-1.wav"));
        assert!(peak(&s) < 0.3, "hey nova is not hey jarvis: {}", peak(&s));
    }

    /// The pipeline's scores next to openWakeWord's own (Python and onnxruntime, the same audio):
    /// the file `tests/fixtures/wake/models/parity.json` holds them when someone made it
    /// (`tools/wake-parity.py`); without it this skips.
    #[test]
    fn the_scores_match_openwakeword() {
        let Some(dir) = models(WORD_FILE) else { return };
        let Ok(text) = std::fs::read_to_string(dir.join("parity.json")) else {
            eprintln!("SKIPPED: no parity.json next to the models (tools/wake-parity.py makes it)");
            return;
        };
        let want: std::collections::BTreeMap<String, Vec<f32>> = serde_json::from_str(&text).expect("parity.json");
        let mut p = Pipeline::load(&dir).expect("the models load");
        assert!(!want.is_empty());
        for (name, theirs) in want {
            // a stream is its WAVs one after the other
            let audio: Vec<f32> = name.split('+').flat_map(wav).collect();
            let ours = scores(&mut p, &audio);
            assert_eq!(ours.len(), theirs.len(), "{name}: chunks");
            // the first two seconds and a bit still look at the start (Python's first chunk has
            // no audio before it, and its history starts from other noise)
            let from = MEL_WIN / 8 + 1 + 16 + WARM as usize;
            assert!(ours.len() > from + 20, "{name}: too short to compare");
            let worst = ours.iter().zip(&theirs).skip(from).map(|(a, b)| (a - b).abs()).fold(0f32, f32::max);
            println!("parity {name}: {} chunks, peaks {:.4} and {:.4}, worst difference {worst:.5}", ours.len(), peak(&ours[from..]), peak(&theirs[from..]));
            assert!(peak(&theirs[from..]) > 0.9, "{name}: the stream has the phrase after the start");
            assert!(worst < 0.01, "{name}: scores differ by up to {worst}");
        }
    }

    /// Ears that play a recording at its own pace, as a microphone would bring it.
    struct Replay {
        audio: Vec<f32>,
        at: usize,
        since: Option<Instant>,
    }

    impl Ears for Replay {
        fn open(&mut self) -> Result<(), String> {
            self.since.get_or_insert_with(Instant::now);
            Ok(())
        }
        fn close(&mut self) {}
        fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String> {
            let due = (self.since.expect("opened").elapsed().as_secs_f64() * f64::from(MIC_RATE)) as usize;
            let to = due.min(self.audio.len());
            out.extend_from_slice(&self.audio[self.at.min(to)..to]);
            self.at = self.at.max(to);
            Ok(())
        }
    }

    /// The whole listener on the real model: a recording of the phrase, played at its own pace
    /// after other speech, wakes the page once with the default settings.
    #[test]
    fn the_listener_wakes_the_page_on_hey_nova() {
        let Some(dir) = models(WORD_FILE) else { return };
        let mut p = Pipeline::load(&dir).expect("the models load");
        let mut audio = wav("speech.wav");
        let speech = audio.len();
        audio.extend(wav("hey-nova-1.wav"));
        audio.extend(vec![0.0; MIC_RATE as usize / 2]);
        let total = Duration::from_secs_f64(audio.len() as f64 / f64::from(MIC_RATE));
        let wake = Wake::default();
        let fired: Arc<Mutex<Vec<Duration>>> = Arc::default();
        let (f, t0) = (fired.clone(), Instant::now());
        wake.watch(Box::new(move |e| {
            if e == WakeEvent::Wake {
                lock(&f).push(t0.elapsed());
            }
            true
        }));
        let stop = AtomicBool::new(false);
        let stats = std::thread::scope(|s| {
            let th = s.spawn(|| {
                let mut ears = Replay { audio, at: 0, since: None };
                listen(&wake.shared, &stop, &|| false, Cfg::of(&NovaWake::default()), &mut ears, &mut p)
            });
            std::thread::sleep(total + Duration::from_millis(600));
            stop.store(true, Ordering::Release);
            th.join().unwrap()
        });
        let fired = lock(&fired).clone();
        assert_eq!(fired.len(), 1, "one wake: {fired:?}");
        let said_from = Duration::from_secs_f64(speech as f64 / f64::from(MIC_RATE));
        assert!(fired[0] > said_from, "not during the other speech: {fired:?}");
        assert_eq!((stats.wakes, wake.shared.wakes.load(Ordering::Acquire)), (1, 1));
        assert!(stats.top > 0.9, "the highest score was {}", stats.top);
    }

    /// The microphone's whole path on the real model: the phrase as a 48 kHz stereo 16-bit
    /// device brings it (10 ms at a time into the ring), taken every 60 ms, resampled to 16 kHz
    /// and scored. It wakes once, and nothing is lost on the way.
    #[test]
    fn the_phrase_wakes_through_the_48_khz_ring_and_the_resampler() {
        let Some(dir) = models(WORD_FILE) else { return };
        let mut p = Pipeline::load(&dir).expect("the models load");
        let mut said = vec![0.0; MIC_RATE as usize / 2];
        said.extend(wav("hey-nova-1.wav"));
        said.extend(vec![0.0; MIC_RATE as usize]);
        // what the device hears: 48 kHz, -1..1
        let unit: Vec<f32> = said.iter().map(|s| s / 32768.0).collect();
        let mut hi = Vec::new();
        nova_audio::Rate::new(MIC_RATE, 48_000).unwrap().push(&unit, &mut hi);
        assert!(hi.len() > unit.len() * 3 - 4800, "{} from {}", hi.len(), unit.len());
        let ring = Ring::new(48_000 * RING_SECS);
        let mut rate = nova_audio::Rate::new(48_000, MIC_RATE).unwrap();
        let (mut tail, mut raw, mut res, mut out) = (0usize, Vec::new(), Vec::new(), Vec::new());
        let mut core = Core::new(Cfg::of(&NovaWake::default()));
        core.fresh(&mut p);
        let (mut wakes, mut lost, mut heard, t) = (0, 0, 0, Instant::now());
        for (i, block) in hi.chunks(480).enumerate() {
            let stereo: Vec<i16> = block.iter().flat_map(|s| [(s * 32767.0) as i16; 2]).collect();
            ring.write::<i16>(&stereo, 2);
            if i % 6 == 5 {
                out.clear();
                lost += pull(&ring, &mut tail, &mut rate, &mut raw, &mut res, &mut out);
                heard += out.len();
                if core.hear(&out, &mut p, t).unwrap().is_some() {
                    wakes += 1;
                    core.fresh(&mut p);
                }
            }
        }
        assert_eq!(lost, 0);
        assert!(heard > said.len() - CHUNK * 2, "{heard} of {} samples came through", said.len());
        assert_eq!(wakes, 1, "the highest score was {}", core.stats.top);
        assert!(core.stats.top > 0.9, "{}", core.stats.top);
    }

    /// What a wake's talk has to bridge on this PC: how long the talk's speaker and microphone
    /// take to open and to bring the first frame (the page's part, from the wake event to
    /// `nova_start`, comes on top; the app's log has the whole of it as `since_wake_ms`).
    /// Before the hand-over all of it was lost; now the listener keeps hearing until the talk's
    /// microphone brings its first frame. Opens the default devices, plays nothing, keeps nothing: by hand
    /// only (`-- --ignored --nocapture --test-threads=1`).
    #[test]
    #[ignore]
    fn the_gap_a_wake_talk_bridges() {
        use nova_audio::{Mic, Speaker};
        let t = Instant::now();
        let mut spk = nova_audio::CpalSpeaker::new();
        if let Err(e) = spk.start(None) {
            eprintln!("SKIPPED: no speaker ({e})");
            return;
        }
        let spk_ms = t.elapsed().as_millis();
        let (tx, mut rx) = tokio::sync::mpsc::channel(64);
        let mut mic = nova_audio::CpalMic::new();
        if let Err(e) = mic.start(None, tx) {
            spk.stop();
            eprintln!("SKIPPED: no microphone ({e})");
            return;
        }
        let open_ms = t.elapsed().as_millis();
        let first = rx.blocking_recv().is_some();
        let frame_ms = t.elapsed().as_millis();
        mic.stop();
        spk.stop();
        assert!(first, "the microphone brought a frame");
        println!(
            "wake gap: speaker open {spk_ms} ms, microphone open at {open_ms} ms, its first 40 ms frame at {frame_ms} ms; \
             before the hand-over everything said until then was lost (plus the listener's poll, up to {} ms), now nothing",
            POLL.as_millis()
        );
    }

    /// This process's CPU time so far (all its threads).
    fn cpu_time() -> Duration {
        use windows::Win32::Foundation::FILETIME;
        use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
        let (mut made, mut ended, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
        // SAFETY: the pseudo handle of this process is always valid, and the four times are ours.
        unsafe { GetProcessTimes(GetCurrentProcess(), &mut made, &mut ended, &mut kernel, &mut user) }.expect("process times");
        let ticks = |f: FILETIME| (u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime);
        Duration::from_nanos((ticks(kernel) + ticks(user)) * 100)
    }

    fn cpus() -> usize {
        std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1)
    }

    /// The models' cost: a minute of audio through them, as the process's CPU time (every thread
    /// the models use) against that minute. Run with `-- --ignored --nocapture --test-threads=1`
    /// on a release build.
    #[test]
    #[ignore]
    fn the_models_cost_little() {
        let Some(dir) = models(WORD_FILE) else { return };
        let t = Instant::now();
        let mut p = Pipeline::load(&dir).expect("the models load");
        let load = t.elapsed();
        let mut audio = Vec::new();
        while audio.len() < MIC_RATE as usize * 60 {
            audio.extend(wav("speech.wav"));
            audio.extend(noise(MIC_RATE as usize, 1500.0));
        }
        audio.truncate(MIC_RATE as usize * 60);
        let (t, c) = (Instant::now(), cpu_time());
        let n = scores(&mut p, &audio).len();
        let (wall, cpu) = (t.elapsed(), cpu_time() - c);
        let core = cpu.as_secs_f64() / 60.0 * 100.0;
        println!(
            "wake models: load {} ms; {n} chunks, {} us wall and {} us CPU a chunk; {core:.2}% of one core, {:.3}% of {} logical processors",
            load.as_millis(),
            wall.as_micros() / n as u128,
            cpu.as_micros() / n as u128,
            core / cpus() as f64,
            cpus()
        );
        assert!(core / (cpus() as f64) < 1.0, "over 1% of the machine");
    }

    /// The whole listener's cost on the real microphone (capture, mixing, resampling, the
    /// models): half a minute of whatever the room sounds like, never kept or printed. Opens
    /// the default microphone, so it runs only by hand: `-- --ignored --nocapture
    /// --test-threads=1` on a release build.
    #[test]
    #[ignore]
    fn the_listener_costs_little_on_the_real_microphone() {
        let Some(dir) = models(WORD_FILE) else { return };
        let mut p = Pipeline::load(&dir).expect("the models load");
        let wake = Wake::default();
        let stop = AtomicBool::new(false);
        let secs = 30;
        let (stats, wall, cpu, state) = std::thread::scope(|s| {
            let th = s.spawn(|| {
                let mut ears = MicEars::new(None);
                listen(&wake.shared, &stop, &|| false, Cfg::of(&NovaWake::default()), &mut ears, &mut p)
            });
            // the device opens first; then the cost of listening alone is counted
            std::thread::sleep(Duration::from_secs(2));
            let state = state_word(wake.shared.state.load(Ordering::Acquire));
            let (t, c) = (Instant::now(), cpu_time());
            std::thread::sleep(Duration::from_secs(secs));
            let (wall, cpu) = (t.elapsed(), cpu_time() - c);
            stop.store(true, Ordering::Release);
            (th.join().unwrap(), wall, cpu, state)
        });
        if state != "listening" {
            eprintln!("SKIPPED: no microphone to listen with (state {state})");
            return;
        }
        let core = cpu.as_secs_f64() / wall.as_secs_f64() * 100.0;
        println!(
            "wake listener: {} chunks in {} s, highest score {:.2}, wakes {}; {} ms CPU = {core:.2}% of one core, {:.3}% of {} logical processors",
            stats.chunks,
            secs + 2,
            stats.top,
            stats.wakes,
            cpu.as_millis(),
            core / cpus() as f64,
            cpus()
        );
        let want = (secs + 2) * 1000 / 80;
        assert!(stats.chunks > want * 9 / 10 && stats.chunks <= want + 2, "{} chunks for {} s", stats.chunks, secs + 2);
        assert!(core / (cpus() as f64) < 1.0, "over 1% of the machine");
    }

    // ---- keep_sound ------------------------------------------------------------------------

    fn keeping() -> Cfg {
        Cfg { keep_sound: true, ..cfg(0.5, 3, 2000) }
    }

    #[test]
    fn the_heard_ring_keeps_the_last_2_5_seconds_in_order_across_wraps() {
        let mut core = Core::new(keeping());
        let mut s = Script::new(&[]);
        let t = Instant::now();
        assert!(core.kept().is_empty());
        // 3 chunks of ramp (less than 2.5 s): all of it, in order
        let a: Vec<f32> = (0..1000).map(|i| i as f32).collect();
        core.hear(&a, &mut s, t).unwrap();
        assert_eq!(core.kept(), a);
        // far more than the ring, in odd pieces: exactly the last HEARD_SAMPLES
        let n = HEARD_SAMPLES * 2 + 777;
        let all: Vec<f32> = (0..n).map(|i| i as f32).collect();
        let mut core = Core::new(keeping());
        for piece in all.chunks(3001) {
            core.hear(piece, &mut s, t).unwrap();
        }
        assert_eq!(core.kept(), all[n - HEARD_SAMPLES..]);
        assert_eq!(HEARD_SAMPLES, 40_000);
    }

    #[test]
    fn the_heard_ring_is_not_filled_when_the_switch_is_off() {
        let mut core = Core::new(cfg(0.5, 3, 2000));
        let mut s = Script::new(&[]);
        core.hear(&vec![1.0; 5000], &mut s, Instant::now()).unwrap();
        assert!(core.kept().is_empty());
    }

    #[test]
    fn the_wav_is_16_khz_mono_16_bit_pcm() {
        let w = wav_bytes(&[0.0, 1.0, -1.0, 40000.0, -40000.0]);
        assert_eq!(&w[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(w[4..8].try_into().unwrap()), 36 + 10);
        assert_eq!(&w[8..16], b"WAVEfmt ");
        assert_eq!(u32::from_le_bytes(w[16..20].try_into().unwrap()), 16);
        assert_eq!(u16::from_le_bytes(w[20..22].try_into().unwrap()), 1, "PCM");
        assert_eq!(u16::from_le_bytes(w[22..24].try_into().unwrap()), 1, "mono");
        assert_eq!(u32::from_le_bytes(w[24..28].try_into().unwrap()), 16_000);
        assert_eq!(u32::from_le_bytes(w[28..32].try_into().unwrap()), 32_000, "byte rate");
        assert_eq!(u16::from_le_bytes(w[32..34].try_into().unwrap()), 2, "block align");
        assert_eq!(u16::from_le_bytes(w[34..36].try_into().unwrap()), 16);
        assert_eq!(&w[36..40], b"data");
        assert_eq!(u32::from_le_bytes(w[40..44].try_into().unwrap()), 10);
        let pcm: Vec<i16> = w[44..].chunks(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
        assert_eq!(pcm, [0, 1, -1, i16::MAX, i16::MIN]);
    }

    #[test]
    fn a_kept_sound_is_written_into_the_heard_folder_and_the_oldest_are_pruned() {
        let tmp = tempfile::tempdir().unwrap();
        let heard = tmp.path().join("wake").join("heard");
        for i in 0..(HEARD_KEEP + 5) {
            let n = keep_heard(&heard, &format!("20261210-1200{i:02}-99.wav"), &[1.0, 2.0]).unwrap();
            assert_eq!(n, (i + 1).min(HEARD_KEEP));
        }
        let mut names: Vec<String> = std::fs::read_dir(&heard).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names.len(), HEARD_KEEP);
        assert_eq!(names[0], "20261210-120005-99.wav", "the newest 20 by name stay");
        assert_eq!(names[HEARD_KEEP - 1], format!("20261210-1200{:02}-99.wav", HEARD_KEEP + 4));
        // other files are never touched
        std::fs::write(heard.join("notes.txt"), "x").unwrap();
        keep_heard(&heard, "20261210-130000-50.wav", &[0.0]).unwrap();
        assert!(heard.join("notes.txt").exists());
        assert_eq!(std::fs::read(heard.join("20261210-130000-50.wav")).unwrap().len(), 46);
    }

    #[test]
    fn the_name_has_the_time_and_the_score_in_percent() {
        // 2026-12-10 12:34:56 UTC
        assert_eq!(heard_name(1_796_906_096, 0.996), "20261210-123456-99.wav");
        assert_eq!(heard_name(0, 1.0), "19700101-000000-100.wav");
    }

    #[test]
    fn keep_sound_reaches_the_listener_settings() {
        assert!(!Cfg::of(&NovaWake::default()).keep_sound);
        assert!(Cfg::of(&NovaWake { keep_sound: true, ..NovaWake::default() }).keep_sound);
    }
}
