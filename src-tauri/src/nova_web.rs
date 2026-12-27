//! Nova AI's web search with the user's own Tavily key.
//!
//! The key check (`GET /usage`): the answer's numbers (`parse_usage`), the reason a Test shows
//! (`test_with`), at most one Test per `TEST_EVERY` (`Gate`).
//!
//! The search (`POST /search`, `web_search_with`, the command `nova_web_search`): only the query
//! leaves Nova, and only what `query_ok` allows (no paths, key-like text, long codes or pasted
//! lines; cut to `QUERY_MAX`). The body asks for a basic search of `MAX_RESULTS` and nothing
//! extra (`request_body`: no answer, no raw content, no images, no favicons). Results are
//! untrusted data: `parse_found` cleans titles and snippets (`nova_live::clean_text`), keeps
//! http(s) links only (`nova_live::web_uri`) and never fetches a result page. Nova's own caps
//! (`Caps`: `PER_MIN` a minute, `PER_DAY` a Pacific day from the meter) refuse before the network.
//! Failures are fixed codes (`code_of`, `EGROUNDED`, `ENOKEY`, `EQUERY`, `ECAP:minute|day`,
//! `EUNREAD`, `ENET`); never a query, a result, a URL or the key in an error.
//!
//! The seam is `SearchApi`: `TavilyApi` on the network, `SandboxSearch` in sandbox mode, fakes
//! in the tests. The key goes only into the `Authorization: Bearer` header of a call to
//! `api.tavily.com` (no redirects followed), never into a URL, an error or the log. Logs (the
//! commands'): outcome words, HTTP statuses and counts.

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use crate::nova;
use crate::nova_live::{GROUND_TITLE, bidi_control, clean_text, hidden_mark, invisible, web_uri};

/// Tavily's usage endpoint (the key's and the account's credits this billing cycle).
pub const USAGE_URL: &str = "https://api.tavily.com/usage";
/// A key check waits this long for Tavily's whole answer.
pub const USAGE_WAIT: Duration = Duration::from_secs(10);
/// At most one key check per this long, per run (Tavily allows 10 usage calls per 10 minutes).
pub const TEST_EVERY: Duration = Duration::from_secs(10);
/// A key check asked for too soon after the last one.
pub const BUSY: &str = "EBUSY: wait a few seconds before testing the key again";
/// Most characters kept of the plan's name.
const PLAN_MAX: usize = 40;

/// Tavily's search endpoint.
pub const SEARCH_URL: &str = "https://api.tavily.com/search";
/// Most characters of a query sent.
pub const QUERY_MAX: usize = 200;
/// Most characters kept of a result's snippet.
pub const SNIPPET_MAX: usize = 300;
/// Results asked for and kept.
pub const MAX_RESULTS: usize = 5;
/// Nova's own caps: searches in any 60 s, and per Pacific day (the meter's day).
pub const PER_MIN: usize = 6;
pub const PER_DAY: u32 = 60;
/// A search waits this long for Tavily's whole answer.
pub const WAIT: Duration = Duration::from_secs(15);
/// The most bytes of a search answer read (5 results without raw content are a few KB).
const BODY_MAX: u64 = 512 * 1024;
/// Lines a query may have (more is pasted text, not a question).
const QUERY_LINES: usize = 3;
/// A run of this many key characters that looks like a code is a code or a key, never sent.
const TOKEN_RUN: usize = 32;
/// With at most this many separators, any letter and digit mix in such a run makes it a code.
const TOKEN_SEPS: usize = 2;
/// Characters in pieces that mix letters and digits that make such a run a code, whatever its
/// separators.
const TOKEN_MIXED: usize = 16;

/// The month's credits as Tavily reports them: the account's plan numbers, else the key's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Usage {
    pub used: Option<u64>,
    pub limit: Option<u64>,
    /// The plan's name (ASCII letters, digits and spaces only), or empty.
    pub plan: String,
}

/// Why a call to Tavily did not give an answer to read: its HTTP status, or no answer at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fail {
    Status(u16),
    Network,
}

/// A whole number from JSON (a float is rounded; a negative or missing one is `None`).
fn count(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_f64().filter(|f| f.is_finite() && *f >= 0.0).map(|f| f.round() as u64))
}

/// Tavily's `/usage` answer as `Usage`: `account.plan_usage` of `account.plan_limit` when the
/// plan has a limit, else `key.usage` of `key.limit`. Anything unreadable is `None` or empty.
pub fn parse_usage(body: &str) -> Usage {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let (acc, key) = (&v["account"], &v["key"]);
    let (used, limit) = match count(&acc["plan_limit"]) {
        Some(limit) => (count(&acc["plan_usage"]), Some(limit)),
        None => (count(&key["usage"]), count(&key["limit"])),
    };
    let plan: String = acc["current_plan"]
        .as_str()
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == ' ')
        .take(PLAN_MAX)
        .collect();
    Usage { used, limit, plan: plan.trim().to_string() }
}

/// Tavily, as Nova calls it. `TavilyApi` on the network, `SandboxSearch` in sandbox mode.
pub trait SearchApi {
    /// The key's usage (`GET /usage`).
    fn usage(&self, key: &str) -> Result<Usage, Fail>;
    /// A search (`POST /search` with `body`): the answer's text on 200.
    fn search(&self, key: &str, body: &Value) -> Result<String, Fail>;
}

/// Tavily over HTTPS (`nova::agent_for`: Windows' certificates, statuses as answers).
pub struct TavilyApi;

impl SearchApi for TavilyApi {
    fn usage(&self, key: &str) -> Result<Usage, Fail> {
        let sent = nova::agent_for(USAGE_WAIT)
            .get(USAGE_URL)
            .config()
            .max_redirects(0) // a redirect is answered as it is (`other`), never followed
            .max_redirects_will_error(false)
            .build()
            .header("authorization", format!("Bearer {key}"))
            .call();
        let mut resp = sent.map_err(|_| Fail::Network)?;
        let status = resp.status().as_u16();
        if status != 200 {
            return Err(Fail::Status(status));
        }
        let body = resp.body_mut().read_to_string().map_err(|_| Fail::Network)?;
        Ok(parse_usage(&body))
    }

    fn search(&self, key: &str, body: &Value) -> Result<String, Fail> {
        let sent = nova::agent_for(WAIT)
            .post(SEARCH_URL)
            .config()
            .max_redirects(0) // a redirect is answered as it is (`EFAILED`), never followed
            .max_redirects_will_error(false)
            .build()
            .header("authorization", format!("Bearer {key}"))
            .header("content-type", "application/json")
            .send(body.to_string());
        let mut resp = sent.map_err(|_| Fail::Network)?;
        let status = resp.status().as_u16();
        if status != 200 {
            return Err(Fail::Status(status));
        }
        match resp.body_mut().with_config().limit(BODY_MAX).read_to_vec() {
            // an answer that is not text is not read (`EFAILED`)
            Ok(bytes) => Ok(String::from_utf8(bytes).unwrap_or_default()),
            // an answer too big to be five results is not read (`EFAILED`)
            Err(ureq::Error::BodyExceedsLimit(_)) => Ok(String::new()),
            Err(_) => Err(Fail::Network),
        }
    }
}

