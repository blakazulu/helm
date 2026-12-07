//! "Hey Nova": the wake word listener.
//!
//! While the switch in Settings > Nova is on, one thread keeps the microphone open (shared mode,
//! through cpal), resamples it to 16 kHz and runs openWakeWord's three small ONNX models on every
//! 80 ms of it, in pure Rust (tract): `melspectrogram.onnx` (audio to 32 mel bins, 8 frames per
//! 80 ms), `embedding_model.onnx` (the last 76 mel frames to 96 numbers) and the word's
//! classifier `hey_nova.onnx` (the last 16 embeddings to a score from 0 to 1). A score at or
//! over the threshold for `patience` frames in a row is a wake: the page gets one event and
//! starts the same talk a click does. Nothing here talks to the network, and no audio is kept,
//! logged or written: the log gets counts, rounded scores, timings and states only.
//!
//! The models are not part of Helm (the word's model is trained on non-commercial data, so it
//! is neither in the repo nor in the installer): Helm looks for the three files in
//! `<app data>\wake\`, and the switch says so when one is missing.
//!
//! Off costs nothing: no thread, no stream, no models in memory. The listener closes the
//! microphone while a talk or a sample runs (`Nova::busy`: the talk owns it), while the page
//! holds it (Claude's dictation records, Nova is switched off, the tour) and for
//! `refractory_ms` after a wake, and starts clean when it opens it again. The audio callback
//! only mixes to mono into a fixed ring (no lock, no allocation); the thread does the rest, at
//! a priority below normal.
//!
//! The pure parts carry the tests: `Pipeline` (against the real models when they are in
//! `tests/fixtures/wake/models`, a folder git ignores; without them those tests skip and say
//! so), `Detector`, `Core` (threshold, patience, the quiet time after a wake, pauses), `Ring`
//! and the model folder check. Sandbox mode never opens a microphone: its ears hear only what
//! `nova_wake_feed` feeds them, and with `HELM_E2E_WAKE=1` a loud feed stands in for the phrase
//! (`LevelScorer`), so the tests reach the wake without the models.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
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

/// The folder of the models inside Helm's data folder.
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
        threshold: w.threshold.clamp(5, 99),
        patience: w.patience.clamp(1, 10),
        refractory_ms: w.refractory_ms.clamp(500, 10_000),
    }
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
}

impl Cfg {
    pub fn of(w: &NovaWake) -> Cfg {
        let w = clean(w.clone());
        Cfg {
            threshold: f32::from(w.threshold) / 100.0,
            patience: w.patience,
            refractory: Duration::from_millis(u64::from(w.refractory_ms)),
        }
    }
}

/// `<app data>\wake`: where Helm looks for the three model files.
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

// ---- the models -----------------------------------------------------------------------------

/// What scores 80 ms of audio.
pub trait Scorer {
    /// `chunk`: `CHUNK` samples at 16 kHz in 16-bit scale. The score, 0 to 1.
    fn score(&mut self, chunk: &[f32]) -> Result<f32, String>;
    /// Forgets everything heard.
    fn reset(&mut self);
}

type Plan = Arc<TypedRunnableModel>;

/// A short reason for the log and the page: the file's name and the first line of what went
/// wrong (never a path).
fn model_err(name: &str, e: impl std::fmt::Display) -> String {
    let text = e.to_string();
    let line: String = text.lines().next().unwrap_or("").chars().take(160).collect();
    format!("EWAKE: {name}: {line}")
}

fn plan(dir: &Path, name: &str, shape: &[usize]) -> Result<Plan, String> {
    tract_onnx::onnx()
        .model_for_path(dir.join(name))
        .and_then(|m| m.with_input_fact(0, f32::fact(shape).into()))
        .and_then(|m| m.into_optimized())
        .and_then(|m| m.into_runnable())
        .map_err(|e| model_err(name, e))
}

