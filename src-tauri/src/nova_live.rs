//! Nova's Gemini Live messages: what Helm sends and how it reads what the server sends.
//! Pure: no sockets, no logging of message contents (they are speech and transcripts).

use base64::Engine;
use serde_json::{json, Value};

pub const LIVE_URL: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

pub struct SetupOpts {
    pub model: String,
    pub voice: String,
    pub system: String,
    pub resume: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub args: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ServerMsg {
    SetupComplete,
    Audio(Vec<i16>),
    Heard(String),
    Said(String),
    Interrupted,
    TurnComplete,
    ToolCalls(Vec<ToolCall>),
    ToolCancel(Vec<String>),
    GoAway { ms: u64 },
    Resumable(String),
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fail {
    Invalid,
    Quota,
    Model,
    Network,
    Other,
}

/// "charon" -> "Charon" (Live voice names start with a capital).
fn voice_name(v: &str) -> String {
    let mut c = v.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

pub fn setup_message(o: &SetupOpts) -> Value {
    let resumption = match &o.resume {
        Some(h) => json!({ "handle": h }),
        None => json!({}),
    };
    json!({
        "setup": {
            "model": format!("models/{}", o.model),
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": { "voiceConfig": { "prebuiltVoiceConfig": { "voiceName": voice_name(&o.voice) } } }
            },
            "systemInstruction": { "parts": [{ "text": o.system }] },
            "inputAudioTranscription": {},
            "outputAudioTranscription": {},
            "sessionResumption": resumption,
            "contextWindowCompression": { "slidingWindow": {} },
            "tools": [{
                "functionDeclarations": [{
                    "name": "end_conversation",
                    "description": "Ends the voice conversation when the user is done talking."
                }]
            }]
        }
    })
}

pub fn audio_message(pcm16k: &[i16]) -> String {
    let mut bytes = Vec::with_capacity(pcm16k.len() * 2);
    for s in pcm16k {
        bytes.extend_from_slice(&s.to_le_bytes());
    }
    json!({ "realtimeInput": { "audio": { "data": B64.encode(bytes), "mimeType": "audio/pcm;rate=16000" } } }).to_string()
}

pub fn text_message(text: &str) -> String {
    json!({ "realtimeInput": { "text": text } }).to_string()
}

pub fn tool_response(id: &str, name: &str, result: Value) -> String {
    json!({ "toolResponse": { "functionResponses": [{ "id": id, "name": name, "response": result }] } }).to_string()
}

fn parse_duration_ms(s: &str) -> u64 {
    let t = s.trim().trim_end_matches('s');
    t.parse::<f64>().map(|x| (x * 1000.0).round() as u64).unwrap_or(0)
}

/// One server frame (text or binary, both JSON) into its messages, in a fixed order.
/// A part whose audio is not valid base64 is skipped; the rest still parses.
pub fn parse_server(frame: &[u8]) -> Result<Vec<ServerMsg>, String> {
    let v: Value = serde_json::from_slice(frame).map_err(|e| format!("not JSON: {e}"))?;
    let mut out = Vec::new();
    if v.get("setupComplete").is_some() {
        out.push(ServerMsg::SetupComplete);
    }
    if let Some(sc) = v.get("serverContent") {
        if sc.get("interrupted").and_then(Value::as_bool) == Some(true) {
            out.push(ServerMsg::Interrupted);
        }
        for p in sc.pointer("/modelTurn/parts").and_then(Value::as_array).into_iter().flatten() {
            if let Some(d) = p.pointer("/inlineData/data").and_then(Value::as_str) {
                match B64.decode(d) {
                    Ok(b) => out.push(ServerMsg::Audio(
                        b.as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c)).collect(),
                    )),
                    Err(_) => out.push(ServerMsg::Other),
                }
            }
        }
        if let Some(t) = sc.pointer("/inputTranscription/text").and_then(Value::as_str) {
            out.push(ServerMsg::Heard(t.to_string()));
        }
        if let Some(t) = sc.pointer("/outputTranscription/text").and_then(Value::as_str) {
            out.push(ServerMsg::Said(t.to_string()));
        }
        if sc.get("turnComplete").and_then(Value::as_bool) == Some(true) {
            out.push(ServerMsg::TurnComplete);
        }
    }
    if let Some(tc) = v.get("toolCall") {
        let calls: Vec<ToolCall> = tc
            .get("functionCalls")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(|c| ToolCall {
                id: c.get("id").and_then(Value::as_str).unwrap_or_default().to_string(),
                name: c.get("name").and_then(Value::as_str).unwrap_or_default().to_string(),
                args: c.get("args").cloned().unwrap_or_else(|| json!({})),
            })
            .collect();
        if !calls.is_empty() {
            out.push(ServerMsg::ToolCalls(calls));
        }
    }
    if let Some(tc) = v.get("toolCallCancellation") {
        let ids = tc
            .get("ids")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|i| i.as_str().map(String::from))
            .collect();
        out.push(ServerMsg::ToolCancel(ids));
    }
    if let Some(g) = v.get("goAway") {
        let ms = g.get("timeLeft").and_then(Value::as_str).map(parse_duration_ms).unwrap_or(0);
        out.push(ServerMsg::GoAway { ms });
    }
    if let Some(u) = v.get("sessionResumptionUpdate") {
        let handle = u.get("newHandle").and_then(Value::as_str);
        if let (Some(true), Some(h)) = (u.get("resumable").and_then(Value::as_bool), handle) {
            out.push(ServerMsg::Resumable(h.to_string()));
        }
    }
    Ok(out)
}

