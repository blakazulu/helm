//! Nova AI's usage meter (Settings > Nova AI keys and usage, "Today's Gemini use"; Nova AI's `nova_usage` tool).
//!
//! Google has no API that says how much of the free tier is left, so the meter counts what Nova
//! itself used today, per key (its id from Nova's settings file, never the key) and per model rung:
//! talks, minutes on the link, the tokens Gemini reported (`usageMetadata`), the text rung's
//! requests, and when a key or rung hit its free limit (a quota failure). "Today" is Google's day:
//! it starts at midnight US Pacific time (`nova_ladder::pacific_day`), so the counts reset then.
//!
//! The counts live in memory (`Meter`, one per run, in `nova_session::Nova`) and on disk in
//! `<app data>\nova-usage.json`, a small JSON written at the end of a talk, at most once every
//! `SAVE_EVERY` (a talk that ends sooner after the last write gets one trailing write), and once
//! more when Nova closes (`Meter::flush`). Never per audio frame. Each write reads the file again
//! and adds this run's counts to it, since two Nova runs may count at once. Nothing said, no
//! caption, prompt or key is ever stored; the log gets counts and rung names only.
//!
//! Web searches through Tavily (`nova_web`) are counted in the same file, apart (`WebUse`: searches
//! sent, refused, limit hits; never a query or a result); their day count feeds `nova_web::Caps`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::time::Instant;

use crate::nova_ladder::{self, DayCap, LADDER, Rung};

/// The file's name in Nova's data folder.
pub const FILE: &str = "nova-usage.json";
/// The fewest seconds between two writes of the file.
pub const SAVE_EVERY: Duration = Duration::from_secs(1);

/// One key on one rung, today.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Row {
    /// The key's id in Nova's settings file (random hex; never the key itself).
    pub key: String,
    /// The rung's model id (`nova_ladder::model_id`).
    pub model: String,
    /// Talks that started on this key and rung.
    pub talks: u32,
    /// Time on the link, in milliseconds.
    pub ms: u64,
    /// Tokens Gemini reported (each reply's report, which counts the talk so far).
    pub tokens: u64,
    /// Calls to the text rung's model (it has a daily cap of requests).
    pub requests: u32,
    /// Times the free limit was hit (a quota failure) and the last time, in unix seconds.
    pub hits: u32,
    pub hit_at: Option<i64>,
}

impl Row {
    /// Adds what `now` has over `was` (the same key and rung, counted since `was`).
    fn add_since(&mut self, now: &Row, was: Option<&Row>) {
        let z = Row::default();
        let was = was.unwrap_or(&z);
        self.talks = self.talks.saturating_add(now.talks.saturating_sub(was.talks));
        self.ms = self.ms.saturating_add(now.ms.saturating_sub(was.ms));
        self.tokens = self.tokens.saturating_add(now.tokens.saturating_sub(was.tokens));
        self.requests = self.requests.saturating_add(now.requests.saturating_sub(was.requests));
        self.hits = self.hits.saturating_add(now.hits.saturating_sub(was.hits));
        self.hit_at = self.hit_at.max(now.hit_at);
    }
}

/// Today's web searches through Tavily (`nova_web`), kept apart from Gemini's counts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct WebUse {
    /// Searches sent to Tavily (each outcome: results, a refusal, a limit, a failure).
    pub searches: u32,
    /// Of them, refused for the key (401, 403).
    pub refused: u32,
    /// Of them, the plan's limit reached (432, 433).
    pub limit_hits: u32,
}

