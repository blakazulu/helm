//! Nova AI's link to Gemini Live: one WebSocket per connection, behind channels, so the session
//! engine (`nova_session`) never touches a socket and its tests replace the link.
//!
//! `LiveConnect` opens the real socket (`tokio-tungstenite`, native TLS). The key goes only in
//! the `x-goog-api-key` handshake header, never in the URL, so no error or log can hold it.
//! `SandboxConnect` is sandbox mode's scripted link (no network). Logs: failure kinds, close
//! codes and counts only, never frames, close reasons or keys.

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::{self, Message};

use crate::nova_live::{self, Fail, ServerMsg};

/// How long the WebSocket handshake may take.
const CONNECT_WAIT: Duration = Duration::from_secs(15);

/// What the link hands the session.
#[derive(Debug, Clone, PartialEq)]
pub enum LinkIn {
    Msg(ServerMsg),
    /// The server closed the socket; what its close means.
    Closed(Fail),
    /// The socket broke or ended without a close.
    Dropped,
}

/// One open connection: text frames out, messages in. Dropping `tx` closes the socket.
pub struct Link {
    pub tx: mpsc::UnboundedSender<String>,
    pub rx: mpsc::Receiver<LinkIn>,
}

pub type BoxFut<T> = Pin<Box<dyn Future<Output = T> + Send>>;

/// Opens links. `connect` gets the key's secret; it never returns or logs it.
pub trait Connect: Send + Sync + 'static {
    fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>>;
}

// ---- the real socket ------------------------------------------------------------------------

/// Gemini Live over a WebSocket.
pub struct LiveConnect;

impl Connect for LiveConnect {
    fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>> {
        Box::pin(live_connect(secret))
    }
}

