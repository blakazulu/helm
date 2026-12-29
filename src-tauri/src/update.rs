//! Update check and in-app update (docs/superpowers/specs/2026-12-02-update-check-design.md).
//!
//! One anonymous request to GitHub's latest release at start, a download that only runs after both its size and its
//! SHA-256 match what GitHub lists, and the per-user NSIS installer started outside Nova's kill-on-close job. The
//! first half of this file is pure (parsing, comparing, the host rule) so it is tested without a network.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The largest installer Nova will download.
pub const MAX_SIZE: u64 = 64 * 1024 * 1024;

/// A newer release Nova can install: what the popup shows and what the download checks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Offer {
    /// `0.11.3` (the tag without its `v`).
    pub version: String,
    /// What changed (the release notes' bullets), for the popup's scrolling list.
    pub notes: Vec<String>,
    /// The installer's size in bytes, as GitHub lists it.
    pub size: u64,
    /// The same changes in full, by heading, for the "What's new" sheet.
    #[serde(default)]
    pub changes: Vec<Section>,
    /// Where GitHub serves the installer.
    pub url: String,
    /// The installer's SHA-256 as GitHub lists it, 64 lowercase hex characters.
    pub sha256: String,
}

/// `x.y.z` made of digits only, else None.
fn plain_version(s: &str) -> Option<(u64, u64, u64)> {
    let mut parts = s.split('.');
    let mut next = || {
        let p = parts.next()?;
        if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        p.parse::<u64>().ok()
    };
    let v = (next()?, next()?, next()?);
    parts.next().is_none().then_some(v)
}

/// True when `tag` (`v0.11.3`) is a plain version newer than `current` (`0.11.2`). Pre-releases, short versions and
/// anything else that is not exactly `vX.Y.Z` are never newer.
pub fn is_newer(current: &str, tag: &str) -> bool {
    match (plain_version(current), tag.strip_prefix('v').and_then(plain_version)) {
        (Some(c), Some(t)) => t > c,
        _ => false,
    }
}

const NOTES_HEADING: &str = "## Changes in this version";

/// One line of at most `max` characters, cut on a word.
fn shorten(s: &str, max: usize) -> String {
    let one = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= max {
        return one;
    }
    let cut: String = one.chars().take(max.saturating_sub(3)).collect();
    let cut = match cut.rfind(' ') {
        Some(i) if i > 20 => &cut[..i],
        _ => cut.as_str(),
    };
    format!("{}...", cut.trim_end())
}

/// The bullets (at most 20) under `## Changes in this version` in the release notes (written by `notes()` in
/// tools/release-check.mjs: keep the two in step); a very long one is shortened. Empty when the section is missing.
pub fn notes_from(body: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut inside = false;
    for line in body.lines() {
        let line = line.trim_end();
        if line == NOTES_HEADING {
            inside = true;
        } else if inside && line.starts_with("## ") {
            break;
        } else if inside && let Some(b) = line.strip_prefix("- ") {
            let b = shorten(&b.replace("**", "").replace('`', ""), 600);
            if !b.is_empty() {
                out.push(b);
                if out.len() == 20 {
                    break;
                }
            }
        }
    }
    out
}

/// One heading of a release's changes (`Added`, `Fixed`) and its bullets, in full.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Section {
    pub title: String,
    pub items: Vec<String>,
}

/// One released version in Nova's changelog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Release {
    pub version: String,
    pub date: String,
    pub changes: Vec<Section>,
}

/// A changelog line as plain text: no bold or code marks, a link is its words.
fn plain(s: &str) -> String {
    let s = s.replace("**", "").replace('`', "");
    let mut out = String::new();
    let mut rest = s.as_str();
    while let Some(open) = rest.find('[') {
        let Some(mid) = rest[open..].find("](").map(|i| open + i) else {
            break;
        };
        let Some(end) = rest[mid..].find(')').map(|i| mid + i) else {
            break;
        };
        out.push_str(&rest[..open]);
        out.push_str(&rest[open + 1..mid]);
        rest = &rest[end + 1..];
    }
    out.push_str(rest);
    out
}

/// Adds one line of a release to its sections: a `###` heading, a bullet, or the indented rest of a bullet.
fn section_line(out: &mut Vec<Section>, line: &str) {
    if let Some(t) = line.strip_prefix("### ") {
        out.push(Section { title: plain(t.trim()), items: Vec::new() });
    } else if let Some(b) = line.strip_prefix("- ") {
        if out.is_empty() {
            out.push(Section { title: "Changes".into(), items: Vec::new() });
        }
        if let Some(s) = out.last_mut() {
            s.items.push(plain(b.trim()));
        }
    } else if line.starts_with("  ")
        && !line.trim().is_empty()
        && let Some(item) = out.last_mut().and_then(|s| s.items.last_mut())
    {
        item.push(' ');
        item.push_str(&plain(line.trim().trim_start_matches("- ")));
    }
}

/// Everything under `## Changes in this version` in the release notes, for the "What's new" sheet.
pub fn changes_from(body: &str) -> Vec<Section> {
    let mut out = Vec::new();
    let mut inside = false;
    for line in body.lines() {
        let line = line.trim_end();
        if line == NOTES_HEADING {
            inside = true;
        } else if inside && (line.starts_with("## ") || line.starts_with("All versions:")) {
            break;
        } else if inside {
            section_line(&mut out, line);
        }
    }
    out.retain(|s| !s.items.is_empty());
    out
}

/// The released versions in a Keep a Changelog file, newest first as written. `Unreleased` is left out.
pub fn releases_from(text: &str) -> Vec<Release> {
    let mut out: Vec<Release> = Vec::new();
    let mut inside = false;
    for line in text.lines() {
        let line = line.trim_end();
        if let Some(head) = line.strip_prefix("## ") {
            let found = head.strip_prefix('[').and_then(|h| h.split_once(']'));
            inside = false;
            if let Some((version, rest)) = found
                && plain_version(version).is_some()
            {
                let date = rest.trim_start_matches([' ', '-']).to_string();
                out.push(Release { version: version.into(), date, changes: Vec::new() });
                inside = true;
            }
        } else if inside && let Some(r) = out.last_mut() {
            section_line(&mut r.changes, line);
        }
    }
    for r in &mut out {
        r.changes.retain(|s| !s.items.is_empty());
    }
    out
}

/// Nova's own changelog, built into the program, so past versions show without a network.
pub fn changelog() -> Vec<Release> {
    releases_from(include_str!("../../CHANGELOG.md"))
}

