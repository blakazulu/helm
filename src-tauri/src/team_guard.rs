//! Commit and push are the orchestrator's alone in a team (the user, 2026-12-24). Claude Code runs this in a builder's or a
//! reviewer's window before every shell command (`nova.exe --team-guard`, the hook in that window's settings file): it
//! reads the command from stdin and answers "deny" for a `git commit` or `git push`. In a team with several builders
//! (`maker`, `checker` and `joiner`, the words of `TMR.ROLES`) it also denies what changes the things all worktrees of a
//! project share, the user's own folder included: the stash list, branches, tags, the config. Outside a team it says
//! nothing and lets everything through. The command is never logged.
//! A team's Codex windows run it too, from Codex's own hooks (codexhooks.rs): Codex sends the same fields and takes the
//! same answer.
//! It reads commands as people write them; an alias in the config or a script can hide one, so it is a guard and not a wall.

use std::io::Read;

pub const ARG: &str = "--team-guard";
const ENV_ROLE: &str = "NOVA_TEAM_ROLE";
const WHY: &str = "In a team only the orchestrator commits and pushes. Hand your work to the reviewer with finish_work; the user decides what is pushed.";
const WHY_SEVERAL: &str = "In a team Nova keeps every version, so you cannot commit or push. You also cannot change the stash, branches, tags, worktrees or the config, or switch to a branch: the user's own project shares them. Your files are safe as they are; hand your work in with finish_work. Reading works: git status, diff, log, show, branch --list, stash list. To put a file back, use git restore <file>.";

/// A value that is only known when the command runs, and a command that looks git up (`$(which git)`).
const UNKNOWN: char = '\u{1}';
const FOUND_GIT: char = '\u{2}';
/// Groups and quotes in each other, at most.
const DEEP: usize = 40;

#[derive(Default)]
struct Word {
    /// As the program gets it, without its quotes.
    text: String,
    /// What was between quotes: it may be a command itself (`bash -c "..."`).
    quoted: Vec<String>,
    /// As it was written.
    raw: String,
}

struct Call {
    gh: bool,
    /// It gives a git command another name (`-c alias.x=...`), so what it runs is not known.
    alias: bool,
    sub: String,
    args: Vec<String>,
}

/// Reads a command as Bash or PowerShell does, near enough: quotes, groups, substitutions, redirections and texts of many
/// lines (heredocs, here-strings). Each command in it, at any depth, goes to `calls`.
struct Reader<'a> {
    c: Vec<char>,
    i: usize,
    power: bool,
    deep: usize,
    /// How many `$(` are open.
    subst: usize,
    /// The heredocs whose text starts on the next line: the end word, and whether tabs may stand before it (`<<-`).
    docs: Vec<(String, bool)>,
    /// How often the end of such a text was not found. Looking for it takes time, so only some times.
    lost: usize,
    calls: &'a mut Vec<Call>,
}

fn scan(text: &str, power: bool, deep: usize, calls: &mut Vec<Call>) {
    if deep <= DEEP {
        let mut r = Reader { c: text.chars().collect(), i: 0, power, deep, subst: 0, docs: Vec::new(), lost: 0, calls };
        while r.i < r.c.len() {
            r.block(None);
        }
    }
}