/// How many embeddings the classifier in `file` looks at (its input is `[1, n, 96]`).
fn word_frames(file: &Path) -> usize {
    tract_onnx::onnx()
        .model_for_path(file)
        .ok()
        .and_then(|m| m.input_fact(0).ok().and_then(|f| f.shape.concretize()))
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
        let n = word_frames(&dir.join(word));
        let mut p = Pipeline {
            mel: plan(dir, MEL_FILE, &[1, LOOKBACK + CHUNK])?,
            emb: plan(dir, EMB_FILE, &[1, MEL_WIN, MEL_BINS, 1])?,
            word: plan(dir, word, &[1, n, EMB])?,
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

/// Sandbox mode's stand-in for the models (`HELM_E2E_WAKE=1`): the score is the chunk's peak,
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
    pub stats: Stats,
}

impl Core {
    pub fn new(cfg: Cfg) -> Core {
        Core { cfg, det: Detector::new(cfg), acc: Vec::with_capacity(CHUNK * 4), quiet_until: None, stats: Stats::default() }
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
    /// on a wake: the rest of what was heard is dropped and the quiet time starts at `now`.
    pub fn hear(&mut self, samples: &[f32], scorer: &mut dyn Scorer, now: Instant) -> Result<Option<f32>, String> {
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
                self.acc.clear();
                self.quiet_until = Some(now + self.cfg.refractory);
                return Ok(Some(score));
            }
        }
        self.acc.drain(..at);
        Ok(None)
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
    /// device is gone.
    fn read(&mut self, out: &mut Vec<f32>) -> Result<(), String>;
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

/// The real microphone: the one Nova listens with (Settings > Nova), in shared mode.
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
        self.open = Some(MicOpen { _stream: stream, ring, tail: 0, rate: resampler, lost });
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
        self.raw.clear();
        self.lost_samples += o.ring.read(&mut o.tail, &mut self.raw) as u64;
        self.res.clear();
        o.rate.push(&self.raw, &mut self.res);
        // the models take 16-bit values
        out.extend(self.res.iter().map(|s| (s * 32767.0).round().clamp(-32768.0, 32767.0)));
        Ok(())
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

fn state_word(s: u8) -> &'static str {
    match s {
        ST_STARTING => "starting",
        ST_LISTENING => "listening",
        ST_PAUSED => "paused",
        ST_NOMIC => "nomic",
        ST_ERROR => "error",
        _ => "off",
    }
}

/// What Settings > Nova shows of the wake word.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WakeInfo {
    /// The switch.
    pub on: bool,
    /// The three model files are there.
    pub installed: bool,
    /// The ones that are not, by file name.
    pub missing: Vec<&'static str>,
    /// `off`, `nomodel` (on, files missing), `starting`, `listening`, `paused` (a talk, the
    /// page's hold, the quiet time after a wake), `nomic`, `error` (the models did not load).
    pub state: &'static str,
    /// Wakes since Helm started.
    pub wakes: u32,
}

/// What the listener thread and the commands share.
struct Shared {
    /// The page says not now (Claude's dictation records, Nova is off, the tour).
    hold: AtomicBool,
    state: AtomicU8,
    wakes: AtomicU32,
    sink: Mutex<Option<Sink>>,
    /// Sandbox mode's audio (`nova_wake_feed`).
    feed: Arc<Mutex<VecDeque<f32>>>,
}

impl Shared {
    fn set_state(&self, s: u8) -> bool {
        self.state.swap(s, Ordering::AcqRel) != s
    }

    /// A wake: counted, logged (the score rounded) and told to the page.
    fn fire(&self, score: f32) {
        let wakes = self.wakes.fetch_add(1, Ordering::AcqRel) + 1;
        let mut sink = lock(&self.sink);
        let told = sink.as_mut().is_some_and(|s| s(WakeEvent::Wake));
        if !told {
            *sink = None;
        }
        tracing::info!(area = "nova", score = round2(score), wakes, told, "nova wake");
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
                sink: Mutex::new(None),
                feed: Arc::new(Mutex::new(VecDeque::new())),
            }),
            run: Mutex::new(None),
        }
    }
}

