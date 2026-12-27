//! Nova AI's last rung: when every Live model is used up for the day on the key in use, a Gemini
//! text model hears the user's recorded words and Windows' own voice (WinRT
//! `SpeechSynthesizer`) says the reply.
//!
//! The engine (`nova_session`) hands a conversation to `run` when the pick's rung is
//! `Rung::Text`. One turn: microphone frames go through a `BargeGate` and `Utter` (speech
//! starts at level 0.12 for 150 ms, ends after 800 ms below 0.06, or at 15 s; over the
//! session's noise floor both bars rise with it); the words (with the 350 ms before the start
//! was sure, kept in a ring) become a 16 kHz mono WAV, sent with the last 4 exchanges to
//! `generateContent` (`thinking`); the JSON answer's `heard` and `reply` become the `Heard` and
//! `Said` captions and the reply is spoken (`speaking`), then `listening` once playback ends (or
//! the end `goodbye` when the answer's `end` is true). The quiet end, stop, barge-in (flush)
//! and the device rules are the session's. `TextModel` and `Voice` are traits, so tests and
//! sandbox mode use fakes.
//!
//! Logs: states, counts, timings, HTTP statuses and failure kinds only; never what was heard
//! or said, the audio, voice names or the key.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine;
use serde_json::{Value, json};
use tokio::sync::{mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;

use crate::nova::{self, NovaPrefs};
use crate::nova_audio::{self, Ear, Gate, MicEvent, NoiseFloor, Speaker};
use crate::nova_ladder::Ladder;
use crate::nova_link::{self, BoxFut};
use crate::nova_live::{self, Fail};
use crate::nova_session::{self, NovaEvent, Ui};

/// Appended to the session's system instruction on the text rung.
pub const JSON_RULE: &str = "Reply as JSON: \"heard\" is what the user said, word for word, in their language; \"reply\" is your spoken answer in plain sentences without markdown. \"end\" is true only when the user said goodbye or asked to end the talk.";
/// The phase 2 rules' goodbye sentence names the Live tool; this rung has no tools.
const LIVE_GOODBYE: &str = " and call end_conversation.";
/// `Voice::speak`'s error when the text is Hebrew and Windows has no Hebrew voice.
pub const NO_HEBREW: &str = "ENOHEBREW";
/// The notice for it, once per run.
pub const NO_HEBREW_TEXT: &str = "No Hebrew Windows voice is installed. Hebrew answers are shown as text.";

/// Where the models are (`/<model>:generateContent` follows).
const MODELS_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";
/// How long one call to the text model may take.
const ASK_WAIT: Duration = Duration::from_secs(30);
/// Speech starts at this level...
const START_LEVEL: f32 = 0.12;
/// ...held this long.
const START_MS: u32 = 150;
/// It ends after this long below `END_LEVEL`...
const END_MS: u32 = 800;
const END_LEVEL: f32 = 0.06;
/// ...or at this length.
const MAX_MS: u32 = 15_000;
/// The microphone kept from before the start was sure: the 150 ms that made it sure, and 200 ms more.
const RING_MS: u32 = START_MS + 200;
/// Past exchanges sent with the new words.
const HISTORY: usize = 4;
/// The longest synthesized reply read (bytes of WAV).
const WAV_MAX: u64 = 64 << 20;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// The system instruction on the text rung: the persona, the phase 2 rules without the Live
/// tool (the goodbye is the answer's `end`), that Nova AI can only talk here (this rung has no
/// tools), then the JSON rule.
pub fn system_text(p: &NovaPrefs, langs: &[String]) -> String {
    let rules = nova_session::PHASE2_RULES.replace(LIVE_GOODBYE, ".");
    let lang = nova_session::lang_rule(langs);
    let lang = if lang.is_empty() { lang } else { format!(" {lang}") };
    format!(
        "{} {} {}{lang} {} {}",
        nova::persona_prompt(p),
        nova::self_reference(&p.voice),
        rules,
        nova_session::TALK_RULE,
        JSON_RULE
    )
}

// ---- the user's words -----------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UtterState {
    Waiting,
    Speaking,
    Done,
}

/// Finds one utterance in a stream of microphone levels: it starts at `START_LEVEL` or more for
/// `START_MS`, and ends after `END_MS` below `END_LEVEL`, or at `MAX_MS`. Done stays done.
/// Over a noise floor (`NoiseFloor`) both bars rise with it: the start to the floor plus
/// `VOICE_MARGIN`, the end to the floor plus half of it, so background noise is never words.
#[derive(Debug, Default)]
pub struct Utter {
    speaking: bool,
    done: bool,
    loud_ms: u32,
    quiet_ms: u32,
    long_ms: u32,
}

impl Utter {
    pub fn new() -> Self {
        Self::default()
    }

    /// One frame's level, the microphone's noise floor and the frame's length.
    pub fn feed(&mut self, level: f32, floor: f32, dt_ms: u32) -> UtterState {
        if self.done {
            return UtterState::Done;
        }
        let start = START_LEVEL.max(floor + nova_audio::VOICE_MARGIN);
        let end = END_LEVEL.max(floor + nova_audio::VOICE_MARGIN / 2.0);
        if !self.speaking {
            if level >= start {
                self.loud_ms = self.loud_ms.saturating_add(dt_ms);
                if self.loud_ms >= START_MS {
                    self.speaking = true;
                    self.long_ms = self.loud_ms;
                    return UtterState::Speaking;
                }
            } else {
                self.loud_ms = 0;
            }
            return UtterState::Waiting;
        }
        self.long_ms = self.long_ms.saturating_add(dt_ms);
        if level < end {
            self.quiet_ms = self.quiet_ms.saturating_add(dt_ms);
        } else {
            self.quiet_ms = 0;
        }
        if self.quiet_ms >= END_MS || self.long_ms >= MAX_MS {
            self.done = true;
            return UtterState::Done;
        }
        UtterState::Speaking
    }

    /// Speech started for sure (the user barged in over a reply).
    pub fn begin(&mut self) {
        if !self.speaking && !self.done {
            self.speaking = true;
            self.long_ms = START_MS;
            self.quiet_ms = 0;
        }
    }

