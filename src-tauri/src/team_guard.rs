//! Commit and push are the orchestrator's alone in a team (the user, 2026-12-24). Claude Code runs this in a builder's or a
//! reviewer's window before every shell command (`helm.exe --team-guard`, the hook in that window's settings file): it
//! reads the command from stdin and answers "deny" for a `git commit` or `git push`. In a team with several builders
//! (`maker`, `checker` and `joiner`, the words of `TMR.ROLES`) it also denies what changes the things all worktrees of a
//! project share, the user's own folder included: the stash list, branches, tags, the config. Outside a team it says
//! nothing and lets everything through. The command is never logged.
//! It reads commands as people write them; an alias or a script can hide one, so it is a guard and not a wall.

use std::io::Read;

pub const ARG: &str = "--team-guard";
const ENV_ROLE: &str = "HELM_TEAM_ROLE";
const WHY: &str = "In a team only the orchestrator commits and pushes. Hand your work to the reviewer with finish_work; the user decides what is pushed.";
const WHY_SEVERAL: &str = "In a team Helm keeps every version, so you cannot commit or push. You also cannot change the stash, branches, tags, worktrees or the config, or switch to a branch: the user's own project shares them. Your files are safe as they are; hand your work in with finish_work. Reading works: git status, diff, log, show, branch --list, stash list. To put a file back, use git restore <file>.";

/// What splits commands, as a token of its own.
const END: &str = "\n";

/// The words of a command line. A quote does not hold a separator back, so a command inside `bash -c "..."` is seen too.
fn tokens(command: &str) -> Vec<String> {
    // a line that goes on: bash's backslash, PowerShell's backtick
    let command = command.replace("\r\n", "\n").replace("\\\n", " ").replace("`\n", " ");
    let mut out = vec![String::new()];
    for c in command.chars() {
        if matches!(c, '\n' | '\r' | ';' | '|' | '&' | '(' | ')' | '`' | '{' | '}') {
            out.extend([END.to_string(), String::new()]);
        } else if c.is_whitespace() {
            out.push(String::new());
        } else if let Some(t) = out.last_mut() {
            t.push(c);
        }
    }
    out.retain(|t| !t.is_empty());
    out
}

fn bare(t: &str) -> &str {
    t.trim_matches(['"', '\'', '\\'])
}

/// Where the option's value that starts at `i` is over: it may be a quoted path with spaces.
fn after_value(tokens: &[String], i: usize) -> usize {
    let mut quote = None;
    for (j, t) in tokens.iter().enumerate().skip(i) {
        for c in t.chars() {
            match quote {
                Some(q) if c == q => quote = None,
                None if matches!(c, '"' | '\'') => quote = Some(c),
                _ => {}
            }
        }
        if quote.is_none() {
            return j + 1;
        }
    }
    i + 1
}

/// Every git call in `command`: its subcommand and what follows it, without redirections. Git's own options before the
/// subcommand (`-C dir`, `-c key=value`, `--no-pager`) are skipped.
fn git_calls(command: &str) -> Vec<(String, Vec<String>)> {
    let tokens = tokens(command);
    let mut out = Vec::new();
    for (i, t) in tokens.iter().enumerate() {
        // `"C:\Program Files\Git\bin\git.exe" push`, `"git" push` and `$x=git push` are git too: the file name only
        let program = bare(bare(t).rsplit(['/', '\\', '=']).next().unwrap_or(t)).to_ascii_lowercase();
        if !matches!(program.as_str(), "git" | "git.exe") {
            continue;
        }
        let mut j = i + 1;
        while let Some(u) = tokens.get(j).map(|u| bare(u)).filter(|u| u.starts_with('-')) {
            j = match u {
                "-C" | "-c" | "--git-dir" | "--work-tree" | "--namespace" | "--config-env" | "--super-prefix" => after_value(&tokens, j + 1),
                // `--git-dir="a b"`
                _ => after_value(&tokens, j),
            };
        }
        let Some(sub) = tokens.get(j).filter(|s| *s != END) else { continue };
        let mut args = Vec::new();
        let mut rest = tokens[j + 1..].iter().take_while(|a| *a != END && !a.starts_with('#'));
        while let Some(a) = rest.next() {
            if a.contains(['<', '>']) {
                if a.ends_with(['<', '>']) {
                    rest.next();
                }
            } else {
                args.push(bare(a).to_string());
            }
        }
        out.push((bare(sub).to_string(), args));
    }
    out
}

