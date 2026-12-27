//! nova-check: a go/no-go probe of the Gemini Live API for Nova AI, Nova's voice assistant.
//!
//! Runs a few short Live sessions (speak Hebrew, speak English, hear a WAV, call a tool),
//! saves each spoken reply as a WAV in `out/` and appends a report to `out/report.txt`.
//! The API key comes only from `GEMINI_API_KEY`; it is never printed or written anywhere.

use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use futures_util::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::{self, Message};

const DEFAULT_MODEL: &str = "gemini-3.8-live";
const ENDPOINT: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
/// Input audio: 16 kHz mono 16-bit PCM, sent in 40 ms chunks.
const IN_RATE: u32 = 16_000;
const CHUNK_MS: u32 = 40;
/// Output audio is 24 kHz unless the server's mimeType says otherwise.
const OUT_RATE: u32 = 24_000;
const PROJECTS: [&str; 3] = ["nova", "dagi", "Prism"];
const SYSTEM_PROMPT: &str = "You are Nova AI, the voice assistant inside Nova, a desktop terminal. \
Answer briefly, in one or two spoken sentences, in the language the user speaks or asks for. \
When the user asks about their projects, call list_projects.";

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const SETUP_TIMEOUT: Duration = Duration::from_secs(20);
const REPLY_TIMEOUT: Duration = Duration::from_secs(60);
/// After a turn ends without the answer we wait for, give the server this long to go on.
const GRACE: Duration = Duration::from_secs(15);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Check {
    SayHe,
    SayEn,
    Hear,
    Tool,
}

impl Check {
    fn name(self) -> &'static str {
        match self {
            Check::SayHe => "say-he",
            Check::SayEn => "say-en",
            Check::Hear => "hear",
            Check::Tool => "tool",
        }
    }

    fn prompt(self) -> Option<&'static str> {
        match self {
            Check::SayHe => Some("Say good morning to me in Hebrew, one sentence."),
            Check::SayEn => Some("Say good morning to me in English, one sentence."),
            Check::Tool => Some("Which projects do I have?"),
            Check::Hear => None,
        }
    }
}

#[derive(Debug, PartialEq)]
struct Args {
    checks: Vec<Check>,
    all: bool,
    /// `models`: list the Live models the key can use instead of running checks.
    list_models: bool,
    model: String,
    wav: Option<PathBuf>,
    /// `--record <dir>`: every server frame of each check goes to `<dir>/<check>.jsonl` (audio after the first chunk cut).
    record: Option<PathBuf>,
}

const USAGE: &str =
    "usage: nova-check <say-he|say-en|hear|tool|all|models> [--model <name>] [--wav <path>]
  The API key is read from the GEMINI_API_KEY environment variable only.
  models   list the Live models (bidiGenerateContent) this key can use
  --model  Live model to test (default gemini-3.8-live)
  --wav    a short WAV of you speaking (any rate, mono or stereo); needed by 'hear'
  --record write every server frame to <dir>/<check>.jsonl (test fixtures; never use with 'hear')";

fn parse_args(args: &[String]) -> Result<Args, String> {
    let mut check: Option<String> = None;
    let mut model = DEFAULT_MODEL.to_string();
    let mut wav = None;
    let mut record = None;
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--model" => model = it.next().ok_or("--model needs a value")?.clone(),
            "--wav" => wav = Some(PathBuf::from(it.next().ok_or("--wav needs a path")?)),
            "--record" => record = Some(PathBuf::from(it.next().ok_or("--record needs a folder")?)),
            "-h" | "--help" => return Err(String::new()),
            s if s.starts_with("--") => return Err(format!("unknown option {s}")),
            s => {
                if check.is_some() {
                    return Err(format!("unexpected argument {s}"));
                }
                check = Some(s.to_string());
            }
        }
    }
    let check = check.ok_or("name a check")?;
    let (checks, all) = match check.as_str() {
        "say-he" => (vec![Check::SayHe], false),
        "say-en" => (vec![Check::SayEn], false),
        "hear" => (vec![Check::Hear], false),
        "tool" => (vec![Check::Tool], false),
        "all" => (
            vec![Check::SayHe, Check::SayEn, Check::Hear, Check::Tool],
            true,
        ),
        "models" => (vec![], false),
        other => return Err(format!("unknown check {other}")),
    };
    if checks == [Check::Hear] && wav.is_none() {
        return Err("'hear' needs --wav <path>".into());
    }
    if model.trim().is_empty() {
        return Err("--model is empty".into());
    }
    let list_models = checks.is_empty();
    Ok(Args {
        checks,
        all,
        list_models,
        model,
        wav,
        record,
    })
}

// ---------------------------------------------------------------------------------------------
// Pure helpers (unit tested)