impl WebUse {
    /// Adds what `now` has over `was` (counted since `was`).
    fn add_since(&mut self, now: &WebUse, was: &WebUse) {
        self.searches = self.searches.saturating_add(now.searches.saturating_sub(was.searches));
        self.refused = self.refused.saturating_add(now.refused.saturating_sub(was.refused));
        self.limit_hits = self.limit_hits.saturating_add(now.limit_hits.saturating_sub(was.limit_hits));
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    /// The Pacific day the rows are for, "YYYY-MM-DD".
    day: String,
    rows: Vec<Row>,
    /// The day's web searches (absent in files of older Nova versions: none).
    web: WebUse,
}

/// What `save_plan` says to do.
#[derive(Debug, PartialEq, Eq)]
pub enum SavePlan {
    /// Nothing changed, there is no file, or a trailing write is already on its way.
    Nothing,
    /// Write now (`Meter::save`, off the async threads).
    Now,
    /// Too soon after the last write: write once this much later.
    Later(Duration),
}

/// Today's counts. Pure but for the file: the time comes in as parameters (`now` unix seconds,
/// `at` a monotonic instant).
///
/// Nova is not single-instance, so two runs may count into one file. Each keeps `base`, the
/// file's rows as it last read or wrote them, and `rows`, base plus its own counts since; reading
/// the file again (`sync`) puts this run's counts (rows minus base) on top of what is there now,
/// so neither run's counts are lost or counted twice.
#[derive(Default)]
pub struct Meter {
    path: Option<PathBuf>,
    day: String,
    rows: Vec<Row>,
    base: Vec<Row>,
    /// The day's web searches, and the file's as last read or written (as `rows` and `base`).
    web: WebUse,
    web_base: WebUse,
    /// A talk on a key and rung now: (key, model, since). Its time is added when it ends; the
    /// report counts it so far.
    open: Option<(String, String, Instant)>,
    dirty: bool,
    saved_at: Option<Instant>,
    queued: bool,
}

/// What the file holds for `day`: its rows and web searches, none (no file, another day, a broken file: it is
/// written over), or `Err` when it could not be read now (a write then waits: never over counts
/// another run wrote) or holds a later day.
fn read_day(path: &Path, day: &str) -> Result<(Vec<Row>, WebUse), ()> {
    match std::fs::read_to_string(path) {
        Ok(text) => match serde_json::from_str::<Saved>(&text) {
            Ok(s) if s.day == day => Ok((s.rows, s.web)),
            // another run already counts a later day: these counts are of a day gone
            Ok(s) if s.day.as_str() > day => Err(()),
            Ok(_) => Ok(Default::default()),
            Err(_) => {
                tracing::warn!(area = "nova", "nova usage file not read, starting from zero");
                Ok(Default::default())
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Default::default()),
        Err(_) => Err(()),
    }
}

impl Meter {
    /// A meter kept in `path` (read on every report and before every write).
    pub fn at(path: PathBuf) -> Meter {
        Meter { path: Some(path), ..Meter::default() }
    }

    /// A new Pacific day: the counts start again.
    fn roll(&mut self, now: i64) {
        let day = nova_ladder::day_text(nova_ladder::pacific_day(now));
        if self.day != day {
            self.rows.clear();
            self.base.clear();
            self.web = WebUse::default();
            self.web_base = WebUse::default();
            self.day = day;
        }
    }

    /// Reads the file again and puts this run's counts on top of it. False when it could not be
    /// read (the counts stay as they were).
    fn sync(&mut self) -> bool {
        let Some(p) = &self.path else { return true };
        let Ok((disk, disk_web)) = read_day(p, &self.day) else { return false };
        let mut web = disk_web.clone();
        web.add_since(&self.web, &self.web_base);
        self.web = web;
        self.web_base = disk_web;
        let mut merged = disk.clone();
        for r in &self.rows {
            let was = self.base.iter().find(|b| b.key == r.key && b.model == r.model);
            match merged.iter_mut().find(|m| m.key == r.key && m.model == r.model) {
                Some(m) => m.add_since(r, was),
                None => {
                    let mut m = Row { key: r.key.clone(), model: r.model.clone(), ..Row::default() };
                    m.add_since(r, was);
                    merged.push(m);
                }
            }
        }
        self.rows = merged;
        self.base = disk;
        true
    }

    fn row(&mut self, key: &str, model: &str, now: i64) -> &mut Row {
        self.roll(now);
        self.dirty = true;
        let i = match self.rows.iter().position(|r| r.key == key && r.model == model) {
            Some(i) => i,
            None => {
                self.rows.push(Row { key: key.to_string(), model: model.to_string(), ..Row::default() });
                self.rows.len() - 1
            }
        };
        &mut self.rows[i]
    }

    /// A talk started on this key and rung (once per talk).
    pub fn talk(&mut self, key: &str, model: &str, now: i64) {
        self.row(key, model, now).talks += 1;
    }

    pub fn tokens(&mut self, key: &str, model: &str, n: u64, now: i64) {
        let r = self.row(key, model, now);
        r.tokens = r.tokens.saturating_add(n);
    }

    pub fn request(&mut self, key: &str, model: &str, now: i64) {
        self.row(key, model, now).requests += 1;
    }

    /// The free limit was hit (a quota failure).
    pub fn hit(&mut self, key: &str, model: &str, now: i64) {
        let r = self.row(key, model, now);
        r.hits += 1;
        r.hit_at = Some(now);
        tracing::info!(area = "nova", rung = rung_name(model), "nova usage limit hit");
    }

    /// A web search goes out to Tavily now (counted before its answer, so one in flight counts
    /// toward the day cap at once; failed ones too, on purpose).
    pub fn web_sent(&mut self, now: i64) {
        self.roll(now);
        self.dirty = true;
        self.web.searches = self.web.searches.saturating_add(1);
    }

    /// A sent web search ended with `outcome` (`nova_web::Done`): `refused` and `limit` are
    /// counted apart (the search itself was counted by `web_sent`).
    pub fn web(&mut self, outcome: &str, now: i64) {
        self.roll(now);
        self.dirty = true;
        let w = &mut self.web;
        match outcome {
            "refused" => w.refused = w.refused.saturating_add(1),
            "limit" => w.limit_hits = w.limit_hits.saturating_add(1),
            _ => {}
        }
    }

    /// Today's web searches, with what other runs of Nova wrote (when the file can be read now;
    /// else this run's own view).
    pub fn web_today(&mut self, now: i64) -> WebUse {
        self.roll(now);
        self.sync();
        self.web.clone()
    }

    /// The link on this key and rung is live from `at` (a span already open ends first).
    pub fn begin(&mut self, key: &str, model: &str, now: i64, at: Instant) {
        self.end(now, at);
        self.open = Some((key.to_string(), model.to_string(), at));
    }

    /// The live link ended: its time is counted (on the day it ends).
    pub fn end(&mut self, now: i64, at: Instant) {
        if let Some((k, m, since)) = self.open.take() {
            let ms = at.saturating_duration_since(since).as_millis() as u64;
            let r = self.row(&k, &m, now);
            r.ms = r.ms.saturating_add(ms);
        }
    }

    /// Today's rows (with what other runs of Nova wrote), a talk going on counted so far. `Err`
    /// when the file could not be read now.
    pub fn today(&mut self, now: i64, at: Instant) -> Result<Vec<Row>, String> {
        self.roll(now);
        if !self.sync() {
            return Err("EIO: the usage file could not be read".into());
        }
        let mut rows = self.rows.clone();
        if let Some((k, m, since)) = &self.open {
            let ms = at.saturating_duration_since(*since).as_millis() as u64;
            match rows.iter_mut().find(|r| &r.key == k && &r.model == m) {
                Some(r) => r.ms += ms,
                None => rows.push(Row { key: k.clone(), model: m.clone(), ms, ..Row::default() }),
            }
        }
        Ok(rows)
    }

    /// Whether to write the file now, later, or not at all. `Now` counts as written (a failed
    /// `save` marks the counts changed again).
    pub fn save_plan(&mut self, at: Instant) -> SavePlan {
        if self.path.is_none() || !self.dirty {
            return SavePlan::Nothing;
        }
        if let Some(t) = self.saved_at {
            let since = at.saturating_duration_since(t);
            if since < SAVE_EVERY {
                if self.queued {
                    return SavePlan::Nothing;
                }
                self.queued = true;
                return SavePlan::Later(SAVE_EVERY - since);
            }
        }
        self.dirty = false;
        self.queued = false;
        self.saved_at = Some(at);
        SavePlan::Now
    }

    /// Reads the file again, puts this run's counts on top and writes it (blocking: call it off
    /// the async threads). On a failure the counts stay changed, for the next write.
    pub fn save(&mut self) -> Result<(), String> {
        let Some(path) = self.path.clone() else { return Ok(()) };
        let done = (|| {
            if !self.sync() {
                return Err("EIO: the usage file could not be read".to_string());
            }
            let s = Saved { day: self.day.clone(), rows: self.rows.clone(), web: self.web.clone() };
            let text = serde_json::to_string_pretty(&s).map_err(|e| format!("EIO: {e}"))?;
            write(&path, &(text + "\n"))?;
            self.base = self.rows.clone();
            self.web_base = self.web.clone();
            Ok(())
        })();
        if done.is_err() {
            self.dirty = true;
        }
        done
    }

    /// Nova is closing: a talk going on is counted to now and anything not written yet is written
    /// at once (no throttle). True when it wrote.
    pub fn flush(&mut self, now: i64, at: Instant) -> Result<bool, String> {
        self.end(now, at);
        if self.path.is_none() || !self.dirty {
            return Ok(false);
        }
        self.dirty = false;
        self.save().map(|()| true)
    }

    /// Counts for the log: (rows, talks, tokens).
    pub fn sums(&self) -> (usize, u32, u64) {
        (self.rows.len(), self.rows.iter().map(|r| r.talks).sum(), self.rows.iter().map(|r| r.tokens).sum())
    }
}

/// Writes the file through a side file swapped in, so a crash never leaves half of it.
pub fn write(path: &Path, text: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("EIO: {e}"))?;
    }
    let tmp = path.with_extension(format!("json.{}.tmp", std::process::id()));
    std::fs::write(&tmp, text).map_err(|e| format!("EIO: {e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("EIO: {e}")
    })
}

