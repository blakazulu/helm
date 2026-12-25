//! Commit and push are the orchestrator's alone in a team (the user, 2026-12-24). Claude Code runs this in a builder's or a
//! reviewer's window before every shell command (`helm.exe --team-guard`, the hook in that window's settings file): it
//! reads the command from stdin and answers "deny" for a `git commit` or `git push`. Outside a team (no
//! `HELM_TEAM_ROLE` of builder or reviewer) it says nothing and lets everything through. The command is never logged.

use std::io::Read;

pub const ARG: &str = "--team-guard";
const ENV_ROLE: &str = "HELM_TEAM_ROLE";
const WHY: &str = "In a team only the orchestrator commits and pushes. Hand your work to the reviewer with finish_work; the user decides what is pushed.";

/// Whether `command` runs `git commit` or `git push`, in any segment of a chain (`&&`, `;`, `|`, a newline, a
/// subshell). Git's own options before the subcommand (`-C dir`, `-c key=value`, `--no-pager`) are skipped.
pub fn runs_commit_or_push(command: &str) -> bool {
    let spaced = command.replace(['\n', '\r', ';', '|', '&', '(', ')', '`'], " ");
    // `"C:\Program Files\Git\bin\git.exe" push` and `"git" push` are git too: quotes off, the file name only for the program
    let tokens: Vec<&str> = spaced.split_whitespace().map(|t| t.trim_matches(['"', '\''])).collect();
    for (i, t) in tokens.iter().enumerate() {
        let program = t.rsplit(['/', '\\']).next().unwrap_or(t).to_ascii_lowercase();
        if !matches!(program.as_str(), "git" | "git.exe") {
            continue;
        }
        let mut j = i + 1;
        while j < tokens.len() {
            let u = tokens[j];
            if matches!(u, "commit" | "push") {
                return true;
            }
            if u == "-C" || u == "-c" {
                j += 2;
            } else if u.starts_with('-') {
                j += 1;
            } else {
                break;
            }
        }
    }
    false
}

/// The answer for one hook input (the JSON Claude Code sends), if it must be denied.
pub fn verdict(role: &str, input: &str) -> Option<String> {
    if !matches!(role, "builder" | "reviewer") {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(input).ok()?;
    if !matches!(v["tool_name"].as_str(), Some("Bash" | "PowerShell")) {
        return None;
    }
    let cmd = v["tool_input"]["command"].as_str()?;
    runs_commit_or_push(cmd).then(|| {
        serde_json::json!({ "hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": WHY } })
        .to_string()
    })
}

/// `helm.exe --team-guard`: Some(exit code) when this is the guard's run, else None.
pub fn main() -> Option<i32> {
    if !std::env::args().any(|a| a == ARG) {
        return None;
    }
    let role = std::env::var(ENV_ROLE).unwrap_or_default();
    let mut input = String::new();
    let _ = std::io::stdin().take(1 << 20).read_to_string(&mut input);
    if let Some(answer) = verdict(&role, &input) {
        println!("{answer}");
    }
    Some(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commit_and_push_are_found_in_any_chain() {
        for c in [
            "git commit -m x",
            "git push",
            "git push origin master",
            "cd x && git commit -am y",
            "npm test; git push",
            "git -C C:/repo push",
            "git -c user.name=a commit -m z",
            "git --no-pager push --force",
            "echo ok | git push",
            "(git commit)",
            "git.exe push",
            "GIT push",
            "\"git\" push",
            "bash -c \"git push\"",
            "& 'C:/Program Files/Git/bin/git.exe' push",
            r#"& "C:\Program Files\Git\bin\git.exe" commit -m x"#,
        ] {
            assert!(runs_commit_or_push(c), "{c}");
        }
    }

    #[test]
    fn words_that_only_mention_git_are_denied_too() {
        // a harmless false positive: `echo git push` reads as a push
        assert!(runs_commit_or_push("echo git push"));
    }

    #[test]
    fn other_git_commands_pass() {
        for c in ["git status", "git diff", "git log --oneline", "git add x", "git stash", "npm run commit-lint", "gitk push"] {
            assert!(!runs_commit_or_push(c), "{c}");
        }
    }

    #[test]
    fn only_builder_and_reviewer_are_held() {
        let input = r#"{"tool_name":"Bash","tool_input":{"command":"git push"}}"#;
        assert!(verdict("builder", input).is_some_and(|v| v.contains(r#""permissionDecision":"deny""#)));
        assert!(verdict("reviewer", input).is_some());
        assert!(verdict("manager", input).is_none());
        assert!(verdict("", input).is_none());
        assert!(verdict("helper", input).is_none());
    }

    #[test]
    fn claudes_powershell_tool_is_held_too() {
        assert!(verdict("builder", r#"{"tool_name":"PowerShell","tool_input":{"command":"git push"}}"#).is_some());
        assert!(verdict("builder", r#"{"tool_name":"PowerShell","tool_input":{"command":"git status"}}"#).is_none());
    }

    #[test]
    fn other_tools_and_bad_input_pass() {
        assert!(verdict("builder", r#"{"tool_name":"Edit","tool_input":{"command":"git push"}}"#).is_none());
        assert!(verdict("builder", "not json").is_none());
        assert!(verdict("builder", r#"{"tool_name":"Bash","tool_input":{}}"#).is_none());
    }
}
