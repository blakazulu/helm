//! Project status and project discovery, one call each.
//!
//! - `status` runs `git status` for one project and returns its changed files
//!   with their modification times, in place of one exec plus up to 60 stats.
//! - `find_repos` says which of a folder's subfolders hold a `.git`, in place
//!   of one `exists` call per folder.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::exec;
use crate::fsops;

/// `--no-optional-locks`: status never rewrites `.git/index`, so a status
/// check cannot wake the file watcher (which reacts to `.git/index`) and loop.
/// `core.quotepath=false`: non-ASCII names (Hebrew, accents) come through as
/// UTF-8 instead of quoted octal escapes.
/// `-b`: the first line is `## <branch>...`, so the branch pill follows
/// checkouts made outside Helm.
/// git runs directly, not through cmd.exe: one process less on a call made
/// about once a second per project while files change.
pub const STATUS_ARGS: &[&str] = &[
    "--no-optional-locks",
    "-c",
    "core.quotepath=false",
    "status",
    "--porcelain=v1",
    "-b",
    "-uall",
];
/// Most entries returned for one project.
pub const MAX_ENTRIES: usize = 3000;
/// Files whose modification time is read (the first ones listed).
pub const MAX_STATS: usize = 60;
const STATUS_TIMEOUT_MS: u64 = 8_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEntry {
    /// Absolute, with backslashes.
    pub path: String,
    /// "M" | "U" | "A" | "D"
    pub st: String,
    pub mtime_ms: Option<f64>,
}

/// One project's status: its branch (from the `## ` header; `HEAD` when
/// detached), its upstream and how far it is ahead of and behind it, and its
/// changed files.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub branch: Option<String>,
    /// The upstream branch (`origin/main`), when the branch tracks one.
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub entries: Vec<StatusEntry>,
}

/// The upstream and the ahead and behind counts from `git status -b`'s
/// header: `## main...origin/main [ahead 2, behind 1]` gives
/// `(Some("origin/main"), 2, 1)`; `[gone]` (the upstream was deleted) keeps
/// the name with zero counts; no `...` means no upstream.
pub fn sync_parse(stdout: &str) -> (Option<String>, u32, u32) {
    let Some(first) = stdout.split('\n').next() else {
        return (None, 0, 0);
    };
    let Some(head) = first
        .strip_suffix('\r')
        .unwrap_or(first)
        .strip_prefix("## ")
    else {
        return (None, 0, 0);
    };
    let Some((_, rest)) = head.split_once("...") else {
        return (None, 0, 0);
    };
    let (name, info) = rest.split_once(' ').unwrap_or((rest, ""));
    let (mut ahead, mut behind) = (0, 0);
    let info = info.trim().trim_start_matches('[').trim_end_matches(']');
    for part in info.split(',') {
        let part = part.trim();
        if let Some(n) = part.strip_prefix("ahead ") {
            ahead = n.trim().parse().unwrap_or(0);
        } else if let Some(n) = part.strip_prefix("behind ") {
            behind = n.trim().parse().unwrap_or(0);
        }
    }
    ((!name.is_empty()).then(|| name.to_string()), ahead, behind)
}

/// A project's last commit, for a clean project's changes popover.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastCommit {
    /// Short hash.
    pub hash: String,
    pub subject: String,
    /// Relative date from git (`2 days ago`).
    pub when: String,
}

/// `%h<US>%s<US>%cr` from `git log -1`; `None` for anything else.
pub fn last_commit_parse(stdout: &str) -> Option<LastCommit> {
    let line = stdout.trim_end_matches(['\r', '\n']);
    let mut it = line.splitn(3, '\u{1f}');
    let (hash, subject, when) = (it.next()?, it.next()?, it.next()?);
    if hash.is_empty() || hash.contains(char::is_whitespace) {
        return None;
    }
    Some(LastCommit {
        hash: hash.to_string(),
        subject: subject.chars().take(300).collect(),
        when: when.trim().to_string(),
    })
}

const LOG_TIMEOUT: Duration = Duration::from_secs(5);

