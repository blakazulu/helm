//! Nova's microphone and speaker. Rust owns both: the microphone is captured through cpal
//! (WASAPI on Windows), mixed down to mono and resampled to 16 kHz in 640-sample (40 ms)
//! frames for Gemini Live; Gemini's 24 kHz replies are resampled to the speaker's rate and
//! played on every channel. `BargeGate` keeps the speaker's echo out of the microphone and
//! lets a real voice cut a reply short.
//!
//! The pure parts (`level`, `BargeGate`, `choose`, `Capture`, `Playback`) carry the tests; the
//! cpal parts are thin and need hardware, so no test opens a real device. Every cpal stream
//! lives on its own thread (cpal streams are not `Send` on every host) and only between
//! `start` and `stop`. Device names never go to the log: counts, rates and failure kinds only.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc as smpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample};
use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{Fft, FixedSync, Resampler};
use serde::Serialize;
use tokio::sync::mpsc;

/// What Gemini Live hears: 16 kHz mono.
pub const MIC_RATE: u32 = 16_000;
/// One microphone frame: 40 ms at 16 kHz.
pub const FRAME: usize = 640;
const FRAME_MS: u64 = 40;
/// What Gemini Live speaks: 24 kHz mono.
pub const SPEAKER_RATE: u32 = 24_000;
/// A voice at least this loud (`level`), and `ECHO_MARGIN` over the echo the gate learned,
/// while Nova talks may cut her short...
pub const BARGE_LEVEL: f32 = 0.55;
/// ...when it lasts this long (short dips allowed, `BARGE_SHARE`).
pub const BARGE_MS: u32 = 250;
/// How much louder than the learned echo a barge must be.
pub const ECHO_MARGIN: f32 = 0.15;
/// The gate learns the echo over the first this-long of each playback (no barge meanwhile).
pub const LEARN_MS: u32 = 300;
/// After that, the echo estimate falls this much a second toward the quieter levels it hears.
pub const ECHO_DECAY: f32 = 0.1;
/// A barge needs the voice for at least this share of its time.
const BARGE_SHARE: f32 = 0.8;
/// The microphone stays held this long after playback ends (the room's echo dies down).
pub const TAIL_MS: u32 = 300;
/// A voice is at least this much over the noise floor (`NoiseFloor`).
pub const VOICE_MARGIN: f32 = 0.12;
/// The noise floor rises at most this much a second (it falls at once).
pub const FLOOR_RISE: f32 = 0.05;
/// How long `start` waits for a device to open.
const START_WAIT: Duration = Duration::from_secs(10);

/// What the microphone sends to the session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MicEvent {
    /// 640 samples at 16 kHz, mono, and when it was captured (its end; tokio's clock, which is
    /// the system's outside a paused test runtime).
    Frame(Vec<i16>, tokio::time::Instant),
    /// The device stopped working (unplugged, taken away); sent once.
    Lost,
}

/// Which device `start` opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeviceUse {
    /// The one the user picked (or the Windows default, when nothing was picked).
    Picked,
    /// The Windows default, because the picked one is missing.
    Default,
}

pub trait Mic: Send {
    /// Opens the device (`None` = the Windows default) and sends frames to `out` until `stop`.
    /// `Err("ENOMIC")` when there is no microphone at all.
    fn start(&mut self, device: Option<&str>, out: mpsc::Sender<MicEvent>) -> Result<DeviceUse, String>;
    /// Closes the device; nothing keeps running. Safe to call when not started.
    fn stop(&mut self);
}

pub trait Speaker: Send {
    /// Opens the device (`None` = the Windows default). `Err("ENOSPEAKER")` when there is none.
    fn start(&mut self, device: Option<&str>) -> Result<DeviceUse, String>;
    /// Queues 24 kHz mono samples to play.
    fn push(&self, pcm24k: &[i16]);
    /// Drops everything still queued (barge-in, interruption).
    fn flush(&self);
    /// Something is queued or still sounding.
    fn playing(&self) -> bool;
    /// The level of what is sounding now, 0..1 (`level`).
    fn level(&self) -> f32;
    /// Closes the device; nothing keeps running. Safe to call when not started.
    fn stop(&mut self);
    /// The reply ended: what still waits in the resampler plays (padded with silence), and
    /// nothing of it is left to start the next reply.
    fn end_turn(&self) {}
    /// The device stopped working (unplugged, taken away) since `start`.
    fn lost(&self) -> bool {
        false
    }
}

/// The audio devices, by name, for Settings > Nova.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Devices {
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
}

// ---- levels ---------------------------------------------------------------------------------

/// The RMS level of 16-bit samples in dBFS, mapped -60..0 dB to 0..1 (clamped).
pub fn level(pcm: &[i16]) -> f32 {
    if pcm.is_empty() {
        return 0.0;
    }
    let sum: f64 = pcm.iter().map(|&s| (s as f64 / 32767.0).powi(2)).sum();
    level_of_rms((sum / pcm.len() as f64).sqrt() as f32)
}

/// `level` for samples in -1..1 (the callback computes it inline; the tests check they agree).
#[cfg(test)]
fn level_f32(pcm: &[f32]) -> f32 {
    if pcm.is_empty() {
        return 0.0;
    }
    let sum: f32 = pcm.iter().map(|s| s * s).sum();
    level_of_rms((sum / pcm.len() as f32).sqrt())
}

/// An RMS (1.0 = full scale) in dBFS, mapped -60..0 to 0..1.
fn level_of_rms(rms: f32) -> f32 {
    if rms <= 0.0 || !rms.is_finite() {
        return 0.0;
    }
    let db = 20.0 * rms.log10();
    ((db + 60.0) / 60.0).clamp(0.0, 1.0)
}

// ---- echo and barge-in ----------------------------------------------------------------------

/// What to do with one microphone frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Gate {
    /// Send it to Gemini.
    Send,
    /// Keep it back: it is (or may be) Nova's own voice from the speakers.
    Hold,
    /// The user talks over Nova: cut playback (once), then send.
    Barge,
}

/// Keeps the speaker's echo out of the microphone, and lets a real voice barge in.
/// Rules: not playing and past the tail: `Send`. Playing, or within `TAIL_MS` after playback
/// ends: `Hold`. The gate learns the echo: over the first `LEARN_MS` of each playback (one that
/// starts after the tail) it keeps the loudest level it hears; after that, levels under the
/// barge bar pull the estimate down by at most `ECHO_DECAY` a second (a decaying peak). While
/// playing, a level of at least `max(BARGE_LEVEL, echo + ECHO_MARGIN)` for `BARGE_MS`, with the
/// voice in at least `BARGE_SHARE` of that time (short dips allowed): `Barge` once, then `Send`
/// (no tail: the user is talking) until a new reply plays.
#[derive(Debug, Clone, Default)]
pub struct BargeGate {
    /// The voice's run while playing: its length, and how much of it was over the bar.
    run_ms: u32,
    loud_ms: u32,
    /// What is left of the tail after playback.
    tail_ms: u32,
    /// The user barged into this reply.
    barged: bool,
    /// The echo estimate (a level).
    echo: f32,
    /// What is left of this playback's learning time.
    learn_ms: u32,
}

impl BargeGate {
    pub fn new() -> Self {
        Self::default()
    }

    /// The echo the gate learned (a level; for the log).
    pub fn echo(&self) -> f32 {
        self.echo
    }