/// Sandbox mode's Tavily (never the network): the key's prefix picks the answer.
/// `tvly-ok-` 37 of 1,000, `tvly-limit-` 1,000 of 1,000, `tvly-rate-` 429, `tvly-net-` no
/// answer, anything else (`tvly-bad-`) 401.
pub struct SandboxSearch;

impl SearchApi for SandboxSearch {
    fn usage(&self, key: &str) -> Result<Usage, Fail> {
        let plan = || "Researcher".to_string();
        if key.starts_with("tvly-ok-") {
            Ok(Usage { used: Some(37), limit: Some(1000), plan: plan() })
        } else if key.starts_with("tvly-limit-") {
            Ok(Usage { used: Some(1000), limit: Some(1000), plan: plan() })
        } else if key.starts_with("tvly-rate-") {
            Err(Fail::Status(429))
        } else if key.starts_with("tvly-net-") {
            Err(Fail::Network)
        } else {
            Err(Fail::Status(401))
        }
    }

    fn search(&self, key: &str, _body: &Value) -> Result<String, Fail> {
        if key.starts_with("tvly-ok-") {
            let own = crate::e2e::sandbox().and_then(|sb| std::fs::read_to_string(sb.root().join(SANDBOX_WEB)).ok());
            Ok(own.unwrap_or_else(|| SANDBOX_HITS.to_string()))
        } else if key.starts_with("tvly-limit-") {
            Err(Fail::Status(432))
        } else if key.starts_with("tvly-rate-") {
            Err(Fail::Status(429))
        } else if key.starts_with("tvly-net-") {
            Err(Fail::Network)
        } else {
            Err(Fail::Status(401))
        }
    }
}

/// Sandbox mode's own search answer, when the test put one there: `<sandbox root>\nova-web.json`.
pub const SANDBOX_WEB: &str = "nova-web.json";
/// Sandbox mode's search answer otherwise: five made-up results, one with a `javascript:` link
/// and one with a bidi override in its title, so the cleaning shows.
pub const SANDBOX_HITS: &str = r#"{"query":"sandbox","results":[
{"title":"Sandbox weather: sunny, 21 C","url":"https://weather.example/tel-aviv","content":"Clear skies all day.","published_date":"2026-12-10T08:00:00Z"},
{"title":"Sandbox news: Rust 2.0 \u202eannounced","url":"https://news.example/rust","content":"A made-up story for the tests.","published_date":"2026-12-09"},
{"title":"Sandbox link that must not open","url":"javascript:alert(1)","content":"This result keeps no link."},
{"title":"Sandbox reference","url":"https://docs.example/ref","content":"Reference text."},
{"title":"Sandbox forum","url":"http://forum.example/t/1","content":"Forum text.","published_date":"yesterday"}
],"usage":{"credits":1}}"#;

/// A key check as the page gets it: a reason word (`ok`, `invalid`, `limit`, `rate`,
/// `network`, `other`), the HTTP status when Tavily answered, and the month's credits on ok.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WebTest {
    pub reason: &'static str,
    pub status: Option<u16>,
    pub used: Option<u64>,
    pub limit: Option<u64>,
}

/// Checks `key` with `api`'s usage call and names the outcome.
pub fn test_with(api: &dyn SearchApi, key: &str) -> WebTest {
    match api.usage(key) {
        Ok(u) => WebTest { reason: "ok", status: Some(200), used: u.used, limit: u.limit },
        Err(Fail::Network) => WebTest { reason: "network", status: None, used: None, limit: None },
        Err(Fail::Status(s)) => {
            let reason = match s {
                401 | 403 => "invalid",
                429 => "rate",
                432 | 433 => "limit",
                _ => "other",
            };
            WebTest { reason, status: Some(s), used: None, limit: None }
        }
    }
}

/// At most one key check per `TEST_EVERY`.
pub struct Gate(Mutex<Option<Instant>>);

impl Gate {
    pub const fn new() -> Gate {
        Gate(Mutex::new(None))
    }
    /// Takes the turn at `now`, or `BUSY` within `TEST_EVERY` of the last one taken.
    pub fn take(&self, now: Instant) -> Result<(), &'static str> {
        let mut last = self.0.lock().unwrap_or_else(|p| p.into_inner());
        if last.is_some_and(|t| now.saturating_duration_since(t) < TEST_EVERY) {
            return Err(BUSY);
        }
        *last = Some(now);
        Ok(())
    }
}

// ---- the search -------------------------------------------------------------------------------

/// Whether `s[i..]` starts a word for the secret checks: start of text, or after a character that
/// is not an ASCII letter or digit (so a Hebrew letter glued to `tvly-` does not hide it).
fn word_start(s: &str, i: usize) -> bool {
    s[..i].chars().next_back().is_none_or(|c| !c.is_ascii_alphanumeric())
}

/// Whether `p` starts a word anywhere in `s`.
fn starts_word(s: &str, p: &str) -> bool {
    s.match_indices(p).any(|(i, _)| word_start(s, i))
}

fn key_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '_' | '=' | '-')
}

/// Whether `p` starts a word in `s` and at least `n` key characters follow it.
fn prefix_then(s: &str, p: &str, n: usize) -> bool {
    s.match_indices(p).any(|(i, _)| word_start(s, i) && s[i + p.len()..].chars().take_while(|c| key_char(*c)).count() >= n)
}

/// A drive path: a letter at a word's start, `:`, `\` or `/`, then a path character (so
/// "clean C:\ drive" is not one, and `http://` is not either).
fn drive_path(s: &str) -> bool {
    let b = s.as_bytes();
    (0..b.len().saturating_sub(3)).any(|i| {
        b[i].is_ascii_alphabetic() && b[i + 1] == b':' && matches!(b[i + 2], b'\\' | b'/') && !b[i + 3].is_ascii_whitespace() && word_start(s, i)
    })
}

/// `%NAME%`, a Windows environment reference (`%USERPROFILE%`): a name of 3 or more letters, digits
/// and `_` starting with a letter or `_`, so percent-encoding (`%D7%A9`, two hex digits) is not one.
fn env_ref(s: &str) -> bool {
    s.match_indices('%').any(|(i, _)| {
        let rest = &s[i + 1..];
        let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
        name.len() >= 3 && name.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_') && rest[name.len()..].starts_with('%')
    })
}

/// A Slack token's start: `xox` + a letter + `-` at a word's start ("xoxo" is not one).
fn slack(s: &str) -> bool {
    s.match_indices("xox").any(|(i, _)| {
        let b = &s.as_bytes()[i + 3..];
        word_start(s, i) && b.len() >= 2 && b[0].is_ascii_lowercase() && b[1] == b'-'
    })
}

