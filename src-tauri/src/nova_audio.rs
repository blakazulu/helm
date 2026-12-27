//! Nova AI's microphone and speaker. Rust owns both: the microphone is captured through cpal
//! (WASAPI on Windows), mixed down to mono and resampled to 16 kHz in 640-sample (40 ms)
//! frames for Gemini Live; Gemini's 24 kHz replies are resampled to the speaker's rate and
//! played on every channel. `Echo` (WebRTC's AEC3, pure Rust) takes Nova AI's own voice out of the
//! microphone with what the speaker played as its reference; `BargeGate` keeps the rest of the
//! echo away from Gemini and lets a real voice cut a reply short; `Ear` puts the two together.
//!
//! The pure parts (`level`, `Echo`, `BargeGate`, `Ear`, `choose`, `Capture`, `Playback`) carry the
//! tests (the echo canceller's on synthetic speech through a simulated room); the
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
/// What Gemini Live speaks: 24 kHz mono.
pub const SPEAKER_RATE: u32 = 24_000;
/// A voice at least this loud (`level`), and `ECHO_MARGIN` over the echo the gate learned,
/// while Nova AI talks may cut her short...
pub const BARGE_LEVEL: f32 = 0.55;
/// ...when it lasts this long (short dips allowed, `BARGE_SHARE`).
pub const BARGE_MS: u32 = 250;
/// How much louder than the learned echo a barge must be.
pub const ECHO_MARGIN: f32 = 0.15;
/// The gate learns the echo over the first this-long of each playback (no barge meanwhile).
pub const LEARN_MS: u32 = 300;
/// After that, the echo estimate falls this much a second toward the quieter levels it hears.
pub const ECHO_DECAY: f32 = 0.1;
/// With the echo canceller on: the bar a barge needs at least (the learned residual echo plus
/// `ECHO_MARGIN` may raise it)...
pub const BARGE_LEVEL_AEC: f32 = 0.3;
/// ...for this long in all within the last `BARGE_WINDOW_MS`, the latest frame over it (speech
/// dips between sounds, and the canceller takes some of a voice that talks over Nova AI).
pub const BARGE_MS_AEC: u32 = 160;
pub const BARGE_WINDOW_MS: u32 = 240;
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
    /// 640 samples at 16 kHz, mono.
    Frame(Vec<i16>),
    /// A frame this microphone did not hear itself: what the wake word listener heard between
    /// the phrase and this talk's first frame (`nova_session::bridge`). The user's words, so the
    /// talk sends it as it is.
    Handed(Vec<i16>),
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
    /// What the device played since the last call (mono, -1..1, silence included), appended to
    /// `out`; returns its rate. 0: this speaker gives no reference (no echo canceller).
    fn played(&self, _out: &mut Vec<f32>) -> u32 {
        0
    }
}

/// The audio devices, by name, for Settings > Nova AI.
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
    /// Keep it back: it is (or may be) Nova AI's own voice from the speakers.
    Hold,
    /// The user talks over Nova AI: cut playback (once), then send.
    Barge,
}

/// Keeps the speaker's echo out of the microphone, and lets a real voice barge in.
/// Rules: not playing and past the tail: `Send`. Playing, or within `TAIL_MS` after playback
/// ends: `Hold`. The gate learns the echo: over the first `LEARN_MS` of each playback (one that
/// starts after the tail) it keeps the loudest level it hears; after that, levels under the
/// barge bar pull the estimate down by at most `ECHO_DECAY` a second (a decaying peak). While
/// playing, a level of at least `max(BARGE_LEVEL, echo + ECHO_MARGIN)` for `BARGE_MS`, with the
/// voice in at least `BARGE_SHARE` of that time (short dips allowed): `Barge` once, then `Send`
/// (no tail: the user is talking) until a new reply plays. On the microphone the echo canceller
/// cleaned (`set_aec`, `Ear`) the bar is `max(BARGE_LEVEL_AEC, echo + ECHO_MARGIN)` and the voice
/// needs `BARGE_MS_AEC` over it within the last `BARGE_WINDOW_MS`.
#[derive(Debug, Clone)]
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
    /// It hears the microphone the echo canceller cleaned (`set_aec`): `BARGE_LEVEL_AEC` for
    /// `BARGE_MS_AEC` instead of `BARGE_LEVEL` for `BARGE_MS`.
    aec: bool,
    /// With `aec`: the last `BARGE_WINDOW_MS` of frames while playing (length, over the bar).
    window: VecDeque<(u32, bool)>,
}

impl Default for BargeGate {
    fn default() -> Self {
        BargeGate { run_ms: 0, loud_ms: 0, tail_ms: 0, barged: false, echo: 0.0, learn_ms: 0, aec: false, window: VecDeque::new() }
    }
}

impl BargeGate {
    pub fn new() -> Self {
        Self::default()
    }

    /// A voice over the bar is on its way to a barge (some of it in the window, or the raw run):
    /// the echo canceller's mode is not changed under it (`Ear`).
    pub fn voicing(&self) -> bool {
        if self.aec { self.window.iter().any(|w| w.1) } else { self.loud_ms > 0 }
    }