    /// One microphone frame: its `level`, whether the speaker is playing, its length in ms.
    pub fn feed(&mut self, mic_level: f32, playing: bool, dt_ms: u32) -> Gate {
        if !playing {
            self.run_ms = 0;
            self.loud_ms = 0;
            if self.barged {
                self.barged = false;
                self.tail_ms = 0;
            }
            if self.tail_ms > 0 {
                self.tail_ms = self.tail_ms.saturating_sub(dt_ms);
                return Gate::Hold;
            }
            return Gate::Send;
        }
        if self.barged {
            return Gate::Send;
        }
        // a playback that starts after the tail (not a gap inside one): learn its echo
        if self.tail_ms == 0 {
            self.learn_ms = LEARN_MS;
        }
        self.tail_ms = TAIL_MS;
        if self.learn_ms > 0 {
            self.learn_ms = self.learn_ms.saturating_sub(dt_ms);
            self.echo = self.echo.max(mic_level);
            return Gate::Hold;
        }
        let bar = BARGE_LEVEL.max(self.echo + ECHO_MARGIN);
        if mic_level >= bar {
            self.run_ms = self.run_ms.saturating_add(dt_ms);
            self.loud_ms = self.loud_ms.saturating_add(dt_ms);
        } else {
            self.echo = mic_level.max(self.echo - ECHO_DECAY * dt_ms as f32 / 1000.0);
            if self.run_ms > 0 {
                self.run_ms = self.run_ms.saturating_add(dt_ms);
                if (self.loud_ms as f32) < BARGE_SHARE * self.run_ms as f32 {
                    self.run_ms = 0;
                    self.loud_ms = 0;
                }
            }
        }
        if self.run_ms >= BARGE_MS && self.loud_ms as f32 >= BARGE_SHARE * self.run_ms as f32 {
            self.run_ms = 0;
            self.loud_ms = 0;
            self.barged = true;
            return Gate::Barge;
        }
        Gate::Hold
    }
}

/// The microphone's noise floor: the level of the quietest recent frames (it starts at 0, falls
/// at once to a quieter frame and rises by at most `FLOOR_RISE` a second, so a voice in the
/// first frames still counts). A voice is a level of at least `max(base, floor + VOICE_MARGIN)`,
/// so a noisy microphone (a fan, a busy room) is not taken for someone talking.
#[derive(Debug, Clone, Default)]
pub struct NoiseFloor {
    floor: f32,
}

impl NoiseFloor {
    pub fn new() -> Self {
        Self::default()
    }

    /// One microphone frame: its `level` and its length in ms.
    pub fn feed(&mut self, level: f32, dt_ms: u32) {
        if level <= self.floor {
            self.floor = level;
        } else {
            self.floor = level.min(self.floor + FLOOR_RISE * dt_ms as f32 / 1000.0);
        }
    }

    pub fn floor(&self) -> f32 {
        self.floor
    }

    /// The level a voice needs: `base` in a quiet room, more over noise.
    pub fn bar(&self, base: f32) -> f32 {
        base.max(self.floor + VOICE_MARGIN)
    }

    pub fn is_voice(&self, level: f32, base: f32) -> bool {
        level >= self.bar(base)
    }
}

// ---- device choice --------------------------------------------------------------------------

/// Which device to open: the picked one when it is there; else the default (or the first one)
/// with `DeviceUse::Default`. Nothing picked is the default with `DeviceUse::Picked`.
/// `Err("ENOMIC")` when there are no devices (the speaker turns it into `ENOSPEAKER`).
pub fn choose(names: &[String], default: Option<&str>, picked: Option<&str>) -> Result<(String, DeviceUse), String> {
    let first = names.first().ok_or_else(|| "ENOMIC".to_string())?;
    let fallback = || default.map(str::to_string).unwrap_or_else(|| first.clone());
    match picked.filter(|p| !p.is_empty()) {
        Some(p) if names.iter().any(|n| n == p) => Ok((p.to_string(), DeviceUse::Picked)),
        Some(_) => Ok((fallback(), DeviceUse::Default)),
        None => Ok((fallback(), DeviceUse::Picked)),
    }
}

// ---- resampling -----------------------------------------------------------------------------

/// Mono samples from one rate to another, in any lengths (rubato's FFT resampler in fixed
/// 10 ms chunks; the rest waits for the next call).
struct Rate {
    fft: Option<Fft<f32>>,
    chunk: usize,
    pending: Vec<f32>,
    out: Vec<f32>,
}

impl Rate {
    fn new(from: u32, to: u32) -> Result<Rate, String> {
        if from == 0 || to == 0 {
            return Err("EAUDIO: a sample rate of 0".into());
        }
        if from == to {
            return Ok(Rate { fft: None, chunk: 0, pending: Vec::new(), out: Vec::new() });
        }
        // 10 ms in, rounded by rubato to fit the ratio exactly (48 kHz to 16 kHz: 480 in, 160 out)
        let fft = Fft::<f32>::new(from as usize, to as usize, (from as usize / 100).max(1), 1, FixedSync::Both)
            .map_err(|e| format!("EAUDIO: no resampler from {from} to {to} Hz ({e})"))?;
        let chunk = fft.input_frames_next();
        let out = vec![0.0; fft.output_frames_max()];
        Ok(Rate { fft: Some(fft), chunk, pending: Vec::with_capacity(chunk * 2), out })
    }

    fn push(&mut self, mono: &[f32], dst: &mut Vec<f32>) {
        let Some(fft) = self.fft.as_mut() else {
            dst.extend_from_slice(mono);
            return;
        };
        self.pending.extend_from_slice(mono);
        let mut at = 0;
        while self.pending.len() - at >= self.chunk {
            let written = {
                let Ok(inp) = InterleavedSlice::new(&self.pending[at..at + self.chunk], 1, self.chunk) else { break };
                let cap = self.out.len();
                let Ok(mut out) = InterleavedSlice::new_mut(&mut self.out[..], 1, cap) else { break };
                match fft.process_into_buffer(&inp, &mut out, None) {
                    Ok((_, n)) => n,
                    Err(_) => break,
                }
            };
            dst.extend_from_slice(&self.out[..written]);
            at += self.chunk;
        }
        self.pending.drain(..at);
    }

    fn reset(&mut self) {
        self.pending.clear();
        if let Some(f) = self.fft.as_mut() {
            f.reset();
        }
    }

    /// Plays out what waits (padded with silence to a whole chunk, plus one chunk of silence
    /// for the filter's delay), then starts clean.
    fn finish(&mut self, dst: &mut Vec<f32>) {
        if self.fft.is_none() || self.pending.is_empty() {
            self.reset();
            return;
        }
        let pad = self.chunk - self.pending.len() + self.chunk;
        self.push(&vec![0.0; pad], dst);
        self.reset();
    }
}

/// The capture path: the device's interleaved samples (any rate, any channels) to 16 kHz mono
/// 640-sample frames.
pub(crate) struct Capture {
    channels: usize,
    rate: Rate,
    mono: Vec<f32>,
    res: Vec<f32>,
    acc: Vec<i16>,
}

impl Capture {
    pub(crate) fn new(device_rate: u32, channels: u16) -> Result<Capture, String> {
        Ok(Capture {
            channels: (channels as usize).max(1),
            rate: Rate::new(device_rate, MIC_RATE)?,
            mono: Vec::new(),
            res: Vec::new(),
            acc: Vec::with_capacity(FRAME),
        })
    }