/// The offer in GitHub's latest-release JSON, or None: not newer than `current`, a draft or pre-release, no
/// installer for that version, no size, a size over [`MAX_SIZE`], or no usable `sha256:` digest. A release without a
/// digest is never offered, because nothing could check the download.
pub fn offer_from(json: &str, current: &str) -> Option<Offer> {
    let v: Value = serde_json::from_str(json).ok()?;
    let flag = |k: &str| v.get(k).and_then(Value::as_bool).unwrap_or(false);
    if flag("draft") || flag("prerelease") {
        return None;
    }
    let tag = v.get("tag_name")?.as_str()?;
    if !is_newer(current, tag) {
        return None;
    }
    let version = tag.strip_prefix('v')?;
    let name = format!("Nova_{version}_x64-setup.exe");
    let asset = v.get("assets")?.as_array()?.iter().find(|a| a.get("name").and_then(Value::as_str) == Some(name.as_str()))?;
    let size = asset.get("size")?.as_u64()?;
    if size == 0 || size > MAX_SIZE {
        return None;
    }
    let hex = asset.get("digest")?.as_str()?.strip_prefix("sha256:")?;
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(Offer {
        version: version.to_string(),
        notes: notes_from(v.get("body").and_then(Value::as_str).unwrap_or("")),
        changes: changes_from(v.get("body").and_then(Value::as_str).unwrap_or("")),
        size,
        url: asset.get("browser_download_url")?.as_str()?.to_string(),
        sha256: hex.to_ascii_lowercase(),
    })
}

/// Where a request or a redirect may go.
#[derive(Debug, Clone)]
pub struct Policy {
    /// Refuse plain `http` (always true outside the tests).
    pub https_only: bool,
    /// Hosts allowed besides GitHub's, on any port (the tests' local server).
    pub extra_hosts: Vec<String>,
    /// Also allow `api.github.com` (the release check only, never a download).
    pub allow_api: bool,
}

impl Policy {
    /// GitHub only, over HTTPS.
    pub fn real() -> Policy {
        Policy { https_only: true, extra_hosts: Vec::new(), allow_api: false }
    }

    /// For the release check: GitHub's API host is allowed too.
    pub fn for_check() -> Policy {
        Policy { allow_api: true, ..Policy::real() }
    }
}

/// True when `url` may be requested: `https` to `github.com` or `*.githubusercontent.com` on the default port,
/// with no user name in it, or a host the policy names. Anything else is refused before a request is made.
pub fn host_allowed(url: &str, policy: &Policy) -> bool {
    let Some((scheme, rest)) = url.split_once("://") else { return false };
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "https" && !(scheme == "http" && !policy.https_only) {
        return false;
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') || authority.contains('[') {
        return false;
    }
    let (host, port) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    let host = host.to_ascii_lowercase();
    if policy.extra_hosts.iter().any(|h| h.eq_ignore_ascii_case(&host)) {
        return port.is_none_or(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    }
    let default_port = if scheme == "https" { "443" } else { "80" };
    if port.is_some_and(|p| p != default_port) {
        return false;
    }
    host == "github.com"
        || (policy.allow_api && host == "api.github.com")
        || host.strip_suffix(".githubusercontent.com").is_some_and(|label| !label.is_empty())
}

/// When the installer runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallMode {
    /// Update now: silent, update mode, and start Nova again (as the signed-in user, never elevated).
    Now,
    /// Update on next close: silent, update mode, and do not start Nova again.
    OnClose,
}

/// The NSIS installer's arguments. `/UPDATE` makes it refuse a downgrade; `/R` starts Nova again afterwards.
pub fn installer_args(mode: InstallMode) -> Vec<&'static str> {
    match mode {
        InstallMode::Now => vec!["/S", "/UPDATE", "/R"],
        InstallMode::OnClose => vec!["/S", "/UPDATE"],
    }
}

// ---- the request and the download ----

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use sha2::{Digest, Sha256};

/// Whether the file on disk still has the size and SHA-256 the offer lists (checked again right before it runs: the
/// folder is writable by the user's other programs).
pub fn file_matches(file: &Path, sha256: &str, size: u64) -> bool {
    let Ok(mut f) = std::fs::File::open(file) else { return false };
    if f.metadata().map(|m| m.len()).ok() != Some(size) {
        return false;
    }
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        match f.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return false,
        }
    }
    let hex: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    hex == sha256.to_ascii_lowercase()
}

/// Redirects followed per request (each one is checked against the [`Policy`]).
const MAX_REDIRECTS: usize = 5;
/// The latest-release JSON is a few KB; anything bigger is not it.
const MAX_JSON: u64 = 1024 * 1024;

/// Why the check did not give an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckError {
    /// GitHub could not be reached.
    Network,
    /// GitHub answered with something that is not a release (an error, a rate limit, HTML, broken JSON, a huge body),
    /// or the address is not allowed.
    Bad,
}

/// Why a download did not become a file Nova may run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadError {
    /// The offer or a redirect is not allowed (host, scheme, version, size or digest not usable).
    Refused,
    /// The download did not arrive.
    Network,
    /// The server answered, but not with the file (an error page, a missing file, a proxy's refusal).
    Status,
    /// The size is not the one GitHub lists.
    Size,
    /// The SHA-256 is not the one GitHub lists.
    Checksum,
    /// The person cancelled.
    Cancelled,
    /// The file could not be written.
    Disk,
}

impl DownloadError {
    /// The word the page gets.
    pub fn code(&self) -> &'static str {
        match self {
            DownloadError::Refused => "refused",
            // the update popup has one word for both
            DownloadError::Network | DownloadError::Status => "network",
            DownloadError::Size => "size",
            DownloadError::Checksum => "checksum",
            DownloadError::Cancelled => "cancelled",
            DownloadError::Disk => "disk",
        }
    }
}

enum Fetch {
    Refused,
    Network,
}

/// A client that never follows a redirect by itself (this file does, hop by hop), uses Windows' own TLS and sends
/// only a user agent of `Nova`: no version, no identifier.
fn agent(policy: &Policy, total: Duration) -> ureq::Agent {
    ureq::Agent::config_builder()
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .https_only(policy.https_only)
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        )
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(total))
        // a stalled connection ends (and so does Cancel's wait) instead of hanging for the whole limit
        .timeout_recv_body(Some(Duration::from_secs(30)))
        .user_agent("Nova")
        .build()
        .into()
}

