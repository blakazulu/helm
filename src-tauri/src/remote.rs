//! Remote status of a project for its row marks and the changes popover: CI (GitHub check runs through `gh`), the
//! live Netlify site (netlify-cli), PRs that name the project (`gh pr list` on the repos in
//! `~/.claude/watch/repos.json`) and whether the changelog keeps up. The parsing here is pure; the rules are the
//! watch mod's (`~/.claude/mods/watch/hooks/poll.ts`), ported. Nothing here logs URLs, titles or CI error text.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const MIN: i64 = 60_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Ci {
    /// ok, fail or running
    pub state: String,
    pub summary: String,
    /// The failing job and step ("build › Run e2e"), when known.
    pub detail: String,
    /// The first error the failing check annotated.
    pub note: String,
    pub url: String,
    pub at: i64,
    /// The commit the result is for.
    #[serde(default)]
    pub sha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Deploy {
    pub state: String,
    pub summary: String,
    pub url: String,
    pub at: i64,
    #[serde(default)]
    pub sha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pr {
    pub label: String,
    pub number: u64,
    /// open, merged or closed
    pub state: String,
    /// ok, fail, running or none
    pub checks: String,
    pub url: String,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub version: String,
    pub has_changelog: bool,
    pub unreleased: u32,
    pub touched: bool,
    /// "" when fine, "missing" (no CHANGELOG.md) or "stale" (something to ship and CHANGELOG.md not part of it)
    pub problem: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Remote {
    pub top: String,
    pub ci: Option<Ci>,
    pub deploy: Option<Deploy>,
    pub prs: Vec<Pr>,
    pub release: Option<Release>,
    /// When this answer was made (the page's cadence).
    pub at: i64,
    /// When GitHub and Netlify last answered for it: older than `at` when a call failed and the last results were kept.
    #[serde(default)]
    pub ok_at: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Site {
    pub id: String,
    pub name: String,
    pub repo: String,
    pub branch: String,
    pub live_sha: String,
    pub live_at: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RawPr {
    pub repo: String,
    pub number: u64,
    pub title: String,
    pub state: String,
    pub checks: String,
    pub url: String,
    pub at: i64,
}

const FAILED: [&str; 5] = [
    "failure",
    "timed_out",
    "cancelled",
    "action_required",
    "startup_failure",
];

fn json(text: &str) -> Option<Value> {
    // a CLI may print a notice first (which can hold brackets) or something after: the first value that parses wins
    for (i, _) in text.match_indices(['[', '{']) {
        let mut it = serde_json::Deserializer::from_str(&text[i..]).into_iter::<Value>();
        if let Some(Ok(v)) = it.next() {
            return Some(v);
        }
    }
    None
}

fn str_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

/// One line, at most `max` characters.
pub fn label(s: &str, max: usize) -> String {
    let one = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() > max {
        format!(
            "{}...",
            one.chars().take(max.saturating_sub(3)).collect::<String>()
        )
    } else {
        one
    }
}

/// GitHub's check runs for one commit: failed beats running beats passed; None when there are none.
pub fn summarize_ci(runs_json: &str, now: i64) -> Option<Ci> {
    let v = json(runs_json)?;
    let runs = v
        .get("check_runs")
        .and_then(Value::as_array)
        .or_else(|| v.as_array())?;
    if runs.is_empty() {
        return None;
    }
    let done = |r: &Value| str_of(r, "status") == "completed";
    let failed: Vec<&Value> = runs
        .iter()
        .filter(|r| done(r) && FAILED.contains(&str_of(r, "conclusion")))
        .collect();
    let pending: Vec<&Value> = runs.iter().filter(|r| !done(r)).collect();
    let last = runs
        .iter()
        .map(|r| {
            let c = str_of(r, "completed_at");
            parse_time(if c.is_empty() {
                str_of(r, "started_at")
            } else {
                c
            })
        })
        .max()
        .unwrap_or(0);
    let ci = |state: &str, summary: String, at: i64, url: &str| Ci {
        state: state.into(),
        summary,
        detail: String::new(),
        note: String::new(),
        url: url.into(),
        at,
        sha: String::new(),
    };
    if let Some(f) = failed.first() {
        let more = if failed.len() > 1 {
            format!(" (+{})", failed.len() - 1)
        } else {
            String::new()
        };
        return Some(ci(
            "fail",
            label(&format!("{} failed{more}", str_of(f, "name")), 90),
            last,
            str_of(f, "html_url"),
        ));
    }
    if let Some(p) = pending.first() {
        return Some(ci(
            "running",
            format!("running {}/{}", runs.len() - pending.len(), runs.len()),
            now,
            str_of(p, "html_url"),
        ));
    }
    let n = runs.len();
    Some(ci(
        "ok",
        format!("{n} check{} passed", if n == 1 { "" } else { "s" }),
        last,
        str_of(&runs[0], "html_url"),
    ))
}

/// The failing job and step of a failed GitHub Actions check ("build › Run e2e"), and the first error it annotated.
pub fn ci_detail(job_json: &str, annotations_json: &str) -> (String, String) {
    let job = json(job_json);
    let mut parts = Vec::new();
    if let Some(j) = &job {
        if !str_of(j, "name").is_empty() {
            parts.push(str_of(j, "name").to_string());
        }
        if let Some(step) = j
            .get("steps")
            .and_then(Value::as_array)
            .and_then(|s| s.iter().find(|x| FAILED.contains(&str_of(x, "conclusion"))))
        {
            parts.push(str_of(step, "name").to_string());
        }
    }
    let notes = json(annotations_json)
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    let first = notes
        .iter()
        .find(|a| str_of(a, "annotation_level") == "failure")
        .or(notes.first());
    let note = first
        .map(|a| {
            if str_of(a, "message").is_empty() {
                str_of(a, "title")
            } else {
                str_of(a, "message")
            }
        })
        .unwrap_or("");
    (parts.join(" › "), label(note, 90))
}

pub fn sites_from(json_text: &str) -> Option<Vec<Site>> {
    let v = json(json_text)?;
    let list = v.as_array()?;
    Some(
        list.iter()
            .map(|s| {
                let b = s.get("build_settings").cloned().unwrap_or(Value::Null);
                let p = s.get("published_deploy").cloned().unwrap_or(Value::Null);
                Site {
                    id: str_of(s, "id").into(),
                    name: str_of(s, "name").into(),
                    repo: str_of(&b, "repo_url")
                        .to_lowercase()
                        .trim_end_matches(".git")
                        .to_string(),
                    branch: str_of(&b, "repo_branch").into(),
                    live_sha: str_of(&p, "commit_ref").into(),
                    live_at: parse_time(str_of(&p, "published_at")),
                }
            })
            .collect(),
    )
}

/// The Netlify site this project's branch builds: by its linked repo (any host), else by the commit it has live.
pub fn site_for<'a>(
    remote: &str,
    branch: &str,
    shas: &[&str],
    sites: &'a [Site],
) -> Option<&'a Site> {
    if !remote.is_empty()
        && let Some(s) = sites
            .iter()
            .find(|s| remote_of(&s.repo) == remote && s.branch == branch)
    {
        return Some(s);
    }
    let shas: Vec<&str> = shas.iter().copied().filter(|x| !x.is_empty()).collect();
    if shas.is_empty() {
        return None;
    }
    sites
        .iter()
        .find(|s| !s.live_sha.is_empty() && shas.contains(&s.live_sha.as_str()))
}

const BUILDING: [&str; 11] = [
    "new",
    "enqueued",
    "building",
    "uploading",
    "uploaded",
    "preparing",
    "prepared",
    "processing",
    "processed",
    "accepted",
    "pending_review",
];

/// The deploy for the pushed commit when there is one: building, live, skipped or failed; none yet means waiting
/// (Netlify usually starts within a minute or two of the push) for 20 minutes, then the older live commit.
pub fn deploy_from(
    json_text: &str,
    origin_sha: &str,
    origin_at: i64,
    site: &Site,
    now: i64,
) -> Deploy {
    let url = format!("https://app.netlify.com/sites/{}/deploys", site.name);
    let d = |state: &str, summary: String, at: i64| Deploy {
        state: state.into(),
        summary,
        url: url.clone(),
        at,
        sha: origin_sha.to_string(),
    };
    let list = json(json_text)
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    if let Some(m) = list
        .iter()
        .find(|x| !origin_sha.is_empty() && str_of(x, "commit_ref") == origin_sha)
    {
        let state = str_of(m, "state");
        let created = parse_time(str_of(m, "created_at"));
        if BUILDING.contains(&state) {
            return d("running", "Netlify deploying".into(), now);
        }
        if state == "ready" {
            let p = parse_time(str_of(m, "published_at"));
            return d(
                "ok",
                "Live on Netlify".into(),
                if p > 0 { p } else { created },
            );
        }
        let err = str_of(m, "error_message").to_lowercase();
        if state == "skipped"
            || err.contains("no content change")
            || err.contains("skipp")
            || err.contains("ignor")
        {
            return d("ok", "Live on Netlify (build skipped)".into(), site.live_at);
        }
        return d(
            "fail",
            format!(
                "Netlify deploy {}",
                if state == "error" { "failed" } else { state }
            ),
            if created > 0 { created } else { now },
        );
    }
    if origin_at > 0 && now - origin_at < 20 * MIN {
        return d("running", "waiting for Netlify".into(), now);
    }
    let sha: String = site.live_sha.chars().take(7).collect();
    d(
        "ok",
        format!(
            "Live on Netlify ({})",
            if sha.is_empty() {
                "older commit".to_string()
            } else {
                sha
            }
        ),
        site.live_at,
    )
}

fn rollup(checks: Option<&Vec<Value>>) -> &'static str {
    let Some(c) = checks.filter(|c| !c.is_empty()) else {
        return "none";
    };
    let bad = [
        "FAILURE",
        "ERROR",
        "TIMED_OUT",
        "ACTION_REQUIRED",
        "STARTUP_FAILURE",
    ];
    let of = |x: &Value, a: &str, b: &str| {
        if str_of(x, a).is_empty() {
            str_of(x, b).to_string()
        } else {
            str_of(x, a).to_string()
        }
    };
    if c.iter()
        .any(|x| bad.contains(&of(x, "conclusion", "state").as_str()))
    {
        return "fail";
    }
    if c.iter().any(|x| {
        let st = str_of(x, "status");
        (!st.is_empty() && st != "COMPLETED")
            || matches!(str_of(x, "state"), "PENDING" | "EXPECTED")
    }) {
        return "running";
    }
    "ok"
}

pub fn prs_from(json_text: &str, repo: &str) -> Vec<RawPr> {
    let list = json(json_text)
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    list.iter()
        .map(|p| RawPr {
            repo: repo.into(),
            number: p.get("number").and_then(Value::as_u64).unwrap_or(0),
            title: str_of(p, "title").into(),
            state: str_of(p, "state").to_lowercase(),
            checks: rollup(p.get("statusCheckRollup").and_then(Value::as_array)).into(),
            url: str_of(p, "url").into(),
            at: parse_time(str_of(p, "updatedAt")),
        })
        .collect()
}

/// PRs whose title names the project as a word (winget's "blakazulu.Findra version 0.9.0"): open ones and ones
/// closed or merged in the last 3 days, newest 2.
pub fn match_prs(name: &str, prs: &[RawPr], now: i64) -> Vec<Pr> {
    let words = |t: &str| -> Vec<String> {
        t.to_lowercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_string)
            .collect()
    };
    let want = words(name);
    if want.is_empty() {
        return Vec::new();
    }
    let names = |title: &str| words(title).windows(want.len()).any(|w| w == want.as_slice());
    let mut got: Vec<&RawPr> = prs
        .iter()
        .filter(|p| names(&p.title) && (p.state == "open" || now - p.at < 3 * 24 * 60 * MIN))
        .collect();
    got.sort_by_key(|p| std::cmp::Reverse(p.at));
    got.into_iter()
        .take(2)
        .map(|p| Pr {
            label: p
                .repo
                .rsplit('/')
                .next()
                .unwrap_or("PR")
                .split('-')
                .next()
                .unwrap_or("PR")
                .to_string(),
            number: p.number,
            state: p.state.clone(),
            checks: p.checks.clone(),
            url: p.url.clone(),
            at: p.at,
        })
        .collect()
}