/// An AWS access key id: `AKIA` and 16 capitals or digits.
fn aws_key(s: &str) -> bool {
    s.match_indices("AKIA").any(|(i, _)| {
        let b = &s.as_bytes()[i + 4..];
        b.len() >= 16 && b[..16].iter().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
    })
}

/// `NAME_KEY=`-style assignments: capitals, digits and `_` ending in KEY, TOKEN, SECRET,
/// PASSWORD, PASS or PWD, with a capital before that ending, then `=`.
fn env_assign(s: &str) -> bool {
    s.match_indices('=').any(|(i, _)| {
        let head = &s[..i];
        let start = head.rfind(|c: char| !(c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')).map_or(0, |j| j + 1);
        let run = &head[start..];
        ["KEY", "TOKEN", "SECRET", "PASSWORD", "PASS", "PWD"]
            .iter()
            .any(|e| run.len() > e.len() && run.ends_with(e) && run[..run.len() - e.len()].bytes().any(|c| c.is_ascii_uppercase()))
    })
}

/// `password:`, `secret =`, `api_key=` and the like (`low` is the text in lower case).
fn secret_label(low: &str) -> bool {
    ["password", "passwd", "secret", "token", "apikey", "api_key", "api-key"]
        .iter()
        .any(|w| low.match_indices(w).any(|(i, _)| low[i + w.len()..].trim_start().starts_with([':', '='])))
}

/// A web address with a user name or password in it (`://` then `@` before the next `/`).
fn userinfo(s: &str) -> bool {
    s.match_indices("://").any(|(i, _)| {
        let rest = &s[i + 3..];
        let end = rest.find(|c: char| c == '/' || c.is_whitespace()).unwrap_or(rest.len());
        rest[..end].contains('@')
    })
}

/// An email address.
fn email(s: &str) -> bool {
    s.match_indices('@').any(|(i, _)| {
        let local = s[..i].chars().next_back().is_some_and(|c| c.is_ascii_alphanumeric() || "._%+-".contains(c));
        let domain: String = s[i + 1..].chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
        let domain = domain.trim_end_matches('.');
        local
            && !domain.starts_with('.')
            && domain.contains('.')
            && domain.rsplit('.').next().is_some_and(|t| t.len() >= 2 && t.chars().all(|c| c.is_ascii_alphabetic()))
    })
}

/// A UUID (8-4-4-4-12 hex digits) anywhere in `s`.
fn uuid(s: &str) -> bool {
    s.split(|c: char| !(c.is_ascii_hexdigit() || c == '-')).any(|run| {
        let parts: Vec<&str> = run.split('-').collect();
        parts.windows(5).any(|w| w.iter().map(|p| p.len()).eq([8, 4, 4, 4, 12]))
    })
}

/// A run of `TOKEN_RUN` or more key characters that looks like a code, judged by its mix of
/// letters and digits rather than its separators (`-`, `_`, `/`):
/// - its pieces between separators that mix letters and digits hold `TOKEN_MIXED` or more
///   characters (random tokens, base64url, however many separators they have);
/// - or, with digits in it, it is hex but for its separators;
/// - or, with at most `TOKEN_SEPS` separators, it mixes letters and digits, is hex, or has
///   base64's `+` / `=`.
///
/// Hyphenated words (no digits) and web paths whose pieces are words or numbers are not codes.
fn long_code(s: &str) -> bool {
    s.split(|c: char| !key_char(c)).any(|run| {
        if run.chars().count() < TOKEN_RUN {
            return false;
        }
        let sep = |c: char| matches!(c, '-' | '_' | '/');
        let seps = run.chars().filter(|c| sep(*c)).count();
        let alpha = run.chars().any(|c| c.is_ascii_alphabetic());
        let digit = run.chars().any(|c| c.is_ascii_digit());
        let hex = run.chars().filter(|c| !sep(*c)).all(|c| c.is_ascii_hexdigit());
        let mixed: usize = run
            .split(sep)
            .filter(|p| p.chars().any(|c| c.is_ascii_alphabetic()) && p.chars().any(|c| c.is_ascii_digit()))
            .map(str::len)
            .sum();
        mixed >= TOKEN_MIXED
            || (hex && digit)
            || (seps <= TOKEN_SEPS && ((alpha && digit) || hex || run.contains(['+', '='])))
    })
}

/// Text that must never leave Nova in a search: a path or an environment reference, key-like
/// text, a secret's label or assignment, a user name in a web address, an email address, or a
/// long code.
fn private_text(s: &str) -> bool {
    let low = s.to_ascii_lowercase();
    let path = drive_path(s)
        || s.contains(r"\\")
        || s.contains("~/")
        || low.contains("/users/")
        || low.contains("/home/")
        || low.contains("/etc/")
        || low.contains(r"c:\users\")
        || env_ref(s);
    let keyish = ["tvly-", "AIza", "ghp_", "github_pat_", "eyJ", "sk-proj", "sk-ant"].iter().any(|p| starts_word(s, p))
        || s.contains("-----BEGIN")
        || prefix_then(s, "AQ.", 20)
        || prefix_then(s, "sk-", 16)
        || slack(s)
        || aws_key(s)
        || uuid(s);
    path || keyish || env_assign(s) || secret_label(&low) || userinfo(s) || email(s) || long_code(s)
}

/// Lines in `raw`: breaks are `\n`, `\r` (`\r\n` once), U+2028, U+2029, U+0085, VT and FF; a
/// break at the very end starts no line.
fn line_count(raw: &str) -> usize {
    let (mut n, mut last_break) = (1, false);
    let mut it = raw.chars().peekable();
    while let Some(c) = it.next() {
        let br = match c {
            '\r' => {
                if it.peek() == Some(&'\n') {
                    it.next();
                }
                true
            }
            '\n' | '\u{2028}' | '\u{2029}' | '\u{85}' | '\u{0B}' | '\u{0C}' => true,
            _ => false,
        };
        if br {
            n += 1;
        }
        last_break = br;
    }
    if last_break { n - 1 } else { n }
}

/// Fullwidth ASCII (U+FF01 to U+FF5E) as ASCII, the ideographic space as a space.
fn fold_wide(c: char) -> char {
    match c {
        '\u{FF01}'..='\u{FF5E}' => char::from_u32(c as u32 - 0xFEE0).unwrap_or(c),
        '\u{3000}' => ' ',
        _ => c,
    }
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The query as it may leave Nova: fullwidth letters folded to ASCII; `hidden_mark` characters
/// (tags, variation selectors, soft hyphen, fillers) dropped; control, bidi and other invisible
/// characters (zero-width, format) become spaces; whitespace collapses; cut to `QUERY_MAX`
/// characters. `EQUERY` (fixed, never any of the text) for an empty
/// query, more than `QUERY_LINES` lines, a path, key-like text, a secret, a user name in a web
/// address, an email address or a long code (W4). The checks also read the query with the
/// invisible characters and bidi marks taken out and tag characters read as the ASCII they spell,
/// so a key split or hidden by them is still seen.
pub fn query_ok(raw: &str) -> Result<String, &'static str> {
    if line_count(raw) > QUERY_LINES {
        return Err("EQUERY");
    }
    let spaced: String = raw
        .chars()
        .map(fold_wide)
        .filter(|c| !hidden_mark(*c))
        .map(|c| if c.is_control() || bidi_control(c) || invisible(c) { ' ' } else { c })
        .collect();
    let q = collapse(&spaced);
    let joined: String = raw
        .chars()
        .map(fold_wide)
        .filter_map(|c| match c {
            '\u{E0020}'..='\u{E007E}' => char::from_u32(c as u32 - 0xE0000),
            c if invisible(c) || bidi_control(c) => None,
            c if c.is_control() => Some(' '),
            c => Some(c),
        })
        .collect();
    if q.is_empty() || private_text(&q) || private_text(&collapse(&joined)) {
        return Err("EQUERY");
    }
    Ok(q.chars().take(QUERY_MAX).collect::<String>().trim_end().to_string())
}

/// The search's body: a basic search of `MAX_RESULTS`, general or news, a time range only for
/// Tavily's four words, and nothing extra (no answer, raw content, images, favicons or auto
/// parameters; the usage asked for, to log the credits).
pub fn request_body(q: &str, topic: Option<&str>, time: Option<&str>) -> Value {
    let mut b = serde_json::json!({
        "query": q,
        "search_depth": "basic",
        "max_results": MAX_RESULTS,
        "topic": if topic == Some("news") { "news" } else { "general" },
        "include_answer": false,
        "include_raw_content": false,
        "include_images": false,
        "include_favicon": false,
        "auto_parameters": false,
        "include_usage": true,
    });
    if let Some(t @ ("day" | "week" | "month" | "year")) = time {
        b["time_range"] = Value::from(t);
    }
    b
}

/// One result as the page gets it, cleaned: `uri` http(s) or `""`, `date` `YYYY-MM-DD` or `""`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Hit {
    pub title: String,
    pub uri: String,
    pub snippet: String,
    pub date: String,
}

/// A search's results and the credits Tavily says it cost.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    pub hits: Vec<Hit>,
    pub credits: u32,
    /// The query as `query_ok` checked it and Tavily got it (set by `web_search_with`; the page
    /// shows only this, never the raw words).
    pub query: String,
}

/// The first ten characters of `s` when they are a `YYYY-MM-DD` date, else `""`.
fn day_of(s: &str) -> String {
    let d = s.get(..10).unwrap_or("");
    let shape = d.len() == 10 && d.bytes().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == b'-' } else { c.is_ascii_digit() });
    let num = |r: std::ops::Range<usize>| d[r].parse::<u32>().unwrap_or(0);
    let ok = shape && (1..=12).contains(&num(5..7)) && (1..=31).contains(&num(8..10));
    if ok { d.to_string() } else { String::new() }
}