/// Hides the API key: every `key=<value>` (any case) and every literal copy of the key.
fn redact(text: &str, key: &str) -> String {
    let mut s = text.to_string();
    if !key.is_empty() {
        s = s.replace(key, "<redacted>");
    }
    let lower = s.to_ascii_lowercase();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while let Some(off) = lower[i..].find("key=") {
        let start = i + off + "key=".len();
        out.push_str(&s[i..start]);
        let rest = &s[start..];
        let end = rest
            .find(|c: char| {
                c == '&' || c == '"' || c == '\'' || c.is_whitespace() || c == ')' || c == '>'
            })
            .unwrap_or(rest.len());
        if rest[..end] != *"<redacted" && !rest[..end].is_empty() {
            out.push_str("<redacted>");
            i = start + end;
        } else {
            i = start;
        }
    }
    out.push_str(&s[i..]);
    out
}

/// Mixes interleaved samples (-1.0..1.0) down to mono and resamples to 16 kHz 16-bit.
/// Downsampling averages each output window (a crude low-pass); upsampling interpolates.
fn to_mono_16k(interleaved: &[f32], channels: u16, rate: u32) -> Vec<i16> {
    let ch = channels.max(1) as usize;
    let mono: Vec<f32> = interleaved
        .chunks(ch)
        .filter(|f| f.len() == ch)
        .map(|f| f.iter().sum::<f32>() / ch as f32)
        .collect();
    if mono.is_empty() || rate == 0 {
        return Vec::new();
    }
    let ratio = rate as f64 / IN_RATE as f64;
    let out_len = ((mono.len() as f64) / ratio).round() as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let v = if ratio > 1.0 {
            let a = ((i as f64) * ratio) as usize;
            let b = (((i + 1) as f64) * ratio).ceil().min(mono.len() as f64) as usize;
            let w = &mono[a.min(mono.len() - 1)..b.max(a + 1).min(mono.len())];
            w.iter().sum::<f32>() / w.len() as f32
        } else {
            let pos = i as f64 * ratio;
            let a = (pos.floor() as usize).min(mono.len() - 1);
            let b = (a + 1).min(mono.len() - 1);
            let frac = (pos - a as f64) as f32;
            mono[a] + (mono[b] - mono[a]) * frac
        };
        out.push(f32_to_i16(v));
    }
    out
}

fn f32_to_i16(v: f32) -> i16 {
    (v.clamp(-1.0, 1.0) * i16::MAX as f32).round() as i16
}

/// Little-endian bytes of 16-bit PCM, as the Live API wants them.
fn pcm_bytes(samples: &[i16]) -> Vec<u8> {
    samples.iter().flat_map(|s| s.to_le_bytes()).collect()
}

/// Samples in one input chunk (40 ms at 16 kHz = 640).
fn chunk_samples() -> usize {
    (IN_RATE * CHUNK_MS / 1000) as usize
}

/// The rate in a mimeType like `audio/pcm;rate=24000`, else 24 kHz.
fn rate_from_mime(mime: &str) -> u32 {
    mime.split(';')
        .filter_map(|p| p.trim().strip_prefix("rate="))
        .find_map(|r| r.trim().parse().ok())
        .unwrap_or(OUT_RATE)
}

fn safe_file_part(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// `YYYY-MM-DD HH:MM:SS` UTC from unix seconds (days-from-civil, inverted).
fn utc_stamp(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!(
        "{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02}",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

fn has_hebrew(s: &str) -> bool {
    s.chars().any(|c| ('\u{05D0}'..='\u{05EA}').contains(&c))
}

// ---------------------------------------------------------------------------------------------
// WAV in and out

fn read_wav_16k(path: &Path) -> Result<Vec<i16>, String> {
    let mut reader =
        hound::WavReader::open(path).map_err(|e| format!("cannot read the WAV: {e}"))?;
    let spec = reader.spec();
    let samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .collect::<Result<_, _>>()
            .map_err(|e| format!("cannot read the WAV samples: {e}"))?,
        hound::SampleFormat::Int => {
            let scale = (1i64 << (spec.bits_per_sample.clamp(1, 32) - 1)) as f32;
            reader
                .samples::<i32>()
                .map(|s| s.map(|v| v as f32 / scale))
                .collect::<Result<_, _>>()
                .map_err(|e| format!("cannot read the WAV samples: {e}"))?
        }
    };
    let out = to_mono_16k(&samples, spec.channels, spec.sample_rate);
    if out.is_empty() {
        return Err("the WAV has no audio".into());
    }
    Ok(out)
}

fn write_wav(path: &Path, pcm: &[i16], rate: u32) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut w = hound::WavWriter::create(path, spec)
        .map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    for s in pcm {
        w.write_sample(*s)
            .map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    }
    w.finalize()
        .map_err(|e| format!("cannot write {}: {e}", path.display()))
}

// ---------------------------------------------------------------------------------------------
// The `models` listing

const MODELS_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";

/// `(name, displayName)` of every model in one page of `models.list` that supports
/// `bidiGenerateContent`, the Live API.
fn live_models(page: &Value) -> Vec<(String, String)> {
    page.get("models")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|m| {
            m.get("supportedGenerationMethods")
                .and_then(Value::as_array)
                .is_some_and(|a| a.iter().any(|x| x.as_str() == Some("bidiGenerateContent")))
        })
        .map(|m| {
            let s = |k: &str| m.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            (s("name"), s("displayName"))
        })
        .collect()
}

