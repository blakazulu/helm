//! Nova AI's session engine: one Gemini Live conversation at a time, run in Rust (microphone in,
//! voice out), told to the page as `NovaEvent`s over a `Channel`.
//!
//! `prepare` claims the one session slot (`EBUSY`), picks the key and rung (`Ladder`; `ENOKEY`),
//! opens the speaker, then the microphone (`ENOMIC`), and returns the session's future; the
//! command spawns it on Tauri's runtime (the tests on a paused tokio clock). The session
//! connects through a `Connect` (`nova_link`), sends the setup, then pumps: link messages,
//! microphone frames (through `BargeGate`), a 33 ms tick (levels, captions, `thinking`,
//! playback drained, quiet) and the stop signal. Connect failures go to the ladder (its notice
//! is sent) and the next pick is tried; a dropped link with a resumption handle reconnects on
//! the same key and rung after 0.5, 1 and 2 s, up to `RECONNECTS` times in a row (a refused
//! resume gets one fresh try without the handle first). Words said before the first setup is
//! answered are kept (3 s) and sent right after it. A voice is a level over the noise floor
//! (`NoiseFloor`). A conversation whose pick is the ladder's text rung is handed to
//! `nova_text::run` (a text model and Windows' voice), with the session's `Ui`, microphone,
//! speaker, noise floor and stop signal. `Mic{on}` is the first event and comes again just
//! before the end. Every end stops the microphone and the speaker, closes the socket, then
//! sends `State{resting}` and `Ended` last.
//!
//! Tool calls: `end_conversation` is Rust's own; a call of a tool the page declared (`nova_start`'s
//! list) goes to the page as `Tool` with Nova's own id (state `working`) and is answered once:
//! with the page's result (`nova_tool_result`), or `TOOL_SLOW_TEXT` after `TOOL_WAIT`. Gemini's
//! cancel, the timeout and a dropped link send `ToolCancel` to the page; a dropped link's calls
//! are never answered (not on the resumed link either), and a late answer is dropped. Any other
//! name is answered "Not available yet." at once.
//!
//! Restyle (round 43 A): a voice or style the page saved mid-talk (`Nova::restyle`, `nova_restyle`)
//! waits for a quiet moment after Nova AI's reply (listening, nothing playing or pending, the user
//! not talking; or `RESTYLE_WAIT` with no reply), then the link is closed and the session
//! connects again at once on the same key and rung, fresh (never with the resumption handle: a
//! resumed session keeps the voice it started with, the user heard the old voice until a
//! restart, 2026-12-07), with the new voice and system text plus the talk's last lines as
//! context (`CONTEXT_HEAD`, Rust's own caption text, never logged). Once that setup is answered
//! Nova AI is asked for one short line in the new voice (`RESTYLE_SAY`) and the page hears
//! `Restyled`. Words the user says while it reconnects are kept as on the first connect (the
//! last `EARLY_MAX`, sent after the setup is answered); a drop of that reconnect throws them
//! away and connects fresh again (up to `RECONNECTS`). The text rung keeps its style until the
//! next session.
//!
//! Hold (2026-12-07): a voice sample played during a talk (`Nova::claim` beside it) holds the
//! talk: the microphone is not sent, a reply's sound is dropped, nothing ends it as quiet and no
//! restyle goes; it goes on when the sample ends.
//!
//! A talk the wake word started (`Env::wake`, from `nova_wake::Claim`): a soft chime plays first
//! (`chime`, through the talk's own speaker, so the echo canceller knows it), what was said
//! since the phrase comes in ahead of the microphone's first frame (`bridge`: the listener
//! keeps hearing until the talk's own microphone brings sound), the system text tells Nova AI to end the
//! talk when nobody speaks to her (`WAKE_RULE`), and a talk in which Google heard no words
//! within `WAKE_WAIT` of going live ends `quiet` (a false wake never streams the room for long).
//!
//! Logs: states of the session, rung, counts, timings, levels and failure kinds only; tool names
//! only as Nova's fixed words (`nova_live::tool_word`); never transcripts, prompts, arguments,
//! results, device names or keys.

use std::future::Future;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use futures_util::FutureExt;
use serde_json::json;
use std::panic::AssertUnwindSafe;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::Instant;

use crate::nova::{self, NovaPrefs};
use crate::nova_audio::{self, DeviceUse, Ear, Echo, Gate, Mic, MicEvent, NoiseFloor, Speaker};
use std::collections::{HashMap, HashSet, VecDeque};
use crate::nova_ladder::{self, LADDER, Ladder, Notice, Pick, Rung};
use crate::nova_link::{Connect, Link, LinkIn};
use crate::nova_live::{self, Fail, ServerMsg, SetupOpts};
use crate::nova_text::{self, TextCtx, TextEnd, TextModel, Voice};
use crate::nova_usage::{self, Meter, SavePlan};

mod handle;
mod rules;
mod setup;
mod words;
pub use handle::*;
pub use rules::*;
pub use setup::*;
pub use words::*;


const MIC_DEFAULT_TEXT: &str = "The microphone you picked is not connected. Using the default.";
pub(crate) const MIC_LOST_TEXT: &str = "The microphone stopped working.";
pub(crate) const SPEAKER_LOST_TEXT: &str = "The speaker stopped working.";

/// A microphone level at least this loud, and `VOICE_MARGIN` over the noise floor
/// (`NoiseFloor`), is the user's voice (quiet and `thinking` rules).
pub(crate) const VOICE_LEVEL: f32 = 0.08;
/// No voice, no heard piece and no playback this long ends a session (`quiet`).
pub const QUIET: Duration = Duration::from_secs(20);
/// No heard piece this long ends a session (`quiet`), however loud the microphone is.
pub(crate) const HEARD_CAP: Duration = Duration::from_secs(600);
/// The microphone kept before the first setup is answered (oldest dropped), sent right after.
const EARLY_MAX: Duration = Duration::from_secs(3);
/// A talk the wake word started in which Google heard no words this long after it went live
/// ends `quiet`...
pub const WAKE_WAIT: Duration = Duration::from_secs(8);
/// ...unless a voice sounded this recently (the user is in the middle of a sentence)...
const WAKE_VOICE: Duration = Duration::from_millis(1_500);
/// ...and at the latest after this, however loud the room is.
pub const WAKE_CAP: Duration = Duration::from_secs(15);
/// The waits before the reconnects in a row (`RECONNECTS` of them).
const BACKOFF: [Duration; 3] = [Duration::from_millis(500), Duration::from_secs(1), Duration::from_secs(2)];
/// The same in sandbox mode.
pub const SANDBOX_QUIET: Duration = Duration::from_secs(2);
/// The microphone quiet this long after the user's words, with no reply yet: `thinking`.
const THINK_AFTER: Duration = Duration::from_millis(500);
/// A caption with no new piece this long is done.
const CAPTION_PAUSE: Duration = Duration::from_millis(800);
/// At most one caption update per stream in this time (10 a second).
const CAPTION_EVERY: Duration = Duration::from_millis(100);
/// The engine's tick: levels at most 30 a second.
pub(crate) const TICK: Duration = Duration::from_millis(33);
/// A level change smaller than this is not sent.
pub(crate) const LEVEL_STEP: f32 = 0.02;
/// How long the server may take to answer the setup.
const SETUP_WAIT: Duration = Duration::from_secs(15);
/// Reconnects with the resumption handle in a row before the session is `lost`.
const RECONNECTS: u32 = 3;
/// A restyle waits for the user to be quiet this long (never cuts their words).
const RESTYLE_HUSH: Duration = Duration::from_millis(700);
/// A restyle with no reply after it (a change in Settings, not by voice) goes this long after.
const RESTYLE_WAIT: Duration = Duration::from_secs(2);
/// The recent lines of a talk given to a fresh connect in the middle of it (each line at most
/// `CONTEXT_CHARS` characters): what was said goes on.
const CONTEXT_LINES: usize = 6;
const CONTEXT_CHARS: usize = 300;
/// After `end_conversation` with no reply audio this long (the goodbye was said before the
/// call, or nothing comes), the session ends once playback is done.
const GOODBYE_WAIT: Duration = Duration::from_millis(2_500);
/// The longest the goodbye waits for its turn to complete before it ends once playback is done.
const GOODBYE_CAP: Duration = Duration::from_secs(8);
/// The user's goodbye (`bye_said`) counts once no more words came for this long and they are
/// silent (or at once when Nova AI's reply begins): "bye Nova AI, and open Claude" is no goodbye.
const BYE_SETTLE: Duration = Duration::from_millis(400);
/// After it: no sound from Nova AI this long ends the talk at once ...
const BYE_SILENT: Duration = Duration::from_secs(1);
/// ... and her goodbye line is cut at this (from when the goodbye was heard).
const BYE_CAP: Duration = Duration::from_millis(2_500);
/* A goodbye after a request in the same utterance ("open Claude in nova and fix the tests,
   thanks, bye Nova"): the microphone still stops when it counts, but the turn is done first:
   its calls (also ones that come after) run and are answered and her reply finishes. The talk
   ends once nothing is pending, no reply plays and nothing came for `BYE_QUIET`, at the latest
   after `BYE_LONG`. */
const BYE_QUIET: Duration = Duration::from_millis(2_500);
const BYE_LONG: Duration = Duration::from_secs(12);
/// A microphone level older than this (no frames came) counts as silence.
pub(crate) const MIC_STALE: Duration = Duration::from_millis(150);
/* A reply muted after a barge (or a hush, or a hold) is dropped until Gemini says it stopped
   (`interrupted` or `turnComplete`). When neither comes, the first chunk after this long without
   one, with the user's words heard since the mute, starts a new reply: a mute never outlives
   the reply it was for (it would drop every later answer). */
const MUTE_GAP: Duration = Duration::from_millis(1_500);
/// The talk's counts line (`nova talk counts`) at most this often.
const DIAG_EVERY: Duration = Duration::from_secs(10);
/// Google heard the user's words and nothing came back (no reply, no call) this long after
/// the last of them: `nova turn without reply`.
const NO_REPLY: Duration = Duration::from_secs(8);
/* The stall watchdog (2026-12-08, docs/ROADMAP.md "Now" 1): a half-dead link takes what is
   sent and never answers, and nothing fails. `STALL_WAIT` after the user's last words reached
   the link (at least `STALL_VOICE` of voice since Google's last frame), or after a tool answer or
   a text Nova sent, with no frame of any kind from Google since: the link is dropped and the
   talk reconnects with its resumption handle (`STALL_TEXT` beside NOVA AI once it is back). Shorter
   than `QUIET`, which would end the talk first. A second stall with nothing heard or said in
   between is the room (noise Google does not take as words), not the link: logged, no reconnect. */
const STALL_WAIT: Duration = Duration::from_secs(10);
const STALL_VOICE: Duration = Duration::from_millis(1_200);
/// The first stretch of a talk, while the noise floor learns the room: its voice arms nothing.
const STALL_LEARN: Duration = Duration::from_secs(2);