/// Gemini Live at another address of the same service (the eval's `NOVA_ROUTE_ALPHA`: the
/// preview API that takes proactive audio). Test-only.
#[cfg(test)]
pub struct LiveConnectAt(pub &'static str);

#[cfg(test)]
impl Connect for LiveConnectAt {
    fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>> {
        Box::pin(live_connect_to(secret, self.0))
    }
}

async fn live_connect(secret: String) -> Result<Link, Fail> {
    live_connect_to(secret, nova_live::LIVE_URL).await
}

async fn live_connect_to(secret: String, url: &str) -> Result<Link, Fail> {
    let mut req = url.into_client_request().map_err(|_| Fail::Other)?;
    // a key that is not a valid header value is not a key Google would take
    let mut v = HeaderValue::from_str(&secret).map_err(|_| Fail::Invalid)?;
    v.set_sensitive(true);
    req.headers_mut().insert("x-goog-api-key", v);
    drop(secret);
    let ws = match tokio::time::timeout(CONNECT_WAIT, tokio_tungstenite::connect_async(req)).await {
        Err(_) => {
            tracing::warn!(area = "nova", fail = "network", "nova connect timed out");
            return Err(Fail::Network);
        }
        Ok(Err(tungstenite::Error::Http(resp))) => {
            let status = resp.status().as_u16();
            // the body (when the server sent one) tells a bad key from a bad request; never logged
            let body = resp.body().as_deref().map(String::from_utf8_lossy).unwrap_or_default();
            let fail = nova_live::classify_status(status, &body);
            tracing::warn!(area = "nova", status, fail = ?fail, "nova connect refused");
            return Err(fail);
        }
        Ok(Err(e)) => {
            // the error's kind only: its text could name the address
            tracing::warn!(area = "nova", fail = "network", kind = err_kind(&e), "nova connect failed");
            return Err(Fail::Network);
        }
        Ok(Ok((ws, _))) => ws,
    };
    let (mut sink, mut stream) = ws.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let (in_tx, in_rx) = mpsc::channel::<LinkIn>(256);
    // writer: until the session drops its sender, then a close frame. A write that fails
    // (a half-open socket) reports the link dropped, so the session reconnects or ends.
    let dropped = in_tx.clone();
    tokio::spawn(async move {
        while let Some(t) = out_rx.recv().await {
            if sink.send(Message::text(t)).await.is_err() {
                tracing::warn!(area = "nova", "nova link write failed");
                let _ = dropped.send(LinkIn::Dropped).await;
                return;
            }
        }
        let _ = sink.close().await;
    });
    // reader: frames to messages, until the socket ends or the session stops listening
    tokio::spawn(async move {
        let mut bad = 0u32;
        let end = loop {
            let next = tokio::select! {
                n = stream.next() => n,
                // the session closed its end: stop reading (the writer sends the close)
                _ = in_tx.closed() => return,
            };
            let m = match next {
                None => break LinkIn::Dropped,
                Some(Err(e)) => {
                    tracing::warn!(area = "nova", kind = err_kind(&e), "nova link broke");
                    break LinkIn::Dropped;
                }
                Some(Ok(m)) => m,
            };
            let bytes: &[u8] = match &m {
                Message::Text(t) => t.as_bytes(),
                Message::Binary(b) => b,
                Message::Close(Some(f)) => {
                    let code = u16::from(f.code);
                    let fail = nova_live::classify_close(code, f.reason.as_str());
                    tracing::info!(area = "nova", code, fail = ?fail, "nova link closed");
                    break LinkIn::Closed(fail);
                }
                Message::Close(None) => break LinkIn::Dropped,
                _ => continue,
            };
            match nova_live::parse_server(bytes) {
                Ok(msgs) => {
                    for x in msgs {
                        if in_tx.send(LinkIn::Msg(x)).await.is_err() {
                            return;
                        }
                    }
                }
                Err(_) => bad += 1,
            }
        };
        if bad > 0 {
            tracing::warn!(area = "nova", frames = bad, "nova frames not read");
        }
        let _ = in_tx.send(end).await;
    });
    Ok(Link { tx: out_tx, rx: in_rx })
}

fn err_kind(e: &tungstenite::Error) -> &'static str {
    match e {
        tungstenite::Error::ConnectionClosed | tungstenite::Error::AlreadyClosed => "closed",
        tungstenite::Error::Io(_) => "io",
        tungstenite::Error::Tls(_) => "tls",
        tungstenite::Error::Protocol(_) => "protocol",
        tungstenite::Error::Url(_) => "url",
        tungstenite::Error::Http(_) => "http",
        tungstenite::Error::Capacity(_) => "capacity",
        _ => "other",
    }
}

// ---- sandbox mode ---------------------------------------------------------------------------

/// Sandbox mode's link: no network. A secret starting `bad-` is refused (`Invalid`), `quota-`
/// is out of quota on every rung (`nova_text::SandboxText` answers the same on the text rung,
/// so the ladder walks to `out`); `ok-tool-` plays the tool exchange (`SANDBOX_TOOL_KEY`);
/// anything else plays a short scripted exchange after the
/// setup (with `nova_session`'s sandbox microphone, which talks for the first 1.2 s, so
/// `thinking` never shows). A secret starting `free-` is a free key: a setup with Google Search is
/// closed as a quota refusal (`SANDBOX_FREE_KEY`), one without it plays the scripted exchange.
pub struct SandboxConnect;

/// A secret starting so is a free key in sandbox mode: Google Search in the setup is refused.
pub const SANDBOX_FREE_KEY: &str = "free-";

/// Whether a setup frame asks for Google Search (`googleSearch` among its tools).
fn asks_search(setup: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(setup).ok().and_then(|v| v.pointer("/setup/tools").cloned()).and_then(|t| {
        t.as_array().map(|a| a.iter().any(|x| x.get("googleSearch").is_some()))
    }) == Some(true)
}

impl SandboxConnect {
    pub(crate) fn fail_of(secret: &str) -> Option<Fail> {
        if secret.starts_with("bad-") {
            Some(Fail::Invalid)
        } else if secret.starts_with("quota-") {
            Some(Fail::Quota)
        } else {
            None
        }
    }
}