impl Reader<'_> {
    fn next(&mut self) -> Option<char> {
        let c = self.c.get(self.i).copied();
        self.i += 1;
        c
    }

    fn peek(&self) -> Option<char> {
        self.c.get(self.i).copied()
    }

    /// Text that may hold commands.
    fn scan(&mut self, text: &str) {
        scan(text, self.power, self.deep + 1, self.calls);
    }

    /// The commands up to `close`. Whether one of them looks git up.
    fn block(&mut self, close: Option<char>) -> bool {
        let (mut words, mut word, mut found) = (Vec::new(), None::<Word>, false);
        // the next word is a redirection's file
        let mut file = false;
        // it is a heredoc's end word (true: after `<<-`)
        let mut doc = None;
        while let Some(c) = self.next() {
            let from = self.i - 1;
            // PowerShell's `<# ... #>` stands between words. It is read by itself, as a `#` comment is
            if self.power && c == '<' && self.peek() == Some('#') && self.lost < 50 {
                if let Some(n) = self.c[self.i..].windows(2).position(|w| *w == ['#', '>']) {
                    if let Some(w) = word.take() {
                        self.word(w, std::mem::take(&mut file), doc.take(), &mut words);
                    }
                    let note: String = self.c[self.i + 1..(self.i + n).max(self.i + 1)].iter().collect();
                    self.i += n + 2;
                    self.scan(&note);
                    continue;
                }
                self.lost += 1;
            }
            // the line goes on
            let escape = c == if self.power { '`' } else { '\\' };
            if escape && self.peek() == Some('\n') {
                self.i += 1;
                continue;
            }
            let cut = matches!(c, ';' | '|' | '\n') || c == '&' && self.peek() != Some('>') || c == '#' && word.is_none();
            let shut = matches!(c, ')' | '}') || matches!(c, '(' | '{') && self.deep >= DEEP;
            let arrow = matches!(c, '<' | '>');
            if arrow && word.as_ref().is_some_and(|w| w.raw.chars().all(|c| c.is_ascii_digit() || c == '*')) {
                word = None; // the 2 of 2>
            }
            if cut || shut || arrow || c == '&' || c.is_whitespace() {
                if let Some(w) = word.take() {
                    self.word(w, std::mem::take(&mut file), doc.take(), &mut words);
                }
                if cut || shut {
                    (file, doc) = (false, None);
                    found |= self.command(std::mem::take(&mut words));
                }
                if Some(c) == close {
                    return found;
                }
                if c == '\n' {
                    self.bodies();
                }
                if arrow {
                    let mut run = String::from(c);
                    while let Some(n) = self.peek().filter(|n| matches!(n, '<' | '>' | '&' | '|')) {
                        run.push(n);
                        self.i += 1;
                    }
                    let last = if run.ends_with('&') { '&' } else { c };
                    doc = None;
                    if run == "<<" && !self.power {
                        let tabs = self.peek() == Some('-');
                        self.i += usize::from(tabs);
                        doc = Some(tabs);
                    }
                    // `2>&1` has no file
                    file = !(last == '&' && self.peek().is_some_and(|n| n.is_ascii_digit() || n == '-'));
                    while !file && self.peek().is_some_and(|n| n.is_ascii_digit() || n == '-') {
                        self.i += 1;
                    }
                }
                if c == '#' {
                    let line: String = self.c[self.i..].iter().take_while(|c| **c != '\n').collect();
                    self.i += line.chars().count();
                    self.scan(&line);
                }
                continue;
            }
            let w = word.get_or_insert_default();
            match c {
                '\'' | '"' => {
                    let here = if self.power && w.raw.ends_with('@') { self.here(c) } else { None };
                    // Bash's $'it\'s'
                    let escapes = c == '\'' && !self.power && w.raw.ends_with('$') && !w.raw.ends_with("\\$");
                    if here.is_some() || escapes {
                        w.text.pop();
                    }
                    let (q, closed) = match here {
                        Some(h) => (h, true),
                        None if escapes => self.escapes(),
                        None if c == '"' => self.double(),
                        None => self.single(),
                    };
                    w.text.push_str(&q);
                    if closed {
                        w.quoted.push(q);
                    } else {
                        // it was no quote, so what is in it may run
                        self.scan(&q);
                    }
                }
                _ if escape => w.text.extend(self.next()),
                '`' => w.text.push(self.ticks()),
                '{' if w.text.ends_with('$') => {
                    w.text.pop();
                    let v = self.variable();
                    w.text.push_str(&v);
                }
                // `{}` is xargs' and find's word for a file
                '{' if self.peek() == Some('}') => {
                    self.i += 1;
                    w.text.push_str("{}");
                }
                '(' | '{' => {
                    let subst = c == '(' && w.text.ends_with('$');
                    if w.text.ends_with(['$', '@']) {
                        w.text.pop();
                    }
                    w.text.push(self.group(if c == '(' { ')' } else { '}' }, subst));
                }
                _ => w.text.push(c),
            }
            let to = self.i.min(self.c.len());
            w.raw.extend(&self.c[from..to]);
        }
        if let Some(w) = word {
            self.word(w, file, doc, &mut words);
        }
        self.command(words) || found
    }

    /// A word is over. A redirection's file is no word of the command, but `bash <<< "git push"` runs it.
    fn word(&mut self, w: Word, file: bool, doc: Option<bool>, words: &mut Vec<Word>) {
        if let Some(tabs) = doc {
            self.docs.push((w.text, tabs));
        } else if file {
            w.quoted.iter().for_each(|q| self.scan(q));
        } else {
            words.push(w);
        }
    }

    /// The texts of the heredocs of the line that ended here, each up to its end word. A text is read by itself, since a
    /// shell may get it (`bash <<EOF`), so a quote in it takes nothing of what follows. Without an end word it is no text.
    /// In `$(...)` Bash also takes `EOF)` for the end, and goes on at the `)`.
    fn bodies(&mut self) {
        for (end, tabs) in std::mem::take(&mut self.docs) {
            let mut at = self.i;
            while at < self.c.len() && self.lost < 50 {
                let to = self.c[at..].iter().position(|c| *c == '\n').map_or(self.c.len(), |n| at + n);
                let line: String = self.c[at..to].iter().collect();
                let word = if tabs { line.trim_start_matches('\t') } else { &line };
                let shut = self.subst > 0 && word.strip_prefix(end.as_str()).is_some_and(|r| r.starts_with(')'));
                if word == end || shut {
                    let body: String = self.c[self.i..at].iter().collect();
                    let before = (line.len() - word.len()) + end.chars().count();
                    self.i = if shut { at + before } else { (to + 1).min(self.c.len()) };
                    self.scan(&body);
                    break;
                }
                at = to + 1;
            }
            if at >= self.c.len() {
                self.lost += 1;
            }
        }
    }

    /// PowerShell's `@'` with a text of many lines, up to a line that starts with `'@`.
    fn here(&mut self, quote: char) -> Option<String> {
        let blank = self.c[self.i..].iter().take_while(|c| matches!(c, ' ' | '\t')).count();
        let from = self.i + blank;
        if self.c.get(from) != Some(&'\n') || self.lost >= 50 {
            return None;
        }
        let Some(n) = self.c[from..].windows(3).position(|w| *w == ['\n', quote, '@']) else {
            self.lost += 1;
            return None;
        };
        let s: String = self.c[from..from + n].iter().collect();
        self.i = from + n + 3;
        if quote == '"' {
            self.scan(&s); // `$(...)` in it runs
        }
        Some(s)
    }

    fn group(&mut self, close: char, subst: bool) -> char {
        self.deep += 1;
        self.subst += usize::from(subst);
        let found = self.block(Some(close));
        self.subst -= usize::from(subst);
        self.deep -= 1;
        if found { FOUND_GIT } else { UNKNOWN }
    }

    /// What is between quotes, and whether they close.
    fn single(&mut self) -> (String, bool) {
        let mut s = String::new();
        while let Some(c) = self.next() {
            if c != '\'' {
                s.push(c);
            } else if self.power && self.peek() == Some('\'') {
                self.i += 1;
                s.push('\'');
            } else {
                return (s, true);
            }
        }
        (s, false)
    }

    fn escapes(&mut self) -> (String, bool) {
        let mut s = String::new();
        while let Some(c) = self.next() {
            match c {
                '\'' => return (s, true),
                '\\' => s.extend(self.next().map(|n| match n {
                    'n' => '\n',
                    't' => '\t',
                    n => n,
                })),
                _ => s.push(c),
            }
        }
        (s, false)
    }

    fn double(&mut self) -> (String, bool) {
        let mut s = String::new();
        while let Some(c) = self.next() {
            match c {
                '"' if self.power && self.peek() == Some('"') => {
                    self.i += 1;
                    s.push('"');
                }
                '"' => return (s, true),
                '\\' if !self.power => match self.next() {
                    Some('\n') | None => {}
                    Some(n @ ('"' | '\\' | '$' | '`')) => s.push(n),
                    Some(n) => s.extend(['\\', n]),
                },
                '`' if self.power => s.extend(self.next()),
                '`' => s.push(self.ticks()),
                '$' if self.peek() == Some('(') && self.deep < DEEP => {
                    self.i += 1;
                    s.push(self.group(')', true));
                }
                '$' if self.peek() == Some('{') => {
                    self.i += 1;
                    let v = self.variable();
                    s.push_str(&v);
                }
                _ => s.push(c),
            }
        }
        (s, false)
    }

    /// Bash's old form of `$(...)`.
    fn ticks(&mut self) -> char {
        let mut s = String::new();
        while let Some(c) = self.next().filter(|c| *c != '`') {
            if c == '\\' && matches!(self.peek(), Some('`' | '\\' | '$')) {
                s.extend(self.next());
            } else {
                s.push(c);
            }
        }
        self.scan(&s);
        if s.split_whitespace().next().is_some_and(looks_up) && s.split_whitespace().any(is_git) { FOUND_GIT } else { UNKNOWN }
    }

    /// `${name}` as `$name`. Any other form is only known when it runs.
    fn variable(&mut self) -> String {
        let (mut s, mut open) = (String::new(), 1);
        while let Some(c) = self.next() {
            open += i32::from(c == '{') - i32::from(c == '}');
            if open == 0 {
                break;
            }
            s.push(c);
        }
        if s.chars().all(|c| c.is_alphanumeric() || c == '_') {
            return format!("${s}");
        }
        self.scan(&s);
        UNKNOWN.to_string()
    }

    /// One command is over: its git and gh calls. Whether it looks git up.
    fn command(&mut self, words: Vec<Word>) -> bool {
        let skip = words.iter().take_while(|w| matches!(w.text.as_str(), "if" | "elif" | "while" | "until" | "then" | "do" | "else" | "!" | "time")).count();
        let Some(first) = words.get(skip).map(|w| name(&w.text)) else { return false };
        // from here on the words are only something to look for: `grep "git stash"`
        let mut text = words.len();
        let runs = |l: &[Word], o: &[&str]| l.iter().any(|w| o.iter().any(|o| w.text.starts_with(o)));
        if matches!(first.as_str(), "grep" | "egrep" | "fgrep" | "zgrep" | "rg" | "ag" | "ack" | "findstr" | "select-string" | "sls") && !runs(&words, &["--pre", "--pager"]) {
            text = skip;
        }
        let mut i = skip;
        while i < text {
            if is_git(&words[i].text) {
                if let Some((call, sub)) = git_call(&words, i) {
                    if matches!(call.sub.as_str(), "grep" | "log" | "show" | "diff") && !runs(&words[sub..], &["-O", "--open"]) {
                        text = text.min(sub + 1);
                    }
                    self.calls.push(call);
                }
            } else if name(&words[i].text) == "gh" {
                let args = words[i + 1..].iter().map(|w| w.text.clone()).collect();
                self.calls.push(Call { gh: true, alias: false, sub: String::new(), args });
            }
            i += 1;
        }
        if matches!(first.as_str(), "start-process" | "saps" | "start") {
            self.started(&words[skip + 1..]);
        }
        for q in words[..text].iter().flat_map(|w| &w.quoted) {
            self.scan(q);
        }
        looks_up(&first) && words.iter().any(|w| is_git(&w.text))
    }

    /// PowerShell's `Start-Process git -ArgumentList 'push','origin'`: the arguments are a list, in some form.
    fn started(&mut self, words: &[Word]) {
        if !words.iter().any(|w| is_git(&w.text)) {
            return;
        }
        let list = words.iter().position(|w| w.text.len() > 1 && "-argumentlist".starts_with(&w.text.to_ascii_lowercase()) || w.text.eq_ignore_ascii_case("-args"));
        let raw = words[list.map_or(0, |i| i + 1)..].iter().map(|w| w.raw.as_str()).collect::<Vec<_>>().join(" ");
        let args = raw.split(|c: char| c.is_whitespace() || "'\"`,()@".contains(c)).filter(|t| !t.is_empty() && !is_git(t));
        let l: Vec<Word> = std::iter::once("git").chain(args).map(|t| Word { text: t.into(), ..Default::default() }).collect();
        self.calls.extend(git_call(&l, 0).map(|c| c.0));
        // a folder with a space moves the words
        self.calls.extend(l.iter().filter(|w| matches!(w.text.as_str(), "commit" | "push")).map(|w| Call { gh: false, alias: false, sub: w.text.clone(), args: Vec::new() }));
    }
}

