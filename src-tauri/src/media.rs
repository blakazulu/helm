//! Video and audio previews stream from disk through Nova's own scheme.
//!
//! A video of several GB cannot go through `nova_read_bytes` (it reads whole
//! files into memory) or a data URL. Instead the page asks `media_open` for
//! one file and gets a token: 128 random bits from the operating system. The
//! media element then loads `http://novamedia.localhost/<token>` and Chromium
//! asks for the parts it needs with HTTP range requests; each answer is read
//! from the file at that offset, at most `CHUNK` bytes, on a worker thread.
//!
//! This is never a general file server: the URL carries only the token, never
//! a path, and a token stands for exactly the one file it was made for. Tokens
//! live in memory until the page closes them (`media_close`, two seconds after its
//! preview closed, so a read on its way still gets its answer); past `KEEP` the one used longest ago goes (the page then asks for a
//! new token for the same file if that view is still open). Unknown tokens, anything that is not
//! `/<token>`, and methods other than GET and HEAD get a 404 or 405. Only
//! video and audio types can be opened at all.
//!
//! The log gets sizes, types and times, never a path or a token.

use std::collections::VecDeque;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::http::{Method, Request, Response, StatusCode, header};

/// The URI scheme the media elements load from.
pub const SCHEME: &str = "novamedia";
/// Tokens kept at most: far more than the views a board holds; past it the
/// least recently used goes.
const KEEP: usize = 32;
/// The most bytes one answer carries; the element asks again for the rest.
pub const CHUNK: u64 = 4 * 1024 * 1024;

/// What `media_open` hands the page.
#[derive(Serialize, Clone, Debug)]
pub struct Opened {
    pub id: String,
    pub size: u64,
    pub mime: String,
}

struct Entry {
    id: String,
    path: PathBuf,
    mime: &'static str,
    /// When it was made or last served: the least recent goes past `KEEP`.
    used: std::time::Instant,
}

#[derive(Default)]
pub struct Media {
    files: Mutex<VecDeque<Entry>>,
}

/// The type a media file is served with, from its extension; `None` for
/// everything that is not video or audio (those can never be opened).
pub fn mime_of(path: &str) -> Option<&'static str> {
    let ext = std::path::Path::new(path)
        .extension()?
        .to_str()?
        .to_ascii_lowercase();
    Some(match ext.as_str() {
        // QuickTime files play when they hold H.264 / AAC: Chromium reads them as MP4
        "mp4" | "m4v" | "mov" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "flac" => "audio/flac",
        "weba" => "audio/webm",
        _ => return None,
    })
}

/// 128 random bits from the operating system, as hex.
fn new_id() -> Result<String, String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| format!("EIO: no random source: {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// A `Range` header's one range, resolved against `size`: the first and last
/// byte (inclusive), at most `CHUNK` long. No header means from the start.
/// `None` when it cannot be served (several ranges, past the end, malformed).
pub fn parse_range(h: Option<&str>, size: u64) -> Option<(u64, u64)> {
    if size == 0 {
        return None;
    }
    let (a, b) = match h {
        None => (0, size - 1),
        Some(h) => {
            let spec = h.trim().strip_prefix("bytes=")?.trim();
            if spec.contains(',') {
                return None;
            }
            let (s, e) = spec.split_once('-')?;
            let (s, e) = (s.trim(), e.trim());
            if s.is_empty() {
                // the last `e` bytes
                let n: u64 = e.parse().ok()?;
                if n == 0 {
                    return None;
                }
                (size.saturating_sub(n), size - 1)
            } else {
                let a: u64 = s.parse().ok()?;
                let b: u64 = if e.is_empty() {
                    size - 1
                } else {
                    e.parse().ok()?
                };
                if a > b || a >= size {
                    return None;
                }
                (a, b.min(size - 1))
            }
        }
    };
    Some((a, b.min(a + CHUNK - 1)))
}

const CSP_NONE: &str = "default-src 'none'; sandbox";

fn base() -> tauri::http::response::Builder {
    Response::builder()
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CONTENT_SECURITY_POLICY, CSP_NONE)
        .header("Referrer-Policy", "no-referrer")
}

