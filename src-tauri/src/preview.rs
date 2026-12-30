//! The HTML file preview's own origin, and where frames may go.
//!
//! An HTML file shows in a sandboxed iframe. A `srcdoc` frame would inherit
//! Nova's page CSP, whose script hashes block every inline script, so "Run
//! scripts" could not work; and loosening that CSP would weaken Nova itself.
//! Instead the page hands the HTML to `preview_put` and the frame loads it from
//! the `novapreview` scheme (`http://novapreview.localhost/<id>` on Windows),
//! served with a CSP of its own: no network at all, scripts only when asked
//! for, and the CSP `sandbox` directive on top of the iframe's `sandbox`
//! attribute (never `allow-same-origin`, so the frame has an opaque origin).
//!
//! WebView2 runs Tauri's start-up scripts in every frame, so `FRAME_GUARD`
//! (a plugin script that runs after them, in subframes only) removes the
//! Tauri API objects that can be removed; the rest are inert there because
//! the frame's CSP blocks the IPC transport.
//!
//! A page from a file is served at `/<id>/<file name>`, so its relative links
//! ask for `/<id>/<path>`: files of its own folder and below (`file_in`), of the
//! kinds `file_type` allows (styles, images, fonts, media; scripts only while
//! Run scripts is on; never HTML), read on a worker thread. Nothing outside
//! the folder, and still never the network.
//!
//! Only the latest few pages are kept (`KEEP`), and only in memory. Ids are
//! 128 random bits from the operating system. Every answer, a 404 too, carries
//! a CSP with `sandbox`. The preview never gets a real (non-opaque) origin and
//! a preview URL is never opened in a window of its own.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::http::{Request, Response, StatusCode, header};

/// The URI scheme the preview frame loads from.
pub const SCHEME: &str = "novapreview";
/// Pages kept for reloads of the frame (a device switch does not reload it,
/// Run scripts does and puts the page again). The preview window's Mockups
/// strip keeps up to 12 thumbnails and the mockup it shows.
const KEEP: usize = 24;
/// The most bytes kept for all pages together (the oldest go first).
const KEEP_BYTES: usize = 48 * 1024 * 1024;
/// The largest page kept: the page previews HTML files up to 10 MB, and adds
/// its policy and key relay to them.
pub const MAX_BYTES: usize = 11 * 1024 * 1024;

/// Runs in subframes only (the HTML preview is Nova's only frame): no Tauri
/// global API there.
pub const FRAME_GUARD: &str = r#"(function(){try{if(window.top===window)return;}catch(e){}
try{delete window.__TAURI__;}catch(e){}
try{delete window.__TAURI_POST_MESSAGE__;}catch(e){}})();"#;

struct Page {
    id: String,
    html: Vec<u8>,
    scripts: bool,
    /// The folder the HTML file is in (canonical), when it came from a file:
    /// its CSS, images, fonts and media load from there (`file_in`).
    dir: Option<PathBuf>,
    /// The file's name: the page is served at `/<id>/<name>`, so its relative
    /// links resolve to `/<id>/<path>`.
    name: String,
}

/// The origins the preview is served from (Windows, then the other systems).
const ORIGINS: &str = "http://novapreview.localhost novapreview:";
/// The largest file next to a page that is served (no ranges here: a long
/// video plays in the video preview instead).
pub const FILE_MAX: u64 = 16 * 1024 * 1024;

/// The files a page may load from its folder, by extension: styles, images,
/// fonts and media; scripts only while Run scripts is on. Never HTML, so the
/// frame cannot be sent to another page of the folder.
fn file_type(ext: &str, scripts: bool) -> Option<&'static str> {
    Some(match ext.to_ascii_lowercase().as_str() {
        "css" => "text/css; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "js" | "mjs" if scripts => "text/javascript; charset=utf-8",
        _ => return None,
    })
}