/// Whether `command` runs `git commit` or `git push`, in any part of a chain (`&&`, `;`, `|`, a newline, a subshell).
pub fn runs_commit_or_push(command: &str) -> bool {
    git_calls(command).iter().any(|(sub, _)| matches!(sub.as_str(), "commit" | "push"))
}

/// `git branch` and `git tag` only list. `plain` and `lists` are their short options that read; with one of `lists` a
/// name is a pattern, else it would be made.
fn only_lists(args: &[String], plain: &str, lists: &str) -> bool {
    let (mut named, mut listing) = (false, false);
    let mut l = args.iter();
    while let Some(a) = l.next() {
        if let Some(long) = a.strip_prefix("--") {
            match long.split('=').next().unwrap_or("") {
                "sort" | "format" => {
                    if !long.contains('=') {
                        l.next();
                    }
                }
                "list" | "contains" | "no-contains" | "merged" | "no-merged" | "points-at" | "verify" => listing = true,
                "" | "all" | "remotes" | "verbose" | "quiet" | "ignore-case" | "color" | "no-color" | "column" | "no-column" | "abbrev" | "no-abbrev" | "show-current" | "omit-empty" => {}
                _ => return false,
            }
        } else if let Some(short) = a.strip_prefix('-').filter(|s| !s.is_empty()) {
            for c in short.chars() {
                if lists.contains(c) {
                    listing = true;
                } else if !plain.contains(c) && !c.is_ascii_digit() {
                    return false;
                }
            }
        } else {
            named = true;
        }
    }
    listing || !named
}

/// `git config` only reads: asked for with an option or a verb, or a single name.
fn only_reads_config(args: &[String]) -> bool {
    let mut names = Vec::new();
    let mut l = args.iter();
    while let Some(a) = l.next() {
        match a.split('=').next().unwrap_or("") {
            "-l" | "--list" | "--get" | "--get-all" | "--get-regexp" | "--get-urlmatch" | "--get-color" | "--get-colorbool" => return true,
            "-f" | "--file" | "--blob" | "--type" | "--default" | "--url" | "--value" => {
                if !a.contains('=') {
                    l.next();
                }
            }
            "--global" | "--system" | "--local" | "--worktree" | "--show-origin" | "--show-scope" | "-z" | "--null" | "--name-only" | "--includes" | "--no-includes" | "--bool" | "--int" | "--bool-or-int" | "--path" | "--expiry-date" | "--no-type" | "--all" => {}
            o if o.starts_with('-') => return false,
            _ => names.push(a.as_str()),
        }
    }
    match names.first() {
        Some(&("get" | "list")) => true,
        Some(&("set" | "unset" | "edit" | "rename-section" | "remove-section")) => false,
        _ => names.len() < 2,
    }
}

/// Whether one git call changes what the project's worktrees share, or makes a commit under another name.
fn changes_shared(sub: &str, args: &[String]) -> bool {
    let verb = args.iter().find(|a| !a.starts_with('-')).map_or("", String::as_str);
    match sub {
        "commit" | "push" | "commit-tree" | "merge" | "rebase" | "cherry-pick" | "revert" | "am" | "pull" | "fetch" => true,
        "update-ref" | "replace" | "filter-branch" | "fast-import" | "gc" | "prune" | "repack" | "pack-refs" | "maintenance" | "switch" => true,
        "stash" => !matches!(verb, "list" | "show"),
        "worktree" => verb != "list",
        "remote" => !matches!(verb, "" | "show" | "get-url"),
        "notes" => !matches!(verb, "" | "list" | "show" | "get-ref"),
        "reflog" => matches!(verb, "expire" | "delete" | "drop" | "write"),
        "symbolic-ref" => args.iter().any(|a| a == "-d" || a == "--delete") || args.iter().filter(|a| !a.starts_with('-')).count() > 1,
        "branch" => !only_lists(args, "arvqi", "l"),
        "tag" => !only_lists(args, "qi", "lnv"),
        "config" => !only_reads_config(args),
        // only files: after `--`, or the whole folder
        "checkout" => {
            let at = args.iter().position(|a| a == "--").unwrap_or(args.len());
            let files = at + 1 < args.len() || args == ["."];
            !files || args[..at].iter().any(|a| matches!(a.as_str(), "-b" | "-B" | "-t" | "--track" | "-d" | "--detach" | "--orphan"))
        }
        _ => false,
    }
}