/// The words of the scripted exchange.
pub const SANDBOX_HEARD: &str = "Good morning";
pub const SANDBOX_SAID: [&str; 2] = ["Good morning.", " Ready when you are."];
/// A secret starting so plays the tool exchange instead: the user asks for a grid, Gemini calls
/// `nova_action` with `win.grid` (`SANDBOX_TOOL_ID`), and once the answer comes back Nova AI says
/// `SANDBOX_TOOL_SAID` (ok) or `SANDBOX_TOOL_FAILED` (an error answer). No answer in 40 s: it
/// says nothing more.
pub const SANDBOX_TOOL_KEY: &str = "ok-tool-";
pub const SANDBOX_TOOL_HEARD: &str = "Arrange the windows in a grid";
pub const SANDBOX_TOOL_ID: &str = "sbx-1";
pub const SANDBOX_TOOL_SAID: &str = "Done.";
pub const SANDBOX_TOOL_FAILED: &str = "That did not work.";
/// The tokens each scripted reply reports (`usageMetadata`, as the recorded English reply).
pub const SANDBOX_TOKENS: u64 = 229;

/// What the scripted link was sent, as counts for the log (the tests read them): the audio
/// frames, and those of them with a peak over half of full scale. The sandbox microphone is
/// quiet, so a loud frame is one a wake talk handed over from the test feed.
#[derive(Debug, Default, PartialEq, Eq)]
struct SandboxGot {
    audio: u32,
    loud: u32,
}

impl SandboxGot {
    fn take(&mut self, frame: &str) {
        use base64::Engine;
        let Ok(v) = serde_json::from_str::<serde_json::Value>(frame) else { return };
        let Some(d) = v.pointer("/realtimeInput/audio/data").and_then(|d| d.as_str()) else { return };
        let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(d) else { return };
        self.audio += 1;
        let peak = bytes.as_chunks::<2>().0.iter().map(|b| i16::from_le_bytes(*b).unsigned_abs()).max().unwrap_or(0);
        if peak > 16_384 {
            self.loud += 1;
        }
    }
}

/// The tool exchange's answer: whether the toolResponse for `SANDBOX_TOOL_ID` came, and if it
/// was ok. Other frames (the microphone's audio) are skipped.
async fn sandbox_tool_answer(out_rx: &mut mpsc::UnboundedReceiver<String>) -> Option<bool> {
    let wait = async {
        while let Some(t) = out_rx.recv().await {
            let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) else { continue };
            let Some(f) = v.pointer("/toolResponse/functionResponses/0") else { continue };
            if f.get("id").and_then(|i| i.as_str()) == Some(SANDBOX_TOOL_ID) {
                return Some(f.pointer("/response/error").is_none());
            }
        }
        None
    };
    tokio::time::timeout(Duration::from_secs(40), wait).await.ok().flatten()
}

