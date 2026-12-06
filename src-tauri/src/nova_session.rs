//! Nova's session engine: one Gemini Live conversation at a time, run in Rust (microphone in,
//! voice out), told to the page as `NovaEvent`s over a `Channel`.
//!
//! `prepare` claims the one session slot (`EBUSY`), picks the key and rung (`Ladder`; `ENOKEY`),
//! opens the speaker, then the microphone (`ENOMIC`), and returns the session's future; the
//! command spawns it on Tauri's runtime (the tests on a paused tokio clock). The session
//! connects through a `Connect` (`nova_link`), sends the setup, then pumps: link messages,
//! microphone frames (through `BargeGate`), a 33 ms tick (levels, captions, `thinking`,
//! playback drained, quiet) and the stop signal. Connect failures go to the ladder (its notice
//! is sent) and the next pick is tried; a dropped link with a resumption handle reconnects on
//! the same key and rung, up to `RECONNECTS` times in a row. Every end stops the microphone and
//! the speaker, closes the socket, then sends `State{resting}` and `Ended` last.
//!
//! Logs: states of the session, rung, counts, timings and failure kinds only; never
//! transcripts, prompts, device names or keys.

use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::FutureExt;
use serde::Serialize;
use serde_json::json;
use std::panic::AssertUnwindSafe;
use tokio::sync::{mpsc, watch};
use tokio::time::Instant;

use crate::nova::{self, NovaPrefs};
use crate::nova_audio::{self, BargeGate, DeviceUse, Gate, Mic, MicEvent, Speaker};
use crate::nova_ladder::{self, LADDER, Ladder, Notice, Pick, Rung};
use crate::nova_link::{Connect, Link, LinkIn};
use crate::nova_live::{self, Fail, ServerMsg, SetupOpts};

/// Appended to the persona's paragraph in every phase 2 session.
pub const PHASE2_RULES: &str = "You are Nova, the voice assistant inside Helm, a desktop terminal. Keep spoken answers short: one to three sentences. Answer in the language of the user's last sentence (English or Hebrew) unless they asked you to stick to one; \"switch to English\" or \"תענה בעברית\" sticks until they ask again. You cannot act on the computer yet: if asked to, say that this comes in a later update. When the user says goodbye or asks you to stop, say a short goodbye and call end_conversation.";
/// The system instruction of the `voice` sample.
pub const SAMPLE_SYSTEM: &str = "Read the user's text aloud exactly as written, nothing else.";

const MIC_DEFAULT_TEXT: &str = "The microphone you picked is not connected. Using the default.";
const MIC_LOST_TEXT: &str = "The microphone stopped working.";
const SPEAKER_LOST_TEXT: &str = "The speaker stopped working.";

/// A microphone level at least this loud is the user's voice (quiet and `thinking` rules).
const VOICE_LEVEL: f32 = 0.08;
/// No voice and no playback this long ends a session (`quiet`).
pub const QUIET: Duration = Duration::from_secs(20);
/// The same in sandbox mode.
pub const SANDBOX_QUIET: Duration = Duration::from_secs(2);
/// The microphone quiet this long after the user's words, with no reply yet: `thinking`.
const THINK_AFTER: Duration = Duration::from_millis(500);
/// A caption with no new piece this long is done.
const CAPTION_PAUSE: Duration = Duration::from_millis(800);
/// At most one caption update per stream in this time (10 a second).
const CAPTION_EVERY: Duration = Duration::from_millis(100);
/// The engine's tick: levels at most 30 a second.
const TICK: Duration = Duration::from_millis(33);
/// A level change smaller than this is not sent.
const LEVEL_STEP: f32 = 0.02;
/// How long the server may take to answer the setup.
const SETUP_WAIT: Duration = Duration::from_secs(15);
/// Reconnects with the resumption handle in a row before the session is `lost`.
const RECONNECTS: u32 = 3;
/// After `end_conversation` with no reply audio this long (the goodbye was said before the
/// call, or nothing comes), the session ends once playback is done.
const GOODBYE_WAIT: Duration = Duration::from_millis(2_500);
/// The longest the goodbye waits for its turn to complete before it ends once playback is done.
const GOODBYE_CAP: Duration = Duration::from_secs(8);
/// A microphone level older than this (no frames came) counts as silence.
const MIC_STALE: Duration = Duration::from_millis(150);
/// The longest a sample runs.
const SAMPLE_MAX: Duration = Duration::from_secs(15);