/// Counts of one stretch of a talk (`nova talk counts`): microphone frames sent, and kept back
/// by reason; what Gemini sent. Counts only, never text or audio.
#[derive(Debug, Default, Clone, PartialEq)]
pub(crate) struct Diag {
    /// Microphone frames sent to Gemini (the talk's own and the wake's handed ones).
    pub sent: u32,
    /// Kept back by the playback gate (Nova AI's voice playing, or its short tail).
    pub gate: u32,
    /// Dropped while a sample holds the talk.
    pub hold: u32,
    /// Dropped after a goodbye.
    pub bye: u32,
    /// Kept while the link is not live (sent once it is) or dropped after a drop.
    pub early: u32,
    /// Reply audio chunks dropped (a barge, Esc, a hold, a reply to only "stop").
    pub dropped: u32,
    /// Input transcript pieces and their words (a number).
    pub heard: u32,
    pub words: u32,
    pub interrupted: u32,
    /// Replies that began to play.
    pub replies: u32,
    pub tools: u32,
    /// Mutes that lapsed (`MUTE_GAP`).
    pub lapsed: u32,
    /// Missed-action nudges sent (`MissGuard`), and those a tool call followed.
    pub nudged: u32,
    pub rescued: u32,
    /// Microphone frames dropped while Nova was not in focus.
    pub away: u32,
    /// Stall watchdog firings (`STALL_WAIT`), reconnected or not.
    pub stalled: u32,
}
/// The cleaned microphone kept while Nova AI speaks, sent before a barge's own frame.
const PREROLL: Duration = Duration::from_millis(320);
/// The longest a sample runs.
const SAMPLE_MAX: Duration = Duration::from_secs(15);
/// A tool call the page has not answered in this long gets `TOOL_SLOW_TEXT` as its answer.
pub const TOOL_WAIT: Duration = Duration::from_secs(30);
/// The longest answer the page may give to one tool call (its JSON); longer is an error answer.
const RESULT_MAX_BYTES: usize = 16 * 1024;
const RESULT_LONG_TEXT: &str = "The answer was too long.";


/// A level for the log, to two places.
fn round2(v: f32) -> f64 {
    (f64::from(v) * 100.0).round() / 100.0
}

/// A barge: the microphone's level (raw and cleaned), the echo the gate had learned and whether
/// it heard the cleaned microphone.
pub(crate) fn log_barge(raw: f32, clean: f32, echo: f32, aec: bool) {
    tracing::info!(area = "nova", level = round2(raw), clean = round2(clean), echo = round2(echo), aec, "nova barge");
    crate::nova_trace::line("barge", &format!("level={} clean={} echo={} aec={aec}", round2(raw), round2(clean), round2(echo)));
}


/// Whether a talk's microphone is paused: Nova's window is `away` (not focused). A talk the wake
/// word started from another app keeps listening until Nova has had the focus in it once
/// (`seen_focus`): Windows may refuse to bring Nova to the front, and waking Nova from elsewhere
/// is the wake's purpose.
pub fn mic_paused(away: bool, wake: bool, seen_focus: bool) -> bool {
    away && (!wake || seen_focus)
}

/// A tool answered `needs_approval` this recently and nothing was called since: the talk waits
/// for the user's approval, and the guard keeps out of it (the page's `NOVA_APPROVE_MS`).
pub(crate) const APPROVE_WAIT: Duration = Duration::from_secs(120);

/// A tool answer that waits for the user: a spoken approval (`needs_approval`) or a yes to Nova AI's
/// memory question (`needs_yes`). The eval keeps out the guard by the same rule.
pub(crate) fn waits_for_user(result: &serde_json::Value) -> bool {
    ["needs_approval", "needs_yes"].iter().any(|k| result.get(*k).and_then(serde_json::Value::as_bool) == Some(true))
}


/// A hush's answer: whether there was a voice to cut.
pub(crate) type Hush = oneshot::Sender<bool>;
/// A late "stop" (its transcript came after the reply began) still cuts the reply this long after
/// its first sound.
const LATE_STOP: Duration = Duration::from_millis(1_500);

/// The next hush (`Nova::hush`); never while there is no channel.
pub(crate) async fn hush_next(rx: &mut Option<mpsc::UnboundedReceiver<Hush>>) -> Option<Hush> {
    match rx {
        Some(r) => r.recv().await,
        None => std::future::pending().await,
    }
}

/// A line for the live talk: the user's typed turn (`Nova::text_turn`) or Nova's own cue
/// (`Nova::cue`, already a sentence of `cue_line`'s table).
pub(super) enum Line {
    Typed(String),
    Cue(String),
}