/// What a WebSocket close means. 1007 and 1008 carry the reason text, so look at it first.
/// A model failure is only a 1008 whose reason names the model (`models/... is not found ...`,
/// the recorded close); any other 1008 is `Other`.
pub fn classify_close(code: u16, reason: &str) -> Fail {
    let r = reason.to_lowercase();
    if r.contains("quota") || r.contains("resource_exhausted") || r.contains("rate limit") {
        return Fail::Quota;
    }
    if r.contains("api key") || r.contains("permission_denied") || r.contains("unauthenticated") {
        return Fail::Invalid;
    }
    if code == 1008 && reason.trim_start().starts_with("models/") {
        return Fail::Model;
    }
    match code {
        1006 | 1001 | 1011 | 1012 | 1013 => Fail::Network,
        _ => Fail::Other,
    }
}

/// An HTTP answer's status (and its body, when there is one). A 400 is a bad key only when the
/// body says so (`API_KEY_INVALID`, or it names the API key); any other 400 is `Other`.
pub fn classify_status(status: u16, body: &str) -> Fail {
    match status {
        400 if body.contains("API_KEY_INVALID") || body.to_lowercase().contains("api key") => Fail::Invalid,
        401 | 403 => Fail::Invalid,
        429 => Fail::Quota,
        404 => Fail::Model,
        500..=599 => Fail::Network,
        _ => Fail::Other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAY_HE: &str = include_str!("../tests/fixtures/nova/say-he.jsonl");
    const TOOL: &str = include_str!("../tests/fixtures/nova/tool.jsonl");
    const BAD_KEY: &str = include_str!("../tests/fixtures/nova/bad-key.jsonl");
    const BAD_MODEL: &str = include_str!("../tests/fixtures/nova/bad-model.jsonl");

    fn frames(fx: &str) -> Vec<ServerMsg> {
        let mut all = Vec::new();
        for l in fx.lines().filter(|l| !l.trim().is_empty()) {
            let v: Value = serde_json::from_str(l).unwrap();
            if let Some(b) = v.get("binary") {
                all.extend(parse_server(b.to_string().as_bytes()).unwrap());
            }
        }
        all
    }

    fn close_of(fx: &str) -> (u16, String) {
        let v: Value = serde_json::from_str(fx.lines().next().unwrap()).unwrap();
        (v["close"]["code"].as_u64().unwrap() as u16, v["close"]["reason"].as_str().unwrap().to_string())
    }

    #[test]
    fn setup_has_voice_persona_resume_and_compression() {
        let o = SetupOpts { model: "gemini-4-live".into(), voice: "charon".into(), system: "S".into(), resume: Some("h1".into()) };
        let s = &setup_message(&o)["setup"];
        assert_eq!(s["model"], "models/gemini-4-live");
        assert_eq!(s["generationConfig"]["responseModalities"], json!(["AUDIO"]));
        assert_eq!(s["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"], "Charon");
        assert_eq!(s["systemInstruction"]["parts"][0]["text"], "S");
        assert!(s["inputAudioTranscription"].is_object());
        assert!(s["outputAudioTranscription"].is_object());
        assert_eq!(s["sessionResumption"]["handle"], "h1");
        assert!(s["contextWindowCompression"]["slidingWindow"].is_object());
        let d = s["tools"][0]["functionDeclarations"].as_array().unwrap();
        assert_eq!(d.len(), 1);
        assert_eq!(d[0]["name"], "end_conversation");
        assert!(d[0].get("parameters").is_none());
        let o2 = SetupOpts { resume: None, ..o };
        assert_eq!(setup_message(&o2)["setup"]["sessionResumption"], json!({}));
    }

    #[test]
    fn audio_message_is_base64_pcm16k() {
        let v: Value = serde_json::from_str(&audio_message(&[1, -2, 300])).unwrap();
        let a = &v["realtimeInput"]["audio"];
        assert_eq!(a["mimeType"], "audio/pcm;rate=16000");
        let b = B64.decode(a["data"].as_str().unwrap()).unwrap();
        let s: Vec<i16> = b.as_chunks::<2>().0.iter().map(|c| i16::from_le_bytes(*c)).collect();
        assert_eq!(s, vec![1, -2, 300]);
    }

    #[test]
    fn text_and_tool_response_shapes() {
        let t: Value = serde_json::from_str(&text_message("hi")).unwrap();
        assert_eq!(t["realtimeInput"]["text"], "hi");
        let r: Value = serde_json::from_str(&tool_response("i1", "n", json!({"ok": true}))).unwrap();
        let f = &r["toolResponse"]["functionResponses"][0];
        assert_eq!((f["id"].as_str(), f["name"].as_str(), f["response"]["ok"].as_bool()), (Some("i1"), Some("n"), Some(true)));
    }

    #[test]
    fn parses_recorded_say_he() {
        let m = frames(SAY_HE);
        let sig: Vec<&ServerMsg> = m.iter().filter(|x| !matches!(x, ServerMsg::Other)).collect();
        assert_eq!(sig.first(), Some(&&ServerMsg::SetupComplete));
        assert_eq!(sig.last(), Some(&&ServerMsg::TurnComplete));
        assert!(m.iter().any(|x| matches!(x, ServerMsg::Audio(a) if !a.is_empty())));
        let said: String = m.iter().filter_map(|x| if let ServerMsg::Said(t) = x { Some(t.as_str()) } else { None }).collect();
        assert!(said.chars().any(|c| ('\u{05D0}'..='\u{05EA}').contains(&c)), "no Hebrew in {said:?}");
    }

    #[test]
    fn parses_recorded_tool_call() {
        let m = frames(TOOL);
        let calls = m.iter().find_map(|x| if let ServerMsg::ToolCalls(c) = x { Some(c) } else { None }).unwrap();
        assert_eq!(calls[0].name, "list_projects");
        assert!(!calls[0].id.is_empty());
    }

    #[test]
    fn parses_interrupted_goaway_resumable() {
        let p = |s: &str| parse_server(s.as_bytes()).unwrap();
        assert_eq!(p(r#"{"serverContent":{"interrupted":true}}"#), vec![ServerMsg::Interrupted]);
        assert_eq!(p(r#"{"goAway":{"timeLeft":"50s"}}"#), vec![ServerMsg::GoAway { ms: 50000 }]);
        assert_eq!(p(r#"{"sessionResumptionUpdate":{"resumable":true,"newHandle":"h2"}}"#), vec![ServerMsg::Resumable("h2".into())]);
        assert!(p(r#"{"sessionResumptionUpdate":{"resumable":false,"newHandle":"h3"}}"#).is_empty());
        assert_eq!(p(r#"{"toolCallCancellation":{"ids":["a","b"]}}"#), vec![ServerMsg::ToolCancel(vec!["a".into(), "b".into()])]);
        assert!(parse_server(b"nope").is_err());
    }

    #[test]
    fn one_frame_can_hold_several_messages() {
        let m = parse_server(br#"{"serverContent":{"modelTurn":{"parts":[{"inlineData":{"data":"AQAC","mimeType":"audio/pcm"}}]},"outputTranscription":{"text":"x"},"turnComplete":true}}"#).unwrap();
        assert_eq!(m, vec![ServerMsg::Audio(vec![1]), ServerMsg::Said("x".into()), ServerMsg::TurnComplete]);
    }

    #[test]
    fn classifies_recorded_failures() {
        let (c, r) = close_of(BAD_KEY);
        assert_eq!(classify_close(c, &r), Fail::Invalid);
        let (c, r) = close_of(BAD_MODEL);
        assert_eq!(classify_close(c, &r), Fail::Model);
        assert_eq!(classify_close(1011, "RESOURCE_EXHAUSTED: quota"), Fail::Quota);
        assert_eq!(classify_close(1008, "You exceeded your current quota"), Fail::Quota);
        assert_eq!(classify_close(1006, ""), Fail::Network);
        assert_eq!(classify_status(401, ""), Fail::Invalid);
        assert_eq!(classify_status(403, ""), Fail::Invalid);
        assert_eq!(classify_status(429, ""), Fail::Quota);
        assert_eq!(classify_status(404, ""), Fail::Model);
    }

    #[test]
    fn a_400_is_a_bad_key_only_when_the_body_says_so() {
        // Google's REST answers a bad key with 400 and API_KEY_INVALID; any other 400 is a bad request
        let bad_key = r#"{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}"#;
        assert_eq!(classify_status(400, bad_key), Fail::Invalid);
        assert_eq!(classify_status(400, "API_KEY_INVALID"), Fail::Invalid);
        assert_eq!(classify_status(400, "the api key is wrong"), Fail::Invalid);
        let bad_request = r#"{"error":{"code":400,"message":"Invalid JSON payload received.","status":"INVALID_ARGUMENT"}}"#;
        assert_eq!(classify_status(400, bad_request), Fail::Other);
        assert_eq!(classify_status(400, ""), Fail::Other);
        assert_eq!(classify_status(401, ""), Fail::Invalid);
        assert_eq!(classify_status(503, ""), Fail::Network);
        assert_eq!(classify_status(418, ""), Fail::Other);
    }

    #[test]
    fn model_is_only_a_1008_naming_the_model() {
        // the recorded close: 1008, "models/... is not found"
        let (c, r) = close_of(BAD_MODEL);
        assert_eq!((c, classify_close(c, &r)), (1008, Fail::Model));
        // other 1008s and "not found" / "not supported" elsewhere are not a model failure
        assert_eq!(classify_close(1008, "Requested entity was not found."), Fail::Other);
        assert_eq!(classify_close(1008, "Operation is not supported."), Fail::Other);
        assert_eq!(classify_close(1007, "models/x is not found"), Fail::Other);
        assert_eq!(classify_close(1011, "Internal error: not found"), Fail::Network);
    }
}