/// What the page hears about a session.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum NovaEvent {
    /// `resting`, `listening`, `thinking`, `speaking`.
    State { s: &'static str },
    /// The voice level, 0..1 (the user's while listening, Nova's while speaking).
    Level { v: f32 },
    /// What the user said so far (`done` once the sentence ended).
    Heard { text: String, done: bool },
    /// What Nova said so far.
    Said { text: String, done: bool },
    Notice { kind: &'static str, text: String },
    /// Always the last event: `stopped`, `goodbye`, `quiet`, `lost`, `mic`, `speaker`,
    /// `limit`, `refused`, `failed`.
    Ended { reason: &'static str },
}

/// Where the events go (the page's `Channel`); false = gone, which ends the session.
pub type Sink = Box<dyn FnMut(NovaEvent) -> bool + Send>;

/// The app's one Nova: the running session's stop signal and the ladder (kept for the run, so
/// used-up rungs and refused keys carry over to the next session).
#[derive(Default)]
pub struct Nova {
    ladder: Mutex<Ladder>,
    run: Mutex<Option<Running>>,
    next: AtomicU64,
}

struct Running {
    id: u64,
    stop: watch::Sender<bool>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl Nova {
    /// Asks the running session (or sample) to end. False when nothing runs.
    pub fn stop(&self) -> bool {
        match lock(&self.run).as_ref() {
            Some(r) => {
                let _ = r.stop.send(true);
                true
            }
            None => false,
        }
    }

    pub fn busy(&self) -> bool {
        lock(&self.run).is_some()
    }

    /// A Test that says ok: the key is no longer refused in this run.
    pub fn key_ok(&self, key_id: &str) {
        lock(&self.ladder).key_ok(key_id);
    }

    fn claim(&self) -> Result<(u64, watch::Receiver<bool>), String> {
        let mut run = lock(&self.run);
        if run.is_some() {
            return Err("EBUSY".into());
        }
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = watch::channel(false);
        *run = Some(Running { id, stop: tx });
        Ok((id, rx))
    }

    /// The slot, freed when the guard drops (also when a panic unwinds through it).
    fn slot(self: &Arc<Self>, id: u64) -> Slot {
        Slot { nova: self.clone(), id }
    }

    fn release(&self, id: u64) {
        let mut run = lock(&self.run);
        if run.as_ref().is_some_and(|r| r.id == id) {
            *run = None;
        }
    }

    fn pick(&self, keys: &[(String, String)], now: i64) -> Pick {
        let mut l = lock(&self.ladder);
        l.set_keys(keys);
        l.pick(keys, now)
    }
}

/// Frees the session slot by id when dropped, so a panic never leaves Nova busy for the run.
struct Slot {
    nova: Arc<Nova>,
    id: u64,
}

impl Drop for Slot {
    fn drop(&mut self) {
        self.nova.release(self.id);
    }
}

/// A conversation, or a sample (one short reply that speaks and closes; no microphone, no events).
pub enum Mode {
    Talk,
    Sample { voice: String, system: String, text: String },
}

/// Reads a key's secret by id.
pub type SecretFn = Box<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// What a session works with.
pub struct Env {
    /// The usable keys (id, label), in failover order.
    pub keys: Vec<(String, String)>,
    /// The secret of a key id (read when connecting; never logged).
    pub secret: SecretFn,
    pub connect: Arc<dyn Connect>,
    /// Read at start; changes apply to the next session.
    pub prefs: NovaPrefs,
    pub quiet: Duration,
    /// Unix seconds (the ladder's Pacific day).
    pub now: fn() -> i64,
}

/// The persona's paragraph, then the phase 2 rules.
pub fn system_text(p: &NovaPrefs) -> String {
    format!("{} {}", nova::persona_prompt(p), PHASE2_RULES)
}

/// Claims the slot, picks a key, opens the speaker and the microphone, and returns the
/// session to spawn (its output is the end reason). Errors: `EBUSY`, `ENOKEY`, the
/// microphone's (`ENOMIC`, `EMIC: ...`) or the speaker's (`ENOSPEAKER`, `ESPEAKER: ...`).
pub fn prepare(
    nova: &Arc<Nova>,
    env: Env,
    mode: Mode,
    mic: Option<Box<dyn Mic>>,
    mut spk: Box<dyn Speaker>,
    sink: Sink,
) -> Result<impl Future<Output = &'static str> + Send + use<>, String> {
    let (id, stop) = nova.claim()?;
    let slot = nova.slot(id);
    let opened = (|| {
        if env.keys.is_empty() || nova.pick(&env.keys, (env.now)()) == Pick::NoKeys {
            return Err("ENOKEY".to_string());
        }
        let spk_used = spk.start(env.prefs.speaker.as_deref())?;
        if spk_used == DeviceUse::Default {
            tracing::info!(area = "nova", "nova speaker picked is missing, using the default");
        }
        let mut mic_rx = None;
        let mut mic_default = false;
        let mic = match mic {
            Some(mut m) => {
                let (tx, rx) = mpsc::channel(64);
                match m.start(env.prefs.mic.as_deref(), tx) {
                    Ok(used) => {
                        mic_default = used == DeviceUse::Default;
                        mic_rx = Some(rx);
                        Some(m)
                    }
                    Err(e) => {
                        spk.stop();
                        return Err(e);
                    }
                }
            }
            None => None,
        };
        Ok((mic, mic_rx, mic_default))
    })();
    // an error (or a panic) drops `slot`, which frees it
    let (mic, mic_rx, mic_default) = opened?;
    let now = Instant::now();
    let mut s = Session {
        nova: nova.clone(),
        env,
        mode,
        sink,
        dead: false,
        mic,
        mic_rx,
        spk,
        stop,
        state: "resting",
        gate: BargeGate::new(),
        heard: Caption::default(),
        said: Caption::default(),
        started: now,
        live: false,
        was_live: false,
        retries: 0,
        quiet_from: now,
        last_voice: now,
        last_play: now,
        heard_at: None,
        turn_end: None,
        draining: false,
        in_turn: false,
        muted: false,
        goodbye_at: None,
        bye_audio: false,
        bye_done: false,
        broken: false,
        sample_sent: false,
        sample_done: false,
        mic_level: 0.0,
        mic_at: now,
        shown_level: 0.0,
        handle: None,
        turns: 0,
        first_audio: false,
        last_notice: None,
    };
    Ok(async move {
        if mic_default {
            s.notice("device", MIC_DEFAULT_TEXT.to_string());
        }
        // a panic in the session still ends it: devices stopped, slot freed, `Ended{failed}`
        let reason = match AssertUnwindSafe(s.run()).catch_unwind().await {
            Ok(r) => r,
            Err(_) => {
                tracing::error!(area = "nova", "nova session panicked");
                "failed"
            }
        };
        if AssertUnwindSafe(s.finish()).catch_unwind().await.is_err() {
            tracing::error!(area = "nova", "nova devices did not stop cleanly");
        }
        drop(slot);
        s.emit(NovaEvent::State { s: "resting" });
        s.emit(NovaEvent::Ended { reason });
        tracing::info!(
            area = "nova",
            reason,
            seconds = s.started.elapsed().as_secs(),
            turns = s.turns,
            "nova session end"
        );
        reason
    })
}

/// One caption stream: pieces joined, sent at most every `CAPTION_EVERY`, done after a pause.
#[derive(Default)]
struct Caption {
    text: String,
    dirty: bool,
    sent_at: Option<Instant>,
    piece_at: Option<Instant>,
}

impl Caption {
    fn push(&mut self, piece: &str, now: Instant) {
        self.text.push_str(piece);
        self.dirty = true;
        self.piece_at = Some(now);
    }

    /// What to send now, if anything: (text so far, done).
    fn poll(&mut self, now: Instant, end: bool) -> Option<(String, bool)> {
        if self.text.is_empty() {
            return None;
        }
        let paused = self.piece_at.is_some_and(|p| now - p >= CAPTION_PAUSE);
        if end || paused {
            let text = std::mem::take(&mut self.text);
            *self = Caption::default();
            return Some((text, true));
        }
        if self.dirty && self.sent_at.is_none_or(|s| now - s >= CAPTION_EVERY) {
            self.dirty = false;
            self.sent_at = Some(now);
            return Some((self.text.clone(), false));
        }
        None
    }
}

#[derive(Clone, Copy)]
enum Who {
    Heard,
    Said,
}

/// How a link ended.
enum Out {
    End(&'static str),
    /// Closed or dropped (`None`: no close reason, a setup that never came back, a goAway).
    Lost(Option<Fail>),
}

/// What comes after a failure.
enum Step {
    /// Connect again: on this key and rung with the handle, or (`None`) a fresh pick.
    Again(Option<(String, usize)>),
    End(&'static str),
}

enum Ev {
    Stop,
    Link(Option<LinkIn>),
    Mic(Option<MicEvent>),
    Tick,
    SetupLate,
}

/// A speaker that is not there (what is left once the real one was stopped).
struct NoSpeaker;
impl Speaker for NoSpeaker {
    fn start(&mut self, _: Option<&str>) -> Result<DeviceUse, String> {
        Err("ENOSPEAKER".into())
    }
    fn push(&self, _: &[i16]) {}
    fn flush(&self) {}
    fn playing(&self) -> bool {
        false
    }
    fn level(&self) -> f32 {
        0.0
    }
    fn stop(&mut self) {}
}

async fn stopped(rx: &mut watch::Receiver<bool>) {
    // a dropped sender counts as a stop too
    let _ = rx.wait_for(|v| *v).await;
}

async fn mic_next(rx: &mut Option<mpsc::Receiver<MicEvent>>) -> Option<MicEvent> {
    match rx {
        Some(r) => r.recv().await,
        None => std::future::pending().await,
    }
}

struct Session {
    nova: Arc<Nova>,
    env: Env,
    mode: Mode,
    sink: Sink,
    /// The sink failed: the page is gone.
    dead: bool,
    mic: Option<Box<dyn Mic>>,
    mic_rx: Option<mpsc::Receiver<MicEvent>>,
    spk: Box<dyn Speaker>,
    stop: watch::Receiver<bool>,
    state: &'static str,
    gate: BargeGate,
    heard: Caption,
    said: Caption,
    started: Instant,
    /// The current link answered its setup.
    live: bool,
    /// Some link of this session answered its setup.
    was_live: bool,
    /// Reconnects in a row without a setup answered.
    retries: u32,
    quiet_from: Instant,
    last_voice: Instant,
    last_play: Instant,
    /// The user's words came (and no reply audio yet).
    heard_at: Option<Instant>,
    /// When the last reply ended (`TurnComplete`, `Interrupted`).
    turn_end: Option<Instant>,
    /// Turn complete; `listening` once playback ends.
    draining: bool,
    /// Reply audio is coming in.
    in_turn: bool,
    /// The user barged in: the rest of this reply is dropped.
    muted: bool,
    /// When `end_conversation` was called.
    goodbye_at: Option<Instant>,
    /// Reply audio came after it.
    bye_audio: bool,
    /// ...and its turn completed.
    bye_done: bool,
    /// A send on the link failed (its writer is gone): the link counts as dropped.
    broken: bool,
    sample_sent: bool,
    sample_done: bool,
    mic_level: f32,
    /// When the last microphone frame came (a level with no frames behind it falls to 0).
    mic_at: Instant,
    shown_level: f32,
    handle: Option<String>,
    turns: u32,
    first_audio: bool,
    last_notice: Option<&'static str>,
}

impl Session {
    fn emit(&mut self, e: NovaEvent) {
        if self.dead {
            return;
        }
        if !(self.sink)(e) {
            self.dead = true;
        }
    }

    /// Sends on the link; a failure (the writer is gone) marks the link dropped.
    fn send(&mut self, link: &Link, text: String) {
        if link.tx.send(text).is_err() && !self.broken {
            self.broken = true;
            tracing::warn!(area = "nova", "nova link send failed");
        }
    }

    fn set_state(&mut self, s: &'static str) {
        if self.state != s {
            self.state = s;
            self.emit(NovaEvent::State { s });
        }
    }

    fn notice(&mut self, kind: &'static str, text: String) {
        self.last_notice = Some(kind);
        self.emit(NovaEvent::Notice { kind, text });
    }

    fn notice_of(&mut self, n: Notice) {
        self.notice(n.kind, n.text);
    }

    /// A ladder notice the user saw last is not repeated (the step to `text`, then the end).
    fn notice_once(&mut self, kind: &'static str, text: &str) {
        if self.last_notice != Some(kind) {
            self.notice(kind, text.to_string());
        }
    }

    fn record(&mut self, key: &str, rung: usize, fail: Fail) {
        tracing::warn!(area = "nova", rung, fail = ?fail, "nova failure");
        let n = lock(&self.nova.ladder).record(key, rung, fail, (self.env.now)());
        if let Some(n) = n {
            self.notice_of(n);
        }
    }

    fn caption(&mut self, who: Who, end: bool) {
        let now = Instant::now();
        let c = match who {
            Who::Heard => &mut self.heard,
            Who::Said => &mut self.said,
        };
        if let Some((text, done)) = c.poll(now, end) {
            self.emit(match who {
                Who::Heard => NovaEvent::Heard { text, done },
                Who::Said => NovaEvent::Said { text, done },
            });
        }
    }

    /// Connects (and reconnects) until the session ends; returns the end reason.
    async fn run(&mut self) -> &'static str {
        let mut target: Option<(String, usize)> = None;
        let mut first = true;
        loop {
            let (key, rung) = match target.take() {
                Some(t) => t,
                None => {
                    self.handle = None;
                    match self.nova.pick(&self.env.keys, (self.env.now)()) {
                        Pick::Use { key_id, rung } => (key_id, rung),
                        Pick::OutForToday => {
                            self.notice_once("out", nova_ladder::OUT_TEXT);
                            return "limit";
                        }
                        Pick::NoKeys => return "refused",
                    }
                }
            };
            if first {
                first = false;
                let talk = matches!(self.mode, Mode::Talk);
                tracing::info!(area = "nova", rung, keys = self.env.keys.len(), talk, "nova session start");
            }
            let Some(secret) = (self.env.secret)(&key) else {
                tracing::warn!(area = "nova", rung, "nova key not readable");
                self.record(&key, rung, Fail::Other);
                return "failed";
            };
            let model = match LADDER.get(rung).map(|r| r.0) {
                Some(Rung::Live(m)) => m,
                Some(Rung::Text(_)) | None => match self.env.connect.text(&secret) {
                    // the text rung comes with a later task
                    None => {
                        self.notice_once("text", nova_ladder::TEXT_TEXT);
                        return "limit";
                    }
                    Some(f) => match self.failed(&key, rung, Some(f)) {
                        Step::Again(t) => {
                            target = t;
                            continue;
                        }
                        Step::End(r) => return r,
                    },
                },
            };
            let connecting = self.env.connect.connect(secret);
            let linked = tokio::select! {
                r = connecting => Some(r),
                _ = stopped(&mut self.stop) => None,
            };
            let mut link = match linked {
                None => return "stopped",
                Some(Ok(l)) => l,
                Some(Err(f)) => match self.failed(&key, rung, Some(f)) {
                    Step::Again(t) => {
                        target = t;
                        continue;
                    }
                    Step::End(r) => return r,
                },
            };
            let (voice, system) = match &self.mode {
                Mode::Talk => (self.env.prefs.voice.clone(), system_text(&self.env.prefs)),
                Mode::Sample { voice, system, .. } => (voice.clone(), system.clone()),
            };
            let setup = nova_live::setup_message(&SetupOpts {
                model: model.to_string(),
                voice,
                system,
                resume: self.handle.clone(),
            });
            self.send(&link, setup.to_string());
            let out = self.pump(&mut link).await;
            // dropping the link closes the socket
            drop(link);
            match out {
                Out::End(r) => return r,
                Out::Lost(f) => match self.failed(&key, rung, f) {
                    Step::Again(t) => target = t,
                    Step::End(r) => return r,
                },
            }
        }
    }

    /// After a link failed or ended: a key or rung failure goes to the ladder and the next
    /// pick; a drop with a resumption handle reconnects (up to `RECONNECTS` in a row).
    fn failed(&mut self, key: &str, rung: usize, fail: Option<Fail>) -> Step {
        self.live = false;
        self.broken = false;
        // a reply cut by the drop never completes: no turn in flight, `listening` once
        // playback stops, so the state never sticks at `speaking`
        self.in_turn = false;
        self.muted = false;
        self.heard_at = None;
        if self.state == "speaking" || self.state == "thinking" {
            self.draining = true;
        }
        match fail {
            Some(f @ (Fail::Invalid | Fail::Quota | Fail::Model)) => {
                self.record(key, rung, f);
                self.handle = None;
                self.retries = 0;
                Step::Again(None)
            }
            other => {
                if self.handle.is_some() && self.retries < RECONNECTS {
                    self.retries += 1;
                    tracing::info!(area = "nova", rung, attempt = self.retries, "nova reconnect");
                    return Step::Again(Some((key.to_string(), rung)));
                }
                if self.handle.is_some() || self.was_live {
                    tracing::warn!(area = "nova", rung, fail = ?other, "nova link lost");
                    let n = lock(&self.nova.ladder).record(key, rung, Fail::Network, (self.env.now)());
                    if let Some(n) = n {
                        self.notice_of(n);
                    }
                    return Step::End("lost");
                }
                let f = other.unwrap_or(Fail::Network);
                self.record(key, rung, f);
                Step::End(if f == Fail::Network { "lost" } else { "failed" })
            }
        }
    }

    /// One link: messages, microphone frames, the tick and the stop signal.
    async fn pump(&mut self, link: &mut Link) -> Out {
        let mut tick = tokio::time::interval(TICK);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let setup_by = Instant::now() + SETUP_WAIT;
        loop {
            if self.dead {
                return Out::End("stopped");
            }
            if self.broken {
                return Out::Lost(None);
            }
            let live = self.live;
            let ev = tokio::select! {
                _ = stopped(&mut self.stop) => Ev::Stop,
                m = link.rx.recv() => Ev::Link(m),
                m = mic_next(&mut self.mic_rx) => Ev::Mic(m),
                _ = tick.tick() => Ev::Tick,
                _ = tokio::time::sleep_until(setup_by), if !live => Ev::SetupLate,
            };
            match ev {
                Ev::Stop => return Out::End("stopped"),
                Ev::Link(None) | Ev::Link(Some(LinkIn::Dropped)) => return Out::Lost(None),
                Ev::Link(Some(LinkIn::Closed(f))) => return Out::Lost(Some(f)),
                Ev::Link(Some(LinkIn::Msg(m))) => {
                    if let Some(out) = self.on_msg(m, link) {
                        return out;
                    }
                }
                // the microphone's thread ended without a word (a fake that played its script)
                Ev::Mic(None) => self.mic_rx = None,
                Ev::Mic(Some(MicEvent::Lost)) => {
                    self.notice("device", MIC_LOST_TEXT.to_string());
                    return Out::End("mic");
                }
                Ev::Mic(Some(MicEvent::Frame(f))) => self.on_frame(&f, link),
                Ev::Tick => {
                    if let Some(r) = self.on_tick() {
                        return Out::End(r);
                    }
                }
                Ev::SetupLate => {
                    tracing::warn!(area = "nova", "nova setup timed out");
                    return Out::Lost(Some(Fail::Network));
                }
            }
        }
    }

    fn on_msg(&mut self, m: ServerMsg, link: &Link) -> Option<Out> {
        let now = Instant::now();
        match m {
            ServerMsg::SetupComplete => {
                self.live = true;
                self.was_live = true;
                self.retries = 0;
                self.quiet_from = now;
                if self.state == "resting" {
                    self.set_state("listening");
                }
                if let Mode::Sample { text, .. } = &self.mode
                    && !self.sample_sent
                {
                    self.sample_sent = true;
                    let text = nova_live::text_message(text);
                    self.send(link, text);
                }
            }
            ServerMsg::Audio(pcm) => {
                if self.muted {
                    return None;
                }
                self.spk.push(&pcm);
                self.last_play = now;
                self.in_turn = true;
                self.draining = false;
                if self.goodbye_at.is_some() {
                    self.bye_audio = true;
                }
                if !self.first_audio {
                    self.first_audio = true;
                    tracing::info!(area = "nova", ms = self.started.elapsed().as_millis() as u64, "nova first audio");
                }
                // a reply: not thinking any more (the user's caption ends on its own rule)
                self.heard_at = None;
                self.set_state("speaking");
            }
            ServerMsg::Heard(t) => {
                // late pieces (they often come after the reply began) join the same caption
                self.heard.push(&t, now);
                // only words of a new turn (the user spoke since the last reply ended) lead to
                // `thinking`; a late piece of the last turn does not
                if !self.in_turn
                    && !self.draining
                    && self.state != "speaking"
                    && self.turn_end.is_none_or(|t| self.last_voice > t)
                {
                    self.heard_at = Some(now);
                }
                self.caption(Who::Heard, false);
            }
            ServerMsg::Said(t) => {
                if !self.muted {
                    self.said.push(&t, now);
                    self.caption(Who::Said, false);
                }
            }
            ServerMsg::Interrupted => {
                self.turn_end = Some(now);
                self.spk.flush();
                self.muted = false;
                self.in_turn = false;
                self.draining = false;
                self.caption(Who::Said, true);
                self.set_state("listening");
            }
            ServerMsg::TurnComplete => {
                self.caption(Who::Heard, true);
                self.caption(Who::Said, true);
                self.spk.end_turn();
                self.muted = false;
                self.in_turn = false;
                self.heard_at = None;
                self.turns += 1;
                self.turn_end = Some(now);
                if self.goodbye_at.is_some() && self.bye_audio {
                    self.bye_done = true;
                }
                if matches!(self.mode, Mode::Sample { .. }) {
                    self.sample_done = true;
                }
                if self.spk.playing() {
                    self.draining = true;
                } else {
                    self.set_state("listening");
                }
            }
            ServerMsg::ToolCalls(calls) => {
                for c in calls {
                    if c.id.is_empty() {
                        tracing::warn!(area = "nova", "nova tool call without id");
                        continue;
                    }
                    let answer = if c.name == "end_conversation" {
                        if self.goodbye_at.is_none() {
                            self.goodbye_at = Some(now);
                        }
                        json!({ "ok": true })
                    } else {
                        tracing::info!(area = "nova", tool = c.name.as_str(), "nova tool not available");
                        json!({ "error": "Not available yet." })
                    };
                    self.send(link, nova_live::tool_response(&c.id, &c.name, answer));
                }
            }
            ServerMsg::GoAway { ms } => {
                tracing::info!(area = "nova", ms, resumable = self.handle.is_some(), "nova go away");
                if self.handle.is_some() {
                    return Some(Out::Lost(None));
                }
            }
            ServerMsg::Resumable(h) => self.handle = Some(h),
            ServerMsg::ToolCancel(_) | ServerMsg::Other => {}
        }
        None
    }

    fn on_frame(&mut self, f: &[i16], link: &Link) {
        let now = Instant::now();
        let lv = nova_audio::level(f);
        self.mic_level = lv;
        self.mic_at = now;
        if lv >= VOICE_LEVEL {
            self.last_voice = now;
            // the user goes on talking
            if self.state == "thinking" {
                self.set_state("listening");
            }
        }
        if !self.live {
            return;
        }
        let dt = (f.len() as u64 * 1000 / u64::from(nova_audio::MIC_RATE)) as u32;
        match self.gate.feed(lv, self.spk.playing(), dt) {
            Gate::Hold => {}
            Gate::Send => {
                self.send(link, nova_live::audio_message(f));
            }
            Gate::Barge => {
                self.spk.flush();
                // the rest of a reply still coming is dropped until Gemini says it stopped
                self.muted = self.in_turn;
                self.draining = false;
                self.caption(Who::Said, true);
                self.set_state("listening");
                self.send(link, nova_live::audio_message(f));
            }
        }
    }

    /// Every `TICK`: devices, playback drained, goodbye, thinking, quiet, captions, the level.
    fn on_tick(&mut self) -> Option<&'static str> {
        let now = Instant::now();
        if self.spk.lost() {
            self.notice("device", SPEAKER_LOST_TEXT.to_string());
            return Some("speaker");
        }
        let playing = self.spk.playing();
        if playing {
            self.last_play = now;
        }
        if self.draining && !playing {
            self.draining = false;
            self.set_state("listening");
        }
        let talk = matches!(self.mode, Mode::Talk);
        if !talk {
            if self.sample_done && !playing {
                return Some("goodbye");
            }
            if now - self.started >= SAMPLE_MAX {
                // never a sound: say so (a sample that played and then hung is fine)
                return Some(if self.first_audio { "quiet" } else { "silent" });
            }
        }
        // the goodbye plays out: its turn completed and drained, or no reply came after the
        // call (said before it), or the cap
        if let Some(g) = self.goodbye_at
            && !playing
            && (self.bye_done || (!self.bye_audio && now - g >= GOODBYE_WAIT) || now - g >= GOODBYE_CAP)
        {
            return Some("goodbye");
        }
        if self.live
            && self.state == "listening"
            && let Some(h) = self.heard_at
            && now - h.max(self.last_voice) >= THINK_AFTER
        {
            self.set_state("thinking");
        }
        if talk && self.live && !playing && now - self.quiet_from.max(self.last_voice).max(self.last_play) >= self.env.quiet {
            return Some("quiet");
        }
        self.caption(Who::Heard, false);
        self.caption(Who::Said, false);
        if now - self.mic_at > MIC_STALE {
            self.mic_level = 0.0;
        }
        let v = match self.state {
            "speaking" => self.spk.level(),
            _ if self.live => self.mic_level,
            _ => 0.0,
        };
        if (v - self.shown_level).abs() >= LEVEL_STEP || (v == 0.0 && self.shown_level != 0.0) {
            self.shown_level = v;
            self.emit(NovaEvent::Level { v });
        }
        None
    }

    async fn finish(&mut self) {
        let mic = self.mic.take();
        let mut spk: Box<dyn Speaker> = std::mem::replace(&mut self.spk, Box::new(NoSpeaker));
        spk.flush();
        self.mic_rx = None;
        // the cpal devices' stop blocks for up to ~200 ms
        let _ = tokio::task::spawn_blocking(move || {
            if let Some(mut m) = mic {
                m.stop();
            }
            spk.stop();
        })
        .await;
    }
}

// ---- the commands' work (commands.rs wraps these) -------------------------------------------

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn app_env(sandbox: bool) -> Env {
    let connect: Arc<dyn Connect> = if sandbox {
        Arc::new(crate::nova_link::SandboxConnect)
    } else {
        Arc::new(crate::nova_link::LiveConnect)
    };
    Env {
        keys: nova::usable_keys(),
        secret: Box::new(nova::secret),
        connect,
        prefs: nova::prefs_get(),
        quiet: if sandbox { SANDBOX_QUIET } else { QUIET },
        now: unix_now,
    }
}

/// `nova_start`: a conversation with the saved prefs (sandbox mode: fakes and the scripted link).
pub fn start_talk(nova: &Arc<Nova>, sink: Sink) -> Result<impl Future<Output = &'static str> + Send + use<>, String> {
    let sandbox = crate::e2e::active();
    let env = app_env(sandbox);
    let (mic, spk): (Box<dyn Mic>, Box<dyn Speaker>) = if sandbox {
        (Box::new(sandbox_mic()), Box::new(nova_audio::FakeSpeaker::draining()))
    } else {
        (Box::new(nova_audio::CpalMic::new()), Box::new(nova_audio::CpalSpeaker::new()))
    };
    prepare(nova, env, Mode::Talk, Some(mic), spk, sink)
}

/// Sandbox mode's microphone: a quiet voice (level 0.3) for 1.2 s, then nothing.
fn sandbox_mic() -> nova_audio::FakeMic {
    let mut m = nova_audio::FakeMic::new(vec![MicEvent::Frame(vec![260; nova_audio::FRAME]); 30]);
    m.pace = Duration::from_millis(40);
    m
}

/// The words of a sample.
pub fn sample_text(kind: &str, lang: &str) -> Option<&'static str> {
    Some(match (kind, lang) {
        ("voice", "en") => "Hi, I'm Nova. This is how I sound.",
        ("voice", "he") => "שלום, כאן נובה. זה הקול שלי.",
        ("hear", "en") => "Good morning",
        ("hear", "he") => "בוקר טוב",
        _ => return None,
    })
}