/// The answer for one hook input (the JSON Claude Code sends), if it must be denied.
pub fn verdict(role: &str, input: &str) -> Option<String> {
    let several = matches!(role, "maker" | "checker" | "joiner");
    if !several && !matches!(role, "builder" | "reviewer") {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(input).ok()?;
    if !matches!(v["tool_name"].as_str(), Some("Bash" | "PowerShell")) {
        return None;
    }
    let cmd = v["tool_input"]["command"].as_str()?;
    let (held, why) = if several {
        (git_calls(cmd).iter().any(|(sub, args)| changes_shared(sub, args)), WHY_SEVERAL)
    } else {
        (runs_commit_or_push(cmd), WHY)
    };
    held.then(|| {
        serde_json::json!({ "hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": why } })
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

    const SEVERAL: [&str; 3] = ["maker", "checker", "joiner"];

    fn held(role: &str, command: &str) -> bool {
        verdict(role, &serde_json::json!({ "tool_name": "Bash", "tool_input": { "command": command } }).to_string()).is_some()
    }

    #[test]
    fn a_folder_with_a_space_hides_no_push() {
        for c in [
            r#"git -C "C:/My Work/app" push"#,
            r#"git -C 'C:/My Work/app' commit -m x"#,
            "git --git-dir .git push",
            "git --git-dir=.git --work-tree . push",
            r#"git -c user.name="A B" commit -m x"#,
            "if (1) {git push}",
            "$out=git push",
            r#"git "-C" x "--no-pager" push"#,
            "git \\\n push",
            r#"bash -c "bash -c \"git push\"""#,
        ] {
            assert!(runs_commit_or_push(c), "{c}");
            assert!(held("maker", c), "{c}");
        }
        assert!(!runs_commit_or_push(r#"git -C "C:/My push/app" status"#));
    }

    #[test]
    fn several_builders_cannot_change_what_their_folders_share() {
        for c in [
            // the user's own stash list
            "git stash",
            "git stash push -m x",
            "git stash -u",
            "git stash pop",
            "git stash apply",
            "git stash drop",
            "git stash clear",
            "git stash 2>/dev/null",
            "cd src && git stash; npm test",
            // branches and tags
            "git branch new",
            "git branch new HEAD~1",
            "git branch -D old",
            "git branch -d old",
            "git branch -m a b",
            "git branch -f main HEAD",
            "git branch --delete old",
            "git branch -u origin/main",
            "git branch --set-upstream-to=origin/main",
            "git branch --edit-description",
            "git branch -v new",
            "git tag v1",
            "git tag -a v1 -m x",
            "git tag -d v1",
            "git tag -f v1",
            "git tag --delete v1",
            "git update-ref refs/heads/main HEAD",
            "git symbolic-ref HEAD refs/heads/main",
            "git symbolic-ref -d HEAD",
            // worktrees and clean-up
            "git worktree add ../x",
            "git worktree remove x",
            "git worktree prune",
            "git gc",
            "git gc --prune=now",
            "git prune",
            "git reflog expire --all",
            "git reflog delete HEAD@{1}",
            "git repack -ad",
            "git pack-refs --all",
            "git maintenance run",
            // the config
            "git config user.name x",
            r#"git config user.name "A B""#,
            "git config --global core.autocrlf false",
            "git config --unset user.name",
            "git config --add a.b c",
            "git config set a.b c",
            "git config unset a.b",
            "git config edit",
            "git config -e",
            "git config --replace-all a.b c",
            "git config --remove-section a",
            "git config --file x a.b c",
            "git remote add x y",
            "git remote set-url origin y",
            "git remote remove origin",
            // another branch
            "git checkout main",
            "git checkout -b new",
            "git checkout -B new",
            "git checkout -",
            "git checkout main --",
            "git checkout --detach",
            "git checkout -b new -- x",
            "git checkout --orphan x",
            "git switch main",
            "git switch -c new",
            "git switch -",
            // a commit or a branch write under another name
            "git merge main",
            "git rebase main",
            "git cherry-pick abc",
            "git revert HEAD",
            "git am x.patch",
            "git pull",
            "git fetch origin main:main",
            "git notes add -m x",
            "git replace a b",
            "git filter-branch",
            "git commit-tree abc",
            // in any place a command can stand
            r#"bash -c "git stash""#,
            r#"& "C:\Program Files\Git\bin\git.exe" stash"#,
            r#"git -C "C:/My Work/app" stash"#,
            "echo $(git stash)",
            "git status && git branch x",
            "git branch\ngit stash",
            "git --no-pager stash pop",
            "$x = git stash",
            "if (1) { git tag v1 }",
        ] {
            for r in SEVERAL {
                assert!(held(r, c), "{r}: {c}");
            }
            assert!(!held("lead", c) && !held("", c), "{c}");
        }
    }

    #[test]
    fn several_builders_can_read_and_put_files_back() {
        for c in [
            "git status",
            "git status --short",
            "git diff",
            "git diff HEAD~1 -- src/a.ts",
            "git log --oneline -5",
            "git log --all --grep=stash",
            "git show HEAD:src/a.ts",
            "git blame a.ts",
            "git ls-files",
            "git rev-parse HEAD",
            "git grep branch",
            "git cat-file -p HEAD",
            "git stash list",
            "git stash show -p",
            "git stash show stash@{0}",
            "git stash list --format='%gd|%s'",
            "git branch",
            "git branch -a",
            "git branch -vv",
            "git branch --show-current",
            "git branch --list 'feature/*'",
            "git branch -l x",
            "git branch --contains HEAD",
            "git branch -r --merged main",
            "git branch --format='%(refname:short)'",
            r#"git branch --sort -committerdate --format "%(refname:short)""#,
            "git branch | head -3",
            "git branch 2>&1",
            "git branch > out.txt",
            "git branch && npm test",
            "git branch # what is there",
            "if (1) { git branch }",
            "git tag",
            "git tag -l 'v1*'",
            "git tag --list",
            "git tag -n",
            "git tag -n3",
            "git tag --points-at HEAD",
            "git tag --contains abc",
            "git tag --sort=-creatordate",
            "git symbolic-ref HEAD",
            "git symbolic-ref --short HEAD",
            "git worktree list",
            "git worktree list --porcelain",
            "git reflog",
            "git reflog show HEAD",
            "git config --list",
            "git config -l --show-origin",
            "git config --get user.name",
            "git config user.name",
            "git config --global user.name",
            "git config get user.name",
            "git config list",
            "git config --get-regexp '^user'",
            "git config --type=bool core.bare",
            "git remote",
            "git remote -v",
            "git remote get-url origin",
            "git remote show origin",
            "git notes list",
            "git notes show",
            "git checkout -- src/a.ts",
            "git checkout HEAD -- src/a.ts",
            "git checkout .",
            "git restore src/a.ts",
            "git restore --staged .",
            "git add a.ts",
            "git rm a.ts",
            "git mv a b",
            "git apply x.patch",
            "npm run stash",
            "echo stash the branch",
        ] {
            for r in SEVERAL {
                assert!(!held(r, c), "{r}: {c}");
            }
        }
    }

    #[test]
    fn the_team_of_today_is_held_as_before() {
        for c in ["git stash", "git branch new", "git checkout main", "git config a b", "git merge x"] {
            assert!(!held("builder", c) && !held("reviewer", c), "{c}");
        }
        assert!(held("builder", "git push") && held("reviewer", "git commit"));
        // each hears what it can do instead
        let why = |r| verdict(r, r#"{"tool_name":"Bash","tool_input":{"command":"git push"}}"#).unwrap();
        assert!(why("builder").contains("Hand your work to the reviewer"));
        assert!(why("maker").contains("git restore") && why("maker").contains("stash list"));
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