/// The last commit of the project at `top` (`Ok(None)` when it has none).
/// git runs directly, not through cmd.exe, so the `%` of the format can never
/// be read as an environment variable.
pub fn last_commit(top: &str) -> Result<Option<LastCommit>, String> {
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new("git");
    cmd.args([
        "--no-optional-locks",
        "log",
        "-1",
        "--format=%h%x1f%s%x1f%cr",
    ])
    .current_dir(top)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::null())
    .creation_flags(windows::Win32::System::Threading::CREATE_NO_WINDOW.0);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("could not start git: {e}"))?;
    if let Err(e) = crate::job::global().assign(child.as_raw_handle()) {
        tracing::warn!(
            area = "git",
            reason = e.as_str(),
            "could not join the kill-on-close job"
        );
    }
    let out = child.stdout.take().expect("stdout is piped");
    let reader = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = out.take(64 * 1024).read_to_end(&mut s);
        s
    });
    let until = Instant::now() + LOG_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(10)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "git log timed out after {} ms",
                    LOG_TIMEOUT.as_millis()
                ));
            }
            Err(e) => return Err(format!("could not wait for git: {e}")),
        }
    };
    let bytes = reader.join().unwrap_or_default();
    if !status.success() {
        // No commits yet (or not a project): nothing to show.
        return Ok(None);
    }
    Ok(last_commit_parse(&String::from_utf8_lossy(&bytes)))
}

/// Why Helm refuses to run a git command for Ship, or `None` when it may run.
/// Ship never force-pushes, never deletes or prunes remote branches, never
/// discards changes and never changes branches or remotes: only the
/// subcommands it needs, `branch` and `remote` only in their read-only forms,
/// a push only with plain `<remote> <branch>` refspecs, a pull only as
/// `--rebase <remote> <branch>` (and `rebase --abort` to undo one that
/// stopped), and no `-c` other than
/// `core.quotepath=false`.
pub fn ship_refusal(args: &[String]) -> Option<String> {
    const ALLOWED: &[&str] = &[
        "status",
        "add",
        "commit",
        "push",
        "fetch",
        "pull",
        "rebase",
        "checkout",
        "merge",
        "rev-list",
        "rev-parse",
        "branch",
        "log",
        "remote",
        "diff",
        "show-ref",
        "show",
    ];
    // global options before the subcommand: only `-c core.quotepath=false`
    let mut at = None;
    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        if a == "-c" {
            if args.get(i + 1).map(String::as_str) != Some("core.quotepath=false") {
                return Some("Ship sets no git configuration".into());
            }
            i += 2;
            continue;
        }
        if a.starts_with('-') {
            return Some(format!("git {a} is not part of Ship"));
        }
        at = Some(i);
        break;
    }
    let Some(at) = at else {
        return Some("no git subcommand".into());
    };
    let sub = args[at].as_str();
    if !ALLOWED.contains(&sub) {
        return Some(format!("git {sub} is not part of Ship"));
    }
    let after: Vec<&str> = args[at + 1..].iter().map(String::as_str).collect();
    match sub {
        "push" => {
            const FLAGS: &[&str] = &[
                "-u",
                "--set-upstream",
                "-q",
                "--quiet",
                "-v",
                "--verbose",
                "--porcelain",
            ];
            for a in &after {
                if a.starts_with('-') {
                    if !FLAGS.contains(a) {
                        return Some(format!("Ship never pushes with {a}"));
                    }
                } else if a.starts_with('+')
                    || a.starts_with(':')
                    || a.contains(":+")
                    || a.ends_with(':')
                {
                    return Some("Ship never force-pushes or deletes remote branches".into());
                }
            }
        }
        "checkout" => {
            // exactly one branch name: never a path, `.`, `--` or an option
            let ok = matches!(after.as_slice(), [b] if !b.starts_with('-') && *b != "." && !b.contains(':'));
            if !ok {
                return Some("Ship only switches branches, never discards changes".into());
            }
        }
        "commit" => {
            // only a message (-m <text> or -F <file>) and -q: never --amend or skipping hooks
            let mut i = 0;
            while i < after.len() {
                match after[i] {
                    "-m" | "-F" if i + 1 < after.len() => i += 2,
                    "-q" | "--quiet" => i += 1,
                    other => return Some(format!("Ship never commits with {other}")),
                }
            }
        }
        "diff" | "show" | "log"
            if after
                .iter()
                .any(|a| a.starts_with("--output") || *a == "-o") =>
        {
            return Some("Ship never writes git output to a file".into());
        }
        "branch" => {
            const READ: &[&str] = &[
                "--show-current",
                "--list",
                "-a",
                "-r",
                "-v",
                "-vv",
                "--all",
                "--remotes",
                // the window's git menu lists the most recent branches first
                "--sort=-committerdate",
            ];
            if after.iter().any(|a| !READ.contains(a)) {
                return Some("Ship only lists branches".into());
            }
        }
        "remote" => {
            let ok = match after.as_slice() {
                [] | ["-v"] => true,
                ["get-url", name] => !name.starts_with('-'),
                _ => false,
            };
            if !ok {
                return Some("Ship only reads remotes".into());
            }
        }
        "fetch" => {
            // only `fetch [-q] <remote>`: no prune, refspecs, upload-pack, refmap or force
            let plain = |a: &&str| {
                *a == "-q"
                    || *a == "--quiet"
                    || (!a.starts_with('-') && !a.contains(':') && !a.starts_with('+'))
            };
            if !after.iter().all(plain) || after.iter().filter(|a| !a.starts_with('-')).count() > 1
            {
                return Some("Ship only fetches from a remote, never prunes".into());
            }
        }
        "pull" => {
            // only `pull --rebase <remote> <branch>`: no strategies, no force, no refspecs
            let ok = matches!(
                after.as_slice(),
                ["--rebase", remote, branch]
                    if !remote.starts_with('-')
                        && !branch.starts_with('-')
                        && !branch.starts_with('+')
                        && !branch.contains(':')
            );
            if !ok {
                return Some("Ship only pulls with --rebase from a remote and branch".into());
            }
        }
        "rebase" => {
            // only the way out of a pull that stopped
            if after != ["--abort"] {
                return Some("Ship only aborts a rebase that a pull started".into());
            }
        }
        _ => {}
    }
    None
}
/// What Ship's git calls send back.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RunResult {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