/// Percent-encodes everything but unreserved characters (for the page token).
fn url_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Every Live model the key can use, following `nextPageToken`. Errors are not yet redacted.
fn fetch_live_models(key: &str) -> Result<Vec<(String, String)>, String> {
    let agent: ureq::Agent = ureq::config::Config::builder()
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                // Windows' own certificate store, as the app's update check does.
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        )
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(30)))
        .build()
        .new_agent();
    let mut found = Vec::new();
    let mut token: Option<String> = None;
    for _ in 0..50 {
        let mut url = format!("{MODELS_URL}?key={key}&pageSize=1000");
        if let Some(t) = &token {
            url.push_str("&pageToken=");
            url.push_str(&url_encode(t));
        }
        let mut resp = agent
            .get(&url)
            .call()
            .map_err(|e| format!("request failed: {e}"))?;
        let status = resp.status();
        let body = resp
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("cannot read the reply: {e}"))?;
        if !status.is_success() {
            return Err(format!("HTTP {status} {}", body.trim()));
        }
        let page: Value =
            serde_json::from_str(&body).map_err(|e| format!("the reply is not JSON: {e}"))?;
        found.extend(live_models(&page));
        token = page
            .get("nextPageToken")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
            .map(String::from);
        if token.is_none() {
            return Ok(found);
        }
    }
    Err("more than 50 pages of models; stopped".into())
}

fn run_models(key: &str, out_dir: &Path) -> i32 {
    println!("listing the Live models this key can use ...");
    let k = key.to_string();
    let result = std::thread::spawn(move || fetch_live_models(&k))
        .join()
        .unwrap_or_else(|_| Err("the request thread crashed".into()));
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut report = String::new();
    let _ = writeln!(report, "==== nova-check models {} UTC ====", utc_stamp(now));
    let code = match result {
        Ok(list) if list.is_empty() => {
            let _ = writeln!(report, "no model with bidiGenerateContent (Live) found");
            1
        }
        Ok(list) => {
            let _ = writeln!(report, "Live models (bidiGenerateContent): {}", list.len());
            for (name, display) in &list {
                let id = name.strip_prefix("models/").unwrap_or(name);
                let _ = writeln!(report, "  {id}  ({display})");
            }
            0
        }
        Err(e) => {
            let _ = writeln!(report, "error: {e}");
            1
        }
    };
    let _ = writeln!(report);
    let report = redact(&report, key);
    print!("{report}");
    append_report(out_dir, &report);
    code
}

fn append_report(out_dir: &Path, text: &str) {
    let path = out_dir.join("report.txt");
    let written = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .and_then(|mut f| f.write_all(text.as_bytes()));
    match written {
        Ok(()) => println!("report appended to {}", path.display()),
        Err(e) => eprintln!("cannot write {}: {e}", path.display()),
    }
}

// ---------------------------------------------------------------------------------------------
// One check = one Live session

#[derive(Default)]
struct CheckResult {
    check: &'static str,
    model: String,
    pass: bool,
    skipped: Option<String>,
    fail_reasons: Vec<String>,
    setup_ms: Option<u128>,
    /// First audio relative to the end of the input, in ms (negative: before the input ended).
    first_audio_ms: Option<i128>,
    audio_samples: usize,
    audio_rate: u32,
    wav_path: Option<PathBuf>,
    input_transcript: String,
    output_transcript: String,
    model_text: String,
    tool_calls: Vec<String>,
    /// Audio arrived after the tool response was sent (the spoken answer).
    audio_after_tool: bool,
    errors: Vec<String>,
    notes: Vec<String>,
}

enum Frame {
    Json(Value),
    Closed(String),
    Skip,
}

/// The open fixture file of `--record`, and whether an audio chunk was already kept whole.
static REC: std::sync::Mutex<Option<(std::fs::File, bool)>> = std::sync::Mutex::new(None);

fn rec_line(v: &Value) {
    let mut g = REC.lock().unwrap();
    if let Some((f, kept)) = g.as_mut() {
        let mut v = v.clone();
        cut_audio(&mut v, kept);
        let _ = writeln!(f, "{v}");
    }
}

/// Keeps the first `inlineData.data` whole and replaces every later one by its length.
fn cut_audio(v: &mut Value, kept: &mut bool) {
    match v {
        Value::Object(m) => {
            if let Some(Value::String(d)) = m.get("data")
                && m.contains_key("mimeType")
            {
                if *kept {
                    let n = d.len();
                    m.insert("data".into(), Value::String(format!("<pcm {n} base64 chars>")));
                } else {
                    *kept = true;
                }
                return;
            }
            for (_, x) in m.iter_mut() {
                cut_audio(x, kept);
            }
        }
        Value::Array(a) => a.iter_mut().for_each(|x| cut_audio(x, kept)),
        _ => {}
    }
}