    /// Started and not done.
    pub fn speaking(&self) -> bool {
        self.speaking && !self.done
    }
}

/// 16-bit PCM mono samples as WAV bytes (the 44-byte header, then the samples).
pub fn wav(pcm: &[i16], rate: u32) -> Vec<u8> {
    let data = (pcm.len() * 2) as u32;
    let mut b = Vec::with_capacity(44 + data as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + data).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    // PCM, mono
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes());
    // block align, bits
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&data.to_le_bytes());
    for s in pcm {
        b.extend_from_slice(&s.to_le_bytes());
    }
    b
}

/// A 16-bit PCM WAV's (rate, channels, interleaved samples): the `fmt ` and `data` chunks,
/// any others skipped. A `data` size of 0 or all ones (a stream) runs to the end.
fn read_wav(b: &[u8]) -> Result<(u32, usize, Vec<i16>), String> {
    let bad = |why: &str| Err(format!("EWAV: {why}"));
    if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return bad("not a WAV");
    }
    let u16_at = |i: usize| u16::from_le_bytes([b[i], b[i + 1]]);
    let u32_at = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
    let mut fmt: Option<(u32, usize)> = None;
    let mut at = 12;
    while at + 8 <= b.len() {
        let size = u32_at(at + 4) as usize;
        let body = at + 8;
        let end = body.saturating_add(size).min(b.len());
        match &b[at..at + 4] {
            b"fmt " => {
                if end - body < 16 {
                    return bad("short fmt");
                }
                let (format, channels, rate, bits) = (u16_at(body), u16_at(body + 2), u32_at(body + 4), u16_at(body + 14));
                if !(format == 1 || format == 0xFFFE) || bits != 16 || channels == 0 || rate == 0 {
                    return bad("not 16-bit PCM");
                }
                fmt = Some((rate, channels as usize));
            }
            b"data" => {
                let Some((rate, channels)) = fmt else { return bad("data before fmt") };
                let end = if size == 0 || size == u32::MAX as usize { b.len() } else { end };
                let pcm = b[body..end].as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c)).collect();
                return Ok((rate, channels, pcm));
            }
            _ => {}
        }
        at = body.saturating_add(size).saturating_add(size & 1);
    }
    bad("no data")
}

/// Mono samples from one rate to another, by straight lines between samples (speech only).
fn resample(x: &[i16], from: u32, to: u32) -> Vec<i16> {
    if from == to || x.is_empty() {
        return x.to_vec();
    }
    let n = (x.len() as u64 * u64::from(to) / u64::from(from)) as usize;
    let step = f64::from(from) / f64::from(to);
    let last = x.len() - 1;
    (0..n)
        .map(|i| {
            let p = i as f64 * step;
            let j = (p as usize).min(last);
            let f = p - j as f64;
            let (a, b) = (f64::from(x[j]), f64::from(x[(j + 1).min(last)]));
            (a + (b - a) * f).round() as i16
        })
        .collect()
}

/// A 16-bit PCM WAV (any rate, any channels) as 24 kHz mono for `Speaker::push`.
pub fn wav_to_24k(bytes: &[u8]) -> Result<Vec<i16>, String> {
    let (rate, channels, pcm) = read_wav(bytes)?;
    let mono: Vec<i16> = if channels == 1 {
        pcm
    } else {
        pcm.chunks_exact(channels)
            .map(|f| (f.iter().map(|&s| i32::from(s)).sum::<i32>() / channels as i32) as i16)
            .collect()
    };
    Ok(resample(&mono, rate, nova_audio::SPEAKER_RATE))
}

// ---- the text model -------------------------------------------------------------------------

/// The `generateContent` body: the system instruction, the last 4 exchanges as text turns, the
/// new words as inline WAV, and a JSON answer `{heard, reply, end}`.
pub fn request_body(system: &str, history: &[(String, String)], wav: &[u8]) -> Value {
    let mut contents: Vec<Value> = Vec::new();
    for (heard, reply) in &history[history.len().saturating_sub(HISTORY)..] {
        contents.push(json!({"role": "user", "parts": [{"text": heard}]}));
        contents.push(json!({"role": "model", "parts": [{"text": reply}]}));
    }
    contents.push(json!({"role": "user", "parts": [{"inlineData": {"mimeType": "audio/wav", "data": B64.encode(wav)}}]}));
    json!({
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": contents,
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "properties": {"heard": {"type": "STRING"}, "reply": {"type": "STRING"}, "end": {"type": "BOOLEAN"}},
                "required": ["heard", "reply", "end"]
            }
        }
    })
}

/// A `generateContent` answer with `heard` and `reply` in it, not the end (sandbox mode and tests).
pub fn answer_body(heard: &str, reply: &str) -> String {
    answer_end(heard, reply, false)
}

/// A `generateContent` answer with `heard`, `reply` and `end` in it (tests).
pub fn answer_end(heard: &str, reply: &str, end: bool) -> String {
    let text = json!({"heard": heard, "reply": reply, "end": end}).to_string();
    json!({"candidates": [{"content": {"role": "model", "parts": [{"text": text}]}}]}).to_string()
}

/// The first candidate's text parts of a `generateContent` answer, joined and read as JSON (a
/// Markdown fence around it is dropped). The error is a reason for the log.
pub fn candidate_json(body: &str) -> Result<Value, String> {
    let v: Value = serde_json::from_str(body).map_err(|_| "the answer is not JSON".to_string())?;
    let parts = v["candidates"][0]["content"]["parts"].as_array().ok_or_else(|| "no candidate text".to_string())?;
    let text: String = parts.iter().filter_map(|p| p["text"].as_str()).collect();
    let t = text.trim();
    let t = t.strip_prefix("```json").or_else(|| t.strip_prefix("```")).unwrap_or(t);
    let t = t.strip_suffix("```").unwrap_or(t).trim();
    serde_json::from_str(t).map_err(|_| "the candidate is not JSON".to_string())
}