    /// Hears the cleaned microphone (`true`) or the raw one. A change forgets the echo it learned
    /// (the other signal has another level) and learns again for `LEARN_MS`.
    pub fn set_aec(&mut self, on: bool) {
        if self.aec != on {
            self.aec = on;
            self.echo = 0.0;
            self.learn_ms = LEARN_MS;
            self.run_ms = 0;
            self.loud_ms = 0;
            self.window.clear();
        }
    }

    pub fn aec(&self) -> bool {
        self.aec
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
            self.window.clear();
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
            self.window.clear();
            return Gate::Hold;
        }
        if self.aec {
            return self.feed_aec(mic_level, dt_ms);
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

    /// The cleaned microphone while playing, past the learning: the voice over the bar for
    /// `BARGE_MS_AEC` within the last `BARGE_WINDOW_MS`, the latest frame among them.
    fn feed_aec(&mut self, mic_level: f32, dt_ms: u32) -> Gate {
        let bar = BARGE_LEVEL_AEC.max(self.echo + ECHO_MARGIN);
        let loud = mic_level >= bar;
        if !loud {
            // a decaying peak that rises slowly: the user's own dips between sounds are no echo
            let step = ECHO_DECAY * dt_ms as f32 / 1000.0;
            self.echo = if mic_level > self.echo { (self.echo + step).min(mic_level) } else { mic_level.max(self.echo - step) };
        }
        self.window.push_back((dt_ms, loud));
        let mut span: u32 = self.window.iter().map(|w| w.0).sum();
        while span > BARGE_WINDOW_MS {
            match self.window.pop_front() {
                Some((d, _)) => span -= d,
                None => break,
            }
        }
        let voiced: u32 = self.window.iter().filter(|w| w.1).map(|w| w.0).sum();
        if loud && voiced >= BARGE_MS_AEC {
            self.window.clear();
            self.barged = true;
            return Gate::Barge;
        }
        Gate::Hold
    }
}

// ---- echo cancellation ----------------------------------------------------------------------

/// 10 ms at 16 kHz: the echo canceller's chunk.
const AEC_CHUNK: usize = (MIC_RATE / 100) as usize;
/// The most of the speaker's reference kept waiting (1 s); older is dropped.
const FAR_MAX: usize = MIC_RATE as usize;

/// Takes Nova AI's own voice out of the microphone: WebRTC's echo canceller (AEC3, `sonora`, pure
/// Rust) with what the speaker played as its reference. `far` gets the played samples (the
/// speaker's callback hands them over, at the device's rate, silence included); `near` cleans a
/// microphone frame in place, after the reference played so far went in, so the reference always
/// leads its echo. The canceller finds the delay between them itself (up to about half a second).
pub struct Echo {
    apm: sonora::AudioProcessing,
    /// The reference's device rate and its resampler to 16 kHz.
    rate: u32,
    rs: Option<Rate>,
    far: Vec<f32>,
    res: Vec<f32>,
    buf_in: Vec<f32>,
    buf_out: Vec<f32>,
}

impl Default for Echo {
    fn default() -> Self {
        Self::new()
    }
}

impl Echo {
    pub fn new() -> Echo {
        let cfg = sonora::Config {
            echo_canceller: Some(sonora::config::EchoCanceller::default()),
            ..Default::default()
        };
        let sc = sonora::StreamConfig::new(MIC_RATE, 1);
        let apm = sonora::AudioProcessing::builder().config(cfg).capture_config(sc).render_config(sc).build();
        Echo {
            apm,
            rate: 0,
            rs: None,
            far: Vec::with_capacity(FAR_MAX),
            res: Vec::new(),
            buf_in: vec![0.0; AEC_CHUNK],
            buf_out: vec![0.0; AEC_CHUNK],
        }
    }

    /// What the speaker played since the last call, mono at `rate` (-1..1).
    pub fn far(&mut self, rate: u32, played: &[f32]) {
        if played.is_empty() || rate == 0 {
            return;
        }
        if rate != self.rate {
            self.rate = rate;
            self.rs = Rate::new(rate, MIC_RATE).ok();
            self.far.clear();
        }
        self.res.clear();
        match self.rs.as_mut() {
            Some(r) => r.push(played, &mut self.res),
            None => return,
        }
        self.far.extend_from_slice(&self.res);
        if self.far.len() > FAR_MAX {
            let extra = self.far.len() - FAR_MAX;
            self.far.drain(..extra);
        }
    }

    /// Cleans one microphone frame (16 kHz mono, whole 10 ms chunks) in place.
    pub fn near(&mut self, frame: &mut [i16]) {
        // the reference first, in whole chunks (the rest waits for the next frame)
        let whole = self.far.len() / AEC_CHUNK * AEC_CHUNK;
        for c in self.far[..whole].as_chunks::<AEC_CHUNK>().0 {
            let _ = self.apm.process_render_f32(&[&c[..]], &mut [&mut self.buf_out[..]]);
        }
        self.far.drain(..whole);
        for c in frame.as_chunks_mut::<AEC_CHUNK>().0 {
            for (d, &s) in self.buf_in.iter_mut().zip(c.iter()) {
                *d = f32::from(s) / 32768.0;
            }
            if self.apm.process_capture_f32(&[&self.buf_in[..]], &mut [&mut self.buf_out[..]]).is_ok() {
                for (d, &s) in c.iter_mut().zip(self.buf_out.iter()) {
                    *d = (s * 32768.0).round().clamp(-32768.0, 32767.0) as i16;
                }
            }
        }
    }