/// `nova_sample`: `voice` reads a fixed line in the given voice; `hear` says good morning to
/// Nova with the saved prefs. `None` in sandbox mode (no sound, nothing runs).
pub fn start_sample(
    nova: &Arc<Nova>,
    kind: &str,
    voice: &str,
    lang: &str,
) -> Result<Option<impl Future<Output = &'static str> + Send + use<>>, String> {
    let text = sample_text(kind, lang).ok_or("EINVAL: unknown sample")?;
    if crate::e2e::active() {
        return if nova.busy() { Err("EBUSY".into()) } else { Ok(None) };
    }
    let env = app_env(false);
    let mode = if kind == "voice" {
        let voice = nova::clean_prefs(NovaPrefs { voice: voice.to_string(), ..NovaPrefs::default() }).voice;
        Mode::Sample { voice, system: SAMPLE_SYSTEM.to_string(), text: text.to_string() }
    } else {
        Mode::Sample { voice: env.prefs.voice.clone(), system: system_text(&env.prefs), text: text.to_string() }
    };
    prepare(nova, env, mode, None, Box::new(nova_audio::CpalSpeaker::new()), Box::new(|_| true)).map(Some)
}

/// A sample's end as the command's answer: finished or stopped is Ok, anything else the reason.
pub fn sample_result(reason: &'static str) -> Result<(), String> {
    match reason {
        "goodbye" | "quiet" | "stopped" => Ok(()),
        // `silent`: nothing played in 15 s
        other => Err(other.to_string()),
    }
}