    /// Adds the device's samples; whole frames go to `frames`.
    pub(crate) fn push(&mut self, interleaved: &[f32], frames: &mut Vec<Vec<i16>>) {
        let ch = self.channels;
        self.mono.clear();
        self.mono.extend(interleaved.chunks_exact(ch).map(|f| f.iter().sum::<f32>() / ch as f32));
        self.res.clear();
        self.rate.push(&self.mono, &mut self.res);
        for &s in &self.res {
            self.acc.push((s * 32767.0).round().clamp(-32768.0, 32767.0) as i16);
            if self.acc.len() == FRAME {
                frames.push(std::mem::replace(&mut self.acc, Vec::with_capacity(FRAME)));
            }
        }
    }
}

/// The playback path: 24 kHz mono to the device's rate (mono; the callback copies it to
/// every channel).
pub(crate) struct Playback {
    rate: Rate,
    f: Vec<f32>,
}

impl Playback {
    pub(crate) fn new(device_rate: u32) -> Result<Playback, String> {
        Ok(Playback { rate: Rate::new(SPEAKER_RATE, device_rate)?, f: Vec::new() })
    }

    pub(crate) fn push(&mut self, pcm24k: &[i16], out: &mut Vec<f32>) {
        self.f.clear();
        self.f.extend(pcm24k.iter().map(|&s| s as f32 / 32768.0));
        self.rate.push(&self.f, out);
    }

    pub(crate) fn reset(&mut self) {
        self.rate.reset();
    }

    /// The end of a reply: the tail plays, nothing waits for the next one.
    pub(crate) fn finish(&mut self, out: &mut Vec<f32>) {
        self.rate.finish(out);
    }
}

// ---- cpal -----------------------------------------------------------------------------------

/// A stream error that ends the device (the others are glitches or a followed default).
fn fatal(kind: cpal::ErrorKind) -> bool {
    !matches!(kind, cpal::ErrorKind::DeviceChanged | cpal::ErrorKind::Xrun | cpal::ErrorKind::RealtimeDenied)
}

fn dev_name(d: &cpal::Device) -> Option<String> {
    d.description().ok().map(|d| d.name().to_string())
}

/// Every audio device by name (unnamed ones left out). Logs the counts only.
pub fn devices() -> Devices {
    let host = cpal::default_host();
    let inputs: Vec<String> = match host.input_devices() {
        Ok(it) => it.filter_map(|d| dev_name(&d)).collect(),
        Err(e) => {
            tracing::warn!(area = "nova", kind = ?e.kind(), "audio inputs not listed");
            Vec::new()
        }
    };
    let outputs: Vec<String> = match host.output_devices() {
        Ok(it) => it.filter_map(|d| dev_name(&d)).collect(),
        Err(e) => {
            tracing::warn!(area = "nova", kind = ?e.kind(), "audio outputs not listed");
            Vec::new()
        }
    };
    tracing::info!(area = "nova", inputs = inputs.len(), outputs = outputs.len(), "audio devices");
    Devices { inputs, outputs }
}

/// The device to open for `picked`, through `choose`.
fn find(input: bool, picked: Option<&str>) -> Result<(cpal::Device, DeviceUse), String> {
    let none = if input { "ENOMIC" } else { "ENOSPEAKER" };
    let host = cpal::default_host();
    let list: Vec<cpal::Device> = if input {
        host.input_devices().map(|it| it.collect()).unwrap_or_default()
    } else {
        host.output_devices().map(|it| it.collect()).unwrap_or_default()
    };
    let default = if input { host.default_input_device() } else { host.default_output_device() };
    let named: Vec<(String, cpal::Device)> =
        list.into_iter().filter_map(|d| dev_name(&d).map(|n| (n, d))).collect();
    let names: Vec<String> = named.iter().map(|(n, _)| n.clone()).collect();
    let default_name = default.as_ref().and_then(dev_name);
    let picked = picked.filter(|p| !p.is_empty());
    let (name, used) = match choose(&names, default_name.as_deref(), picked) {
        Ok(c) => c,
        // no named device; a default without a name can still play
        Err(_) => match default {
            Some(d) => return Ok((d, DeviceUse::Picked)),
            None => return Err(none.into()),
        },
    };
    let by_name = |name: &str, named: Vec<(String, cpal::Device)>| {
        named.into_iter().find(|(n, _)| n == name).map(|(_, d)| d)
    };
    let dev = if picked.is_some() && used == DeviceUse::Picked {
        by_name(&name, named)
    } else {
        default.or_else(|| by_name(&name, named))
    };
    dev.map(|d| (d, used)).ok_or_else(|| none.into())
}

fn build_input<E>(
    dev: &cpal::Device,
    cfg: cpal::StreamConfig,
    fmt: SampleFormat,
    tx: smpsc::SyncSender<Vec<f32>>,
    on_err: E,
) -> Result<cpal::Stream, String>
where
    E: FnMut(cpal::Error) + Send + 'static,
{
    fn go<T, E>(
        dev: &cpal::Device,
        cfg: cpal::StreamConfig,
        tx: smpsc::SyncSender<Vec<f32>>,
        on_err: E,
    ) -> Result<cpal::Stream, cpal::Error>
    where
        T: SizedSample,
        f32: FromSample<T>,
        E: FnMut(cpal::Error) + Send + 'static,
    {
        // the callback only copies; the mic thread mixes and resamples
        dev.build_input_stream::<T, _, _>(
            cfg,
            move |data: &[T], _: &_| {
                let _ = tx.try_send(data.iter().map(|s| s.to_sample::<f32>()).collect());
            },
            on_err,
            None,
        )
    }
    let r = match fmt {
        SampleFormat::F32 => go::<f32, E>(dev, cfg, tx, on_err),
        SampleFormat::I16 => go::<i16, E>(dev, cfg, tx, on_err),
        SampleFormat::I32 => go::<i32, E>(dev, cfg, tx, on_err),
        SampleFormat::U16 => go::<u16, E>(dev, cfg, tx, on_err),
        SampleFormat::U8 => go::<u8, E>(dev, cfg, tx, on_err),
        SampleFormat::I8 => go::<i8, E>(dev, cfg, tx, on_err),
        SampleFormat::F64 => go::<f64, E>(dev, cfg, tx, on_err),
        other => return Err(format!("EMIC: the microphone's sample format is not supported ({other:?})")),
    };
    r.map_err(|e| format!("EMIC: the microphone did not open ({:?})", e.kind()))
}

/// The microphone through cpal.
#[derive(Default)]
pub struct CpalMic {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl CpalMic {
    pub fn new() -> Self {
        Self::default()
    }
}

impl Mic for CpalMic {
    fn start(&mut self, device: Option<&str>, out: mpsc::Sender<MicEvent>) -> Result<DeviceUse, String> {
        self.stop();
        let stop = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = smpsc::sync_channel(1);
        let device = device.map(str::to_string);
        let flag = stop.clone();
        let th = std::thread::Builder::new()
            .name("nova-mic".into())
            .spawn(move || mic_thread(device, out, flag, ready_tx))
            .map_err(|e| format!("EMIC: no thread for the microphone ({e})"))?;
        match ready_rx.recv_timeout(START_WAIT) {
            Ok(Ok(used)) => {
                self.stop = stop;
                self.thread = Some(th);
                Ok(used)
            }
            Ok(Err(e)) => {
                let _ = th.join();
                tracing::warn!(area = "nova", "mic did not start");
                Err(e)
            }
            Err(_) => {
                // stuck in the driver: the thread ends on its own once it returns (it sees the
                // flag, or that nobody waits for it any more); never block the session on it
                stop.store(true, Ordering::Release);
                tracing::warn!(area = "nova", "mic start timed out");
                Err("EMIC: the microphone did not start in time".into())
            }
        }
    }