/// GET `url`, following at most [`MAX_REDIRECTS`] redirects, each checked with [`host_allowed`] before it is requested.
fn get(agent: &ureq::Agent, url: &str, policy: &Policy) -> Result<ureq::http::Response<ureq::Body>, Fetch> {
    let mut url = url.to_string();
    for _ in 0..=MAX_REDIRECTS {
        if !host_allowed(&url, policy) {
            return Err(Fetch::Refused);
        }
        let resp = agent.get(&url).call().map_err(|_| Fetch::Network)?;
        if matches!(resp.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            let loc = resp.headers().get("location").and_then(|v| v.to_str().ok()).ok_or(Fetch::Refused)?;
            url = loc.to_string();
            continue;
        }
        return Ok(resp);
    }
    Err(Fetch::Refused)
}

/// Asks `api_url` (GitHub's latest release) whether there is a newer Nova than `current`. A repository without a
/// release (404) is "nothing newer". Anything that is not a release is [`CheckError::Bad`].
pub fn check(api_url: &str, current: &str, policy: &Policy) -> Result<Option<Offer>, CheckError> {
    let agent = agent(policy, Duration::from_secs(15));
    let mut resp = get(&agent, api_url, policy).map_err(|e| match e {
        Fetch::Refused => CheckError::Bad,
        Fetch::Network => CheckError::Network,
    })?;
    match resp.status().as_u16() {
        200 => {}
        404 => return Ok(None),
        _ => return Err(CheckError::Bad),
    }
    let body = resp.body_mut().with_config().limit(MAX_JSON).read_to_string().map_err(|_| CheckError::Bad)?;
    serde_json::from_str::<Value>(&body).map_err(|_| CheckError::Bad)?;
    Ok(offer_from(&body, current))
}

fn lower_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Downloads the offer's installer into `dir` as `Nova_<version>_x64-setup.exe`. The file exists only when its length
/// equals the listed size and its SHA-256 equals the listed digest; on any error nothing is left behind. `progress`
/// gets the bytes so far; `cancel` stops it between reads. The offer is checked again here (it may come from the page).
pub fn download(
    offer: &Offer,
    dir: &Path,
    policy: &Policy,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64),
) -> Result<PathBuf, DownloadError> {
    let wanted = offer.sha256.len() == 64 && offer.sha256.bytes().all(|b| b.is_ascii_hexdigit());
    if plain_version(&offer.version).is_none() || !wanted || offer.size == 0 || offer.size > MAX_SIZE || !host_allowed(&offer.url, policy) {
        return Err(DownloadError::Refused);
    }
    std::fs::create_dir_all(dir).map_err(|_| DownloadError::Disk)?;
    let name = format!("Nova_{}_x64-setup.exe", offer.version);
    let part = dir.join(format!("{name}.part"));
    let done = dir.join(&name);
    let result = fetch_to(offer, &part, policy, cancel, progress).and_then(|()| {
        let _ = std::fs::remove_file(&done);
        std::fs::rename(&part, &done).map_err(|_| DownloadError::Disk)
    });
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result.map(|()| done)
}

fn fetch_to(offer: &Offer, part: &Path, policy: &Policy, cancel: &AtomicBool, progress: &mut dyn FnMut(u64)) -> Result<(), DownloadError> {
    fetch_pinned(&offer.url, offer.size, &offer.sha256, part, policy, cancel, progress)
}

/// Downloads `url` into `part`, which then has exactly `size` bytes with the SHA-256 `sha256` (an error otherwise; the
/// caller removes `part`). Every address and redirect is checked with [`host_allowed`] before it is requested; a body
/// longer than `size` stops at once. `progress` gets the bytes so far; `cancel` stops it between reads. Also the wake
/// word's model files (nova_wake.rs), whose size and hash Nova pins.
pub fn fetch_pinned(
    url: &str,
    size: u64,
    sha256: &str,
    part: &Path,
    policy: &Policy,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64),
) -> Result<(), DownloadError> {
    if !host_allowed(url, policy) {
        return Err(DownloadError::Refused);
    }
    let agent = agent(policy, Duration::from_secs(900));
    let mut resp = get(&agent, url, policy).map_err(|e| match e {
        Fetch::Refused => DownloadError::Refused,
        Fetch::Network => DownloadError::Network,
    })?;
    if resp.status().as_u16() != 200 {
        return Err(DownloadError::Status);
    }
    let declared = resp.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok());
    if declared.is_some_and(|n| n != size) {
        return Err(DownloadError::Size);
    }
    let mut file = std::fs::File::create(part).map_err(|_| DownloadError::Disk)?;
    let mut reader = resp.body_mut().as_reader();
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(DownloadError::Cancelled);
        }
        let n = reader.read(&mut buf).map_err(|_| DownloadError::Network)?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > size {
            return Err(DownloadError::Size);
        }
        hasher.update(&buf[..n]);
        file.write_all(&buf[..n]).map_err(|_| DownloadError::Disk)?;
        progress(total);
    }
    file.flush().map_err(|_| DownloadError::Disk)?;
    drop(file);
    if total != size {
        return Err(DownloadError::Size);
    }
    if lower_hex(&hasher.finalize()) != sha256.to_ascii_lowercase() {
        return Err(DownloadError::Checksum);
    }
    Ok(())
}

/// Empties `dir` (the updates folder) and leaves the folder. A missing folder is nothing to do.
pub fn clean(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let p = e.path();
        let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
    }
}

// ---- what the commands use ----

use std::ffi::OsString;
use std::sync::{Arc, Mutex};

use crate::e2e;

/// GitHub's latest-release address for Nova.
const API_URL: &str = "https://api.github.com/repos/blakazulu/nova/releases/latest";

/// Whether to ask GitHub now. A manual check (Settings > About and logs > Check now) always asks. At start it asks only when
/// the switch is on, and never in a debug build (`cargo tauri dev`) unless the tests gave an address.
pub fn should_check(enabled: bool, manual: bool, debug_build: bool, has_override: bool) -> bool {
    manual || (enabled && (!debug_build || has_override))
}

/// An override from the environment counts only in sandbox mode (the tests), never in the user's Nova.
pub fn sandbox_only(active: bool, value: Option<String>) -> Option<String> {
    if active { value.filter(|v| !v.is_empty()) } else { None }
}

/// The address to ask and what it may redirect to: GitHub's, or the tests' local server.
pub fn endpoint(over: Option<String>) -> (String, Policy) {
    match over {
        Some(url) => (url, Policy { https_only: false, extra_hosts: vec!["127.0.0.1".to_string()], allow_api: false }),
        None => (API_URL.to_string(), Policy::for_check()),
    }
}