/// List items under `## [Unreleased]`, up to the next `## ` heading.
pub fn unreleased_count(changelog: &str) -> u32 {
    let mut lines = changelog.lines();
    if !lines.by_ref().any(|l| {
        let t = l.trim_start().to_lowercase();
        t.starts_with("##") && !t.starts_with("###") && t.contains("unreleased")
    }) {
        return 0;
    }
    let mut n = 0;
    for l in lines {
        if l.starts_with("## ") {
            break;
        }
        let t = l.trim_start();
        if (t.starts_with("- ") || t.starts_with("* ")) && t.len() > 2 {
            n += 1;
        }
    }
    n
}

/// package.json's version, else the latest tag without its "v".
pub fn version_of(package_json: &str, tag: &str) -> String {
    json(package_json)
        .and_then(|v| v.get("version").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_else(|| tag.trim_start_matches('v').to_string())
}

/// Projects that never get a changelog, by the user's rule.
const NO_CHANGELOG: [&str; 3] = ["mypart", "postman-testing", "vidaa-demo"];

/// `pending`: something to ship (changed files or unpushed commits); `touched`: CHANGELOG.md is among the changes.
pub fn release_for(
    name: &str,
    version: &str,
    changelog: Option<&str>,
    touched: bool,
    pending: bool,
) -> Option<Release> {
    if NO_CHANGELOG.contains(&name.to_lowercase().as_str()) {
        return None;
    }
    let problem = match changelog {
        None => "missing",
        Some(_) if pending && !touched => "stale",
        _ => "",
    };
    Some(Release {
        version: version.into(),
        has_changelog: changelog.is_some(),
        unreleased: changelog.map(unreleased_count).unwrap_or(0),
        touched,
        problem: problem.into(),
    })
}

/// Any remote URL as "host/owner/name", lower case: "https://x@bitbucket.org/a/b.git" and "git@github.com:a/b" alike.
pub fn remote_of(url: &str) -> String {
    let u = url.trim();
    let rest = match u.find("://") {
        Some(i) => &u[i + 3..],
        None => u,
    };
    let rest = match rest.find('@') {
        Some(i) if !rest[..i].contains('/') => &rest[i + 1..],
        _ => rest,
    };
    let Some(cut) = rest.find([':', '/']) else {
        return String::new();
    };
    let (host, path) = (
        &rest[..cut],
        rest[cut + 1..]
            .trim_end_matches('/')
            .trim_end_matches(".git"),
    );
    if host.is_empty() || path.is_empty() {
        return String::new();
    }
    format!("{host}/{path}").to_lowercase()
}

/// "owner/name" of a GitHub remote, as written; "" for any other host.
pub fn slug_of(url: &str) -> String {
    let u = url.trim();
    // ASCII lower case keeps every byte where it was, so the offset found there is valid in `u`
    let Some(i) = u.to_ascii_lowercase().find("github.com") else {
        return String::new();
    };
    let mut rest = &u[i + "github.com".len()..];
    // an ssh host alias ("github.com-work:owner/repo") is github.com too
    if let Some(a) = rest.strip_prefix('-') {
        rest = a.find([':', '/']).map(|k| &a[k..]).unwrap_or("");
    }
    let rest = rest
        .trim_start_matches([':', '/'])
        .trim_end_matches('/')
        .trim_end_matches(".git");
    if rest.split('/').count() == 2 && !rest.contains(' ') && !rest.starts_with('/') && !rest.ends_with('/') {
        rest.to_string()
    } else {
        String::new()
    }
}

/// An RFC 3339 time ("2026-10-08T21:25:24Z", with optional fraction and offset) as UTC milliseconds; 0 when unreadable.
pub fn parse_time(s: &str) -> i64 {
    let b = s.trim().as_bytes();
    if b.len() < 19 {
        return 0;
    }
    let num = |a: usize, n: usize| -> Option<i64> {
        std::str::from_utf8(b.get(a..a + n)?).ok()?.parse().ok()
    };
    let (Some(y), Some(mo), Some(d), Some(h), Some(mi), Some(se)) = (
        num(0, 4),
        num(5, 2),
        num(8, 2),
        num(11, 2),
        num(14, 2),
        num(17, 2),
    ) else {
        return 0;
    };
    let mut i = 19;
    let mut ms = 0;
    if b.get(i) == Some(&b'.') {
        let start = i + 1;
        i = start;
        while b.get(i).is_some_and(u8::is_ascii_digit) {
            i += 1;
        }
        let frac = std::str::from_utf8(&b[start..i]).unwrap_or("0");
        let f3: String = frac.chars().chain(std::iter::repeat('0')).take(3).collect();
        ms = f3.parse().unwrap_or(0);
    }
    let off = match b.get(i) {
        Some(b'+') | Some(b'-') => {
            let sign = if b[i] == b'-' { -1 } else { 1 };
            sign * (num(i + 1, 2).unwrap_or(0) * 60 + num(i + 4, 2).unwrap_or(0))
        }
        _ => 0,
    };
    // days from 1970-01-01 (Howard Hinnant's days_from_civil)
    let yy = if mo <= 2 { y - 1 } else { y };
    let era = if yy >= 0 { yy } else { yy - 399 } / 400;
    let yoe = yy - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    ((days * 86_400 + h * 3600 + mi * 60 + se - off * 60) * 1000) + ms
}


/// The page may open these in the browser: https on github.com or app.netlify.com, no user name or password.
pub fn web_url_ok(url: &str) -> bool {
    let Ok(u) = tauri::Url::parse(url) else {
        return false;
    };
    u.scheme() == "https"
        && u.username().is_empty()
        && u.password().is_none()
        && u.port().is_none()
        && matches!(u.host_str(), Some("github.com" | "app.netlify.com"))
}

// ---------------- the runner: what gh, netlify-cli and git say about each project ----------------

/// One program's result, as the runner gives it back (`code` None: it could not run, or timed out).
#[derive(Debug, Clone, Default)]
pub struct Out {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

/// Runs a program directly (no shell). The app uses `exec::run_program`; tests use a stub.
pub trait Runner: Sync {
    fn run(&self, program: &str, args: &[String], cwd: Option<&str>, timeout_ms: u64) -> Out;
}

/// The caches and the tools found missing, kept for the process (one per app; tests make their own).
#[derive(Default)]
pub struct Poller {
    pub sites: std::sync::Mutex<Option<(i64, Vec<Site>)>>,
    pub prs: std::sync::Mutex<Option<(i64, Vec<RawPr>)>>,
    pub gh_off: std::sync::atomic::AtomicBool,
    pub netlify_off: std::sync::atomic::AtomicBool,
    /// The last answer per project (lower-case path): finished results for the same commit are not asked again, and a
    /// failed call keeps the last result with its time instead of clearing the mark.
    pub last: std::sync::Mutex<std::collections::HashMap<String, Remote>>,
    /// Whether the last Netlify site list came back (false: offline or failing, and no list yet).
    pub sites_ok: std::sync::atomic::AtomicBool,
}

impl Poller {
    /// The remote status of each of `tops`. `fixture`: in sandbox mode, `<sandbox>/remote.json` is read instead
    /// (a list of `Remote`; only the asked tops are returned). `netlify_js`: netlify-cli's `bin/run.js`;
    /// `pr_repos`: the repos whose PRs are matched to projects by name.
    // the inputs are what the command gathers once (fixture, netlify-cli, PR repos); a struct for them would only be passed through
    #[allow(clippy::too_many_arguments)]
    pub fn status(
        &self,
        run: &dyn Runner,
        tops: &[String],
        force: bool,
        now: i64,
        fixture: Option<&std::path::Path>,
        netlify_js: Option<&std::path::Path>,
        pr_repos: &[String],
    ) -> Vec<Remote> {
        if let Some(f) = fixture {
            let list: Vec<Remote> = std::fs::read_to_string(f)
                .ok()
                .and_then(|t| serde_json::from_str(&t).ok())
                .unwrap_or_default();
            return tops
                .iter()
                .map(|t| match list.iter().find(|r| same_path(&r.top, t)) {
                    Some(r) => Remote { top: t.clone(), ..r.clone() },
                    None => Remote { top: t.clone(), at: now, ok_at: now, ..Default::default() },
                })
                .collect();
        }
        if force {
            // the person asked: a tool that was missing or signed out gets another try (they may have signed in)
            self.gh_off.store(false, std::sync::atomic::Ordering::Relaxed);
            self.netlify_off.store(false, std::sync::atomic::Ordering::Relaxed);
        }
        let sites = self.sites(run, force, now, netlify_js);
        let prs = self.prs(run, force, now, pr_repos);
        let mut out: Vec<Remote> = Vec::with_capacity(tops.len());
        // at most 4 projects at once: each runs a few git commands and up to 4 gh or netlify calls
        for chunk in tops.chunks(4) {
            let got: Vec<Remote> = std::thread::scope(|sc| {
                let hs: Vec<_> = chunk
                    .iter()
                    .map(|t| sc.spawn(|| self.project(run, t, now, &sites, &prs, netlify_js)))
                    .collect();
                hs.into_iter()
                    .zip(chunk)
                    .map(|(h, t)| {
                        h.join().unwrap_or_else(|_| Remote {
                            top: t.clone(),
                            at: now,
                            ..Default::default()
                        })
                    })
                    .collect()
            });
            out.extend(got);
        }
        out
    }

    fn off(&self, gh: bool) -> &std::sync::atomic::AtomicBool {
        if gh { &self.gh_off } else { &self.netlify_off }
    }

    /// Runs gh (or netlify-cli through node); a tool that is missing or signed out is not run again.
    fn tool(&self, run: &dyn Runner, gh: bool, args: Vec<String>, cwd: Option<&str>) -> Option<String> {
        use std::sync::atomic::Ordering;
        if self.off(gh).load(Ordering::Relaxed) {
            return None;
        }
        let r = if gh {
            run.run("gh", &args, cwd, 30_000)
        } else {
            run.run("node", &args, cwd, 60_000)
        };
        let err = format!("{} {}", r.stderr, if r.code == Some(0) { "" } else { r.stdout.as_str() }).to_lowercase();
        let missing = r.code.is_none()
            && (err.contains("not found") || err.contains("cannot find") || err.contains("could not start"));
        let signed_out = r.code != Some(0)
            && (err.contains("gh auth login")
                || err.contains("not logged in")
                || err.contains("netlify login")
                || err.contains("authentication required")
                || (!gh && (err.contains("unauthorized") || err.contains(" 401"))));
        if missing || signed_out {
            // several projects run at once: only the first to notice says so
            if !self.off(gh).swap(true, Ordering::Relaxed) {
                tracing::warn!(
                    area = "remote",
                    tool = if gh { "gh" } else { "netlify" },
                    why = if missing { "missing" } else { "signed out" },
                    "tool skipped until the next refresh"
                );
            }
            return None;
        }
        (r.code == Some(0)).then_some(r.stdout)
    }

    fn sites(
        &self,
        run: &dyn Runner,
        force: bool,
        now: i64,
        js: Option<&std::path::Path>,
    ) -> Vec<Site> {
        let mut c = self.sites.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, list)) = c.as_ref()
            && !force
            && now - at < 3 * MIN
        {
            return list.clone();
        }
        let Some(js) = js else { return Vec::new() };
        let args = vec![
            js.to_string_lossy().into_owned(),
            "api".into(),
            "listSites".into(),
            "--data".into(),
            r#"{"filter":"all","per_page":100}"#.into(),
        ];
        let list = self
            .tool(run, false, args, None)
            .and_then(|o| sites_from(&o));
        self.sites_ok
            .store(list.is_some() || c.is_some(), std::sync::atomic::Ordering::Relaxed);
        match list {
            Some(l) => {
                *c = Some((now, l.clone()));
                l
            }
            None => c.as_ref().map(|(_, l)| l.clone()).unwrap_or_default(),
        }
    }

    fn prs(&self, run: &dyn Runner, force: bool, now: i64, repos: &[String]) -> Vec<RawPr> {
        let mut c = self.prs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, list)) = c.as_ref()
            && !force
            && now - at < 10 * MIN
        {
            return list.clone();
        }
        let mut all = Vec::new();
        let mut any = false;
        for repo in repos {
            let args = [
                "pr",
                "list",
                "--repo",
                repo,
                "--author",
                "@me",
                "--state",
                "all",
                "--limit",
                "10",
                "--json",
                "number,title,state,updatedAt,url,statusCheckRollup",
            ]
            .iter()
            .map(|x| x.to_string())
            .collect();
            if let Some(o) = self.tool(run, true, args, None) {
                any = true;
                all.extend(prs_from(&o, repo));
            }
        }
        if any || repos.is_empty() {
            *c = Some((now, all.clone()));
            all
        } else {
            c.as_ref().map(|(_, l)| l.clone()).unwrap_or_default()
        }
    }

    fn project(
        &self,
        run: &dyn Runner,
        top: &str,
        now: i64,
        sites: &[Site],
        prs: &[RawPr],
        js: Option<&std::path::Path>,
    ) -> Remote {
        let git = |args: &[&str]| {
            let mut a = vec!["--no-optional-locks".to_string()];
            a.extend(args.iter().map(|x| x.to_string()));
            let r = run.run("git", &a, Some(top), 10_000);
            (r.code == Some(0))
                .then(|| r.stdout.trim().to_string())
                .filter(|x| !x.is_empty())
        };
        let name = std::path::Path::new(top)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let url = git(&["remote", "get-url", "origin"]).unwrap_or_default();
        let branch = git(&["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default();
        let origin_ref = format!("origin/{branch}");
        let origin = if branch.is_empty() {
            None
        } else {
            git(&["rev-parse", &origin_ref])
        };
        let origin_at = if origin.is_some() {
            git(&["log", "-1", "--format=%ct", &origin_ref])
                .and_then(|x| x.parse::<i64>().ok())
                .map(|x| x * 1000)
                .unwrap_or(0)
        } else {
            0
        };
        let head = git(&["rev-parse", "HEAD"]).unwrap_or_default();
        let status = git(&["status", "--porcelain", "-b"]).unwrap_or_default();
        let mut lines = status.lines();
        let header = lines.next().unwrap_or("");
        let files: Vec<&str> = lines.collect();
        let ahead = header.contains("[ahead");
        let pending = !files.is_empty() || ahead;
        let root_log = |f: &str| f.trim().trim_matches('"').eq_ignore_ascii_case("CHANGELOG.md");
        let mut touched = files.iter().any(|l| l.get(3..).is_some_and(root_log));
        if !touched && ahead {
            touched = git(&["diff", "--name-only", "@{u}..HEAD"])
                .is_some_and(|d| d.lines().any(root_log));
        }
        let key = top.replace('\\', "/").to_lowercase();
        let prev = self
            .last
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&key)
            .cloned()
            .unwrap_or_default();
        // a call that was needed and did not answer: the last result stays, and so does its time
        let mut failed = false;

        let mut ci = None;
        let slug = slug_of(&url);
        if let (false, Some(sha)) = (slug.is_empty(), origin.as_deref())
            && let Some(done) = prev
                .ci
                .as_ref()
                .filter(|c| c.sha == sha && c.state != "running")
        {
            ci = Some(done.clone());
        } else if let (false, Some(sha)) = (slug.is_empty(), origin.as_deref()) {
            let runs = self.tool(
                run,
                true,
                vec![
                    "api".into(),
                    format!("repos/{slug}/commits/{sha}/check-runs?per_page=100"),
                ],
                Some(top),
            );
            if let Some(runs) = runs {
                ci = summarize_ci(&runs, now).map(|c| Ci { sha: sha.to_string(), ..c });
                if let Some(c) = ci.as_mut().filter(|c| c.state == "fail")
                    && let Some(id) = first_failed_id(&runs)
                {
                    let job = self
                        .tool(
                            run,
                            true,
                            vec!["api".into(), format!("repos/{slug}/actions/jobs/{id}")],
                            Some(top),
                        )
                        .unwrap_or_default();
                    let notes = self
                        .tool(
                            run,
                            true,
                            vec![
                                "api".into(),
                                format!("repos/{slug}/check-runs/{id}/annotations"),
                            ],
                            Some(top),
                        )
                        .unwrap_or_default();
                    let (detail, note) = ci_detail(&job, &notes);
                    c.detail = detail;
                    c.note = note;
                }
            } else {
                failed = true;
                ci = prev.ci.clone();
            }
        }

        let mut deploy = None;
        let shas: Vec<&str> = [origin.as_deref().unwrap_or(""), head.as_str()]
            .into_iter()
            .filter(|x| !x.is_empty())
            .collect();
        let origin_sha = origin.as_deref().unwrap_or("");
        let site = site_for(&remote_of(&url), &branch, &shas, sites);
        if let Some(site) = site.filter(|s| !origin_sha.is_empty() && s.live_sha == origin_sha) {
            deploy = Some(Deploy {
                state: "ok".into(),
                summary: "Live on Netlify".into(),
                url: format!("https://app.netlify.com/sites/{}/deploys", site.name),
                at: site.live_at,
                sha: origin_sha.into(),
            });
        } else if let Some(done) = prev
            .deploy
            .as_ref()
            .filter(|d| site.is_some() && !origin_sha.is_empty() && d.sha == origin_sha && d.state != "running")
        {
            deploy = Some(done.clone());
        } else if let (Some(site), Some(js)) = (site, js) {
            let data = serde_json::json!({ "site_id": site.id, "per_page": 8 }).to_string();
            let args = vec![
                js.to_string_lossy().into_owned(),
                "api".into(),
                "listSiteDeploys".into(),
                "--data".into(),
                data,
            ];
            if let Some(o) = self.tool(run, false, args, None) {
                deploy = Some(deploy_from(&o, origin_sha, origin_at, site, now));
            } else {
                failed = true;
                deploy = prev.deploy.clone();
            }
        } else if site.is_none()
            && prev.deploy.is_some()
            && !self.sites_ok.load(std::sync::atomic::Ordering::Relaxed)
        {
            // the site list did not come back: the last deploy stays
            failed = true;
            deploy = prev.deploy.clone();
        }

        let dir = std::path::Path::new(top);
        let pkg = std::fs::read_to_string(dir.join("package.json")).unwrap_or_default();
        let changelog = std::fs::read_to_string(dir.join("CHANGELOG.md")).ok();
        let mut version = version_of(&pkg, "");
        if version.is_empty() {
            version = version_of(
                "",
                &git(&["describe", "--tags", "--abbrev=0"]).unwrap_or_default(),
            );
        }
        let release = release_for(&name, &version, changelog.as_deref(), touched, pending);

        let got = Remote {
            top: top.to_string(),
            ci,
            deploy,
            prs: match_prs(&name, prs, now),
            release,
            at: now,
            ok_at: if failed { prev.ok_at } else { now },
        };
        self.last
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(key, got.clone());
        got
    }
}