/// The files Helm would load: sandbox mode with `HELM_E2E_WAKE=1` needs none.
fn missing_now() -> Vec<&'static str> {
    if e2e::fake_wake() { Vec::new() } else { missing_in(&dir()) }
}

impl Wake {
    /// The page's channel for wakes (a new one replaces the old).
    pub fn watch(&self, sink: Sink) {
        *lock(&self.shared.sink) = Some(sink);
    }

    /// The page says not now (true) or go on (false). Answers whether that changed anything.
    pub fn hold(&self, on: bool) -> bool {
        let changed = self.shared.hold.swap(on, Ordering::AcqRel) != on;
        if changed {
            self.nudge();
        }
        changed
    }

    /// Wakes the thread so it looks at once (a hold, a stop).
    fn nudge(&self) {
        if let Some(r) = lock(&self.run).as_ref() {
            r.thread.thread().unpark();
        }
    }

    /// The switch, the files and the listener's state.
    pub fn info(&self) -> WakeInfo {
        let on = settings::load().nova_wake.on;
        let missing = missing_now();
        let installed = missing.is_empty();
        let running = lock(&self.run).as_ref().is_some_and(|r| !r.thread.is_finished());
        let st = self.shared.state.load(Ordering::Acquire);
        let state = if !on {
            "off"
        } else if !installed {
            "nomodel"
        } else if running || st == ST_ERROR {
            state_word(st)
        } else {
            "off"
        };
        WakeInfo { on, installed, missing, state, wakes: self.shared.wakes.load(Ordering::Acquire) }
    }

    /// Saves the switch. Turning it on without the model files is refused (`ENOMODEL`).
    pub fn set(&self, on: bool, busy: Busy) -> Result<WakeInfo, String> {
        if on && !missing_now().is_empty() {
            return Err("ENOMODEL".into());
        }
        settings::update(|s| {
            s.nova_wake.on = on;
            Ok(())
        })?;
        Ok(self.apply(busy, false))
    }

    /// Starts or stops the listener by the settings file and the model files; `restart` starts
    /// a running one again (the microphone changed).
    pub fn apply(&self, busy: Busy, restart: bool) -> WakeInfo {
        let w = clean(settings::load().nova_wake);
        let want = w.on && missing_now().is_empty();
        let mut run = lock(&self.run);
        let alive = run.as_ref().is_some_and(|r| !r.thread.is_finished());
        if alive && want && !restart {
            drop(run);
            return self.info();
        }
        if let Some(r) = run.take() {
            r.stop.store(true, Ordering::Release);
            r.thread.thread().unpark();
            let _ = r.thread.join();
        }
        if want {
            self.shared.set_state(ST_STARTING);
            let stop = Arc::new(AtomicBool::new(false));
            let (shared, flag, cfg) = (self.shared.clone(), stop.clone(), Cfg::of(&w));
            let spawned = std::thread::Builder::new().name("nova-wake".into()).spawn(move || {
                let sandbox = e2e::active();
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
                        below_normal();
                        listen(&shared, &flag, &*busy, cfg, ears.as_mut(), scorer.as_mut());
                    }
                    Err(e) => {
                        shared.set_state(ST_ERROR);
                        tracing::warn!(area = "nova", reason = e.as_str(), "nova wake models did not load");
                    }
                }
            });
            match spawned {
                Ok(thread) => *run = Some(Running { stop, thread }),
                Err(e) => {
                    self.shared.set_state(ST_ERROR);
                    tracing::warn!(area = "nova", reason = e.to_string().as_str(), "nova wake thread did not start");
                }
            }
        } else {
            self.shared.set_state(ST_OFF);
        }
        drop(run);
        self.info()
    }

    /// Helm is closing: the listener ends.
    pub fn stop(&self) {
        if let Some(r) = lock(&self.run).take() {
            r.stop.store(true, Ordering::Release);
            r.thread.thread().unpark();
            let _ = r.thread.join();
        }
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
        self.nudge();
        Ok(())
    }
}

