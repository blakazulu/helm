//! Nova AI's choice of key and model: which key to use, which rung of the model ladder, and the
//! notices shown when that changes. Pure and in memory (one `Ladder` per app run): it sees key
//! ids and labels only, never secrets, and takes `now` (unix seconds) as a parameter.

use serde::Serialize;
use std::collections::{HashMap, HashSet};

use crate::nova_live::Fail;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rung {
    Live(&'static str),
    Text(&'static str),
}

/// (rung, display name, Hebrew is weaker with this one). The one place the ladder is written down.
pub const LADDER: [(Rung, &str, bool); 4] = [
    (Rung::Live("gemini-4-live"), "Gemini 4 Live", false),
    (Rung::Live("gemini-3.8-live"), "Gemini 3.8 Live", false),
    (
        Rung::Live("gemini-2.5-flash-native-audio-preview-12-2025"),
        "Gemini 2.5 native audio",
        true,
    ),
    (
        Rung::Text("gemini-3.5-flash-lite"),
        "Gemini 3.5 Flash Lite",
        false,
    ),
];

/// Whether a rung may ground its answers with Google Search, in `LADDER`'s order: Google's page
/// lists Grounding with Google Search on the free tier for the two newest Live models only; live
/// checks on 2026-12-11 showed a free key's setup with it refused with a quota close (`refuse_search`).
pub const GROUNDED: [bool; 4] = [true, true, false, false];

/// Whether this rung searches the web (`GROUNDED`); false past the ladder.
pub fn grounded(rung: usize) -> bool {
    GROUNDED.get(rung).copied().unwrap_or(false)
}

/// A rung's model id (`gemini-4-live`); "" past the ladder.
pub fn model_id(rung: usize) -> &'static str {
    match LADDER.get(rung).map(|r| r.0) {
        Some(Rung::Live(m) | Rung::Text(m)) => m,
        None => "",
    }
}

/// The text rung's place in `LADDER`.
pub const TEXT_RUNG: usize = 3;

/// The text rung's model id (the planner's model, `nova_plan`).
pub fn text_model() -> &'static str {
    match LADDER[TEXT_RUNG].0 {
        Rung::Text(m) | Rung::Live(m) => m,
    }
}

/// How many requests a day the free tier allows on a rung.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DayCap {
    /// No daily cap (AI Studio shows "unlimited").
    None,
    Requests(u32),
}