/// Runs git with `args` in `top` for Ship: directly (no shell, so a commit
/// message is never read by cmd.exe), no console window, in the kill-on-close
/// job, never asking for a password in a terminal (`GIT_TERMINAL_PROMPT=0`).
pub fn run(top: &str, args: &[String], timeout_ms: u64) -> Result<RunResult, String> {
    if let Some(why) = ship_refusal(args) {
        return Err(why);
    }
    let r = exec::run_program(
        "git",
        args,
        Some(top),
        &[("GIT_TERMINAL_PROMPT", "0")],
        timeout_ms,
    );
    if let Some(f) = r.failure {
        return Err(f);
    }
    if r.signal.is_some() {
        return Err(format!("git timed out after {timeout_ms} ms"));
    }
    Ok(RunResult {
        code: r.code,
        stdout: r.stdout,
        stderr: r.stderr,
    })
}

/// The branch from `git status -b`'s header: `## main...origin/main [ahead 1]`
/// gives `main`, `## No commits yet on main` gives `main`, and a detached
/// `## HEAD (no branch)` gives `HEAD` (what `git rev-parse --abbrev-ref HEAD`
/// says). `None` without a header.
pub fn branch_parse(stdout: &str) -> Option<String> {
    let first = stdout.split('\n').next()?;
    let head = first
        .strip_suffix('\r')
        .unwrap_or(first)
        .strip_prefix("## ")?;
    let head = head
        .strip_prefix("No commits yet on ")
        .or_else(|| head.strip_prefix("Initial commit on "))
        .unwrap_or(head);
    // Branch names hold neither spaces nor "...".
    let name = head.split("...").next()?.split(' ').next()?;
    (!name.is_empty()).then(|| name.to_string())
}

/// `C:\Code\x` from `C:/Code/x/` and the like: backslashes, no trailing separator.
fn clean_top(top: &str) -> String {
    // A drive root loses its separator too ("C:"); joining adds it back.
    top.replace('/', "\\").trim_end_matches('\\').to_string()
}