/// A file inside `dir` named by a path from the page's URL (still
/// percent-encoded): no empty, `.` or `..` part, no `\`, `:` (a drive or an
/// alternate data stream) or control character, and inside `dir` once links and
/// junctions are resolved. Only a file, never a folder.
pub fn file_in(dir: &Path, rel: &str) -> Option<PathBuf> {
    let rel = path_decode(rel)?;
    let mut p = dir.to_path_buf();
    for part in rel.split('/') {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.chars().any(|c| c == '\\' || c == ':' || c.is_control())
        {
            return None;
        }
        p.push(part);
    }
    let real = std::fs::canonicalize(&p).ok()?;
    (real.starts_with(dir) && real.is_file()).then_some(real)
}

/// Percent-decoding of a URL path (`%XX` only; `+` stays a plus). None on a
/// bad escape or bytes that are not UTF-8.
fn path_decode(v: &str) -> Option<String> {
    let b = v.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let h = b.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// What a request to the preview origin gets: an answer now, or a file to read
/// (on a worker thread, `file_response`).
pub enum Route {
    Done(Response<Vec<u8>>),
    File { path: PathBuf, mime: &'static str },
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

/// The CSP the preview is served with. `files`: the page came from a file, so
/// its styles, images, fonts and media (and scripts, while they are on) may
/// load from the preview origin, which serves only files of its own folder.
/// Never the network: no other source is named.
pub fn csp(scripts: bool, files: bool) -> String {
    let o = if files { format!(" {ORIGINS}") } else { String::new() };
    let script = if scripts {
        format!("'unsafe-inline'{o}")
    } else {
        "'none'".into()
    };
    let sandbox = if scripts {
        "sandbox allow-scripts"
    } else {
        "sandbox"
    };
    format!(
        "default-src 'none'; img-src data: blob:{o}; media-src data: blob:{o}; font-src data:{o}; \
         style-src 'unsafe-inline'{o}; script-src {script}; form-action 'none'; base-uri 'none'; \
         frame-ancestors http://tauri.localhost https://tauri.localhost tauri://localhost; {sandbox}"
    )
}

impl Previews {
    /// Keeps a page and returns its id; the oldest go once there are `KEEP`.
    #[cfg(test)]
    pub fn put(&self, html: String, scripts: bool) -> Result<String, String> {
        self.put_in(html, scripts, None, None)
    }

    /// `put` for a page that came from a file: `dir` is its folder (the files it
    /// may load), `name` its file name. A folder that cannot be resolved loads
    /// nothing.
    pub fn put_in(
        &self,
        html: String,
        scripts: bool,
        dir: Option<&str>,
        name: Option<&str>,
    ) -> Result<String, String> {
        if html.len() > MAX_BYTES {
            return Err("E2BIG: the page is too large to preview".into());
        }
        let id = new_id()?;
        let dir = dir
            .and_then(|d| std::fs::canonicalize(d).ok())
            .filter(|d| d.is_dir());
        let name = name
            .filter(|n| !n.is_empty() && !n.contains(['/', '\\']))
            .unwrap_or("index.html")
            .to_string();
        let mut pages = self.pages.lock().unwrap_or_else(|e| e.into_inner());
        pages.push_back(Page {
            id: id.clone(),
            html: html.into_bytes(),
            scripts,
            dir,
            name,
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

    /// The answer for `novapreview://<id>[/<name>]` (the page with its CSP) or
    /// `novapreview://<id>/<path>` (a file of the page's folder that `file_in`
    /// and `file_type` allow, read later), else 404.
    pub fn route(&self, req: &Request<Vec<u8>>) -> Route {
        let path = req.uri().path().trim_start_matches('/');
        let (id, rest) = path.split_once('/').unwrap_or((path, ""));
        let pages = self.pages.lock().unwrap_or_else(|e| e.into_inner());
        let found = (req.method() == tauri::http::Method::GET)
            .then(|| pages.iter().find(|p| p.id == id))
            .flatten();
        match found {
            Some(p) if rest.is_empty() || path_decode(rest).as_deref() == Some(&p.name) => Route::Done(
                base()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                    .header(header::CONTENT_SECURITY_POLICY, csp(p.scripts, p.dir.is_some()))
                    .body(p.html.clone())
                    .unwrap_or_else(|_| Response::new(Vec::new())),
            ),
            Some(Page { dir: Some(dir), scripts, .. }) => {
                let ext = rest.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
                match (file_type(ext, *scripts), file_in(dir, rest)) {
                    (Some(mime), Some(path)) => Route::File { path, mime },
                    _ => Route::Done(not_found()),
                }
            }
            _ => Route::Done(not_found()),
        }
    }

    /// `route`, reading a file on the spot (tests; the app reads on a worker).
    #[cfg(test)]
    pub fn respond(&self, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        match self.route(req) {
            Route::Done(r) => r,
            Route::File { path, mime } => file_response(&path, mime),
        }
    }
}

fn base() -> tauri::http::response::Builder {
    Response::builder()
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header("Referrer-Policy", "no-referrer")
}

fn not_found() -> Response<Vec<u8>> {
    base()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain")
        .header(header::CONTENT_SECURITY_POLICY, CSP_NONE)
        .body(b"not found".to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// A file of a page's folder, up to `FILE_MAX`, else 404. The page's frame has
/// an opaque origin, so fonts and module scripts need `Access-Control-Allow-Origin`;
/// reading a file from a script stays impossible (the page's CSP has no
/// `connect-src`), and the id in the path cannot be guessed.
pub fn file_response(path: &Path, mime: &'static str) -> Response<Vec<u8>> {
    let read = std::fs::metadata(path)
        .ok()
        .filter(|m| m.len() <= FILE_MAX)
        .and_then(|_| std::fs::read(path).ok());
    match read {
        Some(body) => base()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CONTENT_SECURITY_POLICY, CSP_NONE)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(body)
            .unwrap_or_else(|_| Response::new(Vec::new())),
        None => not_found(),
    }
}

/// The name of the one kind of frame that may show a dev server: the preview
/// window's (set before the frame is added to the page).
pub const DEV_FRAME: &str = "nova-dev-preview";

/// The dev preview's wrapper origin (`http://novadev.localhost/?u=<address>`):
/// a page with no script that only frames one dev server address. Nova's own
/// CSP never names localhost, so no Nova frame (an HTML preview with Run
/// scripts) can even ask for a dev server; only this wrapper's own CSP may
/// frame one.
pub const DEV_SCHEME: &str = "novadev";

/// Where any frame may go (the webview-wide guard, which also sees frames
/// inside frames): a page of the preview origin, the dev wrapper, the empty
/// first document of a new frame, or a dev server on this PC (`dev_server`,
/// only ever inside the wrapper). Nova's own frames get the stricter
/// `frame_allows` on top.
pub fn frame_may_load(uri: &str) -> bool {
    preview_page(uri) || dev_wrapper(uri) || dev_server(uri)
}

fn dev_wrapper(uri: &str) -> bool {
    uri.starts_with("http://novadev.localhost/")
}

fn preview_page(uri: &str) -> bool {
    uri.starts_with("http://novapreview.localhost/")
        || uri.starts_with("https://novapreview.localhost/")
        || uri == "about:blank"
}

/// Where one of Nova's own frames may go, by the role it got when it was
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

/// The answer for `novadev://?u=<address>`: the wrapper page around one dev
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
/// is never Nova's own (`http://tauri.localhost`), and Tauri treats it as a
/// remote origin: no capability names it (`capabilities/default.json` has no
/// `remote`), so it reaches none of Nova's commands.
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
            .uri(format!("http://novapreview.localhost/{id}"))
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
        assert!(frame_may_load("http://novapreview.localhost/0123abcd"));
        assert!(frame_may_load("about:blank"));
        assert!(!frame_may_load("https://example.invalid/"));
        assert!(!frame_may_load("http://tauri.localhost/"));
        assert!(!frame_may_load("http://novapreview.localhost.evil.test/"));
        assert!(!frame_may_load("http://ipc.localhost/nova_exec"));
    }

    #[test]
    fn only_the_dev_preview_frame_may_go_to_a_dev_server() {
        assert!(frame_allows(
            true,
            "http://novadev.localhost/?u=http%3A%2F%2Flocalhost%3A5173%2F"
        ));
        assert!(!frame_allows(false, "http://novadev.localhost/?u=x"));
        // the dev frame itself only ever holds the wrapper, never a dev server directly
        assert!(!frame_allows(true, "http://localhost:5173/"));
        assert!(frame_allows(true, "http://novapreview.localhost/abc"));
        assert!(frame_allows(false, "http://novapreview.localhost/abc"));
        assert!(frame_allows(false, "about:blank"));
        // an HTML preview (scripts on) setting location to a dev server
        assert!(!frame_allows(false, "http://localhost:5173/"));
        assert!(!frame_allows(false, "http://127.0.0.1:8000/"));
        assert!(!frame_allows(true, "https://example.com/"));
    }

    fn dev(q: &str) -> Response<Vec<u8>> {
        let req = Request::builder()
            .uri(format!("http://novadev.localhost/{q}"))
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
        assert!(!frame_may_load("http://ipc.localhost/nova_exec"));
        assert!(!frame_may_load("http://tauri.localhost/"));
        assert!(!frame_may_load("http://novamedia.localhost/x"));
        assert!(!frame_may_load("http://192.168.1.24:5173/"));
        assert!(!frame_may_load("http://user:pw@localhost:5173/"));
        assert!(!frame_may_load("file:///C:/Windows/win.ini"));
        assert!(!frame_may_load("javascript:alert(1)"));
    }

    fn at(p: &Previews, path: &str) -> Response<Vec<u8>> {
        let req = Request::builder()
            .uri(format!("http://novapreview.localhost/{path}"))
            .body(Vec::new())
            .unwrap();
        p.respond(&req)
    }

    /// root/site holds the page's files; root/outside.css is next to the folder, not in it.
    fn site() -> (tempfile::TempDir, String) {
        let root = tempfile::tempdir().unwrap();
        let s = root.path().join("site");
        for d in ["img", "fonts"] {
            std::fs::create_dir_all(s.join(d)).unwrap();
        }
        for (f, b) in [
            ("style.css", "body{color:red}"),
            ("img/a b.png", "png"),
            ("fonts/f.woff2", "woff2"),
            ("app.js", "1"),
            ("other.html", "<p>x</p>"),
            ("notes.txt", "secret"),
        ] {
            std::fs::write(s.join(f), b).unwrap();
        }
        std::fs::write(root.path().join("outside.css"), "x").unwrap();
        let dir = s.to_string_lossy().into_owned();
        (root, dir)
    }

    #[test]
    fn a_page_loads_its_own_folders_styles_images_and_fonts() {
        let (_root, dir) = site();
        let p = Previews::default();
        let id = p.put_in("<p>hi</p>".into(), false, Some(&dir), Some("page.html")).unwrap();
        // the page, at its id and at its name; its CSP names the preview origin and nothing else
        for path in [id.clone(), format!("{id}/page.html")] {
            let r = at(&p, &path);
            assert_eq!(r.status(), StatusCode::OK, "{path}");
            assert_eq!(r.body(), b"<p>hi</p>");
            let c = r.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().to_string();
            assert!(c.contains("style-src 'unsafe-inline' http://novapreview.localhost novapreview:;"), "{c}");
            assert!(c.contains("font-src data: http://novapreview.localhost"), "{c}");
            assert!(c.contains("img-src data: blob: http://novapreview.localhost novapreview:;"), "{c}");
            assert!(c.contains("script-src 'none'") && !c.contains("connect-src") && !c.contains('*'), "{c}");
        }
        let css = at(&p, &format!("{id}/style.css"));
        assert_eq!(css.status(), StatusCode::OK);
        assert_eq!(css.body(), b"body{color:red}");
        assert_eq!(css.headers()[header::CONTENT_TYPE], "text/css; charset=utf-8");
        assert_eq!(css.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
        assert_eq!(css.headers()[header::CONTENT_SECURITY_POLICY], CSP_NONE);
        assert_eq!(at(&p, &format!("{id}/img/a%20b.png")).body(), b"png");
        assert_eq!(at(&p, &format!("{id}/fonts/f.woff2")).headers()[header::CONTENT_TYPE], "font/woff2");
        // scripts only while Run scripts is on
        assert_eq!(at(&p, &format!("{id}/app.js")).status(), StatusCode::NOT_FOUND);
        let on = p.put_in("<p>on</p>".into(), true, Some(&dir), Some("page.html")).unwrap();
        assert_eq!(at(&p, &format!("{on}/app.js")).status(), StatusCode::OK);
        let c = at(&p, &on).headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().to_string();
        assert!(c.contains("script-src 'unsafe-inline' http://novapreview.localhost novapreview:;"), "{c}");
    }

    #[test]
    fn nothing_outside_the_folder_and_no_other_kind_of_file() {
        let (_root, dir) = site();
        let p = Previews::default();
        let id = p.put_in("<p>hi</p>".into(), true, Some(&dir), Some("page.html")).unwrap();
        for bad in [
            "../outside.css",
            "%2e%2e/outside.css",
            "img/../../outside.css",
            "img%2f..%2f..%2foutside.css",
            "./style.css",
            "img//a%20b.png",
            "..%5coutside.css",
            "style.css:stream.css",
            "C:%5cWindows%5cwin.ini",
            "other.html",
            "notes.txt",
            "img",
            "missing.css",
            "bad%zz.css",
            "%ff.css",
        ] {
            assert_eq!(at(&p, &format!("{id}/{bad}")).status(), StatusCode::NOT_FOUND, "{bad}");
        }
        // a file over the size limit
        let big = std::path::Path::new(&dir).join("big.png");
        std::fs::File::create(&big).unwrap().set_len(FILE_MAX + 1).unwrap();
        assert_eq!(at(&p, &format!("{id}/big.png")).status(), StatusCode::NOT_FOUND);
        // a page without a folder (no file behind it) loads nothing, and its CSP names no origin
        let bare = p.put("<p>x</p>".into(), false).unwrap();
        assert_eq!(at(&p, &format!("{bare}/style.css")).status(), StatusCode::NOT_FOUND);
        let c = at(&p, &bare).headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().to_string();
        assert!(!c.contains("novapreview"), "{c}");
        // a folder that does not exist is no folder
        let gone = p.put_in("<p>x</p>".into(), false, Some("Z:\\no\\such\\dir"), Some("p.html")).unwrap();
        assert_eq!(at(&p, &format!("{gone}/style.css")).status(), StatusCode::NOT_FOUND);
        // another page's id cannot reach this page's files
        assert_eq!(at(&p, &format!("{bare}/../{id}/style.css")).status(), StatusCode::NOT_FOUND);
    }

    #[cfg(windows)]
    #[test]
    fn a_junction_out_of_the_folder_leads_nowhere() {
        let (root, dir) = site();
        let link = std::path::Path::new(&dir).join("out");
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(root.path())
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        if !made {
            return; // no junctions here (not NTFS): nothing to test
        }
        let p = Previews::default();
        let id = p.put_in("<p>hi</p>".into(), false, Some(&dir), Some("page.html")).unwrap();
        assert_eq!(at(&p, &format!("{id}/out/outside.css")).status(), StatusCode::NOT_FOUND);
        // what counts is where a file really is: through the loop back into the folder it is the folder's own
        assert_eq!(at(&p, &format!("{id}/out/site/style.css")).status(), StatusCode::OK);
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