/// The program a word names: `"C:\Program Files\Git\bin\git.exe"`, `$x=git` and `$git` are all git.
fn name(word: &str) -> String {
    let n = bare(bare(word).rsplit(['/', '\\', '=']).next().unwrap_or("")).trim_start_matches('$').to_ascii_lowercase();
    n.strip_suffix(".exe").map(str::to_string).unwrap_or(n)
}

fn is_git(word: &str) -> bool {
    word.contains(FOUND_GIT) || name(word) == "git"
}

fn looks_up(word: &str) -> bool {
    matches!(name(word).as_str(), "which" | "where" | "command" | "type" | "get-command" | "gcm")
}

fn bare(t: &str) -> &str {
    t.trim_matches(['"', '\'', '\\'])
}

/// The git call at `words[i]`, and where its subcommand is. Git's own options before that (`-C dir`, `-c key=value`,
/// `--no-pager`) are skipped, and so is a variable: it may hold some.
fn git_call(words: &[Word], i: usize) -> Option<(Call, usize)> {
    let (mut j, mut alias) = (i + 1, false);
    let names = |v: &str| v.to_ascii_lowercase().starts_with("alias.");
    loop {
        let u = bare(&words.get(j)?.text);
        if matches!(u, "-C" | "-c" | "--git-dir" | "--work-tree" | "--namespace" | "--config-env" | "--super-prefix" | "--attr-source") {
            alias |= matches!(u, "-c" | "--config-env") && words.get(j + 1).is_some_and(|v| names(&v.text));
            j += 2;
        } else if u.starts_with(['-', '$', UNKNOWN]) {
            alias |= u.strip_prefix("--config-env=").is_some_and(names);
            j += 1;
        } else {
            let args = words[j + 1..].iter().map(|w| w.text.clone()).collect();
            return Some((Call { gh: false, alias, sub: u.to_string(), args }, j));
        }
    }
}

