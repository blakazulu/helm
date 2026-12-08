//! Clone from GitHub: reads what the user typed or pasted, runs `gh repo clone`
//! (or `git clone`) and reports progress. Logs ids, percentages and codes only.

use std::collections::HashMap;
use std::io::Read;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Spec {
    pub owner: String,
    pub repo: String,
}

fn name_ok(s: &str) -> bool {
    let mut cs = s.chars();
    matches!(cs.next(), Some(c) if c.is_ascii_alphanumeric())
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// Reads `owner/repo`, a github.com URL (https, http, `git@`) or a whole
/// `gh repo clone ...` / `git clone ...` line. Any other host is refused.
pub fn parse_spec(text: &str) -> Option<Spec> {
    let t = text.trim();
    let t = t
        .strip_prefix("gh repo clone ")
        .or_else(|| t.strip_prefix("git clone "))
        .unwrap_or(t)
        .trim_start();
    let tok = t.split_whitespace().next()?;
    let path = if let Some(r) = tok.strip_prefix("git@github.com:") {
        r
    } else if let Some(r) = tok
        .strip_prefix("https://")
        .or_else(|| tok.strip_prefix("http://"))
    {
        let r = r.strip_prefix("www.").unwrap_or(r);
        r.strip_prefix("github.com/")?
    } else {
        tok
    };
    let mut parts = path.trim_end_matches('/').split('/');
    let owner = parts.next()?;
    let repo = parts.next()?;
    let rest: Vec<&str> = parts.collect();
    let from_url = tok.contains("github.com");
    if !from_url && !rest.is_empty() {
        return None;
    }
    if from_url && !rest.is_empty() && rest[0] != "tree" && rest[0] != "blob" {
        return None;
    }
    let repo = repo.strip_suffix(".git").unwrap_or(repo);
    if !name_ok(owner) || !name_ok(repo) || owner == ".." || repo == ".." {
        return None;
    }
    Some(Spec { owner: owner.into(), repo: repo.into() })
}

/// One git progress line: the phase, its own 0 to 100, and the transfer speed.
#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub phase: String,
    pub pct: u8,
    pub speed: Option<String>,
}

/// The last progress line in a chunk of git's stderr (git ends progress lines with `\r`).
pub fn parse_progress(chunk: &str) -> Option<Progress> {
    chunk
        .split(['\r', '\n'])
        .rev()
        .find_map(|line| {
            let line = line.trim().strip_prefix("remote:").unwrap_or(line).trim();
            let (phase, rest) = line.split_once(':')?;
            if !matches!(
                phase,
                "Enumerating objects"
                    | "Counting objects"
                    | "Compressing objects"
                    | "Receiving objects"
                    | "Resolving deltas"
                    | "Updating files"
            ) {
                return None;
            }
            let rest = rest.trim_start();
            let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
            if digits.is_empty() || !rest[digits.len()..].starts_with('%') {
                return None;
            }
            let speed = rest
                .rsplit_once('|')
                .map(|(_, s)| s.trim().trim_end_matches(", done.").trim().to_string())
                .filter(|s| !s.is_empty());
            Some(Progress { phase: phase.to_string(), pct: digits.parse::<u8>().ok()?.min(100), speed })
        })
}

/// One bar for the whole clone: receiving is most of it.
pub fn overall(p: &Progress) -> u8 {
    let (from, span) = match p.phase.as_str() {
        "Receiving objects" => (5, 70),
        "Resolving deltas" => (75, 15),
        "Updating files" => (90, 10),
        _ => (0, 5),
    };
    from + (span * u32::from(p.pct) / 100) as u8
}

pub fn target_path(dest: &str, spec: &Spec) -> std::path::PathBuf {
    std::path::Path::new(dest).join(&spec.repo)
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CloneEvent {
    Progress { id: String, pct: u8, phase: String, speed: Option<String> },
    Done { id: String, ok: bool, path: String, error: Option<String> },
}

struct Running {
    job: crate::job::Job,
    cancelled: Arc<AtomicBool>,
    target: std::path::PathBuf,
}

/// The clones that are running, by the page's id.
#[derive(Default)]
pub struct Clones {
    running: Mutex<HashMap<String, Running>>,
}

fn friendly(stderr: &str, code: Option<i32>) -> String {
    let low = stderr.to_ascii_lowercase();
    if low.contains("auth login") || low.contains("authentication") || low.contains("could not read username") {
        "Not signed in to GitHub: run gh auth login".into()
    } else if low.contains("not found") || low.contains("could not resolve to a repository") {
        "Repository not found".into()
    } else {
        format!("Clone failed (code {})", code.map_or("none".into(), |c| c.to_string()))
    }
}

fn spawn_clone(spec: &Spec, target: &std::path::Path) -> Result<Child, String> {
    let sandbox_base = crate::e2e::active()
        .then(|| std::env::var_os("HELM_E2E_CLONE_BASE"))
        .flatten();
    let hide = |c: &mut Command| {
        c.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW.0);
    };
    if let Some(base) = sandbox_base {
        let src = std::path::Path::new(&base).join(&spec.owner).join(&spec.repo);
        let mut c = Command::new("git");
        c.arg("clone").arg("--progress").arg(src).arg(target);
        hide(&mut c);
        return c.spawn().map_err(|e| format!("Could not start git: {e}"));
    }
    let mut gh = Command::new("gh");
    gh.args(["repo", "clone", &format!("{}/{}", spec.owner, spec.repo)])
        .arg(target)
        .args(["--", "--progress"]);
    hide(&mut gh);
    match gh.spawn() {
        Ok(c) => Ok(c),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let mut c = Command::new("git");
            c.arg("clone")
                .arg("--progress")
                .arg(format!("https://github.com/{}/{}.git", spec.owner, spec.repo))
                .arg(target);
            hide(&mut c);
            c.spawn().map_err(|e| format!("Could not start git: {e}"))
        }
        Err(e) => Err(format!("Could not start gh: {e}")),
    }
}