/// The id of the first failed check run in GitHub's list.
fn first_failed_id(runs_json: &str) -> Option<u64> {
    let v = json(runs_json)?;
    v.get("check_runs")?
        .as_array()?
        .iter()
        .find(|r| str_of(r, "status") == "completed" && FAILED.contains(&str_of(r, "conclusion")))?
        .get("id")?
        .as_u64()
}

/// Two paths are the same project: case and separators do not count (Windows).
fn same_path(a: &str, b: &str) -> bool {
    let n = |x: &str| x.replace('\\', "/").trim_end_matches('/').to_lowercase();
    n(a) == n(b)
}

/// The app's runner: `exec::run_program`, no shell, no prompts.
pub struct Real;
impl Runner for Real {
    fn run(&self, program: &str, args: &[String], cwd: Option<&str>, timeout_ms: u64) -> Out {
        let r = crate::exec::run_program(
            program,
            args,
            cwd,
            &[
                ("GIT_TERMINAL_PROMPT", "0"),
                ("GH_PROMPT_DISABLED", "1"),
                ("NO_COLOR", "1"),
            ],
            timeout_ms,
        );
        let stderr = match r.failure {
            Some(f) => format!("{f} {}", r.stderr),
            None => r.stderr,
        };
        Out {
            code: r.code,
            stdout: r.stdout,
            stderr,
        }
    }
}

