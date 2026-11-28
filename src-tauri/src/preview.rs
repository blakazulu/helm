//! The HTML file preview's own origin, and where frames may go.
//!
//! An HTML file shows in a sandboxed iframe. A `srcdoc` frame would inherit
//! Helm's page CSP, whose script hashes block every inline script, so "Run
//! scripts" could not work; and loosening that CSP would weaken Helm itself.
//! Instead the page hands the HTML to `preview_put` and the frame loads it from
//! the `helmpreview` scheme (`http://helmpreview.localhost/<id>` on Windows),
//! served with a CSP of its own: no network at all, scripts only when asked
//! for, and the CSP `sandbox` directive on top of the iframe's `sandbox`
//! attribute (never `allow-same-origin`, so the frame has an opaque origin).
//!
//! WebView2 runs Tauri's start-up scripts in every frame, so `FRAME_GUARD`
//! (a plugin script that runs after them, in subframes only) removes the
//! Tauri API objects that can be removed; the rest are inert there because
//! the frame's CSP blocks the IPC transport.
//!
//! Only the latest few pages are kept (`KEEP`), and only in memory. Ids are
//! 128 random bits from the operating system. Every answer, a 404 too, carries
//! a CSP with `sandbox`. The preview never gets a real (non-opaque) origin and
//! a preview URL is never opened in a window of its own.

use std::collections::VecDeque;
use std::sync::Mutex;

use tauri::http::{Request, Response, StatusCode, header};

/// The URI scheme the preview frame loads from.
pub const SCHEME: &str = "helmpreview";
/// Pages kept for reloads of the frame (a device switch does not reload it,
/// Run scripts does and puts the page again). The preview window's Mockups
/// strip keeps up to 12 thumbnails and the mockup it shows.
const KEEP: usize = 24;
/// The largest page kept (the page sends text files up to 2 MB).
pub const MAX_BYTES: usize = 8 * 1024 * 1024;

/// Runs in subframes only (the HTML preview is Helm's only frame): no Tauri
/// global API there.
pub const FRAME_GUARD: &str = r#"(function(){try{if(window.top===window)return;}catch(e){}
try{delete window.__TAURI__;}catch(e){}
try{delete window.__TAURI_POST_MESSAGE__;}catch(e){}})();"#;

struct Page {
    id: String,
    html: Vec<u8>,
    scripts: bool,
}

#[derive(Default)]
pub struct Previews {
    pages: Mutex<VecDeque<Page>>,
}

/// 128 random bits from the operating system (BCryptGenRandom on Windows),
/// as hex: an id that cannot be guessed or enumerated.
fn new_id() -> Result<String, String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| format!("EIO: no random source: {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// The CSP of every other answer (unknown id, wrong method): nothing at all.
const CSP_NONE: &str = "default-src 'none'; sandbox";

/// The CSP the preview is served with.
pub fn csp(scripts: bool) -> String {
    let script = if scripts { "'unsafe-inline'" } else { "'none'" };
    let sandbox = if scripts {
        "sandbox allow-scripts"
    } else {
        "sandbox"
    };
    format!(
        "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; \
         style-src 'unsafe-inline'; script-src {script}; form-action 'none'; base-uri 'none'; \
         frame-ancestors http://tauri.localhost https://tauri.localhost tauri://localhost; {sandbox}"
    )
}

impl Previews {
    /// Keeps a page and returns its id; the oldest go once there are `KEEP`.
    pub fn put(&self, html: String, scripts: bool) -> Result<String, String> {
        if html.len() > MAX_BYTES {
            return Err("E2BIG: the page is too large to preview".into());
        }
        let id = new_id()?;
        let mut pages = self.pages.lock().unwrap_or_else(|e| e.into_inner());
        pages.push_back(Page {
            id: id.clone(),
            html: html.into_bytes(),
            scripts,
        });
        while pages.len() > KEEP {
            pages.pop_front();
        }
        Ok(id)
    }

    /// Forgets a page (its preview closed).
    pub fn drop_page(&self, id: &str) {
        self.pages
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|p| p.id != id);
    }

    /// The response for `helmpreview://<id>`: the page with its CSP, or 404.
    pub fn respond(&self, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        let id = req.uri().path().trim_start_matches('/');
        let pages = self.pages.lock().unwrap_or_else(|e| e.into_inner());
        let found = (req.method() == tauri::http::Method::GET)
            .then(|| pages.iter().find(|p| p.id == id))
            .flatten();
        let b = Response::builder()
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header("Referrer-Policy", "no-referrer");
        match found {
            Some(p) => b
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                .header(header::CONTENT_SECURITY_POLICY, csp(p.scripts))
                .body(p.html.clone()),
            None => b
                .status(StatusCode::NOT_FOUND)
                .header(header::CONTENT_TYPE, "text/plain")
                .header(header::CONTENT_SECURITY_POLICY, CSP_NONE)
                .body(b"not found".to_vec()),
        }
        .unwrap_or_else(|_| Response::new(Vec::new()))
    }
}