/// Tavily's search answer as `Found`: at most `MAX_RESULTS` hits, each cleaned and cut; a hit
/// with neither a title nor a link is dropped. `EFAILED` when it is not JSON or has no results.
pub fn parse_found(body: &str) -> Result<Found, &'static str> {
    let v: Value = serde_json::from_str(body).map_err(|_| "EFAILED")?;
    let list = v.get("results").and_then(Value::as_array).ok_or("EFAILED")?;
    let field = |r: &Value, k: &str| r.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let hits = list
        .iter()
        .map(|r| Hit {
            title: clean_text(&field(r, "title"), GROUND_TITLE),
            uri: web_uri(&field(r, "url")),
            snippet: clean_text(&field(r, "content"), SNIPPET_MAX),
            date: day_of(&field(r, "published_date")),
        })
        .filter(|h| !h.title.is_empty() || !h.uri.is_empty())
        .take(MAX_RESULTS)
        .collect();
    let credits = count(&v["usage"]["credits"]).map_or(0, |c| c.min(u64::from(u32::MAX)) as u32);
    Ok(Found { hits, credits, query: String::new() })
}

/// A search's HTTP status as a fixed code.
pub fn code_of(status: u16) -> &'static str {
    match status {
        401 | 403 => "EREFUSED",
        429 => "ERATE",
        432 | 433 => "ELIMIT",
        _ => "EFAILED",
    }
}

/// The search with `api` and its HTTP status (`None` when Tavily did not answer).
fn search_status(api: &dyn SearchApi, key: &str, q: &str, topic: Option<&str>, time: Option<&str>) -> (Result<Found, &'static str>, Option<u16>) {
    match api.search(key, &request_body(q, topic, time)) {
        Ok(body) => (parse_found(&body), Some(200)),
        Err(Fail::Status(s)) => (Err(code_of(s)), Some(s)),
        Err(Fail::Network) => (Err("ENET"), None),
    }
}
/// One search of `q` (already passed by `query_ok`) with `api`: the results or a fixed code. The
/// command goes through `web_search_with` (which also needs the status); this is the plain call.
#[cfg_attr(not(test), allow(dead_code))]
pub fn search(api: &dyn SearchApi, key: &str, q: &str, topic: Option<&str>, time: Option<&str>) -> Result<Found, String> {
    search_status(api, key, q, topic, time).0.map_err(String::from)
}

/// Nova's own caps: the times of the searches sent in the last minute (memory); the day's count
/// comes from the meter.
pub struct Caps {
    minute: VecDeque<Instant>,
}

impl Caps {
    pub const fn new() -> Caps {
        Caps { minute: VecDeque::new() }
    }

    /// `ECAP:minute` with `PER_MIN` searches in the last 60 s, `ECAP:day` with `PER_DAY` today.
    pub fn check(&mut self, now: Instant, day_count: u32) -> Result<(), &'static str> {
        while self.minute.front().is_some_and(|t| now.saturating_duration_since(*t) >= Duration::from_secs(60)) {
            self.minute.pop_front();
        }
        if day_count >= PER_DAY {
            return Err("ECAP:day");
        }
        if self.minute.len() >= PER_MIN {
            return Err("ECAP:minute");
        }
        Ok(())
    }

    /// A search goes out at `now`.
    pub fn note(&mut self, now: Instant) {
        self.minute.push_back(now);
    }
}

/// The run's caps.
pub static CAPS: Mutex<Caps> = Mutex::new(Caps::new());

/// What to search for, as the page asked.
pub struct Ask<'a> {
    pub query: &'a str,
    pub topic: Option<&'a str>,
    pub time: Option<&'a str>,
}