/// Parses `git status --porcelain=v1` output for the project at `top`, the
/// same way the page does: "??" is untracked ("U"), a "D" anywhere is "D",
/// then "A", anything else "M"; a rename lists its new path; names git still
/// quotes (control characters, quotes) are skipped. At most `MAX_ENTRIES`.
pub fn porcelain_parse(stdout: &str, top: &str) -> Vec<StatusEntry> {
    let top = clean_top(top);
    let mut out = Vec::new();
    for line in stdout.split('\n') {
        if out.len() >= MAX_ENTRIES {
            break;
        }
        let line = line.strip_suffix('\r').unwrap_or(line);
        // The branch header (`-b`), read by `branch_parse`.
        if line.starts_with("## ") {
            continue;
        }
        // "XY " then the path; the first three bytes are ASCII.
        let (Some(xy), Some(rest)) = (line.get(..2), line.get(3..)) else {
            continue;
        };
        if rest.is_empty() {
            continue;
        }
        let rel = rest.split_once(" -> ").map_or(rest, |(_, new)| new);
        if rel.starts_with('"') {
            continue;
        }
        let rel = rel.replace('/', "\\");
        let rel = rel.trim_end_matches('\\');
        if rel.is_empty() {
            continue;
        }
        let st = if xy == "??" {
            "U"
        } else if xy.contains('D') {
            "D"
        } else if xy.contains('A') {
            "A"
        } else {
            "M"
        };
        out.push(StatusEntry {
            path: format!("{top}\\{rel}"),
            st: st.to_string(),
            mtime_ms: None,
        });
    }
    out
}

/// Runs git status in `top` and reads the modification time of the first
/// `MAX_STATS` entries (deleted files have none). `Err` says why git could
/// not answer (not a repository, timed out, could not start).
pub fn status(top: &str) -> Result<Status, String> {
    let args: Vec<String> = STATUS_ARGS.iter().map(|a| a.to_string()).collect();
    let r = exec::run_program("git", &args, Some(top), &[], STATUS_TIMEOUT_MS);
    if let Some(why) = r.failure {
        return Err(why);
    }
    if r.signal.is_some() {
        return Err(format!("git status timed out after {STATUS_TIMEOUT_MS} ms"));
    }
    if r.code != Some(0) {
        // git's own message ("not a git repository"), one line, never file text.
        let first = r.stderr.lines().next().unwrap_or("").trim();
        let first: String = first.chars().take(200).collect();
        return Err(format!(
            "git status exited with code {}: {first}",
            r.code.map_or_else(|| "none".to_string(), |c| c.to_string())
        ));
    }
    let mut entries = porcelain_parse(&r.stdout, top);
    for e in entries.iter_mut().take(MAX_STATS) {
        if e.st != "D" {
            e.mtime_ms = fsops::stat(&e.path).ok().map(|s| s.mtime_ms);
        }
    }
    let (upstream, ahead, behind) = sync_parse(&r.stdout);
    Ok(Status {
        branch: branch_parse(&r.stdout),
        upstream,
        ahead,
        behind,
        entries,
    })
}

