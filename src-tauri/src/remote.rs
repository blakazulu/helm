//! Remote status of a project for its row marks and the changes popover: CI (GitHub check runs through `gh`), the
//! live Netlify site (netlify-cli), PRs that name the project (`gh pr list` on the repos in
//! `~/.claude/watch/repos.json`) and whether the changelog keeps up. The parsing here is pure; the rules are the
//! watch mod's (`~/.claude/mods/watch/hooks/poll.ts`), ported. Nothing here logs URLs, titles or CI error text.

use serde::Serialize;
use serde_json::Value;

const MIN: i64 = 60_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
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
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Deploy {
    pub state: String,
    pub summary: String,
    pub url: String,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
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

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub version: String,
    pub has_changelog: bool,
    pub unreleased: u32,
    pub touched: bool,
    /// "" when fine, "missing" (no CHANGELOG.md) or "stale" (something to ship and CHANGELOG.md not part of it)
    pub problem: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Remote {
    pub top: String,
    pub ci: Option<Ci>,
    pub deploy: Option<Deploy>,
    pub prs: Vec<Pr>,
    pub release: Option<Release>,
    pub at: i64,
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
    let i = text.find(['[', '{'])?;
    serde_json::from_str(&text[i..]).ok()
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
    let want: String = name
        .to_lowercase()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect();
    if want.is_empty() {
        return Vec::new();
    }
    let names = |title: &str| {
        title
            .to_lowercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|w| w == want)
    };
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
    let Some(i) = u.to_lowercase().find("github.com") else {
        return String::new();
    };
    let rest = u[i + "github.com".len()..].trim_start_matches([':', '/']);
    let rest = rest.trim_end_matches('/').trim_end_matches(".git");
    if rest.split('/').count() == 2 && !rest.contains(' ') {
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

#[cfg(test)]
mod tests {
    use super::*;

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
