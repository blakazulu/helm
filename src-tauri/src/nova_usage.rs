//! Nova's usage meter (Settings > Nova, "Today's Gemini use"; Nova's `nova_usage` tool).
//!
//! Google has no API that says how much of the free tier is left, so the meter counts what Helm
//! itself used today, per key (its id from Helm's settings file, never the key) and per model rung:
//! talks, minutes on the link, the tokens Gemini reported (`usageMetadata`), the text rung's
//! requests, and when a key or rung hit its free limit (a quota failure). "Today" is Google's day:
//! it starts at midnight US Pacific time (`nova_ladder::pacific_day`), so the counts reset then.
//!
//! The counts live in memory (`Meter`, one per run, in `nova_session::Nova`) and on disk in
//! `<app data>\nova-usage.json`, a small JSON written at the end of a talk, at most once every
//! `SAVE_EVERY` (a talk that ends sooner after the last write gets one trailing write). Never per
//! audio frame. Nothing said, no caption, prompt or key is ever stored; the log gets counts and
//! rung names only.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::time::Instant;

use crate::nova_ladder::{self, DayCap, LADDER, Rung};

/// The file's name in Helm's data folder.
pub const FILE: &str = "nova-usage.json";
/// The fewest seconds between two writes of the file.
pub const SAVE_EVERY: Duration = Duration::from_secs(10);

/// One key on one rung, today.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Row {
    /// The key's id in Helm's settings file (random hex; never the key itself).
    pub key: String,
    /// The rung's model id (`nova_ladder::model_id`).
    pub model: String,
    /// Talks that started on this key and rung.
    pub talks: u32,
    /// Time on the link, in milliseconds.
    pub ms: u64,
    /// Tokens Gemini reported.
    pub tokens: u64,
    /// Calls to the text rung's model (it has a daily cap of requests).
    pub requests: u32,
    /// Times the free limit was hit (a quota failure) and the last time, in unix seconds.
    pub hits: u32,
    pub hit_at: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    /// The Pacific day the rows are for, "YYYY-MM-DD".
    day: String,
    rows: Vec<Row>,
}

/// What `save_plan` says to do.
#[derive(Debug, PartialEq, Eq)]
pub enum SavePlan {
    /// Nothing changed, there is no file, or a trailing write is already on its way.
    Nothing,
    /// Write this text to this file now.
    Now(PathBuf, String),
    /// Too soon after the last write: write once this much later.
    Later(Duration),
}

/// Today's counts. Pure: the time comes in as parameters (`now` unix seconds, `at` a monotonic
/// instant), the file is read lazily and written by the caller (`save_plan`, `write`).
#[derive(Default)]
pub struct Meter {
    path: Option<PathBuf>,
    loaded: bool,
    day: String,
    rows: Vec<Row>,
    /// A talk on a key and rung now: (key, model, since). Its time is added when it ends; the
    /// report counts it so far.
    open: Option<(String, String, Instant)>,
    dirty: bool,
    saved_at: Option<Instant>,
    queued: bool,
}

impl Meter {
    /// A meter kept in `path` (read on first use).
    pub fn at(path: PathBuf) -> Meter {
        Meter { path: Some(path), ..Meter::default() }
    }

    fn load(&mut self) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        let Some(p) = &self.path else { return };
        match std::fs::read_to_string(p) {
            Ok(text) => match serde_json::from_str::<Saved>(&text) {
                Ok(s) => {
                    self.day = s.day;
                    self.rows = s.rows;
                }
                // a broken file is only counts: start again (it is written over at the next save)
                Err(_) => tracing::warn!(area = "nova", "nova usage file not read, starting from zero"),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => tracing::warn!(area = "nova", "nova usage file not read, starting from zero"),
        }
    }

