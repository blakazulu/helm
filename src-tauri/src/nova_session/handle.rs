//! The page's side of a session (`Ui`, `NovaEvent`) and the app's one `Nova AI` (the session slot, the ladder, the usage meter).

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::Instant;

use super::*;
use crate::nova::NovaPrefs;


/// What the page hears about a session.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum NovaEvent {
    /// `resting`, `listening`, `thinking`, `speaking`.
    State { s: &'static str },
    /// The voice level, 0..1 (the user's while listening, Nova AI's while speaking).
    Level { v: f32 },
    /// What the user said so far (`done` once the sentence ended).
    Heard { text: String, done: bool },
    /// What Nova AI said so far.
    Said { text: String, done: bool },
    Notice { kind: &'static str, text: String },
    /// The microphone opened (the first event of a conversation) or closed (just before
    /// `resting`): the page's "Mic on" chip.
    Mic { on: bool },
    /// A tool call for the page to run (`id` is Nova's own, unique for the run); the page
    /// answers it with `nova_tool_result`. `turn` is the reply it came in (`Session::reply_turn`),
    /// the number its `Grounding` carries too.
    Tool { id: String, name: String, args: serde_json::Value, turn: u32 },
    /// What Google Search found for the reply `turn` (one frame's `groundingMetadata`, checked and
    /// capped in `nova_live::grounding_of`; a reply can have several). Never logged but as counts.
    Grounding {
        turn: u32,
        chunks: Vec<crate::nova_live::Source>,
        supports: Vec<crate::nova_live::Support>,
        queries: Vec<String>,
    },
    /// These calls are off (Gemini cancelled them, they timed out, or the link dropped): the
    /// page stops them where it can, and their answers are ignored.
    #[serde(rename = "toolcancel")]
    ToolCancel { ids: Vec<String> },
    /// The voice and style saved mid-talk up to `seq` (the page's number for each save) are the
    /// ones in use: `changed`, a fresh connect with them answered (or the talk went on to the text
    /// rung with them); not `changed`, nothing had to change (the user changed it back).
    Restyled { seq: u64, changed: bool },
    /// The missed-action guard sent its nudge for the user turn that just ended (`nudge_maybe`):
    /// the page's "What Nova AI did" marks that turn. No text: the list lives in the page's memory.
    Nudged,
    /// A typed turn that answered `queued` was resolved: `sent` once the setup was answered, or
    /// `dropped` (replaced by a newer one, a hold or goodbye began, the text rung, the end). No text.
    Typed { outcome: &'static str },
    /// Always the last event: `stopped`, `goodbye`, `quiet`, `lost`, `mic`, `speaker`,
    /// `limit`, `refused`, `failed`.
    Ended { reason: &'static str },
}

/// The loudest microphone level while a reply plays, as it came in and after the echo canceller:
/// logged (`nova playback mic peak`) once playback stops, so the echo gate can be tuned from the log.
#[derive(Default)]
pub(crate) struct PlayPeak {
    peak: Option<(f32, f32)>,
}

impl PlayPeak {
    /// One microphone frame's level (raw and cleaned), and whether the speaker plays.
    pub(crate) fn see(&mut self, raw: f32, clean: f32, playing: bool) {
        if playing {
            let p = self.peak.get_or_insert((0.0, 0.0));
            *p = (p.0.max(raw), p.1.max(clean));
        }
    }

    /// Playback stopped (or was cut): the peak of that playback goes to the log.
    pub(crate) fn settle(&mut self, playing: bool) {
        if !playing && let Some((p, c)) = self.peak.take() {
            tracing::info!(area = "nova", level = round2(p), clean = round2(c), "nova playback mic peak");
        }
    }
}

/// The page's side of a session (shared with the text rung, `nova_text`): the sink, whether
/// the page is gone, the state it shows and the last notice it saw.
pub struct Ui {
    sink: Sink,
    /// The sink failed: the page is gone.
    pub dead: bool,
    pub state: &'static str,
    last_notice: Option<&'static str>,
}

impl Ui {
    pub(super) fn new(sink: Sink) -> Ui {
        Ui { sink, dead: false, state: "resting", last_notice: None }
    }

    pub fn emit(&mut self, e: NovaEvent) {
        if self.dead {
            return;
        }
        if !(self.sink)(e) {
            self.dead = true;
        }
    }

    pub fn set_state(&mut self, s: &'static str) {
        if self.state != s {
            self.state = s;
            self.emit(NovaEvent::State { s });
        }
    }

    pub fn notice(&mut self, kind: &'static str, text: String) {
        self.last_notice = Some(kind);
        self.emit(NovaEvent::Notice { kind, text });
    }

    /// A ladder notice the user saw last is not repeated (the step to `text`, then the end).
    pub fn notice_once(&mut self, kind: &'static str, text: &str) {
        if self.last_notice != Some(kind) {
            self.notice(kind, text.to_string());
        }
    }
}

/// The app's one Nova AI: the running session's stop signal and the ladder (kept for the run, so
/// used-up rungs and refused keys carry over to the next session).
#[derive(Default)]
pub struct Nova {
    pub(super) ladder: Mutex<Ladder>,
    run: Mutex<Option<Running>>,
    next: AtomicU64,
    /// Nova's ids for the page's tool calls, unique for the run.
    pub(super) calls: AtomicU64,
    /// The echo canceller of the last talk, for the next one on the same devices (it knows the
    /// room): the devices' key (never logged) and the canceller.
    echo: Mutex<Option<(String, Echo)>>,
    /// Today's Gemini use (`nova_usage`): counted by the sessions, read by Settings > Nova AI keys and usage.
    pub(super) usage: Mutex<Meter>,
    /// A sample playing beside a talk (Play or Hear it during a talk): the talk is held while it
    /// plays. Locked after `run`, never before it.
    side: Mutex<Option<Side>>,
    /// Nova's window does not have the focus (`set_focus`, from Tauri's window events; never in
    /// sandbox mode): a talk's microphone pauses (`mic_paused`).
    away: std::sync::atomic::AtomicBool,
    /// A running talk's microphone is paused because Nova is not in focus (`sync_away`): the
    /// wake listener may then listen (`busy_for_wake`).
    pub(super) mic_off: std::sync::atomic::AtomicBool,
    /// A Tavily key is saved (set at start-up from the settings file and by the key commands):
    /// web search through Tavily may be offered.
    web_key: std::sync::atomic::AtomicBool,
    /// The running talk's connection asked for Google Search (set beside the session's
    /// `searching`, cleared when the talk ends): a Tavily search then answers `EGROUNDED`.
    pub(super) google_search: std::sync::atomic::AtomicBool,
    /// A talk in this run had a grounded connection Google answered (set at its setup, never
    /// cleared): Settings' Google lane says Google Search is in use (`google_state`, W22).
    pub(super) google_seen: std::sync::atomic::AtomicBool,
    /// What the last Tavily search said of the key, for Settings (`web_state`): 0 unknown, 1 ok,
    /// 2 refused, 3 limit. Memory only; a key change makes it unknown again.
    web_state: std::sync::atomic::AtomicU8,
}

/// A sample beside a talk: its id and stop signal.
struct Side {
    id: u64,
    stop: watch::Sender<bool>,
}

/// What `Nova::claim` hands a new session or sample.
pub(super) struct Claimed {
    pub(super) id: u64,
    pub(super) stop: watch::Receiver<bool>,
    pub(super) results: ResultRx,
    pub(super) restyle: RestyleRx,
    pub(super) hush: HushRx,
    pub(super) hold: watch::Receiver<bool>,
    /// Typed turns for the talk (`nova_text_turn`).
    pub(super) text: TypedRx,
}

struct Running {
    id: u64,
    /// A conversation (a sample may play beside it), not a sample.
    talk: bool,
    /// Held while a sample plays beside it.
    hold: watch::Sender<bool>,
    stop: watch::Sender<bool>,
    /// The page's answers to tool calls (`nova_tool_result`): (Nova's call id, result).
    results: mpsc::UnboundedSender<(String, serde_json::Value)>,
    /// Voices and styles saved while it runs (`nova_restyle`).
    restyle: mpsc::UnboundedSender<(NovaPrefs, u64)>,
    /// Esc while Nova AI speaks (`nova_hush`).
    hush: mpsc::UnboundedSender<Hush>,
    /// Typed turns (`nova_text_turn`), each with the session's answer.
    text: mpsc::UnboundedSender<Typed>,
}

pub(super) fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl Nova {
    /// The app's Nova AI: its usage meter kept in `path` (`nova_usage::FILE` in Nova's data folder).
    pub fn with_usage(path: std::path::PathBuf) -> Nova {
        Nova { usage: Mutex::new(Meter::at(path)), ..Nova::default() }
    }

    /// Nova's window got or lost the focus (the user, 2026-12-08: while Nova is not in focus,
    /// Nova AI's microphone turns off and comes back with the focus). A running talk applies it on
    /// its next frame or tick.
    pub fn set_focus(&self, focused: bool) {
        self.away.store(!focused, Ordering::Relaxed);
    }

    pub(super) fn away(&self) -> bool {
        self.away.load(Ordering::Relaxed)
    }

    /// Whether a Tavily key is saved (and its secret readable).
    pub fn set_web_key(&self, on: bool) {
        self.web_key.store(on, Ordering::Relaxed);
    }

    pub fn web_key(&self) -> bool {
        self.web_key.load(Ordering::Relaxed)
    }

    /// Whether the running talk's connection has Google Search (a Tavily search would be a
    /// second web path in the same turn: `EGROUNDED`).
    pub fn grounded_now(&self) -> bool {
        self.google_search.load(Ordering::Relaxed)
    }

    /// What Nova saw of Google Search in this run, for Settings' Google lane (W22): `on` once a
    /// talk had a grounded connection, `refused` (with the key's label) when the ladder holds a
    /// search refusal for the first usable key of `keys` on a grounded rung, else `unknown`.
    pub fn google_state(&self, keys: &[(String, String)]) -> (&'static str, Option<String>) {
        if self.google_seen.load(Ordering::Relaxed) {
            return ("on", None);
        }
        match lock(&self.ladder).search_refused_first(keys) {
            Some(label) => ("refused", Some(label)),
            None => ("unknown", None),
        }
    }

    /// The key's state as the last search saw it: `ok`, `refused`, `limit` or `unknown`.
    pub fn web_state(&self) -> &'static str {
        match self.web_state.load(Ordering::Relaxed) {
            1 => "ok",
            2 => "refused",
            3 => "limit",
            _ => "unknown",
        }
    }

    /// Notes a search's outcome word for the key's state (other outcomes say nothing of the
    /// key), or `None` for a key change (unknown again).
    pub fn web_note(&self, outcome: Option<&str>) {
        let v = match outcome {
            None => 0,
            Some("ok") => 1,
            Some("refused") => 2,
            Some("limit") => 3,
            Some(_) => return,
        };
        self.web_state.store(v, Ordering::Relaxed);
    }

    /// A web search goes out now (`nova_usage::Meter::web_sent`; under `nova_web::CAPS`' lock).
    pub fn web_sent(&self, now: i64) {
        lock(&self.usage).web_sent(now);
    }

    /// Counts a sent web search's outcome (`nova_usage::Meter::web`) and writes the file
    /// (throttled; call from the async runtime).
    pub fn web_count(self: &Arc<Self>, outcome: &str, now: i64) {
        lock(&self.usage).web(outcome, now);
        self.usage_save();
    }

    /// Today's web searches sent, for the day cap.
    pub fn web_today(&self, now: i64) -> u32 {
        lock(&self.usage).web_today(now).searches
    }

    /// Today's Gemini use, the keys named as Nova's settings list them now (`keys`: id, label).
    pub fn usage_report(&self, keys: &[(String, String)], now: i64) -> Result<nova_usage::Report, String> {
        let mut m = lock(&self.usage);
        let rows = m.today(now, Instant::now())?;
        let mut r = nova_usage::report(&rows, keys, now);
        r.web = m.web_today(now);
        Ok(r)
    }

    /// The meter, for the sessions (and the text rung) to count into.
    pub(crate) fn meter(&self) -> std::sync::MutexGuard<'_, Meter> {
        lock(&self.usage)
    }

    /// Writes the usage file when it changed (at the end of a talk): at once, or once
    /// `SAVE_EVERY` after the last write (one trailing write), on the blocking pool.
    pub(crate) fn usage_save(self: &Arc<Self>) {
        match lock(&self.usage).save_plan(Instant::now()) {
            SavePlan::Nothing => {}
            SavePlan::Now => {
                let me = self.clone();
                tokio::task::spawn_blocking(move || {
                    let mut m = lock(&me.usage);
                    let done = m.save();
                    usage_logged(done.map(|()| true), m.sums());
                });
            }
            SavePlan::Later(wait) => {
                let me = self.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(wait).await;
                    me.usage_save();
                });
            }
        }
    }

    /// Nova is closing: the counts not written yet (a talk going on, to now) are written at once.
    pub fn usage_flush(&self) {
        let mut m = lock(&self.usage);
        let done = m.flush(unix_now(), Instant::now());
        usage_logged(done, m.sums());
    }

    /// Asks the running session (or sample) to end, and a sample playing beside a talk. Answers
    /// for the session only: false when none runs, also when a sample left over from an ended talk
    /// still plays (that one is stopped too), so the page's "stop found no session" clears it.
    pub fn stop(&self) -> bool {
        let run = lock(&self.run);
        let ran = match run.as_ref() {
            Some(r) => {
                let _ = r.stop.send(true);
                true
            }
            None => false,
        };
        if let Some(s) = lock(&self.side).as_ref() {
            let _ = s.stop.send(true);
        }
        ran
    }

    /// A talk or a sample runs (it has the speaker, a talk the microphone).
    pub fn busy(&self) -> bool {
        let run = lock(&self.run);
        run.is_some() || lock(&self.side).is_some()
    }

    /// Whether a said line (`nova_say`) may play now: never beside a talk (unlike Play in
    /// Settings, which holds it) nor over a sample. `busy` covers both: a talk holds the slot.
    pub fn say_ok(&self) -> Result<(), &'static str> {
        if self.busy() { Err("EBUSY") } else { Ok(()) }
    }

    /// What blocks the wake listener: a sample, or a talk whose microphone is on. A talk whose
    /// microphone is paused (Nova is not in focus) does not: "Hey Nova" then brings Nova to the
    /// front, and the talk listens again with the focus (the user, 2026-12-09).
    pub fn busy_for_wake(&self) -> bool {
        let run = lock(&self.run);
        let mic_off = self.away() && self.mic_off.load(Ordering::Relaxed);
        run.as_ref().is_some_and(|r| !(r.talk && mic_off)) || lock(&self.side).is_some()
    }

    /// A conversation runs (a sample then plays beside it, holding it).
    #[cfg(test)]
    pub fn talking(&self) -> bool {
        lock(&self.run).as_ref().is_some_and(|r| r.talk)
    }

    /// Whether the running talk is held (tests).
    #[cfg(test)]
    pub(super) fn held(&self) -> bool {
        lock(&self.run).as_ref().is_some_and(|r| *r.hold.borrow())
    }

    /// A Test that says ok: the key is no longer refused in this run.
    pub fn key_ok(&self, key_id: &str) {
        lock(&self.ladder).key_ok(key_id);
    }

    /// The page's answer to a tool call: handed to the running session, which sends it only
    /// while that call is still pending (a late, cancelled or unknown one is dropped there).
    /// False when no session runs.
    pub fn tool_result(&self, id: String, result: serde_json::Value) -> bool {
        match lock(&self.run).as_ref() {
            Some(r) => r.results.send((id, result)).is_ok(),
            None => false,
        }
    }

    /// The saved voice and style for the running conversation: it reconnects with them after
    /// Nova AI's reply (see the module's Restyle). `seq`: the page's number for this save, sent back
    /// in `Restyled`. False when nothing runs.
    pub fn restyle_as(&self, prefs: NovaPrefs, seq: u64) -> bool {
        match lock(&self.run).as_ref() {
            Some(r) => r.restyle.send((prefs, seq)).is_ok(),
            None => false,
        }
    }

    #[cfg(test)]
    pub(super) fn restyle(&self, prefs: NovaPrefs) -> bool {
        self.restyle_as(prefs, 0)
    }

    /// Esc while Nova AI speaks: her voice stops at once and the rest of that reply is dropped; the
    /// talk goes on. Answers whether there was a voice to cut (false when no session runs, nothing
    /// played, or the session did not answer within a second).
    pub async fn hush(&self) -> bool {
        let (tx, rx) = oneshot::channel();
        let sent = match lock(&self.run).as_ref() {
            Some(r) => r.hush.send(tx).is_ok(),
            None => false,
        };
        sent && matches!(tokio::time::timeout(Duration::from_secs(1), rx).await, Ok(Ok(true)))
    }

    /// A typed turn for the running talk (`text`: already `text_turn_text`). Answers `none` when
    /// no talk runs (a sample is not a talk), else the session's word (`on_text`: `sent`,
    /// `queued` or `busy`), or `busy` when it does not answer within a second (the text rung,
    /// which does not take typed turns). Logs the length and the outcome only, never the text.
    /// A session that answers just after the second may still have sent it: the caller sees `busy`.
    pub async fn text_turn(&self, text: String) -> &'static str {
        let chars = text.chars().count();
        let (tx, rx) = oneshot::channel();
        let sent = match lock(&self.run).as_ref() {
            Some(r) if r.talk => r.text.send((Line::Typed(text), tx)).is_ok(),
            _ => false,
        };
        let outcome = if !sent {
            "none"
        } else {
            match tokio::time::timeout(Duration::from_secs(1), rx).await {
                Ok(Ok(w)) => w,
                // the session ended with it unread
                Ok(Err(_)) => "none",
                Err(_) => "busy",
            }
        };
        tracing::info!(area = "nova", chars, outcome, "nova text turn");
        outcome
    }

    /// Nova's own cue for the running talk (`line`: a sentence of `cue_line`'s table, `names`:
    /// how many window names the page sent). Answers `none` when no talk runs, else the
    /// session's word (`on_cue`: `sent` or `busy`), or `busy` when it does not answer within a
    /// second. Never queued. Logs the counts and the outcome only, never the line or a name.
    pub async fn cue(&self, line: String, names: usize) -> &'static str {
        let chars = line.chars().count();
        let (tx, rx) = oneshot::channel();
        let sent = match lock(&self.run).as_ref() {
            Some(r) if r.talk => r.text.send((Line::Cue(line), tx)).is_ok(),
            _ => false,
        };
        let outcome = if !sent {
            "none"
        } else {
            match tokio::time::timeout(Duration::from_secs(1), rx).await {
                Ok(Ok(w)) => w,
                Ok(Err(_)) => "none",
                Err(_) => "busy",
            }
        };
        tracing::info!(area = "nova", names, chars, outcome, "nova cue");
        outcome
    }

    /// The last talk's echo canceller, when it was on the same devices.
    pub(super) fn echo_take(&self, key: &str) -> Option<Echo> {
        match lock(&self.echo).take() {
            Some((k, e)) if k == key => Some(e),
            _ => None,
        }
    }

    pub(super) fn echo_keep(&self, key: String, echo: Option<Echo>) {
        if let Some(e) = echo {
            *lock(&self.echo) = Some((key, e));
        }
    }

    /// The one slot for a talk or a sample. A sample asked for while a talk runs plays beside it
    /// (the side slot) and holds the talk until it ends; anything else while the slot is taken,
    /// or a second sample beside a talk, is `EBUSY`. A talk asked for while a sample (a Play or a
    /// said line, `nova_say`) has the slot takes it (Task 6 review: a click on NOVA AI or "Hey
    /// Nova AI" is never refused because a line is being said): the sample is stopped and moves
    /// beside the talk, which starts held until the sample has ended.
    pub(super) fn claim(&self, talk: bool) -> Result<Claimed, String> {
        let mut run = lock(&self.run);
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = watch::channel(false);
        let (rtx, rrx) = mpsc::unbounded_channel();
        let (stx, srx) = mpsc::unbounded_channel();
        let (htx, hrx) = mpsc::unbounded_channel();
        let (ttx, trx) = mpsc::unbounded_channel();
        if talk && run.as_ref().is_some_and(|r| !r.talk) {
            let mut side = lock(&self.side);
            if side.is_none()
                && let Some(old) = run.take()
            {
                let _ = old.stop.send(true);
                *side = Some(Side { id: old.id, stop: old.stop });
                tracing::info!(area = "nova", "nova sample stopped for a talk");
            }
        }
        if let Some(r) = run.as_ref() {
            let mut side = lock(&self.side);
            if talk || !r.talk || side.is_some() {
                return Err("EBUSY".into());
            }
            *side = Some(Side { id, stop: tx });
            r.hold.send_replace(true);
            tracing::info!(area = "nova", "nova talk held for a sample");
            // a sample is never held itself
            let (_, hold) = watch::channel(false);
            return Ok(Claimed { id, stop: rx, results: rrx, restyle: srx, hush: hrx, hold, text: trx });
        }
        // a sample still plays that began beside a talk which has ended since: a new talk starts
        // held until it ends; another sample waits its turn
        let held = lock(&self.side).is_some();
        if held && !talk {
            return Err("EBUSY".into());
        }
        let (hold_tx, hold) = watch::channel(held);
        *run = Some(Running { id, talk, hold: hold_tx, stop: tx, results: rtx, restyle: stx, hush: htx, text: ttx });
        Ok(Claimed { id, stop: rx, results: rrx, restyle: srx, hush: hrx, hold, text: trx })
    }

    /// The slot, freed when the guard drops (also when a panic unwinds through it).
    pub(super) fn slot(self: &Arc<Self>, id: u64) -> Slot {
        Slot { nova: self.clone(), id }
    }

    pub(super) fn release(&self, id: u64) {
        let mut run = lock(&self.run);
        if run.as_ref().is_some_and(|r| r.id == id) {
            *run = None;
            return;
        }
        let mut side = lock(&self.side);
        if side.as_ref().is_some_and(|s| s.id == id) {
            *side = None;
            // the sample beside the talk is over: the talk goes on
            if let Some(r) = run.as_ref() {
                r.hold.send_replace(false);
                tracing::info!(area = "nova", "nova talk goes on after the sample");
            }
        }
    }

    /// A warm-up's place (`nova_samples`): channels like a claim's, but the slot stays free, so a
    /// talk or a Play is never refused because of it. The sender stops it.
    pub(super) fn loose(&self) -> (Claimed, watch::Sender<bool>) {
        let (tx, stop) = watch::channel(false);
        let (_rtx, results) = mpsc::unbounded_channel();
        let (_stx, restyle) = mpsc::unbounded_channel();
        let (_htx, hush) = mpsc::unbounded_channel();
        let (_ttx, text) = mpsc::unbounded_channel();
        let (_, hold) = watch::channel(false);
        (Claimed { id: 0, stop, results, restyle, hush, hold, text }, tx)
    }

    /// The rung a sample would use now (`None`: no usable key, or out for today).
    pub fn rung_now(&self, keys: &[(String, String)], now: i64) -> Option<usize> {
        match self.pick(keys, now) {
            Pick::Use { rung, .. } => Some(rung),
            _ => None,
        }
    }

    /// What the ladder would pick now, for Nova AI check (`nova_check::run`).
    pub fn pick_now(&self, keys: &[(String, String)], now: i64) -> Pick {
        self.pick(keys, now)
    }

    /// The planner's key (`nova_plan`): the key the ladder picks now, when its text rung is not
    /// used up for today. `ENOKEY` with no usable key, `EOUT` when the text rung is used up.
    pub fn text_key(&self, keys: &[(String, String)], now: i64) -> Result<String, &'static str> {
        match self.pick(keys, now) {
            Pick::Use { key_id, .. } if lock(&self.ladder).text_free(&key_id, now) => Ok(key_id),
            Pick::Use { .. } | Pick::OutForToday => Err("EOUT"),
            Pick::NoKeys => Err("ENOKEY"),
        }
    }

    /// Counts one planner call on a key, as the text rung counts its calls: an answer or a quota
    /// refusal is one request on the text model (an answer's tokens too, a quota refusal a limit
    /// hit); a failure goes to the ladder as the text rung's (a quota uses it up for the Pacific
    /// day, a refused key is refused for the run). The meter is saved as at a talk's end.
    pub fn text_counted(self: &Arc<Self>, key: &str, fail: Option<Fail>, tokens: Option<u64>, now: i64) {
        let model = nova_ladder::text_model();
        {
            let mut m = self.meter();
            if matches!(fail, None | Some(Fail::Quota)) {
                m.request(key, model, now);
            }
            if let Some(n) = tokens {
                m.tokens(key, model, n, now);
            }
            if fail == Some(Fail::Quota) {
                m.hit(key, model, now);
            }
        }
        if let Some(f) = fail {
            tracing::warn!(area = "nova", rung = nova_ladder::TEXT_RUNG, fail = ?f, "nova plan failure");
            lock(&self.ladder).record(key, nova_ladder::TEXT_RUNG, f, now);
        }
        self.usage_save();
    }

    /// Stops a sample (Play or Hear it pressed again): the one beside a talk, or the one in the
    /// slot. Never a talk. Answers whether one was playing.
    pub fn stop_sample(&self) -> bool {
        let run = lock(&self.run);
        let mut did = false;
        if let Some(r) = run.as_ref()
            && !r.talk
        {
            let _ = r.stop.send(true);
            did = true;
        }
        if let Some(s) = lock(&self.side).as_ref() {
            let _ = s.stop.send(true);
            did = true;
        }
        did
    }

    pub(super) fn pick(&self, keys: &[(String, String)], now: i64) -> Pick {
        let mut l = lock(&self.ladder);
        l.set_keys(keys);
        l.pick(keys, now)
    }
}

/// A tool call the page runs: Gemini's id and name (for the answer) and when it went out.
pub(super) struct Pending {
    pub(super) call_id: String,
    pub(super) name: String,
    pub(super) at: Instant,
}

/// Frees the session slot by id when dropped, so a panic never leaves Nova AI busy for the run.
pub(super) struct Slot {
    nova: Arc<Nova>,
    id: u64,
}

impl Drop for Slot {
    fn drop(&mut self) {
        self.nova.release(self.id);
    }
}
