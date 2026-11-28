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
/// The most bytes kept for all pages together (the oldest go first).
const KEEP_BYTES: usize = 48 * 1024 * 1024;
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
        while pages.len() > KEEP
            || (pages.len() > 1 && pages.iter().map(|p| p.html.len()).sum::<usize>() > KEEP_BYTES)
        {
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

/// The name of the one kind of frame that may show a dev server: the preview
/// window's (`helm.html` sets it before the frame joins the page).
pub const DEV_FRAME: &str = "helm-dev-preview";

/// The dev preview's wrapper origin (`http://helmdev.localhost/?u=<address>`):
/// a page with no script that only frames one dev server address. Helm's own
/// CSP never names localhost, so no Helm frame (an HTML preview with Run
/// scripts) can even ask for a dev server; only this wrapper's own CSP may
/// frame one.
pub const DEV_SCHEME: &str = "helmdev";

/// Where any frame may go (the webview-wide guard, which also sees frames
/// inside frames): a page of the preview origin, the dev wrapper, the empty
/// first document of a new frame, or a dev server on this PC (`dev_server`,
/// only ever inside the wrapper). Helm's own frames get the stricter
/// `frame_allows` on top.
pub fn frame_may_load(uri: &str) -> bool {
    preview_page(uri) || dev_wrapper(uri) || dev_server(uri)
}

fn dev_wrapper(uri: &str) -> bool {
    uri.starts_with("http://helmdev.localhost/")
}

fn preview_page(uri: &str) -> bool {
    uri.starts_with("http://helmpreview.localhost/")
        || uri.starts_with("https://helmpreview.localhost/")
        || uri == "about:blank"
}

/// Where one of Helm's own frames may go, by the role it got when it was
/// created: the preview window's frame (`DEV_FRAME`) a dev server on this PC or
/// a mockup page; every other frame (HTML previews, mockup thumbnails) only a
/// preview page, never the network.
pub fn frame_allows(dev_frame: bool, uri: &str) -> bool {
    preview_page(uri) || (dev_frame && dev_wrapper(uri))
}

/// The CSP of the dev wrapper: no script, no network of its own, and frames
/// only from a dev server on this PC.
pub const DEV_CSP: &str = "default-src 'none'; style-src 'unsafe-inline'; frame-src http://localhost:* http://127.0.0.1:*; \
     form-action 'none'; base-uri 'none'; frame-ancestors http://tauri.localhost https://tauri.localhost tauri://localhost";

/// `&`, `<`, `>`, `"` and `'` as HTML entities.
fn attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// The answer for `helmdev://?u=<address>`: the wrapper page around one dev
/// server address (only `dev_server` ones, in their parsed form), else 404.
pub fn dev_respond(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let want = req
        .uri()
        .query()
        .and_then(|q| q.strip_prefix("u="))
        .map(percent_decode)
        .filter(|u| dev_server(u))
        .and_then(|u| tauri::Url::parse(&u).ok());
    let b = Response::builder()
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header("Referrer-Policy", "no-referrer");
    match (req.method() == tauri::http::Method::GET).then_some(want).flatten() {
        Some(u) => b
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(header::CONTENT_SECURITY_POLICY, DEV_CSP)
            .body(format!(
                "<!doctype html><html><head><meta charset=\"utf-8\"><style>html,body{{margin:0;height:100%;overflow:hidden;background:#fff}}\
                 iframe{{border:0;width:100%;height:100%;display:block}}</style></head><body><iframe src=\"{}\" \
                 sandbox=\"allow-scripts allow-same-origin allow-forms\" referrerpolicy=\"no-referrer\" allow=\"\"></iframe></body></html>",
                attr(u.as_str())
            )
            .into_bytes()),
        None => b
            .status(StatusCode::NOT_FOUND)
            .header(header::CONTENT_TYPE, "text/plain")
            .header(header::CONTENT_SECURITY_POLICY, CSP_NONE)
            .body(b"not found".to_vec()),
    }
    .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Percent-decoding of a query value (`%XX` and `+`), lossy on bad UTF-8.
fn percent_decode(v: &str) -> String {
    let b = v.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                let h = std::str::from_utf8(&b[i + 1..i + 3])
                    .ok()
                    .and_then(|h| u8::from_str_radix(h, 16).ok());
                match h {
                    Some(x) => {
                        out.push(x);
                        i += 3;
                        continue;
                    }
                    None => out.push(b'%'),
                }
            }
            b'+' => out.push(b' '),
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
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
    fn only_the_dev_preview_frame_may_go_to_a_dev_server() {
        assert!(frame_allows(
            true,
            "http://helmdev.localhost/?u=http%3A%2F%2Flocalhost%3A5173%2F"
        ));
        assert!(!frame_allows(false, "http://helmdev.localhost/?u=x"));
        // the dev frame itself only ever holds the wrapper, never a dev server directly
        assert!(!frame_allows(true, "http://localhost:5173/"));
        assert!(frame_allows(true, "http://helmpreview.localhost/abc"));
        assert!(frame_allows(false, "http://helmpreview.localhost/abc"));
        assert!(frame_allows(false, "about:blank"));
        // an HTML preview (scripts on) setting location to a dev server
        assert!(!frame_allows(false, "http://localhost:5173/"));
        assert!(!frame_allows(false, "http://127.0.0.1:8000/"));
        assert!(!frame_allows(true, "https://example.com/"));
    }

    fn dev(q: &str) -> Response<Vec<u8>> {
        let req = Request::builder()
            .uri(format!("http://helmdev.localhost/{q}"))
            .body(Vec::new())
            .unwrap();
        dev_respond(&req)
    }

    #[test]
    fn the_dev_wrapper_frames_one_dev_server_and_nothing_else() {
        let r = dev("?u=http%3A%2F%2Flocalhost%3A5173%2Fcharts%3Fa%3D1%26b%3D%22x%22");
        assert_eq!(r.status(), StatusCode::OK);
        assert_eq!(r.headers()[header::CONTENT_SECURITY_POLICY], DEV_CSP);
        let body = String::from_utf8(r.body().clone()).unwrap();
        assert!(
            body.contains(r#"src="http://localhost:5173/charts?a=1&amp;b=%22x%22""#),
            "{body}"
        );
        assert!(body.contains(r#"sandbox="allow-scripts allow-same-origin allow-forms""#));
        assert!(!body.contains("<script"));
        for bad in [
            "?u=https%3A%2F%2Fexample.com%2F",
            "?u=http%3A%2F%2Ftauri.localhost%2F",
            "?u=javascript%3Aalert(1)",
            "?u=http%3A%2F%2Flocalhost%3A1%2F%22%3E%3Cscript%3E",
            "?x=1",
            "",
        ] {
            let r = dev(bad);
            let ok = r.status() == StatusCode::OK
                && !String::from_utf8_lossy(r.body()).contains("<script");
            assert!(r.status() == StatusCode::NOT_FOUND || ok, "{bad}");
        }
        assert_eq!(
            dev("?u=https%3A%2F%2Fexample.com%2F").status(),
            StatusCode::NOT_FOUND
        );
        assert!(!DEV_CSP.contains("script-src"));
        assert_eq!(percent_decode("a%2Fb+c%zz"), "a/b c%zz");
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
        // bounded by bytes too: big pages push the oldest out before the count does
        let big: Vec<String> = (0..8)
            .map(|_| p.put("z".repeat(MAX_BYTES), false).unwrap())
            .collect();
        assert_eq!(get(&p, &big[0]).status(), StatusCode::NOT_FOUND);
        assert_eq!(get(&p, &big[7]).status(), StatusCode::OK);
        let total: usize = p.pages.lock().unwrap().iter().map(|x| x.html.len()).sum();
        assert!(total <= KEEP_BYTES, "{total}");
    }
}
