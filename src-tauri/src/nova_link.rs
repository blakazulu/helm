//! Nova's link to Gemini Live: one WebSocket per connection, behind channels, so the session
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
    /// The text rung (Gemini 3.5 Flash Lite with Windows' voice) is not built yet: `None` ends
    /// the session with the `text` notice. Sandbox mode answers a failure for its test keys.
    fn text(&self, _secret: &str) -> Option<Fail> {
        None
    }
}

// ---- the real socket ------------------------------------------------------------------------

/// Gemini Live over a WebSocket.
pub struct LiveConnect;

impl Connect for LiveConnect {
    fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>> {
        Box::pin(live_connect(secret))
    }
}

async fn live_connect(secret: String) -> Result<Link, Fail> {
    let mut req = nova_live::LIVE_URL.into_client_request().map_err(|_| Fail::Other)?;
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
            let fail = nova_live::classify_status(status);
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
/// is out of quota on every rung (the text rung too, so the ladder walks to `out`); anything
/// else plays a short scripted exchange after the setup (with `nova_session`'s sandbox
/// microphone, which talks for the first 1.2 s, so `thinking` never shows).
pub struct SandboxConnect;

impl SandboxConnect {
    fn fail_of(secret: &str) -> Option<Fail> {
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

impl Connect for SandboxConnect {
    fn connect(&self, secret: String) -> BoxFut<Result<Link, Fail>> {
        let fail = Self::fail_of(&secret);
        Box::pin(async move {
            if let Some(f) = fail {
                return Err(f);
            }
            let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
            let (in_tx, in_rx) = mpsc::channel::<LinkIn>(64);
            tokio::spawn(async move {
                // the setup first
                if out_rx.recv().await.is_none() {
                    return;
                }
                let sleep = |ms| tokio::time::sleep(Duration::from_millis(ms));
                let tone: Vec<i16> = (0..2_400).map(|i| ((i as f32 * 0.12).sin() * 9_000.0) as i16).collect();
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
                script.push((0, ServerMsg::TurnComplete));
                for (wait, m) in script {
                    if wait > 0 {
                        sleep(wait).await;
                    }
                    if in_tx.send(LinkIn::Msg(m)).await.is_err() {
                        return;
                    }
                }
                // open until the session closes it
                while out_rx.recv().await.is_some() {}
            });
            Ok(Link { tx: out_tx, rx: in_rx })
        })
    }

    fn text(&self, secret: &str) -> Option<Fail> {
        Self::fail_of(secret)
    }
}