/// The listener's thread runs below normal priority: it never competes with the terminals.
fn below_normal() {
    use windows::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
    // SAFETY: the pseudo handle of the calling thread is always valid.
    let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL) };
}

/// The listener's loop: opens the microphone while it may listen, scores what it hears, fires
/// on a wake, and closes it while something blocks it. Ends when `stop` is set or the models
/// fail; answers what it did.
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
    let mut retry_at: Option<Instant> = None;
    let mut buf: Vec<f32> = Vec::with_capacity(MIC_RATE as usize);
    let mut logged = Stats::default();
    // the counts since the last such line: chunks, the highest score, the models' time per chunk
    let mut report = |core: &mut Core, stopped: bool| {
        let s = core.stats;
        let chunks = s.chunks - logged.chunks;
        let chunk_us = if chunks == 0 { 0 } else { ((s.spent - logged.spent).as_micros() / u128::from(chunks)) as u64 };
        let (wakes, peak) = (s.wakes, round2(s.peak));
        if stopped {
            tracing::info!(area = "nova", chunks, wakes, peak, chunk_us, "nova wake stopped");
        } else {
            tracing::info!(area = "nova", chunks, wakes, peak, chunk_us, "nova wake paused");
        }
        core.stats.peak = 0.0;
        logged = core.stats;
    };
    while !stop.load(Ordering::Acquire) {
        let now = Instant::now();
        let blocked = shared.hold.load(Ordering::Acquire) || busy();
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
            report(&mut core, false);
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
            retry_at = Some(Instant::now() + RETRY);
            shared.set_state(ST_NOMIC);
            tracing::warn!(area = "nova", reason = e.as_str(), "nova wake lost the microphone");
            continue;
        }
        match core.hear(&buf, scorer, Instant::now()) {
            Ok(Some(score)) => {
                // the talk the page starts now owns the microphone
                ears.close();
                open = false;
                shared.fire(score);
                shared.set_state(ST_PAUSED);
                report(&mut core, false);
            }
            Ok(None) => {}
            Err(e) => {
                shared.set_state(ST_ERROR);
                tracing::warn!(area = "nova", reason = e.as_str(), "nova wake models failed");
                break;
            }
        }
    }
    if open {
        ears.close();
    }
    if shared.state.load(Ordering::Acquire) != ST_ERROR {
        shared.set_state(ST_OFF);
    }
    report(&mut core, true);
    core.stats
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(threshold: f32, patience: u8, refractory_ms: u64) -> Cfg {
        Cfg { threshold, patience, refractory: Duration::from_millis(refractory_ms) }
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
    fn settings_stay_within_their_limits() {
        let d = NovaWake::default();
        assert!(!d.on, "off by default");
        assert_eq!((d.threshold, d.patience, d.refractory_ms), (50, 3, 2000));
        assert_eq!(clean(d.clone()), d);
        let wild = clean(NovaWake { on: true, threshold: 0, patience: 0, refractory_ms: 0 });
        assert_eq!((wild.threshold, wild.patience, wild.refractory_ms), (5, 1, 500));
        let wild = clean(NovaWake { on: true, threshold: 255, patience: 200, refractory_ms: u32::MAX });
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
        assert!(e.starts_with("EWAKE: "), "{e}");
        assert!(!e.contains(&*dir.path().to_string_lossy()), "the reason names the file, never its path: {e}");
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
            assert_eq!(e, WakeEvent::Wake);
            f.fetch_add(1, Ordering::AcqRel);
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
    /// files are not in the repo. `HELM_WAKE_MODELS` names another folder.
    fn models(word: &str) -> Option<PathBuf> {
        let dir = std::env::var_os("HELM_WAKE_MODELS").map(PathBuf::from).unwrap_or_else(|| fixtures().join("models"));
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
            assert_eq!(e, WakeEvent::Wake);
            lock(&f).push(t0.elapsed());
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
                below_normal();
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
}
