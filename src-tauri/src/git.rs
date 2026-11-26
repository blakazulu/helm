//! Project status and project discovery, one call each (Tauri only; the
//! artifact keeps its JavaScript paths).
//!
//! - `status` runs `git status` for one project and returns its changed files
//!   with their modification times, in place of one exec plus up to 60 stats.
//! - `find_repos` says which of a folder's subfolders hold a `.git`, in place
//!   of one `exists` call per folder.

use std::path::Path;

use serde::Serialize;

use crate::exec;
use crate::fsops;

/// `--no-optional-locks`: status never rewrites `.git/index`, so a status
/// check cannot wake the file watcher (which reacts to `.git/index`) and loop.
/// `core.quotepath=false`: non-ASCII names (Hebrew, accents) come through as
/// UTF-8 instead of quoted octal escapes.
/// `-b`: the first line is `## <branch>...`, so the branch pill follows
/// checkouts made outside Helm.
pub const STATUS_COMMAND: &str =
    "git --no-optional-locks -c core.quotepath=false status --porcelain=v1 -b -uall";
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
/// detached) and its changed files.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub branch: Option<String>,
    pub entries: Vec<StatusEntry>,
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
    let r = exec::run_command(STATUS_COMMAND, Some(top), STATUS_TIMEOUT_MS);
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
    Ok(Status {
        branch: branch_parse(&r.stdout),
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
}