/// Google's free-tier limits per rung, in `LADDER`'s order: (requests a day, tokens a minute,
/// `None` when not known: the meter says "unknown", never a guess). Approximate: what AI Studio's limits page showed for a free key on
/// 2026-12-06 (the phase 1 spike); Google has no API that says them or what is left, and changes
/// them. The usage meter shows them next to what Nova counted, labelled approximate.
pub const FREE: [(DayCap, Option<u32>); 4] = [
    (DayCap::None, Some(65_000)),
    (DayCap::None, Some(65_000)),
    (DayCap::None, Some(1_000_000)),
    (DayCap::Requests(500), None),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Pick {
    Use { key_id: String, rung: usize },
    OutForToday,
    NoKeys,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Notice {
    pub kind: &'static str,
    pub text: String,
}

/// The `out` notice: no rung left today on the key in use.
pub const OUT_TEXT: &str = "I've hit today's free limit, back after midnight Pacific time.";
/// The `text` notice: the Live rungs are used up, the text rung is next.
pub const TEXT_TEXT: &str = "Live voice is used up for today. Using a text model and Windows' own voice.";
/// The `offline` notice.
pub const OFFLINE_TEXT: &str = "Cannot reach Google. Check the connection and click Nova AI to try again.";

/// A Live rung out of quota is skipped this long (Live has no daily cap on the free tier, only
/// tokens per minute); the text rung's quota and a missing model last the Pacific day.
pub const LIVE_QUOTA_SECS: i64 = 60;

type Day = (i32, u32, u32);

/// Until when a rung is used up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Until {
    /// The Pacific day it was used up.
    Day(Day),
    /// A unix second.
    At(i64),
}

#[derive(Default)]
pub struct Ladder {
    /// The keys as the engine last gave them (id, label), in failover order; labels for notices.
    keys: Vec<(String, String)>,
    refused: HashSet<String>,
    /// (key id, rung) -> until when it is used up.
    used: HashMap<(String, usize), Until>,
    /// (key id, rung) whose setup Google refused with Google Search but took without it (a free
    /// key on a grounded rung): talks there connect without search for the rest of the run.
    no_search: HashSet<(String, usize)>,
}

/// Days since 1970-01-01 of a civil date (proleptic Gregorian).
fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = i64::from(y) - i64::from(m <= 2);
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = (i64::from(m) + 9) % 12;
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The civil date of a day count since 1970-01-01.
fn civil_from_days(z: i64) -> Day {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = (yoe + era * 400) as i32 + i32::from(m <= 2);
    (y, m, d)
}

/// Day of the month of the nth Sunday (1-based) of a month.
fn nth_sunday(y: i32, m: u32, n: i64) -> u32 {
    // 1970-01-01 was a Thursday; 0 = Sunday.
    let wd = (days_from_civil(y, m, 1) + 4).rem_euclid(7);
    (1 + (7 - wd) % 7 + 7 * (n - 1)) as u32
}

/// The calendar day in US Pacific time (UTC-8, UTC-7 from the second Sunday of March at 02:00
/// local to the first Sunday of November at 02:00 local) at a unix time.
pub fn pacific_day(unix_secs: i64) -> (i32, u32, u32) {
    // The year in standard time: the switch dates never fall near New Year.
    let (y, _, _) = civil_from_days((unix_secs - 8 * 3600).div_euclid(86_400));
    // 02:00 PST is 10:00 UTC; 02:00 PDT is 09:00 UTC.
    let start = days_from_civil(y, 3, nth_sunday(y, 3, 2)) * 86_400 + 10 * 3600;
    let end = days_from_civil(y, 11, nth_sunday(y, 11, 1)) * 86_400 + 9 * 3600;
    let offset = if unix_secs >= start && unix_secs < end {
        7
    } else {
        8
    };
    civil_from_days((unix_secs - offset * 3600).div_euclid(86_400))
}

/// The unix second of the next midnight in US Pacific time after `unix_secs` (Google's daily
/// reset). Midnight is 07:00 UTC in daylight time and 08:00 UTC in standard time; the switches
/// happen at 02:00 local, never at midnight, so the day before a switch is 23 or 25 hours long.
pub fn next_pacific_midnight(unix_secs: i64) -> i64 {
    let (y, m, d) = pacific_day(unix_secs);
    midnight_of(days_from_civil(y, m, d) + 1)
}

/// The unix second the Pacific day of `unix_secs` began (its midnight).
pub fn pacific_day_start(unix_secs: i64) -> i64 {
    let (y, m, d) = pacific_day(unix_secs);
    midnight_of(days_from_civil(y, m, d))
}

/// Midnight Pacific of a day (days since 1970-01-01): 07:00 UTC when it is in daylight time, else 08:00.
fn midnight_of(days: i64) -> i64 {
    let day = civil_from_days(days);
    let pdt = days * 86_400 + 7 * 3600;
    if pacific_day(pdt) == day && pacific_day(pdt - 1) != day {
        pdt
    } else {
        pdt + 3600
    }
}

/// A Pacific day as "YYYY-MM-DD".
pub fn day_text((y, m, d): (i32, u32, u32)) -> String {
    format!("{y:04}-{m:02}-{d:02}")
}

impl Ladder {
    #[cfg(test)]
    pub fn new() -> Ladder {
        Ladder::default()
    }

    /// Tells the ladder the current keys (id, label), in failover order, so `record` can name a
    /// refused key and the key that comes next. The engine calls it with `pick`'s keys.
    pub fn set_keys(&mut self, keys: &[(String, String)]) {
        self.keys = keys.to_vec();
    }

    fn used_now(&self, key_id: &str, rung: usize, now: i64) -> bool {
        match self.used.get(&(key_id.to_string(), rung)) {
            Some(Until::Day(d)) => *d == pacific_day(now),
            Some(Until::At(t)) => now < *t,
            None => false,
        }
    }

    /// The first rung not used up now for a key.
    fn free_rung(&self, key_id: &str, now: i64) -> Option<usize> {
        (0..LADDER.len()).find(|&r| !self.used_now(key_id, r, now))
    }

    /// The label of a key; its id when the ladder was never told about it.
    fn label(&self, key_id: &str) -> String {
        self.keys
            .iter()
            .find(|(id, _)| id == key_id)
            .map(|(_, l)| l.clone())
            .unwrap_or_else(|| key_id.to_string())
    }

    /// The first key not refused in this run, then the first rung not used up now for it.
    /// A key with no rung left means `OutForToday`: never another key.
    pub fn pick(&self, keys: &[(String, String)], now: i64) -> Pick {
        let Some((id, _)) = keys.iter().find(|(id, _)| !self.refused.contains(id)) else {
            return Pick::NoKeys;
        };
        match self.free_rung(id, now) {
            Some(rung) => Pick::Use {
                key_id: id.clone(),
                rung,
            },
            None => Pick::OutForToday,
        }
    }

    /// Notes what happened on a key and rung. Returns the notice to show, if any.
    /// `Invalid` refuses the key for this run; `Quota` uses a Live rung up for
    /// `LIVE_QUOTA_SECS` and the text rung for the Pacific day; `Model` uses the rung up for the
    /// Pacific day; `Network` and `Other` change nothing.
    pub fn record(&mut self, key_id: &str, rung: usize, fail: Fail, now: i64) -> Option<Notice> {
        let notice = |kind: &'static str, text: String| Some(Notice { kind, text });
        match fail {
            Fail::Invalid => {
                self.refused.insert(key_id.to_string());
                let next = self
                    .keys
                    .iter()
                    .find(|(id, _)| !self.refused.contains(id))
                    .map(|(_, label)| label.clone());
                match next {
                    Some(next) => notice(
                        "refused",
                        format!(
                            "Google refused the key {}. Using {} instead.",
                            self.label(key_id),
                            next
                        ),
                    ),
                    None => notice(
                        "refused",
                        "Google refused your key. Check it in Settings > Nova AI keys and usage."
                            .to_string(),
                    ),
                }
            }
            Fail::Quota | Fail::Model => {
                if rung >= LADDER.len() {
                    return None;
                }
                let until = match (fail, LADDER[rung].0) {
                    (Fail::Quota, Rung::Live(_)) => Until::At(now + LIVE_QUOTA_SECS),
                    _ => Until::Day(pacific_day(now)),
                };
                self.used.insert((key_id.to_string(), rung), until);
                match self.free_rung(key_id, now) {
                    None => notice("out", OUT_TEXT.to_string()),
                    Some(next) => match LADDER[next].0 {
                        Rung::Text(_) => notice("text", TEXT_TEXT.to_string()),
                        Rung::Live(_) => {
                            let mut text = if fail == Fail::Quota {
                                format!(
                                    "The free per-minute limit for {} is reached. Switching to {}.",
                                    LADDER[rung].1, LADDER[next].1
                                )
                            } else {
                                format!(
                                    "{} is not available right now. Switching to {}.",
                                    LADDER[rung].1, LADDER[next].1
                                )
                            };
                            if LADDER[next].2 {
                                text.push_str(" Hebrew may be weaker with this one.");
                            }
                            notice("stepdown", text)
                        }
                    },
                }
            }
            Fail::Network => notice("offline", OFFLINE_TEXT.to_string()),
            Fail::Other => notice(
                "failed",
                "Something went wrong talking to Google. Click Nova AI to try again.".to_string(),
            ),
        }
    }

    /// Whether the text rung is free now for a key (the planner's check).
    pub fn text_free(&self, key_id: &str, now: i64) -> bool {
        !self.used_now(key_id, TEXT_RUNG, now)
    }

    /// Google refused this key and rung's setup with Google Search as a quota error: the rung
    /// is not used up (that is `record`), its talks go on without search for the run.
    pub fn refuse_search(&mut self, key_id: &str, rung: usize) {
        self.no_search.insert((key_id.to_string(), rung));
    }

    /// Whether this key and rung connect without Google Search (`refuse_search`).
    pub fn search_refused(&self, key_id: &str, rung: usize) -> bool {
        self.no_search.contains(&(key_id.to_string(), rung))
    }

    /// The label of the first key not refused in this run, when Google refused Google Search on
    /// it for a grounded rung (`refuse_search`); `None` otherwise. Settings' Google lane (W22).
    pub fn search_refused_first(&self, keys: &[(String, String)]) -> Option<String> {
        let (id, label) = keys.iter().find(|(id, _)| !self.refused.contains(id))?;
        (0..LADDER.len()).any(|r| grounded(r) && self.search_refused(id, r)).then(|| label.clone())
    }

    /// A Test that says ok: the key is no longer refused.
    pub fn key_ok(&mut self, key_id: &str) {
        self.refused.remove(key_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(ids: &[&str]) -> Vec<(String, String)> {
        ids.iter().map(|i| (i.to_string(), i.to_string())).collect()
    }

    /// Unix seconds of a UTC time.
    fn utc(y: i32, m: u32, d: u32, h: i64, mi: i64) -> i64 {
        days_from_civil(y, m, d) * 86_400 + h * 3600 + mi * 60
    }

    fn use_of(key: &str, rung: usize) -> Pick {
        Pick::Use {
            key_id: key.to_string(),
            rung,
        }
    }

    const NOON: i64 = 1_796_000_000; // 2026-11-30, a winter day

    #[test]
    fn quota_steps_down_on_the_same_key_never_the_next() {
        let ks = keys(&["A", "B"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        assert_eq!(l.pick(&ks, NOON), use_of("A", 0));
        let n = l.record("A", 0, Fail::Quota, NOON).unwrap();
        assert_eq!(n.kind, "stepdown");
        assert_eq!(
            n.text,
            "The free per-minute limit for Gemini 4 Live is reached. Switching to Gemini 3.8 Live."
        );
        assert_eq!(l.pick(&ks, NOON), use_of("A", 1));
        l.record("A", 1, Fail::Quota, NOON);
        l.record("A", 2, Fail::Quota, NOON);
        assert_eq!(l.pick(&ks, NOON), use_of("A", 3));
        let n = l.record("A", 3, Fail::Quota, NOON).unwrap();
        assert_eq!(l.pick(&ks, NOON), Pick::OutForToday);
        assert_eq!(n.kind, "out");
        assert_eq!(
            n.text,
            "I've hit today's free limit, back after midnight Pacific time."
        );
    }

    #[test]
    fn refused_key_moves_to_the_next() {
        let ks = vec![
            ("a".to_string(), "A".to_string()),
            ("b".to_string(), "B".to_string()),
        ];
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let n = l.record("a", 0, Fail::Invalid, NOON).unwrap();
        assert_eq!(n.kind, "refused");
        assert_eq!(n.text, "Google refused the key A. Using B instead.");
        assert_eq!(l.pick(&ks, NOON), use_of("b", 0));
        let n = l.record("b", 0, Fail::Invalid, NOON).unwrap();
        assert_eq!(n.kind, "refused");
        assert_eq!(
            n.text,
            "Google refused your key. Check it in Settings > Nova AI keys and usage."
        );
        assert_eq!(l.pick(&ks, NOON), Pick::NoKeys);
    }

    #[test]
    fn a_test_that_says_ok_clears_refused() {
        let ks = keys(&["A"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        l.record("A", 0, Fail::Invalid, NOON);
        assert_eq!(l.pick(&ks, NOON), Pick::NoKeys);
        l.key_ok("A");
        assert_eq!(l.pick(&ks, NOON), use_of("A", 0));
    }

    #[test]
    fn no_keys_at_all() {
        assert_eq!(Ladder::new().pick(&[], NOON), Pick::NoKeys);
    }

    #[test]
    fn a_key_out_for_today_is_not_swapped_for_another() {
        let ks = keys(&["A", "B"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        for r in 0..4 {
            l.record("A", r, Fail::Quota, NOON);
        }
        assert_eq!(l.pick(&ks, NOON), Pick::OutForToday);
    }

    #[test]
    fn model_error_steps_down_for_the_day() {
        let ks = keys(&["A"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let n = l.record("A", 0, Fail::Model, NOON).unwrap();
        assert_eq!(n.kind, "stepdown");
        assert_eq!(
            n.text,
            "Gemini 4 Live is not available right now. Switching to Gemini 3.8 Live."
        );
        assert_eq!(l.pick(&ks, NOON), use_of("A", 1));
        // a model that is not there stays skipped past the per-minute wait
        assert_eq!(l.pick(&ks, NOON + 3600), use_of("A", 1));
    }

    #[test]
    fn a_live_quota_lasts_a_minute_the_text_quota_the_pacific_day() {
        let ks = keys(&["A"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let night = utc(2026, 12, 7, 7, 30); // 2026-12-06 23:30 PST
        l.record("A", 0, Fail::Quota, night);
        assert_eq!(l.pick(&ks, night), use_of("A", 1));
        assert_eq!(l.pick(&ks, night + 59), use_of("A", 1));
        assert_eq!(l.pick(&ks, night + 60), use_of("A", 0));
        // the text rung: used up until midnight Pacific, however many minutes pass
        for r in 0..3 {
            l.record("A", r, Fail::Quota, night);
        }
        let n = l.record("A", 3, Fail::Quota, night).unwrap();
        assert_eq!(n.kind, "out");
        assert_eq!(l.pick(&ks, night + 30), Pick::OutForToday);
        // a minute on: the Live rungs are back, the text rung is not
        assert_eq!(l.pick(&ks, night + 60), use_of("A", 0));
        for r in 0..3 {
            l.record("A", r, Fail::Quota, utc(2026, 12, 7, 7, 58));
        }
        assert_eq!(l.pick(&ks, utc(2026, 12, 7, 7, 58)), Pick::OutForToday);
        // 00:01 PST: the text rung too (the Live rungs' minute has passed as well)
        assert_eq!(l.pick(&ks, utc(2026, 12, 7, 8, 1)), use_of("A", 0));
        let mut t = Ladder::new();
        t.set_keys(&ks);
        for r in 0..3 {
            t.record("A", r, Fail::Model, night);
        }
        t.record("A", 3, Fail::Quota, night);
        assert_eq!(t.pick(&ks, utc(2026, 12, 7, 7, 59)), Pick::OutForToday);
        assert_eq!(t.pick(&ks, utc(2026, 12, 7, 8, 1)), use_of("A", 0));
        // the new day: the text rung is free again even while the Live ones are not
        for r in 0..3 {
            t.record("A", r, Fail::Model, utc(2026, 12, 7, 8, 1));
        }
        assert_eq!(t.pick(&ks, utc(2026, 12, 7, 8, 2)), use_of("A", 3));
    }

    #[test]
    fn network_changes_nothing() {
        let ks = keys(&["A", "B"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let n = l.record("A", 0, Fail::Network, NOON).unwrap();
        assert_eq!(n.kind, "offline");
        assert_eq!(
            n.text,
            "Cannot reach Google. Check the connection and click Nova AI to try again."
        );
        assert_eq!(l.pick(&ks, NOON), use_of("A", 0));
    }

    #[test]
    fn other_changes_nothing_and_says_failed() {
        let ks = keys(&["A"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let n = l.record("A", 1, Fail::Other, NOON).unwrap();
        assert_eq!(n.kind, "failed");
        assert_eq!(
            n.text,
            "Something went wrong talking to Google. Click Nova AI to try again."
        );
        assert_eq!(l.pick(&ks, NOON), use_of("A", 0));
    }

    #[test]
    fn stepdown_to_25_warns_about_hebrew() {
        let ks = keys(&["A"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let n = l.record("A", 0, Fail::Quota, NOON).unwrap();
        assert!(!n.text.contains("Hebrew"));
        let n = l.record("A", 1, Fail::Quota, NOON).unwrap();
        assert_eq!(n.kind, "stepdown");
        assert_eq!(
            n.text,
            "The free per-minute limit for Gemini 3.8 Live is reached. Switching to Gemini 2.5 native audio. Hebrew may be weaker with this one."
        );
        let n = l.record("A", 2, Fail::Quota, NOON).unwrap();
        assert_eq!(n.kind, "text");
        assert_eq!(
            n.text,
            "Live voice is used up for today. Using a text model and Windows' own voice."
        );
    }

    #[test]
    fn a_model_failure_clears_after_midnight_pacific() {
        let ks = keys(&["A"]);
        let mut l = Ladder::new();
        l.set_keys(&ks);
        let night = utc(2026, 12, 7, 7, 30); // 2026-12-06 23:30 PST
        l.record("A", 0, Fail::Model, night);
        assert_eq!(l.pick(&ks, night), use_of("A", 1));
        assert_eq!(l.pick(&ks, utc(2026, 12, 7, 7, 59)), use_of("A", 1));
        assert_eq!(l.pick(&ks, utc(2026, 12, 7, 8, 1)), use_of("A", 0)); // 00:01 PST
    }

    #[test]
    fn pacific_day_across_both_switches_of_2026() {
        assert_eq!(pacific_day(utc(2026, 12, 7, 7, 30)), (2026, 12, 6));
        assert_eq!(pacific_day(utc(2026, 12, 7, 8, 0)), (2026, 12, 7));
        assert_eq!(pacific_day(0), (1969, 12, 31));
        // March 8: 02:00 PST (10:00 UTC) jumps to 03:00 PDT. Midnight is PST before, PDT after.
        assert_eq!(pacific_day(utc(2026, 3, 8, 7, 59)), (2026, 3, 7));
        assert_eq!(pacific_day(utc(2026, 3, 8, 8, 0)), (2026, 3, 8));
        assert_eq!(pacific_day(utc(2026, 3, 9, 6, 59)), (2026, 3, 8));
        assert_eq!(pacific_day(utc(2026, 3, 9, 7, 0)), (2026, 3, 9));
        // November 1: 02:00 PDT (09:00 UTC) falls back to 01:00 PST.
        assert_eq!(pacific_day(utc(2026, 11, 1, 6, 59)), (2026, 10, 31));
        assert_eq!(pacific_day(utc(2026, 11, 1, 7, 0)), (2026, 11, 1));
        assert_eq!(pacific_day(utc(2026, 11, 2, 7, 59)), (2026, 11, 1));
        assert_eq!(pacific_day(utc(2026, 11, 2, 8, 0)), (2026, 11, 2));
        // Other years: 2027's second Sunday of March is the 14th, first of November the 7th.
        assert_eq!(pacific_day(utc(2027, 3, 14, 7, 59)), (2027, 3, 13));
        assert_eq!(pacific_day(utc(2027, 3, 14, 8, 0)), (2027, 3, 14));
        assert_eq!(pacific_day(utc(2027, 11, 7, 6, 59)), (2027, 11, 6));
        assert_eq!(pacific_day(utc(2027, 11, 7, 7, 0)), (2027, 11, 7));
    }

    #[test]
    fn the_next_pacific_midnight_across_both_switches() {
        // winter: midnight PST is 08:00 UTC
        assert_eq!(next_pacific_midnight(utc(2026, 12, 7, 7, 30)), utc(2026, 12, 7, 8, 0));
        assert_eq!(next_pacific_midnight(utc(2026, 12, 7, 8, 0)), utc(2026, 12, 8, 8, 0));
        // summer: midnight PDT is 07:00 UTC
        assert_eq!(next_pacific_midnight(utc(2026, 7, 4, 12, 0)), utc(2026, 7, 5, 7, 0));
        // March 8, 2026 springs forward at 02:00: its midnight was PST, the next one is PDT (a 23 hour day)
        assert_eq!(next_pacific_midnight(utc(2026, 3, 7, 20, 0)), utc(2026, 3, 8, 8, 0));
        assert_eq!(next_pacific_midnight(utc(2026, 3, 8, 8, 0)), utc(2026, 3, 9, 7, 0));
        assert_eq!(next_pacific_midnight(utc(2026, 3, 9, 7, 0)) - utc(2026, 3, 9, 7, 0), 24 * 3600);
        // November 1, 2026 falls back at 02:00: its midnight was PDT, the next one is PST (a 25 hour day)
        assert_eq!(next_pacific_midnight(utc(2026, 10, 31, 20, 0)), utc(2026, 11, 1, 7, 0));
        assert_eq!(next_pacific_midnight(utc(2026, 11, 1, 7, 0)), utc(2026, 11, 2, 8, 0));
        // the reset is always the first second of the next Pacific day
        for t in [utc(2026, 3, 8, 9, 59), utc(2026, 11, 1, 8, 30), utc(2027, 3, 14, 6, 0), utc(2027, 11, 7, 12, 0)] {
            let r = next_pacific_midnight(t);
            assert!(r > t);
            assert_ne!(pacific_day(r - 1), pacific_day(r));
            assert_eq!(pacific_day(r - 1), pacific_day(t));
        }
        assert_eq!(day_text(pacific_day(utc(2026, 3, 8, 8, 0))), "2026-03-08");
        // and when today began: the 23 and 25 hour days end where the next one starts
        assert_eq!(pacific_day_start(utc(2026, 3, 8, 20, 0)), utc(2026, 3, 8, 8, 0));
        assert_eq!(pacific_day_start(utc(2026, 3, 9, 6, 59)), utc(2026, 3, 8, 8, 0));
        assert_eq!(pacific_day_start(utc(2026, 3, 9, 7, 0)), utc(2026, 3, 9, 7, 0));
        assert_eq!(pacific_day_start(utc(2026, 11, 2, 7, 59)), utc(2026, 11, 1, 7, 0));
        assert_eq!(pacific_day_start(utc(2026, 12, 7, 8, 0)), utc(2026, 12, 7, 8, 0));
    }

    #[test]
    fn the_free_limits_follow_the_ladder() {
        assert_eq!(FREE.len(), LADDER.len());
        // the Live rungs have no daily cap on the free tier, the text rung has one
        for (i, (r, _, _)) in LADDER.iter().enumerate() {
            assert_eq!(matches!(r, Rung::Text(_)), matches!(FREE[i].0, DayCap::Requests(_)));
        }
        assert_eq!(model_id(0), "gemini-4-live");
        assert_eq!(model_id(3), "gemini-3.5-flash-lite");
        assert_eq!(model_id(9), "");
    }

    #[test]
    fn ladder_matches_the_plan() {
        assert_eq!(LADDER.len(), 4);
        assert_eq!(LADDER[0].0, Rung::Live("gemini-4-live"));
        assert_eq!(LADDER[3].0, Rung::Text("gemini-3.5-flash-lite"));
        let weak: Vec<bool> = LADDER.iter().map(|r| r.2).collect();
        assert_eq!(weak, vec![false, false, true, false]);
    }

    #[test]
    fn text_model_is_the_text_rung() {
        assert_eq!(text_model(), "gemini-3.5-flash-lite");
        assert_eq!(LADDER[TEXT_RUNG].0, Rung::Text(text_model()));
        assert_eq!(LADDER.iter().filter(|r| matches!(r.0, Rung::Text(_))).count(), 1);
        // the planner may use the key while its text rung is free, whatever the Live rungs say
        let mut l = Ladder::new();
        assert!(l.text_free("A", NOON));
        l.record("A", 0, Fail::Quota, NOON);
        assert!(l.text_free("A", NOON));
        l.record("A", TEXT_RUNG, Fail::Quota, NOON);
        assert!(!l.text_free("A", NOON));
        assert!(l.text_free("B", NOON));
    }

    #[test]
    fn only_the_newest_live_rungs_search() {
        assert_eq!(GROUNDED.len(), LADDER.len());
        assert_eq!((0..5).map(grounded).collect::<Vec<_>>(), vec![true, true, false, false, false]);
    }

    #[test]
    fn a_search_refusal_is_kept_per_key_and_rung_and_uses_nothing_up() {
        let mut l = Ladder::new();
        assert!(!l.search_refused("A", 0));
        l.refuse_search("A", 0);
        assert!(l.search_refused("A", 0));
        assert!(!l.search_refused("A", 1));
        assert!(!l.search_refused("B", 0));
        // the rung itself stays free
        assert_eq!(l.pick(&[("A".into(), "Key A".into())], NOON), Pick::Use { key_id: "A".into(), rung: 0 });
    }
}