/// The app's poller (caches and missing tools for the process).
pub fn poller() -> &'static Poller {
    static P: std::sync::OnceLock<Poller> = std::sync::OnceLock::new();
    P.get_or_init(Poller::default)
}

/// netlify-cli's entry point when it is installed globally with npm.
pub fn netlify_js() -> Option<std::path::PathBuf> {
    let p = std::path::PathBuf::from(std::env::var_os("APPDATA")?)
        .join("npm")
        .join("node_modules")
        .join("netlify-cli")
        .join("bin")
        .join("run.js");
    if p.exists() {
        return Some(p);
    }
    static SAID: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if !SAID.swap(true, std::sync::atomic::Ordering::Relaxed) {
        tracing::warn!(area = "remote", tool = "netlify", why = "missing", "tool skipped until the next refresh");
    }
    None
}

/// The repos whose PRs are matched to projects, from `~/.claude/watch/repos.json` (`{"prRepos":[...]}`).
pub fn pr_repos() -> Vec<String> {
    let Some(home) = std::env::var_os("USERPROFILE") else {
        return Vec::new();
    };
    let p = std::path::PathBuf::from(home)
        .join(".claude")
        .join("watch")
        .join("repos.json");
    std::fs::read_to_string(p)
        .ok()
        .and_then(|t| json(&t))
        .and_then(|v| v.get("prRepos").and_then(Value::as_array).cloned())
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::sync::atomic::{AtomicUsize, Ordering};

    /// git answers as a GitHub project on main with one pushed commit; gh is missing.
    struct NoGh {
        gh_calls: AtomicUsize,
    }
    impl Runner for NoGh {
        fn run(&self, program: &str, args: &[String], _cwd: Option<&str>, _t: u64) -> Out {
            let ok = |s: &str| Out {
                code: Some(0),
                stdout: s.into(),
                stderr: String::new(),
            };
            match program {
                "gh" => {
                    self.gh_calls.fetch_add(1, Ordering::SeqCst);
                    Out {
                        code: None,
                        stdout: String::new(),
                        stderr: "program not found".into(),
                    }
                }
                "git" if args.iter().any(|a| a == "get-url") => {
                    ok("https://github.com/o/proj.git\n")
                }
                "git" if args.iter().any(|a| a == "--abbrev-ref") => ok("main\n"),
                "git" if args.iter().any(|a| a == "--format=%ct") => ok("1791494724\n"),
                "git" if args.iter().any(|a| a == "rev-parse") => ok("abc123\n"),
                "git" if args.iter().any(|a| a == "status") => ok("## main...origin/main\n"),
                _ => Out {
                    code: Some(1),
                    ..Default::default()
                },
            }
        }
    }

    #[test]
    fn only_github_and_netlify_pages_open_in_the_browser() {
        assert!(web_url_ok("https://github.com/o/r/actions/runs/1"));
        assert!(web_url_ok("https://app.netlify.com/sites/x/deploys"));
        assert!(!web_url_ok("http://github.com/o/r"));
        assert!(!web_url_ok("https://user@github.com/o/r"));
        assert!(!web_url_ok("https://github.com.evil.com/x"));
        assert!(!web_url_ok("https://evil.com/github.com"));
        assert!(!web_url_ok("javascript:alert(1)"));
        assert!(!web_url_ok(""));
    }

    /// A GitHub project with a Netlify site: what git, gh and netlify-cli answer, switchable to failing.
    struct Net {
        status: String,
        diff: String,
        runs: String,
        live: String,
        fail: std::sync::atomic::AtomicBool,
        gh_runs: AtomicUsize,
        deploys: AtomicUsize,
    }
    impl Net {
        fn new(status: &str, diff: &str, runs: &str, live: &str) -> Net {
            Net { status: status.into(), diff: diff.into(), runs: runs.into(), live: live.into(), fail: false.into(), gh_runs: AtomicUsize::new(0), deploys: AtomicUsize::new(0) }
        }
    }
    impl Runner for Net {
        fn run(&self, program: &str, args: &[String], _cwd: Option<&str>, _t: u64) -> Out {
            let ok = |s: &str| Out { code: Some(0), stdout: s.into(), stderr: String::new() };
            let has = |x: &str| args.iter().any(|a| a.contains(x));
            if program != "git" && self.fail.load(Ordering::SeqCst) {
                return Out { code: Some(1), stdout: String::new(), stderr: "HTTP 502: Bad Gateway".into() };
            }
            match program {
                "gh" if has("check-runs?") => {
                    self.gh_runs.fetch_add(1, Ordering::SeqCst);
                    ok(&self.runs)
                }
                "gh" => ok("{}"),
                "node" if has("listSites") => ok(&format!(r#"[{{"id":"s1","name":"proj","build_settings":{{"repo_url":"https://github.com/o/proj","repo_branch":"main"}},"published_deploy":{{"commit_ref":"{}","published_at":"2026-10-08T21:16:36Z"}}}}]"#, self.live)),
                "node" if has("listSiteDeploys") => {
                    self.deploys.fetch_add(1, Ordering::SeqCst);
                    ok(r#"[{"state":"building","commit_ref":"abc123","error_message":null,"created_at":"2026-10-08T21:00:00Z","published_at":null}]"#)
                }
                "git" if has("get-url") => ok("https://github.com/o/proj.git\n"),
                "git" if has("--abbrev-ref") => ok("main\n"),
                "git" if has("--format=%ct") => ok("1791494724\n"),
                "git" if has("@{u}..HEAD") => ok(&self.diff),
                "git" if has("rev-parse") => ok("abc123\n"),
                "git" if has("status") => ok(&self.status),
                _ => Out { code: Some(1), ..Default::default() },
            }
        }
    }
    const FAILED_RUN: &str = r#"{"check_runs":[{"id":7,"name":"e2e","status":"completed","conclusion":"failure","html_url":"u","completed_at":"2026-10-08T21:25:24Z","started_at":null}]}"#;
    const PASSED_RUN: &str = r#"{"check_runs":[{"id":7,"name":"e2e","status":"completed","conclusion":"success","html_url":"u","completed_at":"2026-10-08T21:25:24Z","started_at":null}]}"#;

    fn project_dir() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("CHANGELOG.md"), "# Changelog\n\n## [Unreleased]\n- a\n").unwrap();
        dir
    }

    #[test]
    fn a_failed_call_keeps_the_last_result_and_its_time() {
        let dir = project_dir();
        let top = dir.path().to_string_lossy().to_string();
        let js = dir.path().join("run.js");
        let net = Net::new("## main...origin/main\n", "", FAILED_RUN, "old");
        let p = Poller::default();
        let first = p.status(&net, std::slice::from_ref(&top), false, 1000, None, Some(&js), &[]);
        assert_eq!(first[0].ci.as_ref().unwrap().state, "fail");
        assert_eq!(first[0].deploy.as_ref().unwrap().state, "running");
        assert_eq!(first[0].ok_at, 1000);
        net.fail.store(true, Ordering::SeqCst);
        let second = p.status(&net, &[top], true, 2000 + 10 * MIN, None, Some(&js), &[]);
        assert_eq!(second[0].ci.as_ref().unwrap().state, "fail", "offline keeps the last CI result");
        assert_eq!(second[0].deploy.as_ref().unwrap().state, "running", "and the last deploy");
        assert_eq!(second[0].ok_at, 1000, "the time the results are from stays");
        assert_eq!(second[0].at, 2000 + 10 * MIN);
    }

    #[test]
    fn a_finished_result_for_the_same_commit_is_not_asked_again() {
        let dir = project_dir();
        let top = dir.path().to_string_lossy().to_string();
        let net = Net::new("## main...origin/main\n", "", PASSED_RUN, "old");
        let p = Poller::default();
        p.status(&net, std::slice::from_ref(&top), false, 1000, None, None, &[]);
        p.status(&net, &[top], false, 1000 + 4 * MIN, None, None, &[]);
        assert_eq!(net.gh_runs.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn the_live_commit_being_the_pushed_one_skips_the_deploy_list() {
        let dir = project_dir();
        let top = dir.path().to_string_lossy().to_string();
        let js = dir.path().join("run.js");
        let net = Net::new("## main...origin/main\n", "", PASSED_RUN, "abc123");
        let got = Poller::default().status(&net, &[top], false, 1000, None, Some(&js), &[]);
        assert_eq!(got[0].deploy.as_ref().unwrap().state, "ok");
        assert_eq!(net.deploys.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn the_changelog_counts_when_it_is_in_an_unpushed_commit_and_only_at_the_root() {
        let dir = project_dir();
        let top = dir.path().to_string_lossy().to_string();
        let pushed_with_it = Net::new("## main...origin/main [ahead 1]\n", "CHANGELOG.md\nsrc/a.ts\n", PASSED_RUN, "x");
        let got = Poller::default().status(&pushed_with_it, std::slice::from_ref(&top), false, 1000, None, None, &[]);
        assert_eq!(got[0].release.as_ref().unwrap().problem, "", "the unpushed commit carries the changelog");
        let elsewhere = Net::new("## main...origin/main\n M docs/old-changelog.md\n", "", PASSED_RUN, "x");
        let got = Poller::default().status(&elsewhere, &[top], false, 1000, None, None, &[]);
        assert_eq!(got[0].release.as_ref().unwrap().problem, "stale", "another file named like it is not the changelog");
    }

    #[test]
    fn names_with_dashes_match_their_prs() {
        let now = parse_time("2026-10-09T08:00:00Z");
        let json = r#"[{"number":5,"title":"blakazulu.SH-Overwolf version 1.2.0","state":"OPEN","updatedAt":"2026-10-09T07:00:00Z","url":"u","statusCheckRollup":[]},
            {"number":6,"title":"Other.Overwolf version 1.0","state":"OPEN","updatedAt":"2026-10-09T07:00:00Z","url":"u","statusCheckRollup":[]}]"#;
        let prs = prs_from(json, "microsoft/winget-pkgs");
        let got = match_prs("sh-overwolf", &prs, now);
        assert_eq!(got.iter().map(|p| p.number).collect::<Vec<_>>(), vec![5]);
    }

    #[test]
    fn json_after_a_notice_with_brackets_still_reads() {
        let out = "Warning: update available [1.2 -> 1.3] {run npm i}\n[{\"id\":\"a\",\"name\":\"s\"}]\n(done)";
        assert_eq!(sites_from(out).map(|s| s.len()), Some(1));
    }

    #[test]
    fn ssh_host_aliases_give_the_real_slug() {
        assert_eq!(slug_of("git@github.com-work:blakazulu/helm.git"), "blakazulu/helm");
        assert_eq!(slug_of("git@GitHub.com:Owner/Repo.git"), "Owner/Repo");
        assert_eq!(slug_of("https://github.com/o"), "");
    }

    #[test]
    fn a_refresh_tries_a_tool_again_after_signing_in() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().to_string_lossy().to_string();
        let run = NoGh { gh_calls: AtomicUsize::new(0) };
        let p = Poller::default();
        p.status(&run, std::slice::from_ref(&top), false, 0, None, None, &["microsoft/winget-pkgs".into()]);
        let after_first = run.gh_calls.load(Ordering::SeqCst);
        p.status(&run, &[top], true, 1000, None, None, &["microsoft/winget-pkgs".into()]);
        assert!(run.gh_calls.load(Ordering::SeqCst) > after_first, "a forced refresh asks gh again");
    }

    #[test]
    fn netlify_signed_out_is_noticed() {
        struct Unauth;
        impl Runner for Unauth {
            fn run(&self, program: &str, _a: &[String], _c: Option<&str>, _t: u64) -> Out {
                if program == "node" {
                    return Out { code: Some(1), stdout: String::new(), stderr: "JSONHTTPError: Unauthorized 401".into() };
                }
                Out { code: Some(1), ..Default::default() }
            }
        }
        let p = Poller::default();
        let js = std::path::Path::new("run.js");
        p.status(&Unauth, &[], false, 0, None, Some(js), &[]);
        assert!(p.netlify_off.load(Ordering::SeqCst));
    }

    #[test]
    fn the_sandbox_answers_unlisted_projects_with_an_empty_entry() {
        let dir = tempfile::tempdir().unwrap();
        let fixture = dir.path().join("remote.json");
        std::fs::write(&fixture, "[]").unwrap();
        let run = NoGh { gh_calls: AtomicUsize::new(0) };
        let got = Poller::default().status(&run, &["C:/x/notes".into()], false, 7, Some(&fixture), None, &[]);
        assert_eq!(got.len(), 1);
        assert_eq!((got[0].top.as_str(), got[0].at, got[0].ci.is_none()), ("C:/x/notes", 7, true));
    }

    #[test]
    fn a_missing_tool_is_remembered_and_not_run_again() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().to_string_lossy().to_string();
        let run = NoGh {
            gh_calls: AtomicUsize::new(0),
        };
        let p = Poller::default();
        let first = p.status(
            &run,
            std::slice::from_ref(&top),
            false,
            0,
            None,
            None,
            &["microsoft/winget-pkgs".into()],
        );
        assert_eq!(first.len(), 1);
        assert!(first[0].ci.is_none());
        let calls = run.gh_calls.load(Ordering::SeqCst);
        assert!(calls >= 1);
        p.status(
            &run,
            &[top],
            false,
            1000,
            None,
            None,
            &["microsoft/winget-pkgs".into()],
        );
        assert_eq!(
            run.gh_calls.load(Ordering::SeqCst),
            calls,
            "gh is not run again once it was missing"
        );
    }

    #[test]
    fn the_sandbox_fixture_answers_for_the_asked_projects_only() {
        let dir = tempfile::tempdir().unwrap();
        let fixture = dir.path().join("remote.json");
        std::fs::write(&fixture, r#"[{"top":"C:/x/alpha","ci":{"state":"fail","summary":"e2e failed","detail":"","note":"","url":"u","at":1},"deploy":null,"prs":[],"release":null,"at":5},
            {"top":"C:/x/beta","ci":null,"deploy":null,"prs":[],"release":null,"at":5}]"#).unwrap();
        let run = NoGh {
            gh_calls: AtomicUsize::new(0),
        };
        let got = Poller::default().status(
            &run,
            &["c:\\x\\Alpha".into()],
            false,
            0,
            Some(&fixture),
            None,
            &[],
        );
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].top, "c:\\x\\Alpha", "answers under the asked name");
        assert_eq!(got[0].ci.as_ref().unwrap().state, "fail");
        assert_eq!(run.gh_calls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn a_project_gets_its_changelog_state_without_any_remote_tool() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("package.json"), r#"{"version":"1.4.0"}"#).unwrap();
        std::fs::write(
            dir.path().join("CHANGELOG.md"),
            "# Changelog\n\n## [Unreleased]\n- a\n",
        )
        .unwrap();
        let top = dir.path().to_string_lossy().to_string();
        let run = NoGh {
            gh_calls: AtomicUsize::new(0),
        };
        let got = Poller::default().status(&run, &[top], false, 0, None, None, &[]);
        let rel = got[0].release.as_ref().unwrap();
        assert_eq!(
            (rel.version.as_str(), rel.unreleased, rel.problem.as_str()),
            ("1.4.0", 1, "")
        );
    }

    fn run(name: &str, status: &str, conclusion: Option<&str>) -> Value {
        serde_json::json!({"name": name, "status": status, "conclusion": conclusion, "html_url": format!("u/{name}"),
            "completed_at": "2026-10-08T21:25:24Z", "started_at": "2026-10-08T21:16:24Z"})
    }
    fn runs(list: Vec<Value>) -> String {
        serde_json::json!({ "total_count": list.len(), "check_runs": list }).to_string()
    }

    #[test]
    fn ci_failed_beats_running_beats_passed() {
        let failed = summarize_ci(
            &runs(vec![
                run("checks", "completed", Some("success")),
                run("e2e (webkit)", "completed", Some("failure")),
                run("perf", "in_progress", None),
            ]),
            0,
        )
        .unwrap();
        assert_eq!(
            (
                failed.state.as_str(),
                failed.summary.as_str(),
                failed.url.as_str()
            ),
            ("fail", "e2e (webkit) failed", "u/e2e (webkit)")
        );
        let running = summarize_ci(
            &runs(vec![
                run("checks", "completed", Some("success")),
                run("perf", "queued", None),
            ]),
            0,
        )
        .unwrap();
        assert_eq!(
            (running.state.as_str(), running.summary.as_str()),
            ("running", "running 1/2")
        );
        let passed = summarize_ci(
            &runs(vec![
                run("checks", "completed", Some("success")),
                run("smoke", "completed", Some("skipped")),
            ]),
            0,
        )
        .unwrap();
        assert_eq!(
            (passed.state.as_str(), passed.summary.as_str()),
            ("ok", "2 checks passed")
        );
        assert_eq!(passed.at, parse_time("2026-10-08T21:25:24Z"));
        assert!(summarize_ci(&runs(vec![]), 0).is_none());
        assert!(summarize_ci("not json", 0).is_none());
    }

    #[test]
    fn a_failed_check_names_its_job_step_and_first_error() {
        let job = r#"{"name":"test","steps":[{"name":"Setup","conclusion":"success"},{"name":"Run auth.spec","conclusion":"failure"}]}"#;
        let notes = r#"[{"annotation_level":"warning","message":"w"},{"annotation_level":"failure","message":"expected 200, got 401"}]"#;
        assert_eq!(
            ci_detail(job, notes),
            (
                "test › Run auth.spec".to_string(),
                "expected 200, got 401".to_string()
            )
        );
        assert_eq!(ci_detail("", ""), (String::new(), String::new()));
    }

    #[test]
    fn remotes_of_any_host_and_github_slugs() {
        assert_eq!(
            remote_of("https://lirazshaka@bitbucket.org/mypart/songhunt.git"),
            "bitbucket.org/mypart/songhunt"
        );
        assert_eq!(
            remote_of("git@github.com:blakazulu/Findra.git"),
            "github.com/blakazulu/findra"
        );
        assert_eq!(
            remote_of("https://github.com/blakazulu/shayach"),
            "github.com/blakazulu/shayach"
        );
        assert_eq!(
            slug_of("git@github.com:blakazulu/findra.git"),
            "blakazulu/findra"
        );
        assert_eq!(
            slug_of("https://github.com/blakazulu/shayach.git"),
            "blakazulu/shayach"
        );
        assert_eq!(
            slug_of("https://lirazshaka@bitbucket.org/mypart/songhunt.git"),
            ""
        );
    }

    fn site(id: &str, repo: &str, branch: &str, live: &str) -> Site {
        Site {
            id: id.into(),
            name: id.into(),
            repo: repo.into(),
            branch: branch.into(),
            live_sha: live.into(),
            live_at: 0,
        }
    }

    #[test]
    fn netlify_sites_parse_and_match_by_repo_or_live_commit() {
        let list = r#"[{"id":"a","name":"songhunt","build_settings":{"repo_url":"https://bitbucket.org/mypart/songhunt.git","repo_branch":"master"},"published_deploy":{"commit_ref":"x","published_at":"2026-10-08T21:25:24Z"}}]"#;
        let got = sites_from(list).unwrap();
        assert_eq!(got[0].repo, "https://bitbucket.org/mypart/songhunt");
        assert_eq!(got[0].live_sha, "x");
        assert!(sites_from("nope").is_none());
        let sites = vec![
            site("a", "https://bitbucket.org/mypart/songhunt", "master", "x"),
            site("b", "", "", "c0ffee"),
        ];
        assert_eq!(
            site_for("bitbucket.org/mypart/songhunt", "master", &[], &sites).map(|s| s.id.as_str()),
            Some("a")
        );
        assert_eq!(
            site_for("github.com/o/other", "master", &["c0ffee"], &sites).map(|s| s.id.as_str()),
            Some("b")
        );
        assert!(site_for("github.com/o/other", "master", &["dead"], &sites).is_none());
    }

    #[test]
    fn deploys_building_live_skipped_failed_or_not_started() {
        let s = site("a", "", "", "old");
        let at = parse_time("2026-10-08T21:00:00Z");
        let d = |state: &str, err: &str| {
            format!(
                r#"[{{"state":"{state}","commit_ref":"abc","error_message":"{err}","created_at":"2026-10-08T21:00:00Z","published_at":null}}]"#
            )
        };
        assert_eq!(
            deploy_from(&d("building", ""), "abc", at, &s, at).state,
            "running"
        );
        assert_eq!(deploy_from(&d("ready", ""), "abc", at, &s, at).state, "ok");
        assert_eq!(
            deploy_from(&d("skipped", ""), "abc", at, &s, at).state,
            "ok"
        );
        let failed = deploy_from(
            &d("error", "Build script returned non-zero exit code"),
            "abc",
            at,
            &s,
            at,
        );
        assert_eq!(
            (failed.state.as_str(), failed.summary.as_str()),
            ("fail", "Netlify deploy failed")
        );
        assert_eq!(failed.url, "https://app.netlify.com/sites/a/deploys");
        let waiting = deploy_from("[]", "abc", at, &s, at + 5 * MIN);
        assert_eq!(
            (waiting.state.as_str(), waiting.summary.as_str()),
            ("running", "waiting for Netlify")
        );
        assert_eq!(deploy_from("[]", "abc", at, &s, at + 30 * MIN).state, "ok");
    }

    #[test]
    fn prs_attach_to_the_project_their_title_names() {
        let now = parse_time("2026-10-09T08:00:00Z");
        let json = r#"[{"number":444200,"title":"blakazulu.Findra version 0.9.1","state":"OPEN","updatedAt":"2026-10-09T07:00:00Z","url":"u1","statusCheckRollup":[{"status":"IN_PROGRESS"}]},
            {"number":444184,"title":"blakazulu.Findra version 0.9.0","state":"MERGED","updatedAt":"2026-09-30T15:28:24Z","url":"u2","statusCheckRollup":[]},
            {"number":1,"title":"Other.App version 1.0","state":"OPEN","updatedAt":"2026-10-09T07:00:00Z","url":"u3","statusCheckRollup":null}]"#;
        let prs = prs_from(json, "microsoft/winget-pkgs");
        let mine = match_prs("findra", &prs, now);
        assert_eq!(mine.len(), 1);
        assert_eq!(
            (
                mine[0].label.as_str(),
                mine[0].state.as_str(),
                mine[0].checks.as_str()
            ),
            ("winget", "open", "running")
        );
        assert!(match_prs("shayach", &prs, now).is_empty());
        assert!(
            match_prs("findra", &prs, parse_time("2026-10-01T08:00:00Z"))
                .iter()
                .any(|p| p.number == 444184)
        );
    }

    #[test]
    fn changelog_entries_versions_and_problems() {
        let log = "# Changelog\n\n## [Unreleased]\n\n### Added\n- One\n- Two\n\n### Fixed\n* Three\n\n## [1.0.0] - 2026-01-01\n- Old\n";
        assert_eq!(unreleased_count(log), 3);
        assert_eq!(unreleased_count("# Changelog\n\n## [1.0.0]\n- Old\n"), 0);
        assert_eq!(version_of(r#"{"version":"2.14.0"}"#, "v2.13.0"), "2.14.0");
        assert_eq!(version_of("", "v1.2.0"), "1.2.0");
        assert!(release_for("mypart", "1.0.0", None, false, true).is_none());
        assert_eq!(
            release_for("songhunt", "2.14.0", Some(log), false, true)
                .unwrap()
                .problem,
            "stale"
        );
        assert_eq!(
            release_for("songhunt", "2.14.0", Some(log), true, true)
                .unwrap()
                .problem,
            ""
        );
        assert_eq!(
            release_for("songhunt", "2.14.0", Some(log), false, false)
                .unwrap()
                .problem,
            ""
        );
        let missing = release_for("songhunt", "2.14.0", None, false, false).unwrap();
        assert_eq!(
            (missing.problem.as_str(), missing.has_changelog),
            ("missing", false)
        );
    }

    #[test]
    fn times_parse_as_utc_milliseconds() {
        assert_eq!(parse_time("1970-01-01T00:00:00Z"), 0);
        assert_eq!(parse_time("2026-10-08T21:25:24Z"), 1_791_494_724_000);
        assert_eq!(
            parse_time("2026-10-08T23:25:24.500+02:00"),
            1_791_494_724_500
        );
        assert_eq!(parse_time(""), 0);
    }
}
