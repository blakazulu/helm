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
    /// The page's tool declarations (`tool_list`), sent after `end_conversation`.
    pub tools: Vec<Value>,
}

/// The most bytes the page's tool declarations may take (the catalog goes into every setup).
pub const TOOLS_MAX_BYTES: usize = 32 * 1024;
/// The most tools the page may declare.
pub const TOOLS_MAX: usize = 32;

/// Helm's own tool names: only these go into the log (`nova tool`); any other is `other`.
pub const TOOL_NAMES: &[&str] = &[
    "helm_action",
    "list_projects",
    "recent_sessions",
    "open_claude",
    "open_terminal",
    "resume_claude",
    "send_to_claude",
    "claude_status",
    "search_files",
    "search_in_files",
    "open_file",
    "project_status",
    "move_items",
    "copy_items",
    "rename_item",
    "new_folder",
    "delete_items",
    "file_view",
    "nova_settings",
    "nova_usage",
    "list_windows",
    "close_panel",
    "see_helm",
    "use_helm",
    "helm_tool",
    "ship",
    "scripts",
    "media",
];

/// A tool's name for the log: Helm's fixed word, never what the model or the page sent.
pub fn tool_word(name: &str) -> &'static str {
    TOOL_NAMES.iter().find(|n| **n == name).copied().unwrap_or("other")
}