fn frame_of(msg: Message) -> Frame {
    match &msg {
        Message::Text(t) => {
            if let Ok(v) = serde_json::from_str::<Value>(t.as_str()) {
                rec_line(&v)
            }
        }
        Message::Binary(b) => {
            if let Ok(v) = serde_json::from_slice::<Value>(b) {
                rec_line(&json!({ "binary": v }))
            }
        }
        Message::Close(Some(f)) => {
            rec_line(&json!({ "close": { "code": u16::from(f.code), "reason": f.reason.as_str() } }))
        }
        Message::Close(None) => rec_line(&json!({ "close": null })),
        _ => {}
    }
    match msg {
        Message::Text(t) => match serde_json::from_str(t.as_str()) {
            Ok(v) => Frame::Json(v),
            Err(_) => Frame::Skip,
        },
        // The Live API sends its JSON in binary frames too.
        Message::Binary(b) => match serde_json::from_slice(&b) {
            Ok(v) => Frame::Json(v),
            Err(_) => Frame::Skip,
        },
        Message::Close(Some(f)) => {
            Frame::Closed(format!("code {}: {}", u16::from(f.code), f.reason.as_str()))
        }
        Message::Close(None) => Frame::Closed("no reason given".into()),
        _ => Frame::Skip,
    }
}

fn connect_error(e: tungstenite::Error) -> String {
    match e {
        tungstenite::Error::Http(resp) => {
            let body = resp
                .body()
                .as_ref()
                .map(|b| String::from_utf8_lossy(&b[..]).into_owned())
                .unwrap_or_default();
            rec_line(&json!({ "http": { "status": resp.status().as_u16(), "body": body.trim() } }));
            format!("HTTP {} {}", resp.status(), body.trim())
        }
        other => other.to_string(),
    }
}

fn setup_message(model: &str) -> Value {
    json!({
        "setup": {
            "model": format!("models/{model}"),
            "generationConfig": { "responseModalities": ["AUDIO"] },
            "systemInstruction": { "parts": [{ "text": SYSTEM_PROMPT }] },
            "inputAudioTranscription": {},
            "outputAudioTranscription": {},
            "tools": [{
                "functionDeclarations": [{
                    "name": "list_projects",
                    "description": "Lists the user's projects (the folders under their code root)."
                }]
            }]
        }
    })
}

async fn run_check(
    check: Check,
    model: &str,
    key: &str,
    wav_pcm: Option<&[i16]>,
    out_dir: &Path,
) -> CheckResult {
    let mut r = CheckResult {
        check: check.name(),
        model: model.to_string(),
        audio_rate: OUT_RATE,
        ..Default::default()
    };
    let mut pcm: Vec<i16> = Vec::new();
    session(check, model, key, wav_pcm, &mut r, &mut pcm).await;
    for e in r.errors.iter_mut().chain(r.notes.iter_mut()) {
        *e = redact(e, key);
    }

    r.audio_samples = pcm.len();
    if !pcm.is_empty() {
        let path = out_dir.join(format!("{}-{}.wav", check.name(), safe_file_part(model)));
        match write_wav(&path, &pcm, r.audio_rate) {
            Ok(()) => r.wav_path = Some(path),
            Err(e) => r.errors.push(e),
        }
    }

    // Verdict.
    let mut why = Vec::new();
    if !r.errors.is_empty() {
        why.push("the server or the connection reported an error".to_string());
    }
    if pcm.is_empty() {
        why.push("no audio reply".to_string());
    }
    match check {
        Check::SayHe => {
            if r.output_transcript.trim().is_empty() {
                why.push("no output transcription".into());
            } else if !has_hebrew(&r.output_transcript) {
                why.push("no Hebrew letters in the output transcription".into());
            }
        }
        Check::SayEn => {
            if r.output_transcript.trim().is_empty() {
                why.push("no output transcription".into());
            }
        }
        Check::Hear => {
            if r.input_transcript.trim().is_empty() {
                why.push("no input transcription".into());
            }
        }
        Check::Tool => {
            if !r.tool_calls.iter().any(|c| c.starts_with("list_projects(")) {
                why.push("list_projects was not called".into());
            } else if !r.audio_after_tool {
                why.push("no spoken answer after the tool response".into());
            }
        }
    }
    r.pass = why.is_empty();
    r.fail_reasons = why;
    r
}