impl Clones {
    /// Checks the text and the folder, starts the clone and returns the target path
    /// at once; `emit` gets the progress and one `Done` from a worker thread.
    pub fn start(
        self: &Arc<Self>,
        id: String,
        text: &str,
        dest: &str,
        emit: impl Fn(CloneEvent) + Send + 'static,
    ) -> Result<String, String> {
        let spec = parse_spec(text).ok_or("That is not a GitHub repository")?;
        let dest_path = std::path::Path::new(dest);
        if !dest_path.is_dir() {
            return Err("The destination folder is gone".into());
        }
        let target = target_path(dest, &spec);
        if target.exists() {
            let parent = dest_path.file_name().map_or(dest.to_string(), |n| n.to_string_lossy().into_owned());
            return Err(format!("{} already exists in {}", spec.repo, parent));
        }
        if self.running.lock().unwrap().contains_key(&id) {
            return Err("That clone is already running".into());
        }
        let job = crate::job::Job::plain()?;
        // The folder is made here, atomically: a clone only ever removes a folder it made itself.
        if let Err(e) = std::fs::create_dir(&target) {
            let parent = dest_path.file_name().map_or(dest.to_string(), |n| n.to_string_lossy().into_owned());
            return Err(if e.kind() == std::io::ErrorKind::AlreadyExists {
                format!("{} already exists in {}", spec.repo, parent)
            } else {
                format!("Could not make the folder: {}", e.kind())
            });
        }
        let mut child = match spawn_clone(&spec, &target) {
            Ok(c) => c,
            Err(e) => {
                let _ = std::fs::remove_dir(&target);
                return Err(e);
            }
        };
        let _ = crate::job::global().assign(child.as_raw_handle());
        let _ = job.assign(child.as_raw_handle());
        let cancelled = Arc::new(AtomicBool::new(false));
        self.running.lock().unwrap().insert(
            id.clone(),
            Running { job, cancelled: cancelled.clone(), target: target.clone() },
        );
        let me = self.clone();
        let target_s = target.to_string_lossy().into_owned();
        let started = Instant::now();
        std::thread::spawn(move || {
            let mut stderr = child.stderr.take().expect("stderr piped");
            let mut buf = [0u8; 4096];
            let (mut tail, mut last_pct, mut last_at) = (Vec::<u8>::new(), 255u8, Instant::now());
            loop {
                let n = match stderr.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => n,
                };
                let chunk = String::from_utf8_lossy(&buf[..n]);
                if let Some(p) = parse_progress(&chunk) {
                    let pct = overall(&p);
                    if pct != last_pct || last_at.elapsed() > Duration::from_millis(250) {
                        if pct != last_pct && pct.is_multiple_of(25) {
                            tracing::info!(area = "clone", pct, "clone progress");
                        }
                        (last_pct, last_at) = (pct, Instant::now());
                        emit(CloneEvent::Progress { id: id.clone(), pct, phase: p.phase, speed: p.speed });
                    }
                } else {
                    tail.extend_from_slice(&buf[..n]);
                    if tail.len() > 4000 {
                        tail.drain(..tail.len() - 2000);
                    }
                }
            }
            let code = child.wait().ok().and_then(|s| s.code());
            let was_cancelled = cancelled.load(Ordering::SeqCst);
            me.running.lock().unwrap().remove(&id);
            let ok = code == Some(0) && !was_cancelled;
            if !ok {
                for _ in 0..10 {
                    if std::fs::remove_dir_all(std::path::Path::new(&target_s)).is_ok()
                        || !std::path::Path::new(&target_s).exists()
                    {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(150));
                }
            }
            let error = (!ok).then(|| if was_cancelled { "Cancelled".to_string() } else { friendly(&String::from_utf8_lossy(&tail), code) });
            tracing::info!(
                area = "clone",
                ok,
                cancelled = was_cancelled,
                code = code.unwrap_or(-1),
                ms = started.elapsed().as_millis() as u64,
                "clone finished"
            );
            emit(CloneEvent::Done { id, ok, path: target_s, error });
        });
        Ok(target.to_string_lossy().into_owned())
    }

    /// Helm is closing: ends every running clone and removes the half folders they made.
    pub fn end_all(&self) {
        let all: Vec<(Arc<AtomicBool>, std::path::PathBuf)> = {
            let g = self.running.lock().unwrap();
            for r in g.values() {
                r.cancelled.store(true, Ordering::SeqCst);
                let _ = r.job.terminate(1);
            }
            g.values().map(|r| (r.cancelled.clone(), r.target.clone())).collect()
        };
        for (_, target) in all {
            for _ in 0..10 {
                if std::fs::remove_dir_all(&target).is_ok() || !target.exists() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }

    /// Ends the clone's git (its whole process tree); its thread removes the half folder.
    pub fn cancel(&self, id: &str) {
        if let Some(r) = self.running.lock().unwrap().get(id) {
            r.cancelled.store(true, Ordering::SeqCst);
            let _ = r.job.terminate(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec() -> Spec {
        Spec { owner: "blakazulu".into(), repo: "showcase".into() }
    }

    #[test]
    fn parses_forms() {
        for t in [
            "blakazulu/showcase",
            "  blakazulu/showcase\n",
            "https://github.com/blakazulu/showcase",
            "https://github.com/blakazulu/showcase.git",
            "https://github.com/blakazulu/showcase/",
            "http://www.github.com/blakazulu/showcase/tree/main/src",
            "git@github.com:blakazulu/showcase.git",
            "gh repo clone blakazulu/showcase",
            "gh repo clone blakazulu/showcase -- --depth 1",
            "git clone https://github.com/blakazulu/showcase.git",
        ] {
            assert_eq!(parse_spec(t), Some(spec()), "{t:?}");
        }
    }

    #[test]
    fn parse_progress_lines() {
        let p = parse_progress("Receiving objects:  62% (412/664), 3.10 MiB | 3.10 MiB/s").unwrap();
        assert_eq!((p.phase.as_str(), p.pct, p.speed.as_deref()), ("Receiving objects", 62, Some("3.10 MiB/s")));
        let p = parse_progress("Resolving deltas:  40% (10/25)").unwrap();
        assert_eq!((p.phase.as_str(), p.pct, p.speed.clone()), ("Resolving deltas", 40, None));
        assert!(parse_progress("Cloning into 'x'...").is_none());
        let p = parse_progress("Counting objects: 10%\rCounting objects: 20%\r").unwrap();
        assert_eq!(p.pct, 20);
        let p = parse_progress("remote: Compressing objects: 100% (5/5), done.").unwrap();
        assert_eq!((p.phase.as_str(), p.pct), ("Compressing objects", 100));
    }

    #[test]
    fn overall_runs_forward() {
        let at = |phase: &str, pct| overall(&Progress { phase: phase.into(), pct, speed: None });
        assert_eq!(at("Counting objects", 100), 5);
        assert_eq!(at("Receiving objects", 0), 5);
        assert_eq!(at("Receiving objects", 100), 75);
        assert_eq!(at("Resolving deltas", 100), 90);
        assert_eq!(at("Updating files", 100), 100);
    }

    #[test]
    fn start_refuses_existing_folder_and_bad_dest() {
        let base = std::env::temp_dir().join(format!("helm-clone-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("showcase")).unwrap();
        let clones = Arc::new(Clones::default());
        let e = clones
            .start("a".into(), "blakazulu/showcase", base.to_str().unwrap(), |_| {})
            .unwrap_err();
        assert!(e.contains("showcase already exists"), "{e}");
        assert!(base.join("showcase").exists(), "an existing folder is never touched");
        let e = clones
            .start("b".into(), "blakazulu/showcase", base.join("nope").to_str().unwrap(), |_| {})
            .unwrap_err();
        assert!(e.contains("folder"), "{e}");
        let e = clones.start("c".into(), "not a repo", base.to_str().unwrap(), |_| {}).unwrap_err();
        assert!(e.contains("GitHub"), "{e}");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn target_joins_repo() {
        let s = spec();
        assert_eq!(target_path("C:\\Code\\Personal", &s), std::path::Path::new("C:\\Code\\Personal").join("showcase"));
    }

    #[test]
    fn rejects_bad() {
        for t in [
            "", "showcase", "https://gitlab.com/a/b", "a/b/c", "../x", "a/..",
            "a b/c", "a/b:c", r"a\b", "gh repo view a/b",
        ] {
            assert_eq!(parse_spec(t), None, "{t:?}");
        }
    }
}