/// The folders in `dirs` that contain a `.git` (a folder, or a file for a
/// worktree or submodule), in the order given.
pub fn find_repos(dirs: &[String]) -> Vec<String> {
    dirs.iter()
        .filter(|d| fsops::exists(&Path::new(d.as_str()).join(".git").to_string_lossy()))
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    const TOP: &str = r"C:\Code\proj";

    fn st(entries: &[StatusEntry]) -> Vec<(String, String)> {
        entries
            .iter()
            .map(|e| (e.path.clone(), e.st.clone()))
            .collect()
    }

    #[test]
    fn parses_modified_untracked_added_deleted() {
        let out = " M README.md\n?? notes.txt\nA  new.rs\n D gone.txt\nMM both.txt\nAM added-then-changed.txt\n";
        let got = st(&porcelain_parse(out, TOP));
        assert_eq!(
            got,
            vec![
                (r"C:\Code\proj\README.md".into(), "M".into()),
                (r"C:\Code\proj\notes.txt".into(), "U".into()),
                (r"C:\Code\proj\new.rs".into(), "A".into()),
                (r"C:\Code\proj\gone.txt".into(), "D".into()),
                (r"C:\Code\proj\both.txt".into(), "M".into()),
                (r"C:\Code\proj\added-then-changed.txt".into(), "A".into()),
            ]
        );
        assert!(
            porcelain_parse(out, TOP)
                .iter()
                .all(|e| e.mtime_ms.is_none())
        );
    }

    #[test]
    fn branch_header_gives_the_branch() {
        for (out, want) in [
            ("## main...origin/main [ahead 1]\n M a.txt\n", Some("main")),
            ("## main\n", Some("main")),
            ("## feature/x-1...origin/feature/x-1\n", Some("feature/x-1")),
            ("## No commits yet on main\n?? a.txt\n", Some("main")),
            ("## Initial commit on master\n", Some("master")),
            ("## HEAD (no branch)\n", Some("HEAD")),
            ("## ענף\r\n", Some("ענף")),
            (" M a.txt\n", None),
            ("", None),
        ] {
            assert_eq!(branch_parse(out).as_deref(), want, "{out:?}");
        }
    }

    #[test]
    fn sync_header_gives_upstream_ahead_behind() {
        for (out, want) in [
            (
                "## main...origin/main [ahead 2, behind 1]\n M a\n",
                (Some("origin/main"), 2, 1),
            ),
            (
                "## main...origin/main [ahead 12]\n",
                (Some("origin/main"), 12, 0),
            ),
            (
                "## dev...upstream/dev [behind 3]\r\n",
                (Some("upstream/dev"), 0, 3),
            ),
            ("## main...origin/main\n", (Some("origin/main"), 0, 0)),
            (
                "## main...origin/main [gone]\n",
                (Some("origin/main"), 0, 0),
            ),
            (
                "## feature/x...origin/feature/x [ahead 1]\n",
                (Some("origin/feature/x"), 1, 0),
            ),
            ("## main\n", (None, 0, 0)),
            ("## No commits yet on main\n", (None, 0, 0)),
            ("## HEAD (no branch)\n", (None, 0, 0)),
            (" M a.txt\n", (None, 0, 0)),
            ("", (None, 0, 0)),
        ] {
            let (u, a, b) = sync_parse(out);
            assert_eq!((u.as_deref(), a, b), want, "{out:?}");
        }
    }

    #[test]
    fn last_commit_line_parses() {
        let got = last_commit_parse("a41c9e2\u{1f}fix: crown badge\u{1f}2 days ago\n").unwrap();
        assert_eq!(got.hash, "a41c9e2");
        assert_eq!(got.subject, "fix: crown badge");
        assert_eq!(got.when, "2 days ago");
        // a subject may hold anything but the separator
        let got = last_commit_parse("b1\u{1f}x: 100% done; a|b\u{1f}3 hours ago\r\n").unwrap();
        assert_eq!(got.subject, "x: 100% done; a|b");
        assert!(last_commit_parse("").is_none());
        assert!(last_commit_parse("fatal: bad default revision 'HEAD'\n").is_none());
    }

    #[test]
    fn last_commit_of_real_repos() {
        let dir = temp_repo();
        let top = dir.path().to_string_lossy().into_owned();
        assert_eq!(last_commit(&top).unwrap(), None);
        std::fs::write(dir.path().join("a.txt"), "one\n").unwrap();
        git(dir.path(), &["add", "-A"]);
        git(
            dir.path(),
            &[
                "commit",
                "--quiet",
                "--no-verify",
                "-m",
                "first 100% commit",
            ],
        );
        let c = last_commit(&top).unwrap().unwrap();
        assert_eq!(c.subject, "first 100% commit");
        assert!(!c.hash.is_empty() && !c.when.is_empty());
    }

    #[test]
    fn branch_header_is_not_an_entry() {
        let got = st(&porcelain_parse("## main...origin/main\n M a.txt\n", TOP));
        assert_eq!(got, vec![(r"C:\Code\proj\a.txt".into(), "M".into())]);
    }

    #[test]
    fn parses_rename_takes_new_path() {
        let got = st(&porcelain_parse("R  a.txt -> b.txt\n", TOP));
        assert_eq!(got, vec![(r"C:\Code\proj\b.txt".into(), "M".into())]);
    }

    #[test]
    fn skips_quoted_paths() {
        let out = "?? \"tab\\there.txt\"\n M ok.txt\nR  \"q\\\"a\" -> \"q\\\"b\"\n";
        let got = st(&porcelain_parse(out, TOP));
        assert_eq!(got, vec![(r"C:\Code\proj\ok.txt".into(), "M".into())]);
    }

    #[test]
    fn caps_at_3000_entries() {
        let out: String = (0..3500).map(|i| format!("?? f{i}.txt\n")).collect();
        let got = porcelain_parse(&out, TOP);
        assert_eq!(got.len(), MAX_ENTRIES);
        assert_eq!(got[0].path, r"C:\Code\proj\f0.txt");
        assert_eq!(got[2999].path, r"C:\Code\proj\f2999.txt");
    }

    #[test]
    fn paths_use_backslashes_and_top_prefix() {
        // CRLF output, nested paths with forward slashes, a top with a trailing
        // separator or forward slashes, and short or empty lines.
        let out = " M src/deep/a.rs\r\n?? dir/sub/\r\n\r\nxx\n";
        for top in [r"C:\Code\proj", r"C:\Code\proj\", "C:/Code/proj"] {
            let got = st(&porcelain_parse(out, top));
            assert_eq!(
                got,
                vec![
                    (r"C:\Code\proj\src\deep\a.rs".into(), "M".into()),
                    (r"C:\Code\proj\dir\sub".into(), "U".into()),
                ],
                "top {top}"
            );
        }
    }

    #[test]
    fn parses_non_ascii_paths() {
        let out = "?? שלום.txt\n M תיקייה/קובץ.md\n M café/naïve.txt\n";
        let got = st(&porcelain_parse(out, TOP));
        assert_eq!(
            got,
            vec![
                (r"C:\Code\proj\שלום.txt".into(), "U".into()),
                (r"C:\Code\proj\תיקייה\קובץ.md".into(), "M".into()),
                (r"C:\Code\proj\café\naïve.txt".into(), "M".into()),
            ]
        );
    }

    /// git with no user or system config, like the end-to-end fixture.
    fn git(dir: &Path, args: &[&str]) {
        let ok = Command::new("git")
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "NUL")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .expect("git runs")
            .status
            .success();
        assert!(ok, "git {args:?}");
    }

    fn temp_repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git(dir.path(), &["init", "--quiet", "--initial-branch=main"]);
        git(dir.path(), &["config", "user.name", "Helm Test"]);
        git(dir.path(), &["config", "user.email", "test@helm.invalid"]);
        git(dir.path(), &["config", "commit.gpgsign", "false"]);
        dir
    }

    // Real git: a Hebrew file name comes back as UTF-8 (not quoted), with its
    // modification time, and a modified tracked file is "M".
    #[test]
    fn status_reads_real_repo_with_hebrew_names() {
        let dir = temp_repo();
        let top = dir.path().to_string_lossy().into_owned();
        std::fs::write(dir.path().join("a.txt"), "one\n").unwrap();
        git(dir.path(), &["add", "-A"]);
        git(
            dir.path(),
            &["commit", "--quiet", "--no-verify", "-m", "first"],
        );
        std::fs::write(dir.path().join("a.txt"), "two\n").unwrap();
        std::fs::write(dir.path().join("שלום.txt"), "hi\n").unwrap();

        let s = status(&top).unwrap();
        assert_eq!(s.branch.as_deref(), Some("main"));
        let mut got = s.entries;
        got.sort_by(|a, b| a.path.cmp(&b.path));
        let names: Vec<_> = got.iter().map(|e| (e.path.clone(), e.st.clone())).collect();
        assert_eq!(
            names,
            vec![
                (format!(r"{top}\a.txt"), "M".to_string()),
                (format!(r"{top}\שלום.txt"), "U".to_string()),
            ]
        );
        assert!(got.iter().all(|e| e.mtime_ms.is_some_and(|m| m > 0.0)));
    }

    // A checkout made outside Helm shows in the next status.
    #[test]
    fn status_follows_a_checkout() {
        let dir = temp_repo();
        let top = dir.path().to_string_lossy().into_owned();
        assert_eq!(status(&top).unwrap().branch.as_deref(), Some("main"));
        std::fs::write(dir.path().join("a.txt"), "one\n").unwrap();
        git(dir.path(), &["add", "-A"]);
        git(
            dir.path(),
            &["commit", "--quiet", "--no-verify", "-m", "first"],
        );
        git(dir.path(), &["checkout", "--quiet", "-b", "feature/e2e"]);
        let s = status(&top).unwrap();
        assert_eq!(s.branch.as_deref(), Some("feature/e2e"));
        assert!(s.entries.is_empty());
    }

    // git status must not rewrite .git/index (the watcher reacts to it).
    #[test]
    fn status_does_not_touch_the_index() {
        let dir = temp_repo();
        let top = dir.path().to_string_lossy().into_owned();
        std::fs::write(dir.path().join("a.txt"), "one\n").unwrap();
        git(dir.path(), &["add", "-A"]);
        git(
            dir.path(),
            &["commit", "--quiet", "--no-verify", "-m", "first"],
        );
        // A changed mtime with the same content makes a plain `git status`
        // refresh and rewrite the index.
        std::thread::sleep(std::time::Duration::from_millis(1100));
        std::fs::write(dir.path().join("a.txt"), "one\n").unwrap();
        let index = dir.path().join(".git").join("index");
        let before = std::fs::metadata(&index).unwrap().modified().unwrap();
        status(&top).unwrap();
        let after = std::fs::metadata(&index).unwrap().modified().unwrap();
        assert_eq!(before, after);
    }

    #[test]
    fn status_of_a_plain_folder_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().to_string_lossy().into_owned();
        assert!(status(&top).is_err());
    }

    #[test]
    fn find_repos_detects_git_dirs() {
        let root = tempfile::tempdir().unwrap();
        let mk = |n: &str| {
            let p = root.path().join(n);
            std::fs::create_dir_all(&p).unwrap();
            p.to_string_lossy().into_owned()
        };
        let repo = mk("repo");
        std::fs::create_dir(root.path().join("repo").join(".git")).unwrap();
        let worktree = mk("worktree");
        std::fs::write(
            root.path().join("worktree").join(".git"),
            "gitdir: elsewhere\n",
        )
        .unwrap();
        let plain = mk("plain");
        let hebrew = mk("פרויקט");
        std::fs::create_dir(root.path().join("פרויקט").join(".git")).unwrap();
        let missing = root.path().join("missing").to_string_lossy().into_owned();

        let got = find_repos(&[
            repo.clone(),
            plain,
            worktree.clone(),
            missing,
            hebrew.clone(),
        ]);
        assert_eq!(got, vec![repo, worktree, hebrew]);
    }

    fn v(args: &[&str]) -> Vec<String> {
        args.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn ship_never_force_pushes() {
        for bad in [
            &["push", "--force", "origin", "main"][..],
            &["push", "-f", "origin", "main"],
            &["push", "--force-with-lease", "origin"],
            &["push", "origin", "+main"],
            &["push", "origin", "main:+main"],
            &["push", "--delete", "origin", "x"],
            &["push", "-uf", "origin", "main"],
            &["checkout", "-f", "main"],
            &["reset", "--hard"],
            &["clean", "-fdx"],
            &[],
            // empty source or + in a refspec, pruning, all branches, mirrors
            &["push", "origin", ":main"],
            &["push", "origin", "main:"],
            &["push", "--prune", "origin", "main"],
            &["push", "--all", "origin"],
            &["push", "--mirror", "origin"],
            &["push", "-d", "origin", "x"],
            &["push", "--no-verify", "origin", "main"],
            &["fetch", "--prune", "origin"],
            &["fetch", "origin", "+refs/heads/*:refs/heads/*"],
            // only -c core.quotepath=false, and no -C
            &["-c", "core.hooksPath=x", "push", "origin", "main"],
            &["-C", "..", "status"],
            &["--git-dir=x", "status"],
            // branch and remote: read-only forms only
            &["branch", "-D", "main"],
            &["branch", "new"],
            &["branch", "-m", "a", "b"],
            &["remote", "add", "origin", "x"],
            &["remote", "set-url", "origin", "x"],
            &["remote", "remove", "origin"],
            &["checkout", "-b", "x"],
            &["checkout", "--", "a.txt"],
            &["checkout", "."],
            &["checkout", "main", "a.txt"],
            &["checkout"],
            &["fetch", "-P", "origin"],
            &["fetch", "--upload-pack=x", "origin"],
            &["fetch", "-f", "origin"],
            &["fetch", "--refmap=x", "origin"],
            &["fetch", "origin", "other"],
            &["commit", "--amend", "-m", "x"],
            &["commit", "--no-verify", "-m", "x"],
            &["commit", "-m"],
            &["diff", "--output=x.txt"],
            &["show", "--output", "x.txt"],
            // a pull is only `--rebase <remote> <branch>`; a rebase only `--abort`
            &["pull"],
            &["pull", "origin", "main"],
            &["pull", "--rebase"],
            &["pull", "--rebase", "origin"],
            &["pull", "--ff-only", "origin", "main"],
            &["pull", "--rebase", "--autostash", "origin", "main"],
            &["pull", "--rebase", "-X", "theirs", "origin", "main"],
            &["pull", "--rebase", "--force", "origin", "main"],
            &["pull", "--rebase", "origin", "main:other"],
            &["pull", "--rebase", "origin", "+main"],
            &["pull", "--rebase", "--upload-pack=x", "main"],
            &["rebase", "main"],
            &["rebase", "-i", "main"],
            &["rebase", "--continue"],
            &["rebase", "--abort", "main"],
            &["rebase"],
        ] {
            assert!(ship_refusal(&v(bad)).is_some(), "{bad:?}");
        }
        for ok in [
            &["push", "origin", "main"][..],
            &["push", "-u", "origin", "main"],
            &["-c", "core.quotepath=false", "status"],
            &["commit", "-F", "msg.txt"],
            &["commit", "-q", "-m", "feat: x"],
            &["fetch", "-q", "origin"],
            &["rev-parse", "--abbrev-ref", "main@{upstream}"],
            &["merge", "--no-edit", "main"],
            &["rev-list", "--left-right", "--count", "origin/main...main"],
            &["push", "-u", "origin", "main:main"],
            &["fetch", "origin"],
            &["branch", "--show-current"],
            &["branch"],
            &["remote", "-v"],
            &["remote", "get-url", "origin"],
            &["show", "origin/main:package.json"],
            &["checkout", "staging"],
            // the window's git menu
            &["branch", "-vv", "--sort=-committerdate"],
            &["branch", "-r", "--sort=-committerdate"],
            &["merge", "--ff-only", "origin/main"],
            &["pull", "--rebase", "origin", "main"],
            &["rebase", "--abort"],
        ] {
            assert_eq!(ship_refusal(&v(ok)), None, "{ok:?}");
        }
    }

    // Ship's git: a commit message with shell characters goes in untouched, and
    // a push to a local bare remote leaves rev-list at 0 0.
    #[test]
    fn run_commits_and_pushes_to_a_bare_remote() {
        let dir = temp_repo();
        let top = dir.path().to_string_lossy().into_owned();
        let bare = tempfile::tempdir().unwrap();
        git(bare.path(), &["init", "--quiet", "--bare"]);
        std::fs::write(dir.path().join("a.txt"), "one\n").unwrap();
        let run_ok = |args: &[&str]| {
            let r = run(&top, &v(args), 30_000).unwrap();
            assert_eq!(r.code, Some(0), "git {args:?}: {}", r.stderr);
            r
        };
        run_ok(&["add", "-A"]);
        run_ok(&["commit", "-m", "feat: a & b | %PATH% \"quoted\""]);
        let msg = run_ok(&["log", "-1", "--format=%s"]);
        assert_eq!(msg.stdout.trim(), "feat: a & b | %PATH% \"quoted\"");
        let remote = bare.path().to_string_lossy().into_owned();
        git(dir.path(), &["remote", "add", "origin", &remote]);
        run_ok(&["push", "-u", "origin", "main"]);
        let c = run_ok(&["rev-list", "--left-right", "--count", "origin/main...main"]);
        assert_eq!(c.stdout.split_whitespace().collect::<Vec<_>>(), ["0", "0"]);
        assert!(run(&top, &v(&["push", "--force", "origin", "main"]), 5_000).is_err());
    }
}