/// (heard, reply, end) from a `generateContent` answer: the first candidate's text parts,
/// joined, read as JSON (a Markdown fence around it is dropped; no `end` is false). The error
/// is a reason for the log.
pub fn parse_reply(body: &str) -> Result<(String, String, bool), String> {
    let a = candidate_json(body)?;
    match (a["heard"].as_str(), a["reply"].as_str()) {
        (Some(h), Some(r)) => Ok((h.trim().to_string(), r.trim().to_string(), a["end"].as_bool().unwrap_or(false))),
        _ => Err("no heard and reply".to_string()),
    }
}

/// Calls the text model.
pub trait TextModel: Send + Sync {
    /// One `generateContent` call on `model` with the key's secret: the answer's body on 200,
    /// else the failure (`classify_status`; no answer at all is `Network`).
    fn generate(&self, secret: String, model: &'static str, body: Value) -> BoxFut<Result<String, Fail>>;
}

/// Gemini over HTTPS (`ureq` on the blocking pool), the key only in the `x-goog-api-key` header.
pub struct GeminiText;

impl TextModel for GeminiText {
    fn generate(&self, secret: String, model: &'static str, body: Value) -> BoxFut<Result<String, Fail>> {
        Box::pin(async move { tokio::task::spawn_blocking(move || post(&secret, model, &body)).await.unwrap_or(Err(Fail::Other)) })
    }
}

fn post(secret: &str, model: &str, body: &Value) -> Result<String, Fail> {
    // a key that is not a valid header value is not a key Google would take
    if secret.is_empty() || !secret.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(Fail::Invalid);
    }
    let t0 = std::time::Instant::now();
    let url = format!("{MODELS_URL}/{model}:generateContent");
    let sent = nova::agent_for(ASK_WAIT)
        .post(url.as_str())
        .header("x-goog-api-key", secret)
        .header("content-type", "application/json")
        .send(body.to_string());
    let ms = t0.elapsed().as_millis() as u64;
    let mut resp = match sent {
        Ok(r) => r,
        Err(_) => {
            tracing::warn!(area = "nova", fail = "network", ms, "nova text call failed");
            return Err(Fail::Network);
        }
    };
    let status = resp.status().as_u16();
    if status != 200 {
        // the body tells a bad key (400 API_KEY_INVALID) from a bad request; never logged
        let body = resp.body_mut().read_to_string().unwrap_or_default();
        let fail = nova_live::classify_status(status, &body);
        tracing::warn!(area = "nova", status, fail = ?fail, ms, "nova text call refused");
        return Err(fail);
    }
    tracing::info!(area = "nova", status, ms, "nova text call");
    resp.body_mut().read_to_string().map_err(|_| Fail::Network)
}

/// Sandbox mode's text model (no network): `bad-` and `quota-` secrets fail as on the Live
/// rungs (`Invalid`, `Quota`); anything else hears "Good morning" and answers the sandbox line.
pub struct SandboxText;

impl TextModel for SandboxText {
    fn generate(&self, secret: String, _model: &'static str, _body: Value) -> BoxFut<Result<String, Fail>> {
        let fail = nova_link::SandboxConnect::fail_of(&secret);
        Box::pin(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            match fail {
                Some(f) => Err(f),
                None => Ok(answer_body(nova_link::SANDBOX_HEARD, &nova_link::SANDBOX_SAID.concat())),
            }
        })
    }
}

// ---- Windows' voice -------------------------------------------------------------------------

/// Any Hebrew letter (U+0590 to U+05FF).
pub fn is_hebrew(text: &str) -> bool {
    text.chars().any(|c| ('\u{0590}'..='\u{05FF}').contains(&c))
}

/// A language tag of this language (`he`, `he-IL`; any case).
fn lang_is(tag: &str, lang: &str) -> bool {
    let t = tag.to_ascii_lowercase();
    t == lang || t.strip_prefix(lang).is_some_and(|rest| rest.starts_with('-'))
}

/// Which voice (name, language tag) says a reply: a `he` voice for Hebrew, else the first
/// `en`, else the first.
pub fn pick_voice(voices: &[(String, String)], hebrew: bool) -> Option<usize> {
    if voices.is_empty() {
        return None;
    }
    let find = |lang: &str| voices.iter().position(|(_, t)| lang_is(t, lang));
    hebrew.then(|| find("he")).flatten().or_else(|| find("en")).or(Some(0))
}

/// The voice to use, or `NO_HEBREW` when the text is Hebrew and no installed voice speaks it.
fn choose_voice(voices: &[(String, String)], hebrew: bool) -> Result<usize, String> {
    if hebrew && !voices.iter().any(|(_, t)| lang_is(t, "he")) {
        return Err(NO_HEBREW.into());
    }
    pick_voice(voices, hebrew).ok_or_else(|| "ENOVOICE".to_string())
}

/// Says text in Windows' voice.
pub trait Voice: Send + Sync {
    /// Blocking (the run calls it on the blocking pool): 24 kHz mono, or `NO_HEBREW`.
    fn speak(&self, text: &str, hebrew: bool) -> Result<Vec<i16>, String>;
}

/// Windows' own voice (`speak`).
pub struct WinVoice;

impl Voice for WinVoice {
    fn speak(&self, text: &str, hebrew: bool) -> Result<Vec<i16>, String> {
        speak(text, hebrew)
    }
}