/// Where a frame may go: a page of the preview origin, the empty first
/// document of a new frame, or a dev server on this PC (`dev_server`).
pub fn frame_may_load(uri: &str) -> bool {
    uri.starts_with("http://helmpreview.localhost/")
        || uri.starts_with("https://helmpreview.localhost/")
        || uri == "about:blank"
        || dev_server(uri)
}

/// A dev server on this PC, for the preview window: plain http on
/// `localhost` or `127.0.0.1`, any port, no user name or password. Its origin
/// is never Helm's own (`http://tauri.localhost`), and Tauri treats it as a
/// remote origin: no capability names it (`capabilities/default.json` has no
/// `remote`), so it reaches none of Helm's commands.
pub fn dev_server(uri: &str) -> bool {
    let Ok(u) = tauri::Url::parse(uri) else {
        return false;
    };
    u.scheme() == "http"
        && matches!(u.host_str(), Some("localhost" | "127.0.0.1"))
        && u.username().is_empty()
        && u.password().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get(p: &Previews, id: &str) -> Response<Vec<u8>> {
        let req = Request::builder()
            .uri(format!("http://helmpreview.localhost/{id}"))
            .body(Vec::new())
            .unwrap();
        p.respond(&req)
    }

    #[test]
    fn serves_a_page_with_its_csp() {
        let p = Previews::default();
        let off = p.put("<p>hi</p>".into(), false).unwrap();
        let on = p.put("<p>on</p>".into(), true).unwrap();
        assert_ne!(off, on);
        assert!(
            off.len() == 32 && off.chars().all(|c| c.is_ascii_hexdigit()),
            "{off}"
        );
        let r = get(&p, &off);
        assert_eq!(r.status(), StatusCode::OK);
        assert_eq!(r.body(), b"<p>hi</p>");
        let c = r.headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap();
        assert!(
            c.contains("default-src 'none'")
                && c.contains("script-src 'none'")
                && c.ends_with("sandbox"),
            "{c}"
        );
        let c = get(&p, &on).headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap()
            .to_owned();
        assert!(
            c.contains("script-src 'unsafe-inline'") && c.ends_with("sandbox allow-scripts"),
            "{c}"
        );
        assert!(!c.contains("allow-same-origin"));
    }

    #[test]
    fn frames_only_load_preview_pages() {
        assert!(frame_may_load("http://helmpreview.localhost/0123abcd"));
        assert!(frame_may_load("about:blank"));
        assert!(!frame_may_load("https://example.invalid/"));
        assert!(!frame_may_load("http://tauri.localhost/"));
        assert!(!frame_may_load("http://helmpreview.localhost.evil.test/"));
        assert!(!frame_may_load("http://ipc.localhost/helm_exec"));
    }

    #[test]
    fn frames_may_show_dev_servers_on_this_pc_only() {
        assert!(frame_may_load("http://localhost:5173/"));
        assert!(frame_may_load("http://localhost:3000/charts?x=1#top"));
        assert!(frame_may_load("http://127.0.0.1:8000/"));
        assert!(frame_may_load("http://localhost/"));
        assert!(!frame_may_load("https://localhost:5173/"));
        assert!(!frame_may_load("http://localhost.evil.test:5173/"));
        assert!(!frame_may_load("http://ipc.localhost/helm_exec"));
        assert!(!frame_may_load("http://tauri.localhost/"));
        assert!(!frame_may_load("http://helmmedia.localhost/x"));
        assert!(!frame_may_load("http://192.168.1.24:5173/"));
        assert!(!frame_may_load("http://user:pw@localhost:5173/"));
        assert!(!frame_may_load("file:///C:/Windows/win.ini"));
        assert!(!frame_may_load("javascript:alert(1)"));
    }

    #[test]
    fn unknown_dropped_and_old_pages_are_gone() {
        let p = Previews::default();
        let r = get(&p, "nope");
        assert_eq!(r.status(), StatusCode::NOT_FOUND);
        assert_eq!(r.headers()[header::CONTENT_SECURITY_POLICY], CSP_NONE);
        let first = p.put("a".into(), false).unwrap();
        let second = p.put("b".into(), false).unwrap();
        p.drop_page(&second);
        assert_eq!(get(&p, &second).status(), StatusCode::NOT_FOUND);
        for _ in 0..KEEP {
            p.put("x".into(), false).unwrap();
        }
        assert_eq!(get(&p, &first).status(), StatusCode::NOT_FOUND);
        assert!(p.put("y".repeat(MAX_BYTES + 1), false).is_err());
    }
}