    /// How much the canceller takes off the echo now, in dB (for the log), when it knows.
    pub fn erle(&self) -> Option<f64> {
        self.apm.statistics().echo_return_loss_enhancement
    }
}

/// The echo canceller counts as working once it took at least this much off the echo (its own
/// estimate, which double talk does not fool)...
pub const AEC_READY_DB: f64 = 10.0;
/// ...for this long of playback in a row (each talk proves it again, also with a canceller kept
/// from the last talk); under `AEC_LOST_DB` while playing it starts over.
pub const AEC_READY_MS: u32 = 1_000;
pub const AEC_LOST_DB: f64 = 6.0;
/// The canceller also counts as working once it is seen at work (2026-12-16: its ERLE estimate
/// needed 7 s of playback while it took Nova AI's voice to silence from her first second): this much
/// playback where the microphone hears her (`SEEN_RAW` or more) and the cleaned level is near
/// silence (`SEEN_CLEAN` or less). A frame where she comes through the canceller (`SEEN_LEFT` or
/// more cleaned, with no voice on its way to a barge) starts the count over, or once the mode is
/// on takes its length off; the mode goes off when the count is 0. It is capped at `SEEN_MAX`,
/// so a canceller that stops working loses the mode within a few seconds.
pub const AEC_SEEN_MS: u32 = 600;
/// ...counted only after this much playback in the talk: a fresh canceller's first second can be
/// near silence before it leaks Nova AI's voice while it adapts (the tests' rooms show it).
pub const SEEN_AFTER_MS: u32 = 1_500;
const SEEN_RAW: f32 = 0.4;
const SEEN_CLEAN: f32 = 0.1;
const SEEN_LEFT: f32 = 0.3;
const SEEN_MAX: u32 = 3_000;

/// One microphone frame as the session hears it (`Ear::clean`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Sound {
    /// The level of the frame as it came from the microphone.
    pub raw: f32,
    /// Its level after the echo canceller (the same as `raw` without one).
    pub level: f32,
    /// The speaker plays.
    pub playing: bool,
}

/// The microphone's way into a session: the echo canceller (when the speaker hands over what it
/// played), then the barge gate. Until the canceller works (`AEC_READY_DB` for `AEC_READY_MS`)
/// the gate hears the raw level with the strict bar, as without a canceller, so Nova AI never cuts
/// herself short while it learns the room; then it hears the cleaned level with the low bar. The
/// canceller also counts as working once it is seen taking her voice to silence (`AEC_SEEN_MS`).
pub struct Ear {
    pub gate: BargeGate,
    echo: Option<Echo>,
    played: Vec<f32>,
    ready_ms: u32,
    seen_ms: u32,
    /// Playback heard so far in the talk (for `SEEN_AFTER_MS`).
    played_ms: u32,
}

impl Ear {
    /// `echo`: a canceller kept from the last talk (it knows the room), or `None` for a new one.
    pub fn new(echo: Option<Echo>) -> Ear {
        Ear { gate: BargeGate::new(), echo, played: Vec::new(), ready_ms: 0, seen_ms: 0, played_ms: 0 }
    }

    /// The canceller, to keep for the next talk.
    pub fn take_echo(&mut self) -> Option<Echo> {
        self.echo.take()
    }

    /// The gate hears the cleaned microphone.
    pub fn aec(&self) -> bool {
        self.gate.aec()
    }

    /// Cleans `f` in place with what the speaker played (when it hands that over).
    pub fn clean(&mut self, f: &mut [i16], spk: &dyn Speaker, dt_ms: u32) -> Sound {
        let mut played = std::mem::take(&mut self.played);
        played.clear();
        let rate = spk.played(&mut played);
        let s = self.clean_with(f, &played, rate, spk.playing(), dt_ms);
        self.played = played;
        s
    }

    /// `clean` with the speaker's reference given (`far` at `rate`; a `rate` of 0 means the
    /// speaker gives none: fakes, sandbox mode).
    pub fn clean_with(&mut self, f: &mut [i16], far: &[f32], rate: u32, playing: bool, dt_ms: u32) -> Sound {
        let raw = level(f);
        if rate == 0 {
            return Sound { raw, level: raw, playing };
        }
        let echo = self.echo.get_or_insert_with(Echo::new);
        echo.far(rate, far);
        echo.near(f);
        let erle = echo.erle();
        let clean = level(f);
        self.seen(raw, clean, playing, dt_ms);
        self.ready(erle, playing, dt_ms);
        Sound { raw, level: clean, playing }
    }