/// A line for the talk and where the session's word for it goes (`on_text`, `on_cue`).
pub(crate) type Typed = (Line, oneshot::Sender<&'static str>);

/// The next typed turn; never while there is no channel.
pub(crate) async fn text_next(rx: &mut Option<TypedRx>) -> Option<Typed> {
    match rx {
        Some(r) => r.recv().await,
        None => std::future::pending().await,
    }
}

/// The first sound of a reply: ms since the user's last voice frame.
/// The page's declared tool that holds the map of Nova's rarer tools (part 710).
const MAP_TOOL: &str = "nova_tool";

pub(crate) fn log_latency(last_voice: Instant) {
    tracing::info!(area = "nova", ms = last_voice.elapsed().as_millis() as u64, "nova reply latency");
}


/// Where the events go (the page's `Channel`); false = gone, which ends the session.
pub type Sink = Box<dyn FnMut(NovaEvent) -> bool + Send>;


type ResultRx = mpsc::UnboundedReceiver<(String, serde_json::Value)>;
type RestyleRx = mpsc::UnboundedReceiver<(NovaPrefs, u64)>;
type HushRx = mpsc::UnboundedReceiver<Hush>;
type TypedRx = mpsc::UnboundedReceiver<Typed>;


/// What was said since the wake phrase (16 kHz mono; `nova_wake::Claim::take`), asked for when
/// the talk's own microphone brings its first frame. Dropped unasked when the talk does not
/// start, or ends before that.
pub type EarlySrc = Box<dyn FnOnce() -> Vec<i16> + Send + Sync>;

/// The microphone of a talk the wake word started: frames pass through as they come, and when
/// the first one comes, what the listener heard since the phrase goes ahead of it, as frames
/// of the same size marked `Handed` (the session sends those as they are, `on_handed`). Both
/// microphones heard the moment of that first frame, so a frame's
/// length comes off the end of what is handed over; a rest shorter than a frame comes off
/// its start. Ends when either side closes.
async fn bridge(mut rx: mpsc::Receiver<MicEvent>, tx: mpsc::Sender<MicEvent>, take: EarlySrc) {
    let mut take = Some(take);
    while let Some(e) = rx.recv().await {
        if matches!(e, MicEvent::Frame(_))
            && let Some(take) = take.take()
        {
            let handed = take();
            let keep = handed.len().saturating_sub(nova_audio::FRAME);
            let frames = handed[keep % nova_audio::FRAME..keep].as_chunks::<{ nova_audio::FRAME }>().0;
            tracing::info!(area = "nova", frames = frames.len(), "nova wake talk takes what was said since the phrase");
            for f in frames {
                if tx.send(MicEvent::Handed(f.to_vec())).await.is_err() {
                    return;
                }
            }
        }
        if tx.send(e).await.is_err() {
            return;
        }
    }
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
    /// A typed turn (`text_send`): the user's words, kept as typed in the context lines.
    Typed,
}

/// How a link ended.
enum Out {
    End(&'static str),
    /// Closed or dropped (`None`: no close reason, a setup that never came back, a goAway).
    Lost(Option<Fail>),
    /// Closed by Nova for a new voice or style: connect again at once with the handle.
    Restyle,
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
    Result(Option<(String, serde_json::Value)>),
    Restyle(Option<(NovaPrefs, u64)>),
    Hush(Option<Hush>),
    Text(Option<Typed>),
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

pub(crate) async fn stopped(rx: &mut watch::Receiver<bool>) {
    // a dropped sender counts as a stop too
    let _ = rx.wait_for(|v| *v).await;
}

pub(crate) async fn mic_next(rx: &mut Option<mpsc::Receiver<MicEvent>>) -> Option<MicEvent> {
    match rx {
        Some(r) => r.recv().await,
        None => std::future::pending().await,
    }
}

struct Session {
    nova: Arc<Nova>,
    /// The page's answers to tool calls (`Nova::tool_result`).
    results: ResultRx,
    results_open: bool,
    /// Voices and styles saved mid-talk (`Nova::restyle`), and the one waiting to apply (with
    /// when it was asked for).
    restyle_rx: RestyleRx,
    restyle_open: bool,
    restyle: Option<(NovaPrefs, Instant, u64)>,
    /// The names of the page's tools: only these calls go to the page.
    declared: HashSet<String>,
    /// Tool calls the page runs, by Nova's call id. Cleared (never answered) when the link
    /// drops, and with the session.
    pending: HashMap<String, Pending>,
    /// The size of the page's tool declarations (the `nova setup` log).
    tools_bytes: usize,
    /// The memory text's size at the last connect, in characters (the `nova setup` log; never its text).
    memory_chars: usize,
    env: Env,
    mode: Mode,
    ui: Ui,
    mic: Option<Box<dyn Mic>>,
    mic_rx: Option<mpsc::Receiver<MicEvent>>,
    spk: Box<dyn Speaker>,
    stop: watch::Receiver<bool>,
    /// The echo canceller and the barge gate, and the devices' key the canceller is kept under.
    ear: Ear,
    echo_key: String,
    /// Esc while Nova AI speaks (`Nova::hush`); `None` once closed.
    hush_rx: Option<HushRx>,
    /// Typed turns (`Nova::text_turn`); `None` once closed.
    text_rx: Option<TypedRx>,
    /// A typed turn that came while the link was not live: sent right after the early words once
    /// the setup is answered (a newer one replaces it).
    typed: Option<String>,
    /// The cleaned microphone held back while Nova AI speaks (the last `PREROLL`): a barge sends it
    /// first, so the words that cut her short reach Gemini from their start.
    held: VecDeque<Vec<i16>>,
    /// What the user said for the turn Nova AI answers or will answer (`stop_only`): late pieces
    /// that come after the reply began join it; cleared when a turn ends, a barge or a hush.
    utter: String,
    /// What the user typed for the turn Nova AI answers or will answer (`on_text`), cleared with
    /// `utter`. Never part of `utter`: typed words never feed `bye_said`, `bye_alone` or
    /// `stop_only` (a typed goodbye or stop does not end the talk or cut her); the missed-action
    /// guard judges them as heard words (`nudge_maybe`).
    typed_words: String,
    /// This reply answers only a stop word: it is dropped (Nova AI stays quiet).
    hushed: bool,
    /// The first sound of the reply playing now (a late stop word still cuts it, `LATE_STOP`).
    reply_at: Option<Instant>,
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
    /// When the mute began, and the last reply chunk it dropped (`MUTE_GAP`).
    mute_from: Instant,
    mute_last: Option<Instant>,
    /// This stretch's counts and when the last counts line went (`DIAG_EVERY`).
    diag: Diag,
    diag_at: Instant,
    /// Google heard words of the user and no reply or call came yet: since when, and how many.
    no_reply: Option<(Instant, u32)>,
    /// The stall watchdog (`STALL_WAIT`): since when the link owes a frame (the user's last
    /// words sent, or Nova's last answer or text), the voice sent since Google's last frame,
    /// and whether Nova sent an answer or a text (no voice needed then).
    stall_at: Option<Instant>,
    stall_voice: Duration,
    stall_sent: bool,
    /// A stall reconnected and nothing was heard or said since (a second one only logs).
    stalled: bool,
    /// The reconnect after a stall: `STALL_TEXT` once its setup is answered.
    stall_note: bool,
    /// When `end_conversation` was called.
    goodbye_at: Option<Instant>,
    /// Reply audio came after it.
    bye_audio: bool,
    /// ...and its turn completed.
    bye_done: bool,
    /// The user's words so far end with a goodbye (`bye_said`), from this piece on.
    bye_seen: Option<Instant>,
    /// The user's goodbye counted: nothing more of the microphone goes to Gemini, the talk ends
    /// as `bye` once Nova AI's short line is done (`BYE_SILENT`, `BYE_CAP`).
    bye_at: Option<Instant>,
    /// Reply audio came after it.
    bye_spoke: bool,
    /// The goodbye was the whole utterance (`bye_alone`): else a request came before it.
    bye_alone: bool,
    /// When a tool call was last answered (a goodbye after a request waits for her reply to it).
    answered_at: Option<Instant>,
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
    /// The user spoke (or typed) since the last `turnComplete`: the reply going on or coming is
    /// `turns`, not the one that just ended (`reply_turn`).
    asked: bool,
    first_audio: bool,
    /// The microphone's noise floor (what counts as a voice).
    floor: NoiseFloor,
    /// Microphone frames before the first setup was answered, or while a restyle reconnects (at
    /// most `EARLY_MAX`), and their samples in all.
    early: VecDeque<Vec<i16>>,
    early_len: usize,
    /// A restyle closed the link and its reconnect has not answered its setup yet: the user's
    /// words are kept as on the first connect (a drop of that reconnect ends it).
    restyling: bool,
    /// The last `Heard` piece.
    last_heard: Instant,
    /// When the current connect began, and its rung (the `nova setup` log).
    connect_at: Instant,
    rung: usize,
    /// The user's voice went to Gemini since the last reply began (the latency log).
    voiced: bool,
    peak: PlayPeak,
    /// The dev talk record's microphone while Nova AI speaks (`nova_trace`): ms gathered and the
    /// loudest raw and cleaned levels, in 200 ms steps.
    tmic: (u32, f32, f32),
    /// The talk record's count of a reply's audio (samples, chunks) Gemini sent, for its turn end line.
    taud: (u64, u32),
    /// The talk record's hashes of this turn's audio chunks (a chunk sent twice) and its repeats (samples, chunks), and the last chunk's time (gaps).
    tdup: (std::collections::HashSet<u64>, u64, u32, Option<Instant>),
    /// The wait before the next connect (a reconnect's backoff).
    backoff: Option<Duration>,
    /// The current connect resumes with a handle.
    resuming: bool,
    /// A refused resume already had its one try without the handle.
    fresh_tried: bool,
    /// The current connect's setup asked for Google Search (`nova_ladder::grounded`).
    searching: bool,
    /// The key and rung being tried once without Search after Google refused their setup with
    /// it; kept in the ladder (`refuse_search`) only when that try's setup is answered.
    search_probe: Option<(String, usize)>,
    /// The key in use (its id) and whether this talk was counted (`nova_usage`).
    key: String,
    counted: bool,
    /// The tokens of the reply going on: its last `usageMetadata`, added once at its
    /// `turnComplete` (or when the link ends), so several reports in one reply count once.
    turn_tokens: u64,
    /// The wake word started this talk.
    wake: bool,
    /// Google heard words in it (a wake's talk with none ends after `WAKE_WAIT`).
    addressed: bool,
    /// When a wake's talk went live first (`WAKE_WAIT` counts from here).
    wake_from: Instant,
    /// The talk's last finished lines (who, text), for a fresh connect mid-talk. Never logged.
    recent: VecDeque<(&'static str, String)>,
    /// A restyle's fresh connect (the page's save number, and whether the voice changed): once its
    /// setup is answered the page hears `Restyled`, and Nova AI says one line (`RESTYLE_SAY`) only
    /// when the voice changed; a style-only change goes on quietly.
    applying: Option<(u64, bool)>,
    /// A sample plays beside the talk (`Nova::claim`): true while it is held.
    hold: watch::Receiver<bool>,
    /// The hold as the session last applied it.
    holding: bool,
    /// The missed-action guard's memory of the user turn going on (never logged).
    guard: MissGuard,
    /// A tool answered `needs_approval` (the talk waits for the user's approval; `APPROVE_WAIT`).
    approval_at: Option<Instant>,
    /// The microphone is paused because Nova is not in focus: since when (`mic_paused`).
    paused: Option<Instant>,
    /// Nova had the focus at some point of this talk (a wake's talk pauses only after that).
    seen_focus: bool,
}

impl Session {

    fn emit(&mut self, e: NovaEvent) {
        self.ui.emit(e);
    }

    /// The connect asks for Google Search or not; a talk's tells web search too
    /// (`Nova::grounded_now`; a sample never touches it, it may run beside a talk).
    fn set_searching(&mut self, on: bool) {
        self.searching = on;
        if matches!(self.mode, Mode::Talk) {
            self.nova.google_search.store(on, Ordering::Relaxed);
        }
    }

    /// The number of the reply a tool call or a grounding belongs to: `turns` while a reply goes
    /// on, or once the user spoke since the last `turnComplete` (Google's words of a new turn, or
    /// their voice before those words came); else the reply that just ended (a late frame with no
    /// new words belongs to it).
    fn reply_turn(&self) -> u32 {
        let spoke = self.turn_end.is_some_and(|t| self.last_voice > t);
        if self.in_turn || self.asked || spoke { self.turns } else { self.turns.saturating_sub(1) }
    }

    /// Sends on the link; a failure (the writer is gone) marks the link dropped.
    fn send(&mut self, link: &Link, text: String) {
        if link.tx.send(text).is_err() && !self.broken {
            self.broken = true;
            tracing::warn!(area = "nova", "nova link send failed");
        }
    }

    /// The reply audio counted since the last turn end, as `<ms> ms in <n> chunks`, and the count reset.
    fn taud_take(&mut self) -> String {
        let (n, c) = std::mem::take(&mut self.taud);
        let (_, dn, dc, _) = std::mem::take(&mut self.tdup);
        let ms = |n: u64| n * 1000 / u64::from(crate::nova_audio::SPEAKER_RATE);
        format!("{} ms in {c} chunks, repeated {} ms in {dc} chunks", ms(n), ms(dn))
    }

    fn set_state(&mut self, s: &'static str) {
        self.ui.set_state(s);
    }

    fn notice(&mut self, kind: &'static str, text: String) {
        self.ui.notice(kind, text);
    }

    fn notice_of(&mut self, n: Notice) {
        self.notice(n.kind, n.text);
    }

    fn notice_once(&mut self, kind: &'static str, text: &str) {
        self.ui.notice_once(kind, text);
    }

    fn record(&mut self, key: &str, rung: usize, fail: Fail) {
        tracing::warn!(area = "nova", rung, fail = ?fail, "nova failure");
        if fail == Fail::Quota {
            self.nova.meter().hit(key, nova_ladder::model_id(rung), (self.env.now)());
        }
        let n = lock(&self.nova.ladder).record(key, rung, fail, (self.env.now)());
        if let Some(n) = n {
            self.notice_of(n);
        }
    }

    fn caption(&mut self, who: Who, end: bool) {
        let now = Instant::now();
        let c = match who {
            Who::Heard | Who::Typed => &mut self.heard,
            Who::Said => &mut self.said,
        };
        if let Some((text, done)) = c.poll(now, end) {
            if done {
                remember(&mut self.recent, who, &text);
            }
            self.emit(match who {
                Who::Heard | Who::Typed => NovaEvent::Heard { text, done },
                Who::Said => NovaEvent::Said { text, done },
            });
        }
    }

    /// A talk is live on the current key and a rung: the first one counts the talk; its time is
    /// counted until `usage_end`. Samples count only their tokens.
    fn usage_begin(&mut self, rung: usize) {
        if !matches!(self.mode, Mode::Talk) {
            // a sample (Play, Hear it, a warm-up) is one request, counted once
            if !self.counted {
                self.counted = true;
                let (now, model) = ((self.env.now)(), nova_ladder::model_id(rung));
                self.nova.meter().request(&self.key, model, now);
            }
            return;
        }
        let (now, model) = ((self.env.now)(), nova_ladder::model_id(rung));
        let mut m = self.nova.meter();
        if !self.counted {
            self.counted = true;
            m.talk(&self.key, model, now);
        }
        m.begin(&self.key, model, now, Instant::now());
    }

    /// The live link ended: its time is counted, and a reply cut short its tokens.
    fn usage_end(&mut self) {
        self.usage_turn();
        self.nova.meter().end((self.env.now)(), Instant::now());
    }

    /// A reply ended: its tokens (its last report) are counted, once.
    fn usage_turn(&mut self) {
        let n = std::mem::take(&mut self.turn_tokens);
        if n > 0 {
            self.nova.meter().tokens(&self.key, nova_ladder::model_id(self.rung), n, (self.env.now)());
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
            self.key = key.clone();
            if first {
                first = false;
                let talk = matches!(self.mode, Mode::Talk);
                tracing::info!(area = "nova", rung, keys = self.env.keys.len(), talk, "nova session start");
                crate::nova_trace::line("start", &format!("talk={talk} wake={} model={}", self.wake, nova_ladder::model_id(rung)));
            }
            let Some(secret) = (self.env.secret)(&key) else {
                tracing::warn!(area = "nova", rung, "nova key not readable");
                self.record(&key, rung, Fail::Other);
                return "failed";
            };
            let model = match LADDER.get(rung).map(|r| r.0) {
                Some(Rung::Live(m)) => m,
                // the last rung: a text model and Windows' voice (`nova_text`)
                Some(Rung::Text(m)) if matches!(self.mode, Mode::Talk) => {
                    self.notice_once("text", nova_ladder::TEXT_TEXT);
                    // the text rung takes no typed turns: a queued one is gone
                    if self.typed.take().is_some() {
                        self.typed_resolved("dropped");
                    }
                    // a restyle that ends up here: the text rung reads the new style (its voice is
                    // Windows'), so the page hears it is in use
                    if let Some((seq, _)) = self.applying.take() {
                        self.emit(NovaEvent::Restyled { seq, changed: true });
                        tracing::info!(area = "nova", said = false, "nova restyle in use");
                    }
                    self.usage_begin(rung);
                    let ctx = TextCtx {
                        key_id: &key,
                        rung,
                        model: m,
                        secret,
                        system: nova_text::system_text(&self.env.prefs, &self.env.langs),
                        ladder: &self.nova.ladder,
                        usage: &self.nova.usage,
                        now: self.env.now,
                        ui: &mut self.ui,
                        mic: &mut self.mic_rx,
                        spk: &mut self.spk,
                        stop: &mut self.stop,
                        text: self.env.text.clone(),
                        voice: self.env.voice.clone(),
                        quiet: self.env.quiet,
                        turns: &mut self.turns,
                        floor: &mut self.floor,
                        ear: &mut self.ear,
                        hush: &mut self.hush_rx,
                        hold: self.hold.clone(),
                    };
                    let run = nova_text::run(ctx).await;
                    self.usage_end();
                    match run {
                        TextEnd::End(r) => return r,
                        // the key was refused: a fresh pick (the next key, from the top)
                        TextEnd::Repick => {
                            self.handle = None;
                            continue;
                        }
                    }
                }
                // a sample has no text rung
                Some(Rung::Text(_)) | None => {
                    self.notice_once("text", nova_ladder::TEXT_TEXT);
                    return "limit";
                }
            };
            // a reconnect waits first (0.5, 1, 2 s); a stop meanwhile ends it at once
            if let Some(wait) = self.backoff.take() {
                let sleep = tokio::time::sleep(wait);
                tokio::pin!(sleep);
                let waited = loop {
                    tokio::select! {
                        _ = &mut sleep => break true,
                        _ = stopped(&mut self.stop) => break false,
                        // typed meanwhile: kept for the setup
                        t = text_next(&mut self.text_rx) => self.on_typed(t, None),
                    }
                };
                if !waited {
                    return "stopped";
                }
            }
            self.resuming = self.handle.is_some();
            self.set_searching(false);
            self.rung = rung;
            self.connect_at = Instant::now();
            // what Nova AI knows of the user, read again at each connect of a talk (it may have
            // changed in this talk): off the async threads, as it reads the vault's files, and
            // started now so a slow drive overlaps the connect
            let mut reading = matches!(self.mode, Mode::Talk).then(|| {
                let read = self.env.memory.clone();
                tokio::task::spawn_blocking(move || read())
            });
            let mut connecting = self.env.connect.connect(secret);
            let linked = loop {
                tokio::select! {
                    r = &mut connecting => break Some(r),
                    _ = stopped(&mut self.stop) => break None,
                    t = text_next(&mut self.text_rx) => self.on_typed(t, None),
                }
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
            // the read, if it is not done yet: a stop meanwhile ends the talk at once (the read
            // finishes on its own thread and is dropped)
            let notes = match reading.take() {
                None => String::new(),
                Some(mut h) => loop {
                    tokio::select! {
                        r = &mut h => break r.unwrap_or_default(),
                        _ = stopped(&mut self.stop) => return "stopped",
                        t = text_next(&mut self.text_rx) => self.on_typed(t, None),
                    }
                },
            };
            // Google Search only in a talk with the page's tools (no `show`, no card for the
            // sources), only on the rungs that allow it, and not where Google refused it for this
            // key and rung in this run (`refuse_search`). Without it, a saved Tavily key gives web
            // search through the page (`WEB_SEARCH_RULE`); else the system text says Nova AI cannot
            // search the web (`cannot_rule`)
            let search = matches!(self.mode, Mode::Talk)
                && nova_ladder::grounded(rung)
                && !self.env.tools.is_empty()
                && !lock(&self.nova.ladder).search_refused(&key, rung)
                && self.search_probe.as_ref() != Some(&(key.clone(), rung));
            self.set_searching(search);
            let (voice, system, tools) = match &self.mode {
                Mode::Talk => {
                    let mut names = tool_names(&self.env.tools);
                    if search {
                        names.push(nova_live::SEARCH_TOOL);
                    } else if !self.env.tools.is_empty() && self.nova.web_key() {
                        names.push(WEB_SEARCH);
                    }
                    let mut system = talk_system(&self.env.prefs, &names, self.wake, &self.env.langs);
                    self.memory_chars = notes.chars().count();
                    system.push_str(&memory_text(&notes));
                    // a fresh connect in the middle of the talk (a restyle, a refused resume): the
                    // last lines go with it, so the talk goes on
                    if self.handle.is_none() && self.was_live {
                        system.push_str(&context_text(&self.recent));
                    }
                    (self.env.prefs.voice.clone(), system, self.env.tools.clone())
                }
                Mode::Sample { voice, system, .. } => (voice.clone(), system.clone(), Vec::new()),
            };
            let setup = nova_live::setup_message(&SetupOpts {
                model: model.to_string(),
                voice,
                system,
                resume: self.handle.clone(),
                tools,
                search,
            });
            self.send(&link, setup.to_string());
            let out = self.pump(&mut link).await;
            // dropping the link closes the socket
            drop(link);
            self.usage_end();
            match out {
                Out::End(r) => return r,
                Out::Restyle => {
                    if let Some((p, _, seq)) = self.restyle.take() {
                        let e = &mut self.env.prefs;
                        let voice = p.voice != e.voice;
                        e.voice = p.voice;
                        e.persona = p.persona;
                        e.humor = p.humor;
                        e.custom = p.custom;
                        // a later save replaces a waiting one; one still on its way answers for both
                        let seq = self.applying.map_or(seq, |(s, _)| s.max(seq));
                        let speak = voice || self.applying.is_some_and(|(_, v)| v);
                        self.applying = Some((seq, speak));
                    }
                    self.live = false;
                    self.restyling = true;
                    // fresh, never resumed: a resumed session keeps the voice it started with
                    self.handle = None;
                    tracing::info!(area = "nova", rung, context = self.recent.len(), "nova restyle");
                    target = Some((key, rung));
                }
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
        // the link never answered its setup (a refusal of the setup, not a limit hit mid-talk)
        let unanswered = !self.live;
        self.live = false;
        // a try without Search that did not get its setup answered: nothing is kept (a key out of
        // quota is not a search refusal)
        let probing = self.search_probe.take();
        self.broken = false;
        // words kept through a restyle's reconnect belong to a turn the drop ended; the restyle
        // itself connects fresh again (it has no handle by design)
        let restyle_retry = self.restyling;
        if self.restyling {
            self.restyling = false;
            self.early.clear();
            self.early_len = 0;
        }
        // the calls of the dropped link are never answered (a resumed session is not sent an
        // answer for a call of the old socket): the page stops them, later answers are dropped
        self.drop_calls("link");
        self.stall_clear();
        // a reply cut by the drop never completes: no turn in flight, `listening` once
        // playback stops, so the state never sticks at `speaking`
        self.in_turn = false;
        self.muted = false;
        self.hushed = false;
        self.utter.clear();
        self.typed_words.clear();
        self.reply_at = None;
        self.heard_at = None;
        if self.ui.state == "speaking" || self.ui.state == "thinking" {
            self.draining = true;
        }
        // a resume the server refuses (an expired or unknown handle) is not the key's or the
        // rung's fault: one more try on the same key and rung without the handle first
        if self.resuming && !matches!(fail, None | Some(Fail::Network)) && !self.fresh_tried {
            self.fresh_tried = true;
            self.handle = None;
            tracing::info!(area = "nova", rung, fail = ?fail, "nova resume refused, connecting fresh");
            return Step::Again(Some((key.to_string(), rung)));
        }
        // a free key: Google refuses a grounded rung's setup with Google Search as a quota error
        // but takes it without. Not the rung's limit (no hit, no step down): the same rung once
        // more without search, kept for the run (`refuse_search`). Refused again: the rung is out.
        if fail == Some(Fail::Quota) && self.searching && unanswered {
            self.set_searching(false);
            self.search_probe = Some((key.to_string(), rung));
            tracing::info!(area = "nova", rung, retried = true, "nova search refused");
            return Step::Again(Some((key.to_string(), rung)));
        }
        if probing.is_some() && fail == Some(Fail::Quota) {
            tracing::info!(area = "nova", rung, "nova search retry refused too");
        }
        match fail {
            Some(f @ (Fail::Invalid | Fail::Quota | Fail::Model)) => {
                self.record(key, rung, f);
                self.handle = None;
                self.retries = 0;
                Step::Again(None)
            }
            other => {
                if (self.handle.is_some() || restyle_retry) && self.retries < RECONNECTS {
                    self.retries += 1;
                    let wait = BACKOFF[(self.retries as usize - 1).min(BACKOFF.len() - 1)];
                    self.backoff = Some(wait);
                    tracing::info!(
                        area = "nova",
                        rung,
                        attempt = self.retries,
                        wait_ms = wait.as_millis() as u64,
                        "nova reconnect"
                    );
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

    /// Drops every pending tool call unanswered and tells the page to stop them (`why`: the log).
    fn drop_calls(&mut self, why: &'static str) {
        if self.pending.is_empty() {
            return;
        }
        let ids: Vec<String> = self.pending.drain().map(|(id, _)| id).collect();
        tracing::info!(area = "nova", count = ids.len(), why, "nova tool calls dropped");
        self.emit(NovaEvent::ToolCancel { ids });
        // never stuck at `working`: nothing runs any more
        self.calls_settled(true);
    }

    /// Answers one pending call on the link and logs it (Nova's word for the tool, ok, ms).
    fn answer(&mut self, link: &Link, p: Pending, result: serde_json::Value, timed_out: bool) {
        let ok = !timed_out && result.get("error").is_none();
        tracing::info!(
            area = "nova",
            tool = nova_live::tool_word(&p.name),
            ok,
            timed_out,
            ms = p.at.elapsed().as_millis() as u64,
            "nova tool"
        );
        crate::nova_trace::line("result", &format!("{} {}{result}", p.name, if timed_out { "(timed out) " } else { "" }));
        self.send(link, nova_live::tool_response(&p.call_id, &p.name, result));
        self.answered_at = Some(Instant::now());
        self.stall_arm(None);
        self.calls_settled(false);
    }

    /// No call left: `working` goes on to `thinking` (the reply comes next) or, after a cancel,
    /// `listening`; the quiet spell counts from now.
    fn calls_settled(&mut self, cancelled: bool) {
        if !self.pending.is_empty() {
            return;
        }
        self.quiet_from = Instant::now();
        if self.ui.state == "working" {
            self.set_state(if cancelled { "listening" } else { "thinking" });
        }
    }

    /// The page's answer to a call: sent when the call is still pending, else dropped.
    fn on_result(&mut self, id: String, result: serde_json::Value, link: &Link) {
        let Some(p) = self.pending.remove(&id) else {
            tracing::info!(area = "nova", "nova tool result dropped");
            return;
        };
        // the talk now waits for the user's spoken approval or their yes to a memory question (needs_yes, part
        // 7695): the missed-action guard keeps out
        if waits_for_user(&result) {
            self.approval_at = Some(Instant::now());
        }
        let result = if !result.is_object() {
            json!({ "error": "Nova gave no answer." })
        } else if result.to_string().len() > RESULT_MAX_BYTES {
            json!({ "error": RESULT_LONG_TEXT })
        } else {
            result
        };
        self.answer(link, p, result, false);
    }

    /// Calls the page has not answered in `TOOL_WAIT`: answered with `TOOL_SLOW_TEXT` once, and
    /// the page told to stop them.
    fn calls_timeout(&mut self, link: &Link) {
        let now = Instant::now();
        let late: Vec<String> = self.pending.iter().filter(|(_, p)| now - p.at >= TOOL_WAIT).map(|(id, _)| id.clone()).collect();
        if late.is_empty() {
            return;
        }
        self.emit(NovaEvent::ToolCancel { ids: late.clone() });
        for id in late {
            if let Some(p) = self.pending.remove(&id) {
                self.answer(link, p, json!({ "error": TOOL_SLOW_TEXT }), true);
            }
        }
    }

    /// One link: messages, microphone frames, the tick, the page's tool answers and the stop signal.
    async fn pump(&mut self, link: &mut Link) -> Out {
        let mut tick = tokio::time::interval(TICK);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let setup_by = Instant::now() + SETUP_WAIT;
        loop {
            if self.ui.dead {
                return Out::End("stopped");
            }
            if self.broken {
                return Out::Lost(None);
            }
            let live = self.live;
            let results_open = self.results_open;
            let restyle_open = self.restyle_open;
            let ev = tokio::select! {
                _ = stopped(&mut self.stop) => Ev::Stop,
                m = link.rx.recv() => Ev::Link(m),
                m = mic_next(&mut self.mic_rx) => Ev::Mic(m),
                r = self.results.recv(), if results_open => Ev::Result(r),
                p = self.restyle_rx.recv(), if restyle_open => Ev::Restyle(p),
                h = hush_next(&mut self.hush_rx) => Ev::Hush(h),
                t = text_next(&mut self.text_rx) => Ev::Text(t),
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
                Ev::Mic(Some(MicEvent::Frame(mut f))) => self.on_frame(&mut f, link),
                Ev::Mic(Some(MicEvent::Handed(f))) => self.on_handed(&f, link),
                Ev::Result(Some((id, result))) => self.on_result(id, result, link),
                Ev::Result(None) => self.results_open = false,
                Ev::Restyle(Some((p, seq))) => self.on_restyle(p, seq),
                Ev::Restyle(None) => self.restyle_open = false,
                Ev::Hush(Some(tx)) => {
                    let cut = self.cut();
                    let _ = tx.send(cut);
                }
                Ev::Hush(None) => self.hush_rx = None,
                Ev::Text(t) => self.on_typed(t, Some(link)),
                Ev::Tick => {
                    self.calls_timeout(link);
                    if self.stall_due(Instant::now()) {
                        return Out::Lost(None);
                    }
                    if let Some(r) = self.on_tick() {
                        return Out::End(r);
                    }
                    if self.restyle_due(Instant::now()) {
                        return Out::Restyle;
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
        // any frame from Google: the link is alive; words or a call: a stall before was real
        self.stall_clear();
        if matches!(m, ServerMsg::Audio(_) | ServerMsg::Heard(_) | ServerMsg::Said(_) | ServerMsg::ToolCalls(_) | ServerMsg::TurnComplete) {
            self.stalled = false;
        }
        match m {
            ServerMsg::SetupComplete => {
                tracing::info!(
                    area = "nova",
                    rung = self.rung,
                    ms = (now - self.connect_at).as_millis() as u64,
                    resumed = self.resuming,
                    tools = self.declared.len(),
                    tools_bytes = self.tools_bytes,
                    memory_chars = self.memory_chars,
                    "nova setup"
                );
                // the try without Search worked: Search is what Google refused on this key and rung
                if let Some((k, r)) = self.search_probe.take() {
                    lock(&self.nova.ladder).refuse_search(&k, r);
                }
                // a grounded talk Google answered: Settings' Google lane says in use (W22)
                if self.searching && matches!(self.mode, Mode::Talk) {
                    self.nova.google_seen.store(true, Ordering::Relaxed);
                }
                if !self.was_live {
                    self.wake_from = now;
                }
                self.live = true;
                self.was_live = true;
                self.usage_begin(self.rung);
                self.restyling = false;
                self.retries = 0;
                self.fresh_tried = false;
                self.quiet_from = now;
                if std::mem::take(&mut self.stall_note) {
                    self.notice("reconnected", STALL_TEXT.to_string());
                }
                // the words said while it connected go first
                if !self.early.is_empty() {
                    let early = std::mem::take(&mut self.early);
                    self.early_len = 0;
                    for f in early {
                        self.send(link, nova_live::audio_message(&f));
                    }
                }
                // `thinking`: the text rung's key was refused mid-turn and this is the next key
                if self.ui.state == "resting" || self.ui.state == "thinking" {
                    self.set_state("listening");
                }
                // then a turn typed while it connected (after `listening`, so `thinking` stays);
                // dropped once the talk is held or ending
                if let Some(t) = self.typed.take() {
                    self.sync_hold();
                    if matches!(self.mode, Mode::Talk) && !self.holding && !self.ending() {
                        self.text_send(link, t);
                        self.typed_resolved("sent");
                    } else {
                        self.typed_resolved("dropped");
                    }
                }
                // a restyle's fresh connect: the new voice and style are in use, and Nova AI says so
                // in one short line
                if matches!(self.mode, Mode::Talk)
                    && let Some((seq, speak)) = self.applying.take()
                {
                    if speak {
                        self.send(link, nova_live::text_message(RESTYLE_SAY));
                        self.stall_arm(None);
                    }
                    self.emit(NovaEvent::Restyled { seq, changed: true });
                    tracing::info!(area = "nova", said = speak, "nova restyle in use");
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
                self.sync_hold();
                // a sample plays beside the talk: Nova AI does not answer over it
                if self.holding && !self.muted {
                    self.mute(now);
                    self.heard_at = None;
                    if self.ui.state == "thinking" {
                        self.set_state("listening");
                    }
                }
                // a mute (or a hush after only "stop") whose reply Gemini never said was over: a
                // new reply (MUTE_GAP)
                if (self.muted || self.hushed)
                    && !self.holding
                    && self.last_heard > self.mute_from
                    && now - self.mute_last.unwrap_or(self.mute_from) >= MUTE_GAP
                {
                    tracing::info!(area = "nova", hush = self.hushed, "nova mute lapsed");
                    self.diag.lapsed += 1;
                    self.muted = false;
                    self.hushed = false;
                    self.in_turn = false;
                }
                if self.muted || self.hushed {
                    self.diag.dropped += 1;
                    self.mute_last = Some(now);
                    return None;
                }
                if !self.in_turn {
                    self.diag.replies += 1;
                }
                self.no_reply = None;
                // Nova AI answers: the user's turn is over, a goodbye in it counts
                self.bye_commit(now);
                if self.bye_at.is_some() {
                    self.bye_spoke = true;
                }
                // a reply to only "stop" (or "enough", "די", ...): Nova AI stays quiet, the rest of
                // the reply is dropped until its turn ends
                if !self.in_turn {
                    self.reply_at = Some(now);
                    if stop_only(&self.utter) {
                        tracing::info!(area = "nova", late = false, "nova stop words");
                        self.hush(now);
                        self.heard_at = None;
                        if self.ui.state == "thinking" {
                            self.set_state("listening");
                        }
                        return None;
                    }
                }
                self.guard.audio();
                // the first sound of a reply to the user's words: how long after their last voice
                if !self.in_turn && self.voiced {
                    self.voiced = false;
                    log_latency(self.last_voice);
                }
                if !self.in_turn {
                    crate::nova_trace::line("reply audio", "starts");
                }
                if crate::nova_trace::on() {
                    self.taud.0 += pcm.len() as u64;
                    self.taud.1 += 1;
                    let h = {
                        use std::hash::{Hash, Hasher};
                        let mut s = std::collections::hash_map::DefaultHasher::new();
                        pcm.hash(&mut s);
                        s.finish()
                    };
                    if !self.tdup.0.insert(h) {
                        self.tdup.1 += pcm.len() as u64;
                        self.tdup.2 += 1;
                    }
                    if let Some(t) = self.tdup.3 {
                        let gap = now.saturating_duration_since(t).as_millis();
                        if gap >= 1200 {
                            crate::nova_trace::line("audio gap", &format!("{gap} ms, then more audio ({} so far)", self.taud.1));
                        }
                    }
                    self.tdup.3 = Some(now);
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
                    tracing::info!(
                        area = "nova",
                        ms_from_start = self.started.elapsed().as_millis() as u64,
                        "nova first audio"
                    );
                }
                // a reply: not thinking any more (the user's caption ends on its own rule)
                self.heard_at = None;
                self.set_state("speaking");
            }
            ServerMsg::Heard(t) => {
                crate::nova_trace::line("heard", &t);
                self.last_heard = now;
                self.addressed = true;
                // the words of the user's turn; a late piece (it often comes after the reply began)
                // joins them, and a reply to only "stop" is cut while it has just begun
                self.utter.push_str(&t);
                self.utter.push(' ');
                let words = t.split_whitespace().count() as u32;
                // only words of a new turn (as `guard.words` below): a late piece of the last turn
                // after its turnComplete does not make its late grounding the next turn's
                if words > 0 && self.turn_end.is_none_or(|t| self.last_voice > t) {
                    self.asked = true;
                }
                self.diag.heard += 1;
                self.diag.words += words;
                // only words of a new turn (not a late piece of one already answered)
                if words > 0
                    && matches!(self.mode, Mode::Talk)
                    && !self.in_turn
                    && self.turn_end.is_none_or(|t| self.last_voice > t)
                {
                    let n = self.no_reply.map_or(0, |(_, n)| n);
                    self.no_reply = Some((now, n + words));
                    self.guard.words();
                }
                // a goodbye at the end of the words so far (a later piece may take it back)
                if self.bye_at.is_none() && matches!(self.mode, Mode::Talk) {
                    self.bye_seen = bye_said(&self.utter).then_some(now);
                    self.bye_alone = bye_alone(&self.utter);
                }
                if self.in_turn
                    && !self.muted
                    && !self.hushed
                    && self.reply_at.is_some_and(|a| now.duration_since(a) <= LATE_STOP)
                    && stop_only(&self.utter)
                {
                    tracing::info!(area = "nova", late = true, "nova stop words");
                    self.spk.flush();
                    self.peak.settle(false);
                    self.hush(now);
                    self.draining = false;
                    if self.ui.state == "speaking" {
                        self.caption(Who::Said, true);
                        self.set_state("listening");
                    }
                }
                // late pieces (they often come after the reply began) join the same caption
                self.heard.push(&t, now);
                // only words of a new turn (the user spoke since the last reply ended) lead to
                // `thinking`; a late piece of the last turn does not
                if !self.in_turn
                    && !self.draining
                    && self.ui.state != "speaking"
                    && self.turn_end.is_none_or(|t| self.last_voice > t)
                {
                    self.heard_at = Some(now);
                }
                self.caption(Who::Heard, false);
            }
            ServerMsg::Said(t) => {
                crate::nova_trace::line(
                    "said",
                    &format!("{t}{}", if self.muted || self.hushed { "  [dropped: cut off]" } else if self.holding { "  [dropped: hold]" } else { "" }),
                );
                self.sync_hold();
                // a reply the hold drops is never shown
                if !self.muted && !self.hushed && !self.holding {
                    self.guard.said(&t);
                    self.said.push(&t, now);
                    self.caption(Who::Said, false);
                }
            }
            ServerMsg::Interrupted => {
                crate::nova_trace::line("interrupted", &format!("Gemini stopped the reply; audio {}", self.taud_take()));
                self.diag.interrupted += 1;
                self.turn_end = Some(now);
                self.spk.flush();
                self.muted = false;
                self.hushed = false;
                self.reply_at = None;
                self.in_turn = false;
                self.draining = false;
                self.caption(Who::Said, true);
                self.set_state("listening");
            }
            ServerMsg::TurnComplete => {
                crate::nova_trace::line("turn end", &format!("audio {}", self.taud_take()));
                self.bye_commit(now);
                self.nudge_maybe(now, link);
                self.usage_turn();
                self.caption(Who::Heard, true);
                self.caption(Who::Said, true);
                self.spk.end_turn();
                self.muted = false;
                self.hushed = false;
                self.utter.clear();
                self.typed_words.clear();
                self.reply_at = None;
                self.in_turn = false;
                self.heard_at = None;
                self.turns += 1;
                self.asked = false;
                self.turn_end = Some(now);
                if self.goodbye_at.is_some() && self.bye_audio {
                    self.bye_done = true;
                }
                if matches!(self.mode, Mode::Sample { .. }) {
                    self.sample_done = true;
                }
                if !self.pending.is_empty() {
                    // the turn that only called tools ends while they run: still working (the
                    // page's thinking pill), `calls_settled` moves on once they are answered
                    self.set_state("working");
                } else if self.spk.playing() {
                    self.draining = true;
                } else {
                    self.set_state("listening");
                }
            }
            ServerMsg::ToolCalls(calls) => {
                self.diag.tools += calls.len() as u32;
                self.no_reply = None;
                self.approval_at = None;
                if self.guard.call() {
                    self.diag.rescued += 1;
                }
                for c in calls {
                    crate::nova_trace::line("call", &format!("{} {}", c.name, c.args));
                    if c.id.is_empty() {
                        tracing::warn!(area = "nova", "nova tool call without id");
                        continue;
                    }
                    let answer = if c.name == "end_conversation" {
                        if self.goodbye_at.is_none() {
                            self.goodbye_at = Some(now);
                        }
                        json!({ "ok": true })
                    } else if self.hushed {
                        // a call in a reply to only "stop" (2026-12-16): the user stopped her, so
                        // nothing of that reply runs; she is told why
                        tracing::info!(area = "nova", "nova tool call after a stop");
                        json!({ "error": "The user said stop, so this was not run. Do nothing more until the user asks again." })
                    } else if matches!(self.mode, Mode::Talk)
                        && (self.declared.contains(&c.name) || self.declared.contains(MAP_TOOL))
                    {
                        // the page runs it and answers through `nova_tool_result`. A name that is not
                        // declared is often one of nova_tool's map entries called on its own
                        // (2026-12-16: `web_search`): it goes to the page as nova_tool with that name,
                        // which runs the entry or answers what the map has
                        let (name, args) = if self.declared.contains(&c.name) {
                            (c.name.clone(), c.args)
                        } else {
                            tracing::info!(area = "nova", "nova call routed through the map");
                            (MAP_TOOL.to_string(), json!({ "tool": c.name, "args": c.args }))
                        };
                        let id = (self.nova.calls.fetch_add(1, Ordering::Relaxed) + 1).to_string();
                        self.pending.insert(id.clone(), Pending { call_id: c.id, name: c.name, at: now });
                        self.heard_at = None;
                        let turn = self.reply_turn();
                        self.emit(NovaEvent::Tool { id, name, args, turn });
                        self.set_state("working");
                        continue;
                    } else {
                        // the name is the model's choice: never logged
                        tracing::info!(area = "nova", "nova unknown tool");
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
            // a reply's tokens (samples too: they use the same free tier): only its last report
            // counts, at its end (`usage_turn`)
            ServerMsg::Usage(n) => self.turn_tokens = n,
            ServerMsg::Grounding(g) => {
                self.sync_hold();
                // a sample never searches; a reply the hold drops is never shown
                if matches!(self.mode, Mode::Talk) && !self.holding {
                    self.guard.searched();
                    tracing::info!(
                        area = "nova",
                        sources = g.chunks.len(),
                        supports = g.supports.len(),
                        queries = g.queries.len(),
                        "nova grounding"
                    );
                    let turn = self.reply_turn();
                    self.emit(NovaEvent::Grounding { turn, chunks: g.chunks, supports: g.supports, queries: g.queries });
                }
            }
            ServerMsg::ToolCancel(ids) => {
                let off: Vec<String> =
                    self.pending.iter().filter(|(_, p)| ids.contains(&p.call_id)).map(|(id, _)| id.clone()).collect();
                if !off.is_empty() {
                    for id in &off {
                        self.pending.remove(id);
                    }
                    tracing::info!(area = "nova", count = off.len(), "nova tool calls cancelled");
                    self.emit(NovaEvent::ToolCancel { ids: off });
                    self.calls_settled(true);
                }
            }
            ServerMsg::Other => {}
        }
        None
    }

    /// Words said while the first connect is made or a restyle reconnects: the last `EARLY_MAX`
    /// are kept and sent once the setup is answered.
    fn keep_early(&mut self, f: &[i16]) {
        let cap = (nova_audio::MIC_RATE as u128 * EARLY_MAX.as_millis() / 1000) as usize;
        self.early_len += f.len();
        self.early.push_back(f.to_vec());
        while self.early_len > cap {
            match self.early.pop_front() {
                Some(old) => self.early_len -= old.len(),
                None => break,
            }
        }
    }

    /// A frame the wake word listener heard between the phrase and this talk's own microphone
    /// (`bridge`): the user's words, so it goes up as it is. It passes the gate that holds the
    /// microphone back while the chime still plays, and it feeds neither the noise floor nor
    /// the echo measure (it is older than their moment). Before the setup is answered it waits
    /// with the early words.
    fn on_handed(&mut self, f: &[i16], link: &Link) {
        if self.goodbye_at.is_some() {
            self.diag.bye += 1;
            return;
        }
        if self.live {
            self.diag.sent += 1;
            self.send(link, nova_live::audio_message(f));
        } else if (!self.was_live || self.restyling) && matches!(self.mode, Mode::Talk) {
            self.keep_early(f);
        }
    }

    /// The user's goodbye counts (it was seen and their turn is over): the microphone is not sent
    /// any more, and the tick ends the talk as `bye`. Logs that only, never the words.
    fn bye_commit(&mut self, now: Instant) {
        if self.bye_seen.take().is_none() || self.bye_at.is_some() {
            return;
        }
        tracing::info!(area = "nova", alone = self.bye_alone, "nova bye heard");
        self.bye_at = Some(now);
        self.bye_spoke = false;
        if self.goodbye_at.is_none() {
            self.goodbye_at = Some(now);
        }
        self.heard_at = None;
    }

    /// Applies Nova's focus to a talk's microphone (`mic_paused`): paused, no frame goes to
    /// Gemini and nothing ends the talk as quiet, while her reply plays on and the talk stays
    /// open (the NOVA AI button stays red); back in focus, it listens again. Each change shows a
    /// notice and logs its state (and the paused time) only.
    fn sync_away(&mut self, now: Instant) {
        if !matches!(self.mode, Mode::Talk) {
            self.nova.mic_off.store(false, Ordering::Relaxed);
            return;
        }
        let away = self.nova.away();
        if !away {
            self.seen_focus = true;
        }
        let pause = mic_paused(away, self.wake, self.seen_focus);
        self.nova.mic_off.store(pause, Ordering::Relaxed);
        match (pause, self.paused) {
            (true, None) => {
                self.paused = Some(now);
                self.held.clear();
                tracing::info!(area = "nova", "nova mic paused (unfocused)");
                self.notice("paused", MIC_PAUSED_TEXT.to_string());
            }
            (false, Some(at)) => {
                self.paused = None;
                self.quiet_from = now;
                tracing::info!(area = "nova", ms = (now - at).as_millis() as u64, "nova mic resumed");
                self.notice("resumed", MIC_BACK_TEXT.to_string());
            }
            _ => {}
        }
    }

    /// A `turnComplete`: the missed-action guard's verdict on the user turn that ended (`MissGuard`);
    /// a nudge goes as one quiet text turn. Never in a sample, after a goodbye (said or called),
    /// while a sample holds the talk, for a reply to only "stop", while a call runs or while an
    /// approval is awaited. Logs the reason word only.
    fn nudge_maybe(&mut self, now: Instant, link: &Link) {
        let blocked = !matches!(self.mode, Mode::Talk)
            || !self.live
            || self.goodbye_at.is_some()
            || self.bye_seen.is_some()
            || self.bye_at.is_some()
            || self.holding
            || self.hushed
            || !self.pending.is_empty()
            || self.approval_at.is_some_and(|a| now - a < APPROVE_WAIT);
        // typed requests are judged as heard ones
        let heard = format!("{}{}", self.utter, self.typed_words);
        if let Some(why) = self.guard.turn_end(&heard, self.wake, blocked) {
            self.diag.nudged += 1;
            tracing::info!(area = "nova", why, "nova nudge");
            crate::nova_trace::line("nudge", why);
            self.send(link, nova_live::text_message(NUDGE_TEXT));
            self.stall_arm(None);
            self.emit(NovaEvent::Nudged);
        }
    }

    /// A reply to only "stop": dropped like a mute, with the same lapse (`MUTE_GAP`).
    fn hush(&mut self, now: Instant) {
        crate::nova_trace::line("hush", "a reply to only \"stop\" is cut");
        self.hushed = true;
        self.mute_from = now;
        self.mute_last = None;
    }

    /// The rest of the reply playing is dropped until Gemini says it stopped (or `MUTE_GAP`).
    fn mute(&mut self, now: Instant) {
        crate::nova_trace::line("mute", "the rest of the reply is dropped");
        self.muted = true;
        self.mute_from = now;
        self.mute_last = None;
    }

    /// Every `DIAG_EVERY` at most, when anything happened: the stretch's counts (`Diag`).
    fn diag_log(&mut self, now: Instant, force: bool) {
        if !force && now - self.diag_at < DIAG_EVERY {
            return;
        }
        self.diag_at = now;
        let d = std::mem::take(&mut self.diag);
        if d == Diag::default() {
            return;
        }
        tracing::info!(
            area = "nova",
            sent = d.sent,
            gate = d.gate,
            hold = d.hold,
            bye = d.bye,
            early = d.early,
            dropped = d.dropped,
            heard = d.heard,
            words = d.words,
            interrupted = d.interrupted,
            replies = d.replies,
            tools = d.tools,
            lapsed = d.lapsed,
            nudged = d.nudged,
            rescued = d.rescued,
            away = d.away,
            stalled = d.stalled,
            "nova talk counts"
        );
    }

    /// Applies a change of the hold (a sample beside the talk began or ended). Held: her voice
    /// stops and the rest of the reply is dropped. Let go: the quiet spell counts from now.
    fn sync_hold(&mut self) {
        let h = *self.hold.borrow();
        if h == self.holding {
            return;
        }
        self.holding = h;
        tracing::info!(area = "nova", on = h, "nova hold");
        if h {
            self.peak.settle(false);
            self.spk.flush();
            if self.in_turn {
                self.mute(Instant::now());
            }
            self.held.clear();
            self.draining = false;
            // the reply going on is dropped: its partial caption goes too, never kept as said
            if !self.said.text.is_empty() {
                self.said = Caption::default();
                self.emit(NovaEvent::Said { text: String::new(), done: true });
            }
            if self.ui.state == "speaking" || self.ui.state == "thinking" {
                self.caption(Who::Said, true);
                self.set_state("listening");
            }
        } else {
            let now = Instant::now();
            self.quiet_from = now;
            // a wake's talk with no words yet: its wait counts from the end of the hold
            if !self.addressed {
                self.wake_from = now;
            }
        }
    }

    fn on_frame(&mut self, f: &mut [i16], link: &Link) {
        let now = Instant::now();
        self.sync_hold();
        if self.goodbye_at.is_some() {
            // the talk is ending (the user's goodbye, or end_conversation): nothing more of the
            // room goes to Gemini
            self.diag.bye += 1;
            self.mic_level = 0.0;
            self.mic_at = now;
            return;
        }
        if self.holding {
            // the sample plays: nothing of the room goes to Gemini, and the floor is not fed
            self.diag.hold += 1;
            self.mic_level = 0.0;
            self.mic_at = now;
            return;
        }
        self.sync_away(now);
        if self.paused.is_some() {
            // Nova is not in focus: nothing of the room goes to Gemini (her reply plays on)
            self.diag.away += 1;
            self.mic_level = 0.0;
            self.mic_at = now;
            return;
        }
        let dt = (f.len() as u64 * 1000 / u64::from(nova_audio::MIC_RATE)) as u32;
        // Nova AI's own voice taken out (once the canceller has the speaker's reference)
        let snd = self.ear.clean(f, &*self.spk, dt);
        let lv = snd.level;
        self.mic_level = lv;
        self.mic_at = now;
        self.floor.feed(lv, dt);
        let voice = self.floor.is_voice(lv, VOICE_LEVEL);
        if voice {
            self.last_voice = now;
            // the user goes on talking
            if self.ui.state == "thinking" {
                self.set_state("listening");
            }
        }
        let playing = snd.playing;
        self.peak.see(snd.raw, lv, playing);
        if playing && crate::nova_trace::on() {
            let t = &mut self.tmic;
            t.0 += dt;
            t.1 = t.1.max(snd.raw);
            t.2 = t.2.max(lv);
            if t.0 >= 200 {
                // only steps with sound worth a look: the user may be talking over her
                if t.2 >= 0.2 || t.1 >= 0.5 {
                    crate::nova_trace::line(
                        "mic",
                        &format!("while she speaks: raw={} clean={} canceller={} echo={}", round2(t.1), round2(t.2), self.ear.aec(), round2(self.ear.gate.echo())),
                    );
                }
                *t = (0, 0.0, 0.0);
            }
        }
        if !self.live {
            self.diag.early += 1;
            // words said while the first connect is made, or while a restyle reconnects, are kept
            // (the last `EARLY_MAX`) and sent once the setup is answered; after a drop they are
            // not (the turn is gone)
            if (!self.was_live || self.restyling) && matches!(self.mode, Mode::Talk) {
                self.keep_early(f);
                if voice {
                    self.voiced = true;
                }
            }
            return;
        }
        match self.ear.gate(snd, dt) {
            Gate::Hold => {
                self.diag.gate += 1;
                // only the cleaned microphone is kept: the raw one is Nova AI's own voice
                if playing && self.ear.aec() {
                    self.held.push_back(f.to_vec());
                    let cap = (PREROLL.as_millis() as usize * nova_audio::MIC_RATE as usize / 1000).div_ceil(f.len().max(1));
                    while self.held.len() > cap {
                        self.held.pop_front();
                    }
                } else {
                    self.held.clear();
                }
            }
            Gate::Send => {
                self.diag.sent += 1;
                self.held.clear();
                if voice {
                    self.voiced = true;
                    // not while the floor still learns the room (a fan reads as voice at first)
                    if now - self.wake_from >= STALL_LEARN {
                        self.stall_arm(Some(Duration::from_millis(u64::from(dt))));
                    }
                }
                self.send(link, nova_live::audio_message(f));
            }
            Gate::Barge => {
                log_barge(snd.raw, lv, self.ear.gate.echo(), self.ear.aec());
                self.peak.settle(false);
                self.voiced = true;
                self.spk.flush();
                // the rest of a reply still coming is dropped until Gemini says it stopped; the
                // barging words start a new turn
                if self.in_turn {
                    self.mute(now);
                }
                self.utter.clear();
                self.typed_words.clear();
                self.draining = false;
                self.caption(Who::Said, true);
                self.set_state("listening");
                // the words from their start: what was held while the gate made sure, then this
                self.diag.sent += 1 + self.held.len() as u32;
                for h in std::mem::take(&mut self.held) {
                    self.send(link, nova_live::audio_message(&h));
                }
                self.send(link, nova_live::audio_message(f));
                self.stall_arm(Some(Duration::from_millis(u64::from(dt))));
            }
        }
    }

    /// The link owes a frame from now: the user's words (`voice`: how much) or Nova's answer or
    /// text (`None`) went out (`STALL_WAIT`).
    fn stall_arm(&mut self, voice: Option<Duration>) {
        self.stall_at = Some(Instant::now());
        match voice {
            Some(d) => self.stall_voice += d,
            None => self.stall_sent = true,
        }
    }

    fn stall_clear(&mut self) {
        self.stall_at = None;
        self.stall_voice = Duration::ZERO;
        self.stall_sent = false;
    }

    /// The stall watchdog's check, every tick: true when the link is to be dropped and resumed.
    /// Not while a call runs on the page, a sample holds the talk, Nova is out of focus or the
    /// talk is ending (the wait goes on after).
    fn stall_due(&mut self, now: Instant) -> bool {
        let Some(at) = self.stall_at else { return false };
        if !matches!(self.mode, Mode::Talk)
            || !self.live
            || !self.pending.is_empty()
            || self.holding
            || self.paused.is_some()
            || self.goodbye_at.is_some()
            || now - at < STALL_WAIT
            || !(self.stall_sent || self.stall_voice >= STALL_VOICE)
        {
            return false;
        }
        let sent = self.stall_sent;
        self.stall_clear();
        self.diag.stalled += 1;
        if self.stalled {
            tracing::info!(area = "nova", sent, again = true, "nova stall");
            return false;
        }
        tracing::warn!(area = "nova", sent, has_handle = self.handle.is_some(), "nova stall");
        self.stalled = true;
        self.stall_note = true;
        true
    }

    /// Esc while Nova AI speaks (`Nova::hush`): her voice stops at once and the rest of the reply
    /// is dropped until Gemini ends it; the talk goes on. Nothing playing: nothing to do (false).
    fn cut(&mut self) -> bool {
        if !self.spk.playing() && !(self.in_turn && self.ui.state == "speaking") {
            return false;
        }
        tracing::info!(area = "nova", "nova cut");
        self.peak.settle(false);
        self.spk.flush();
        if self.in_turn {
            self.mute(Instant::now());
        }
        self.held.clear();
        self.utter.clear();
        self.typed_words.clear();
        if self.ui.state == "speaking" {
            self.caption(Who::Said, true);
            self.set_state("listening");
        }
        // a goodbye cut short still ends the talk (the tick sees nothing playing)
        self.draining = false;
        true
    }

    /// A typed turn or a cue from the channel (`None`: closed): the session's word goes back
    /// (`on_text`, `on_cue`). One whose asker stopped waiting (it answered `busy` already) is
    /// dropped, never sent late.
    fn on_typed(&mut self, t: Option<Typed>, link: Option<&Link>) {
        let Some((line, tx)) = t else {
            self.text_rx = None;
            return;
        };
        if tx.is_closed() {
            return;
        }
        let w = match line {
            Line::Typed(text) => self.on_text(text, link),
            Line::Cue(line) => self.on_cue(line, link),
        };
        let _ = tx.send(w);
    }

    /// Nova's own cue (`Nova::cue`): `none` outside a talk; `busy` while a sample holds the talk,
    /// a goodbye is under way, the link is not live, she speaks or a reply goes on, the user is
    /// mid-sentence, a call runs or an approval is awaited (`APPROVE_WAIT`); else `sent` under
    /// `CUE_PREFIX`. Never queued, never the user's words: it touches no guard, typed words,
    /// `asked`, `addressed`, context lines, goodbye check or stall timer.
    fn on_cue(&mut self, line: String, link: Option<&Link>) -> &'static str {
        if !matches!(self.mode, Mode::Talk) {
            return "none";
        }
        self.sync_hold();
        if self.holding || self.ending() {
            return "busy";
        }
        let Some(l) = link else { return "busy" };
        if !self.live {
            return "busy";
        }
        let waiting = self.approval_at.is_some_and(|a| Instant::now() - a < APPROVE_WAIT);
        if self.spk.playing() || self.in_turn || !self.utter.is_empty() || !self.pending.is_empty() || waiting {
            return "busy";
        }
        self.send(l, nova_live::text_message(&format!("{CUE_PREFIX}{line}")));
        "sent"
    }

    /// A typed turn: `busy` while a sample holds the talk or after a goodbye; `queued` while the
    /// link is not live (kept in `typed`, a newer one replacing it, sent after the setup); else
    /// `sent` into the live talk (`text_send`). Nova never cuts her voice for it: Gemini decides.
    fn on_text(&mut self, text: String, link: Option<&Link>) -> &'static str {
        self.sync_hold();
        if !matches!(self.mode, Mode::Talk) || self.holding || self.ending() {
            return "busy";
        }
        match link {
            Some(l) if self.live => {
                self.text_send(l, text);
                "sent"
            }
            _ => {
                // the older one was shown as said: the page hears it is gone
                if self.typed.replace(text).is_some() {
                    self.typed_resolved("dropped");
                }
                "queued"
            }
        }
    }

    /// A goodbye is under way (called, counted, or heard and settling): a typed line would be cut
    /// off with the talk.
    fn ending(&self) -> bool {
        self.goodbye_at.is_some() || self.bye_at.is_some() || self.bye_seen.is_some()
    }

    /// A queued typed turn went (`sent`) or is gone (`dropped`): the page hears it. Logs the word only.
    pub(super) fn typed_resolved(&mut self, outcome: &'static str) {
        if outcome == "sent" {
            tracing::info!(area = "nova", outcome, "nova queued text turn sent");
        } else {
            tracing::info!(area = "nova", outcome, "nova queued text turn dropped");
        }
        self.emit(NovaEvent::Typed { outcome });
    }

    /// Sends a typed turn on the live link. It counts as the user's words of a turn (the guard,
    /// `asked`, the context lines) but never as heard ones (`typed_words`, never `utter`).
    fn text_send(&mut self, link: &Link, text: String) {
        let now = Instant::now();
        // framed, so it is never taken for Nova's own notes (`TYPED_RULE`)
        crate::nova_trace::line("typed", &text);
        self.send(link, nova_live::text_message(&format!("{TYPED_PREFIX}{text}")));
        self.guard.words();
        self.typed_words.push_str(&text);
        self.typed_words.push(' ');
        self.asked = true;
        self.addressed = true;
        self.quiet_from = now;
        // marked as typed in the context lines, so a fresh connect keeps how the words came
        remember(&mut self.recent, Who::Typed, &text);
        if self.ui.state != "speaking" && self.ui.state != "working" {
            self.set_state("thinking");
        }
        self.stall_arm(None);
    }

    /// A voice or style saved mid-talk: kept until a quiet moment (`restyle_due`). One that is
    /// the style in use drops a waiting one (the user changed it back); a later one replaces it.
    fn on_restyle(&mut self, p: NovaPrefs, seq: u64) {
        if !matches!(self.mode, Mode::Talk) {
            return;
        }
        let tools = tool_names(&self.env.tools);
        let now_used = &self.env.prefs;
        if p.voice == now_used.voice && system_text(&p, &tools) == system_text(now_used, &tools) {
            if self.restyle.take().is_some() {
                tracing::info!(area = "nova", "nova restyle dropped");
            }
            // nothing changes (any more): the page's notes up to this save say plain "Saved."; a
            // fresh connect still on its way already carries this style and answers for it
            match &mut self.applying {
                Some((s, _)) => *s = (*s).max(seq),
                None => self.emit(NovaEvent::Restyled { seq, changed: false }),
            }
            return;
        }
        tracing::info!(area = "nova", voice = p.voice != now_used.voice, "nova restyle asked");
        self.restyle = Some((p, Instant::now(), seq));
    }

    /// The waiting restyle may go now: the link is live and quiet (listening, nothing playing,
    /// no reply coming, no call pending, no goodbye, the user silent for `RESTYLE_HUSH`), and a
    /// reply ended since it was asked for (Nova AI said it changed) or `RESTYLE_WAIT` passed.
    fn restyle_due(&self, now: Instant) -> bool {
        let Some((_, at, _)) = &self.restyle else { return false };
        self.live
            && !self.holding
            && self.ui.state == "listening"
            && !self.spk.playing()
            && !self.in_turn
            && !self.draining
            && self.pending.is_empty()
            && self.heard_at.is_none()
            && self.goodbye_at.is_none()
            && now - self.last_voice >= RESTYLE_HUSH
            && (self.turn_end.is_some_and(|t| t >= *at) || now - *at >= RESTYLE_WAIT)
    }

    /// Every `TICK`: devices, playback drained, goodbye, thinking, quiet, captions, the level.
    fn on_tick(&mut self) -> Option<&'static str> {
        let now = Instant::now();
        self.sync_hold();
        self.diag_log(now, false);
        // Google heard the user and nothing came back: what the session was doing (never words)
        if let Some((at, words)) = self.no_reply
            && now - at >= NO_REPLY
            && self.pending.is_empty()
        {
            tracing::info!(
                area = "nova",
                words,
                muted = self.muted,
                hushed = self.hushed,
                playing = self.spk.playing(),
                in_turn = self.in_turn,
                holding = self.holding,
                "nova turn without reply"
            );
            self.no_reply = None;
        }
        self.sync_away(now);
        if self.holding || self.paused.is_some() {
            // nothing ends a held or paused talk as quiet: the spell counts from when it goes on
            self.quiet_from = now;
        }
        if self.spk.lost() {
            self.notice("device", SPEAKER_LOST_TEXT.to_string());
            return Some("speaker");
        }
        let playing = self.spk.playing();
        if playing {
            self.last_play = now;
        }
        self.peak.settle(playing);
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
        // the user said goodbye: once their words settled it counts; then Nova AI's short line
        // plays out (its turn done and drained), or nothing came within BYE_SILENT, or BYE_CAP
        if let Some(s) = self.bye_seen
            && now - s >= BYE_SETTLE
            && now - self.last_voice >= BYE_SETTLE
        {
            self.bye_commit(now);
        }
        if let Some(b) = self.bye_at {
            let since = now - b;
            if self.bye_alone {
                let done = if self.bye_spoke { !self.in_turn } else { since >= BYE_SILENT };
                if since >= BYE_CAP || (!playing && done) {
                    return Some("bye");
                }
            } else {
                // a request before the goodbye: its calls run and are answered, her reply ends
                let last = [Some(b), self.answered_at, self.turn_end, Some(self.last_play)].into_iter().flatten().max().unwrap_or(b);
                let done = self.pending.is_empty() && !self.in_turn && now - last >= BYE_QUIET;
                if since >= BYE_LONG || (!playing && done) {
                    return Some("bye");
                }
            }
        }
        // the goodbye plays out: its turn completed and drained, or no reply came after the
        // call (said before it), or the cap (a goodbye the user said is the rule above)
        if let Some(g) = self.goodbye_at
            && self.bye_at.is_none()
            && !playing
            && (self.bye_done || (!self.bye_audio && now - g >= GOODBYE_WAIT) || now - g >= GOODBYE_CAP)
        {
            return Some("goodbye");
        }
        if self.live
            && self.ui.state == "listening"
            && let Some(h) = self.heard_at
            && now - h.max(self.last_voice) >= THINK_AFTER
        {
            self.set_state("thinking");
        }
        // a talk the wake word started in which Google heard no words: over after `WAKE_WAIT`
        // (not in the middle of the user's sentence), at the latest after `WAKE_CAP`
        if talk
            && self.wake
            && !self.holding
            && !self.addressed
            && self.live
            && !playing
            && !self.in_turn
            && self.pending.is_empty()
            && self.goodbye_at.is_none()
            && ((now - self.wake_from >= WAKE_WAIT && now - self.last_voice >= WAKE_VOICE) || now - self.wake_from >= WAKE_CAP)
        {
            tracing::info!(area = "nova", ms = (now - self.wake_from).as_millis() as u64, "nova wake talk ends: no words heard");
            return Some("quiet");
        }
        // quiet: no voice (over the noise floor), no heard piece and no playback for `quiet`;
        // or no heard piece at all for `HEARD_CAP` (a loud room Google hears no words in)
        // never while the page runs a tool call (it has `TOOL_WAIT` to answer)
        if talk
            && self.live
            && !playing
            && self.pending.is_empty()
            && (now - self.quiet_from.max(self.last_voice).max(self.last_play).max(self.last_heard) >= self.env.quiet
                || now - self.last_heard >= HEARD_CAP)
        {
            return Some("quiet");
        }
        self.caption(Who::Heard, false);
        self.caption(Who::Said, false);
        if now - self.mic_at > MIC_STALE {
            self.mic_level = 0.0;
        }
        let v = match self.ui.state {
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
        // the canceller knows the room: the next talk on these devices starts with it
        self.nova.echo_keep(std::mem::take(&mut self.echo_key), self.ear.take_echo());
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

/// Logs a usage write: counts only.
fn usage_logged(done: Result<bool, String>, (rows, talks, tokens): (usize, u32, u64)) {
    match done {
        Ok(true) => tracing::info!(area = "nova", rows, talks, tokens, "nova usage saved"),
        Ok(false) => {}
        Err(e) => tracing::warn!(area = "nova", reason = e.as_str(), "nova usage not saved"),
    }
}

pub fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn app_env(sandbox: bool) -> Env {
    let (connect, text, voice): (Arc<dyn Connect>, Arc<dyn TextModel>, Arc<dyn Voice>) = if sandbox {
        (Arc::new(crate::nova_link::SandboxConnect), Arc::new(nova_text::SandboxText), Arc::new(nova_text::SandboxVoice))
    } else {
        (Arc::new(crate::nova_link::LiveConnect), Arc::new(nova_text::GeminiText), Arc::new(nova_text::WinVoice))
    };
    Env {
        keys: nova::usable_keys(),
        secret: Box::new(nova::secret),
        connect,
        text,
        voice,
        prefs: nova::prefs_get(),
        quiet: if sandbox { SANDBOX_QUIET } else { QUIET },
        now: unix_now,
        tools: Vec::new(),
        wake: None,
        langs: Vec::new(),
        memory: Arc::new(String::new),
    }
}

/// `nova_start`: a conversation with the saved prefs and the page's tools (`nova_live::tool_list`;
/// sandbox mode: fakes and the scripted link). `wake`: the wake word started it (what was said
/// since the phrase; see the module's notes).
pub fn start_talk(
    nova: &Arc<Nova>,
    tools: Vec<serde_json::Value>,
    sink: Sink,
    wake: Option<EarlySrc>,
) -> Result<impl Future<Output = &'static str> + Send + use<>, String> {
    let sandbox = crate::e2e::active();
    let mut env = app_env(sandbox);
    env.tools = tools;
    env.wake = wake;
    env.langs = nova::keyboard_languages();
    // memory off: no vault, no text (a folder chosen mid-talk counts from the next connect)
    env.memory = Arc::new(|| crate::nova_memory::Vault::current().map(|v| v.for_talk()).unwrap_or_default());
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
        ("voice", "en") => "Hi, I'm Nova AI. This is how I sound.",
        ("voice", "he") => "שלום, כאן נובה. זה הקול שלי.",
        ("hear", "en") => "Good morning",
        ("hear", "he") => "בוקר טוב",
        _ => return None,
    })
}

/// A sample's run (its output is the end reason).
pub type SampleRun = std::pin::Pin<Box<dyn Future<Output = &'static str> + Send>>;
/// Whether a rung is the text rung (Windows' voice reads Gemini's text): such a sample is never kept.
pub fn text_rung(rung: usize) -> bool {
    matches!(nova_ladder::LADDER.get(rung), Some((nova_ladder::Rung::Text(_), ..)))
}

/// A sample of the page's draft (Settings > Nova AI, round 44 A: Play and Hear it use the voice and
/// personality picked there, applied or not). `kind` `voice` reads the fixed line with no style,
/// `hear` says good morning in the draft's personality. `warm`: a warm-up (`nova_samples`) that
/// leaves the slot free and answers its stop sender; otherwise it claims the slot as a sample.
pub fn start_sample_as(
    nova: &Arc<Nova>,
    kind: &str,
    lang: &str,
    prefs: NovaPrefs,
    spk: Box<dyn Speaker>,
    warm: bool,
) -> Result<(SampleRun, Option<watch::Sender<bool>>), String> {
    let text = sample_text(kind, lang).ok_or("EINVAL: unknown sample")?;
    let env = line_env(prefs);
    if kind == "voice" {
        return start_line_in(nova, env, text.to_string(), spk, warm);
    }
    let mode = Mode::Sample { voice: env.prefs.voice.clone(), system: system_text(&env.prefs, &[]), text: text.to_string() };
    run_sample(nova, env, mode, spk, warm)
}

/// The app's env for a sample or a said line, with these prefs (the saved microphone kept).
fn line_env(prefs: NovaPrefs) -> Env {
    let mut env = app_env(false);
    env.prefs = nova::clean_prefs(NovaPrefs { mic: env.prefs.mic.clone(), ..prefs });
    env
}

/// One given line read aloud in `prefs`' voice (`nova_say`, and Play's fixed line): always
/// `SAMPLE_SYSTEM`, never the persona. `warm` as in `start_sample_as`.
pub(crate) fn start_line(
    nova: &Arc<Nova>,
    text: String,
    prefs: NovaPrefs,
    spk: Box<dyn Speaker>,
    warm: bool,
) -> Result<(SampleRun, Option<watch::Sender<bool>>), String> {
    start_line_in(nova, line_env(prefs), text, spk, warm)
}

pub(super) fn start_line_in(
    nova: &Arc<Nova>,
    env: Env,
    text: String,
    spk: Box<dyn Speaker>,
    warm: bool,
) -> Result<(SampleRun, Option<watch::Sender<bool>>), String> {
    let mode = Mode::Sample { voice: env.prefs.voice.clone(), system: SAMPLE_SYSTEM.to_string(), text };
    run_sample(nova, env, mode, spk, warm)
}

fn run_sample(
    nova: &Arc<Nova>,
    env: Env,
    mode: Mode,
    spk: Box<dyn Speaker>,
    warm: bool,
) -> Result<(SampleRun, Option<watch::Sender<bool>>), String> {
    let (claimed, stop) = if warm {
        let (c, s) = nova.loose();
        (c, Some(s))
    } else {
        (nova.claim(false)?, None)
    };
    let run = prepare_in(nova, env, mode, None, spk, Box::new(|_| true), claimed)?;
    Ok((Box::pin(run), stop))
}

/// Plays a kept sample (no request): it claims the slot as a sample does (beside a talk it holds
/// it) and ends when it has played, or on a stop.
pub fn play_kept(
    nova: &Arc<Nova>,
    pcm: Arc<Vec<i16>>,
    mut spk: Box<dyn Speaker>,
    device: Option<String>,
) -> Result<SampleRun, String> {
    let c = nova.claim(false)?;
    let slot = nova.slot(c.id);
    spk.start(device.as_deref())?;
    spk.push(&pcm);
    spk.end_turn();
    let len = Duration::from_millis(pcm.len() as u64 * 1000 / nova_audio::SPEAKER_RATE as u64);
    let mut stop = c.stop;
    Ok(Box::pin(async move {
        let end = tokio::time::Instant::now() + len + Duration::from_secs(3);
        let reason = loop {
            tokio::select! {
                _ = stopped(&mut stop) => break "stopped",
                _ = tokio::time::sleep(Duration::from_millis(40)) => {}
            }
            if !spk.playing() || tokio::time::Instant::now() >= end {
                break "goodbye";
            }
        };
        spk.stop();
        drop(slot);
        reason
    }))
}

/// A sample's end as the command's answer: finished or stopped is Ok, anything else the reason.
pub fn sample_result(reason: &'static str) -> Result<(), String> {
    match reason {
        "goodbye" | "quiet" | "stopped" => Ok(()),
        // `silent`: nothing played in 15 s
        other => Err(other.to_string()),
    }
}

/// The devices for Settings > Nova AI (sandbox mode: two made-up ones).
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
mod tests;