/// The devices for Settings > Nova (sandbox mode: two made-up ones).
pub fn devices() -> nova_audio::Devices {
    if crate::e2e::active() {
        return nova_audio::Devices {
            inputs: vec!["Sandbox Microphone".into()],
            outputs: vec!["Sandbox Speakers".into()],
        };
    }
    nova_audio::devices()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nova_audio::{FakeMic, FakeSpeaker, FakeSpeakerState};
    use crate::nova_link::BoxFut;
    use crate::nova_live::ToolCall;
    use serde_json::Value;
    use std::collections::VecDeque;

    const SAY_EN: &str = include_str!("../tests/fixtures/nova/say-en.jsonl");
    const NOON: i64 = 1_796_000_000;
    const LONG: Duration = Duration::from_secs(600);

    /// What the fake link does on a connect.
    #[derive(Clone)]
    enum Plan {
        /// Opens; the test drives it through a `Conn`.
        Open,
        /// The handshake fails.
        Fail(Fail),
        /// Opens, reads the setup, then the server closes with this failure.
        CloseAfterSetup(Fail),
        /// Never answers.
        Hang,
    }

    /// The test's end of an open fake link.
    struct Conn {
        secret: String,
        out: mpsc::UnboundedReceiver<String>,
        tx: mpsc::Sender<LinkIn>,
    }

    impl Conn {
        async fn sent(&mut self) -> Value {
            let t = tokio::time::timeout(LONG, self.out.recv()).await.expect("nothing sent").expect("link closed");
            serde_json::from_str(&t).unwrap()
        }
        async fn msg(&self, m: ServerMsg) {
            let _ = self.tx.send(LinkIn::Msg(m)).await;
        }
        async fn drop_link(&self) {
            let _ = self.tx.send(LinkIn::Dropped).await;
        }
    }

    struct TestConnect {
        plans: Mutex<VecDeque<Plan>>,
        conns: mpsc::UnboundedSender<Conn>,
        /// (secret, setup message) of every setup a `CloseAfterSetup` link read.
        setups: Arc<Mutex<Vec<(String, Value)>>>,
    }

    impl Connect for TestConnect {
        fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>> {
            let plan = lock(&self.plans).pop_front().unwrap_or(Plan::Open);
            let conns = self.conns.clone();
            let setups = self.setups.clone();
            Box::pin(async move {
                let (out_tx, out_rx) = mpsc::unbounded_channel();
                let (in_tx, in_rx) = mpsc::channel(256);
                match plan {
                    Plan::Fail(f) => return Err(f),
                    Plan::Hang => std::future::pending::<()>().await,
                    Plan::Open => {
                        let _ = conns.send(Conn { secret, out: out_rx, tx: in_tx });
                    }
                    Plan::CloseAfterSetup(f) => {
                        let mut out_rx = out_rx;
                        tokio::spawn(async move {
                            if let Some(t) = out_rx.recv().await {
                                lock(&setups).push((secret, serde_json::from_str(&t).unwrap()));
                                let _ = in_tx.send(LinkIn::Closed(f)).await;
                            }
                        });
                    }
                }
                Ok(Link { tx: out_tx, rx: in_rx })
            })
        }
    }

    struct Rig {
        nova: Arc<Nova>,
        events: mpsc::UnboundedReceiver<NovaEvent>,
        conns: mpsc::UnboundedReceiver<Conn>,
        spk: Arc<Mutex<FakeSpeakerState>>,
        tap: Arc<Mutex<Option<mpsc::Sender<MicEvent>>>>,
        setups: Arc<Mutex<Vec<(String, Value)>>>,
        task: tokio::task::JoinHandle<&'static str>,
        /// Every event seen (levels left out).
        seen: Vec<NovaEvent>,
    }

    type Setups = Arc<Mutex<Vec<(String, Value)>>>;

    fn env_with(keys: &[&str], plans: Vec<Plan>, prefs: NovaPrefs) -> (Env, mpsc::UnboundedReceiver<Conn>, Setups) {
        let (ctx, crx) = mpsc::unbounded_channel();
        let setups = Arc::new(Mutex::new(Vec::new()));
        let connect = Arc::new(TestConnect { plans: Mutex::new(plans.into()), conns: ctx, setups: setups.clone() });
        let env = Env {
            keys: keys.iter().map(|k| (k.to_string(), format!("Key {k}"))).collect(),
            secret: Box::new(|id| Some(format!("secret-{id}"))),
            connect,
            prefs,
            quiet: QUIET,
            now: || NOON,
        };
        (env, crx, setups)
    }

    fn rig_with(nova: Arc<Nova>, keys: &[&str], plans: Vec<Plan>, prefs: NovaPrefs) -> Rig {
        let (env, conns, setups) = env_with(keys, plans, prefs);
        let mic = FakeMic::new(Vec::new());
        let tap = mic.tap.clone();
        let spk = FakeSpeaker::new();
        let spk_state = spk.state.clone();
        let (etx, events) = mpsc::unbounded_channel();
        let fut = prepare(&nova, env, Mode::Talk, Some(Box::new(mic)), Box::new(spk), Box::new(move |e| etx.send(e).is_ok()))
            .expect("the session starts");
        Rig { nova, events, conns, spk: spk_state, tap, setups, task: tokio::spawn(fut), seen: Vec::new() }
    }

    fn rig(plans: Vec<Plan>) -> Rig {
        rig_with(Arc::new(Nova::default()), &["A", "B"], plans, NovaPrefs::default())
    }

    fn voice(level: f32) -> MicEvent {
        // a constant signal's level is its RMS in dBFS mapped -60..0 to 0..1
        let amp = (32767.0 * 10f32.powf((level * 60.0 - 60.0) / 20.0)).round() as i16;
        MicEvent::Frame(vec![amp; nova_audio::FRAME])
    }

    impl Rig {
        async fn conn(&mut self) -> Conn {
            tokio::time::timeout(LONG, self.conns.recv()).await.expect("no connect").unwrap()
        }

        /// A connect answered: returns the link with its setup read.
        async fn live(&mut self) -> (Conn, Value) {
            let mut c = self.conn().await;
            let setup = c.sent().await;
            c.msg(ServerMsg::SetupComplete).await;
            self.until(|e| *e == NovaEvent::State { s: "listening" }).await;
            (c, setup)
        }

        /// The next event that is not a level, or `None` once the session is gone.
        async fn next(&mut self) -> Option<NovaEvent> {
            loop {
                let e = tokio::time::timeout(LONG, self.events.recv()).await.expect("no event")?;
                if !matches!(e, NovaEvent::Level { .. }) {
                    self.seen.push(e.clone());
                    return Some(e);
                }
            }
        }

        async fn until(&mut self, want: impl Fn(&NovaEvent) -> bool) -> NovaEvent {
            loop {
                let e = self.next().await.expect("the session ended first");
                if want(&e) {
                    return e;
                }
            }
        }

        /// Events up to the end; checks `Ended` is the last and comes right after `resting`.
        async fn end(&mut self) -> &'static str {
            while self.next().await.is_some() {}
            let n = self.seen.len();
            assert!(n >= 2, "{:?}", self.seen);
            assert_eq!(self.seen[n - 2], NovaEvent::State { s: "resting" }, "{:?}", self.seen);
            let NovaEvent::Ended { reason } = self.seen[n - 1] else { panic!("last is not Ended: {:?}", self.seen) };
            let task_reason = (&mut self.task).await.unwrap();
            assert_eq!(task_reason, reason);
            assert!(!self.nova.busy(), "the slot is free after the end");
            reason
        }

        fn mic(&self, e: MicEvent) {
            self.tap.lock().unwrap().as_ref().expect("the mic is open").try_send(e).unwrap();
        }

        /// Whether `Ended` came yet (reads what is waiting, without blocking).
        fn ended_yet(&mut self) -> bool {
            while let Ok(e) = self.events.try_recv() {
                if !matches!(e, NovaEvent::Level { .. }) {
                    self.seen.push(e);
                }
            }
            self.seen.iter().any(|e| matches!(e, NovaEvent::Ended { .. }))
        }

        fn mic_open(&self) -> bool {
            self.tap.lock().unwrap().is_some()
        }

        fn spk(&self) -> std::sync::MutexGuard<'_, FakeSpeakerState> {
            self.spk.lock().unwrap()
        }

        fn states(&self) -> Vec<&'static str> {
            self.seen.iter().filter_map(|e| if let NovaEvent::State { s } = e { Some(*s) } else { None }).collect()
        }

        fn notices(&self) -> Vec<(&'static str, String)> {
            self.seen
                .iter()
                .filter_map(|e| if let NovaEvent::Notice { kind, text } = e { Some((*kind, text.clone())) } else { None })
                .collect()
        }
    }

    async fn sleep_ms(ms: u64) {
        tokio::time::sleep(Duration::from_millis(ms)).await;
    }

    fn fixture(fx: &str) -> Vec<ServerMsg> {
        let mut all = Vec::new();
        for l in fx.lines().filter(|l| !l.trim().is_empty()) {
            let v: Value = serde_json::from_str(l).unwrap();
            if let Some(b) = v.get("binary") {
                all.extend(nova_live::parse_server(b.to_string().as_bytes()).unwrap());
            }
        }
        all
    }

    #[tokio::test(start_paused = true)]
    async fn happy_turn_states_and_captions() {
        let mut r = rig(vec![]);
        let mut c = r.conn().await;
        let setup = c.sent().await;
        assert_eq!(setup["setup"]["model"], "models/gemini-4-live");
        assert_eq!(c.secret, "secret-A");
        let msgs = fixture(SAY_EN);
        let said: String = msgs.iter().filter_map(|m| if let ServerMsg::Said(t) = m { Some(t.as_str()) } else { None }).collect();
        for m in msgs {
            c.msg(m).await;
        }
        let e = r.until(|e| matches!(e, NovaEvent::Said { done: true, .. })).await;
        assert_eq!(e, NovaEvent::Said { text: said.clone(), done: true });
        assert_eq!(said, "Good morning, I hope you have a wonderful day ahead!");
        // still playing: still speaking; drained: listening
        sleep_ms(500).await;
        assert_eq!(r.states(), vec!["listening", "speaking"]);
        r.spk().playing = false;
        r.until(|e| *e == NovaEvent::State { s: "listening" }).await;
        assert!(!r.spk().pushed.is_empty(), "audio reached the speaker");
        assert_eq!(r.spk().turn_ends, 1, "the end of the turn reached the speaker");
        // captions are joined pieces: never a piece alone after the first
        for e in &r.seen {
            if let NovaEvent::Said { text, .. } = e {
                assert!(said.starts_with(text.as_str()), "{text}");
            }
        }
        r.nova.stop();
        assert_eq!(r.end().await, "stopped");
        assert_eq!(r.states(), vec!["listening", "speaking", "listening", "resting"]);
    }

    #[tokio::test(start_paused = true)]
    async fn stop_during_connect_and_speaking_ends_clean() {
        // while the link still connects
        let mut r = rig(vec![Plan::Hang]);
        sleep_ms(200).await;
        assert!(r.nova.stop());
        assert_eq!(r.end().await, "stopped");
        assert_eq!(r.seen, vec![NovaEvent::State { s: "resting" }, NovaEvent::Ended { reason: "stopped" }]);
        assert!(!r.mic_open(), "mic stopped");
        assert!(!r.spk().running, "speaker stopped");
        assert!(r.spk().flushes >= 1, "speaker flushed");
        assert!(r.events.try_recv().is_err(), "nothing after Ended");

        // while audio plays
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(ServerMsg::Audio(vec![500; 2400])).await;
        r.until(|e| *e == NovaEvent::State { s: "speaking" }).await;
        assert!(r.spk().playing);
        r.nova.stop();
        assert_eq!(r.end().await, "stopped");
        assert!(!r.spk().running && !r.spk().playing && r.spk().flushes >= 1);
        assert!(!r.mic_open());
        assert!(c.tx.is_closed() || c.tx.send(LinkIn::Dropped).await.is_err(), "the link is closed");
    }

    #[tokio::test(start_paused = true)]
    async fn barge_flushes_playback() {
        let mut r = rig(vec![]);
        let (mut c, _) = r.live().await;
        c.msg(ServerMsg::Audio(vec![500; 24_000])).await;
        r.until(|e| *e == NovaEvent::State { s: "speaking" }).await;
        // the echo (quiet) is held back
        r.mic(voice(0.3));
        sleep_ms(40).await;
        // the user talks over Nova: 0.7 for 300 ms
        for _ in 0..8 {
            r.mic(voice(0.7));
            sleep_ms(40).await;
        }
        assert_eq!(r.spk().flushes, 1);
        r.until(|e| *e == NovaEvent::State { s: "listening" }).await;
        // the voice after the barge goes to Gemini; the held echo did not
        let first = c.sent().await;
        assert!(first["realtimeInput"]["audio"]["data"].is_string(), "{first}");
        let mut sent = 1;
        while c.out.try_recv().is_ok() {
            sent += 1;
        }
        assert_eq!(sent, 2, "the barging frame and the one after it");
        // the rest of the interrupted reply is dropped until Gemini says it stopped
        let before = r.spk().pushed.len();
        c.msg(ServerMsg::Audio(vec![1; 100])).await;
        c.msg(ServerMsg::Interrupted).await;
        c.msg(ServerMsg::Audio(vec![2; 100])).await;
        sleep_ms(100).await;
        assert_eq!(r.spk().pushed.len(), before + 100);
        r.nova.stop();
        r.end().await;
    }

    #[tokio::test(start_paused = true)]
    async fn goodbye_tool_ends_after_playback() {
        let mut r = rig(vec![]);
        let (mut c, _) = r.live().await;
        c.msg(ServerMsg::Audio(vec![500; 24_000])).await;
        c.msg(ServerMsg::ToolCalls(vec![
            ToolCall { id: String::new(), name: "end_conversation".into(), args: json!({}) },
            ToolCall { id: "t1".into(), name: "list_projects".into(), args: json!({}) },
            ToolCall { id: "g1".into(), name: "end_conversation".into(), args: json!({}) },
        ]))
        .await;
        let a = c.sent().await;
        let f = &a["toolResponse"]["functionResponses"][0];
        assert_eq!((f["id"].as_str(), f["response"]["error"].as_str()), (Some("t1"), Some("Not available yet.")));
        let b = c.sent().await;
        let f = &b["toolResponse"]["functionResponses"][0];
        assert_eq!((f["id"].as_str(), f["name"].as_str()), (Some("g1"), Some("end_conversation")));
        assert_eq!(f["response"], json!({"ok": true}));
        assert!(c.out.try_recv().is_err(), "the call without an id is not answered");
        // still playing: no end, however long
        sleep_ms(30_000).await;
        assert!(!r.seen.iter().any(|e| matches!(e, NovaEvent::Ended { .. })));
        while let Ok(e) = r.events.try_recv() {
            assert!(!matches!(e, NovaEvent::Ended { .. }), "ended while playing");
        }
        r.spk().playing = false;
        assert_eq!(r.end().await, "goodbye");
        assert!(!r.mic_open());
    }

    fn bye() -> ServerMsg {
        ServerMsg::ToolCalls(vec![ToolCall { id: "g1".into(), name: "end_conversation".into(), args: json!({}) }])
    }

    #[tokio::test(start_paused = true)]
    async fn goodbye_said_before_the_call_ends_once_nothing_more_comes() {
        // Nova said goodbye, then called the tool: it ends once playback is done and no reply
        // came after the call for GOODBYE_WAIT
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(ServerMsg::Audio(vec![500; 2_400])).await;
        c.msg(bye()).await;
        c.msg(ServerMsg::TurnComplete).await;
        let t0 = Instant::now();
        sleep_ms(100).await;
        r.spk().playing = false;
        sleep_ms(1_000).await;
        assert!(!r.ended_yet(), "not cut off right after the call");
        assert_eq!(r.end().await, "goodbye");
        let after = t0.elapsed();
        assert!(after >= GOODBYE_WAIT && after < GOODBYE_WAIT + Duration::from_millis(200), "{after:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn goodbye_said_after_the_call_plays_to_the_end() {
        // the common order: the call first, the spoken goodbye after the tool response
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(bye()).await;
        sleep_ms(1_000).await;
        assert!(!r.ended_yet(), "waits for the goodbye's audio");
        c.msg(ServerMsg::Audio(vec![500; 24_000])).await;
        sleep_ms(500).await;
        c.msg(ServerMsg::Audio(vec![500; 24_000])).await;
        c.msg(ServerMsg::TurnComplete).await;
        sleep_ms(3_000).await;
        assert!(!r.ended_yet(), "still playing the goodbye");
        r.spk().playing = false;
        assert_eq!(r.end().await, "goodbye");
        assert_eq!(r.spk().pushed.len(), 48_000, "the whole goodbye reached the speaker");
        // the turn never completes: the cap, once playback is done
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(bye()).await;
        let t0 = Instant::now();
        c.msg(ServerMsg::Audio(vec![500; 100])).await;
        sleep_ms(200).await;
        r.spk().playing = false;
        assert_eq!(r.end().await, "goodbye");
        let after = t0.elapsed();
        assert!(after >= GOODBYE_CAP && after < GOODBYE_CAP + Duration::from_millis(200), "{after:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn late_heard_joins_the_caption_and_never_flashes_thinking() {
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(ServerMsg::Heard("Good".into())).await;
        c.msg(ServerMsg::Audio(vec![500; 2_400])).await;
        r.until(|e| *e == NovaEvent::State { s: "speaking" }).await;
        // the rest of the user's words come after the reply began
        c.msg(ServerMsg::Heard(" morning".into())).await;
        c.msg(ServerMsg::Said("Hi".into())).await;
        c.msg(ServerMsg::TurnComplete).await;
        let e = r.until(|e| matches!(e, NovaEvent::Heard { done: true, .. })).await;
        assert_eq!(e, NovaEvent::Heard { text: "Good morning".into(), done: true });
        r.spk().playing = false;
        r.until(|e| *e == NovaEvent::State { s: "listening" }).await;
        // one more late piece after the turn: a caption of its own, done after its pause, no thinking
        c.msg(ServerMsg::Heard("!".into())).await;
        sleep_ms(2_000).await;
        r.nova.stop();
        r.end().await;
        assert!(!r.states().contains(&"thinking"), "{:?}", r.states());
        let heard: Vec<&NovaEvent> = r.seen.iter().filter(|e| matches!(e, NovaEvent::Heard { done: true, .. })).collect();
        assert_eq!(heard.len(), 2, "{heard:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn a_failed_send_counts_as_a_drop() {
        // the socket's writer is gone (half-open): the next send fails, the link counts as
        // dropped, and the session reconnects with the handle instead of sitting in listening
        let mut r = rig(vec![]);
        let (mut c, _) = r.live().await;
        c.msg(ServerMsg::Resumable("h1".into())).await;
        sleep_ms(50).await;
        c.out.close();
        r.mic(voice(0.5));
        let mut c2 = r.conn().await;
        assert_eq!(c2.sent().await["setup"]["sessionResumption"]["handle"], "h1");
        r.nova.stop();
        r.end().await;
        // without a handle: offline, lost
        let mut r = rig(vec![]);
        let (mut c, _) = r.live().await;
        c.out.close();
        r.mic(voice(0.5));
        assert_eq!(r.end().await, "lost");
        assert_eq!(r.notices()[0].0, "offline");
    }

    #[tokio::test(start_paused = true)]
    async fn a_reconnect_mid_reply_never_sticks_at_speaking() {
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(ServerMsg::Resumable("h1".into())).await;
        c.msg(ServerMsg::Audio(vec![500; 24_000])).await;
        r.until(|e| *e == NovaEvent::State { s: "speaking" }).await;
        c.drop_link().await;
        let mut c2 = r.conn().await;
        c2.sent().await;
        c2.msg(ServerMsg::SetupComplete).await;
        // the cut reply drains, then listening; new audio is not muted
        r.spk().playing = false;
        r.until(|e| *e == NovaEvent::State { s: "listening" }).await;
        let before = r.spk().pushed.len();
        c2.msg(ServerMsg::Audio(vec![1; 100])).await;
        r.until(|e| *e == NovaEvent::State { s: "speaking" }).await;
        assert_eq!(r.spk().pushed.len(), before + 100);
        r.nova.stop();
        r.end().await;
    }

    /// A link that panics when asked to connect.
    struct PanicConnect;
    impl Connect for PanicConnect {
        fn connect(&self, _: String) -> BoxFut<Result<Link, Fail>> {
            panic!("a bug in the link");
        }
    }

    /// A speaker that panics when opened.
    struct PanicSpeaker;
    impl Speaker for PanicSpeaker {
        fn start(&mut self, _: Option<&str>) -> Result<DeviceUse, String> {
            panic!("a bug in the speaker");
        }
        fn push(&self, _: &[i16]) {}
        fn flush(&self) {}
        fn playing(&self) -> bool {
            false
        }
        fn level(&self) -> f32 {
            0.0
        }
        fn stop(&mut self) {}
    }

    #[tokio::test(start_paused = true)]
    async fn a_panic_frees_the_slot_and_ends_failed() {
        let nova = Arc::new(Nova::default());
        // in the session: devices stopped, resting and Ended{failed} last, the slot free
        let (mut env, _, _) = env_with(&["A"], vec![], NovaPrefs::default());
        env.connect = Arc::new(PanicConnect);
        let mic = FakeMic::new(Vec::new());
        let tap = mic.tap.clone();
        let spk = FakeSpeaker::new();
        let st = spk.state.clone();
        let (etx, mut events) = mpsc::unbounded_channel();
        let fut = prepare(&nova, env, Mode::Talk, Some(Box::new(mic)), Box::new(spk), Box::new(move |e| etx.send(e).is_ok())).unwrap();
        assert_eq!(tokio::spawn(fut).await.unwrap(), "failed");
        let mut all = Vec::new();
        while let Some(e) = events.recv().await {
            all.push(e);
        }
        assert_eq!(all, vec![NovaEvent::State { s: "resting" }, NovaEvent::Ended { reason: "failed" }]);
        assert!(!nova.busy());
        assert!(tap.lock().unwrap().is_none() && !st.lock().unwrap().running);
        // in `prepare` after the slot was claimed
        let (env, _, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let n = nova.clone();
        let r = std::panic::catch_unwind(AssertUnwindSafe(|| {
            let _ = prepare(&n, env, Mode::Talk, None, Box::new(PanicSpeaker), Box::new(|_| true));
        }));
        assert!(r.is_err());
        assert!(!nova.busy(), "a panic in prepare frees the slot");
    }

    #[tokio::test(start_paused = true)]
    async fn quiet_ends_after_20s() {
        let mut r = rig(vec![]);
        let (_c, _) = r.live().await;
        sleep_ms(19_000).await;
        r.mic(voice(0.5));
        let at = Instant::now();
        assert_eq!(r.end().await, "quiet");
        let after = at.elapsed();
        assert!(after >= QUIET && after < QUIET + Duration::from_millis(200), "{after:?}");
        // a quiet session never shows thinking (no words came)
        assert!(!r.states().contains(&"thinking"));
    }

    #[tokio::test(start_paused = true)]
    async fn thinking_after_words_and_a_quiet_mic() {
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        r.mic(voice(0.5));
        c.msg(ServerMsg::Heard("Good".into())).await;
        c.msg(ServerMsg::Heard(" morning".into())).await;
        let t0 = Instant::now();
        r.until(|e| *e == NovaEvent::State { s: "thinking" }).await;
        assert!(t0.elapsed() >= THINK_AFTER, "{:?}", t0.elapsed());
        // the words are done after a pause of 800 ms
        let e = r.until(|e| matches!(e, NovaEvent::Heard { done: true, .. })).await;
        assert_eq!(e, NovaEvent::Heard { text: "Good morning".into(), done: true });
        c.msg(ServerMsg::Audio(vec![500; 100])).await;
        r.until(|e| *e == NovaEvent::State { s: "speaking" }).await;
        r.nova.stop();
        r.end().await;
    }

    #[tokio::test(start_paused = true)]
    async fn drop_reconnects_with_handle_then_gives_up() {
        let mut r = rig(vec![]);
        let (c, first) = r.live().await;
        assert_eq!(first["setup"]["sessionResumption"], json!({}));
        c.msg(ServerMsg::Resumable("h1".into())).await;
        sleep_ms(50).await;
        c.drop_link().await;
        // a reconnect that works resets the count
        let mut c = r.conn().await;
        assert_eq!(c.sent().await["setup"]["sessionResumption"]["handle"], "h1");
        c.msg(ServerMsg::SetupComplete).await;
        sleep_ms(50).await;
        c.drop_link().await;
        // three reconnects in a row that drop: lost
        for _ in 0..RECONNECTS {
            let mut c = r.conn().await;
            assert_eq!(c.sent().await["setup"]["sessionResumption"]["handle"], "h1");
            assert_eq!(c.secret, "secret-A");
            c.drop_link().await;
        }
        assert_eq!(r.end().await, "lost");
        assert_eq!(r.notices(), vec![("offline", nova_ladder::OFFLINE_TEXT.to_string())]);
        assert!(!r.mic_open(), "mic closed");
        assert!(r.conns.try_recv().is_err(), "no fourth reconnect");
    }

    #[tokio::test(start_paused = true)]
    async fn go_away_reconnects_and_no_handle_is_lost() {
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.msg(ServerMsg::Resumable("h2".into())).await;
        c.msg(ServerMsg::GoAway { ms: 5_000 }).await;
        let mut c2 = r.conn().await;
        assert_eq!(c2.sent().await["setup"]["sessionResumption"]["handle"], "h2");
        assert!(c.tx.is_closed() || c.tx.send(LinkIn::Dropped).await.is_err(), "the old link is closed");
        r.nova.stop();
        r.end().await;
        // a drop without a handle: offline, lost
        let mut r = rig(vec![]);
        let (c, _) = r.live().await;
        c.drop_link().await;
        assert_eq!(r.end().await, "lost");
        assert_eq!(r.notices()[0].0, "offline");
    }

    #[tokio::test(start_paused = true)]
    async fn quota_walks_the_ladder_on_one_key() {
        let q = Plan::CloseAfterSetup(Fail::Quota);
        let mut r = rig(vec![q.clone(), q.clone(), q]);
        assert_eq!(r.end().await, "limit");
        let setups = r.setups.lock().unwrap().clone();
        let models: Vec<&str> = setups.iter().map(|(_, s)| s["setup"]["model"].as_str().unwrap()).collect();
        assert_eq!(
            models,
            vec!["models/gemini-4-live", "models/gemini-3.8-live", "models/gemini-2.5-flash-native-audio-preview-12-2025"]
        );
        assert!(setups.iter().all(|(k, _)| k == "secret-A"), "key A only");
        let kinds: Vec<&str> = r.notices().iter().map(|n| n.0).collect();
        assert_eq!(kinds, vec!["stepdown", "stepdown", "text"]);
        // the next session starts on the text rung: the same end, the notice once
        let mut r = rig_with(r.nova.clone(), &["A", "B"], vec![], NovaPrefs::default());
        assert_eq!(r.end().await, "limit");
        assert_eq!(r.notices(), vec![("text", nova_ladder::TEXT_TEXT.to_string())]);
    }

    #[tokio::test(start_paused = true)]
    async fn refused_key_uses_the_next_then_refused() {
        let mut r = rig(vec![Plan::Fail(Fail::Invalid)]);
        let (c, _) = r.live().await;
        assert_eq!(c.secret, "secret-B");
        assert_eq!(r.notices(), vec![("refused", "Google refused the key Key A. Using Key B instead.".to_string())]);
        r.nova.stop();
        r.end().await;
        // B refused too: refused, and the next start has no key
        let mut r = rig_with(r.nova.clone(), &["A", "B"], vec![Plan::Fail(Fail::Invalid)], NovaPrefs::default());
        assert_eq!(r.end().await, "refused");
        let (env, _, _) = env_with(&["A", "B"], vec![], NovaPrefs::default());
        let e = prepare(&r.nova, env, Mode::Talk, None, Box::new(FakeSpeaker::new()), Box::new(|_| true)).err();
        assert_eq!(e.as_deref(), Some("ENOKEY"));
        // a network failure at the start: offline, lost, the key stays
        let mut r = rig(vec![Plan::Fail(Fail::Network)]);
        assert_eq!(r.end().await, "lost");
        assert_eq!(r.notices()[0].0, "offline");
        let mut r = rig(vec![Plan::Fail(Fail::Other)]);
        assert_eq!(r.end().await, "failed");
        assert_eq!(r.notices()[0].0, "failed");
    }

    #[tokio::test(start_paused = true)]
    async fn mic_lost_ends_with_notice() {
        let mut r = rig(vec![]);
        let (_c, _) = r.live().await;
        r.mic(MicEvent::Lost);
        assert_eq!(r.end().await, "mic");
        assert_eq!(r.notices(), vec![("device", "The microphone stopped working.".to_string())]);
        assert!(!r.spk().running);
    }

    #[tokio::test(start_paused = true)]
    async fn speaker_lost_ends_with_notice() {
        let mut r = rig(vec![]);
        let (_c, _) = r.live().await;
        r.spk().lost = true;
        assert_eq!(r.end().await, "speaker");
        assert_eq!(r.notices(), vec![("device", "The speaker stopped working.".to_string())]);
        assert!(!r.mic_open());
    }

    #[tokio::test(start_paused = true)]
    async fn channel_gone_ends_session() {
        let mut r = rig(vec![]);
        let mut c = r.conn().await;
        c.sent().await;
        r.events.close();
        c.msg(ServerMsg::SetupComplete).await;
        let reason = tokio::time::timeout(LONG, &mut r.task).await.expect("the session ended").unwrap();
        assert_eq!(reason, "stopped");
        assert!(!r.mic_open() && !r.spk().running);
        assert!(!r.nova.busy());
    }

    #[tokio::test(start_paused = true)]
    async fn busy_refused() {
        let mut r = rig(vec![Plan::Hang]);
        let (env, _, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let again = prepare(&r.nova, env, Mode::Talk, Some(Box::new(FakeMic::new(Vec::new()))), Box::new(FakeSpeaker::new()), Box::new(|_| true));
        assert_eq!(again.err().as_deref(), Some("EBUSY"));
        let (env, _, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let sample = Mode::Sample { voice: "kore".into(), system: SAMPLE_SYSTEM.into(), text: "x".into() };
        let s = prepare(&r.nova, env, sample, None, Box::new(FakeSpeaker::new()), Box::new(|_| true));
        assert_eq!(s.err().as_deref(), Some("EBUSY"));
        r.nova.stop();
        r.end().await;
        // free again; no keys at all is ENOKEY; a missing microphone is ENOMIC and frees the slot
        let (env, _, _) = env_with(&[], vec![], NovaPrefs::default());
        let e = prepare(&r.nova, env, Mode::Talk, None, Box::new(FakeSpeaker::new()), Box::new(|_| true)).err();
        assert_eq!(e.as_deref(), Some("ENOKEY"));
        let (env, _, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let mut mic = FakeMic::new(Vec::new());
        mic.answer = Err("ENOMIC".into());
        let spk = FakeSpeaker::new();
        let st = spk.state.clone();
        let e = prepare(&r.nova, env, Mode::Talk, Some(Box::new(mic)), Box::new(spk), Box::new(|_| true)).err();
        assert_eq!(e.as_deref(), Some("ENOMIC"));
        assert!(!st.lock().unwrap().running, "the speaker opened first is closed again");
        assert!(!r.nova.busy());
    }

    #[tokio::test(start_paused = true)]
    async fn picked_mic_missing_says_so() {
        let (env, mut conns, _) = env_with(&["A"], vec![], NovaPrefs { mic: Some("USB Mic".into()), ..NovaPrefs::default() });
        let mut mic = FakeMic::new(Vec::new());
        mic.answer = Ok(DeviceUse::Default);
        let starts = mic.starts.clone();
        let (etx, mut events) = mpsc::unbounded_channel();
        let nova = Arc::new(Nova::default());
        let fut = prepare(&nova, env, Mode::Talk, Some(Box::new(mic)), Box::new(FakeSpeaker::new()), Box::new(move |e| etx.send(e).is_ok())).unwrap();
        let task = tokio::spawn(fut);
        assert_eq!(*starts.lock().unwrap(), vec![Some("USB Mic".to_string())]);
        assert_eq!(
            events.recv().await.unwrap(),
            NovaEvent::Notice { kind: "device", text: "The microphone you picked is not connected. Using the default.".into() }
        );
        let _c = conns.recv().await.unwrap();
        nova.stop();
        assert_eq!(task.await.unwrap(), "stopped");
    }

    #[tokio::test(start_paused = true)]
    async fn system_instruction_has_persona_and_rules() {
        let prefs = NovaPrefs { voice: "kore".into(), persona: "wise".into(), humor: 2, ..NovaPrefs::default() };
        let mut r = rig_with(Arc::new(Nova::default()), &["A"], vec![], prefs.clone());
        let (_c, setup) = r.live().await;
        let sys = setup["setup"]["systemInstruction"]["parts"][0]["text"].as_str().unwrap().to_string();
        assert!(sys.starts_with(&nova::persona_prompt(&prefs)), "{sys}");
        assert!(sys.ends_with(PHASE2_RULES), "{sys}");
        assert_eq!(sys, system_text(&prefs));
        assert_eq!(setup["setup"]["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"], "Kore");
        r.nova.stop();
        r.end().await;
    }

    #[tokio::test(start_paused = true)]
    async fn sample_speaks_and_closes() {
        let (env, mut conns, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let spk = FakeSpeaker::new();
        let st = spk.state.clone();
        let nova = Arc::new(Nova::default());
        let mode = Mode::Sample { voice: "puck".into(), system: SAMPLE_SYSTEM.into(), text: sample_text("voice", "he").unwrap().into() };
        let task = tokio::spawn(prepare(&nova, env, mode, None, Box::new(spk), Box::new(|_| true)).unwrap());
        let mut c = conns.recv().await.unwrap();
        let setup = c.sent().await;
        assert_eq!(setup["setup"]["systemInstruction"]["parts"][0]["text"], SAMPLE_SYSTEM);
        assert_eq!(setup["setup"]["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"], "Puck");
        c.msg(ServerMsg::SetupComplete).await;
        assert_eq!(c.sent().await["realtimeInput"]["text"], "שלום, כאן נובה. זה הקול שלי.");
        c.msg(ServerMsg::Audio(vec![500; 2400])).await;
        c.msg(ServerMsg::TurnComplete).await;
        sleep_ms(1_000).await;
        assert!(!task.is_finished(), "waits for playback");
        st.lock().unwrap().playing = false;
        assert_eq!(task.await.unwrap(), "goodbye");
        assert_eq!(sample_result("goodbye"), Ok(()));
        // no answer: 15 s at most
        let (env, mut conns, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let mode = Mode::Sample { voice: "puck".into(), system: SAMPLE_SYSTEM.into(), text: "x".into() };
        let task = tokio::spawn(prepare(&nova, env, mode, None, Box::new(FakeSpeaker::new()), Box::new(|_| true)).unwrap());
        let c = conns.recv().await.unwrap();
        c.msg(ServerMsg::SetupComplete).await;
        let t0 = Instant::now();
        assert_eq!(task.await.unwrap(), "silent", "never a sound is an error");
        assert!(t0.elapsed() <= SAMPLE_MAX + Duration::from_millis(100));
        assert_eq!(sample_result("silent"), Err("silent".into()));
        assert_eq!(sample_result("limit"), Err("limit".into()));
        // a sample that played, then hung: it played, so Ok
        let (env, mut conns, _) = env_with(&["A"], vec![], NovaPrefs::default());
        let mode = Mode::Sample { voice: "puck".into(), system: SAMPLE_SYSTEM.into(), text: "x".into() };
        let spk = FakeSpeaker::new();
        let st = spk.state.clone();
        let task = tokio::spawn(prepare(&nova, env, mode, None, Box::new(spk), Box::new(|_| true)).unwrap());
        let c = conns.recv().await.unwrap();
        c.msg(ServerMsg::SetupComplete).await;
        c.msg(ServerMsg::Audio(vec![500; 100])).await;
        sleep_ms(100).await;
        st.lock().unwrap().playing = false;
        assert_eq!(task.await.unwrap(), "quiet");
    }

    #[tokio::test]
    async fn sandbox_script_and_keys() {
        // the scripted exchange, on a real clock (the draining speaker plays in real time)
        let run = |keys: Vec<(&str, &str)>| {
            let nova = Arc::new(Nova::default());
            let keys: Vec<(String, String)> = keys.iter().map(|(i, _)| (i.to_string(), format!("Key {i}"))).collect();
            let secrets: std::collections::HashMap<String, String> =
                [("a", "bad-1"), ("b", "ok-2"), ("q", "quota-3")].iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
            let env = Env {
                keys,
                secret: Box::new(move |id| secrets.get(id).cloned()),
                connect: Arc::new(crate::nova_link::SandboxConnect),
                prefs: NovaPrefs::default(),
                quiet: SANDBOX_QUIET,
                now: || NOON,
            };
            let (etx, events) = mpsc::unbounded_channel();
            let fut = prepare(
                &nova,
                env,
                Mode::Talk,
                Some(Box::new(sandbox_mic())),
                Box::new(FakeSpeaker::draining()),
                Box::new(move |e| etx.send(e).is_ok()),
            )
            .unwrap();
            (tokio::spawn(fut), events)
        };
        let collect = |mut rx: mpsc::UnboundedReceiver<NovaEvent>| async move {
            let mut all = Vec::new();
            while let Some(e) = rx.recv().await {
                all.push(e);
            }
            all
        };
        // a refused key, then the scripted talk on the next
        let (task, rx) = run(vec![("a", ""), ("b", "")]);
        let all = collect(rx).await;
        assert_eq!(task.await.unwrap(), "quiet");
        let levels = all.iter().filter(|e| matches!(e, NovaEvent::Level { v } if *v > 0.0)).count();
        assert!(levels > 3, "speaking with levels: {all:?}");
        let main: Vec<NovaEvent> = all.into_iter().filter(|e| !matches!(e, NovaEvent::Level { .. })).collect();
        let want = vec![
            NovaEvent::Notice { kind: "refused", text: "Google refused the key Key a. Using Key b instead.".into() },
            NovaEvent::State { s: "listening" },
            NovaEvent::Heard { text: "Good morning".into(), done: false },
            NovaEvent::Heard { text: "Good morning".into(), done: true },
            NovaEvent::State { s: "speaking" },
            NovaEvent::Said { text: "Good morning.".into(), done: false },
            NovaEvent::Said { text: "Good morning. Ready when you are.".into(), done: false },
            NovaEvent::Said { text: "Good morning. Ready when you are.".into(), done: true },
            NovaEvent::State { s: "listening" },
            NovaEvent::State { s: "resting" },
            NovaEvent::Ended { reason: "quiet" },
        ];
        assert_eq!(main, want);
        // a quota key walks the ladder's notices to out
        let (task, rx) = run(vec![("q", "")]);
        let all = collect(rx).await;
        assert_eq!(task.await.unwrap(), "limit");
        let kinds: Vec<&str> = all.iter().filter_map(|e| if let NovaEvent::Notice { kind, .. } = e { Some(*kind) } else { None }).collect();
        assert_eq!(kinds, vec!["stepdown", "stepdown", "text", "out"]);
    }
}