fn plain(status: StatusCode, text: &'static str) -> Response<Vec<u8>> {
    base()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain")
        .body(text.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

impl Media {
    /// Makes a token for one video or audio file; past `KEEP` the least recently used goes.
    pub fn open(&self, path: &str) -> Result<Opened, String> {
        let mime = mime_of(path).ok_or("EINVAL: not a video or audio file")?;
        let meta = std::fs::metadata(path).map_err(|e| format!("ENOENT: {e}"))?;
        if !meta.is_file() {
            return Err("EISDIR: not a file".into());
        }
        let id = new_id()?;
        let mut files = self.files.lock().unwrap_or_else(|e| e.into_inner());
        files.push_back(Entry {
            id: id.clone(),
            path: PathBuf::from(path),
            mime,
            used: std::time::Instant::now(),
        });
        while files.len() > KEEP {
            let Some(old) = files
                .iter()
                .enumerate()
                .min_by_key(|(_, f)| f.used)
                .map(|(i, _)| i)
            else {
                break;
            };
            files.remove(old);
        }
        Ok(Opened {
            id,
            size: meta.len(),
            mime: mime.into(),
        })
    }

    /// Forgets a token (its preview closed).
    pub fn close(&self, id: &str) {
        self.files
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|f| f.id != id);
    }

    /// The answer for `novamedia://<token>`: one range of that file, or an error.
    pub fn respond(&self, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        let head = req.method() == Method::HEAD;
        if req.method() != Method::GET && !head {
            return plain(StatusCode::METHOD_NOT_ALLOWED, "method not allowed");
        }
        let id = req.uri().path().strip_prefix('/').unwrap_or("");
        if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return plain(StatusCode::NOT_FOUND, "not found");
        }
        let found = {
            let mut files = self.files.lock().unwrap_or_else(|e| e.into_inner());
            files.iter_mut().find(|f| f.id == id).map(|f| {
                f.used = std::time::Instant::now();
                (f.path.clone(), f.mime)
            })
        };
        let Some((path, mime)) = found else {
            return plain(StatusCode::NOT_FOUND, "not found");
        };
        let range = req
            .headers()
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok());
        match read_range(&path, range, head) {
            Ok((a, b, size, body)) => base()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_RANGE, format!("bytes {a}-{b}/{size}"))
                .header(header::CONTENT_LENGTH, (b - a + 1).to_string())
                .body(body)
                .unwrap_or_else(|_| Response::new(Vec::new())),
            Err(Some(size)) => base()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{size}"))
                .body(Vec::new())
                .unwrap_or_else(|_| Response::new(Vec::new())),
            Err(None) => plain(StatusCode::NOT_FOUND, "not found"),
        }
    }
}