/// What to run for the installer: the file itself, or (sandbox tests only) a stand-in program that is given the
/// file first and then the installer's arguments.
pub fn launch_plan(file: &Path, mode: InstallMode, run: Option<&str>) -> (OsString, Vec<OsString>) {
    let args = installer_args(mode);
    match run {
        Some(program) => {
            let mut all = vec![file.as_os_str().to_os_string()];
            all.extend(args.iter().map(OsString::from));
            (OsString::from(program), all)
        }
        None => (file.as_os_str().to_os_string(), args.iter().map(OsString::from).collect()),
    }
}

/// Starts the installer and does not wait for it. It runs detached and in no job of Nova's, so it keeps going when
/// Nova closes (every child of Nova's kill-on-close job ends with Nova; this one is never put in it).
pub fn start_installer(file: &Path, mode: InstallMode) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    let run = sandbox_only(e2e::active(), std::env::var("NOVA_UPDATE_RUN").ok());
    let (program, args) = launch_plan(file, mode, run.as_deref());
    // Nova usually runs as administrator; the installer is per-user and must not inherit that token (a program of the
    // user's could have swapped the file). Never in sandbox mode, and never falling back to the admin token.
    if run.is_none() && !e2e::active() && crate::admin::is_elevated() {
        let line = format!("\"{}\" {}", file.display(), args.iter().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" "));
        return crate::admin::spawn_as_desktop_user(file.as_os_str(), &line, file.parent().map(|d| d.as_os_str()))
            .map_err(|e| format!("could not start the installer without admin rights: {e}"));
    }
    std::process::Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("could not start the installer: {e}"))
}

#[derive(Default)]
struct Inner {
    /// The offer the last check found. The download uses this copy, never one from the page.
    offer: Option<Offer>,
    /// The downloaded, checked installer.
    file: Option<PathBuf>,
    /// Install it when Nova closes.
    scheduled: bool,
}

/// What the update commands share. Managed by the app.
#[derive(Default)]
pub struct UpdateState {
    inner: Mutex<Inner>,
    cancel: Arc<AtomicBool>,
    downloading: AtomicBool,
}

impl UpdateState {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn offer(&self) -> Option<Offer> {
        self.lock().offer.clone()
    }

    /// Remembers the offer. A different offer than before forgets the old file and its schedule.
    pub fn set_offer(&self, offer: Offer) {
        let mut i = self.lock();
        if i.offer.as_ref() != Some(&offer) {
            i.file = None;
            i.scheduled = false;
        }
        i.offer = Some(offer);
    }

    #[cfg(test)]
    pub fn file(&self) -> Option<PathBuf> {
        self.lock().file.clone()
    }

    pub fn set_file(&self, file: PathBuf) {
        self.lock().file = Some(file);
    }

    pub fn schedule(&self, on: bool) {
        self.lock().scheduled = on;
    }

    /// The installer to run when Nova closes: only when scheduled, and only while the file is still there.
    pub fn take_scheduled_file(&self) -> Option<PathBuf> {
        let i = self.lock();
        if !i.scheduled {
            return None;
        }
        let file = i.file.clone().filter(|f| f.is_file())?;
        let o = i.offer.as_ref()?;
        file_matches(&file, &o.sha256, o.size).then_some(file)
    }

    /// The downloaded installer, only while it still matches the offer's size and checksum.
    pub fn verified_file(&self) -> Option<PathBuf> {
        let i = self.lock();
        let file = i.file.clone().filter(|f| f.is_file())?;
        let o = i.offer.as_ref()?;
        file_matches(&file, &o.sha256, o.size).then_some(file)
    }