/// Every git and gh call in `command`. A command can hold one for another shell (`pwsh -c "..."`), so it is read both ways.
fn calls(command: &str) -> Vec<Call> {
    let command = command.replace("\r\n", "\n").replace('\r', "\n");
    let mut out = Vec::new();
    scan(&command, false, 0, &mut out);
    scan(&command, true, 0, &mut out);
    // `git stash --help` and `-h` only tell
    out.retain(|c| c.alias || c.args.first().is_none_or(|a| a != "--help") && c.args != ["-h"]);
    out
}

/// Whether `command` runs `git commit` or `git push`, in any part of a chain (`&&`, `;`, `|`, a newline, a subshell).
pub fn runs_commit_or_push(command: &str) -> bool {
    calls(command).iter().any(|c| c.alias || matches!(c.sub.as_str(), "commit" | "push"))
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
            "--global" | "--system" | "--local" | "--worktree" | "--show-origin" | "--show-scope" | "--show-names" | "-z" | "--null" | "--name-only" | "--includes" | "--no-includes" | "--bool" | "--int" | "--bool-or-int" | "--path" | "--expiry-date" | "--no-type" | "--all" => {}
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

/// Whether one call changes what the project's worktrees share, or makes a commit under another name.
fn changes_shared(c: &Call) -> bool {
    let args = &c.args;
    // the words that are no options; the value of `--ref`, `-R` and `--repo` is none either
    let mut plain = args.iter().enumerate().filter(|(i, a)| !a.starts_with('-') && !(*i > 0 && matches!(args[i - 1].as_str(), "--ref" | "-R" | "--repo"))).map(|(_, a)| a.as_str());
    let verb = plain.next().unwrap_or("");
    if c.gh {
        // `gh pr checkout 12 --help` only tells; after another option it may be that one's value
        if args.iter().enumerate().any(|(i, a)| matches!(a.as_str(), "-h" | "--help") && (i == 0 || !args[i - 1].starts_with('-'))) {
            return false;
        }
        let to = plain.next().unwrap_or("");
        return match verb {
            "pr" => matches!(to, "checkout" | "co" | "create" | "new" | "merge" | "update-branch" | "revert"),
            "repo" => matches!(to, "sync" | "set-default" | "fork" | "rename"),
            "issue" => to == "develop",
            "release" => !matches!(to, "" | "list" | "ls" | "view" | "download" | "verify"),
            _ => false,
        };
    }
    match c.sub.as_str() {
        _ if c.alias => true,
        "commit" | "push" | "commit-tree" | "merge" | "rebase" | "cherry-pick" | "revert" | "am" | "pull" | "fetch" | "send-pack" | "subtree" => true,
        "update-ref" | "replace" | "filter-branch" | "fast-import" | "gc" | "prune" | "repack" | "pack-refs" | "maintenance" | "switch" => true,
        // `git stash -m list` makes one
        "stash" => !matches!(args.first().map(String::as_str), Some("list" | "show")),
        "worktree" => verb != "list",
        "remote" => !matches!(verb, "" | "show" | "get-url"),
        "notes" => !matches!(verb, "" | "list" | "show" | "get-ref"),
        "reflog" => matches!(verb, "expire" | "delete" | "drop" | "write"),
        "sparse-checkout" => !matches!(verb, "" | "list" | "check-rules"),
        "submodule" => !matches!(verb, "" | "status" | "summary" | "foreach" | "update") || args.iter().any(|a| a == "--init"),
        "lfs" => matches!(verb, "install" | "uninstall" | "update" | "push" | "lock" | "unlock" | "prune" | "migrate"),
        "symbolic-ref" => args.iter().any(|a| a == "-d" || a == "--delete") || args.iter().filter(|a| !a.starts_with('-')).count() > 1,
        "branch" => !only_lists(args, "arvqi", "l"),
        "tag" => !only_lists(args, "qi", "lnv"),
        "config" => !only_reads_config(args),
        // only files: after `--`, or the whole folder
        "checkout" => {
            let at = args.iter().position(|a| a == "--").unwrap_or(args.len());
            let files = at + 1 < args.len() || *args == ["."];
            !files || args[..at].iter().any(|a| matches!(a.as_str(), "-b" | "-B" | "-t" | "--track" | "-d" | "--detach" | "--orphan"))
        }
        _ => false,
    }
}

/// The answer for one hook input (the JSON Claude Code or Codex sends), if it must be denied.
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
        (calls(cmd).iter().any(changes_shared), WHY_SEVERAL)
    } else {
        (runs_commit_or_push(cmd), WHY)
    };
    held.then(|| {
        serde_json::json!({ "hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": why } })
        .to_string()
    })
}