    fn stop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(th) = self.thread.take() {
            th.thread().unpark();
            let _ = th.join();
        }
    }
}

impl Drop for CpalMic {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Sends `MicEvent::Lost`, waiting for room in a full channel so it is never dropped.
/// False when the receiver is gone or `stop` was set first.
fn deliver_lost(out: &mpsc::Sender<MicEvent>, stop: &AtomicBool) -> bool {
    loop {
        match out.try_send(MicEvent::Lost) {
            Ok(()) => return true,
            Err(mpsc::error::TrySendError::Closed(_)) => return false,
            Err(mpsc::error::TrySendError::Full(_)) => {
                if stop.load(Ordering::Acquire) {
                    return false;
                }
                std::thread::sleep(Duration::from_millis(5));
            }
        }
    }
}

fn mic_thread(
    device: Option<String>,
    out: mpsc::Sender<MicEvent>,
    stop: Arc<AtomicBool>,
    ready: smpsc::SyncSender<Result<DeviceUse, String>>,
) {
    let opened = (|| {
        let (dev, used) = find(true, device.as_deref())?;
        let cfg = dev
            .default_input_config()
            .map_err(|e| format!("EMIC: the microphone has no format ({:?})", e.kind()))?;
        let fmt = cfg.sample_format();
        let config: cpal::StreamConfig = cfg.into();
        let cap = Capture::new(config.sample_rate, config.channels)?;
        let (tx, rx) = smpsc::sync_channel::<Vec<f32>>(64);
        // the callback only raises the flag; the mic thread delivers `Lost` (waiting for room)
        let lost = Arc::new(AtomicBool::new(false));
        let flag = lost.clone();
        let on_err = move |e: cpal::Error| {
            if fatal(e.kind()) && !flag.swap(true, Ordering::AcqRel) {
                tracing::warn!(area = "nova", kind = ?e.kind(), "mic lost");
            }
        };
        let (rate, channels) = (config.sample_rate, config.channels);
        let stream = build_input(&dev, config, fmt, tx, on_err)?;
        stream
            .play()
            .map_err(|e| format!("EMIC: the microphone did not start ({:?})", e.kind()))?;
        tracing::info!(area = "nova", rate, channels, "mic started");
        Ok::<_, String>((stream, cap, rx, used, lost))
    })();
    let (stream, mut cap, rx, used, lost) = match opened {
        Ok(o) => o,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    if ready.send(Ok(used)).is_err() || stop.load(Ordering::Acquire) {
        return; // start gave up waiting
    }
    let (mut sent, mut dropped) = (0u64, 0u64);
    let mut frames = Vec::new();
    let mut lost_sent = false;
    'run: while !stop.load(Ordering::Acquire) {
        if !lost_sent && lost.load(Ordering::Acquire) {
            lost_sent = true;
            if !deliver_lost(&out, &stop) {
                break;
            }
        }
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(buf) => {
                // the buffer just came from the device: its frames end now, 40 ms apart
                let at = tokio::time::Instant::now();
                cap.push(&buf, &mut frames);
                let n = frames.len() as u32;
                for (i, f) in frames.drain(..).enumerate() {
                    let back = Duration::from_millis(FRAME_MS) * (n - 1 - i as u32);
                    match out.try_send(MicEvent::Frame(f, at.checked_sub(back).unwrap_or(at))) {
                        Ok(()) => sent += 1,
                        Err(mpsc::error::TrySendError::Full(_)) => dropped += 1,
                        Err(mpsc::error::TrySendError::Closed(_)) => break 'run,
                    }
                }
            }
            Err(smpsc::RecvTimeoutError::Timeout) => {}
            Err(smpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    drop(stream);
    tracing::info!(area = "nova", frames = sent, dropped, "mic stopped");
}

/// What the speaker's thread, its callback and `push` share.
struct SpkShared {
    queue: Mutex<VecDeque<f32>>,
    play: Mutex<Option<Playback>>,
    level: AtomicU32,
    sounding: AtomicBool,
    pushed: AtomicU64,
    /// The output stream died since `start`.
    lost: AtomicBool,
}

/// The speaker through cpal.
pub struct CpalSpeaker {
    shared: Arc<SpkShared>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Default for CpalSpeaker {
    fn default() -> Self {
        CpalSpeaker {
            shared: Arc::new(SpkShared {
                queue: Mutex::new(VecDeque::new()),
                play: Mutex::new(None),
                level: AtomicU32::new(0),
                sounding: AtomicBool::new(false),
                pushed: AtomicU64::new(0),
                lost: AtomicBool::new(false),
            }),
            stop: Arc::new(AtomicBool::new(false)),
            thread: None,
        }
    }
}

impl CpalSpeaker {
    pub fn new() -> Self {
        Self::default()
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

fn build_output(
    dev: &cpal::Device,
    cfg: cpal::StreamConfig,
    fmt: SampleFormat,
    shared: Arc<SpkShared>,
    on_err: impl FnMut(cpal::Error) + Send + 'static,
) -> Result<cpal::Stream, String> {
    fn go<T, E>(
        dev: &cpal::Device,
        cfg: cpal::StreamConfig,
        shared: Arc<SpkShared>,
        on_err: E,
    ) -> Result<cpal::Stream, cpal::Error>
    where
        T: SizedSample + FromSample<f32>,
        E: FnMut(cpal::Error) + Send + 'static,
    {
        let ch = (cfg.channels as usize).max(1);
        dev.build_output_stream::<T, _, _>(
            cfg,
            move |data: &mut [T], _: &_| {
                let mut q = lock(&shared.queue);
                let (mut sum, mut n, mut any) = (0f32, 0usize, false);
                for frame in data.chunks_mut(ch) {
                    let v = match q.pop_front() {
                        Some(v) => {
                            any = true;
                            v
                        }
                        None => 0.0,
                    };
                    sum += v * v;
                    n += 1;
                    let s = T::from_sample(v);
                    for x in frame {
                        *x = s;
                    }
                }
                drop(q);
                let lv = if n == 0 { 0.0 } else { level_of_rms((sum / n as f32).sqrt()) };
                shared.level.store(lv.to_bits(), Ordering::Relaxed);
                shared.sounding.store(any, Ordering::Release);
            },
            on_err,
            None,
        )
    }
    let r = match fmt {
        SampleFormat::F32 => go::<f32, _>(dev, cfg, shared, on_err),
        SampleFormat::I16 => go::<i16, _>(dev, cfg, shared, on_err),
        SampleFormat::I32 => go::<i32, _>(dev, cfg, shared, on_err),
        SampleFormat::U16 => go::<u16, _>(dev, cfg, shared, on_err),
        SampleFormat::U8 => go::<u8, _>(dev, cfg, shared, on_err),
        SampleFormat::I8 => go::<i8, _>(dev, cfg, shared, on_err),
        SampleFormat::F64 => go::<f64, _>(dev, cfg, shared, on_err),
        other => return Err(format!("ESPEAKER: the speaker's sample format is not supported ({other:?})")),
    };
    r.map_err(|e| format!("ESPEAKER: the speaker did not open ({:?})", e.kind()))
}

impl Speaker for CpalSpeaker {
    fn start(&mut self, device: Option<&str>) -> Result<DeviceUse, String> {
        self.stop();
        let stop = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = smpsc::sync_channel(1);
        let device = device.map(str::to_string);
        let (flag, shared) = (stop.clone(), self.shared.clone());
        let th = std::thread::Builder::new()
            .name("nova-speaker".into())
            .spawn(move || speaker_thread(device, shared, flag, ready_tx))
            .map_err(|e| format!("ESPEAKER: no thread for the speaker ({e})"))?;
        match ready_rx.recv_timeout(START_WAIT) {
            Ok(Ok(used)) => {
                self.stop = stop;
                self.thread = Some(th);
                Ok(used)
            }
            Ok(Err(e)) => {
                let _ = th.join();
                tracing::warn!(area = "nova", "speaker did not start");
                Err(e)
            }
            Err(_) => {
                stop.store(true, Ordering::Release);
                tracing::warn!(area = "nova", "speaker start timed out");
                Err("ESPEAKER: the speaker did not start in time".into())
            }
        }
    }

    fn push(&self, pcm24k: &[i16]) {
        let mut buf = Vec::new();
        match lock(&self.shared.play).as_mut() {
            Some(p) => p.push(pcm24k, &mut buf),
            None => return, // not started
        }
        self.shared.pushed.fetch_add(pcm24k.len() as u64, Ordering::Relaxed);
        lock(&self.shared.queue).extend(buf);
    }

    fn flush(&self) {
        lock(&self.shared.queue).clear();
        if let Some(p) = lock(&self.shared.play).as_mut() {
            p.reset();
        }
    }

    fn playing(&self) -> bool {
        !lock(&self.shared.queue).is_empty() || self.shared.sounding.load(Ordering::Acquire)
    }

    fn level(&self) -> f32 {
        f32::from_bits(self.shared.level.load(Ordering::Relaxed))
    }

    fn stop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(th) = self.thread.take() {
            th.thread().unpark();
            let _ = th.join();
        }
    }

    fn end_turn(&self) {
        let mut buf = Vec::new();
        match lock(&self.shared.play).as_mut() {
            Some(p) => p.finish(&mut buf),
            None => return,
        }
        lock(&self.shared.queue).extend(buf);
    }

    fn lost(&self) -> bool {
        self.shared.lost.load(Ordering::Acquire)
    }
}

impl Drop for CpalSpeaker {
    fn drop(&mut self) {
        self.stop();
    }
}

fn speaker_thread(
    device: Option<String>,
    shared: Arc<SpkShared>,
    stop: Arc<AtomicBool>,
    ready: smpsc::SyncSender<Result<DeviceUse, String>>,
) {
    let opened = (|| {
        let (dev, used) = find(false, device.as_deref())?;
        let cfg = dev
            .default_output_config()
            .map_err(|e| format!("ESPEAKER: the speaker has no format ({:?})", e.kind()))?;
        let fmt = cfg.sample_format();
        let config: cpal::StreamConfig = cfg.into();
        *lock(&shared.play) = Some(Playback::new(config.sample_rate)?);
        lock(&shared.queue).clear();
        shared.pushed.store(0, Ordering::Relaxed);
        shared.lost.store(false, Ordering::Release);
        let flag = shared.clone();
        let on_err = move |e: cpal::Error| {
            if fatal(e.kind()) && !flag.lost.swap(true, Ordering::AcqRel) {
                tracing::warn!(area = "nova", kind = ?e.kind(), "speaker lost");
            }
        };
        let (rate, channels) = (config.sample_rate, config.channels);
        let stream = build_output(&dev, config, fmt, shared.clone(), on_err)?;
        stream
            .play()
            .map_err(|e| format!("ESPEAKER: the speaker did not start ({:?})", e.kind()))?;
        tracing::info!(area = "nova", rate, channels, "speaker started");
        Ok::<_, String>((stream, used))
    })();
    let clear = |shared: &SpkShared| {
        *lock(&shared.play) = None;
        lock(&shared.queue).clear();
        shared.level.store(0, Ordering::Relaxed);
        shared.sounding.store(false, Ordering::Release);
    };
    let (stream, used) = match opened {
        Ok(o) => o,
        Err(e) => {
            clear(&shared);
            let _ = ready.send(Err(e));
            return;
        }
    };
    if ready.send(Ok(used)).is_ok() {
        while !stop.load(Ordering::Acquire) {
            std::thread::park_timeout(Duration::from_millis(200));
        }
    }
    drop(stream);
    clear(&shared);
    tracing::info!(area = "nova", samples = shared.pushed.load(Ordering::Relaxed), "speaker stopped");
}

// ---- fakes (tests and sandbox mode) ---------------------------------------------------------

/// A microphone that plays a script: each event in turn, `pace` apart, then nothing.
pub struct FakeMic {
    pub script: Vec<MicEvent>,
    pub pace: Duration,
    /// What `start` answers.
    pub answer: Result<DeviceUse, String>,
    /// The device asked for by each `start`.
    pub starts: Arc<Mutex<Vec<Option<String>>>>,
    /// A sender into the session's channel while started (`None` once stopped): tests send
    /// frames and `Lost` through it at the moment they choose.
    pub tap: Arc<Mutex<Option<mpsc::Sender<MicEvent>>>>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl FakeMic {
    pub fn new(script: Vec<MicEvent>) -> Self {
        FakeMic {
            script,
            pace: Duration::ZERO,
            answer: Ok(DeviceUse::Picked),
            starts: Arc::new(Mutex::new(Vec::new())),
            tap: Arc::new(Mutex::new(None)),
            stop: Arc::new(AtomicBool::new(false)),
            thread: None,
        }
    }

    /// Started and not stopped.
    #[cfg(test)]
    pub fn running(&self) -> bool {
        self.thread.is_some()
    }
}

impl Mic for FakeMic {
    fn start(&mut self, device: Option<&str>, out: mpsc::Sender<MicEvent>) -> Result<DeviceUse, String> {
        self.stop();
        lock(&self.starts).push(device.map(str::to_string));
        let used = self.answer.clone()?;
        *lock(&self.tap) = Some(out.clone());
        let stop = Arc::new(AtomicBool::new(false));
        let (flag, script, pace) = (stop.clone(), std::mem::take(&mut self.script), self.pace);
        self.stop = stop;
        self.thread = Some(std::thread::spawn(move || {
            for ev in script {
                // a scripted frame is captured when it is sent
                let ev = match ev {
                    MicEvent::Frame(f, _) => MicEvent::Frame(f, tokio::time::Instant::now()),
                    e => e,
                };
                let mut ev = Some(ev);
                while let Some(e) = ev.take() {
                    if flag.load(Ordering::Acquire) {
                        return;
                    }
                    match out.try_send(e) {
                        Ok(()) => {}
                        Err(mpsc::error::TrySendError::Full(e)) => {
                            ev = Some(e);
                            std::thread::sleep(Duration::from_millis(2));
                        }
                        Err(mpsc::error::TrySendError::Closed(_)) => return,
                    }
                }
                if !pace.is_zero() {
                    std::thread::sleep(pace);
                }
            }
        }));
        Ok(used)
    }

    fn stop(&mut self) {
        self.stop.store(true, Ordering::Release);
        *lock(&self.tap) = None;
        if let Some(th) = self.thread.take() {
            let _ = th.join();
        }
    }
}

impl Drop for FakeMic {
    fn drop(&mut self) {
        self.stop();
    }
}

/// What a `FakeSpeaker` was given; tests read it and set `playing` / `level`.
#[derive(Debug, Default)]
pub struct FakeSpeakerState {
    pub pushed: Vec<i16>,
    pub flushes: u32,
    pub playing: bool,
    pub level: f32,
    pub starts: Vec<Option<String>>,
    pub running: bool,
    /// `end_turn` calls.
    pub turn_ends: u32,
    /// What `lost` answers.
    pub lost: bool,
    /// Plays in (tokio) time: `playing` until what was pushed has lasted (sandbox mode).
    pub drain: bool,
    /// When a draining speaker's queue runs out.
    pub until: Option<tokio::time::Instant>,
}

/// A speaker that keeps what it is given. `push` makes it play until a test (or `flush`)
/// says it stopped; a `draining` one plays for as long as the samples last.
pub struct FakeSpeaker {
    pub state: Arc<Mutex<FakeSpeakerState>>,
    /// What `start` answers.
    pub answer: Result<DeviceUse, String>,
}

impl FakeSpeaker {
    pub fn new() -> Self {
        FakeSpeaker { state: Arc::new(Mutex::new(FakeSpeakerState::default())), answer: Ok(DeviceUse::Picked) }
    }

    /// Sandbox mode's speaker: plays in time, with a level that moves while it plays.
    pub fn draining() -> Self {
        let s = FakeSpeaker::new();
        lock(&s.state).drain = true;
        s
    }
}

impl FakeSpeakerState {
    fn sounding(&self) -> bool {
        if self.drain {
            self.until.is_some_and(|u| u > tokio::time::Instant::now())
        } else {
            self.playing
        }
    }
}

impl Default for FakeSpeaker {
    fn default() -> Self {
        Self::new()
    }
}

impl Speaker for FakeSpeaker {
    fn start(&mut self, device: Option<&str>) -> Result<DeviceUse, String> {
        let mut s = lock(&self.state);
        s.starts.push(device.map(str::to_string));
        let used = self.answer.clone()?;
        s.running = true;
        Ok(used)
    }

    fn push(&self, pcm24k: &[i16]) {
        let mut s = lock(&self.state);
        if s.running {
            s.pushed.extend_from_slice(pcm24k);
            s.playing = true;
            if s.drain {
                let now = tokio::time::Instant::now();
                let from = s.until.filter(|u| *u > now).unwrap_or(now);
                let lasts = Duration::from_micros(pcm24k.len() as u64 * 1_000_000 / SPEAKER_RATE as u64);
                s.until = Some(from + lasts);
            }
        }
    }

    fn flush(&self) {
        let mut s = lock(&self.state);
        s.flushes += 1;
        s.playing = false;
        s.until = None;
    }

    fn playing(&self) -> bool {
        lock(&self.state).sounding()
    }

    fn level(&self) -> f32 {
        let s = lock(&self.state);
        if !s.drain {
            return s.level;
        }
        match s.until {
            Some(u) if s.sounding() => {
                let t = u.duration_since(tokio::time::Instant::now()).as_secs_f32();
                0.45 + 0.25 * (t * 12.0).sin()
            }
            _ => 0.0,
        }
    }

    fn stop(&mut self) {
        let mut s = lock(&self.state);
        s.running = false;
        s.playing = false;
        s.until = None;
    }

    fn end_turn(&self) {
        lock(&self.state).turn_ends += 1;
    }

    fn lost(&self) -> bool {
        lock(&self.state).lost
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(amp: i16, n: usize) -> Vec<i16> {
        (0..n).map(|i| if (i / 20) % 2 == 0 { amp } else { -amp }).collect()
    }

    #[test]
    fn level_maps_silence_and_full_scale() {
        assert_eq!(level(&[0; 640]), 0.0);
        assert_eq!(level(&[]), 0.0);
        assert!((level(&square(i16::MAX, 640)) - 1.0).abs() < 1e-4);
        // -30 dBFS: 32767 * 10^(-30/20)
        let amp = (32767.0 * 10f32.powf(-1.5)).round() as i16;
        assert!((level(&square(amp, 640)) - 0.5).abs() < 0.02, "{}", level(&square(amp, 640)));
        // quieter than -60 dBFS is still 0, never negative
        assert_eq!(level(&square(10, 640)), 0.0);
        // the f32 form agrees
        let f: Vec<f32> = square(amp, 640).iter().map(|&s| s as f32 / 32767.0).collect();
        assert!((level_f32(&f) - 0.5).abs() < 0.02);
    }

    /// Frames of 20 ms at a level, while playing, until the gate barges: the ms it took.
    fn ms_to_barge(g: &mut BargeGate, level: f32, max_ms: u32) -> Option<u32> {
        let mut ms = 0;
        while ms < max_ms {
            ms += 20;
            match g.feed(level, true, 20) {
                Gate::Barge => return Some(ms),
                Gate::Hold => {}
                Gate::Send => panic!("Send while playing before a barge"),
            }
        }
        None
    }

    #[test]
    fn gate_learns_the_echo_and_a_voice_over_it_barges() {
        let mut g = BargeGate::new();
        // nothing playing: everything goes out
        assert_eq!(g.feed(0.9, false, 20), Gate::Send);
        // a loud, steady echo (0.6, over BARGE_LEVEL) for 10 s of playback: never a barge
        assert_eq!(ms_to_barge(&mut g, 0.6, 10_000), None);
        assert!((g.echo() - 0.6).abs() < 0.01, "{}", g.echo());
        // a voice at 0.85 over it: a barge within ~300 ms, once
        let t = ms_to_barge(&mut g, 0.85, 1_000).expect("the voice barges");
        assert!((BARGE_MS..=300).contains(&t), "{t} ms");
        // then Send, while playback is being cut and after it ends (no tail after a barge)
        assert_eq!(g.feed(0.85, true, 20), Gate::Send);
        assert_eq!(g.feed(0.2, true, 20), Gate::Send);
        assert_eq!(g.feed(0.2, false, 20), Gate::Send);
        // a quiet echo (0.4): BARGE_LEVEL is the bar, as before
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.4, 2_000), None);
        assert_eq!(ms_to_barge(&mut g, 0.7, 1_000), Some(260));
    }

    #[test]
    fn gate_learns_over_the_first_300_ms_of_each_playback() {
        // a voice from the first frame of playback is taken for the echo: no barge
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.7, 2_000), None);
        // the next playback (after the tail) learns again, from what it heard before
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.3, LEARN_MS), None);
        for _ in 0..20 {
            g.feed(0.0, false, 20);
        }
        // its first 300 ms: even a loud voice is learned, not a barge
        for _ in 0..LEARN_MS / 20 {
            assert_eq!(g.feed(0.95, true, 20), Gate::Hold);
        }
        assert!(g.echo() > 0.9);
        // a short gap inside the tail is the same playback: no new learning
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.3, 1_000), None);
        assert_eq!(g.feed(0.3, false, 20), Gate::Hold);
        assert_eq!(ms_to_barge(&mut g, 0.7, 1_000), Some(260));
    }

    #[test]
    fn gate_tolerates_short_dips_but_not_long_breaks() {
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.3, 1_000), None);
        // 200 ms of voice, one 20 ms dip, then voice: the dip does not start the count again
        for _ in 0..10 {
            assert_eq!(g.feed(0.7, true, 20), Gate::Hold);
        }
        assert_eq!(g.feed(0.3, true, 20), Gate::Hold);
        assert_eq!(ms_to_barge(&mut g, 0.7, 1_000), Some(40));
        // a long break (60 ms after 100 ms of voice) starts it again
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.3, 1_000), None);
        for _ in 0..5 {
            assert_eq!(g.feed(0.7, true, 20), Gate::Hold);
        }
        for _ in 0..3 {
            assert_eq!(g.feed(0.3, true, 20), Gate::Hold);
        }
        assert_eq!(ms_to_barge(&mut g, 0.7, 1_000), Some(260));
    }

    #[test]
    fn gate_echo_estimate_decays_when_the_echo_drops() {
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.8, 1_000), None);
        // the speaker turned down: the estimate follows the lower echo at ECHO_DECAY a second
        assert_eq!(ms_to_barge(&mut g, 0.3, 4_000), None);
        assert!((g.echo() - 0.4).abs() < 0.03, "{}", g.echo());
        assert_eq!(ms_to_barge(&mut g, 0.3, 2_000), None);
        assert!((g.echo() - 0.3).abs() < 0.01, "{}", g.echo());
        assert_eq!(ms_to_barge(&mut g, 0.7, 1_000), Some(260));
    }

    #[test]
    fn noise_floor_follows_a_noisy_mic() {
        let mut n = NoiseFloor::new();
        // it starts at 0: a steady fan at 0.2 counts as a voice until the floor has risen to
        // 0.2 - VOICE_MARGIN (1.6 s at FLOOR_RISE a second)
        let mut voiced_ms = 0;
        for _ in 0..150 {
            if n.is_voice(0.2, 0.08) {
                voiced_ms += 40;
            }
            n.feed(0.2, 40);
        }
        assert!((1_560..=1_640).contains(&voiced_ms), "{voiced_ms}");
        // then its own level, never a voice; a voice over it is
        assert!((n.floor() - 0.2).abs() < 1e-6, "{}", n.floor());
        assert!(!n.is_voice(0.2, 0.08));
        assert!(!n.is_voice(0.3, 0.08));
        assert!(n.is_voice(0.5, 0.08));
        // falls at once with a quieter frame
        n.feed(0.02, 40);
        assert!((n.floor() - 0.02).abs() < 1e-6);
        // a quiet room: the base level is the bar
        assert!(!n.is_voice(0.07, 0.08));
        assert!(n.is_voice(0.15, 0.08));
        // rises slowly: FLOOR_RISE a second, never past the level it hears
        for _ in 0..25 {
            n.feed(0.5, 40);
        }
        assert!((n.floor() - (0.02 + FLOOR_RISE)).abs() < 1e-4, "{}", n.floor());
        for _ in 0..250 {
            n.feed(0.3, 40);
        }
        assert!((n.floor() - 0.3).abs() < 1e-6, "{}", n.floor());
        // a voice in the very first frames is a voice
        let mut n = NoiseFloor::new();
        n.feed(0.5, 40);
        assert!(n.is_voice(0.5, 0.08));
        // nothing heard yet: the floor is 0, so the margin is the bar
        assert!(!NoiseFloor::new().is_voice(0.1, 0.08) && NoiseFloor::new().is_voice(VOICE_MARGIN, 0.08));
    }

    #[test]
    fn gate_tail_and_a_new_reply() {
        // playback ends without a barge: Hold for 300 ms, then Send
        let mut g = BargeGate::new();
        assert_eq!(g.feed(0.3, true, 40), Gate::Hold);
        let mut held = 0;
        loop {
            match g.feed(0.3, false, 20) {
                Gate::Hold => held += 20,
                Gate::Send => break,
                Gate::Barge => panic!("no barge after playback"),
            }
            assert!(held <= 1000);
        }
        assert_eq!(held, TAIL_MS);
        assert_eq!(g.feed(0.9, false, 20), Gate::Send);
        // a new reply after a barge holds again
        let mut g = BargeGate::new();
        assert_eq!(ms_to_barge(&mut g, 0.3, 1_000), None);
        assert!(ms_to_barge(&mut g, 0.7, 1_000).is_some());
        assert_eq!(g.feed(0.1, false, 20), Gate::Send);
        assert_eq!(g.feed(0.1, true, 20), Gate::Hold);
    }

    #[test]
    fn resampler_keeps_duration() {
        // 1 s of 48 kHz stereo (a 440 Hz tone) in 10 ms device callbacks
        let mut cap = Capture::new(48_000, 2).unwrap();
        let mut frames = Vec::new();
        for cb in 0..100 {
            let buf: Vec<f32> = (0..480)
                .flat_map(|i| {
                    let t = (cb * 480 + i) as f32 / 48_000.0;
                    let v = 0.5 * (2.0 * std::f32::consts::PI * 440.0 * t).sin();
                    [v, v]
                })
                .collect();
            cap.push(&buf, &mut frames);
        }
        assert!(frames.iter().all(|f| f.len() == FRAME));
        let total = frames.len() * FRAME;
        assert!(total.abs_diff(16_000) <= FRAME, "{total}");
        // the tone comes through (about -9 dBFS)
        assert!(level(frames.last().unwrap()) > 0.7, "{}", level(frames.last().unwrap()));

        // any channel count: 44.1 kHz with 6 channels, odd callback sizes
        let mut cap = Capture::new(44_100, 6).unwrap();
        let mut frames = Vec::new();
        let mut left = 44_100usize;
        while left > 0 {
            let n = left.min(437);
            cap.push(&vec![0.25f32; n * 6], &mut frames);
            left -= n;
        }
        assert!((frames.len() * FRAME).abs_diff(16_000) <= FRAME, "{}", frames.len() * FRAME);

        // the same rate passes straight through
        let mut cap = Capture::new(16_000, 1).unwrap();
        let mut frames = Vec::new();
        cap.push(&vec![0.1f32; 16_000], &mut frames);
        assert_eq!(frames.len() * FRAME, 16_000);

        // 1 s of 24 kHz into a 44.1 kHz speaker, in uneven pieces
        let mut pb = Playback::new(44_100).unwrap();
        let mut out = Vec::new();
        let tone: Vec<i16> = (0..24_000).map(|i| ((i as f32 * 0.1).sin() * 8000.0) as i16).collect();
        for piece in tone.chunks(1_000) {
            pb.push(piece, &mut out);
        }
        assert!(out.len().abs_diff(44_100) <= 441, "{}", out.len());
        // a flush forgets what was waiting
        pb.push(&tone[..100], &mut out);
        pb.reset();
        let before = out.len();
        pb.push(&tone[..140], &mut out);
        assert_eq!(out.len(), before, "140 samples are less than one chunk after a reset");
    }

    #[test]
    fn end_of_turn_plays_the_tail_and_forgets_it() {
        // 100 samples are less than one 10 ms chunk (240 at 24 kHz): they wait in the resampler
        let tone: Vec<i16> = (0..400).map(|i| ((i as f32 * 0.1).sin() * 8000.0) as i16).collect();
        let mut pb = Playback::new(44_100).unwrap();
        let mut out = Vec::new();
        pb.push(&tone[..100], &mut out);
        assert!(out.is_empty());
        // the end of the turn plays them (padded with silence)...
        pb.finish(&mut out);
        assert!(out.len() >= 441, "{}", out.len());
        // ...and nothing of them is left for the next reply
        let before = out.len();
        pb.push(&tone[..140], &mut out);
        assert_eq!(out.len(), before, "140 new samples are less than one chunk after the end of a turn");
        // without it the stale 100 would start the next reply
        let mut stale = Playback::new(44_100).unwrap();
        let mut o2 = Vec::new();
        stale.push(&tone[..100], &mut o2);
        stale.push(&tone[..140], &mut o2);
        assert!(!o2.is_empty());
        // nothing waiting: nothing added; the same rate never waits
        let mut pb = Playback::new(44_100).unwrap();
        let mut out = Vec::new();
        pb.finish(&mut out);
        assert!(out.is_empty());
        let mut pb = Playback::new(SPEAKER_RATE).unwrap();
        pb.push(&tone[..10], &mut out);
        pb.finish(&mut out);
        assert_eq!(out.len(), 10);
    }

    #[test]
    fn fake_mic_tap_and_fake_speaker_drain_lost_turns() {
        // a test can send through the fake microphone's channel while it runs
        let (tx, mut rx) = mpsc::channel(4);
        let mut mic = FakeMic::new(Vec::new());
        let tap = mic.tap.clone();
        mic.start(None, tx).unwrap();
        tap.lock().unwrap().as_ref().unwrap().try_send(MicEvent::Lost).unwrap();
        assert_eq!(rx.blocking_recv(), Some(MicEvent::Lost));
        mic.stop();
        assert!(tap.lock().unwrap().is_none(), "stop closes the tap");

        // a draining speaker plays for as long as what it was given lasts
        let mut spk = FakeSpeaker::draining();
        spk.start(None).unwrap();
        assert!(!spk.playing());
        spk.push(&vec![0; 2_400]); // 100 ms
        assert!(spk.playing());
        assert!(spk.level() > 0.0);
        std::thread::sleep(Duration::from_millis(150));
        assert!(!spk.playing());
        assert_eq!(spk.level(), 0.0);
        spk.end_turn();
        assert!(!spk.lost());
        spk.state.lock().unwrap().lost = true;
        assert!(spk.lost());
        assert_eq!(spk.state.lock().unwrap().turn_ends, 1);
    }

    #[test]
    fn missing_picked_device_uses_default() {
        let names: Vec<String> = ["Mic A", "Mic B", "Mic C"].iter().map(|s| s.to_string()).collect();
        assert_eq!(choose(&names, Some("Mic B"), Some("Mic C")), Ok(("Mic C".into(), DeviceUse::Picked)));
        assert_eq!(choose(&names, Some("Mic B"), Some("Gone")), Ok(("Mic B".into(), DeviceUse::Default)));
        assert_eq!(choose(&names, Some("Mic B"), None), Ok(("Mic B".into(), DeviceUse::Picked)));
        assert_eq!(choose(&names, Some("Mic B"), Some("")), Ok(("Mic B".into(), DeviceUse::Picked)));
        // no default known: the first device
        assert_eq!(choose(&names, None, Some("Gone")), Ok(("Mic A".into(), DeviceUse::Default)));
        assert_eq!(choose(&names, None, None), Ok(("Mic A".into(), DeviceUse::Picked)));
        // no devices at all
        assert_eq!(choose(&[], None, Some("Mic A")), Err("ENOMIC".into()));
        assert_eq!(choose(&[], None, None), Err("ENOMIC".into()));
    }

    #[test]
    fn fake_mic_plays_its_script_and_stops() {
        let (tx, mut rx) = mpsc::channel(2);
        let t0 = tokio::time::Instant::now();
        let script = vec![MicEvent::Frame(vec![1; FRAME], t0), MicEvent::Frame(vec![2; FRAME], t0), MicEvent::Lost];
        let mut mic = FakeMic::new(script);
        assert_eq!(mic.start(Some("Mic A"), tx), Ok(DeviceUse::Picked));
        let got: Vec<MicEvent> = (0..3).map(|_| rx.blocking_recv().unwrap()).collect();
        // each frame is stamped when it is sent (its capture), never before the script was made
        let mut samples = Vec::new();
        for e in &got {
            match e {
                MicEvent::Frame(f, at) => {
                    assert!(*at >= t0);
                    samples.push(f[0]);
                }
                MicEvent::Lost => samples.push(-1),
            }
        }
        assert_eq!(samples, vec![1, 2, -1]);
        mic.stop();
        assert!(!mic.running());
        assert_eq!(*mic.starts.lock().unwrap(), vec![Some("Mic A".to_string())]);
        // refused
        let mut mic = FakeMic::new(Vec::new());
        mic.answer = Err("ENOMIC".into());
        let (tx, _rx) = mpsc::channel(1);
        assert_eq!(mic.start(None, tx), Err("ENOMIC".into()));

        let mut spk = FakeSpeaker::new();
        spk.push(&[1, 2]); // not started: ignored
        assert_eq!(spk.start(None), Ok(DeviceUse::Picked));
        spk.push(&[1, 2, 3]);
        assert!(spk.playing());
        spk.flush();
        assert!(!spk.playing());
        spk.stop();
        let s = spk.state.lock().unwrap();
        assert_eq!((s.pushed.as_slice(), s.flushes, s.running), (&[1, 2, 3][..], 1, false));
    }

    #[test]
    fn lost_waits_for_room_in_a_full_channel() {
        // full channel, drained later: Lost arrives after the frame, never dropped
        let (tx, mut rx) = mpsc::channel(1);
        let t0 = tokio::time::Instant::now();
        tx.try_send(MicEvent::Frame(vec![0; FRAME], t0)).unwrap();
        let stop = AtomicBool::new(false);
        let reader = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(60));
            let a = rx.blocking_recv();
            let b = rx.blocking_recv();
            (a, b)
        });
        assert!(deliver_lost(&tx, &stop));
        let (a, b) = reader.join().unwrap();
        assert_eq!((a, b), (Some(MicEvent::Frame(vec![0; FRAME], t0)), Some(MicEvent::Lost)));
        // the receiver gone: gives up
        let (tx, rx) = mpsc::channel::<MicEvent>(1);
        drop(rx);
        assert!(!deliver_lost(&tx, &stop));
        // stopped while full: gives up instead of waiting forever
        let (tx, _rx) = mpsc::channel(1);
        tx.try_send(MicEvent::Lost).unwrap();
        assert!(!deliver_lost(&tx, &AtomicBool::new(true)));
    }

    /// Lists this PC's audio devices (counts only in the log). Manual: `cargo test -- --ignored list_devices`.
    #[test]
    #[ignore]
    fn list_devices() {
        let d = devices();
        println!("{} inputs, {} outputs", d.inputs.len(), d.outputs.len());
    }
}