/// A search's end: the outcome word for the log and the meter (`ok`, `grounded`, `nokey`,
/// `unreadable`, `query`, `cap`, `refused`, `limit`, `rate`, `network`, `failed`), the HTTP
/// status, whether a call went out (only those are counted), and the page's answer.
#[derive(Debug)]
pub struct Done {
    pub outcome: &'static str,
    pub status: Option<u16>,
    pub sent: bool,
    pub result: Result<Found, String>,
}

fn not_sent(outcome: &'static str, code: &str) -> Done {
    Done { outcome, status: None, sent: false, result: Err(code.to_string()) }
}

/// A search in the command's order: a grounded talk (`EGROUNDED`), no key (`ENOKEY`), the
/// query (`EQUERY`), the caps (`ECAP:*`), the secret (`ENOKEY`, `EUNREAD`), then the caps again,
/// and the call. Nothing goes to `api` before all of them pass. The search is counted (the
/// minute's note and `count_sent`, the meter's day count) under the caps' lock, right before the
/// call, so searches in flight count at once and several at the same moment never pass the day
/// cap; a missing key uses no slot. Every search that goes out counts toward the caps, failed
/// ones too (on purpose: conservative, a failing key or network never loops past them).
#[allow(clippy::too_many_arguments)]
pub fn web_search_with(
    grounded: bool,
    has_key: bool,
    secret: impl FnOnce() -> Result<Option<String>, String>,
    caps: &Mutex<Caps>,
    day_count: impl Fn() -> u32,
    count_sent: impl FnOnce(),
    now: Instant,
    api: &dyn SearchApi,
    ask: &Ask,
) -> Done {
    if grounded {
        return not_sent("grounded", "EGROUNDED");
    }
    if !has_key {
        return not_sent("nokey", "ENOKEY");
    }
    let q = match query_ok(ask.query) {
        Ok(q) => q,
        Err(code) => return not_sent("query", code),
    };
    let lock = || caps.lock().unwrap_or_else(|p| p.into_inner());
    if let Err(code) = lock().check(now, day_count()) {
        return not_sent("cap", code);
    }
    let key = match secret() {
        Ok(Some(k)) => k,
        Ok(None) => return not_sent("nokey", "ENOKEY"),
        Err(e) if e.starts_with(nova::UNREADABLE) => return not_sent("unreadable", nova::UNREADABLE),
        Err(_) => return not_sent("nokey", "ENOKEY"),
    };
    {
        // again under one lock with the counting: another search may have gone out meanwhile
        let mut c = lock();
        if let Err(code) = c.check(now, day_count()) {
            return not_sent("cap", code);
        }
        c.note(now);
        count_sent();
    }
    let (r, status) = search_status(api, &key, &q, ask.topic, ask.time);
    let outcome = match r {
        Ok(_) => "ok",
        Err("EREFUSED") => "refused",
        Err("ELIMIT") => "limit",
        Err("ERATE") => "rate",
        Err("ENET") => "network",
        Err(_) => "failed",
    };
    let r = r.map(|f| Found { query: q, ..f });
    Done { outcome, status, sent: true, result: r.map_err(String::from) }
}

/// The Tavily key as Settings reads it: its `SearchKeyInfo` and what the last search said of it
/// (`ok`, `refused`, `limit`, `unknown`; `Nova::web_state`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeyView {
    #[serde(flatten)]
    pub info: nova::SearchKeyInfo,
    pub state: &'static str,
    /// What Nova saw of Google Search in this run (`Nova::google_state`: `on`, `refused`,
    /// `unknown`) and, when refused, the refused key's label (the user's own words, for the lane).
    pub google: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub google_key: Option<String>,
}

/// The run's key-check gate.
pub static TEST_GATE: Gate = Gate::new();