fn tool_name_ok(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// `nova_start`'s tools: the checked list, or none when the check refuses it, so Nova still starts
/// and only talks (the system text then says so). One log line with the refusal's fixed reason.
pub fn tools_or_talk(v: Value) -> Vec<Value> {
    tool_list(v).unwrap_or_else(|e| {
        tracing::warn!(area = "nova", reason = %e, "nova tools refused, talking only");
        Vec::new()
    })
}

/// The page's tool list (`nova_start`), checked: an array of objects, each with a name (letters,
/// digits and `_`, never `end_conversation`, never twice), an optional string description and an
/// optional object `parameters`; nothing else is kept. At most `TOOLS_MAX` of them in at most
/// `TOOLS_MAX_BYTES`. `null` is no tools.
pub fn tool_list(v: Value) -> Result<Vec<Value>, String> {
    let list = match v {
        Value::Null => return Ok(Vec::new()),
        Value::Array(a) => a,
        _ => return Err("EINVAL: the tools are not a list".into()),
    };
    if list.len() > TOOLS_MAX {
        return Err("EINVAL: too many tools".into());
    }
    let mut out = Vec::with_capacity(list.len());
    let mut seen = std::collections::HashSet::new();
    for t in list {
        let Some(o) = t.as_object() else { return Err("EINVAL: a tool is not an object".into()) };
        let name = o.get("name").and_then(Value::as_str).unwrap_or_default();
        if !tool_name_ok(name) || name == "end_conversation" || !seen.insert(name.to_string()) {
            return Err("EINVAL: a tool has no usable name".into());
        }
        let mut d = serde_json::Map::new();
        d.insert("name".into(), json!(name));
        match o.get("description") {
            None | Some(Value::Null) => {}
            Some(Value::String(s)) => {
                d.insert("description".into(), json!(s));
            }
            Some(_) => return Err("EINVAL: a tool's description is not text".into()),
        }
        match o.get("parameters") {
            None | Some(Value::Null) => {}
            Some(p @ Value::Object(_)) => {
                d.insert("parameters".into(), p.clone());
            }
            Some(_) => return Err("EINVAL: a tool's parameters are not an object".into()),
        }
        out.push(Value::Object(d));
    }
    if serde_json::to_string(&out).map(|s| s.len()).unwrap_or(usize::MAX) > TOOLS_MAX_BYTES {
        return Err("EINVAL: the tools are too long".into());
    }
    Ok(out)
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
    /// The tokens Gemini counted for a reply (`usageMetadata.totalTokenCount`; it comes with the
    /// turn's end, one count per reply, not a running total).
    Usage(u64),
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
    let mut decls = vec![json!({
        "name": "end_conversation",
        "description": "Ends this talk. Only when the user says goodbye, says they are done talking, or asks you to stop listening; never because a task or an action is done (a talk the wake phrase started also as its rule says)."
    })];
    decls.extend(o.tools.iter().cloned());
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
            "tools": [{ "functionDeclarations": decls }]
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
    if let Some(n) = usage_tokens(&v) {
        out.push(ServerMsg::Usage(n));
    }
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

/// The tokens of a message's `usageMetadata` (Live frames and `generateContent` answers share the
/// field): `totalTokenCount`, else prompt plus response; `None` without one or at 0.
pub fn usage_tokens(v: &Value) -> Option<u64> {
    let u = v.get("usageMetadata")?;
    let n = |k: &str| u.get(k).and_then(Value::as_u64);
    let total = n("totalTokenCount").unwrap_or_else(|| n("promptTokenCount").unwrap_or(0) + n("responseTokenCount").unwrap_or(0));
    (total > 0).then_some(total)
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
        let o = SetupOpts { model: "gemini-4-live".into(), voice: "charon".into(), system: "S".into(), resume: Some("h1".into()), tools: vec![] };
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
    fn setup_lists_the_page_tools_after_end_conversation() {
        let tools = tool_list(json!([
            { "name": "helm_action", "description": "Runs one of Helm's actions.", "parameters": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } },
            { "name": "list_projects", "description": "Names the projects." }
        ]))
        .unwrap();
        let o = SetupOpts { model: "m".into(), voice: "puck".into(), system: "S".into(), resume: None, tools };
        let d = setup_message(&o)["setup"]["tools"][0]["functionDeclarations"].as_array().unwrap().clone();
        let names: Vec<&str> = d.iter().map(|x| x["name"].as_str().unwrap()).collect();
        assert_eq!(names, vec!["end_conversation", "helm_action", "list_projects"]);
        assert_eq!(d[1]["parameters"]["required"], json!(["id"]));
        assert!(d[2].get("parameters").is_none());
    }

    #[test]
    fn the_tool_list_is_checked() {
        assert_eq!(tool_list(Value::Null), Ok(vec![]));
        assert_eq!(tool_list(json!([])), Ok(vec![]));
        // only name, description and parameters are kept
        let t = tool_list(json!([{ "name": "a_1", "description": "d", "extra": 1 }])).unwrap();
        assert_eq!(t, vec![json!({ "name": "a_1", "description": "d" })]);
        for bad in [
            json!({ "name": "x" }),
            json!(["x"]),
            json!([{ "description": "no name" }]),
            json!([{ "name": "" }]),
            json!([{ "name": "has space" }]),
            json!([{ "name": "end_conversation" }]),
            json!([{ "name": "a" }, { "name": "a" }]),
            json!([{ "name": "a", "description": 3 }]),
            json!([{ "name": "a", "parameters": "x" }]),
        ] {
            assert!(tool_list(bad.clone()).is_err(), "{bad}");
        }
        let many: Vec<Value> = (0..=TOOLS_MAX).map(|i| json!({ "name": format!("t{i}") })).collect();
        assert!(tool_list(Value::Array(many)).is_err());
        let long = json!([{ "name": "a", "description": "x".repeat(TOOLS_MAX_BYTES) }]);
        assert!(tool_list(long).is_err());
        // the log's word: Helm's own names only
        assert_eq!(tool_word("helm_action"), "helm_action");
        assert_eq!(tool_word("rm_rf_everything"), "other");
    }

    /// The page's source: the parts listed in page/order.txt, joined in order (blank lines and
    /// `#` lines skipped).
    fn page_source() -> String {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/../page/");
        let order = std::fs::read_to_string(format!("{dir}order.txt")).expect("read the page (page/order.txt)");
        order
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .map(|l| std::fs::read_to_string(format!("{dir}{l}")).unwrap_or_else(|e| panic!("read the page part {l}: {e}")))
            .collect()
    }

    /// The tool names the page declares (`name:'...'` followed by a description inside the
    /// `NOVA_TOOLS` part of the page), read from the page's source (page/).
    fn page_tool_names() -> Vec<String> {
        let page = page_source();
        let start = page.find("const NOVA_TOOLS={").expect("the page (page/) has NOVA_TOOLS");
        let end = page[start..].find("==================== Drift").map(|e| start + e).expect("the Nova tools end before Drift");
        let part = &page[start..end];
        let mut out = Vec::new();
        let mut rest = part;
        while let Some(i) = rest.find("name:'") {
            let after = &rest[i + 6..];
            let Some(q) = after.find('\'') else { break };
            let name = &after[..q];
            let tail = after[q + 1..].trim_start_matches(',').trim_start();
            if tail.starts_with("description:") && !name.is_empty() && name.bytes().all(|b| b.is_ascii_lowercase() || b == b'_') {
                out.push(name.to_string());
            }
            rest = &after[q + 1..];
        }
        out
    }

    /// Every tool the page declares is one of Helm's fixed log words, so no real tool logs as
    /// `other` (the user's review, 2026-12-07: list_windows and close_panel were missing).
    #[test]
    fn every_page_tool_is_a_log_word() {
        let names = page_tool_names();
        for want in ["helm_action", "list_windows", "close_panel", "nova_settings", "delete_items", "ship", "scripts", "media"] {
            assert!(names.iter().any(|n| n == want), "the scan did not find {want}: {names:?}");
        }
        let missing: Vec<&String> = names.iter().filter(|n| tool_word(n) == "other").collect();
        assert!(missing.is_empty(), "add these to TOOL_NAMES: {missing:?}");
        // and nothing in TOOL_NAMES that the page no longer declares
        let gone: Vec<&&str> = TOOL_NAMES.iter().filter(|n| !names.iter().any(|m| m == **n)).collect();
        assert!(gone.is_empty(), "TOOL_NAMES has tools the page no longer declares: {gone:?}");
    }

    #[test]
    fn a_refused_catalog_leaves_nova_talking_only() {
        // a list Rust refuses: no tools (the session starts and only talks), never an error
        assert_eq!(tools_or_talk(json!([{ "name": "end_conversation" }])), Vec::<Value>::new());
        assert_eq!(tools_or_talk(json!("not a list")), Vec::<Value>::new());
        let long = json!([{ "name": "a", "description": "x".repeat(TOOLS_MAX_BYTES) }]);
        assert!(tools_or_talk(long).is_empty());
        // a good one is kept as tool_list keeps it
        assert_eq!(tools_or_talk(json!([{ "name": "a_1", "extra": 1 }])), vec![json!({ "name": "a_1" })]);
        assert!(tools_or_talk(Value::Null).is_empty());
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
    fn reads_the_tokens_of_each_reply() {
        // recorded: the count comes with turnComplete, one per reply (147, then 297: not a running total)
        let m = frames(TOOL);
        let counts: Vec<u64> = m.iter().filter_map(|x| if let ServerMsg::Usage(n) = x { Some(*n) } else { None }).collect();
        assert_eq!(counts, vec![147, 297]);
        let p = |s: &str| parse_server(s.as_bytes()).unwrap();
        assert_eq!(
            p(r#"{"serverContent":{"turnComplete":true},"usageMetadata":{"promptTokenCount":10,"responseTokenCount":5}}"#),
            vec![ServerMsg::Usage(15), ServerMsg::TurnComplete]
        );
        assert_eq!(p(r#"{"serverContent":{"turnComplete":true},"usageMetadata":{}}"#), vec![ServerMsg::TurnComplete]);
        assert_eq!(usage_tokens(&json!({"usageMetadata": {"totalTokenCount": 229}})), Some(229));
        assert_eq!(usage_tokens(&json!({"candidates": []})), None);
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