/// `nova.exe --team-guard`: Some(exit code) when this is the guard's run, else None.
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

    /// What Codex 0.180.0 sends before a shell command on Windows, in a window that works without asking.
    fn codex_input(command: &str) -> String {
        serde_json::json!({
            "session_id": "019b0000-0000-7000-8000-000000000000", "turn_id": "1", "transcript_path": null,
            "workspace_roots": ["C:\\Code\\app"], "cwd": "C:\\Code\\app", "hook_event_name": "PreToolUse",
            "model": "gpt-6.2-sol", "permission_mode": "bypassPermissions", "tool_name": "Bash",
            "tool_input": { "command": command }, "tool_use_id": "call_1"
        })
        .to_string()
    }

    #[test]
    fn a_teams_codex_is_held_too() {
        let held = |role: &str, command: &str| verdict(role, &codex_input(command)).is_some();
        let commits = ["git commit -m 'x'", "git push", r#"Set-Location "C:\My Work\app"; if ($?) { git commit -am "x" }"#, r#"& "C:/Program Files/Git/cmd/git.exe" push origin main"#];
        let shared = ["git stash", "git branch x", "git tag x", "git worktree add ../x", "$env:A = '1'; git tag x"];
        let harmless = ["git status", "npm test", "Get-Content a.md | Select-Object -First 5"];
        for r in SEVERAL {
            for c in commits.iter().chain(&shared) {
                assert!(held(r, c), "{r}: {c}");
            }
        }
        // the team of three is held back from a commit and a push only
        for r in ["builder", "reviewer"] {
            assert!(commits.iter().all(|c| held(r, c)) && !shared.iter().any(|c| held(r, c)), "{r}");
        }
        for r in ["maker", "checker", "joiner", "builder", "reviewer"] {
            assert!(!harmless.iter().any(|c| held(r, c)), "{r}");
        }
        // the user's own Codex window has no role, and an orchestrator is not held
        for r in ["", "manager", "lead"] {
            assert!(!commits.iter().chain(&shared).any(|c| held(r, c)), "{r}");
        }
    }

    #[test]
    fn codex_gets_a_refusal_it_takes() {
        // Codex drops an answer with a field it does not know, and a refusal without a reason
        for (role, why) in [("builder", WHY), ("maker", WHY_SEVERAL)] {
            let answer: serde_json::Value = serde_json::from_str(&verdict(role, &codex_input("git push")).unwrap()).unwrap();
            assert_eq!(answer, serde_json::json!({ "hookSpecificOutput": {
                "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": why } }));
            assert!(!why.trim().is_empty());
        }
    }

    #[test]
    fn other_tools_and_bad_input_pass() {
        assert!(verdict("builder", r#"{"tool_name":"Edit","tool_input":{"command":"git push"}}"#).is_none());
        assert!(verdict("builder", "not json").is_none());
        assert!(verdict("builder", r#"{"tool_name":"Bash","tool_input":{}}"#).is_none());
    }

    fn held_in(tool: &str, role: &str, command: &str) -> bool {
        verdict(role, &serde_json::json!({ "tool_name": tool, "tool_input": { "command": command } }).to_string()).is_some()
    }

    #[test]
    fn a_variable_or_a_command_as_a_value_hides_no_push() {
        let mut wrong = Vec::new();
        for c in [
            "git -C ${WT} push",
            "git --git-dir=${G} push",
            "git --git-dir ${G} push",
            "git -C ${env:WT} commit -m x",
            r#"git -C "${WT}/a b" push"#,
            "git -C $(git rev-parse --show-toplevel) push",
            r#"git -C "$(git rev-parse --show-toplevel)" push"#,
            "git -C `pwd` push",
            "git -C (Get-Location) push",
            "git -C (Join-Path $a 'b c') push",
            "git -c user.name=$(whoami) commit -m x",
            "git -C {} push",
            "ls | xargs -I{} git -C {} push",
            "git $OPTS push",
            r#"git -C "C:\work\" commit -m "x""#,
            "git --attr-source HEAD push",
            "git -c alias.p=push p",
            "git -c alias.p='!git push' p",
            "git -c Alias.p=push p",
            "git --config-env=alias.p=P p",
            "$(which git) push",
            r#""$(command -v git)" push"#,
            "& (Get-Command git).Source push",
            "Start-Process git -ArgumentList 'push','origin'",
            "Start-Process -FilePath git -ArgumentList \"push origin\" -Wait",
            "Start-Process git -ArgumentList @('-C', 'x', 'commit')",
            "Start-Process git push",
            "git log # it's\ngit push",
            "echo \"it's\"; git push",
            "bash <<< 'git push'",
            "git submodule foreach 'git push'",
            r#"grep "$(git push)" a"#,
            "grep x a && git push",
            "git log --oneline; git push",
        ] {
            for t in ["Bash", "PowerShell"] {
                for r in ["builder", "reviewer", "maker", "checker", "joiner"] {
                    if !held_in(t, r, c) {
                        wrong.push(format!("{t} {r}: {c}"));
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn a_text_or_a_quote_before_it_hides_no_commit() {
        let notes = |end: &str| format!("cat >> notes.md <<'EOF'\ngit log shows what's new\nEOF\n{end}");
        let grep = |end: &str| format!("cat > notes.md <<EOF\ngrep doesn't find it\nEOF\n{end}");
        let here = |end: &str| format!("Select-String -Pattern @'\ndoesn't\n'@ a.md; {end}");
        let ends = ["git add notes.md && git commit -m 'notes'", "git push", "git push origin 'a b'", "git commit -F 'msg.txt'", "git commit -m \"it's\""];
        let mut l: Vec<String> = ends.iter().flat_map(|e| [notes(e), grep(e), here(e)]).collect();
        l.extend(
            [
                r"rg -n $'\'' src || git commit -am x",
                r"git log --format=$'%h it\'s %s' -1; git push",
                r"git log --format=$'%h it\'s %s' -1; git push origin 'x'",
                r"git $'push'",
                // the text of two, one with tabs, one in a substitution, and one that a shell runs
                "cat <<A <<'B'\nwhat's\nA\nisn't it\nB\ngit push 'x'",
                "cat <<-EOF\n\tgit log what's new\n\tEOF\ngit push 'x'",
                "cat <<\\EOF > a\ngrep doesn't\nEOF\ngit push 'x'",
                "cat << \"END OF\" > a\ngrep doesn't\nEND OF\ngit push 'x'",
                "x=$(cat <<'EOF'\ngrep doesn't\nEOF\n); git push 'x'",
                "cat <<EOF | grep x && git push 'x'\ngrep doesn't\nEOF",
                "bash <<EOF\ngit push\nEOF",
                "cat <<EOF\ngrep $(git push)\nEOF",
                // Bash also ends it at the end word before the `)` of its `$(...)`
                "x=$(cat <<EOF\ngrep doesn't\nEOF)\ngit push 'x'",
                "git log \"$(cat <<-'EOF'\n\tgrep doesn't\n\tEOF)\"; git push 'x'",
                // but only there, not in a plain `(...)`
                "(cat <<EOF\nEOF) grep doesn't\nEOF\n) && git push 'x'",
                "cat <<EOF\nEOF) grep doesn't\nEOF\ngit push 'x'",
                // no text at all: a shift, and an end word that never comes
                "echo $((1<<2))\ngit push",
                "cat << ; git push",
                "cat << > a; git push",
                "cat <<EOF\ngrep doesn't\ngit push",
                // a quote that never closes
                "grep it's a\ngit push",
                "git log \"x\ngit push",
                "rg 'x src; git commit -m y",
                "<# grep doesn't #> git push 'x'",
                "<#\ngrep doesn't\n#>\ngit commit -m 'x'",
                "git <# it's #> push 'x'",
                "ls; <# never closed, grep doesn't\ngit push 'x'",
                "Set-Content a @'\ndon't\n'@\ngit commit -m 'x'",
                "Select-String @\"\nsay \"hi\n\"@ a; git push \"x\"",
            ]
            .map(String::from),
        );
        let mut wrong = Vec::new();
        for c in &l {
            for r in ["builder", "reviewer", "maker", "checker", "joiner"] {
                // here-strings are PowerShell's, the rest is Bash's
                if !held_in(if ["@'", "@\"", "<#"].iter().any(|p| c.contains(p)) { "PowerShell" } else { "Bash" }, r, c) {
                    wrong.push(format!("{r}: {c:?}"));
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
        for r in SEVERAL {
            assert!(held(r, &notes("git stash")) && held(r, &grep("git branch 'x'")) && held(r, r"rg $'\'' a; git tag 'v1'"), "{r}");
        }
    }

    #[test]
    fn a_text_for_a_file_is_no_reason_to_refuse() {
        for c in [
            "cat >> notes.md <<'EOF'\ngit log shows what's new\nEOF\ngit status",
            "cat > a.md <<EOF\nit's (not) \"done\nEOF\nnpm test && git diff",
            "cat <<A <<B\nwhat's\nA\nisn't\nB\ngit branch",
            r"rg -n $'\'' src || git stash list",
            "git log --format=$'%h\\t%s' -3",
            "gh pr checkout --help",
            "gh pr checkout -h",
            "gh pr checkout 12 --help",
            "gh release create --help",
        ] {
            for r in SEVERAL {
                assert!(!held(r, c), "{r}: {c}");
            }
        }
        for c in ["<# it's (a) \"note #> git status", "<#\nwhat's here\n#>\ngit branch", "git branch <# it's #>"] {
            assert!(!held_in("PowerShell", "maker", c), "{c}");
        }
        // here --help is the title
        assert!(held("maker", "gh pr create --title --help"));
    }

    #[test]
    fn a_bracket_or_an_arrow_in_an_argument_ends_nothing() {
        let mut wrong = Vec::new();
        for c in [
            "git -C ${WT} stash",
            "git branch --format='%(refname)' -D old",
            r#"git branch --format="%(refname)" -D old"#,
            "git branch --format=%(refname) -D old",
            "git tag `date +%s`",
            "git tag $(date +%s)",
            "git tag (Get-Date)",
            "git branch ${NAME}",
            "git config user.name `whoami`",
            "git config user.name $(whoami)",
            "git config user.name (whoami)",
            r#"git config user.email "<a@b>""#,
            "git config user.email '<a@b>'",
            "git branch 2>/dev/null new",
            "git branch >out.txt new",
            "git branch > 'my file' new",
            "git stash -m list",
            "git -c alias.b=branch b new",
            "git sparse-checkout set src",
            "git sparse-checkout init",
            "git sparse-checkout disable",
            "git submodule init",
            "git submodule update --init",
            "git submodule update --init --recursive",
            "git submodule sync",
            "git submodule deinit -f x",
            "git lfs install",
            "git lfs install --local",
            "git lfs push origin main",
            "git send-pack origin main",
            "git --attr-source HEAD stash",
            "gh pr checkout 12",
            "gh pr co 12",
            "gh -R o/r pr checkout 12",
            "gh.exe pr merge 12",
            "$(which git) stash",
            "Start-Process git -ArgumentList 'stash'",
            "Start-Process git -ArgumentList 'branch','new' -NoNewWindow",
            "git grep x; git stash",
            "grep x a | xargs git stash",
            "if grep -q x a; then git stash; fi",
        ] {
            for t in ["Bash", "PowerShell"] {
                for r in SEVERAL {
                    if !held_in(t, r, c) {
                        wrong.push(format!("{t} {r}: {c}"));
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn words_to_look_for_and_help_are_no_commands() {
        let mut wrong = Vec::new();
        for c in [
            r#"grep -rn "git stash" src"#,
            r#"grep -n "git config user" README.md"#,
            "grep -rn 'git push' docs | head",
            "rg 'git commit' src",
            r#"Select-String -Path README.md -Pattern "git branch x""#,
            r#"Get-Content a.md | Select-String "git stash""#,
            "if grep -q 'git stash' a; then echo yes; fi",
            "git grep -n 'git stash'",
            r#"git log --grep "git stash""#,
            r#"git log -S"git push" --oneline"#,
            "git stash --help",
            "git stash -h",
            "git branch --help",
            "git help stash",
            "git config --show-names --get-regexp x",
            "git notes --ref x list",
            "git notes --ref=x show",
            "git checkout HEAD@{1} -- a.ts",
            "git stash show 'stash@{0}'",
            "git diff HEAD@{1}",
            "git sparse-checkout list",
            "git submodule",
            "git submodule status",
            "git submodule update",
            "git lfs ls-files",
            "gh pr view 12",
            "gh pr diff 12",
            "gh pr list",
            "git log --format='<%an> (%h)'",
            "git -C ${WT} status",
            "git -C $(git rev-parse --show-toplevel) log",
            "git branch --list $(cat x)",
            "Start-Process git -ArgumentList 'status'",
            "$(which git) status",
            "git branch 2>&1 | Out-String",
            "git branch &> x",
        ] {
            for t in ["Bash", "PowerShell"] {
                for r in SEVERAL {
                    if held_in(t, r, c) {
                        wrong.push(format!("{t} {r}: {c}"));
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn a_strange_command_ends_the_guard_in_time() {
        for c in ["<#", "$(<<a\n", "<<a\n", "@'\n", "$'", "<<a b\na\n", "(", "{", "$(", "${", "\"$(", "'", "`", "\"", "\\", "((git push", "\"$(\"'"] {
            for t in ["Bash", "PowerShell"] {
                let t0 = std::time::Instant::now();
                held_in(t, "maker", &c.repeat(60_000 / c.len()));
                assert!(t0.elapsed().as_secs() < 5, "{c}");
            }
        }
    }
}