    /// The canceller's readiness from its ERLE while playing; it turns the gate's AEC mode on
    /// and off. Frozen while the gate hears a voice on its way to a barge (`voicing`): the
    /// user's own words over Nova AI's (double talk) lower the ERLE for a moment, and the gate must
    /// not change its rule in the middle of them.
    fn ready(&mut self, erle: Option<f64>, playing: bool, dt_ms: u32) {
        if self.gate.voicing() {
            return;
        }
        if playing {
            match erle {
                Some(db) if db >= AEC_READY_DB => self.ready_ms = self.ready_ms.saturating_add(dt_ms),
                Some(db) if db >= AEC_LOST_DB => {}
                _ => self.ready_ms = 0,
            }
        }
        // seen at work: on at `AEC_SEEN_MS`, off again only once the leaks took the count to 0
        let seen = if self.gate.aec() { self.seen_ms > 0 } else { self.seen_ms >= AEC_SEEN_MS };
        let on = self.ready_ms >= AEC_READY_MS || seen;
        if on != self.gate.aec() {
            tracing::info!(area = "nova", on, erle = erle.map(|d| d.round() as i64).unwrap_or(0), "nova echo canceller");
            self.gate.set_aec(on);
        }
    }

    /// The canceller seen at work while Nova AI plays (`AEC_SEEN_MS`): frames where the microphone
    /// hears her and the cleaned level is near silence count up, frames where she comes through
    /// count down. Frozen like `ready` while a voice builds up to a barge (the user's own words
    /// come through the canceller, as they should).
    fn seen(&mut self, raw: f32, clean: f32, playing: bool, dt_ms: u32) {
        if !playing {
            return;
        }
        if self.played_ms < SEEN_AFTER_MS {
            self.played_ms += dt_ms;
            return;
        }
        if raw < SEEN_RAW || self.gate.voicing() {
            return;
        }
        if clean <= SEEN_CLEAN {
            self.seen_ms = (self.seen_ms + dt_ms).min(SEEN_MAX);
        } else if clean >= SEEN_LEFT {
            // before the mode is on one leak starts the proof over; once on, leaks count down
            // (a short one never cuts Nova AI off: the gate needs `BARGE_MS_AEC` over its bar)
            self.seen_ms = if self.gate.aec() { self.seen_ms.saturating_sub(dt_ms) } else { 0 };
        }
    }