    /// A new Pacific day: the counts start again.
    fn roll(&mut self, now: i64) {
        self.load();
        let day = nova_ladder::day_text(nova_ladder::pacific_day(now));
        if self.day != day {
            if !self.rows.is_empty() {
                self.dirty = true;
            }
            self.rows.clear();
            self.day = day;
        }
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

    /// Today's rows, a talk going on counted so far.
    pub fn today(&mut self, now: i64, at: Instant) -> Vec<Row> {
        self.roll(now);
        let mut rows = self.rows.clone();
        if let Some((k, m, since)) = &self.open {
            let ms = at.saturating_duration_since(*since).as_millis() as u64;
            match rows.iter_mut().find(|r| &r.key == k && &r.model == m) {
                Some(r) => r.ms += ms,
                None => rows.push(Row { key: k.clone(), model: m.clone(), ms, ..Row::default() }),
            }
        }
        rows
    }

    /// Whether to write the file now (and what), later, or not at all. `Now` counts as written.
    pub fn save_plan(&mut self, at: Instant) -> SavePlan {
        let Some(path) = self.path.clone() else { return SavePlan::Nothing };
        if !self.dirty {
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
        let s = Saved { day: self.day.clone(), rows: self.rows.clone() };
        match serde_json::to_string_pretty(&s) {
            Ok(text) => SavePlan::Now(path, text + "\n"),
            Err(_) => SavePlan::Nothing,
        }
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

// ---- the report (the page and Nova's tool) ---------------------------------------------------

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
    /// Its label in Settings > Google AI keys; `None` for a key removed since.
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

/// The report of `rows` (today's) with the keys as Helm's settings list them now ((id, label), in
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
        let rows = m.today(now, t0 + Duration::from_secs(92));
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], Row { key: "a".into(), model: M4.into(), talks: 1, ms: 61_500, tokens: 444, requests: 0, hits: 1, hit_at: Some(now) });
        assert_eq!((rows[1].ms, rows[1].tokens, rows[1].talks), (30_000, 100, 0));
        m.end(now, t0 + Duration::from_secs(122));
        m.request("b", TEXT, now);
        m.request("b", TEXT, now);
        let rows = m.today(now, t0 + Duration::from_secs(200));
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
        assert_eq!(m.today(utc(2026, 12, 7, 7, 59), t).len(), 1);
        assert!(m.today(utc(2026, 12, 7, 8, 0), t).is_empty());
        // summer: midnight PDT is 07:00 UTC
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 7, 4, 6, 59));
        assert_eq!(m.today(utc(2026, 7, 4, 6, 59), t).len(), 1);
        assert!(m.today(utc(2026, 7, 4, 7, 0), t).is_empty());
        // the spring switch (March 8, 2026): the day began at 08:00 UTC (PST), the next at 07:00 UTC (PDT)
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 3, 8, 8, 0));
        assert_eq!(m.today(utc(2026, 3, 9, 6, 59), t).len(), 1, "23 hours later it is still March 8");
        assert!(m.today(utc(2026, 3, 9, 7, 0), t).is_empty());
        // the fall switch (November 1, 2026): began at 07:00 UTC (PDT), the next at 08:00 UTC (PST)
        let mut m = Meter::default();
        m.tokens("a", M4, 10, utc(2026, 11, 1, 7, 0));
        assert_eq!(m.today(utc(2026, 11, 2, 7, 59), t).len(), 1, "25 hours later it is still November 1");
        assert!(m.today(utc(2026, 11, 2, 8, 0), t).is_empty());
        // a talk across midnight: its time goes to the day it ends
        let mut m = Meter::default();
        m.begin("a", M4, utc(2026, 12, 7, 7, 59), t);
        m.end(utc(2026, 12, 7, 8, 1), t + Duration::from_secs(120));
        let rows = m.today(utc(2026, 12, 7, 8, 1), t + Duration::from_secs(120));
        assert_eq!(rows[0].ms, 120_000);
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
        let SavePlan::Now(p, text) = m.save_plan(t) else { panic!("the first save writes at once") };
        write(&p, &text).unwrap();
        // never a key, a caption or anything said: only ids, model ids and counts
        let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(v["day"], "2026-12-07");
        assert_eq!(v["rows"][0]["key"], "a");
        assert_eq!(v["rows"][0]["tokens"], 229);
        let fields: Vec<&String> = v["rows"][0].as_object().unwrap().keys().collect();
        assert_eq!(fields.len(), 8, "{fields:?}");
        // read back by a new run
        let mut m2 = Meter::at(f.clone());
        let rows = m2.today(now + 60, t);
        assert_eq!((rows[0].talks, rows[0].tokens, rows[0].hits), (1, 229, 1));
        // a change soon after: one trailing write, not a second now
        m.tokens("a", M4, 1, now);
        assert_eq!(m.save_plan(t + Duration::from_secs(3)), SavePlan::Later(Duration::from_secs(7)));
        m.tokens("a", M4, 1, now);
        assert_eq!(m.save_plan(t + Duration::from_secs(4)), SavePlan::Nothing, "one trailing write is enough");
        let SavePlan::Now(_, text) = m.save_plan(t + Duration::from_secs(10)) else { panic!("the trailing write") };
        assert!(text.contains("\"tokens\": 231"));
        assert_eq!(m.save_plan(t + Duration::from_secs(30)), SavePlan::Nothing, "nothing new");
        // a file of another day starts from zero, and a broken file too
        let mut m3 = Meter::at(f.clone());
        assert!(m3.today(utc(2026, 12, 8, 9, 0), t).is_empty());
        std::fs::write(&f, "{ not json").unwrap();
        let mut m4 = Meter::at(f.clone());
        assert!(m4.today(now, t).is_empty());
        // a meter without a file never writes
        let mut m5 = Meter::default();
        m5.talk("a", M4, now);
        assert_eq!(m5.save_plan(t), SavePlan::Nothing);
    }

    #[test]
    fn a_quota_hit_is_kept_with_its_time() {
        let now = utc(2026, 12, 7, 22, 32);
        let mut m = Meter::default();
        m.hit("k1", M38, now);
        m.hit("k1", M38, now + 90);
        let rows = m.today(now + 100, Instant::now());
        assert_eq!((rows[0].hits, rows[0].hit_at, rows[0].talks), (2, Some(now + 90), 0));
        assert_eq!(rung_name(M38), "Gemini 3.8 Live");
        assert_eq!(rung_name("gemini-9-old"), "gemini-9-old");
    }
}