/// A model id's display name (`Gemini 4 Live`); the id for a model no longer on the ladder.
pub fn rung_name(model: &str) -> String {
    LADDER
        .iter()
        .find(|(r, _, _)| matches!(r, Rung::Live(m) | Rung::Text(m) if *m == model))
        .map(|r| r.1.to_string())
        .unwrap_or_else(|| model.to_string())
}

// ---- the report (the page and Nova AI's tool) ---------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RungUse {
    pub model: String,
    pub name: String,
    pub talks: u32,
    pub secs: u64,
    pub tokens: u64,
    pub requests: u32,
    pub hits: u32,
    pub hit_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeyUse {
    /// Its place in the failover order (1 is first); `None` for a key removed since.
    pub pos: Option<usize>,
    /// Its label in Settings > Nova AI keys and usage; `None` for a key removed since.
    pub label: Option<String>,
    pub rungs: Vec<RungUse>,
}

/// One rung's free limits (`nova_ladder::FREE`), approximate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Limit {
    pub model: String,
    pub name: String,
    /// `none` (no daily cap) or `requests` (`day_requests` a day).
    pub day_cap: &'static str,
    pub day_requests: Option<u32>,
    /// Tokens a minute; `None` when not known.
    pub minute_tokens: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Report {
    /// The Pacific day, "YYYY-MM-DD".
    pub day: String,
    /// When that day began (midnight Pacific), unix seconds.
    pub day_start: i64,
    /// When the counts reset (the next midnight Pacific), unix seconds.
    pub reset_at: i64,
    pub now: i64,
    pub talks: u32,
    pub secs: u64,
    pub tokens: u64,
    /// The keys used today, in failover order (removed ones last).
    pub keys: Vec<KeyUse>,
    pub limits: Vec<Limit>,
    /// Today's web searches through Tavily (never mixed into the sums above).
    pub web: WebUse,
}