    /// The barge gate on a cleaned frame: the cleaned level once the canceller works, else the raw.
    pub fn gate(&mut self, s: Sound, dt_ms: u32) -> Gate {
        let lv = if self.gate.aec() { s.level } else { s.raw };
        self.gate.feed(lv, s.playing, dt_ms)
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
/// 10 ms chunks; the rest waits for the next call). The wake listener (`nova_wake`) uses it too.
pub(crate) struct Rate {
    fft: Option<Fft<f32>>,
    chunk: usize,
    pending: Vec<f32>,
    out: Vec<f32>,
}

impl Rate {
    pub(crate) fn new(from: u32, to: u32) -> Result<Rate, String> {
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

    pub(crate) fn push(&mut self, mono: &[f32], dst: &mut Vec<f32>) {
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
pub(crate) fn fatal(kind: cpal::ErrorKind) -> bool {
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
pub(crate) fn find(input: bool, picked: Option<&str>) -> Result<(cpal::Device, DeviceUse), String> {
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
                cap.push(&buf, &mut frames);
                for f in frames.drain(..) {
                    match out.try_send(MicEvent::Frame(f)) {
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
    /// What the callback played (the echo canceller's reference; at most a second), and the
    /// device's rate.
    played: Mutex<VecDeque<f32>>,
    rate: AtomicU32,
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
                played: Mutex::new(VecDeque::new()),
                rate: AtomicU32::new(0),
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
        let keep = (cfg.sample_rate as usize).max(1);
        dev.build_output_stream::<T, _, _>(
            cfg,
            move |data: &mut [T], _: &_| {
                let mut q = lock(&shared.queue);
                // the echo canceller's reference: every sample played, silence too
                let mut played = lock(&shared.played);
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
                    played.push_back(v);
                    let s = T::from_sample(v);
                    for x in frame {
                        *x = s;
                    }
                }
                if played.len() > keep {
                    let extra = played.len() - keep;
                    played.drain(..extra);
                }
                drop(played);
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

    fn played(&self, out: &mut Vec<f32>) -> u32 {
        let rate = self.shared.rate.load(Ordering::Acquire);
        if rate != 0 {
            out.extend(lock(&self.shared.played).drain(..));
        }
        rate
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
        // room for the second the callback keeps and one more callback's worth, made here so the
        // audio callback never allocates
        {
            let mut played = lock(&shared.played);
            played.clear();
            played.reserve(config.sample_rate as usize * 2);
        }
        shared.rate.store(config.sample_rate, Ordering::Release);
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
        lock(&shared.played).clear();
        shared.rate.store(0, Ordering::Release);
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

    // ---- synthetic speech and echo (the echo canceller's tests) ----

    /// A small deterministic noise source.
    struct Lcg(u64);
    impl Lcg {
        fn next(&mut self) -> f32 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((self.0 >> 40) as f32 / (1u64 << 24) as f32) * 2.0 - 1.0
        }
    }

    /// Something like speech at 16 kHz: a voiced buzz (pitch between `lo` and `hi` Hz) through two
    /// moving formants, some breath noise, in syllables of about 200 ms with short pauses, scaled to
    /// a peak level near `peak` (`level`, per 40 ms frame).
    fn speech(seed: u64, ms: u32, lo: f32, hi: f32, peak: f32) -> Vec<f32> {
        let n = (MIC_RATE * ms / 1000) as usize;
        let sr = MIC_RATE as f32;
        let mut rng = Lcg(seed);
        let (mut ph, mut out) = (0f32, Vec::with_capacity(n));
        let (mut f1, mut f2, mut syl_left, mut syl_len, mut gap) = (500f32, 1500f32, 0usize, 1usize, false);
        for i in 0..n {
            if syl_left == 0 {
                gap = !gap && rng.next() > 0.55;
                syl_len = if gap { (sr * (0.06 + 0.08 * rng.next().abs())) as usize } else { (sr * (0.14 + 0.12 * rng.next().abs())) as usize };
                syl_left = syl_len;
                f1 = 350.0 + 400.0 * rng.next().abs();
                f2 = 1100.0 + 1300.0 * rng.next().abs();
            }
            syl_left -= 1;
            let t = i as f32 / sr;
            let f0 = lo + (hi - lo) * (0.5 + 0.5 * (2.0 * std::f32::consts::PI * 0.9 * t + seed as f32).sin());
            ph += 2.0 * std::f32::consts::PI * f0 / sr;
            let mut v = 0.0;
            for k in 1..=24 {
                let fk = f0 * k as f32;
                if fk > 7_000.0 {
                    break;
                }
                let w = 1.0 / (1.0 + ((fk - f1) / 120.0).powi(2)) + 0.6 / (1.0 + ((fk - f2) / 200.0).powi(2)) + 0.03;
                v += w * (ph * k as f32).sin();
            }
            v += 0.15 * rng.next();
            let x = 1.0 - (syl_left as f32 / syl_len as f32);
            let env = if gap { 0.0 } else { (std::f32::consts::PI * x).sin().max(0.0).powf(0.6) };
            out.push(v * env);
        }
        // scale so the loudest 40 ms frame sits at `peak`
        let loud = out.chunks(FRAME).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).fold(0f32, f32::max);
        let want = 10f32.powf((peak * 60.0 - 60.0) / 20.0);
        let g = if loud > 0.0 { want / loud } else { 0.0 };
        out.iter_mut().for_each(|s| *s *= g);
        out
    }

    /// The room: the speaker's signal delayed by `delay` samples, through a few reflections and a
    /// short decaying tail, times `gain`.
    fn room(far: &[f32], delay: usize, gain: f32) -> Vec<f32> {
        let mut ir = vec![0f32; delay + 1_200];
        for &(at, g) in &[(0usize, 1.0f32), (23, -0.45), (61, 0.3), (140, -0.2), (311, 0.12), (530, -0.07)] {
            ir[delay + at] += g * gain;
        }
        let mut rng = Lcg(99);
        for k in 0..1_100 {
            ir[delay + 80 + k] += gain * 0.04 * rng.next() * (-(k as f32) / 250.0).exp();
        }
        let taps: Vec<(usize, f32)> = ir.iter().enumerate().filter(|(_, h)| **h != 0.0).map(|(k, &h)| (k, h)).collect();
        (0..far.len()).map(|i| taps.iter().filter(|(k, _)| *k <= i).map(|(k, h)| h * far[i - k]).sum()).collect()
    }

    fn to_i16(x: &[f32]) -> Vec<i16> {
        x.iter().map(|s| (s * 32768.0).round().clamp(-32768.0, 32767.0) as i16).collect()
    }

    /// Peak level (`level`) of the loudest 40 ms frame.
    fn peak(x: &[f32]) -> f32 {
        x.chunks(FRAME).map(|c| level(&to_i16(c))).fold(0f32, f32::max)
    }

    /// A scene: Nova AI's voice (`far`, 16 kHz) plays for `play_ms` through the room (`delay`
    /// samples, `gain`) into the microphone, with the user's `voice` added at `at_ms` and a little
    /// noise. The speaker's callback hands over what it played in bursts (two frames, then none),
    /// at `rate` (16 or 48 kHz; 0 = no reference, the old gate). Returns every frame as the session
    /// heard it, and the ear.
    /// One frame of a scene: its levels and what the gate said.
    #[derive(Debug, Clone, Copy)]
    struct Heard {
        raw: f32,
        level: f32,
        playing: bool,
        gate: Gate,
    }

    struct Scene<'a> {
        far: &'a [f32],
        gain: f32,
        delay: usize,
        voice: Option<(&'a [f32], u32)>,
        play_ms: u32,
        rate: u32,
        ear: Ear,
    }

    impl Scene<'_> {
        fn run(&mut self) -> Vec<Heard> {
            let ear = &mut self.ear;
            let mut mic = room(self.far, self.delay, self.gain);
            if let Some((v, at)) = self.voice {
                let at = (at * 16) as usize;
                for (i, s) in v.iter().enumerate() {
                    if let Some(m) = mic.get_mut(at + i) {
                        *m += s;
                    }
                }
            }
            let mut rng = Lcg(5);
            mic.iter_mut().for_each(|s| *s += 0.0005 * rng.next());
            let play_until = (self.play_ms * 16) as usize;
            // the reference at the device's rate
            let far: Vec<f32> = if self.rate == 48_000 {
                let mut up = Rate::new(MIC_RATE, 48_000).unwrap();
                let mut o = Vec::new();
                up.push(&self.far[..play_until.min(self.far.len())], &mut o);
                o
            } else {
                self.far[..play_until.min(self.far.len())].to_vec()
            };
            let k = if self.rate == 48_000 { 3 } else { 1 };
            let mut out = Vec::new();
            for f in 0..mic.len() / FRAME {
                let r = f * FRAME..(f + 1) * FRAME;
                let mut played = Vec::new();
                if f % 2 == 0 {
                    // what played meanwhile; silence once Nova AI stopped
                    for i in r.start * k..((f + 2) * FRAME) * k {
                        played.push(far.get(i).copied().unwrap_or(0.0));
                    }
                }
                let mut fr = to_i16(&mic[r.clone()]);
                let playing = r.start < play_until;
                let s = ear.clean_with(&mut fr, &played, self.rate, playing, 40);
                out.push(Heard { raw: s.raw, level: s.level, playing, gate: ear.gate(s, 40) });
            }
            out
        }
    }

    fn scene<'a>(far: &'a [f32], gain: f32, voice: Option<(&'a [f32], u32)>, rate: u32) -> Scene<'a> {
        Scene { far, gain, delay: 1_100, voice, play_ms: (far.len() / 16) as u32, rate, ear: Ear::new(None) }
    }

    /// The frame the user's voice starts in: its first 40 ms at a level of 0.3 or more.
    fn onset(voice: &[f32], at_ms: u32) -> usize {
        let first = voice.chunks(FRAME).position(|c| level(&to_i16(c)) >= 0.3).unwrap();
        (at_ms / 40) as usize + first
    }

    fn barges(h: &[Heard]) -> Vec<usize> {
        h.iter().enumerate().filter(|(_, x)| x.gate == Gate::Barge).map(|(i, _)| i).collect()
    }

    #[test]
    fn the_canceller_mode_holds_while_a_voice_builds_up() {
        let mut ear = Ear::new(None);
        // proven: AEC mode
        ear.ready(Some(20.0), true, AEC_READY_MS);
        assert!(ear.aec());
        // past the learning time, then a voice over the bar starts while the ERLE drops (double talk)
        for _ in 0..(LEARN_MS / 40 + 1) {
            ear.gate.feed(0.05, true, 40);
        }
        assert_eq!(ear.gate.feed(0.6, true, 40), Gate::Hold);
        assert!(ear.gate.voicing());
        ear.ready(Some(0.0), true, 40);
        assert!(ear.aec(), "no flip in the middle of a barge");
        // the voice goes on to its barge under the same rule
        let mut g = Gate::Hold;
        for _ in 0..4 {
            g = ear.gate.feed(0.6, true, 40);
            if g == Gate::Barge {
                break;
            }
        }
        assert_eq!(g, Gate::Barge);
        // once the window is quiet a lost canceller turns the mode off
        for _ in 0..(BARGE_WINDOW_MS / 40 + 1) {
            ear.gate.feed(0.0, true, 40);
        }
        assert!(!ear.gate.voicing());
        ear.ready(Some(0.0), true, 40);
        assert!(!ear.aec());
    }

    #[test]
    fn raw_gate_never_hears_a_normal_voice_over_a_loud_echo() {
        // the bug (2026-12-07 log): Nova AI's echo peaks at 0.7 and more in the microphone, so the
        // raw gate's bar is 0.85 and up; a normal "stop" (0.6) never gets through
        let far = speech(1, 12_000, 170.0, 240.0, 0.83);
        let stop = speech(7, 600, 100.0, 140.0, 0.6);
        let echo = peak(&room(&far, 1_100, 0.5));
        assert!((0.7..0.8).contains(&echo), "{echo}");
        let h = scene(&far, 0.5, Some((&stop, 9_000)), 0).run();
        assert!(barges(&h).is_empty());
    }

    #[test]
    fn echo_canceller_never_lets_nova_cut_herself_short() {
        let far = speech(1, 20_000, 170.0, 240.0, 0.83);
        // loud and louder echo, a 16 kHz and a 48 kHz speaker, a longer room delay
        for (gain, rate, delay) in [(0.5, 16_000, 1_100), (0.8, 16_000, 1_100), (0.5, 48_000, 1_100), (0.6, 48_000, 2_400)] {
            let mut sc = scene(&far, gain, None, rate);
            sc.delay = delay;
            let h = sc.run();
            assert!(barges(&h).is_empty(), "gain {gain}, rate {rate}: barged at {:?}", barges(&h));
            // it learned the room: the gate hears the cleaned microphone, where the echo is low
            assert!(sc.ear.aec(), "gain {gain}, rate {rate}: never ready");
            let tail = &h[h.len() - 100..];
            let loud = tail.iter().map(|x| x.level).fold(0f32, f32::max);
            let raw = tail.iter().map(|x| x.raw).fold(0f32, f32::max);
            assert!(raw > 0.65 && loud < 0.25, "gain {gain}, rate {rate}: raw {raw}, cleaned {loud}");
        }
    }

    #[test]
    fn a_spoken_stop_cuts_nova_within_300_ms() {
        let far = speech(1, 14_000, 170.0, 240.0, 0.83);
        for (seed, lo, hi, lv) in [(7, 100.0, 140.0, 0.6), (11, 190.0, 260.0, 0.6), (13, 110.0, 150.0, 0.55)] {
            let stop = speech(seed, 600, lo, hi, lv);
            for rate in [16_000, 48_000] {
                let mut sc = scene(&far, 0.5, Some((&stop, 10_000)), rate);
                let h = sc.run();
                let b = barges(&h);
                let o = onset(&stop, 10_000);
                assert_eq!(b.len(), 1, "voice {seed} at {rate}: {b:?}");
                let ms = (b[0] + 1 - o) as u32 * 40;
                assert!(b[0] >= o && ms <= 320, "voice {seed} at {rate}: {ms} ms after it began");
            }
        }
    }

    /// One frame through the ear as `clean_with` runs it: seen, ready (no ERLE yet), the gate.
    fn step(ear: &mut Ear, raw: f32, clean: f32) -> Gate {
        ear.seen(raw, clean, true, 40);
        ear.ready(None, true, 40);
        ear.gate(Sound { raw, level: clean, playing: true }, 40)
    }

    #[test]
    fn a_canceller_seen_at_work_lets_a_stop_through_before_its_erle_counts() {
        // the 2026-12-16 talk record: Nova AI's echo 0.5 to 0.6 in the microphone, 0.00 after the
        // canceller from her first second; its ERLE counted as ready only after 7 s, so the user's
        // "stop" (0.78 raw, 0.77 cleaned) never cut her off
        let mut ear = Ear::new(None);
        for _ in 0..SEEN_AFTER_MS.div_ceil(40) {
            assert_eq!(step(&mut ear, 0.55, 0.0), Gate::Hold);
        }
        assert!(!ear.aec(), "never in the warm-up");
        for _ in 0..(AEC_SEEN_MS / 40) {
            assert_eq!(step(&mut ear, 0.55, 0.0), Gate::Hold);
        }
        assert!(ear.aec(), "seen at work");
        // the gate learns the cleaned echo, then the user talks over her
        for _ in 0..(LEARN_MS / 40 + 1) {
            step(&mut ear, 0.55, 0.0);
        }
        let mut at = None;
        for f in 0..8 {
            if step(&mut ear, 0.78, 0.77) == Gate::Barge {
                at = Some((f + 1) * 40);
                break;
            }
        }
        let ms = at.expect("the stop cuts her off");
        assert!(ms <= 200, "{ms} ms");
    }

    #[test]
    fn a_canceller_that_leaks_is_never_seen_at_work() {
        let mut ear = Ear::new(None);
        for _ in 0..SEEN_AFTER_MS.div_ceil(40) {
            step(&mut ear, 0.6, 0.0);
        }
        // quiet stretches shorter than AEC_SEEN_MS between leaks of her voice: the proof starts over
        for _ in 0..10 {
            for _ in 0..(AEC_SEEN_MS / 40 - 2) {
                step(&mut ear, 0.6, 0.05);
            }
            step(&mut ear, 0.6, 0.45);
            assert!(!ear.aec());
        }
        // a stretch at the edge (0.1 to 0.3) neither proves nor disproves anything
        for _ in 0..50 {
            step(&mut ear, 0.6, 0.15);
        }
        assert!(!ear.aec());
        // her quiet voice (under SEEN_RAW) says nothing either
        for _ in 0..50 {
            step(&mut ear, 0.2, 0.0);
        }
        assert!(!ear.aec());
    }

    #[test]
    fn once_seen_short_leaks_keep_the_mode_and_a_lasting_leak_ends_it() {
        let mut ear = Ear::new(None);
        for _ in 0..((SEEN_AFTER_MS + SEEN_MAX) / 40) {
            step(&mut ear, 0.6, 0.0);
        }
        assert!(ear.aec());
        // two short leaks (80 ms each, under BARGE_MS_AEC): never a barge, the mode stays
        for _ in 0..2 {
            assert_ne!(step(&mut ear, 0.6, 0.4), Gate::Barge);
            assert_ne!(step(&mut ear, 0.6, 0.4), Gate::Barge);
            for _ in 0..10 {
                step(&mut ear, 0.6, 0.0);
            }
        }
        assert!(ear.aec());
        // the canceller stops working: leaks spaced so none builds up to a barge drain the count
        let mut steps = 0;
        while ear.aec() && steps < 2_000 {
            step(&mut ear, 0.6, 0.35);
            for _ in 0..6 {
                step(&mut ear, 0.6, 0.2);
            }
            steps += 1;
        }
        assert!(!ear.aec(), "the mode ends");
    }

    #[test]
    fn until_the_canceller_works_the_strict_gate_rules() {
        // the first seconds of a talk: the raw level and the strict bar, as before
        let far = speech(1, 6_000, 170.0, 240.0, 0.83);
        let stop = speech(7, 600, 100.0, 140.0, 0.6);
        let mut sc = scene(&far, 0.5, Some((&stop, 300)), 16_000);
        let h = sc.run();
        assert!(barges(&h).is_empty());
        assert!(!h[10].playing || h[10].gate == Gate::Hold);
        // a canceller kept from the last talk proves itself again, in AEC_READY_MS of playback
        let mut kept = sc.ear.take_echo();
        assert!(kept.is_some());
        let mut ear = Ear::new(kept.take());
        assert!(!ear.aec());
        let mut ready_at = None;
        for f in 0..100 {
            let r = f * FRAME..(f + 1) * FRAME;
            let mut fr = to_i16(&room(&far[..(f + 1) * FRAME], 1_100, 0.5)[r.clone()]);
            let s = ear.clean_with(&mut fr, &far[r], 16_000, true, 40);
            if ear.aec() && ready_at.is_none() {
                ready_at = Some(f);
            }
            assert_ne!(ear.gate(s, 40), Gate::Barge);
        }
        let at = ready_at.expect("ready again") as u32 * 40;
        assert!((AEC_READY_MS - 40..=AEC_READY_MS + 400).contains(&at), "{at} ms");
    }

    /// Real speech (Windows' voices, 16 kHz mono WAV files in `NOVA_WAVS`: `nova.wav` for Nova AI,
    /// `stop.wav` and `nova_stop.wav` for the user). Manual:
    /// `NOVA_WAVS=<folder> cargo test -- --ignored wav_stop`.
    #[test]
    #[ignore]
    fn wav_stop() {
        let dir = std::path::PathBuf::from(std::env::var("NOVA_WAVS").expect("NOVA_WAVS"));
        let read = |name: &str| -> Vec<f32> {
            let b = std::fs::read(dir.join(name)).unwrap();
            let at = b.windows(4).position(|w| w == b"data").unwrap() + 8;
            b[at..].as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c) as f32 / 32768.0).collect()
        };
        let far = read("nova.wav");
        let g = 10f32.powf((0.83 - peak(&far)) * 3.0);
        let far: Vec<f32> = far.iter().map(|s| s * g).collect();
        for gain in [0.5, 0.7] {
            let h = scene(&far, gain, None, 48_000).run();
            let raw = h.iter().map(|x| x.raw).fold(0f32, f32::max);
            println!("echo only, gain {gain}: raw peak {raw:.2}, barges {:?}", barges(&h));
            assert!(barges(&h).is_empty());
        }
        for name in ["stop.wav", "nova_stop.wav"] {
            let v = read(name);
            for lv in [0.6f32, 0.5] {
                let g = 10f32.powf((lv - peak(&v)) * 3.0);
                let v: Vec<f32> = v.iter().map(|s| s * g).collect();
                for at in [6_000u32, 12_000] {
                    let h = scene(&far, 0.5, Some((&v, at)), 48_000).run();
                    let o = onset(&v, at);
                    let b = barges(&h);
                    let ms = b.first().map(|&x| (x + 1).saturating_sub(o) * 40);
                    println!("{name} at {lv} from {at} ms: barge {ms:?} ms after it began, cleaned {:?}", h[o..o + 10].iter().map(|x| (x.level * 100.0).round() / 100.0).collect::<Vec<_>>());
                    assert!(b.len() <= 1 && b.first().is_none_or(|&x| x >= o), "{name} {lv} {at}");
                    // a normal voice (0.6) always cuts her short, within about 300 ms of its first sound
                    if lv >= 0.6 {
                        assert!(ms.is_some_and(|m| m <= 360), "{name} {lv} {at}: {ms:?}");
                    }
                }
            }
        }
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
        let script = vec![MicEvent::Frame(vec![1; FRAME]), MicEvent::Frame(vec![2; FRAME]), MicEvent::Lost];
        let mut mic = FakeMic::new(script.clone());
        assert_eq!(mic.start(Some("Mic A"), tx), Ok(DeviceUse::Picked));
        let got: Vec<MicEvent> = (0..3).map(|_| rx.blocking_recv().unwrap()).collect();
        assert_eq!(got, script);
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
        tx.try_send(MicEvent::Frame(vec![0; FRAME])).unwrap();
        let stop = AtomicBool::new(false);
        let reader = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(60));
            let a = rx.blocking_recv();
            let b = rx.blocking_recv();
            (a, b)
        });
        assert!(deliver_lost(&tx, &stop));
        let (a, b) = reader.join().unwrap();
        assert_eq!((a, b), (Some(MicEvent::Frame(vec![0; FRAME])), Some(MicEvent::Lost)));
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