/// Runs the session, filling `r` and `pcm`. Problems go into `r.errors` (redacted by the caller).
async fn session(
    check: Check,
    model: &str,
    key: &str,
    wav_pcm: Option<&[i16]>,
    r: &mut CheckResult,
    pcm: &mut Vec<i16>,
) {
    let url = format!("{ENDPOINT}?key={key}");
    let t_connect = Instant::now();
    let ws = match tokio::time::timeout(
        CONNECT_TIMEOUT,
        tokio_tungstenite::connect_async(url.as_str()),
    )
    .await
    {
        Err(_) => return r.errors.push("could not connect within 20 s".into()),
        Ok(Err(e)) => {
            return r
                .errors
                .push(format!("connect failed: {}", connect_error(e)));
        }
        Ok(Ok((ws, _))) => ws,
    };
    drop(url);
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(m).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });
    let send = |tx: &mpsc::UnboundedSender<Message>, v: Value| {
        let _ = tx.send(Message::text(v.to_string()));
    };

    // Setup.
    send(&tx, setup_message(model));
    let setup_deadline = Instant::now() + SETUP_TIMEOUT;
    loop {
        let left = setup_deadline.saturating_duration_since(Instant::now());
        let msg = match tokio::time::timeout(left, stream.next()).await {
            Err(_) => return r.errors.push("no setupComplete within 20 s".into()),
            Ok(None) => return r.errors.push("the connection closed during setup".into()),
            Ok(Some(Err(e))) => {
                return r.errors.push(format!("connection error during setup: {e}"));
            }
            Ok(Some(Ok(m))) => m,
        };
        match frame_of(msg) {
            Frame::Closed(why) => {
                return r
                    .errors
                    .push(format!("server closed the connection during setup: {why}"));
            }
            Frame::Json(v) if v.get("setupComplete").is_some() => break,
            Frame::Json(v) => r
                .notes
                .push(format!("before setupComplete: {}", short(&v.to_string()))),
            Frame::Skip => {}
        }
    }
    r.setup_ms = Some(t_connect.elapsed().as_millis());
    println!(
        "  setup complete after {} ms",
        t_connect.elapsed().as_millis()
    );

    // Input.
    let (end_tx, mut end_rx) = oneshot::channel::<Instant>();
    let mut input_end: Option<Instant> = None;
    let mut deadline = Instant::now() + REPLY_TIMEOUT;
    match (check.prompt(), wav_pcm) {
        (Some(text), _) => {
            send(&tx, json!({ "realtimeInput": { "text": text } }));
            input_end = Some(Instant::now());
            drop(end_tx);
        }
        (None, Some(audio)) => {
            let mut audio = audio.to_vec();
            // Half a second of silence so the server hears the end of speech.
            audio.extend(std::iter::repeat_n(0i16, IN_RATE as usize / 2));
            deadline += Duration::from_millis((audio.len() as u64 * 1000) / IN_RATE as u64);
            let tx2 = tx.clone();
            tokio::spawn(async move {
                let mut tick = tokio::time::interval(Duration::from_millis(CHUNK_MS as u64));
                for chunk in audio.chunks(chunk_samples()) {
                    tick.tick().await;
                    let data = B64.encode(pcm_bytes(chunk));
                    let m = json!({ "realtimeInput": { "audio": { "data": data, "mimeType": "audio/pcm;rate=16000" } } });
                    if tx2.send(Message::text(m.to_string())).is_err() {
                        return;
                    }
                }
                let _ = tx2.send(Message::text(
                    json!({ "realtimeInput": { "audioStreamEnd": true } }).to_string(),
                ));
                let _ = end_tx.send(Instant::now());
            });
        }
        (None, None) => return r.errors.push("no audio to send".into()),
    }

    // Replies.
    let mut first_audio: Option<Instant> = None;
    let mut tool_answered = false;
    let mut audio_after_tool = false;
    loop {
        if input_end.is_none()
            && let Ok(t) = end_rx.try_recv()
        {
            input_end = Some(t);
        }
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            r.errors
                .push("timed out waiting for the end of the reply (turnComplete)".into());
            break;
        }
        let msg = match tokio::time::timeout(left, stream.next()).await {
            Err(_) => continue,
            Ok(None) => {
                r.errors
                    .push("the connection closed before the reply ended".into());
                break;
            }
            Ok(Some(Err(e))) => {
                r.errors.push(format!("connection error: {e}"));
                break;
            }
            Ok(Some(Ok(m))) => m,
        };
        let v = match frame_of(msg) {
            Frame::Closed(why) => {
                r.errors
                    .push(format!("server closed the connection: {why}"));
                break;
            }
            Frame::Skip => continue,
            Frame::Json(v) => v,
        };
        if let Some(err) = v.get("error") {
            r.errors.push(format!("server error: {err}"));
        }
        if let Some(ga) = v.get("goAway") {
            r.notes.push(format!("goAway: {ga}"));
        }
        if v.get("toolCallCancellation").is_some() {
            r.notes.push("the server cancelled a tool call".into());
        }
        if let Some(tc) = v.get("toolCall") {
            let mut responses = Vec::new();
            for fc in tc
                .get("functionCalls")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                let name = fc
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("?")
                    .to_string();
                let args = fc.get("args").map(|a| a.to_string()).unwrap_or_default();
                let args = if args == "{}" { String::new() } else { args };
                println!("  tool call: {name}({args})");
                r.tool_calls.push(format!("{name}({args})"));
                let response = if name == "list_projects" {
                    json!({ "projects": PROJECTS })
                } else {
                    json!({ "error": format!("unknown function {name}") })
                };
                let mut fr = json!({ "name": name, "response": response });
                if let Some(id) = fc.get("id") {
                    fr["id"] = id.clone();
                }
                responses.push(fr);
            }
            send(
                &tx,
                json!({ "toolResponse": { "functionResponses": responses } }),
            );
            tool_answered = true;
        }
        let Some(sc) = v.get("serverContent") else {
            continue;
        };
        for part in sc
            .pointer("/modelTurn/parts")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if let Some(data) = part.pointer("/inlineData/data").and_then(Value::as_str) {
                let mime = part
                    .pointer("/inlineData/mimeType")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                match B64.decode(data) {
                    Ok(bytes) => {
                        first_audio.get_or_insert_with(Instant::now);
                        if tool_answered {
                            audio_after_tool = true;
                        }
                        r.audio_rate = rate_from_mime(mime);
                        pcm.extend(
                            bytes
                                .as_chunks::<2>()
                                .0
                                .iter()
                                .map(|b| i16::from_le_bytes(*b)),
                        );
                    }
                    Err(e) => r
                        .errors
                        .push(format!("bad audio data from the server: {e}")),
                }
            }
            if let Some(t) = part.get("text").and_then(Value::as_str) {
                r.model_text.push_str(t);
            }
        }
        if let Some(t) = sc
            .pointer("/inputTranscription/text")
            .and_then(Value::as_str)
        {
            r.input_transcript.push_str(t);
        }
        if let Some(t) = sc
            .pointer("/outputTranscription/text")
            .and_then(Value::as_str)
        {
            r.output_transcript.push_str(t);
        }
        if sc.get("interrupted").and_then(Value::as_bool) == Some(true) {
            r.notes
                .push("the server marked the turn interrupted".into());
        }
        if sc.get("turnComplete").and_then(Value::as_bool) == Some(true) {
            // The tool check needs the spoken answer that follows the tool response.
            if check == Check::Tool && !(tool_answered && audio_after_tool) {
                r.notes
                    .push("a turn ended before the spoken answer to the tool call; waiting".into());
                deadline = deadline.min(Instant::now() + GRACE);
                continue;
            }
            break;
        }
    }

    r.audio_after_tool = audio_after_tool;
    if input_end.is_none() {
        input_end = end_rx.try_recv().ok();
    }
    if let (Some(fa), Some(end)) = (first_audio, input_end) {
        r.first_audio_ms = Some(if fa >= end {
            fa.duration_since(end).as_millis() as i128
        } else {
            -(end.duration_since(fa).as_millis() as i128)
        });
    }

    drop(tx);
    let _ = tokio::time::timeout(Duration::from_secs(3), writer).await;
}

