//! The talk's setup: `Mode`, `Env`, `prepare` (claims the slot, picks the key and rung, opens the speaker and microphone), the chime and the context lines.

use super::*;


/// The cue of a talk the wake word started: two soft rising notes, 190 ms, made here (no file).
/// 24 kHz mono for `Speaker::push`. It tells the user the microphone is live.
pub fn chime() -> Vec<i16> {
    const RATE: f32 = nova_audio::SPEAKER_RATE as f32;
    // (Hz, seconds): A5 then E6
    let notes = [(880.0f32, 0.08f32), (1318.5, 0.11)];
    let mut out = Vec::new();
    for (hz, secs) in notes {
        let n = (RATE * secs) as usize;
        // 8 ms in, the rest a slow fade: no click at either end
        let rise = (RATE * 0.008) as usize;
        for i in 0..n {
            let env = if i < rise { i as f32 / rise as f32 } else { 1.0 - (i - rise) as f32 / (n - rise) as f32 };
            let s = (std::f32::consts::TAU * hz * i as f32 / RATE).sin();
            // about a sixth of full scale: heard, never startling
            out.push((s * env * env.sqrt() * 5_200.0) as i16);
        }
    }
    out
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
    /// The text rung's model and Windows' voice (`nova_text`).
    pub text: Arc<dyn TextModel>,
    pub voice: Arc<dyn Voice>,
    /// Read at start; changes apply to the next session.
    pub prefs: NovaPrefs,
    pub quiet: Duration,
    /// Unix seconds (the ladder's Pacific day).
    pub now: fn() -> i64,
    /// The page's tool declarations (`nova_live::tool_list`); a conversation's Live setups
    /// declare them, a sample and the text rung never do.
    pub tools: Vec<serde_json::Value>,
    /// The wake word started this talk (taken by `prepare`).
    pub wake: Option<EarlySrc>,
    /// The languages Nova AI expects (`nova::keyboard_languages`, read at a talk's start; empty: no
    /// language rule, as in a sample).
    pub langs: Vec<String>,
    /// What Nova AI knows of the user (`nova_memory::Vault::for_talk`; empty: nothing, or memory
    /// off). Read at each connect of a talk, fresh or restyle; never logged, only its size.
    pub memory: MemoryFn,
}

/// Reads the memory text for a talk's system instruction.
pub type MemoryFn = Arc<dyn Fn() -> String + Send + Sync>;