/// Reads one range of the file (nothing for HEAD). `Err(Some(size))` when the
/// range cannot be served, `Err(None)` when the file cannot be read.
fn read_range(
    path: &std::path::Path,
    range: Option<&str>,
    head: bool,
) -> Result<(u64, u64, u64, Vec<u8>), Option<u64>> {
    let t0 = std::time::Instant::now();
    let mut f = File::open(path).map_err(|_| None)?;
    let size = f.metadata().map_err(|_| None)?.len();
    let (a, b) = parse_range(range, size).ok_or(Some(size))?;
    let n = (b - a + 1) as usize;
    let mut body = Vec::new();
    if !head {
        body = vec![0u8; n];
        f.seek(SeekFrom::Start(a)).map_err(|_| None)?;
        f.read_exact(&mut body).map_err(|_| None)?;
    }
    tracing::debug!(
        area = "media",
        bytes = n,
        ms = t0.elapsed().as_millis() as u64,
        "range served"
    );
    Ok((a, b, size, body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn get(m: &Media, uri: &str, range: Option<&str>, method: Method) -> Response<Vec<u8>> {
        let mut b = Request::builder().method(method).uri(uri);
        if let Some(r) = range {
            b = b.header(header::RANGE, r);
        }
        m.respond(&b.body(Vec::new()).unwrap())
    }

    fn media_file(dir: &tempfile::TempDir, name: &str, len: usize) -> String {
        let p = dir.path().join(name);
        let mut f = File::create(&p).unwrap();
        let data: Vec<u8> = (0..len).map(|i| (i % 251) as u8).collect();
        f.write_all(&data).unwrap();
        p.to_string_lossy().into_owned()
    }

    #[test]
    fn ranges_resolve_and_cap() {
        assert_eq!(parse_range(None, 10), Some((0, 9)));
        assert_eq!(parse_range(Some("bytes=0-"), 10), Some((0, 9)));
        assert_eq!(parse_range(Some("bytes=2-4"), 10), Some((2, 4)));
        assert_eq!(parse_range(Some("bytes=5-99"), 10), Some((5, 9)));
        assert_eq!(parse_range(Some("bytes=-3"), 10), Some((7, 9)));
        assert_eq!(parse_range(Some("bytes=10-"), 10), None);
        assert_eq!(parse_range(Some("bytes=4-2"), 10), None);
        assert_eq!(parse_range(Some("bytes=0-1,4-5"), 10), None);
        assert_eq!(parse_range(Some("items=0-1"), 10), None);
        assert_eq!(parse_range(Some("bytes=x-"), 10), None);
        assert_eq!(parse_range(None, 0), None);
        let big = 10 * CHUNK;
        assert_eq!(parse_range(Some("bytes=0-"), big), Some((0, CHUNK - 1)));
        assert_eq!(parse_range(Some("bytes=5-"), big), Some((5, CHUNK + 4)));
    }

    #[test]
    fn serves_ranges_of_the_one_file() {
        let dir = tempfile::tempdir().unwrap();
        let p = media_file(&dir, "clip.webm", 1000);
        let m = Media::default();
        let o = m.open(&p).unwrap();
        assert_eq!(o.size, 1000);
        assert_eq!(o.mime, "video/webm");
        assert!(o.id.len() == 32 && o.id.chars().all(|c| c.is_ascii_hexdigit()));
        let uri = format!("http://novamedia.localhost/{}", o.id);
        let r = get(&m, &uri, Some("bytes=100-199"), Method::GET);
        assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes 100-199/1000");
        assert_eq!(r.headers()[header::CONTENT_TYPE], "video/webm");
        assert_eq!(r.headers()[header::ACCEPT_RANGES], "bytes");
        assert_eq!(r.body().len(), 100);
        assert_eq!(r.body()[0], 100);
        let r = get(&m, &uri, None, Method::GET);
        assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes 0-999/1000");
        let r = get(&m, &uri, None, Method::HEAD);
        assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);
        assert!(r.body().is_empty());
        let r = get(&m, &uri, Some("bytes=5000-"), Method::GET);
        assert_eq!(r.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes */1000");
        let r = get(&m, &uri, None, Method::POST);
        assert_eq!(r.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[test]
    fn refuses_other_paths_and_tokens() {
        let dir = tempfile::tempdir().unwrap();
        let p = media_file(&dir, "a.wav", 10);
        let m = Media::default();
        let o = m.open(&p).unwrap();
        let nf = |u: &str| get(&m, u, None, Method::GET).status();
        assert_eq!(nf("http://novamedia.localhost/"), StatusCode::NOT_FOUND);
        assert_eq!(
            nf(&format!("http://novamedia.localhost/{}", "0".repeat(32))),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            nf(&format!("http://novamedia.localhost/{}/x", o.id)),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            nf(&format!("http://novamedia.localhost/../{}", o.id)),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            nf("http://novamedia.localhost/C:/Windows/win.ini"),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            nf(&format!("http://novamedia.localhost/{}", o.id)),
            StatusCode::PARTIAL_CONTENT
        );
        // every answer carries a CSP that allows nothing
        let r = get(&m, "http://novamedia.localhost/x", None, Method::GET);
        assert_eq!(r.headers()[header::CONTENT_SECURITY_POLICY], CSP_NONE);
        m.close(&o.id);
        assert_eq!(
            nf(&format!("http://novamedia.localhost/{}", o.id)),
            StatusCode::NOT_FOUND
        );
    }

    #[test]
    fn opens_only_media_files_and_keeps_a_few() {
        let dir = tempfile::tempdir().unwrap();
        let m = Media::default();
        assert!(m.open(&media_file(&dir, "notes.txt", 5)).is_err());
        assert!(m.open(&media_file(&dir, "run.exe", 5)).is_err());
        assert!(
            m.open(&dir.path().join("missing.mp4").to_string_lossy())
                .is_err()
        );
        let d = dir.path().join("folder.mp4");
        std::fs::create_dir(&d).unwrap();
        assert!(m.open(&d.to_string_lossy()).is_err());
        assert_eq!(mime_of("X.MOV"), Some("video/mp4"));
        assert_eq!(mime_of("a.m4a"), Some("audio/mp4"));
        let p = media_file(&dir, "s.mp3", 5);
        let first = m.open(&p).unwrap();
        let second = m.open(&p).unwrap();
        for _ in 2..KEEP {
            m.open(&p).unwrap();
        }
        // the first is used again, so one more token pushes out the second (least recently used)
        std::thread::sleep(std::time::Duration::from_millis(5));
        let url = |id: &str| format!("http://novamedia.localhost/{id}");
        assert_eq!(
            get(&m, &url(&first.id), None, Method::GET).status(),
            StatusCode::PARTIAL_CONTENT
        );
        m.open(&p).unwrap();
        assert_eq!(
            get(&m, &url(&first.id), None, Method::GET).status(),
            StatusCode::PARTIAL_CONTENT
        );
        assert_eq!(
            get(&m, &url(&second.id), None, Method::GET).status(),
            StatusCode::NOT_FOUND
        );
    }
}