fn short(s: &str) -> String {
    if s.chars().count() > 300 {
        s.chars().take(300).collect::<String>() + "..."
    } else {
        s.to_string()
    }
}

// ---------------------------------------------------------------------------------------------
// Report

fn describe(r: &CheckResult) -> String {
    let mut s = String::new();
    if let Some(why) = &r.skipped {
        let _ = writeln!(s, "[{}] SKIPPED  model {}: {why}", r.check, r.model);
        return s;
    }
    let none = |t: &str| {
        if t.trim().is_empty() {
            "(none)".to_string()
        } else {
            t.trim().to_string()
        }
    };
    let _ = writeln!(
        s,
        "[{}] {}  model {}",
        r.check,
        if r.pass { "PASS" } else { "FAIL" },
        r.model
    );
    for why in &r.fail_reasons {
        let _ = writeln!(s, "  fail: {why}");
    }
    match r.setup_ms {
        Some(ms) => {
            let _ = writeln!(s, "  connect + setup: {ms} ms");
        }
        None => {
            let _ = writeln!(s, "  connect + setup: did not complete");
        }
    }
    let ttfa = match r.first_audio_ms {
        Some(ms) if ms >= 0 => format!("{ms} ms after the input ended"),
        Some(ms) => format!("{} ms before the input ended", -ms),
        None => "(no audio)".into(),
    };
    let _ = writeln!(s, "  time to first audio: {ttfa}");
    let secs = r.audio_samples as f64 / r.audio_rate.max(1) as f64;
    let wav = r
        .wav_path
        .as_ref()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| "(none)".into());
    let _ = writeln!(
        s,
        "  audio reply: {secs:.1} s at {} Hz, saved to {wav}",
        r.audio_rate
    );
    let _ = writeln!(s, "  input transcript: {}", none(&r.input_transcript));
    let _ = writeln!(s, "  output transcript: {}", none(&r.output_transcript));
    if !r.model_text.trim().is_empty() {
        let _ = writeln!(s, "  model text: {}", short(r.model_text.trim()));
    }
    let calls = if r.tool_calls.is_empty() {
        "(none)".to_string()
    } else {
        r.tool_calls.join(", ")
    };
    let _ = writeln!(s, "  tool call: {calls}");
    if r.errors.is_empty() {
        let _ = writeln!(s, "  errors: (none)");
    }
    for e in &r.errors {
        let _ = writeln!(s, "  error: {e}");
    }
    for n in &r.notes {
        let _ = writeln!(s, "  note: {n}");
    }
    s
}