/// Says `text` through WinRT's `SpeechSynthesizer` (`SynthesizeTextToStreamAsync`) in the voice
/// `pick_voice` picks from the installed ones; the WAV it makes is read, down-mixed and
/// resampled to 24 kHz mono. Blocking: COM is started on the calling thread (multithreaded)
/// for the call. Errors carry codes only (`EVOICE: 0x...`, `EWAV: ...`, `NO_HEBREW`).
#[cfg(windows)]
pub fn speak(text: &str, hebrew: bool) -> Result<Vec<i16>, String> {
    use windows::Media::SpeechSynthesis::SpeechSynthesizer;
    use windows::Storage::Streams::DataReader;
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize};
    use windows::core::HSTRING;

    /// Ends this thread's COM start when the call ends.
    struct Com;
    impl Drop for Com {
        fn drop(&mut self) {
            // SAFETY: paired with the successful CoInitializeEx below, on the same thread.
            unsafe { CoUninitialize() }
        }
    }

    // SAFETY: no reserved pointer; a thread already in COM in another mode keeps it (no guard).
    let _com = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok().then_some(Com);
    let fail = |e: windows::core::Error| format!("EVOICE: {:#010x}", e.code().0);
    let all = SpeechSynthesizer::AllVoices().map_err(fail)?;
    let mut infos = Vec::new();
    let mut list = Vec::new();
    for i in 0..all.Size().map_err(fail)? {
        let v = all.GetAt(i).map_err(fail)?;
        list.push((v.DisplayName().map_err(fail)?.to_string(), v.Language().map_err(fail)?.to_string()));
        infos.push(v);
    }
    let pick = choose_voice(&list, hebrew)?;
    let synth = SpeechSynthesizer::new().map_err(fail)?;
    synth.SetVoice(&infos[pick]).map_err(fail)?;
    let stream = synth.SynthesizeTextToStreamAsync(&HSTRING::from(text)).map_err(fail)?.join().map_err(fail)?;
    let size = stream.Size().map_err(fail)?;
    if size > WAV_MAX {
        return Err("EVOICE: too long".into());
    }
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0).map_err(fail)?).map_err(fail)?;
    let got = reader.LoadAsync(size as u32).map_err(fail)?.join().map_err(fail)?;
    let mut bytes = vec![0u8; got as usize];
    reader.ReadBytes(&mut bytes).map_err(fail)?;
    wav_to_24k(&bytes)
}

#[cfg(not(windows))]
pub fn speak(_text: &str, _hebrew: bool) -> Result<Vec<i16>, String> {
    let _ = WAV_MAX;
    Err("EVOICE: Windows only".into())
}

/// Sandbox mode's voice (no WinRT): one English voice; a tone, 60 ms a character.
pub struct SandboxVoice;

impl Voice for SandboxVoice {
    fn speak(&self, text: &str, hebrew: bool) -> Result<Vec<i16>, String> {
        choose_voice(&[("Sandbox Voice".into(), "en-US".into())], hebrew)?;
        let rate = nova_audio::SPEAKER_RATE as usize;
        let n = (text.chars().count() * rate * 60 / 1000).min(rate * 10);
        Ok((0..n).map(|i| ((i as f32 * 0.12).sin() * 9_000.0) as i16).collect())
    }
}

// ---- the run --------------------------------------------------------------------------------

/// What the text rung works with: the engine's own parts, borrowed for the run.
pub struct TextCtx<'a> {
    pub key_id: &'a str,
    pub rung: usize,
    pub model: &'static str,
    /// The key's secret (never logged).
    pub secret: String,
    pub system: String,
    pub ladder: &'a Mutex<Ladder>,
    /// Today's Gemini use: the text rung counts its requests, tokens and quota hits.
    pub usage: &'a Mutex<crate::nova_usage::Meter>,
    pub now: fn() -> i64,
    pub ui: &'a mut Ui,
    pub mic: &'a mut Option<mpsc::Receiver<MicEvent>>,
    pub spk: &'a mut Box<dyn Speaker>,
    pub stop: &'a mut watch::Receiver<bool>,
    pub text: Arc<dyn TextModel>,
    pub voice: Arc<dyn Voice>,
    pub quiet: Duration,
    /// The session's turn count (for its end log).
    pub turns: &'a mut u32,
    /// The session's noise floor (what a voice is; logged at the end).
    pub floor: &'a mut NoiseFloor,
    /// The session's echo canceller and barge gate.
    pub ear: &'a mut Ear,
    /// Esc while Nova AI speaks (`Nova::hush`): her voice stops, the talk goes on.
    pub hush: &'a mut Option<mpsc::UnboundedReceiver<nova_session::Hush>>,
    /// A sample plays beside the talk (`Nova::claim`): while it is true the microphone is not
    /// heard, her voice is cut, and the quiet end waits.
    pub hold: watch::Receiver<bool>,
}

/// How the text rung ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextEnd {
    /// The session's end reason.
    End(&'static str),
    /// The key was refused (the ladder knows): pick again.
    Repick,
}

enum Ev {
    Stop,
    Mic(Option<MicEvent>),
    Hush(Option<nova_session::Hush>),
    Tick,
    Asked(Result<String, Fail>),
    Spoke(Result<Vec<i16>, String>),
}

/// What a voice job says.
enum Say {
    /// A reply (its caption).
    Reply(String),
    /// The `out` notice; the run ends once it played.
    Out,
}

type Asking = Option<(BoxFut<Result<String, Fail>>, Instant)>;
type Saying = Option<(JoinHandle<Result<Vec<i16>, String>>, Say)>;

async fn asked(a: &mut Asking) -> Result<String, Fail> {
    match a {
        Some((f, _)) => f.await,
        None => std::future::pending().await,
    }
}

async fn spoken(s: &mut Saying) -> Result<Vec<i16>, String> {
    match s {
        Some((h, _)) => h.await.unwrap_or_else(|_| Err("EVOICE: the voice job ended".into())),
        None => std::future::pending().await,
    }
}

struct Turns<'a> {
    c: TextCtx<'a>,
    utter: Utter,
    /// The microphone before the start was sure (`RING_MS`).
    ring: VecDeque<i16>,
    /// The words so far.
    words: Vec<i16>,
    /// (heard, reply) of this run, the last `HISTORY`.
    history: Vec<(String, String)>,
    asking: Asking,
    saying: Saying,
    /// The end once the last words played (`limit` after the out notice, `goodbye` after an
    /// answer with `end`).
    ending: Option<&'static str>,
    /// A reply plays; `listening` once it ends.
    draining: bool,
    told_hebrew: bool,
    quiet_from: Instant,
    last_voice: Instant,
    last_play: Instant,
    /// The last answer that heard words (the 10 minute cap).
    last_heard: Instant,
    mic_at: Instant,
    mic_level: f32,
    shown: f32,
    /// The loudest microphone level while a reply plays (logged once it stops).
    peak: nova_session::PlayPeak,
}

