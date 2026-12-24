//! The AI agents Helm can open in a window (round 87): Claude Code, Codex and OpenCode. Finds each one's program on
//! PATH or in its usual folder and, when asked, whether it is signed in. Only yes or no leaves this module: what the
//! programs print (an email, a plan) is dropped here and never logged.
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::{e2e, exec};

const CHECK_MS: u64 = 10_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub id: &'static str,
    pub path: Option<String>,
    /// A terminal finds it by its name alone.
    pub on_path: bool,
    /// `None`: not asked, or no clear answer.
    pub signed: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Info {
    pub agents: Vec<Agent>,
    /// npm is there (OpenCode is installed with it).
    pub npm: bool,
}

/// An agent's id and its program names.
const AGENTS: [(&str, &[&str]); 3] = [
    ("claude", &["claude.exe", "claude.cmd"]),
    ("codex", &["codex.exe", "codex.cmd"]),
    ("open", &["opencode.exe", "opencode.cmd"]),
];

fn first_in(dirs: &[PathBuf], names: &[&str]) -> Option<PathBuf> {
    dirs.iter()
        .flat_map(|d| names.iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())
}

/// Where an agent lands when a terminal cannot find it by name: an install made while Helm runs is not on Helm's PATH
/// yet, and the OpenCode app keeps its own copy of the command-line program.
fn usual(id: &str, home: &Path, local: &Path, roaming: &Path) -> Vec<PathBuf> {
    let npm = roaming.join("npm");
    match id {
        "claude" => vec![home.join(r".local\bin\claude.exe"), npm.join("claude.cmd")],
        "codex" => vec![
            local.join(r"Programs\OpenAI\Codex\bin\codex.exe"),
            npm.join("codex.cmd"),
        ],
        _ => vec![
            home.join(r".opencode\bin\opencode.exe"),
            npm.join("opencode.cmd"),
            local.join(r"Programs\ai.opencode.desktop\opencode-cli.exe"),
        ],
    }
}

fn find(id: &'static str, names: &[&str], path: &[PathBuf], usual: &[PathBuf]) -> Agent {
    let named = first_in(path, names);
    let on_path = named.is_some();
    let at = named.or_else(|| usual.iter().find(|p| p.is_file()).cloned());
    Agent {
        id,
        path: at.map(|p| p.to_string_lossy().into_owned()),
        on_path,
        signed: None,
    }
}

/// `claude auth status` prints JSON; only its `loggedIn` is read.
fn claude_signed(stdout: &str) -> Option<bool> {
    serde_json::from_str::<serde_json::Value>(stdout)
        .ok()?
        .get("loggedIn")?
        .as_bool()
}

fn signed(id: &str, path: &str) -> Option<bool> {
    let args: &[&str] = match id {
        "claude" => &["auth", "status"],
        "codex" => &["login", "status"],
        // asking OpenCode starts its background service
        _ => return None,
    };
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let r = exec::run_program(path, &args, None, &[("NO_COLOR", "1")], CHECK_MS);
    match id {
        "claude" => claude_signed(&r.stdout),
        _ => r.code.map(|c| c == 0),
    }
}

/// Claude Code is on this PC.
pub fn claude_here() -> bool {
    look(false).agents.iter().any(|a| a.id == "claude" && a.path.is_some())
}

/// The three agents; `check` also asks Claude Code and Codex whether they are signed in (both at once).
/// In sandbox mode only the fakes in `<sandbox>\ai` count, never the user's own programs.
pub fn look(check: bool) -> Info {
    let var = |k: &str| std::env::var_os(k).map(PathBuf::from).unwrap_or_default();
    let (path, sandbox) = match e2e::sandbox() {
        Some(sb) => (vec![sb.root().join("ai")], true),
        None => (
            std::env::var_os("PATH")
                .map(|p| std::env::split_paths(&p).collect())
                .unwrap_or_default(),
            false,
        ),
    };
    let (home, local, roaming) = (var("USERPROFILE"), var("LOCALAPPDATA"), var("APPDATA"));
    let mut agents: Vec<Agent> = AGENTS
        .iter()
        .map(|&(id, names)| {
            let more = if sandbox { Vec::new() } else { usual(id, &home, &local, &roaming) };
            let mut a = find(id, names, &path, &more);
            // the sandbox's folder is not on a terminal's PATH
            a.on_path &= !sandbox;
            a
        })
        .collect();
    if check {
        std::thread::scope(|s| {
            for a in &mut agents {
                s.spawn(|| a.signed = a.path.as_deref().and_then(|p| signed(a.id, p)));
            }
        });
    }
    Info { agents, npm: first_in(&path, &["npm.cmd"]).is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(p: &Path) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, "").unwrap();
    }

    #[test]
    fn path_wins_then_the_usual_folders() {
        let t = tempfile::tempdir().unwrap();
        let (home, local, roaming) = (t.path().join("h"), t.path().join("l"), t.path().join("r"));
        let bin = t.path().join("bin");
        let more = usual("open", &home, &local, &roaming);
        let names = AGENTS[2].1;
        let look = || find("open", names, std::slice::from_ref(&bin), &more);
        assert_eq!((look().path, look().on_path), (None, false));
        // only the desktop app: its own copy counts, by its full path
        let app = local.join(r"Programs\ai.opencode.desktop\opencode-cli.exe");
        touch(&app);
        assert_eq!((look().path, look().on_path), (Some(app.to_string_lossy().into_owned()), false));
        // npm's comes before the app's
        let npm = roaming.join(r"npm\opencode.cmd");
        touch(&npm);
        assert_eq!(look().path, Some(npm.to_string_lossy().into_owned()));
        touch(&bin.join("opencode.cmd"));
        assert!(look().on_path);
    }

    #[test]
    fn only_a_clear_yes_or_no_counts() {
        assert_eq!(claude_signed(r#"{"loggedIn":true,"email":"x"}"#), Some(true));
        assert_eq!(claude_signed(r#"{"loggedIn":false}"#), Some(false));
        assert_eq!(claude_signed("error"), None);
        assert_eq!(claude_signed(r#"{"loggedIn":"yes"}"#), None);
    }

    /// The real programs on this PC: cargo test -- --ignored aicli
    #[test]
    #[ignore]
    fn this_pc() {
        let i = look(true);
        for a in &i.agents {
            println!("{} found={} on_path={} signed={:?}", a.id, a.path.is_some(), a.on_path, a.signed);
        }
        println!("npm={}", i.npm);
    }
}