impl Connect for SandboxConnect {
    fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>> {
        let fail = Self::fail_of(&secret);
        Box::pin(async move {
            if let Some(f) = fail {
                return Err(f);
            }
            let tool = secret.starts_with(SANDBOX_TOOL_KEY);
            let free = secret.starts_with(SANDBOX_FREE_KEY);
            let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
            let (in_tx, in_rx) = mpsc::channel::<LinkIn>(64);
            tokio::spawn(async move {
                // the setup first
                let Some(setup) = out_rx.recv().await else {
                    return;
                };
                // a free key: Google refuses a setup with Google Search as a quota error
                if free && asks_search(&setup) {
                    let _ = in_tx.send(LinkIn::Closed(Fail::Quota)).await;
                    return;
                }
                let sleep = |ms| tokio::time::sleep(Duration::from_millis(ms));
                let tone: Vec<i16> = (0..2_400).map(|i| ((i as f32 * 0.12).sin() * 9_000.0) as i16).collect();
                if tool {
                    let call = nova_live::ToolCall {
                        id: SANDBOX_TOOL_ID.into(),
                        name: "nova_action".into(),
                        args: serde_json::json!({ "id": "win.grid" }),
                    };
                    let first = [
                        (0, ServerMsg::SetupComplete),
                        (300, ServerMsg::Heard(SANDBOX_TOOL_HEARD.into())),
                        (900, ServerMsg::ToolCalls(vec![call])),
                    ];
                    for (wait, m) in first {
                        if wait > 0 {
                            sleep(wait).await;
                        }
                        if in_tx.send(LinkIn::Msg(m)).await.is_err() {
                            return;
                        }
                    }
                    if let Some(ok) = sandbox_tool_answer(&mut out_rx).await {
                        let said = if ok { SANDBOX_TOOL_SAID } else { SANDBOX_TOOL_FAILED };
                        let mut reply: Vec<ServerMsg> = (0..6).map(|_| ServerMsg::Audio(tone.clone())).collect();
                        reply.insert(1, ServerMsg::Said(said.into()));
                        reply.push(ServerMsg::Usage(SANDBOX_TOKENS));
                        reply.push(ServerMsg::TurnComplete);
                        for m in reply {
                            sleep(60).await;
                            if in_tx.send(LinkIn::Msg(m)).await.is_err() {
                                return;
                            }
                        }
                    }
                    while out_rx.recv().await.is_some() {}
                    return;
                }
                let mut script = vec![(0, ServerMsg::SetupComplete), (300, ServerMsg::Heard(SANDBOX_HEARD.into()))];
                for i in 0..12 {
                    // the reply starts after the user's words had their 800 ms pause (done)
                    script.push((if i == 0 { 1_000 } else { 60 }, ServerMsg::Audio(tone.clone())));
                    if i == 2 {
                        script.push((0, ServerMsg::Said(SANDBOX_SAID[0].into())));
                    }
                    if i == 7 {
                        script.push((0, ServerMsg::Said(SANDBOX_SAID[1].into())));
                    }
                }
                script.push((0, ServerMsg::Usage(SANDBOX_TOKENS)));
                script.push((0, ServerMsg::TurnComplete));
                for (wait, m) in script {
                    if wait > 0 {
                        sleep(wait).await;
                    }
                    if in_tx.send(LinkIn::Msg(m)).await.is_err() {
                        return;
                    }
                }
                // open until the session closes it; what it was sent meanwhile is counted
                let mut got = SandboxGot::default();
                while let Some(t) = out_rx.recv().await {
                    got.take(&t);
                }
                tracing::info!(area = "nova", audio = got.audio, loud = got.loud, "nova sandbox link closed");
            });
            Ok(Link { tx: out_tx, rx: in_rx })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_free_sandbox_key_sees_google_search_in_the_setup() {
        assert!(asks_search(r#"{"setup":{"tools":[{"functionDeclarations":[]},{"googleSearch":{}}]}}"#));
        assert!(!asks_search(r#"{"setup":{"tools":[{"functionDeclarations":[]}]}}"#));
        assert!(!asks_search(r#"{"setup":{}}"#));
        assert!(!asks_search("no json"));
    }

    #[test]
    fn the_scripted_link_counts_the_audio_it_was_sent() {
        let mut got = SandboxGot::default();
        got.take(&nova_live::audio_message(&[260; 640]));
        got.take(&nova_live::audio_message(&[29_000, -29_000, 0, 5]));
        got.take(&nova_live::audio_message(&[-16_385]));
        got.take(&nova_live::audio_message(&[16_384]));
        // neither audio nor a frame at all
        got.take(&nova_live::text_message("hi"));
        got.take("{\"setup\":{}}");
        got.take("no json");
        assert_eq!(got, SandboxGot { audio: 4, loud: 2 });
    }
}