/// Talks on the text rung until the session ends (or the key is refused). The caller sent the
/// `text` notice; `run` sends states, levels, captions and notices through `ctx.ui`.
pub async fn run(ctx: TextCtx<'_>) -> TextEnd {
    tracing::info!(area = "nova", rung = ctx.rung, "nova text start");
    let now = Instant::now();
    let mut t = Turns {
        c: ctx,
        utter: Utter::new(),
        ring: VecDeque::new(),
        words: Vec::new(),
        history: Vec::new(),
        asking: None,
        saying: None,
        ending: None,
        draining: false,
        told_hebrew: false,
        quiet_from: now,
        last_voice: now,
        last_play: now,
        last_heard: now,
        mic_at: now,
        mic_level: 0.0,
        shown: 0.0,
        peak: nova_session::PlayPeak::default(),
    };
    t.c.ui.set_state("listening");
    t.pump().await
}

impl Turns<'_> {
    /// Thinking, or saying the last words: the microphone is not heard.
    fn busy(&self) -> bool {
        self.asking.is_some() || self.saying.is_some() || self.ending.is_some()
    }

    async fn pump(&mut self) -> TextEnd {
        let mut tick = tokio::time::interval(nova_session::TICK);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            if self.c.ui.dead {
                return TextEnd::End("stopped");
            }
            let ev = tokio::select! {
                _ = nova_session::stopped(&mut *self.c.stop) => Ev::Stop,
                m = nova_session::mic_next(&mut *self.c.mic) => Ev::Mic(m),
                h = nova_session::hush_next(&mut *self.c.hush) => Ev::Hush(h),
                _ = tick.tick() => Ev::Tick,
                r = asked(&mut self.asking) => Ev::Asked(r),
                r = spoken(&mut self.saying) => Ev::Spoke(r),
            };
            let out = match ev {
                Ev::Stop => Some(TextEnd::End("stopped")),
                // the microphone's thread ended without a word (a fake that played its script)
                Ev::Mic(None) => {
                    *self.c.mic = None;
                    None
                }
                Ev::Mic(Some(MicEvent::Lost)) => {
                    self.c.ui.notice("device", nova_session::MIC_LOST_TEXT.to_string());
                    Some(TextEnd::End("mic"))
                }
                Ev::Mic(Some(MicEvent::Frame(mut f) | MicEvent::Handed(mut f))) => {
                    self.on_frame(&mut f);
                    None
                }
                Ev::Hush(Some(tx)) => {
                    let cut = self.cut();
                    let _ = tx.send(cut);
                    None
                }
                Ev::Hush(None) => {
                    *self.c.hush = None;
                    None
                }
                Ev::Tick => self.on_tick(),
                Ev::Asked(r) => {
                    let started = self.asking.take().map(|a| a.1);
                    self.on_asked(r, started)
                }
                Ev::Spoke(r) => match self.saying.take() {
                    Some((_, say)) => self.on_spoke(r, say),
                    None => None,
                },
            };
            if let Some(e) = out {
                return e;
            }
        }
    }

    /// Keeps the last `RING_MS` of the microphone.
    fn keep(&mut self, f: &[i16]) {
        self.ring.extend(f.iter().copied());
        let cap = (nova_audio::MIC_RATE * RING_MS / 1000) as usize;
        if self.ring.len() > cap {
            let extra = self.ring.len() - cap;
            self.ring.drain(..extra);
        }
    }

    /// A sample plays beside the talk: nothing is heard, her voice is cut (a reply still
    /// coming is cut as it plays), and the quiet spell counts from the end of the hold.
    fn held(&mut self, now: Instant) -> bool {
        if !*self.c.hold.borrow() {
            return false;
        }
        if self.c.spk.playing() {
            self.cut();
        }
        self.quiet_from = now;
        self.last_heard = now;
        true
    }

    /// Esc while Nova AI speaks: her voice stops; the next tick goes on as when a reply
    /// ends (`listening`, or the end after a goodbye).
    fn cut(&mut self) -> bool {
        if !self.c.spk.playing() {
            return false;
        }
        tracing::info!(area = "nova", "nova cut");
        self.peak.settle(false);
        self.c.spk.flush();
        true
    }

    fn on_frame(&mut self, f: &mut [i16]) {
        let now = Instant::now();
        if self.held(now) {
            self.mic_level = 0.0;
            self.mic_at = now;
            return;
        }
        let dt = (f.len() as u64 * 1000 / u64::from(nova_audio::MIC_RATE)) as u32;
        // Nova AI's own voice taken out (once the canceller has the speaker's reference)
        let snd = self.c.ear.clean(f, &**self.c.spk, dt);
        let lv = snd.level;
        self.mic_level = lv;
        self.mic_at = now;
        self.c.floor.feed(lv, dt);
        if self.c.floor.is_voice(lv, nova_session::VOICE_LEVEL) {
            self.last_voice = now;
        }
        let playing = snd.playing;
        self.peak.see(snd.raw, lv, playing);
        if self.busy() {
            return;
        }
        let was = self.utter.speaking();
        if !was {
            self.keep(f);
        }
        match self.c.ear.gate(snd, dt) {
            // Nova AI's own voice from the speakers
            Gate::Hold => return,
            Gate::Barge => {
                nova_session::log_barge(snd.raw, lv, self.c.ear.gate.echo(), self.c.ear.aec());
                self.peak.settle(false);
                self.c.spk.flush();
                self.draining = false;
                self.c.ui.set_state("listening");
                // the user talks over the reply: their words began before the gate was sure
                // (the frame is in the ring)
                if !was {
                    self.utter.begin();
                    self.words = self.ring.drain(..).collect();
                    return;
                }
            }
            Gate::Send => {}
        }
        let st = self.utter.feed(lv, self.c.floor.floor(), dt);
        if was {
            self.words.extend_from_slice(f);
        } else if st != UtterState::Waiting {
            self.words = self.ring.drain(..).collect();
        }
        if st == UtterState::Done {
            self.ask();
        }
    }

    fn on_tick(&mut self) -> Option<TextEnd> {
        let now = Instant::now();
        if self.c.spk.lost() {
            self.c.ui.notice("device", nova_session::SPEAKER_LOST_TEXT.to_string());
            return Some(TextEnd::End("speaker"));
        }
        if self.held(now) {
            return None;
        }
        let playing = self.c.spk.playing();
        if playing {
            self.last_play = now;
        }
        self.peak.settle(playing);
        if self.draining && !playing {
            self.draining = false;
            if let Some(r) = self.ending {
                return Some(TextEnd::End(r));
            }
            self.c.ui.set_state("listening");
        }
        if now - self.mic_at > nova_session::MIC_STALE {
            self.mic_level = 0.0;
            // no frames come: silence, so the words still end
            let dt = nova_session::TICK.as_millis() as u32;
            if !self.busy() && self.utter.speaking() && self.utter.feed(0.0, 0.0, dt) == UtterState::Done {
                self.ask();
            }
        }
        if !self.busy()
            && !playing
            && !self.utter.speaking()
            && (now - self.quiet_from.max(self.last_voice).max(self.last_play) >= self.c.quiet
                || now - self.last_heard >= nova_session::HEARD_CAP)
        {
            return Some(TextEnd::End("quiet"));
        }
        let v = if self.c.ui.state == "speaking" { self.c.spk.level() } else { self.mic_level };
        if (v - self.shown).abs() >= nova_session::LEVEL_STEP || (v == 0.0 && self.shown != 0.0) {
            self.shown = v;
            self.c.ui.emit(NovaEvent::Level { v });
        }
        None
    }

    /// The words are done: to the text model, `thinking`.
    fn ask(&mut self) {
        let words = std::mem::take(&mut self.words);
        self.utter = Utter::new();
        self.ring.clear();
        let ms = words.len() as u64 * 1000 / u64::from(nova_audio::MIC_RATE);
        tracing::info!(area = "nova", ms, "nova text words");
        self.c.ui.set_state("thinking");
        let body = request_body(&self.c.system, &self.history, &wav(&words, nova_audio::MIC_RATE));
        self.asking = Some((self.c.text.generate(self.c.secret.clone(), self.c.model, body), Instant::now()));
    }

    fn say(&mut self, text: String, hebrew: bool, what: Say) {
        let voice = self.c.voice.clone();
        self.saying = Some((tokio::task::spawn_blocking(move || voice.speak(&text, hebrew)), what));
    }

    fn play(&mut self, pcm: &[i16]) {
        self.c.spk.push(pcm);
        self.c.spk.end_turn();
        self.last_play = Instant::now();
        self.draining = true;
        self.c.ui.set_state("speaking");
    }

    fn on_asked(&mut self, r: Result<String, Fail>, started: Option<Instant>) -> Option<TextEnd> {
        let now = Instant::now();
        self.quiet_from = now;
        let ms = started.map_or(0, |s| (now - s).as_millis() as u64);
        let body = match r {
            Ok(b) => b,
            Err(f) => return self.failed(f, ms),
        };
        // a request counts once answered (a quota failure counts in `failed`): its daily cap
        // counts requests Google served or refused for the limit, not ones that never got there
        {
            let mut m = self.c.usage.lock().unwrap_or_else(|p| p.into_inner());
            m.request(self.c.key_id, self.c.model, (self.c.now)());
            if let Some(n) = serde_json::from_str::<Value>(&body).ok().as_ref().and_then(nova_live::usage_tokens) {
                m.tokens(self.c.key_id, self.c.model, n, (self.c.now)());
            }
        }
        let (heard, reply, end) = match parse_reply(&body) {
            Ok(x) => x,
            Err(why) => {
                tracing::warn!(area = "nova", ms, why = why.as_str(), "nova text answer not read");
                self.c.ui.set_state("listening");
                return None;
            }
        };
        tracing::info!(area = "nova", ms, end, "nova text answer");
        // only "stop" (or "enough", "quiet", "די", ...): Nova AI says nothing and waits
        let reply = if !end && nova_session::stop_only(&heard) {
            tracing::info!(area = "nova", "nova stop words");
            String::new()
        } else {
            reply
        };
        if !heard.is_empty() {
            self.last_heard = now;
            self.c.ui.emit(NovaEvent::Heard { text: heard.clone(), done: true });
        }
        // the user said goodbye: the reply plays, then the session ends
        if end {
            self.ending = Some("goodbye");
        }
        if reply.is_empty() {
            if end {
                return Some(TextEnd::End("goodbye"));
            }
            self.c.ui.set_state("listening");
            return None;
        }
        self.history.push((heard, reply.clone()));
        if self.history.len() > HISTORY {
            self.history.remove(0);
        }
        *self.c.turns += 1;
        let hebrew = is_hebrew(&reply);
        self.say(reply.clone(), hebrew, Say::Reply(reply));
        None
    }

    /// A failed call: to the ladder, its notice; `Invalid` picks again, the last rung used up
    /// says `out` aloud and ends `limit`, no answer ends `lost`.
    fn failed(&mut self, f: Fail, ms: u64) -> Option<TextEnd> {
        tracing::warn!(area = "nova", rung = self.c.rung, fail = ?f, ms, "nova failure");
        if f == Fail::Quota {
            let mut m = self.c.usage.lock().unwrap_or_else(|p| p.into_inner());
            m.request(self.c.key_id, self.c.model, (self.c.now)());
            m.hit(self.c.key_id, self.c.model, (self.c.now)());
        }
        let n = self.c.ladder.lock().unwrap_or_else(|p| p.into_inner()).record(self.c.key_id, self.c.rung, f, (self.c.now)());
        let out = n.as_ref().filter(|n| n.kind == "out").map(|n| n.text.clone());
        if let Some(n) = n {
            self.c.ui.notice(n.kind, n.text);
        }
        match f {
            Fail::Invalid => Some(TextEnd::Repick),
            Fail::Quota | Fail::Model => match out {
                Some(text) => {
                    self.ending = Some("limit");
                    self.say(text, false, Say::Out);
                    None
                }
                None => Some(TextEnd::End("limit")),
            },
            Fail::Network => Some(TextEnd::End("lost")),
            Fail::Other => Some(TextEnd::End("failed")),
        }
    }

    fn on_spoke(&mut self, r: Result<Vec<i16>, String>, say: Say) -> Option<TextEnd> {
        self.quiet_from = Instant::now();
        match (say, r) {
            (Say::Out, Ok(pcm)) if !pcm.is_empty() => {
                self.play(&pcm);
                None
            }
            (Say::Out, r) => {
                if let Err(e) = r {
                    tracing::warn!(area = "nova", reason = e.as_str(), "nova voice failed");
                }
                Some(TextEnd::End(self.ending.unwrap_or("limit")))
            }
            (Say::Reply(reply), Ok(pcm)) if !pcm.is_empty() => {
                nova_session::log_latency(self.last_voice);
                self.play(&pcm);
                self.c.ui.emit(NovaEvent::Said { text: reply, done: true });
                None
            }
            (Say::Reply(reply), r) => {
                match r {
                    Err(e) if e == NO_HEBREW => {
                        if !self.told_hebrew {
                            self.told_hebrew = true;
                            self.c.ui.notice("voice", NO_HEBREW_TEXT.to_string());
                        }
                    }
                    Err(e) => tracing::warn!(area = "nova", reason = e.as_str(), "nova voice failed"),
                    Ok(_) => {}
                }
                // captions only
                self.c.ui.emit(NovaEvent::Said { text: reply, done: true });
                if let Some(r) = self.ending {
                    return Some(TextEnd::End(r));
                }
                self.c.ui.set_state("listening");
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utter_starts_and_ends() {
        let mut u = Utter::new();
        // quiet and short sounds: still waiting
        assert_eq!(u.feed(0.05, 0.0, 40), UtterState::Waiting);
        for _ in 0..3 {
            assert_eq!(u.feed(0.2, 0.0, 40), UtterState::Waiting);
        }
        // a dip below 0.12 starts the count again
        assert_eq!(u.feed(0.1, 0.0, 40), UtterState::Waiting);
        for _ in 0..3 {
            assert_eq!(u.feed(0.2, 0.0, 40), UtterState::Waiting);
        }
        // 150 ms at 0.12 or more: speaking
        assert_eq!(u.feed(0.12, 0.0, 40), UtterState::Speaking);
        // 760 ms below 0.06, then a word (0.08 is not below 0.06): the count starts again
        for _ in 0..19 {
            assert_eq!(u.feed(0.03, 0.0, 40), UtterState::Speaking);
        }
        assert_eq!(u.feed(0.08, 0.0, 40), UtterState::Speaking);
        for _ in 0..19 {
            assert_eq!(u.feed(0.03, 0.0, 40), UtterState::Speaking);
        }
        // 800 ms below 0.06: done, and it stays done
        assert_eq!(u.feed(0.0, 0.0, 40), UtterState::Done);
        assert_eq!(u.feed(0.9, 0.0, 40), UtterState::Done);
        // at most 15 s
        let mut u = Utter::new();
        let mut n = 0;
        while u.feed(0.5, 0.0, 40) != UtterState::Done {
            n += 1;
            assert!(n < 1_000);
        }
        assert_eq!((n + 1) * 40, 15_000);
    }

    #[test]
    fn utter_over_a_noise_floor() {
        // a fan at 0.2 (the floor): never words, however long
        let mut u = Utter::new();
        for _ in 0..1_000 {
            assert_eq!(u.feed(0.2, 0.2, 40), UtterState::Waiting);
        }
        // 0.3 is under the bar over that floor (0.32); 0.5 is a voice
        for _ in 0..10 {
            assert_eq!(u.feed(0.3, 0.2, 40), UtterState::Waiting);
        }
        for _ in 0..3 {
            assert_eq!(u.feed(0.5, 0.2, 40), UtterState::Waiting);
        }
        assert_eq!(u.feed(0.5, 0.2, 40), UtterState::Speaking);
        // back to the fan: the words end after 800 ms, not at 15 s
        for _ in 0..19 {
            assert_eq!(u.feed(0.2, 0.2, 40), UtterState::Speaking);
        }
        assert_eq!(u.feed(0.2, 0.2, 40), UtterState::Done);
    }

    fn ex(i: usize) -> (String, String) {
        (format!("q{i}"), format!("a{i}"))
    }

    #[test]
    fn request_body_shape() {
        let history: Vec<(String, String)> = (1..=6).map(ex).collect();
        let w = wav(&[1, -1, 2], 16_000);
        let b = request_body("SYS", &history, &w);
        assert_eq!(b["systemInstruction"]["parts"][0]["text"], "SYS");
        let c = b["contents"].as_array().unwrap();
        // the last 4 exchanges, then the new words
        assert_eq!(c.len(), 9);
        assert_eq!(c[0], json!({"role": "user", "parts": [{"text": "q3"}]}));
        assert_eq!(c[1], json!({"role": "model", "parts": [{"text": "a3"}]}));
        assert_eq!(c[7], json!({"role": "model", "parts": [{"text": "a6"}]}));
        assert_eq!(c[8]["role"], "user");
        let inline = &c[8]["parts"][0]["inlineData"];
        assert_eq!(inline["mimeType"], "audio/wav");
        assert_eq!(B64.decode(inline["data"].as_str().unwrap()).unwrap(), w);
        let g = &b["generationConfig"];
        assert_eq!(g["responseMimeType"], "application/json");
        assert_eq!(g["responseSchema"]["type"], "OBJECT");
        assert_eq!(g["responseSchema"]["properties"]["heard"]["type"], "STRING");
        assert_eq!(g["responseSchema"]["properties"]["reply"]["type"], "STRING");
        assert_eq!(g["responseSchema"]["properties"]["end"]["type"], "BOOLEAN");
        assert_eq!(g["responseSchema"]["required"], json!(["heard", "reply", "end"]));
        // no history: the words alone
        let b = request_body("SYS", &[], &w);
        assert_eq!(b["contents"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn parse_reply_reads_heard_and_reply() {
        let body = answer_body("Good morning", "Morning! Ready when you are.");
        assert_eq!(
            parse_reply(&body),
            Ok(("Good morning".to_string(), "Morning! Ready when you are.".to_string(), false))
        );
        assert_eq!(parse_reply(&answer_end("Bye", "Goodbye!", true)), Ok(("Bye".to_string(), "Goodbye!".to_string(), true)));
        // the JSON in two parts, fenced; no "end" is not the end
        let body = json!({"candidates": [{"content": {"parts": [
            {"text": "```json\n{\"heard\": \"בוקר טוב\", "},
            {"text": "\"reply\": \"בוקר אור\"}\n```"}
        ]}}]})
        .to_string();
        assert_eq!(parse_reply(&body), Ok(("בוקר טוב".to_string(), "בוקר אור".to_string(), false)));
        // without them: an error
        assert!(parse_reply("{}").is_err());
        assert!(parse_reply("not json").is_err());
        let no_reply = json!({"candidates": [{"content": {"parts": [{"text": "{\"heard\": \"hi\"}"}]}}]});
        assert!(parse_reply(&no_reply.to_string()).is_err());
        let not_json = json!({"candidates": [{"content": {"parts": [{"text": "Hello there"}]}}]});
        assert!(parse_reply(&not_json.to_string()).is_err());
    }

    #[test]
    fn hebrew_detection() {
        assert!(is_hebrew("שלום"));
        assert!(is_hebrew("OK, שלום!"));
        assert!(is_hebrew("\u{05D0}"));
        assert!(!is_hebrew("Hello, world"));
        assert!(!is_hebrew("Привет мир"));
        assert!(!is_hebrew(""));
    }

    fn voices(list: &[(&str, &str)]) -> Vec<(String, String)> {
        list.iter().map(|(n, t)| (n.to_string(), t.to_string())).collect()
    }

    #[test]
    fn pick_voice_prefers_language() {
        let v = voices(&[("A", "fr-FR"), ("B", "en-US"), ("C", "he-IL"), ("D", "en-GB")]);
        assert_eq!(pick_voice(&v, true), Some(2));
        assert_eq!(pick_voice(&v, false), Some(1));
        // no Hebrew voice: the first English one; no English one: the first
        let v = voices(&[("A", "fr-FR"), ("B", "EN-us")]);
        assert_eq!(pick_voice(&v, true), Some(1));
        let v = voices(&[("A", "fr-FR"), ("B", "de-DE")]);
        assert_eq!(pick_voice(&v, false), Some(0));
        // "he" alone, and a tag that only starts with the letters is not Hebrew
        let v = voices(&[("A", "hea"), ("B", "he")]);
        assert_eq!(pick_voice(&v, true), Some(1));
        assert_eq!(pick_voice(&[], false), None);
    }

    #[test]
    fn wav_round_trip_and_down_mix() {
        let pcm: Vec<i16> = (0..1_600).map(|i| (i * 7 % 2_000) as i16 - 1_000).collect();
        let w = wav(&pcm, 16_000);
        assert_eq!(w.len(), 44 + 3_200);
        assert_eq!(&w[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(w[4..8].try_into().unwrap()), 36 + 3_200);
        assert_eq!(&w[8..16], b"WAVEfmt ");
        assert_eq!(u32::from_le_bytes(w[24..28].try_into().unwrap()), 16_000);
        assert_eq!(&w[36..40], b"data");
        // 16 kHz to 24 kHz: half as long again
        let out = wav_to_24k(&w).unwrap();
        assert_eq!(out.len(), 2_400);
        // a stereo 24 kHz file with a LIST chunk before the data: down-mixed, the same length
        let mut st = Vec::new();
        st.extend_from_slice(b"RIFF\0\0\0\0WAVE");
        st.extend_from_slice(b"fmt ");
        st.extend_from_slice(&16u32.to_le_bytes());
        for v in [1u16, 2] {
            st.extend_from_slice(&v.to_le_bytes());
        }
        st.extend_from_slice(&24_000u32.to_le_bytes());
        st.extend_from_slice(&96_000u32.to_le_bytes());
        for v in [4u16, 16] {
            st.extend_from_slice(&v.to_le_bytes());
        }
        st.extend_from_slice(b"LIST");
        st.extend_from_slice(&3u32.to_le_bytes());
        st.extend_from_slice(b"abc\0");
        st.extend_from_slice(b"data");
        st.extend_from_slice(&8u32.to_le_bytes());
        for v in [100i16, 300, -200, -400] {
            st.extend_from_slice(&v.to_le_bytes());
        }
        assert_eq!(wav_to_24k(&st).unwrap(), vec![200, -300]);
        // not a WAV, or not 16-bit
        assert!(wav_to_24k(b"nothing").is_err());
        let mut eight = st.clone();
        eight[34] = 8;
        assert!(wav_to_24k(&eight).is_err());
    }

    #[test]
    fn system_text_adds_the_json_rule_and_never_names_the_tool() {
        let p = NovaPrefs::default();
        let s = system_text(&p, &[]);
        assert!(s.starts_with(&nova::persona_prompt(&p)), "{s}");
        assert!(s.ends_with(JSON_RULE), "{s}");
        // the Live rules call end_conversation; this rung has no tools, it answers "end"
        assert!(nova_session::PHASE2_RULES.contains("end_conversation"));
        assert!(!s.contains("end_conversation"), "{s}");
        assert!(s.contains("When the user says goodbye or asks to end the talk, say a short goodbye."), "{s}");
        // "stop" alone only stops her talking
        assert!(s.contains("stop talking: say nothing at all and wait"), "{s}");
        // no tools on this rung: Nova AI says it can only talk, and never names nova_action
        assert!(s.contains(nova_session::TALK_RULE), "{s}");
        assert!(!s.contains("nova_action"), "{s}");
        assert!(JSON_RULE.ends_with(" \"end\" is true only when the user said goodbye or asked to end the talk."), "{JSON_RULE}");
    }
}