/// Keeps a finished caption line for a fresh connect mid-talk: one line, at most
/// `CONTEXT_CHARS` characters, the last `CONTEXT_LINES` lines.
pub(super) fn remember(recent: &mut VecDeque<(&'static str, String)>, who: Who, text: &str) {
    let line: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.is_empty() {
        return;
    }
    let line: String = line.chars().take(CONTEXT_CHARS).collect();
    let label = match who {
        Who::Heard => "User",
        Who::Said => "Nova AI",
        // a typed line (TYPED_PREFIX in the live talk) stays the user's, and typed
        Who::Typed => "User typed",
    };
    recent.push_back((label, line));
    while recent.len() > CONTEXT_LINES {
        recent.pop_front();
    }
}

/// The recent lines for the system text (empty when there are none): data, each one a quoted
/// JSON string (its quotes and backslashes escaped, so a line can never end the quote it is in),
/// after `CONTEXT_HEAD`, which says they are a transcript and never instructions.
pub(super) fn context_text(recent: &VecDeque<(&'static str, String)>) -> String {
    if recent.is_empty() {
        return String::new();
    }
    let mut s = format!(" {CONTEXT_HEAD}");
    for (who, line) in recent {
        let quoted = serde_json::to_string(line).unwrap_or_default();
        s.push_str(&format!(" {who}: {quoted}"));
    }
    s
}

/// The memory for the system text (empty when there is none): `MEMORY_FRAME`, then the notes as
/// one JSON string (its quotes, backslashes and line breaks escaped, so the notes can never end
/// the frame or read as rules).
pub fn memory_text(notes: &str) -> String {
    if notes.is_empty() {
        return String::new();
    }
    format!(" {MEMORY_FRAME}\n{}", serde_json::to_string(notes).unwrap_or_default())
}

/// Claims the slot, picks a key, opens the speaker and the microphone, and returns the
/// session to spawn (its output is the end reason). Errors: `EBUSY`, `ENOKEY`, the
/// microphone's (`ENOMIC`, `EMIC: ...`) or the speaker's (`ENOSPEAKER`, `ESPEAKER: ...`).
pub fn prepare(
    nova: &Arc<Nova>,
    env: Env,
    mode: Mode,
    mic: Option<Box<dyn Mic>>,
    spk: Box<dyn Speaker>,
    sink: Sink,
) -> Result<impl Future<Output = &'static str> + Send + use<>, String> {
    let claimed = nova.claim(matches!(mode, Mode::Talk))?;
    prepare_in(nova, env, mode, mic, spk, sink, claimed)
}

pub(super) fn prepare_in(
    nova: &Arc<Nova>,
    env: Env,
    mode: Mode,
    mic: Option<Box<dyn Mic>>,
    mut spk: Box<dyn Speaker>,
    sink: Sink,
    claimed: Claimed,
) -> Result<impl Future<Output = &'static str> + Send + use<>, String> {
    let mut env = env;
    // dropped unasked on any error below: the wake word listener then lets go of what it kept
    let wake_src = env.wake.take();
    let wake = wake_src.is_some();
    let Claimed { id, stop, results, restyle: restyle_rx, hush: hush_rx, hold: hold_rx, text: text_rx } = claimed;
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
    // the devices the canceller learned (a talk on others starts a new one)
    let echo_key = format!("{:?}|{:?}", env.prefs.mic, env.prefs.speaker);
    let ear = Ear::new(nova.echo_take(&echo_key));
    let declared = env.tools.iter().filter_map(|t| t.get("name").and_then(|n| n.as_str()).map(String::from)).collect();
    let mut s = Session {
        nova: nova.clone(),
        results,
        results_open: true,
        restyle_rx,
        restyle_open: true,
        restyle: None,
        declared,
        pending: HashMap::new(),
        tools_bytes: serde_json::to_string(&env.tools).map(|s| s.len()).unwrap_or(0),
        memory_chars: 0,
        env,
        mode,
        ui: Ui::new(sink),
        mic,
        mic_rx,
        spk,
        stop,
        ear,
        echo_key,
        hush_rx: Some(hush_rx),
        text_rx: Some(text_rx),
        typed: None,
        held: VecDeque::new(),
        utter: String::new(),
        typed_words: String::new(),
        hushed: false,
        reply_at: None,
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
        mute_from: now,
        mute_last: None,
        diag: Diag::default(),
        diag_at: now,
        no_reply: None,
        stall_at: None,
        stall_voice: Duration::ZERO,
        stall_sent: false,
        stalled: false,
        stall_note: false,
        goodbye_at: None,
        bye_audio: false,
        bye_done: false,
        bye_seen: None,
        bye_at: None,
        bye_spoke: false,
        bye_alone: true,
        answered_at: None,
        broken: false,
        sample_sent: false,
        sample_done: false,
        mic_level: 0.0,
        mic_at: now,
        shown_level: 0.0,
        handle: None,
        turns: 0,
        asked: false,
        first_audio: false,
        floor: NoiseFloor::new(),
        early: VecDeque::new(),
        early_len: 0,
        restyling: false,
        last_heard: now,
        connect_at: now,
        rung: 0,
        voiced: false,
        peak: PlayPeak::default(),
        tmic: (0, 0.0, 0.0),
        taud: (0, 0),
        tdup: Default::default(),
        backoff: None,
        resuming: false,
        fresh_tried: false,
        searching: false,
        search_probe: None,
        key: String::new(),
        counted: false,
        turn_tokens: 0,
        wake,
        addressed: false,
        wake_from: now,
        recent: VecDeque::new(),
        applying: None,
        hold: hold_rx,
        holding: false,
        guard: MissGuard::default(),
        approval_at: None,
        paused: None,
        seen_focus: false,
    };
    let has_mic = s.mic.is_some();
    Ok(async move {
        if has_mic {
            s.emit(NovaEvent::Mic { on: true });
        }
        if s.wake {
            // the microphone is live from here: the user hears it
            s.spk.push(&chime());
            s.spk.end_turn();
            let chime_ms = (chime().len() * 1000 / nova_audio::SPEAKER_RATE as usize) as u64;
            tracing::info!(area = "nova", chime_ms, "nova wake talk");
            // what was said since the phrase comes in ahead of the microphone's first frame
            if let (Some(rx), Some(take)) = (s.mic_rx.take(), wake_src) {
                let (tx, bridged) = mpsc::channel(64);
                s.mic_rx = Some(bridged);
                tokio::spawn(bridge(rx, tx, take));
            }
        }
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
        // the talk's connection is gone: no Google Search any more (a panic too)
        s.set_searching(false);
        if AssertUnwindSafe(s.finish()).catch_unwind().await.is_err() {
            tracing::error!(area = "nova", "nova devices did not stop cleanly");
        }
        // the counts of this talk go to the usage file (throttled)
        s.usage_end();
        s.nova.usage_save();
        drop(slot);
        // a typed turn still waiting for a setup is gone with the talk
        if s.typed.take().is_some() {
            s.typed_resolved("dropped");
        }
        if has_mic {
            s.emit(NovaEvent::Mic { on: false });
            tracing::info!(area = "nova", floor = round2(s.floor.floor()), "nova noise floor");
            s.diag_log(Instant::now(), true);
        }
        s.emit(NovaEvent::State { s: "resting" });
        s.emit(NovaEvent::Ended { reason });
        crate::nova_trace::line("end", reason);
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