    /// Asks a running download to stop.
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }

    pub fn cancel_flag(&self) -> Arc<AtomicBool> {
        self.cancel.clone()
    }

    /// A new download starts with the flag down.
    /// A new download starts with the flag down. False when one is already running (two would write one file).
    pub fn begin_download(&self) -> bool {
        if self.downloading.swap(true, Ordering::SeqCst) {
            return false;
        }
        self.cancel.store(false, Ordering::SeqCst);
        true
    }

    pub fn end_download(&self) {
        self.downloading.store(false, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12";

    fn release(tag: &str, asset: &str, digest: &str, size: u64, body: &str) -> String {
        serde_json::json!({
            "tag_name": tag,
            "draft": false,
            "prerelease": false,
            "body": body,
            "assets": [
                {"name": "SHA256SUMS.txt", "size": 92, "browser_download_url": "https://github.com/blakazulu/nova/releases/download/x/SHA256SUMS.txt", "digest": format!("sha256:{HEX}")},
                {"name": asset, "size": size, "browser_download_url": format!("https://github.com/blakazulu/nova/releases/download/{tag}/{asset}"), "digest": digest},
            ],
        })
        .to_string()
    }

    /// The release notes exactly as `notes()` in tools/release-check.mjs writes them (the part the popup reads).
    fn notes_body(bullets: &[&str]) -> String {
        format!(
            "Nova for Windows 10 and 11. Download `Nova_0.11.3_x64-setup.exe` below and run it.\n\n## Before you install\n\n- **The installer is not signed**, so Windows may warn.\n\n## Changes in this version\n\n{}\n\nAll versions: [CHANGELOG.md](https://github.com/blakazulu/nova/blob/v0.11.3/CHANGELOG.md)\n",
            bullets.join("\n")
        )
    }

    /// A release holds the installer three times: the versioned name is the one the update check takes, also when the
    /// copy under the fixed name (the website's direct link) and the old app's name come first in the list.
    #[test]
    fn the_versioned_installer_is_taken_from_a_release_with_copies() {
        let asset = |name: &str| serde_json::json!({"name": name, "size": 10, "browser_download_url": format!("https://github.com/blakazulu/nova/releases/download/v0.11.3/{name}"), "digest": format!("sha256:{HEX}")});
        let json = serde_json::json!({
            "tag_name": "v0.11.3",
            "draft": false,
            "prerelease": false,
            "body": "",
            "assets": [asset("Helm_0.11.3_x64-setup.exe"), asset("Nova-setup.exe"), asset("Nova_0.11.3_x64-setup.exe"), asset("SHA256SUMS.txt")],
        })
        .to_string();
        let offer = offer_from(&json, "0.11.2").expect("an offer");
        assert_eq!(offer.url, "https://github.com/blakazulu/nova/releases/download/v0.11.3/Nova_0.11.3_x64-setup.exe");
    }

    #[test]
    fn newer_only_for_plain_versions() {
        assert!(is_newer("0.11.2", "v0.11.3"));
        assert!(is_newer("0.11.2", "v0.12.0"));
        assert!(is_newer("0.11.2", "v1.0.0"));
        assert!(is_newer("0.11.9", "v0.11.10"));
        assert!(!is_newer("0.11.2", "v0.11.2"));
        assert!(!is_newer("0.11.2", "v0.11.1"));
        for bad in ["v0.11", "v0.11.3-rc1", "0.11.3", "latest", "", "v", "v0.11.3.1", "v0.11.x", "v-1.0.0", "v0.11.3 "] {
            assert!(!is_newer("0.11.2", bad), "{bad:?} must be ignored");
        }
        assert!(!is_newer("not a version", "v0.11.3"));
    }

    #[test]
    fn notes_are_the_bullets_under_the_changes_heading() {
        let long = format!("A very long line {}", "that goes on ".repeat(60));
        let body = notes_body(&["- First change", "- Second change", &format!("- {long}"), "- Fourth change"]);
        let notes = notes_from(&body);
        assert_eq!(notes.len(), 4);
        assert_eq!(notes[0], "First change");
        assert_eq!(notes[1], "Second change");
        assert!(notes[2].chars().count() <= 600, "{}", notes[2]);
        assert!(notes[2].ends_with("..."));
        assert!(notes[2].starts_with("A very long line"));
        assert!(!notes[2].ends_with(' '));
        assert!(notes_from("Nova for Windows.\n\n## Before you install\n\n- not a change\n").is_empty());
        assert!(notes_from("").is_empty());
        assert_eq!(notes_from(&notes_body(&["- x"; 30])).len(), 20);
        // only bullets: prose and sub-headings under the heading are not notes, and the next heading ends the part
        let mixed = "## Changes in this version\n\n### Fixed\n\nsome prose\n\n- A fix\n\n## Other\n\n- not this one\n";
        assert_eq!(notes_from(mixed), vec!["A fix".to_string()]);
    }

    #[test]
    fn offer_needs_the_installer_and_its_digest() {
        let ok = release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("sha256:{HEX}"), 4_489_980, &notes_body(&["- A fix"]));
        let offer = offer_from(&ok, "0.11.2").expect("an offer");
        assert_eq!(offer.version, "0.11.3");
        assert_eq!(offer.size, 4_489_980);
        assert_eq!(offer.sha256, HEX);
        assert_eq!(offer.notes, vec!["A fix".to_string()]);
        assert_eq!(offer.url, "https://github.com/blakazulu/nova/releases/download/v0.11.3/Nova_0.11.3_x64-setup.exe");
        // an uppercase digest is accepted and kept lowercase
        let up = release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("sha256:{}", HEX.to_uppercase()), 10, "");
        assert_eq!(offer_from(&up, "0.11.2").unwrap().sha256, HEX);

        let none = |json: String| assert!(offer_from(&json, "0.11.2").is_none(), "{json}");
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", "", 10, ""));
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("md5:{HEX}"), 10, ""));
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", "sha256:abc", 10, ""));
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("sha256:{HEX}"), 64 * 1024 * 1024 + 1, ""));
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("sha256:{HEX}"), 0, ""));
        none(release("v0.11.3", "Nova_0.11.4_x64-setup.exe", &format!("sha256:{HEX}"), 10, ""));
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.zip", &format!("sha256:{HEX}"), 10, ""));
        none(release("v0.11.2", "Nova_0.11.2_x64-setup.exe", &format!("sha256:{HEX}"), 10, ""));
        none(release("v0.11.3-rc1", "Nova_0.11.3-rc1_x64-setup.exe", &format!("sha256:{HEX}"), 10, ""));
        none("{".to_string());
        none(String::new());
        none("<html>rate limited</html>".to_string());
        none(r#"{"message":"API rate limit exceeded"}"#.to_string());
        // a draft or a pre-release is never offered, even if it ever reached this function
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("sha256:{HEX}"), 10, "").replace("\"draft\":false", "\"draft\":true"));
        none(release("v0.11.3", "Nova_0.11.3_x64-setup.exe", &format!("sha256:{HEX}"), 10, "").replace("\"prerelease\":false", "\"prerelease\":true"));
    }

    #[test]
    fn hosts() {
        let real = Policy::real();
        for yes in [
            "https://github.com/x",
            "https://github.com/blakazulu/nova/releases/download/v0.11.3/Nova_0.11.3_x64-setup.exe",
            "https://objects.githubusercontent.com/x",
            "https://release-assets.githubusercontent.com/x?sig=1",
            "https://GitHub.com/x",
            "https://github.com:443/x",
        ] {
            assert!(host_allowed(yes, &real), "{yes} must be allowed");
        }
        for no in [
            "http://github.com/x",
            "https://github.com.evil.com/x",
            "https://evilgithubusercontent.com/x",
            "https://githubusercontent.com.evil.io/",
            "https://user@evil.com/",
            "https://github.com@evil.com/",
            "https://evil.com/github.com",
            "ftp://github.com/",
            "https://github.com:444/x",
            "https://api.github.com/x",
            "https://githubusercontent.com/x",
            "//github.com/x",
            "github.com/x",
            "",
        ] {
            assert!(!host_allowed(no, &real), "{no} must be refused");
        }
        let local = Policy { https_only: false, extra_hosts: vec!["127.0.0.1".into()], allow_api: false };
        assert!(host_allowed("http://127.0.0.1:5000/x", &local));
        assert!(host_allowed("https://github.com/x", &local));
        assert!(!host_allowed("http://127.0.0.2:5000/x", &local));
        assert!(!host_allowed("http://127.0.0.1:5000/x", &real));
    }

    #[test]
    fn installer_arguments() {
        assert_eq!(installer_args(InstallMode::Now), vec!["/S", "/UPDATE", "/R"]);
        assert_eq!(installer_args(InstallMode::OnClose), vec!["/S", "/UPDATE"]);
    }

    // ---- Task 2: the check and the download, against a tiny local server ----

    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;

    type Handler = Box<dyn Fn(&str, &mut TcpStream) + Send + Sync>;

    /// One response with a Content-Length that matches its body.
    fn http(status: &str, headers: &[(&str, &str)], body: &[u8]) -> Vec<u8> {
        let mut out = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n", body.len());
        for (k, v) in headers {
            out.push_str(&format!("{k}: {v}\r\n"));
        }
        out.push_str("\r\n");
        let mut bytes = out.into_bytes();
        bytes.extend_from_slice(body);
        bytes
    }

    struct Server {
        port: u16,
        hits: Arc<AtomicUsize>,
        stop: Arc<AtomicBool>,
    }

    impl Server {
        fn base(&self) -> String {
            format!("http://127.0.0.1:{}", self.port)
        }
    }

    impl Drop for Server {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            let _ = TcpStream::connect(("127.0.0.1", self.port));
        }
    }

    /// Starts a server on a free port; `make` gets the port (so a reply can name the server's own address).
    fn serve(make: impl FnOnce(u16) -> Handler) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handler: Arc<Handler> = Arc::new(make(port));
        let hits = Arc::new(AtomicUsize::new(0));
        let stop = Arc::new(AtomicBool::new(false));
        let (h2, s2) = (hits.clone(), stop.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                if s2.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(mut stream) = stream else { continue };
                let (handler, hits) = (handler.clone(), h2.clone());
                std::thread::spawn(move || {
                    let mut buf = Vec::new();
                    let mut byte = [0u8; 1];
                    while !buf.ends_with(b"\r\n\r\n") {
                        match stream.read(&mut byte) {
                            Ok(1) => buf.push(byte[0]),
                            _ => return,
                        }
                    }
                    hits.fetch_add(1, Ordering::SeqCst);
                    let line = String::from_utf8_lossy(&buf).lines().next().unwrap_or("").to_string();
                    let path = line.split(' ').nth(1).unwrap_or("/").to_string();
                    handler(&path, &mut stream);
                });
            }
        });
        Server { port, hits, stop }
    }

    fn local() -> Policy {
        Policy { https_only: false, extra_hosts: vec!["127.0.0.1".into()], allow_api: false }
    }

    fn scratch(name: &str) -> PathBuf {
        static N: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!("nova-update-test-{}-{}-{name}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sha_hex(bytes: &[u8]) -> String {
        Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
    }

    fn installer_bytes() -> Vec<u8> {
        (0..=255u8).cycle().take(300_000).collect()
    }

    fn offer_for(port: u16, path: &str, bytes: &[u8]) -> Offer {
        Offer {
            version: "0.11.3".into(),
            notes: vec![],
            changes: Vec::new(),
            size: bytes.len() as u64,
            url: format!("http://127.0.0.1:{port}{path}"),
            sha256: sha_hex(bytes),
        }
    }

    fn files_in(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir).map(|d| d.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default()
    }

    fn latest_json(port: u16, tag: &str) -> String {
        release(
            tag,
            &format!("Nova_{}_x64-setup.exe", &tag[1..]),
            &format!("sha256:{HEX}"),
            1000,
            &notes_body(&["- A fix"]),
        )
        .replace("https://github.com/blakazulu/nova/releases/download", &format!("http://127.0.0.1:{port}/dl"))
    }

    #[test]
    fn check_returns_the_offer_for_a_newer_release() {
        let s = serve(|port| Box::new(move |_p, st| { let _ = st.write_all(&http("200 OK", &[("Content-Type", "application/json")], latest_json(port, "v0.11.3").as_bytes())); }));
        let offer = check(&format!("{}/latest", s.base()), "0.11.2", &local()).unwrap().expect("an offer");
        assert_eq!(offer.version, "0.11.3");
        assert_eq!(offer.notes, vec!["A fix".to_string()]);
        assert!(offer.url.starts_with(&s.base()));
    }

    #[test]
    fn check_is_none_for_the_same_version_and_for_a_repo_without_releases() {
        let s = serve(|port| Box::new(move |_p, st| { let _ = st.write_all(&http("200 OK", &[], latest_json(port, "v0.11.3").as_bytes())); }));
        assert_eq!(check(&format!("{}/latest", s.base()), "0.11.3", &local()), Ok(None));
        assert_eq!(check(&format!("{}/latest", s.base()), "0.12.0", &local()), Ok(None));
        let none = serve(|_| Box::new(|_p, st| { let _ = st.write_all(&http("404 Not Found", &[], br#"{"message":"Not Found"}"#)); }));
        assert_eq!(check(&format!("{}/latest", none.base()), "0.11.2", &local()), Ok(None));
    }

    #[test]
    fn check_is_bad_for_403_html_empty_broken_json_and_a_huge_body() {
        let replies: Vec<(&str, Vec<u8>)> = vec![
            ("403", http("403 Forbidden", &[], br#"{"message":"API rate limit exceeded"}"#)),
            ("html", http("200 OK", &[], b"<html>Unicorn</html>")),
            ("empty", http("200 OK", &[], b"")),
            ("broken", http("200 OK", &[], b"{\"tag_name\":")),
            ("500", http("500 Internal Server Error", &[], b"oops")),
            ("huge", http("200 OK", &[], &vec![b' '; 2 * 1024 * 1024])),
        ];
        for (name, reply) in replies {
            let s = serve(move |_| Box::new(move |_p, st| { let _ = st.write_all(&reply); }));
            assert_eq!(check(&format!("{}/latest", s.base()), "0.11.2", &local()), Err(CheckError::Bad), "{name}");
        }
    }

    #[test]
    fn check_is_network_when_nothing_listens_and_refuses_other_hosts() {
        let port = { let l = TcpListener::bind("127.0.0.1:0").unwrap(); l.local_addr().unwrap().port() };
        assert_eq!(check(&format!("http://127.0.0.1:{port}/latest"), "0.11.2", &local()), Err(CheckError::Network));
        assert_eq!(check("https://example.com/latest", "0.11.2", &Policy::real()), Err(CheckError::Bad));
        assert_eq!(check("http://127.0.0.1:1/latest", "0.11.2", &Policy::real()), Err(CheckError::Bad));
    }

    #[test]
    fn download_checks_the_digest_and_size_then_returns_the_file() {
        let bytes = installer_bytes();
        let body = bytes.clone();
        let s = serve(move |_| Box::new(move |_p, st| { let _ = st.write_all(&http("200 OK", &[], &body)); }));
        let dir = scratch("ok");
        let mut last = 0u64;
        let file = download(&offer_for(s.port, "/a.exe", &bytes), &dir, &local(), &AtomicBool::new(false), &mut |n| last = n).unwrap();
        assert_eq!(file.file_name().unwrap().to_string_lossy(), "Nova_0.11.3_x64-setup.exe");
        assert_eq!(std::fs::read(&file).unwrap(), bytes);
        assert_eq!(last, bytes.len() as u64);
        assert_eq!(files_in(&dir), vec!["Nova_0.11.3_x64-setup.exe".to_string()]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_refuses_a_wrong_digest_and_deletes_the_file() {
        let bytes = installer_bytes();
        let body = bytes.clone();
        let s = serve(move |_| Box::new(move |_p, st| { let _ = st.write_all(&http("200 OK", &[], &body)); }));
        let dir = scratch("digest");
        let mut offer = offer_for(s.port, "/a.exe", &bytes);
        offer.sha256 = sha_hex(b"something else");
        assert_eq!(download(&offer, &dir, &local(), &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Checksum));
        assert!(files_in(&dir).is_empty(), "{:?}", files_in(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_refuses_a_short_and_a_long_body_and_a_bigger_content_length() {
        let bytes = installer_bytes();
        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("short", http("200 OK", &[], &bytes[..bytes.len() - 10])),
            ("long", http("200 OK", &[], &[bytes.clone(), vec![7u8; 100]].concat())),
            ("empty", http("200 OK", &[], b"")),
        ];
        for (name, reply) in cases {
            let s = serve(move |_| Box::new(move |_p, st| { let _ = st.write_all(&reply); }));
            let dir = scratch(name);
            assert_eq!(download(&offer_for(s.port, "/a.exe", &bytes), &dir, &local(), &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Size), "{name}");
            assert!(files_in(&dir).is_empty(), "{name}: {:?}", files_in(&dir));
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn download_refuses_a_redirect_to_another_host_and_too_many_redirects() {
        let bytes = installer_bytes();
        let s = serve(|_| Box::new(|_p, st| { let _ = st.write_all(&http("302 Found", &[("Location", "https://evil.example/Nova.exe")], b"")); }));
        let dir = scratch("redir");
        assert_eq!(download(&offer_for(s.port, "/a.exe", &bytes), &dir, &local(), &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Refused));
        assert!(files_in(&dir).is_empty());
        let looping = serve(|port| Box::new(move |_p, st| { let _ = st.write_all(&http("302 Found", &[("Location", &format!("http://127.0.0.1:{port}/again"))], b"")); }));
        assert_eq!(download(&offer_for(looping.port, "/a.exe", &bytes), &dir, &local(), &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Refused));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_follows_a_redirect_on_an_allowed_host() {
        let bytes = installer_bytes();
        let body = bytes.clone();
        let s = serve(move |port| {
            Box::new(move |p, st| {
                if p == "/a.exe" {
                    let _ = st.write_all(&http("302 Found", &[("Location", &format!("http://127.0.0.1:{port}/real"))], b""));
                } else {
                    let _ = st.write_all(&http("200 OK", &[], &body));
                }
            })
        });
        let dir = scratch("follow");
        let file = download(&offer_for(s.port, "/a.exe", &bytes), &dir, &local(), &AtomicBool::new(false), &mut |_| {}).unwrap();
        assert_eq!(std::fs::read(file).unwrap(), bytes);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_stops_when_cancelled_and_leaves_nothing() {
        let bytes = installer_bytes();
        let n = bytes.len();
        let s = serve(move |_| {
            Box::new(move |_p, st| {
                let _ = st.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {n}\r\nConnection: close\r\n\r\n").as_bytes());
                for _ in 0..200 {
                    if st.write_all(&[1u8; 1000]).is_err() {
                        return;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(15));
                }
            })
        });
        let dir = scratch("cancel");
        let cancel = AtomicBool::new(false);
        let r = download(&offer_for(s.port, "/a.exe", &bytes), &dir, &local(), &cancel, &mut |got| {
            if got > 0 {
                cancel.store(true, Ordering::SeqCst);
            }
        });
        assert_eq!(r, Err(DownloadError::Cancelled));
        assert!(files_in(&dir).is_empty(), "{:?}", files_in(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_refuses_http_when_https_only_without_a_request() {
        let bytes = installer_bytes();
        let s = serve(|_| Box::new(|_p, st| { let _ = st.write_all(&http("200 OK", &[], b"x")); }));
        let dir = scratch("httpsonly");
        let policy = Policy { https_only: true, extra_hosts: vec!["127.0.0.1".into()], allow_api: false };
        assert_eq!(download(&offer_for(s.port, "/a.exe", &bytes), &dir, &policy, &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Refused));
        assert_eq!(s.hits.load(Ordering::SeqCst), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_refuses_a_made_up_offer_and_a_folder_it_cannot_use() {
        let bytes = installer_bytes();
        let dir = scratch("madeup");
        let mut o = offer_for(1, "/a.exe", &bytes);
        for bad in [
            Offer { version: "..\\..\\evil".into(), ..o.clone() },
            Offer { version: "0.11".into(), ..o.clone() },
            Offer { sha256: "zz".into(), ..o.clone() },
            Offer { size: MAX_SIZE + 1, ..o.clone() },
            Offer { size: 0, ..o.clone() },
            Offer { url: "https://github.com.evil.com/x".into(), ..o.clone() },
        ] {
            assert_eq!(download(&bad, &dir, &Policy::real(), &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Refused), "{bad:?}");
        }
        // a folder that cannot be made (a file is in its place)
        let blocker = dir.join("blocker");
        std::fs::write(&blocker, b"x").unwrap();
        let s = serve(|_| Box::new(|_p, st| { let _ = st.write_all(&http("200 OK", &[], b"x")); }));
        o = offer_for(s.port, "/a.exe", &bytes);
        assert_eq!(download(&o, &blocker, &local(), &AtomicBool::new(false), &mut |_| {}), Err(DownloadError::Disk));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_error_codes() {
        let codes: Vec<&str> = [DownloadError::Refused, DownloadError::Network, DownloadError::Size, DownloadError::Checksum, DownloadError::Cancelled, DownloadError::Disk]
            .iter()
            .map(|e| e.code())
            .collect();
        assert_eq!(codes, vec!["refused", "network", "size", "checksum", "cancelled", "disk"]);
    }

    #[test]
    fn clean_empties_the_folder_and_leaves_it() {
        let dir = scratch("clean");
        std::fs::write(dir.join("a.exe"), b"x").unwrap();
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("sub").join("b.part"), b"y").unwrap();
        clean(&dir);
        assert!(dir.is_dir());
        assert!(files_in(&dir).is_empty());
        clean(&dir.join("does-not-exist"));
        assert!(!dir.join("does-not-exist").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---- Task 3: when to check, where to ask, how the installer starts, what waits for the close ----

    #[test]
    fn should_check_matrix() {
        // (enabled, manual, debug_build, has_override) -> check?
        for enabled in [true, false] {
            for debug in [true, false] {
                for over in [true, false] {
                    assert!(should_check(enabled, true, debug, over), "a manual check always asks");
                }
            }
        }
        assert!(should_check(true, false, false, false), "release build, switch on");
        assert!(!should_check(false, false, false, false), "switch off");
        assert!(!should_check(false, false, false, true), "switch off, even with an override");
        assert!(!should_check(true, false, true, false), "a debug build does not check by itself");
        assert!(should_check(true, false, true, true), "a debug build with the test address does");
    }

    #[test]
    fn the_address_is_githubs_unless_the_sandbox_overrides_it() {
        let (url, policy) = endpoint(None);
        assert_eq!(url, "https://api.github.com/repos/blakazulu/nova/releases/latest");
        assert!(policy.https_only && policy.extra_hosts.is_empty());
        let (url, policy) = endpoint(Some("http://127.0.0.1:5000/latest".into()));
        assert_eq!(url, "http://127.0.0.1:5000/latest");
        assert!(!policy.https_only);
        assert_eq!(policy.extra_hosts, vec!["127.0.0.1".to_string()]);
        // the overrides count only in sandbox mode
        assert_eq!(sandbox_only(true, Some("x".into())), Some("x".to_string()));
        assert_eq!(sandbox_only(false, Some("x".into())), None);
        assert_eq!(sandbox_only(true, Some(String::new())), None);
        assert_eq!(sandbox_only(true, None), None);
    }

    #[test]
    fn the_installer_command_runs_the_override_only_when_given() {
        let file = Path::new("C:\\data\\updates\\Nova_0.11.3_x64-setup.exe");
        let (program, args) = launch_plan(file, InstallMode::Now, None);
        assert_eq!(program, file.as_os_str());
        assert_eq!(args, vec!["/S", "/UPDATE", "/R"]);
        let (program, args) = launch_plan(file, InstallMode::OnClose, Some("C:\\fake\\installer.cmd"));
        assert_eq!(program, std::ffi::OsString::from("C:\\fake\\installer.cmd"));
        let args: Vec<_> = args.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(args, vec![file.to_string_lossy().into_owned(), "/S".into(), "/UPDATE".into()]);
    }

    #[test]
    fn state_holds_the_offer_and_a_scheduled_file_only_while_both_are_true() {
        let st = UpdateState::default();
        assert!(st.offer().is_none() && st.take_scheduled_file().is_none());
        let o = offer_for(1, "/a.exe", b"x");
        st.set_offer(o.clone());
        assert_eq!(st.offer(), Some(o));
        let dir = scratch("state");
        let f = dir.join("Nova_0.11.3_x64-setup.exe");
        std::fs::write(&f, b"x").unwrap();
        st.set_file(f.clone());
        assert!(st.take_scheduled_file().is_none(), "downloaded but not scheduled");
        st.schedule(true);
        assert_eq!(st.take_scheduled_file(), Some(f.clone()));
        st.schedule(false);
        assert!(st.take_scheduled_file().is_none(), "unscheduled");
        st.schedule(true);
        std::fs::remove_file(&f).unwrap();
        assert!(st.take_scheduled_file().is_none(), "the file is gone");
        // a new offer forgets the old file
        std::fs::write(&f, b"x").unwrap();
        st.set_file(f);
        st.set_offer(offer_for(1, "/b.exe", b"y"));
        assert!(st.file().is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cancel_flag_is_reset_for_each_download() {
        let st = UpdateState::default();
        st.cancel();
        assert!(st.cancel_flag().load(Ordering::SeqCst));
        st.begin_download();
        assert!(!st.cancel_flag().load(Ordering::SeqCst));
    }

    // ---- fixes from the final review ----

    #[test]
    fn the_release_check_may_ask_api_github_com_but_a_download_may_not() {
        let check = Policy::for_check();
        let real = Policy::real();
        assert!(host_allowed("https://api.github.com/repos/blakazulu/nova/releases/latest", &check));
        assert!(!host_allowed("https://api.github.com/repos/blakazulu/nova/releases/latest", &real));
        assert!(!host_allowed("http://api.github.com/x", &check), "https only");
        assert!(!host_allowed("https://api.github.com:8443/x", &check));
        assert!(!host_allowed("https://evilapi.github.com.example.com/x", &check));
        let (url, policy) = endpoint(None);
        assert!(host_allowed(&url, &policy), "the real release address passes the real check policy");
    }

    #[test]
    fn file_matches_needs_the_same_size_and_checksum() {
        let dir = std::env::temp_dir().join(format!("nova-fm-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.exe");
        std::fs::write(&f, b"hello").unwrap();
        let sha = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
        assert!(file_matches(&f, sha, 5));
        assert!(file_matches(&f, &sha.to_ascii_uppercase(), 5));
        assert!(!file_matches(&f, sha, 6), "size");
        assert!(!file_matches(&f, &"0".repeat(64), 5), "checksum");
        std::fs::write(&f, b"hellO").unwrap();
        assert!(!file_matches(&f, sha, 5), "swapped content");
        assert!(!file_matches(&dir.join("none.exe"), sha, 5), "missing");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_second_download_is_refused_until_the_first_ends() {
        let st = UpdateState::default();
        assert!(st.begin_download());
        assert!(!st.begin_download());
        st.end_download();
        assert!(st.begin_download());
    }

    #[test]
    fn notes_lose_markdown_marks() {
        let body = "## Changes in this version\n\n- **Bold** and `code` here\n";
        assert_eq!(notes_from(body), vec!["Bold and code here".to_string()]);
    }

    #[test]
    fn changes_keep_headings_and_full_bullets() {
        let long = "x".repeat(900);
        let body = notes_body(&["### Added", "", &format!("- {long}"), "- A **bold** [link](https://x.example) and `code`", "  that goes on", "", "### Fixed", "", "- Second"]);
        let c = changes_from(&body);
        assert_eq!(c.len(), 2);
        assert_eq!(c[0].title, "Added");
        assert_eq!(c[0].items, vec![long.clone(), "A bold link and code that goes on".to_string()]);
        assert_eq!(c[1], Section { title: "Fixed".into(), items: vec!["Second".into()] });
        assert!(changes_from("no changes here").is_empty());
    }

    #[test]
    fn the_changelog_lists_released_versions_only() {
        let text = "# Changelog\n\n## [Unreleased]\n\n- not yet\n\n## [1.2.0] - 2026-01-02\n\n### Added\n\n- New\n\n## [1.1.0] - 2026-01-01\n\n- Old\n";
        let r = releases_from(text);
        assert_eq!(r.iter().map(|r| (r.version.as_str(), r.date.as_str())).collect::<Vec<_>>(), vec![("1.2.0", "2026-01-02"), ("1.1.0", "2026-01-01")]);
        assert_eq!(r[0].changes[0].items, vec!["New".to_string()]);
        assert_eq!(r[1].changes[0].title, "Changes");
    }

    #[test]
    fn the_built_in_changelog_has_this_version() {
        let all = changelog();
        let me = all.iter().find(|r| r.version == env!("CARGO_PKG_VERSION")).expect("this version is in CHANGELOG.md");
        assert!(!me.changes.is_empty());
    }
}