#[tokio::main]
async fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let args = match parse_args(&argv) {
        Ok(a) => a,
        Err(e) => {
            if !e.is_empty() {
                eprintln!("{e}");
            }
            eprintln!("{USAGE}");
            std::process::exit(2);
        }
    };
    let key = std::env::var("GEMINI_API_KEY")
        .unwrap_or_default()
        .trim()
        .to_string();
    if key.is_empty() {
        eprintln!("GEMINI_API_KEY is not set. Set it in this shell first, for example:");
        eprintln!("  $env:GEMINI_API_KEY='<your key>'");
        std::process::exit(2);
    }

    let out_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("out");
    if let Err(e) = std::fs::create_dir_all(&out_dir) {
        eprintln!("cannot create {}: {e}", out_dir.display());
        std::process::exit(2);
    }

    if args.list_models {
        std::process::exit(run_models(&key, &out_dir));
    }

    let wav_pcm = match &args.wav {
        Some(p) => match read_wav_16k(p) {
            Ok(pcm) => {
                println!(
                    "WAV: {:.1} s of audio after resampling to 16 kHz mono",
                    pcm.len() as f64 / IN_RATE as f64
                );
                Some(pcm)
            }
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(2);
            }
        },
        None => None,
    };

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut report = String::new();
    let _ = writeln!(report, "==== nova-check run {} UTC ====", utc_stamp(now));
    let wav_name = args
        .wav
        .as_ref()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "(none)".into());
    let _ = writeln!(
        report,
        "model: {}  checks: {}  wav: {wav_name}",
        args.model,
        args.checks
            .iter()
            .map(|c| c.name())
            .collect::<Vec<_>>()
            .join(", ")
    );

    let mut results = Vec::new();
    for &check in &args.checks {
        if check == Check::Hear && wav_pcm.is_none() {
            let r = CheckResult {
                check: check.name(),
                model: args.model.clone(),
                skipped: Some("no --wav given".into()),
                ..Default::default()
            };
            print!("{}", describe(&r));
            results.push(r);
            continue;
        }
        println!("[{}] running with model {} ...", check.name(), args.model);
        if let Some(dir) = &args.record {
            if check == Check::Hear {
                eprintln!("--record never records 'hear' (a person's voice)");
                std::process::exit(2);
            }
            let _ = std::fs::create_dir_all(dir);
            let f = std::fs::File::create(dir.join(format!("{}.jsonl", check.name())))
                .expect("cannot create the record file");
            *REC.lock().unwrap() = Some((f, false));
        }
        let r = run_check(check, &args.model, &key, wav_pcm.as_deref(), &out_dir).await;
        let text = describe(&r);
        print!("{text}");
        let _ = std::io::stdout().flush();
        results.push(r);
    }

    for r in &results {
        report.push_str(&describe(r));
    }
    let ran: Vec<_> = results.iter().filter(|r| r.skipped.is_none()).collect();
    let passed = ran.iter().filter(|r| r.pass).count();
    let summary = format!(
        "{passed} of {} checks passed{}",
        ran.len(),
        if args.all && wav_pcm.is_none() {
            " (hear skipped: no --wav)"
        } else {
            ""
        }
    );
    let _ = writeln!(report, "{summary}\n");
    println!("{summary}");

    // The key never reaches the report: redact once more as a last guard.
    append_report(&out_dir, &redact(&report, &key));
    std::process::exit(if passed == ran.len() && !ran.is_empty() {
        0
    } else {
        1
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redact_hides_key_params_and_literal_key() {
        let k = "AIzaSECRET123";
        assert_eq!(
            redact("wss://h/x?key=AIzaSECRET123&alt=1 failed", k),
            "wss://h/x?key=<redacted>&alt=1 failed"
        );
        assert_eq!(redact("API_KEY=abc def", ""), "API_KEY=<redacted> def");
        assert_eq!(
            redact("bad token AIzaSECRET123.", k),
            "bad token <redacted>."
        );
        assert_eq!(
            redact("API key not valid. Please pass a valid API key.", k),
            "API key not valid. Please pass a valid API key."
        );
        assert_eq!(redact("key= empty", ""), "key= empty");
        assert!(!redact("\"url\":\"...?Key=zzz\"", "").contains("zzz"));
    }

    #[test]
    fn resample_48k_stereo_to_16k_mono() {
        // 0.1 s of 48 kHz stereo: left 0.5, right -0.1, so mono 0.2.
        let frames = 4800;
        let mut s = Vec::new();
        for _ in 0..frames {
            s.push(0.5f32);
            s.push(-0.1f32);
        }
        let out = to_mono_16k(&s, 2, 48_000);
        assert_eq!(out.len(), 1600);
        let want = f32_to_i16(0.2);
        assert!(
            out.iter().all(|&v| (v - want).abs() <= 1),
            "{:?}",
            &out[..4]
        );
    }

    #[test]
    fn resample_8k_upsamples_and_16k_passes_through() {
        let ramp: Vec<f32> = (0..80).map(|i| i as f32 / 100.0).collect();
        let up = to_mono_16k(&ramp, 1, 8_000);
        assert_eq!(up.len(), 160);
        assert_eq!(up[0], f32_to_i16(0.0));
        assert_eq!(up[1], f32_to_i16(0.005));
        assert_eq!(up[2], f32_to_i16(0.01));

        let same: Vec<f32> = vec![0.25, -0.5, 1.0, -1.0];
        assert_eq!(
            to_mono_16k(&same, 1, 16_000),
            vec![8192, -16384, 32767, -32767]
        );
        assert!(to_mono_16k(&[], 1, 16_000).is_empty());
    }

    #[test]
    fn wav_round_trip_44k_stereo_24bit() {
        let dir = std::env::temp_dir().join(format!("nova-check-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("in.wav");
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 44_100,
            bits_per_sample: 24,
            sample_format: hound::SampleFormat::Int,
        };
        let mut w = hound::WavWriter::create(&src, spec).unwrap();
        for _ in 0..44_100 {
            w.write_sample(1 << 22).unwrap(); // +0.5
            w.write_sample(0).unwrap();
        }
        w.finalize().unwrap();
        let pcm = read_wav_16k(&src).unwrap();
        assert_eq!(pcm.len(), 16_000);
        assert!(pcm.iter().all(|&v| (v - f32_to_i16(0.25)).abs() <= 1));

        let out = dir.join("out.wav");
        write_wav(&out, &[1, 2, 3], OUT_RATE).unwrap();
        let r = hound::WavReader::open(&out).unwrap();
        assert_eq!(
            (
                r.spec().channels,
                r.spec().sample_rate,
                r.spec().bits_per_sample
            ),
            (1, 24_000, 16)
        );
        drop(r);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn chunks_and_pcm_bytes() {
        assert_eq!(chunk_samples(), 640);
        assert_eq!(pcm_bytes(&[1, -2]), vec![1, 0, 0xFE, 0xFF]);
    }

    #[test]
    fn mime_rate_and_names() {
        assert_eq!(rate_from_mime("audio/pcm;rate=24000"), 24_000);
        assert_eq!(rate_from_mime("audio/pcm; rate=16000"), 16_000);
        assert_eq!(rate_from_mime("audio/pcm"), 24_000);
        assert_eq!(
            safe_file_part("gemini-2.5-flash/x y"),
            "gemini-2.5-flash_x_y"
        );
        assert!(has_hebrew("בוקר טוב"));
        assert!(!has_hebrew("good morning"));
        assert_eq!(utc_stamp(0), "1970-01-01 00:00:00");
        assert_eq!(utc_stamp(1_700_000_000), "2023-11-14 22:13:20");
    }

    #[test]
    fn args() {
        let a = |v: &[&str]| parse_args(&v.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        let all = a(&["all"]).unwrap();
        assert_eq!(all.model, DEFAULT_MODEL);
        assert_eq!(all.checks.len(), 4);
        assert!(all.wav.is_none());
        let t = a(&["tool", "--model", "m2"]).unwrap();
        assert_eq!((t.checks, t.model), (vec![Check::Tool], "m2".to_string()));
        assert!(a(&["hear"]).is_err());
        assert!(a(&["hear", "--wav", "x.wav"]).is_ok());
        assert!(a(&["bogus"]).is_err());
        assert!(a(&[]).is_err());
    }

    #[test]
    fn models_listing() {
        let page = json!({
            "models": [
                { "name": "models/gemini-4-live", "displayName": "Gemini 4 Live",
                  "supportedGenerationMethods": ["bidiGenerateContent", "countTokens"] },
                { "name": "models/gemini-2.5-flash", "displayName": "Gemini 2.5 Flash",
                  "supportedGenerationMethods": ["generateContent"] },
                { "name": "models/no-methods" }
            ],
            "nextPageToken": "abc"
        });
        assert_eq!(
            live_models(&page),
            vec![(
                "models/gemini-4-live".to_string(),
                "Gemini 4 Live".to_string()
            )]
        );
        assert!(live_models(&json!({})).is_empty());
        assert_eq!(url_encode("a+b/c=="), "a%2Bb%2Fc%3D%3D");
        let m = a_models();
        assert!(m.list_models && m.checks.is_empty());
    }

    fn a_models() -> Args {
        parse_args(&["models".to_string()]).unwrap()
    }

    #[test]
    fn setup_shape() {
        let s = setup_message("gemini-3.8-live");
        assert_eq!(s["setup"]["model"], "models/gemini-3.8-live");
        assert_eq!(
            s["setup"]["generationConfig"]["responseModalities"][0],
            "AUDIO"
        );
        assert!(s["setup"]["inputAudioTranscription"].is_object());
        assert!(s["setup"]["outputAudioTranscription"].is_object());
        assert_eq!(
            s["setup"]["tools"][0]["functionDeclarations"][0]["name"],
            "list_projects"
        );
    }
}
