//! Nova's web search with the user's own Tavily key. This first part holds the key check
//! (`GET /usage`): the answer's numbers (`parse_usage`), the seam (`SearchApi`: `TavilyApi` on
//! the network, `SandboxSearch` in sandbox mode, fakes in the tests) and the reason a Test
//! shows (`test_with`), with at most one Test per `TEST_EVERY` (`Gate`).
//!
//! The key goes only into the `Authorization: Bearer` header of a call to `api.tavily.com`,
//! never into a URL, an error or the log. Logs (the commands'): reason words and HTTP statuses.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use crate::nova;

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

/// Tavily, as Helm calls it. `TavilyApi` on the network, `SandboxSearch` in sandbox mode.
pub trait SearchApi {
    /// The key's usage (`GET /usage`).
    fn usage(&self, key: &str) -> Result<Usage, Fail>;
}

/// Tavily over HTTPS (`nova::agent_for`: Windows' certificates, statuses as answers).
pub struct TavilyApi;

impl SearchApi for TavilyApi {
    fn usage(&self, key: &str) -> Result<Usage, Fail> {
        let sent = nova::agent_for(USAGE_WAIT)
            .get(USAGE_URL)
            .config()
            .max_redirects(0) // a redirect is answered as it is (`other`), never followed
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
}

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
}