/// The Tavily for this run: the sandbox's, or the network.
pub fn api() -> Box<dyn SearchApi> {
    if crate::e2e::active() { Box::new(SandboxSearch) } else { Box::new(TavilyApi) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_usage_reads_plan_then_key() {
        // the account's plan numbers come first
        let both = r#"{"key":{"usage":5,"limit":100,"search_usage":5},
            "account":{"current_plan":"Researcher","plan_usage":37,"plan_limit":1000,"paygo_usage":0,"paygo_limit":null}}"#;
        assert_eq!(parse_usage(both), Usage { used: Some(37), limit: Some(1000), plan: "Researcher".into() });
        // no plan limit: the key's numbers
        let key = r#"{"key":{"usage":12,"limit":500},"account":{"current_plan":"Bootstrap","plan_usage":null,"plan_limit":null}}"#;
        assert_eq!(parse_usage(key), Usage { used: Some(12), limit: Some(500), plan: "Bootstrap".into() });
        // nulls everywhere and a key without a limit
        let nulls = r#"{"key":{"usage":3,"limit":null},"account":null}"#;
        assert_eq!(parse_usage(nulls), Usage { used: Some(3), limit: None, plan: String::new() });
        assert_eq!(parse_usage("<html>"), Usage { used: None, limit: None, plan: String::new() });
        // a plan name with markup or a long name is cut to letters, digits and spaces, 40 at most
        let odd = r#"{"account":{"current_plan":"<b>Pro</b> \u202e plan; drop","plan_usage":1,"plan_limit":2}}"#;
        assert_eq!(parse_usage(odd).plan, "bProb  plan drop");
        let long = format!(r#"{{"account":{{"current_plan":"{}","plan_usage":1,"plan_limit":2}}}}"#, "x".repeat(90));
        assert_eq!(parse_usage(&long).plan.chars().count(), 40);
        let accents = r#"{"account":{"current_plan":"Pro é plan","plan_usage":1,"plan_limit":2}}"#;
        assert_eq!(parse_usage(accents).plan, "Pro  plan");
    }

    /// A fake API that answers as told and counts its calls.
    struct Fake(Result<Usage, Fail>, std::cell::Cell<u32>);
    impl SearchApi for Fake {
        fn usage(&self, key: &str) -> Result<Usage, Fail> {
            assert_eq!(key, "tvly-fake-1234");
            self.1.set(self.1.get() + 1);
            self.0.clone()
        }
        fn search(&self, _key: &str, _body: &Value) -> Result<String, Fail> {
            unreachable!("a key check never searches")
        }
    }

    #[test]
    fn test_maps_statuses() {
        let t = |r: Result<Usage, Fail>| {
            let fake = Fake(r, Default::default());
            let out = test_with(&fake, "tvly-fake-1234");
            assert_eq!(fake.1.get(), 1, "one call per test");
            out
        };
        let ok = t(Ok(Usage { used: Some(37), limit: Some(1000), plan: "Researcher".into() }));
        assert_eq!((ok.reason, ok.status, ok.used, ok.limit), ("ok", Some(200), Some(37), Some(1000)));
        for (status, reason) in [(401, "invalid"), (429, "rate"), (432, "limit"), (433, "limit"), (500, "other"), (400, "other"), (302, "other")] {
            let r = t(Err(Fail::Status(status)));
            assert_eq!((r.reason, r.status, r.used), (reason, Some(status), None), "{status}");
        }
        let net = t(Err(Fail::Network));
        assert_eq!((net.reason, net.status), ("network", None));
        assert_eq!(
            serde_json::to_value(&net).unwrap(),
            serde_json::json!({ "reason": "network", "status": null, "used": null, "limit": null })
        );
        // sandbox mode answers by the key's prefix, never the network
        let s = SandboxSearch;
        assert_eq!(test_with(&s, "tvly-ok-1").used, Some(37));
        let full = test_with(&s, "tvly-limit-1");
        assert_eq!((full.reason, full.used, full.limit), ("ok", Some(1000), Some(1000)));
        assert_eq!(test_with(&s, "tvly-bad-1").reason, "invalid");
        assert_eq!(test_with(&s, "tvly-rate-1").reason, "rate");
        assert_eq!(test_with(&s, "tvly-net-1").reason, "network");
        assert_eq!(USAGE_URL, "https://api.tavily.com/usage");
    }

    #[test]
    fn a_test_is_allowed_once_per_ten_seconds() {
        let g = Gate::new();
        let t0 = std::time::Instant::now();
        assert!(g.take(t0).is_ok());
        assert_eq!(g.take(t0 + std::time::Duration::from_secs(9)).unwrap_err(), BUSY);
        assert!(g.take(t0 + TEST_EVERY).is_ok());
        assert!(BUSY.starts_with("EBUSY"));
    }

    // ---- web search -------------------------------------------------------------------------

    /// A search fake: answers `answer` to every call, counts its calls and keeps the last body.
    struct FakeSearch {
        answer: Result<String, Fail>,
        calls: std::cell::Cell<u32>,
        body: std::cell::RefCell<Value>,
    }
    impl FakeSearch {
        fn new(answer: Result<String, Fail>) -> FakeSearch {
            FakeSearch { answer, calls: Default::default(), body: std::cell::RefCell::new(Value::Null) }
        }
        fn ok() -> FakeSearch {
            FakeSearch::new(Ok(r#"{"results":[{"title":"Tel Aviv weather","url":"https://example.com/w","content":"Sunny, 21 C"}],"usage":{"credits":1}}"#.into()))
        }
    }
    impl SearchApi for FakeSearch {
        fn usage(&self, _key: &str) -> Result<Usage, Fail> {
            unreachable!("a search never checks usage")
        }
        fn search(&self, key: &str, body: &Value) -> Result<String, Fail> {
            assert_eq!(key, "tvly-fake-1234");
            self.calls.set(self.calls.get() + 1);
            *self.body.borrow_mut() = body.clone();
            self.answer.clone()
        }
    }

    #[test]
    fn request_body_is_basic_and_asks_for_nothing_extra() {
        let b = request_body("weather in Tel Aviv today", None, None);
        assert_eq!(
            b,
            serde_json::json!({
                "query": "weather in Tel Aviv today", "search_depth": "basic", "max_results": 5,
                "topic": "general", "include_answer": false, "include_raw_content": false,
                "include_images": false, "include_favicon": false, "auto_parameters": false,
                "include_usage": true
            })
        );
        assert!(b.get("answer").is_none() && b.get("days").is_none() && b.get("time_range").is_none());
        // news is kept, finance (and anything else) is general
        assert_eq!(request_body("q", Some("news"), None)["topic"], "news");
        assert_eq!(request_body("q", Some("finance"), None)["topic"], "general");
        assert_eq!(request_body("q", Some("<x>"), None)["topic"], "general");
        // time_range only for the four words
        for t in ["day", "week", "month", "year"] {
            assert_eq!(request_body("q", None, Some(t))["time_range"], t);
        }
        for t in ["d", "decade", "", "DAY"] {
            assert!(request_body("q", None, Some(t)).get("time_range").is_none(), "{t}");
        }
        assert_eq!(MAX_RESULTS, 5);
        assert_eq!(SEARCH_URL, "https://api.tavily.com/search");
    }

    #[test]
    fn query_ok_refuses_paths_keys_and_long_codes() {
        let tags = |t: &str| t.chars().map(|c| char::from_u32(0xE0000 + c as u32).unwrap()).collect::<String>();
        let zwsp_token = {
            let t = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2";
            let c: Vec<char> = t.chars().collect();
            c.chunks(31).map(|w| w.iter().collect::<String>()).collect::<Vec<_>>().join("\u{200B}")
        };
        let bad: Vec<String> = vec![
            r"C:\Users\x\secret.txt".into(),
            "open d:/work/notes".into(),
            r"\\server\share".into(),
            "~/x".into(),
            "files in /Users/me".into(),
            "files in /users/me".into(),
            r"open c:\users\me".into(),
            "what is in /home/me".into(),
            "cat /etc/passwd".into(),
            r"%USERPROFILE%\notes".into(),
            "tvly-abc".into(),
            "my key AIzaSyA1b2C3d4E5f6G7h8".into(),
            "AQ.Ab8RN6Kq2xYz1234567890abc".into(),
            "sk-proj abc".into(),
            "sk-ant-api03".into(),
            "sk-abcdefgh12345678".into(),
            format!("ghp_{}", "a1B2".repeat(9)),
            "github_pat_11ABC".into(),
            "xoxb-1".into(),
            "-----BEGIN PRIVATE KEY".into(),
            "AKIAIOSFODNN7EXAMPLE".into(),
            "decode eyJhbGciOiJIUzI1NiJ9".into(),
            "OPENAI_API_KEY=abc".into(),
            "DB_PASSWORD=hunter2".into(),
            "password: hunter2".into(),
            "Token = abc".into(),
            "api-key:1".into(),
            "https://user:pw@example.com/x".into(),
            "mail jane.doe@example.com".into(),
            "token 0123456789abcdefABCDEF0123456789abcdef".into(),
            "deadbeef".repeat(5),
            "dGhpcyBpcyBhIHNlY3JldCB0b2tlbiB0ZXh0Lg+/abc==".into(),
            "one\ntwo\nthree\nfour".into(),
            "a\rb\rc\rd\re".into(),
            "a\u{2028}b\u{2029}c\u{85}d".into(),
            "a\u{0B}b\u{0C}c\nd".into(),
            "".into(),
            "   \u{202E}  ".into(),
            // hidden keys
            format!("search {}", tags("tvly-abcdef")),
            "t\u{E0001}v\u{E0020}l\u{E007F}y-abc".replace('\u{E0020}', ""),
            "tvly\u{200B}-abc".into(),
            "tvly\u{FEFF}-abc".into(),
            zwsp_token,
            "ｔｖｌｙ-abc".into(),
            "ＡＩｚａSyA1b2".into(),
            // bidi marks inside a key, a Hebrew letter glued to it, fillers and joiners
            "tvly\u{200E}-abc123".into(),
            format!("{}\u{200F}{}", "0123456789abcdef".repeat(2), "0123456789abcdef".repeat(2)),
            "\u{05E9}tvly-abc".into(),
            "tvly\u{3164}-abc".into(),
            "tvly\u{034F}-abc".into(),
            // a UUID and a base64url token with several separators
            "550e8400-e29b-41d4-a716-446655440000".into(),
            "id aB3dE-fG7h_iJ9kL-mN1oP_qR5sT-uV8wX".into(),
        ];
        for q in &bad {
            assert_eq!(query_ok(q), Err("EQUERY"), "{q:?}");
        }
        for good in [
            "weather in Tel Aviv today",
            "מזג האוויר בתל אביב היום",
            "מה החדשות על ראסט היום?",
            "risk-free rate today",
            "xoxo gossip girl",
            "sk-ii serum review",
            "state-of-the-art machine learning models",
            "state-of-the-art-machine-learning-models-explained",
            r"how to clean C:\ drive",
            "is http://example.com down",
            "https://news.example.com/2026/12/11/rust-2-0-is-announced-today-for-everyone",
            "rust 1.85 release notes",
            "100% of 50% off",
            "%D7%A9%D7%9C%D7%95%D7%9D news",
            "state-of-the-art-machine-learning-models",
        ] {
            assert_eq!(query_ok(good).as_deref(), Ok(good), "{good:?}");
        }
        assert_eq!(query_ok("rust\nnews\ntoday\n"), Ok("rust news today".into()));
        // bidi, control and invisible characters become spaces, spaces collapse; fullwidth folds
        assert_eq!(query_ok("  rust\u{202E}  news\u{7}x "), Ok("rust news x".into()));
        assert_eq!(query_ok("rust\u{200B}news\u{FE0F}"), Ok("rust news".into()));
        assert_eq!(query_ok("ｒｕｓｔ news"), Ok("rust news".into()));
        assert_eq!(query_ok("soft\u{00AD}ware news"), Ok("software news".into()));
        // cut to 200
        let long = "weathers ".repeat(56);
        let q = query_ok(&long).unwrap();
        assert_eq!(q.chars().count(), QUERY_MAX);
        assert!(!q.ends_with(' '));
    }

    #[test]
    fn six_searches_at_once_near_the_day_cap_never_pass_it() {
        struct Slow(std::sync::atomic::AtomicU32);
        impl SearchApi for Slow {
            fn usage(&self, _: &str) -> Result<Usage, Fail> {
                unreachable!()
            }
            fn search(&self, _: &str, _: &Value) -> Result<String, Fail> {
                self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(50));
                Ok(r#"{"results":[]}"#.into())
            }
        }
        let caps = Mutex::new(Caps::new());
        let day = Mutex::new(PER_DAY - 3);
        let api = Slow(Default::default());
        let now = Instant::now();
        // every search reads its key at the same moment, after the first cap check: only the
        // second check, under the lock with the counting, keeps the day cap
        let together = std::sync::Barrier::new(6);
        let key_together = || {
            together.wait();
            key()
        };
        let outs: Vec<&'static str> = std::thread::scope(|sc| {
            let hs: Vec<_> = (0..6)
                .map(|_| {
                    sc.spawn(|| {
                        let d = web_search_with(false, true, key_together, &caps, || *day.lock().unwrap(), || *day.lock().unwrap() += 1, now, &api, &ask("rust news"));
                        d.outcome
                    })
                })
                .collect();
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        });
        assert_eq!(outs.iter().filter(|o| **o == "ok").count(), 3, "{outs:?}");
        assert_eq!(outs.iter().filter(|o| **o == "cap").count(), 3, "{outs:?}");
        assert_eq!(api.0.load(std::sync::atomic::Ordering::SeqCst), 3);
        assert_eq!(*day.lock().unwrap(), PER_DAY);
    }

    #[test]
    fn results_are_cleaned_and_cut() {
        let mut results = vec![
            serde_json::json!({"title": "A\u{202E}B\u{7}C", "url": "https://a.example/1", "content": "x".repeat(400),
                "published_date": "2026-12-10T08:00:00Z"}),
            serde_json::json!({"title": "Bad link", "url": "javascript:alert(1)", "content": "c", "published_date": "yesterday"}),
            serde_json::json!({"title": "Long link", "url": format!("https://a.example/{}", "p".repeat(2_049 - 18)), "content": "c"}),
            serde_json::json!({"title": "", "url": "javascript:x", "content": "dropped: no title, no uri"}),
            serde_json::json!({"title": "No date", "url": "http://b.example", "content": "c", "published_date": null}),
            serde_json::json!({"title": "Five", "url": "https://c.example", "content": "c"}),
            serde_json::json!({"title": "Six", "url": "https://d.example", "content": "c"}),
        ];
        assert_eq!(results[2]["url"].as_str().unwrap().len(), 2_049);
        results.push(serde_json::json!({"title": "Seven", "url": "https://e.example"}));
        let body = serde_json::json!({"query": "q", "results": results, "usage": {"credits": 1}}).to_string();
        let f = parse_found(&body).unwrap();
        assert_eq!(f.credits, 1);
        assert_eq!(f.hits.len(), MAX_RESULTS);
        assert_eq!(f.hits[0], Hit { title: "A B C".into(), uri: "https://a.example/1".into(), snippet: "x".repeat(SNIPPET_MAX), date: "2026-12-10".into() });
        assert_eq!((f.hits[1].uri.as_str(), f.hits[1].date.as_str()), ("", ""));
        assert_eq!(f.hits[2].uri, "");
        assert_eq!(f.hits[3].title, "No date");
        assert_eq!(f.hits[4].title, "Five");
        for (d, want) in [("2026-13-01", ""), ("2026-12-32", ""), ("2026-00-10", ""), ("2026-12-00", ""), ("2026-01-31", "2026-01-31")] {
            assert_eq!(day_of(d), want, "{d}");
        }
        // not JSON, or no results array
        assert_eq!(parse_found("<html>"), Err("EFAILED"));
        assert_eq!(parse_found(r#"{"detail":"x"}"#), Err("EFAILED"));
        assert_eq!(parse_found(r#"{"results":[]}"#).unwrap(), Found { hits: vec![], credits: 0, query: String::new() });
    }

    #[test]
    fn statuses_map_to_codes() {
        for (s, c) in [(401, "EREFUSED"), (403, "EREFUSED"), (429, "ERATE"), (432, "ELIMIT"), (433, "ELIMIT"), (400, "EFAILED"), (422, "EFAILED"), (500, "EFAILED"), (302, "EFAILED")] {
            assert_eq!(code_of(s), c, "{s}");
        }
        let run = |a: Result<String, Fail>| search(&FakeSearch::new(a), "tvly-fake-1234", "q", None, None);
        assert_eq!(run(Err(Fail::Status(401))).unwrap_err(), "EREFUSED");
        assert_eq!(run(Err(Fail::Status(432))).unwrap_err(), "ELIMIT");
        assert_eq!(run(Err(Fail::Network)).unwrap_err(), "ENET");
        assert_eq!(run(Ok("not json".into())).unwrap_err(), "EFAILED");
        let fake = FakeSearch::ok();
        let f = search(&fake, "tvly-fake-1234", "weather", Some("news"), Some("day")).unwrap();
        assert_eq!(f.hits[0].title, "Tel Aviv weather");
        assert_eq!(fake.body.borrow()["topic"], "news");
        assert_eq!(fake.body.borrow()["time_range"], "day");
        // sandbox mode: the key's prefix picks the outcome, never the network
        let s = SandboxSearch;
        let hits = search(&s, "tvly-ok-1", "q", None, None).unwrap().hits;
        assert_eq!(hits.len(), 5);
        assert!(hits.iter().any(|h| h.uri.is_empty()), "the javascript: link is gone");
        assert!(hits.iter().all(|h| !h.title.contains('\u{202E}')));
        assert_eq!(search(&s, "tvly-bad-1", "q", None, None).unwrap_err(), "EREFUSED");
        assert_eq!(search(&s, "tvly-limit-1", "q", None, None).unwrap_err(), "ELIMIT");
        assert_eq!(search(&s, "tvly-rate-1", "q", None, None).unwrap_err(), "ERATE");
        assert_eq!(search(&s, "tvly-net-1", "q", None, None).unwrap_err(), "ENET");
    }

    fn ask(q: &str) -> Ask<'_> {
        Ask { query: q, topic: None, time: None }
    }

    fn key() -> Result<Option<String>, String> {
        Ok(Some("tvly-fake-1234".into()))
    }

    #[test]
    fn caps_refuse_before_the_network() {
        let caps = Mutex::new(Caps::new());
        let fake = FakeSearch::ok();
        let t0 = Instant::now();
        for i in 0..PER_MIN {
            let d = web_search_with(false, true, key, &caps, || 0, || {}, t0 + Duration::from_secs(i as u64), &fake, &ask("rust news"));
            assert_eq!((d.outcome, d.sent, d.status), ("ok", true, Some(200)), "{i}");
            assert_eq!(d.result.unwrap().credits, 1);
        }
        let d = web_search_with(false, true, key, &caps, || 0, || {}, t0 + Duration::from_secs(30), &fake, &ask("rust news"));
        assert_eq!((d.outcome, d.sent, d.result.unwrap_err()), ("cap", false, "ECAP:minute".to_string()));
        assert_eq!(fake.calls.get(), PER_MIN as u32, "the 7th call in a minute never reached the API");
        // a minute after the first, there is room again
        let d = web_search_with(false, true, key, &caps, || 0, || {}, t0 + Duration::from_secs(61), &fake, &ask("rust news"));
        assert!(d.result.is_ok());
        // the 61st of the day (the meter's count) never goes out
        let caps = Mutex::new(Caps::new());
        let fake = FakeSearch::ok();
        let d = web_search_with(false, true, key, &caps, || PER_DAY, || {}, t0, &fake, &ask("rust news"));
        assert_eq!((d.outcome, d.result.unwrap_err()), ("cap", "ECAP:day".to_string()));
        assert!(web_search_with(false, true, key, &caps, || PER_DAY - 1, || {}, t0, &fake, &ask("rust news")).result.is_ok());
        assert_eq!(fake.calls.get(), 1);
        // a refused query is not counted against the caps and sends nothing
        let d = web_search_with(false, true, key, &caps, || 0, || {}, t0, &fake, &ask(r"C:\secret.txt"));
        assert_eq!((d.outcome, d.sent, d.result.unwrap_err()), ("query", false, "EQUERY".to_string()));
        assert_eq!(fake.calls.get(), 1);
        // failures carry their status and fixed code
        let fake = FakeSearch::new(Err(Fail::Status(432)));
        let d = web_search_with(false, true, key, &Mutex::new(Caps::new()), || 0, || {}, t0, &fake, &ask("q"));
        assert_eq!((d.outcome, d.status, d.sent, d.result.unwrap_err()), ("limit", Some(432), true, "ELIMIT".to_string()));
        let fake = FakeSearch::new(Err(Fail::Network));
        let d = web_search_with(false, true, key, &Mutex::new(Caps::new()), || 0, || {}, t0, &fake, &ask("q"));
        assert_eq!((d.outcome, d.status, d.result.unwrap_err()), ("network", None, "ENET".to_string()));
    }

    /// The answer carries the query as Rust checked and sent it (the page shows only that, never the raw words).
    #[test]
    fn the_found_carries_the_checked_query() {
        let fake = FakeSearch::ok();
        let d = web_search_with(false, true, key, &Mutex::new(Caps::new()), || 0, || {}, Instant::now(), &fake, &ask("  rust\u{202E}  news\u{200B}today "));
        assert_eq!(d.result.unwrap().query, "rust news today");
    }

    #[test]
    fn a_grounded_talk_answers_egrounded() {
        let fake = FakeSearch::ok();
        let d = web_search_with(true, true, key, &Mutex::new(Caps::new()), || 0, || {}, Instant::now(), &fake, &ask("rust news"));
        assert_eq!((d.outcome, d.sent, d.result.unwrap_err()), ("grounded", false, "EGROUNDED".to_string()));
        assert_eq!(fake.calls.get(), 0);
    }

    #[test]
    fn no_key_answers_enokey_without_a_call() {
        let fake = FakeSearch::ok();
        let caps = Mutex::new(Caps::new());
        let now = Instant::now();
        let never = || -> Result<Option<String>, String> { panic!("no key: the store is never read") };
        let d = web_search_with(false, false, never, &caps, || 0, || {}, now, &fake, &ask("rust news"));
        assert_eq!((d.outcome, d.result.unwrap_err()), ("nokey", "ENOKEY".to_string()));
        // saved but gone from the store, or none after all
        let gone = || Err("ENOENT: the key is missing from Credential Manager".to_string());
        assert_eq!(web_search_with(false, true, gone, &caps, || 0, || {}, now, &fake, &ask("q")).result.unwrap_err(), "ENOKEY");
        let none = || Ok(None);
        assert_eq!(web_search_with(false, true, none, &caps, || 0, || {}, now, &fake, &ask("q")).result.unwrap_err(), "ENOKEY");
        let unread = || Err("EUNREAD: Access is denied".to_string());
        let d = web_search_with(false, true, unread, &caps, || 0, || {}, now, &fake, &ask("q"));
        assert_eq!((d.outcome, d.result.unwrap_err()), ("unreadable", "EUNREAD".to_string()));
        assert_eq!(fake.calls.get(), 0);
        // none of those used a minute slot: six searches still go out
        for _ in 0..PER_MIN {
            assert!(web_search_with(false, true, key, &caps, || 0, || {}, now, &fake, &ask("q")).result.is_ok());
        }
    }
}