pub fn limits() -> Vec<Limit> {
    LADDER
        .iter()
        .zip(nova_ladder::FREE.iter())
        .map(|((r, name, _), (cap, tpm))| {
            let (Rung::Live(m) | Rung::Text(m)) = r;
            let (day_cap, day_requests) = match cap {
                DayCap::None => ("none", None),
                DayCap::Requests(n) => ("requests", Some(*n)),
            };
            Limit { model: m.to_string(), name: name.to_string(), day_cap, day_requests, minute_tokens: *tpm }
        })
        .collect()
}

/// The report of `rows` (today's) with the keys as Nova's settings list them now ((id, label), in
/// failover order). Rungs in the ladder's order, a model no longer on it last.
pub fn report(rows: &[Row], keys: &[(String, String)], now: i64) -> Report {
    let order = |m: &str| LADDER.iter().position(|(r, _, _)| matches!(r, Rung::Live(x) | Rung::Text(x) if *x == m)).unwrap_or(LADDER.len());
    let mut ids: Vec<&str> = Vec::new();
    for r in rows {
        if !ids.contains(&r.key.as_str()) {
            ids.push(&r.key);
        }
    }
    let pos = |id: &str| keys.iter().position(|(k, _)| k == id);
    ids.sort_by_key(|id| pos(id).unwrap_or(usize::MAX));
    let keys_out = ids
        .iter()
        .map(|id| {
            let mut rungs: Vec<&Row> = rows.iter().filter(|r| r.key == *id).collect();
            rungs.sort_by_key(|r| order(&r.model));
            KeyUse {
                pos: pos(id).map(|p| p + 1),
                label: pos(id).map(|p| keys[p].1.clone()),
                rungs: rungs
                    .into_iter()
                    .map(|r| RungUse {
                        model: r.model.clone(),
                        name: rung_name(&r.model),
                        talks: r.talks,
                        secs: r.ms / 1000,
                        tokens: r.tokens,
                        requests: r.requests,
                        hits: r.hits,
                        hit_at: r.hit_at,
                    })
                    .collect(),
            }
        })
        .collect();
    Report {
        day: nova_ladder::day_text(nova_ladder::pacific_day(now)),
        day_start: nova_ladder::pacific_day_start(now),
        reset_at: nova_ladder::next_pacific_midnight(now),
        now,
        talks: rows.iter().map(|r| r.talks).sum(),
        secs: rows.iter().map(|r| r.ms).sum::<u64>() / 1000,
        tokens: rows.iter().map(|r| r.tokens).sum(),
        keys: keys_out,
        limits: limits(),
        web: WebUse::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Unix seconds of a UTC time (2026; days of the year from 2026-01-01).
    fn utc(y: i32, m: u32, d: u32, h: i64, mi: i64) -> i64 {
        // days from 1970-01-01, by counting (the ladder's own helper is private)
        let mut days = 0i64;
        for yy in 1970..y {
            days += if (yy % 4 == 0 && yy % 100 != 0) || yy % 400 == 0 { 366 } else { 365 };
        }
        let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
        let ml = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        days += ml[..(m - 1) as usize].iter().sum::<i64>();
        days += i64::from(d) - 1;
        days * 86_400 + h * 3600 + mi * 60
    }

    const M4: &str = "gemini-4-live";
    const M38: &str = "gemini-3.8-live";
    const TEXT: &str = "gemini-3.5-flash-lite";

    #[test]
    fn counts_talks_time_tokens_requests_and_hits_per_key_and_rung() {
        let now = utc(2026, 12, 7, 18, 0); // 10:00 PST
        let t0 = Instant::now();
        let mut m = Meter::default();
        m.talk("a", M4, now);
        m.begin("a", M4, now, t0);
        m.tokens("a", M4, 147, now);
        m.tokens("a", M4, 297, now);
        m.end(now, t0 + Duration::from_millis(61_500));
        m.hit("a", M4, now);
        m.begin("a", M38, now, t0 + Duration::from_secs(62));
        m.tokens("a", M38, 100, now);
        // a talk going on counts so far
        let rows = m.today(now, t0 + Duration::from_secs(92)).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], Row { key: "a".into(), model: M4.into(), talks: 1, ms: 61_500, tokens: 444, requests: 0, hits: 1, hit_at: Some(now) });
        assert_eq!((rows[1].ms, rows[1].tokens, rows[1].talks), (30_000, 100, 0));
        m.end(now, t0 + Duration::from_secs(122));
        m.request("b", TEXT, now);
        m.request("b", TEXT, now);
        let rows = m.today(now, t0 + Duration::from_secs(200)).unwrap();
        assert_eq!(rows[1].ms, 60_000, "an ended span is counted once");
        assert_eq!(rows[2].requests, 2);
        // the report: keys in failover order with their labels, rungs in the ladder's order
        let keys = vec![("b".to_string(), "Work".to_string()), ("a".to_string(), "Home".to_string())];
        let r = report(&rows, &keys, now);
        assert_eq!(r.day, "2026-12-07");
        assert_eq!(r.reset_at, utc(2026, 12, 8, 8, 0));
        assert_eq!(r.day_start, utc(2026, 12, 7, 8, 0));
        assert_eq!((r.talks, r.secs, r.tokens), (1, 121, 544));
        assert_eq!(r.keys[0].label.as_deref(), Some("Work"));
        assert_eq!(r.keys[0].pos, Some(1));
        assert_eq!(r.keys[1].pos, Some(2));
        let names: Vec<&str> = r.keys[1].rungs.iter().map(|x| x.name.as_str()).collect();
        assert_eq!(names, vec!["Gemini 4 Live", "Gemini 3.8 Live"]);
        assert_eq!(r.keys[1].rungs[0].hit_at, Some(now));
        // a key removed since: no label, no place, last
        let r = report(&rows, &keys[..1], now);
        assert_eq!((r.keys[1].pos, r.keys[1].label.clone()), (None, None));
        // the limits: approximate numbers kept in code, the Live rungs without a daily cap
        assert_eq!(r.limits.len(), 4);
        assert_eq!((r.limits[0].day_cap, r.limits[0].minute_tokens), ("none", Some(65_000)));
        assert_eq!((r.limits[3].day_cap, r.limits[3].day_requests, r.limits[3].minute_tokens), ("requests", Some(500), None));
    }

    #[test]
    fn the_counts_reset_at_midnight_pacific_across_dst() {
        let t = Instant::now();
        // winter: 23:59 PST is 07:59 UTC, midnight 08:00 UTC
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 12, 7, 7, 59));
        assert_eq!(m.today(utc(2026, 12, 7, 7, 59), t).unwrap().len(), 1);
        assert!(m.today(utc(2026, 12, 7, 8, 0), t).unwrap().is_empty());
        // summer: midnight PDT is 07:00 UTC
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 7, 4, 6, 59));
        assert_eq!(m.today(utc(2026, 7, 4, 6, 59), t).unwrap().len(), 1);
        assert!(m.today(utc(2026, 7, 4, 7, 0), t).unwrap().is_empty());
        // the spring switch (March 8, 2026): the day began at 08:00 UTC (PST), the next at 07:00 UTC (PDT)
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 3, 8, 8, 0));
        assert_eq!(m.today(utc(2026, 3, 9, 6, 59), t).unwrap().len(), 1, "23 hours later it is still March 8");
        assert!(m.today(utc(2026, 3, 9, 7, 0), t).unwrap().is_empty());
        // the fall switch (November 1, 2026): began at 07:00 UTC (PDT), the next at 08:00 UTC (PST)
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 11, 1, 7, 0));
        assert_eq!(m.today(utc(2026, 11, 2, 7, 59), t).unwrap().len(), 1, "25 hours later it is still November 1");
        assert!(m.today(utc(2026, 11, 2, 8, 0), t).unwrap().is_empty());
        // a talk across midnight: its time goes to the day it ends
        let mut m = Meter::default();
        m.begin("a", M4, utc(2026, 12, 7, 7, 59), t);
        m.end(utc(2026, 12, 7, 8, 1), t + Duration::from_secs(120));
        let rows = m.today(utc(2026, 12, 7, 8, 1), t + Duration::from_secs(120)).unwrap();
        assert_eq!(rows[0].ms, 120_000);
    }

    fn on_disk(f: &Path) -> serde_json::Value {
        serde_json::from_str(&std::fs::read_to_string(f).unwrap()).unwrap()
    }

    #[test]
    fn persists_and_reads_back_and_throttles_the_writes() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("sub").join(FILE);
        let now = utc(2026, 12, 7, 18, 0);
        let t = Instant::now();
        let mut m = Meter::at(f.clone());
        assert_eq!(m.save_plan(t), SavePlan::Nothing, "nothing changed yet");
        m.talk("a", M4, now);
        m.tokens("a", M4, 229, now);
        m.hit("a", M4, now);
        assert_eq!(m.save_plan(t), SavePlan::Now, "the first save writes at once");
        m.save().unwrap();
        // never a key, a caption or anything said: only ids, model ids and counts
        let v = on_disk(&f);
        assert_eq!(v["day"], "2026-12-07");
        assert_eq!(v["rows"][0]["key"], "a");
        assert_eq!(v["rows"][0]["tokens"], 229);
        let fields: Vec<&String> = v["rows"][0].as_object().unwrap().keys().collect();
        assert_eq!(fields.len(), 8, "{fields:?}");
        // read back by a new run
        let mut m2 = Meter::at(f.clone());
        let rows = m2.today(now + 60, t).unwrap();
        assert_eq!((rows[0].talks, rows[0].tokens, rows[0].hits), (1, 229, 1));
        // a change soon after: one trailing write, not a second now
        m.tokens("a", M4, 1, now);
        assert_eq!(m.save_plan(t + Duration::from_millis(300)), SavePlan::Later(Duration::from_millis(700)));
        m.tokens("a", M4, 1, now);
        assert_eq!(m.save_plan(t + Duration::from_millis(400)), SavePlan::Nothing, "one trailing write is enough");
        assert_eq!(m.save_plan(t + Duration::from_secs(1)), SavePlan::Now, "the trailing write");
        m.save().unwrap();
        assert_eq!(on_disk(&f)["rows"][0]["tokens"], 231);
        assert_eq!(m.save_plan(t + Duration::from_secs(30)), SavePlan::Nothing, "nothing new");
        // a talk that ends more than a second after the last write is written at once
        m.tokens("a", M4, 1, now);
        assert_eq!(m.save_plan(t + Duration::from_millis(2100)), SavePlan::Now);
        // a file of another day starts from zero, and a broken file too
        let mut m3 = Meter::at(f.clone());
        assert!(m3.today(utc(2026, 12, 8, 9, 0), t).unwrap().is_empty());
        std::fs::write(&f, "{ not json").unwrap();
        let mut m4 = Meter::at(f.clone());
        assert!(m4.today(now, t).unwrap().is_empty());
        // a meter without a file never writes
        let mut m5 = Meter::default();
        m5.talk("a", M4, now);
        assert_eq!(m5.save_plan(t), SavePlan::Nothing);
    }

    #[test]
    fn two_runs_counting_into_one_file_add_up() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join(FILE);
        let now = utc(2026, 12, 7, 18, 0);
        let t = Instant::now();
        let (mut a, mut b) = (Meter::at(f.clone()), Meter::at(f.clone()));
        a.talk("k", M4, now);
        a.tokens("k", M4, 100, now);
        a.save().unwrap();
        // the other run started before that write: its counts go on top, nothing is lost
        b.talk("k", M4, now);
        b.tokens("k", M4, 40, now);
        b.hit("k", M38, now + 5);
        b.save().unwrap();
        a.tokens("k", M4, 10, now);
        a.save().unwrap();
        let rows = Meter::at(f.clone()).today(now, t).unwrap();
        assert_eq!((rows[0].talks, rows[0].tokens), (2, 150), "{rows:?}");
        assert_eq!((rows[1].model.as_str(), rows[1].hits, rows[1].hit_at), (M38, 1, Some(now + 5)));
        // a report sees the other run's counts; writing again counts nothing twice
        assert_eq!(b.today(now, t).unwrap()[0].tokens, 150);
        b.save().unwrap();
        a.save().unwrap();
        assert_eq!(on_disk(&f)["rows"][0]["tokens"], 150);
        assert_eq!(on_disk(&f)["rows"][0]["talks"], 2);
    }

    #[test]
    fn a_failed_write_keeps_the_counts_for_the_next_and_closing_writes_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join(FILE);
        let now = utc(2026, 12, 7, 18, 0);
        let t = Instant::now();
        let mut m = Meter::at(f.clone());
        m.tokens("k", M4, 7, now);
        assert_eq!(m.save_plan(t), SavePlan::Now);
        // the file cannot be read (a folder in its place): no write, the counts stay changed
        std::fs::create_dir(&f).unwrap();
        assert!(m.save().is_err());
        std::fs::remove_dir(&f).unwrap();
        assert_eq!(m.save_plan(t + Duration::from_secs(2)), SavePlan::Now, "changed again after the failure");
        m.save().unwrap();
        // closing: a talk going on is counted to now and written, with no throttle
        m.talk("k", M4, now);
        m.begin("k", M4, now, t + Duration::from_secs(2));
        assert_eq!(m.flush(now, t + Duration::from_millis(2500)), Ok(true));
        let v = on_disk(&f);
        assert_eq!((v["rows"][0]["talks"].as_u64(), v["rows"][0]["ms"].as_u64()), (Some(1), Some(500)));
        assert_eq!(m.flush(now, t + Duration::from_secs(3)), Ok(false), "nothing new to write");
        // a file of a later day (another run went on): never written over with a day gone
        std::fs::write(&f, r#"{"day":"2026-12-08","rows":[]}"#).unwrap();
        m.tokens("k", M4, 1, now);
        assert!(m.save().is_err());
        assert_eq!(on_disk(&f)["day"], "2026-12-08");
    }

    #[test]
    fn a_quota_hit_is_kept_with_its_time() {
        let now = utc(2026, 12, 7, 22, 32);
        let mut m = Meter::default();
        m.hit("k1", M38, now);
        m.hit("k1", M38, now + 90);
        let rows = m.today(now + 100, Instant::now()).unwrap();
        assert_eq!((rows[0].hits, rows[0].hit_at, rows[0].talks), (2, Some(now + 90), 0));
        assert_eq!(rung_name(M38), "Gemini 3.8 Live");
        assert_eq!(rung_name("gemini-9-old"), "gemini-9-old");
    }

    #[test]
    fn the_meter_counts_web_searches_apart_from_gemini() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join(FILE);
        let now = utc(2026, 12, 7, 18, 0);
        let t = Instant::now();
        let mut m = Meter::at(f.clone());
        m.talk("a", M4, now);
        m.tokens("a", M4, 100, now);
        // each search counts when it goes out, its outcome after it
        for o in ["ok", "ok", "refused", "limit", "network"] {
            m.web_sent(now);
            m.web(o, now);
        }
        m.web_sent(now);
        assert_eq!(m.web_today(now).searches, 6, "a search in flight counts at once");
        m.web("ok", now);
        assert_eq!(m.web_today(now), WebUse { searches: 6, refused: 1, limit_hits: 1 });
        let rows = m.today(now, t).unwrap();
        let mut r = report(&rows, &[("a".into(), "Home".into())], now);
        assert_eq!(r.web, WebUse::default(), "report() alone knows only the rows");
        r.web = m.web_today(now);
        // Gemini's sums are unchanged
        assert_eq!((r.talks, r.tokens, r.keys.len()), (1, 100, 1));
        assert_eq!(r.web.searches, 6);
        let v = serde_json::to_value(&r).unwrap();
        assert_eq!(v["web"], serde_json::json!({ "searches": 6, "refused": 1, "limit_hits": 1 }));
        // the file round-trips, merged with another run's searches
        assert_eq!(m.save_plan(t), SavePlan::Now);
        m.save().unwrap();
        assert_eq!(on_disk(&f)["web"]["searches"], 6);
        let mut other = Meter::at(f.clone());
        assert_eq!(other.web_today(now).searches, 6);
        other.web_sent(now);
        other.web("refused", now);
        other.save().unwrap();
        m.web_sent(now);
        m.save().unwrap();
        assert_eq!(Meter::at(f.clone()).web_today(now), WebUse { searches: 8, refused: 2, limit_hits: 1 });
        assert_eq!(Meter::at(f.clone()).today(now, t).unwrap()[0].tokens, 100);
        // a file without `web` (older Nova) reads as none; a new day starts at zero
        std::fs::write(&f, r#"{"day":"2026-12-07","rows":[]}"#).unwrap();
        assert_eq!(Meter::at(f.clone()).web_today(now), WebUse::default());
        assert_eq!(m.web_today(utc(2026, 12, 8, 9, 0)), WebUse::default());
    }
}
