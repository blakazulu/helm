//! Puts a backup back on this PC: `restore_plan` says what would change, `restore` changes it at the user's click.
//!
//! - From the newest commit of the connected repository. From the one on this PC when none is connected, when GitHub
//!   does not answer, or when it is newer (an upload that is still to come).
//! - Nothing in a commit is trusted: only names on the allow list, only plain files, never through a link or into a
//!   short name (`files::target`), and skills only from a GitHub repository, started without a shell string.
//! - Everything is read and parsed before the first write, and what is replaced is copied to `backups\restore-<time>`
//!   in Nova's data folder before that. `restore` makes the plan again and does nothing when its id is another one.
//! - `settings.json` is merged. MCP servers go into `.claude.json` as text, so all else in it stays byte for byte; a
//!   server that is there stays as it is. Everything else is replaced, and files that are only here stay.
//! - Then Nova's own hooks run this Nova, the backup is this PC's, and installed skills are fetched again.
//!
//! What is in the files goes to the page only. The log gets counts, times and states.

use std::{collections::HashSet, io::Write as _};

use serde::{
    Deserializer,
    de::{IgnoredAny, MapAccess, Visitor},
};
use serde_json::{Map, json, value::RawValue};

use super::{runs::canonical, *};
use crate::{agents, codexhooks, replace::write_atomic_if};

const SETTINGS: &str = ".claude/settings.json";
const CODEX_HOOKS: &str = ".codex/hooks.json";
/// Its name among the copies.
const CLAUDE_JSON: &str = ".claude.json";
/// Where the files of a commit are for a moment, in Nova's data folder.
pub(super) const OUT: &str = "agent-backup-out";
/// The page gets no text of a bigger file, and not more than `TEXT_ALL` in all.
const TEXT_MAX: usize = 256 * 1024;
const TEXT_ALL: usize = 16 * 1024 * 1024;
/// More is no agent setup: one file under ten thousand names is a small download and fills the disk.
const FILES_MOST: usize = 20_000;
const BYTES_MOST: u64 = 300 * 1024 * 1024;
const CALLS_MOST: usize = 100;
const NPX_MS: u64 = 5 * 60_000;

/// `restore` answers this when the backup or a file here is not what the plan showed.
const CHANGED: &str = "ECHANGED";
const NOTHING: &str = "There is no backup to restore yet.";
const NOT_READ: &str = "Nova could not read the backup. Nothing was changed.";
const NOT_COPIED: &str = "Nova could not copy the files it would replace. Nothing was changed.";
const TOO_MUCH: &str = "This backup is too big to restore: it has over 300 MB or 20,000 files. Nothing was changed.";
const NOT_SAVED: &str = "Not everything could be restored. The backup keeps its copies of those files until you restore again or change them.";
const NOT_ALL: &str = "Not everything could be restored, so this backup still belongs to the other PC. Close Claude and Codex and restore again, or use this PC from now on.";

/// What a restore would do.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    /// Goes back with the click.
    pub id: String,
    /// New and changed files. `.claude/mcp-servers.json` stands for the MCP servers in `.claude.json`.
    pub files: Vec<Item>,
    pub skills: Vec<SkillSource>,
    /// Files of the backup that are not restored, those in `skipped` too.
    pub refused: usize,
    /// The ones of them that cannot be written here: not readable now, a link, or something else in their place.
    pub skipped: Vec<String>,
    /// The MCP servers cannot be added: `.claude.json` cannot be read, or is not as Claude Code writes it.
    pub mcp_skipped: bool,
    /// Installed skills that cannot come back: not from a GitHub repository, with an odd name, or past a hundred calls.
    pub skills_refused: usize,
    /// From GitHub; else from the copy on this PC.
    pub from_github: bool,
    /// Files of parts that are turned off: they are not restored.
    pub off: usize,
    /// Installed skills that are not fetched again, as a skill of that name is already here or comes with the files:
    /// `npx skills` would delete it.
    pub skills_here: Vec<String>,
    /// Installed skills that are not fetched as neither Claude nor Codex has a folder on this PC.
    pub skills_no_agent: usize,
    /// It comes from GitHub and is another PC's, or the scripts': it belongs to this PC afterwards, and the other PC
    /// stops uploading.
    pub takes_over: bool,
}

/// Why `before` and `after` are empty.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Hidden {
    NotText,
    TooBig,
    /// The texts of the other files are all the page can take.
    NoRoom,
}

/// What changes in `settings.json`, also when its text is hidden.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsChange {
    /// The keys at the top that are new or get another value.
    pub keys: Vec<String>,
}

/// Something in a file that runs a program here, or asks an address, and is not on this PC like that.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Command {
    /// What it belongs to: `Stop`, `PreToolUse (Bash)`, `statusLine`, `MCP server x`.
    pub on: String,
    /// What it runs, with its variables and arguments; the whole hook as JSON when it is no command (a prompt).
    pub command: String,
}

/// One file as it is and as it would be.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub rel: String,
    pub part: Part,
    pub new: bool,
    pub before: String,
    pub after: String,
    /// There is no text to show. Not there when there is.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hidden: Option<Hidden>,
    /// Only for `settings.json`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings: Option<SettingsChange>,
    /// The commands that come in with this file, also when its text is hidden.
    pub commands: Vec<Command>,
    /// The file should say what runs, and Nova cannot read it.
    pub commands_unread: bool,
}

/// One call of `npx`. A source with very many skills has more than one.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSource {
    /// `owner/name` on GitHub.
    pub source: String,
    pub names: Vec<String>,
    /// What `npx` gets.
    pub args: Vec<String>,
}

/// What a restore did.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    pub written: usize,
    /// Sources whose skills could not be installed.
    pub skills_failed: Vec<String>,
    /// The folder with what was replaced. Empty when nothing was.
    pub copies: String,
    /// Files that could not be written, or that changed in that moment. They are as they were.
    pub failed: Vec<String>,
    pub mcp_skipped: bool,
    /// Nova's own hooks could not be put right: Settings can install them.
    pub hooks_failed: bool,
    /// Why the backup is still not this PC's, for the page to show.
    pub not_owned: Option<String>,
    /// Why this PC's own backup was not saved right after, for the page to show.
    pub not_saved: Option<String>,
    /// Skills that were left alone after all: one of that name came here since the plan.
    pub skills_kept: Vec<String>,
}

/// The commit to restore, and what is needed to take its repository over when it is GitHub's.
struct Source {
    commit: String,
    github: Option<Github>,
}

struct Github {
    info: OnGithub,
    branch: String,
    /// The backup is this PC's already.
    ours: bool,
}

/// A file to write. `before` is what is there now.
struct Write {
    rel: String,
    before: Option<Vec<u8>>,
    after: Vec<u8>,
}

/// The MCP servers of a backup, projects with `/` in their folders as Claude Code writes them.
struct Servers {
    user: Map<String, Value>,
    projects: Vec<(String, Map<String, Value>)>,
}

/// What a commit has for this PC.
struct Taken {
    /// Names in the backup with what they hold.
    files: Vec<(String, Vec<u8>)>,
    refused: usize,
    off: usize,
}

/// What `npx skills` would find where it puts a skill.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Skill {
    Installed,
    /// Something of that name, which it would delete.
    InTheWay,
    Free,
}

struct Calls {
    calls: Vec<SkillSource>,
    refused: usize,
    here: Vec<String>,
    /// How many would be fetched if there was an agent for them.
    no_agent: usize,
}

struct Prepared {
    source: Source,
    plan: Plan,
    writes: Vec<Write>,
    /// Some of them are not in `.claude.json` yet.
    servers: Option<Servers>,
    /// The ones in `skipped` that are ordinary files and cannot be read now.
    locked: Vec<String>,
}

/// What the page asks for.
impl Backup {
    /// What a restore would change. Changes nothing but Nova's own copy of the repository.
    pub fn restore_plan(&self) -> Result<Plan, String> {
        let (_memory, _lock) = self.wait()?;
        Ok(self.prepare(&self.update(|_| {})?)?.plan)
    }

    /// Restores what the plan with this id showed. An error means that nothing was changed.
    pub fn restore(&self, id: &str) -> Result<Done, String> {
        let started = Instant::now();
        let (mut memory, _lock) = self.wait()?;
        let state = self.update(|_| {})?;
        let Prepared { source, plan, writes, servers, locked } = self.prepare(&state)?;
        if plan.id != id {
            return Err(CHANGED.into());
        }
        let copies = self.copies();
        for w in &writes {
            if let Some(before) = &w.before {
                self.copy(&copies, &w.rel, before).map_err(|_| NOT_COPIED)?;
            }
        }
        if servers.is_some()
            && let Some(raw) = files::read_claude_json(&self.roots).map_err(|()| NOT_COPIED)?
        {
            self.copy(&copies, CLAUDE_JSON, &raw).map_err(|_| NOT_COPIED)?;
        }

        let mut done = Done {
            written: 0,
            skills_failed: Vec::new(),
            copies: String::new(),
            failed: Vec::new(),
            mcp_skipped: plan.mcp_skipped,
            hooks_failed: false,
            not_owned: None,
            not_saved: None,
            skills_kept: Vec::new(),
        };
        for w in &writes {
            match self.write(w) {
                Ok(true) => {
                    done.written += 1;
                    done.hooks_failed |= self.hooks(w).is_err();
                }
                _ => done.failed.push(w.rel.clone()),
            }
        }
        if let Some(servers) = &servers {
            match self.write_servers(servers, &copies) {
                Ok(wrote) => done.written += usize::from(wrote),
                Err(()) => done.mcp_skipped = true,
            }
        }
        if copies.is_dir() {
            done.copies = copies.to_string_lossy().into_owned();
        }

        // What is still the old one here would go over the one in the backup, at once or when it can be read again.
        let whole = done.failed.is_empty() && !done.mcp_skipped && locked.is_empty();
        let foreign = source.github.as_ref().is_some_and(|g| !g.ours);
        if foreign && !whole {
            done.not_owned = Some(NOT_ALL.into());
        } else if !whole {
            let servers = done.mcp_skipped.then(|| files::MCP_REL.to_string());
            let rels = done.failed.iter().cloned().chain(locked).chain(servers).collect();
            done.not_saved = Some(self.hold(&state, rels, source.github.is_some()).map_or_else(|why| why, |()| NOT_SAVED.into()));
        } else if let Err(why) = self.owns(&mut memory, &state, source) {
            done.not_owned = foreign.then_some(why);
        }

        self.install(&plan.skills, &mut done);
        tracing::info!(
            area = "backup",
            written = done.written,
            failed = done.failed.len(),
            refused = plan.refused,
            mcp_skipped = done.mcp_skipped,
            hooks_failed = done.hooks_failed,
            skill_calls = plan.skills.len(),
            skills_failed = done.skills_failed.len(),
            owned = done.not_owned.is_none(),
            saved = done.not_saved.is_none(),
            off = plan.off,
            skills_here = plan.skills_here.len() + done.skills_kept.len(),
            ms = started.elapsed().as_millis() as u64,
            "agent setup restored"
        );
        Ok(done)
    }
}

/// Reading.
impl Backup {
    fn source(&self, state: &State) -> Result<Source, String> {
        let here = || -> Result<Source, String> {
            let head = self.repo().and_then(|r| r.head()).map_err(|f| if f == Fail::NoGit { says(f.into()) } else { NOT_READ.into() })?;
            Ok(Source { commit: head.ok_or(NOTHING)?, github: None })
        };
        let Some(name) = state.repo.as_deref().filter(|_| self.may_upload) else { return here() };
        let asked = self.ask(name).and_then(|info| self.theirs(&info).map(|theirs| (info, theirs)));
        let (info, (branch, theirs)) = match asked {
            Ok(said) => said,
            // of another PC's backup there is no copy here
            Err(t) if state.decide.is_some() => return Err(says(t)),
            Err(t) => return here().map_err(|_| says(t)),
        };
        match theirs {
            None | Some((_, Holds::Nothing)) if state.decide.is_none() => here(),
            None | Some((_, Holds::Nothing)) => Err("There is no backup in this repo any more. Connect GitHub again.".into()),
            Some((commit, holds)) => {
                if state.decide.is_none() {
                    let newer = || -> Result<Option<String>, Fail> {
                        let repo = self.repo()?;
                        let Some(head) = repo.head()? else { return Ok(None) };
                        Ok(repo.is_ancestor(&commit, &head)?.then_some(head))
                    };
                    if let Some(commit) = newer().map_err(|_| NOT_READ)? {
                        return Ok(Source { commit, github: None });
                    }
                }
                Ok(Source { commit, github: Some(Github { info, branch, ours: holds == Holds::Pc(state.pc.clone()) }) })
            }
        }
    }

    /// The files of a commit that may be restored.
    fn take_out(&self, commit: &str, off: &[Part]) -> Result<Taken, String> {
        let no = |f: Fail| if f == Fail::NoGit { says(f.into()) } else { NOT_READ.into() };
        let repo = self.repo().map_err(no)?;
        let all = repo.contents(commit).map_err(no)?;
        let count = all.len();
        let is_good = |rel: &str, size: Option<u64>| {
            files::part_of(rel).is_some()
                && size.is_some_and(|s| s <= files::MAX)
                // Git could not find or make these, and then not the others either
                && !rel.contains('\u{fffd}')
                && rel.split('/').all(|n| n.encode_utf16().count() < 256)
        };
        // for Windows two names in another case are one
        let mut names = HashSet::new();
        let mut good: Vec<(String, Option<u64>)> =
            all.into_iter().filter(|(rel, size)| is_good(rel, *size) && names.insert(rel.to_lowercase())).collect();
        good.retain(|(rel, _)| {
            let low = rel.to_lowercase();
            !low.match_indices('/').any(|(i, _)| names.contains(&low[..i]))
        });
        let refused = count - good.len();
        let count = good.len();
        good.retain(|(rel, _)| files::part_of(rel).is_some_and(|p| !off.contains(&p)));
        // before any of them is on the disk
        if good.len() > FILES_MOST || good.iter().filter_map(|(_, size)| *size).sum::<u64>() > BYTES_MOST {
            return Err(TOO_MUCH.into());
        }
        let off = count - good.len();
        let rels: Vec<String> = good.into_iter().map(|(rel, _)| rel).collect();
        let bytes = repo.read_out(commit, &rels, &self.data.join(OUT)).map_err(no)?;
        Ok(Taken { files: rels.into_iter().zip(bytes).collect(), refused, off })
    }

    /// A file on this PC, `None` when it is not there. An error when it must not be written.
    fn now(&self, rel: &str) -> Result<Option<Vec<u8>>, ()> {
        let at = files::target(&self.roots, rel)?;
        match files::live(&self.roots, rel) {
            None => Ok(None),
            Some(Clean::Out(Why::Unreadable)) => Err(()),
            Some(_) => fs::read(at).map(Some).map_err(drop),
        }
    }

    /// Reads and parses everything. Writes nothing.
    fn prepare(&self, state: &State) -> Result<Prepared, String> {
        let home = &self.roots.home;
        if !home.is_dir() {
            return Err("Nova could not find your user folder.".into());
        }
        let source = self.source(state)?;
        let Taken { files: saved, refused, off } = self.take_out(&source.commit, &state.off)?;
        let mut plan = Plan {
            id: String::new(),
            files: Vec::new(),
            skills: Vec::new(),
            refused,
            skipped: Vec::new(),
            mcp_skipped: false,
            skills_refused: 0,
            from_github: source.github.is_some(),
            off,
            skills_here: Vec::new(),
            skills_no_agent: 0,
            takes_over: source.github.as_ref().is_some_and(|g| !g.ours),
        };
        let (mut writes, mut servers, mut locked) = (Vec::new(), None, Vec::new());
        let (mut mcp, mut change) = (None, None);
        let mut id = Sha256::new();
        // each with its length: two lists are never the same text
        let mut note = |b: &[u8]| {
            id.update((b.len() as u64).to_le_bytes());
            id.update(b);
        };
        note(source.commit.as_bytes());
        // skills that come with the files: `npx skills` would delete them again
        let own: HashSet<String> = saved.iter().filter_map(|(rel, _)| skill_of(rel)).collect();
        let mut parts_off: Vec<String> = state.off.iter().map(|p| format!("{p:?}")).collect();
        parts_off.sort();
        note(parts_off.join(" ").as_bytes());
        for (rel, raw) in saved {
            let after = files::restored(&rel, raw.clone(), home);
            if rel == files::MCP_REL {
                let new = servers_of(&parsed(&after, "mcp-servers.json", "in the backup")?);
                match self.merged_servers(&new) {
                    Ok(None) => {}
                    Ok(Some((before, after))) => {
                        note(rel.as_bytes());
                        note(before.as_deref().unwrap_or_default().as_bytes());
                        note(after.as_bytes());
                        (servers, mcp) = (Some(new), Some((before, after)));
                    }
                    Err(()) => plan.mcp_skipped = true,
                }
                continue;
            }
            let lock = (rel == files::LOCK_REL).then(|| parsed(&after, "the list of installed skills", "in the backup")).transpose()?;
            if let Some(lock) = &lock {
                let c = skill_calls(lock, &self.agents_here(), &|name| match self.skill(name) {
                    Skill::Free if own.contains(&skill_folder(name)) => Skill::InTheWay,
                    skill => skill,
                });
                (plan.skills, plan.skills_refused, plan.skills_here, plan.skills_no_agent) = (c.calls, c.refused, c.here, c.no_agent);
            }
            let settings = (rel == SETTINGS).then(|| parsed(&after, "settings.json", "in the backup")).transpose()?;
            let Ok(before) = self.now(&rel) else {
                if files::target(&self.roots, &rel).is_ok() {
                    locked.push(rel.clone());
                }
                plan.skipped.push(rel);
                continue;
            };
            let (same, after) = match (&before, &lock, settings) {
                (Some(here), Some(lock), _) => (covers(here, lock) || *here == after, after),
                (_, _, Some(saved)) => {
                    let here = before.as_deref().map_or(Ok(json!({})), |b| parsed(b, "settings.json", "on this PC"))?;
                    let merged = merged_settings(&here, &saved);
                    change = Some(settings_change(&here, &merged));
                    let text = serde_json::to_string_pretty(&merged).map_err(|_| NOT_READ)? + "\n";
                    (before.is_some() && merged == here, text.into_bytes())
                }
                (Some(here), ..) => (*here == after || files::saved(&rel, here.clone(), home) == raw, after),
                (None, ..) => (false, after),
            };
            if same {
                continue;
            }
            note(rel.as_bytes());
            note(&[before.is_some().into()]);
            note(before.as_deref().unwrap_or_default());
            note(&after);
            writes.push(Write { rel, before, after });
        }
        let mut texts: Vec<Text> = writes.iter().map(|w| (w.rel.as_str(), w.before.as_deref(), w.after.as_slice())).collect();
        texts.extend(mcp.as_ref().map(|(before, after)| (files::MCP_REL, before.as_deref().map(str::as_bytes), after.as_bytes())));
        plan.files = items(texts, change);
        plan.refused += plan.skipped.len();
        for list in [plan.skipped.join("/"), plan.skills.iter().map(|s| s.args.join(" ") + "/").collect(), plan.skills_here.join("/")] {
            note(list.as_bytes());
        }
        note(&plan.skills_no_agent.to_le_bytes());
        note(&[plan.mcp_skipped.into(), plan.takes_over.into()]);
        plan.id = hex(&id.finalize());
        Ok(Prepared { source, plan, writes, servers, locked })
    }

    /// The MCP servers of this PC as they are and as they would be, as the text of `MCP_REL`. `None`: all are there. An
    /// error when they cannot be added.
    fn merged_servers(&self, new: &Servers) -> Result<Option<(Option<String>, String)>, ()> {
        let raw = files::read_claude_json(&self.roots)?;
        let Some(text) = with_servers(raw.as_deref(), new)? else { return Ok(None) };
        let before = raw.map_or(Ok(None), |raw| files::servers_in(&raw))?;
        Ok(Some((before, files::servers_in(text.as_bytes())?.ok_or(())?)))
    }

    /// The agents that skills are installed for, by the names `npx skills` has for them.
    fn agents_here(&self) -> Vec<&'static str> {
        [("claude-code", &self.roots.claude), ("codex", &self.roots.codex)].into_iter().filter(|(_, at)| at.is_dir()).map(|(name, _)| name).collect()
    }

    /// What is there of a skill. Installed is as in the script: its folder, and what Claude Code finds. `npx skills`
    /// deletes what is in its way without a copy, so anything else of that name is the user's: a folder in one of the
    /// places it writes to, or a link that leads somewhere.
    fn skill(&self, name: &str) -> Skill {
        let agents = self.roots.home.join(".agents").join("skills");
        let places = [&agents, &self.roots.claude.join("skills"), &self.roots.codex.join("skills")];
        if agents.join(name).join("SKILL.md").exists() && places[1].join(name).exists() {
            return Skill::Installed;
        }
        let folder = skill_folder(name);
        let is_there = |at: PathBuf| match fs::symlink_metadata(&at) {
            Ok(m) => !m.is_symlink() || at.exists(),
            Err(e) => e.kind() != io::ErrorKind::NotFound,
        };
        let taken = places.iter().any(|p| [name, &folder].iter().any(|n| !n.is_empty() && is_there(p.join(n))));
        if taken { Skill::InTheWay } else { Skill::Free }
    }
}

/// Writing.
impl Backup {
    /// A folder that is not there yet, for what gets replaced now.
    fn copies(&self) -> PathBuf {
        // SAFETY: no arguments; fills and returns a plain struct.
        let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        let (day, time) = (format!("{:04}{:02}{:02}", t.wYear, t.wMonth, t.wDay), format!("{:02}{:02}{:02}", t.wHour, t.wMinute, t.wSecond));
        let first = self.data.join("backups").join(format!("restore-{day}-{time}"));
        let mut at = first.clone();
        for n in 2.. {
            if !at.exists() {
                break;
            }
            at = first.with_file_name(format!("restore-{day}-{time}-{n}"));
        }
        at
    }

    /// False when the file is not what it was any more. The place is checked again: what is there may have changed.
    fn write(&self, w: &Write) -> Result<bool, ()> {
        let at = files::target(&self.roots, &w.rel)?;
        fs::create_dir_all(at.parent().ok_or(())?).map_err(drop)?;
        write_atomic_if(&at, &w.after, || self.is_still(w, &at)).map_err(drop)
    }

    /// Whether a file is what the plan saw, and no folder on the way there is a link by now.
    fn is_still(&self, w: &Write, at: &Path) -> bool {
        if files::target(&self.roots, &w.rel).as_deref() != Ok(at) {
            return false;
        }
        match (fs::read(at), &w.before) {
            (Ok(now), Some(before)) => now == *before,
            (Err(e), None) => e.kind() == io::ErrorKind::NotFound,
            _ => false,
        }
    }

    /// Claude Code may write its file at any moment, so this goes by what is there now. False: nothing to add any more.
    fn write_servers(&self, new: &Servers, copies: &Path) -> Result<bool, ()> {
        let at = files::claude_json(&self.roots);
        fs::create_dir_all(at.parent().ok_or(())?).map_err(drop)?;
        for _ in 0..10 {
            let raw = files::read_claude_json(&self.roots)?;
            let Some(text) = with_servers(raw.as_deref(), new)? else { return Ok(false) };
            if let Some(raw) = &raw {
                self.copy(copies, CLAUDE_JSON, raw).map_err(drop)?;
            }
            let is_same = || files::read_claude_json(&self.roots).is_ok_and(|now| now == raw);
            if write_atomic_if(&at, text.as_bytes(), is_same).map_err(drop)? {
                return Ok(true);
            }
            thread::sleep(Duration::from_millis(50));
        }
        Err(())
    }

    /// A copy of a file that gets replaced. It is on the disk when this comes back.
    fn copy(&self, copies: &Path, rel: &str, raw: &[u8]) -> io::Result<()> {
        let at = rel.split('/').fold(copies.to_path_buf(), |p, name| p.join(name));
        fs::create_dir_all(at.parent().unwrap_or(copies))?;
        let mut f = fs::File::create(at)?;
        f.write_all(raw)?;
        (self.sync)(&f)
    }

    /// Runs the calls, without the skills whose place is taken by now.
    fn install(&self, skills: &[SkillSource], done: &mut Done) {
        for s in skills {
            let is_free = |n: &String| self.skill(n) == Skill::Free;
            let (names, kept): (Vec<String>, Vec<String>) = s.names.iter().cloned().partition(is_free);
            done.skills_kept.extend(kept);
            if names.is_empty() {
                continue;
            }
            // only the names in the middle change
            let (first, last) = (NAMES_AT, NAMES_AT + s.names.len());
            let args = [&s.args[..first], &names, &s.args[last..]].concat();
            // where no project of the user's has a say in what npx starts
            let r = self.runner.run(&self.npx, &args, self.data.to_str(), NPX_MS);
            if r.code != Some(0) && !done.skills_failed.contains(&s.source) {
                done.skills_failed.push(s.source.clone());
            }
        }
    }

    /// Files that this PC's own backup has and that could not be written here: as they are now, they are not saved. The
    /// ones from an earlier restore are done with, unless their part is off and was not restored this time. `github`: the
    /// restore was from there.
    fn hold(&self, state: &State, rels: Vec<String>, github: bool) -> Result<(), String> {
        let there = files::list(&self.roots, &state.off);
        let mut seen = self.seen().map_err(|f| says(f.into()))?;
        seen.held.retain(|rel, _| files::part_of(rel).is_some_and(|p| state.off.contains(&p)));
        for rel in &rels {
            let f = there.files.iter().find(|f| f.rel == *rel);
            seen.held.insert(rel.clone(), self.held_as(rel, f, is_shut(&there.unreadable, rel), github));
        }
        self.keep(SEEN, &seen).map_err(|_| DATA)?;
        // the page shows them at once, not only after the next look
        self.update(|s| {
            s.left_out.retain(|l| !rels.contains(&l.rel) && l.why != Why::NotRestored);
            s.left_out.extend(seen.held.keys().map(|rel| self.left(rel, Why::NotRestored)));
            s.left_out.sort_by(|a, b| a.rel.cmp(&b.rel));
        })
        .map(drop)
    }

    /// Nova's hooks in a file that was just written: they run this Nova, and stay when only the file from before had them.
    fn hooks(&self, w: &Write) -> Result<(), String> {
        let Some(exe) = self.exe.as_deref().filter(|_| [SETTINGS, CODEX_HOOKS].contains(&w.rel.as_str())) else { return Ok(()) };
        let has = |raw: &[u8]| {
            let v: Value = serde_json::from_slice(raw).unwrap_or_default();
            v["hooks"].as_object().is_some_and(|h| h.keys().any(|event| !agents::ours_for(&v, event).is_empty()))
        };
        if !has(&w.after) && !w.before.as_deref().is_some_and(has) {
            return Ok(());
        }
        let at = files::target(&self.roots, &w.rel).map_err(|()| DATA)?;
        let backups = self.data.join("backups");
        if w.rel == SETTINGS {
            agents::install(&at, exe, &backups).map(drop)
        } else {
            codexhooks::install(&at, exe, &backups)
        }
    }

    /// Saves what is here now, and goes on with the repository it came from.
    fn owns(&self, memory: &mut Memory, state: &State, source: Source) -> Result<(), String> {
        self.hold(state, Vec::new(), false)?;
        let Some(Github { info, branch, ours }) = source.github else { return self.work(memory, 2, false) };
        if ours {
            return self.own(memory, info, branch);
        }
        // What this PC saved before the restore must not go over what was restored: all of it is read and saved again.
        let mut seen = self.seen().map_err(|f| says(f.into()))?;
        seen.files.clear();
        seen.held.clear();
        self.keep(SEEN, &seen).map_err(|_| DATA)?;
        self.first(state, Some(&source.commit), &info.name)?;
        self.own(memory, info, branch)
    }
}

/// A name with what is there and what would be.
type Text<'a> = (&'a str, Option<&'a [u8]>, &'a [u8]);

/// What the page shows. The room for text goes to what runs something or says how the agents work first, small files
/// before big ones: a backup cannot hide a hook behind many other files.
fn items(mut texts: Vec<Text>, mut settings: Option<SettingsChange>) -> Vec<Item> {
    let size = |t: &Text| t.1.map_or(0, <[u8]>::len) + t.2.len();
    let turn = |rel: &str| match files::part_of(rel) {
        _ if [SETTINGS, files::MCP_REL, CODEX_HOOKS].contains(&rel) => 0,
        Some(Part::ClaudeRules) => 0,
        Some(Part::CodexRules) if !rel.starts_with(".codex/rules/") => 0,
        Some(Part::CodexRules | Part::ClaudeHooks) => 1,
        _ => 2,
    };
    texts.sort_by_key(|t| (turn(t.0), size(t)));
    let mut room = TEXT_ALL;
    let mut all: Vec<Item> = Vec::new();
    for t in texts {
        let (rel, before, after) = t;
        let Some(part) = files::part_of(rel) else { continue };
        let is_text = |raw: &[u8]| !raw.contains(&0) && std::str::from_utf8(raw).is_ok();
        let hidden = if !is_text(before.unwrap_or_default()) || !is_text(after) {
            Some(Hidden::NotText)
        } else if before.is_some_and(|b| b.len() > TEXT_MAX) || after.len() > TEXT_MAX {
            Some(Hidden::TooBig)
        } else if size(&t) > room {
            Some(Hidden::NoRoom)
        } else {
            room -= size(&t);
            None
        };
        let text = |raw: Option<&[u8]>| raw.filter(|_| hidden.is_none()).map(|r| String::from_utf8_lossy(r).into_owned()).unwrap_or_default();
        let (commands, commands_unread) = runs::added(rel, before, after).map_or((Vec::new(), true), |c| (c, false));
        all.push(Item {
            rel: rel.into(),
            part,
            new: before.is_none(),
            before: text(before),
            after: text(Some(after)),
            hidden,
            settings: if rel == SETTINGS { settings.take() } else { None },
            commands,
            commands_unread,
        });
    }
    all.sort_by(|a, b| a.rel.cmp(&b.rel));
    all
}

/// A JSON object. An empty file is an empty one.
fn parsed(raw: &[u8], what: &str, place: &str) -> Result<Value, String> {
    let raw = raw.strip_prefix(b"\xef\xbb\xbf").unwrap_or(raw);
    if raw.trim_ascii().is_empty() {
        return Ok(json!({}));
    }
    let v = serde_json::from_slice(raw).ok().filter(Value::is_object);
    v.ok_or_else(|| format!("Nova cannot read {what} {place}: it is not valid JSON. Nothing was changed."))
}

/// As the script's `mergeSettings`: the backup's value wins, variables are merged by name, and hooks are added to those
/// that are here. A value that cannot be merged (`"hooks": null`) takes nothing away.
fn merged_settings(here: &Value, saved: &Value) -> Value {
    let mut out = here.as_object().cloned().unwrap_or_default();
    for (key, new) in saved.as_object().into_iter().flatten() {
        if !["env", "hooks"].contains(&key.as_str()) {
            out.insert(key.clone(), new.clone());
            continue;
        }
        let Value::Object(new) = new else { continue };
        let old = out.entry(key.clone()).or_insert_with(|| json!({}));
        if !old.is_object() {
            *old = json!({});
        }
        let Value::Object(old) = old else { continue };
        if key == "env" {
            old.extend(new.clone());
            continue;
        }
        for (event, groups) in new {
            let Some(groups) = groups.as_array().filter(|g| !g.is_empty()) else { continue };
            if let Value::Array(old) = old.entry(event.clone()).or_insert_with(|| json!([])) {
                add_groups(old, groups);
            }
        }
    }
    out.into()
}

/// Two groups with the same matcher and commands (with their arguments) are one. A hook without a command (a prompt, an address) can only be
/// told from another one by all of it.
fn group_key(g: &Value) -> String {
    let hooks = g["hooks"].as_array().map(Vec::as_slice).unwrap_or_default();
    let commands: Option<Vec<_>> = hooks.iter().map(|h| h["command"].as_str().map(|c| (c, &h["args"]))).collect();
    match commands {
        Some(commands) if !commands.is_empty() => json!([g["matcher"], commands]).to_string(),
        _ => canonical(g),
    }
}

/// Adds the groups that are not there. None that is there goes.
fn add_groups(old: &mut Vec<Value>, new: &[Value]) {
    let mut there: HashSet<String> = old.iter().map(group_key).collect();
    old.extend(new.iter().filter(|g| there.insert(group_key(g))).cloned());
}

fn settings_change(here: &Value, merged: &Value) -> SettingsChange {
    let all = |v: &Value| v.as_object().cloned().unwrap_or_default();
    let keys = all(merged).into_iter().filter(|(key, v)| here.get(key) != Some(v)).map(|(key, _)| key).collect();
    SettingsChange { keys }
}

/// Whether the list on this PC has every skill of the backup's, from the same source: then it is only newer.
fn covers(here: &[u8], lock: &Value) -> bool {
    let here: Value = serde_json::from_slice(here).unwrap_or_default();
    let mut skills = lock["skills"].as_object().into_iter().flatten();
    skills.all(|(name, s)| here["skills"].get(name).is_some_and(|h| h["source"] == s["source"]))
}

/// The folder `npx skills` makes of a name: small letters, one dash for many, none at the ends.
fn skill_folder(name: &str) -> String {
    let parts: Vec<&str> = name.split('-').filter(|p| !p.is_empty()).collect();
    parts.join("-").to_lowercase().trim_matches(['.', '-']).to_string()
}

/// The skill a file of a backup belongs to, as `skill_folder` has it.
fn skill_of(rel: &str) -> Option<String> {
    let inside = rel.strip_prefix(".claude/skills/").or_else(|| rel.strip_prefix(".codex/skills/"))?;
    inside.split_once('/').map(|(name, _)| skill_folder(name))
}

/// The program that installs skills, in the version whose arguments and list these are. A newer one runs only once Nova
/// was tried with it.
const SKILLS: &str = "skills@1.12.2";
/// Where the names start in a call: after `-y skills@<version> add <source> -g -y -s`. The agents come after them.
const NAMES_AT: usize = 7;

/// The calls that install the skills of a list again, as the script makes them, and what is left out: npx runs through
/// `cmd.exe`, a name that starts with a dash would be a switch, and `at` says what is in the place of a skill.
///
/// `agents` are always named. The list's own (`lastSelectedAgents`) are never used, and without any the tool takes every
/// agent it finds: it links a skill into the folder of each and deletes what has its name there.
fn skill_calls(lock: &Value, agents: &[&str], at: &dyn Fn(&str) -> Skill) -> Calls {
    let is_name = |s: &str| {
        !s.is_empty() && !s.starts_with('-') && s != "." && s != ".." && s.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
    };
    // `./x` and `../x` are folders
    let is_source = |s: &str| s.split_once('/').is_some_and(|(owner, repo)| is_name(owner) && !owner.starts_with('.') && is_name(repo));
    let mut by_source: Vec<(&str, Vec<&str>)> = Vec::new();
    let (mut refused, mut here, mut no_agent) = (0, Vec::new(), 0);
    for (name, skill) in lock["skills"].as_object().into_iter().flatten() {
        let from_github = skill["sourceType"].as_str().is_none_or(|t| t == "github");
        let Some(source) = skill["source"].as_str().filter(|s| from_github && is_source(s) && is_name(name)) else {
            refused += 1;
            continue;
        };
        match at(name) {
            Skill::Installed => continue,
            Skill::InTheWay => {
                here.push(name.clone());
                continue;
            }
            Skill::Free if agents.is_empty() => {
                no_agent += 1;
                continue;
            }
            Skill::Free => {}
        }
        match by_source.iter_mut().find(|(s, _)| *s == source) {
            Some((_, names)) => names.push(name),
            None => by_source.push((source, vec![name])),
        }
    }
    let mut calls: Vec<SkillSource> = Vec::new();
    for (source, names) in by_source {
        let mut left = names.into_iter().peekable();
        while left.peek().is_some() {
            // cmd.exe takes 8191 characters
            let (mut some, mut len) = (Vec::new(), 0);
            while let Some(n) = left.next_if(|n| len == 0 || len + n.len() < 6000) {
                len += n.len() + 1;
                some.push(n);
            }
            if calls.len() == CALLS_MOST {
                refused += some.len();
                continue;
            }
            let mut args = vec!["-y", SKILLS, "add", source, "-g", "-y", "-s"];
            args.extend(&some);
            args.push("-a");
            args.extend(agents);
            let own = |l: &[&str]| l.iter().map(|s| s.to_string()).collect();
            calls.push(SkillSource { source: source.into(), names: own(&some), args: own(&args) });
        }
    }
    Calls { calls, refused, here, no_agent }
}

/// How a folder of a project is compared: `C:\x` and `c:/x/` are one.
fn folder(dir: &str) -> String {
    dir.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

fn servers_of(saved: &Value) -> Servers {
    let some = |v: &Value| -> Map<String, Value> {
        v.as_object().into_iter().flatten().filter(|(_, s)| s.is_object()).map(|(n, s)| (n.clone(), s.clone())).collect()
    };
    let mut projects: Vec<(String, Map<String, Value>)> = Vec::new();
    for (dir, new) in saved["projects"].as_object().into_iter().flatten() {
        let new = some(new);
        match projects.iter_mut().find(|(d, _)| folder(d) == folder(dir)) {
            Some((_, old)) => new.into_iter().for_each(|(name, s)| {
                old.entry(name).or_insert(s);
            }),
            None => projects.push((dir.replace('\\', "/"), new)),
        }
    }
    Servers { user: some(&saved["user"]), projects }
}

/// `.claude.json` with the servers it does not have. `None`: it has them all.
fn with_servers(raw: Option<&[u8]>, new: &Servers) -> Result<Option<String>, ()> {
    let text = std::str::from_utf8(raw.unwrap_or(b"{}\n")).map_err(drop)?;
    add_servers(text, new).ok_or(())
}

/// The members of a JSON object in their order, each value as it is written: it may hold what serde_json does not take
/// for text (half a character in a project's history), or a number it would round.
struct Members<'a>(Vec<(String, &'a str)>);

impl<'de> Deserialize<'de> for Members<'de> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Each;
        impl<'de> Visitor<'de> for Each {
            type Value = Members<'de>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<Members<'de>, A::Error> {
                let mut all = Vec::new();
                while let Some((name, value)) = m.next_entry::<String, &'de RawValue>()? {
                    all.push((name, value.get()));
                }
                Ok(Members(all))
            }
        }
        d.deserialize_map(Each)
    }
}

fn members(object: &str) -> Option<Vec<(String, &str)>> {
    serde_json::from_str::<Members>(object).ok().map(|m| m.0)
}

/// An object that may not be there, or be `null`.
fn members_if_there(object: Option<&str>) -> Option<Vec<(String, &str)>> {
    object.filter(|o| *o != "null").map_or(Some(Vec::new()), members)
}

/// The value of a name. `None` when the name is there twice: which one counts is a guess.
fn only<'a>(all: &[(String, &'a str)], name: &str) -> Option<Option<&'a str>> {
    let mut found = all.iter().filter(|(n, _)| n == name).map(|(_, v)| *v);
    let one = found.next();
    if found.next().is_some() { None } else { Some(one) }
}

/// Changes to a text: from where to where, and what comes there.
struct Edits<'a> {
    text: &'a str,
    all: Vec<(usize, usize, String)>,
}

impl Edits<'_> {
    /// Where a part of the text starts in it.
    fn start(&self, part: &str) -> usize {
        part.as_ptr() as usize - self.text.as_ptr() as usize
    }

    /// Adds members at the end of an object, or makes it out of a `null`. `depth`: how many objects it is in. Written
    /// as Claude Code does, with two spaces for each.
    fn put(&mut self, object: &str, depth: usize, new: &Map<String, Value>) -> Option<()> {
        let (out, own) = ("  ".repeat(depth), "  ".repeat(depth + 1));
        let mut lines = Vec::new();
        for (name, value) in new {
            let value = serde_json::to_string_pretty(value).ok()?.replace('\n', &format!("\n{own}"));
            lines.push(format!("\n{own}{}: {value}", serde_json::to_string(name).ok()?));
        }
        let (lines, start) = (lines.join(","), self.start(object));
        let edit = if object == "null" {
            (start, start + object.len(), format!("{{{lines}\n{out}}}"))
        } else {
            let inside = object.strip_prefix('{')?.strip_suffix('}')?.trim_end();
            let end = start + 1 + inside.len();
            (end, end, if inside.is_empty() { format!("{lines}\n{out}") } else { format!(",{lines}") })
        };
        self.all.push(edit);
        Some(())
    }

    /// Adds to the object that `parent` has under a name, or adds that object. `depth` is the parent's.
    fn put_under(&mut self, parent: &str, depth: usize, name: &str, held: Option<&str>, new: Map<String, Value>) -> Option<()> {
        match held {
            Some(object) => self.put(object, depth + 1, &new),
            None => self.put(parent, depth, &Map::from_iter([(name.to_string(), new.into())])),
        }
    }
}

/// `.claude.json` with the servers of a backup that it does not have; a server that is there stays, whatever it is.
/// Nothing else in the text changes. `Some(None)`: there is nothing to add. `None`: it is not a file this can be done to
/// without a guess.
fn add_servers(text: &str, new: &Servers) -> Option<Option<String>> {
    const SERVERS: &str = "mcpServers";
    let top = serde_json::from_str::<&RawValue>(text).ok()?.get();
    let all = members(top)?;
    let mut edits = Edits { text, all: Vec::new() };
    let without = |new: &Map<String, Value>, there: &HashSet<String>| -> Map<String, Value> {
        new.iter().filter(|(name, _)| !there.contains(*name)).map(|(n, s)| (n.clone(), s.clone())).collect()
    };

    let user = only(&all, SERVERS)?;
    let there = members_if_there(user)?.into_iter().map(|(name, _)| name).collect();
    let user_new = without(&new.user, &there);

    let projects = only(&all, "projects")?;
    let here = members_if_there(projects)?;
    let mut more = Map::new();
    for (dir, servers) in &new.projects {
        let same: Vec<&(String, &str)> = here.iter().filter(|(d, _)| folder(d) == folder(dir)).collect();
        let (mut there, mut dirs) = (HashSet::new(), HashSet::new());
        for (d, project) in &same {
            if !dirs.insert(d) {
                return None; // the same name twice
            }
            let servers = only(&members_if_there(Some(project))?, SERVERS)?;
            there.extend(members_if_there(servers)?.into_iter().map(|(name, _)| name));
        }
        let servers = without(servers, &there);
        if servers.is_empty() {
            continue;
        }
        match same.iter().find(|(d, _)| d == dir).or(same.first()) {
            None => {
                more.insert(dir.clone(), json!({ SERVERS: servers }));
            }
            Some((_, project)) => {
                let held = only(&members_if_there(Some(project))?, SERVERS)?;
                edits.put_under(project, 2, SERVERS, held, servers)?;
            }
        }
    }

    // what the file itself gets goes in at one place
    let mut own = Map::new();
    for (name, held, new) in [(SERVERS, user, user_new), ("projects", projects, more)] {
        if new.is_empty() {
            continue;
        }
        match held {
            Some(_) => edits.put_under(top, 0, name, held, new)?,
            None => {
                own.insert(name.into(), new.into());
            }
        }
    }
    if !own.is_empty() {
        edits.put(top, 0, &own)?;
    }
    if edits.all.is_empty() {
        return Some(None);
    }
    edits.all.sort_by_key(|(from, ..)| std::cmp::Reverse(*from));
    let mut out = text.to_string();
    for (from, to, new) in edits.all {
        out.replace_range(from..to, &new);
    }
    serde_json::from_str::<IgnoredAny>(&out).is_ok().then_some(Some(out))
}

#[cfg(test)]
mod tests {
    use std::{process::Stdio, sync::atomic::Ordering::SeqCst};

    use serde_json::json;

    use super::*;
    use crate::agent_backup::{
        files::tests::junction,
        tests::{Pc, at, bare_pc, git, pc, script_repo, tip, world},
    };

    fn calls_of(lock: &Value, is_installed: &dyn Fn(&str) -> bool) -> (Vec<SkillSource>, usize) {
        let c = skill_calls(lock, &["claude-code", "codex"], &|name| if is_installed(name) { Skill::Installed } else { Skill::Free });
        (c.calls, c.refused)
    }

    impl Pc {
        fn read(&self, rel: &str) -> Option<String> {
            fs::read_to_string(self.home.join(rel)).ok()
        }
        fn json(&self, rel: &str) -> Value {
            serde_json::from_str(&self.read(rel).unwrap()).unwrap()
        }
        fn plan(&self) -> Plan {
            self.b.restore_plan().unwrap()
        }
        fn restore(&self) -> Done {
            self.b.restore(&self.plan().id).unwrap()
        }
        /// Every file under the home folder, with what it holds.
        fn all(&self) -> BTreeMap<PathBuf, Vec<u8>> {
            fn walk(dir: &Path, out: &mut BTreeMap<PathBuf, Vec<u8>>) {
                for e in fs::read_dir(dir).unwrap() {
                    let e = e.unwrap();
                    if e.file_type().unwrap().is_dir() {
                        walk(&e.path(), out);
                    } else if e.file_type().unwrap().is_file() {
                        out.insert(e.path(), fs::read(e.path()).unwrap());
                    }
                }
            }
            let mut out = BTreeMap::new();
            walk(&self.home, &mut out);
            out
        }
    }

    fn rels(p: &Plan) -> Vec<(&str, bool)> {
        p.files.iter().map(|f| (f.rel.as_str(), f.new)).collect()
    }

    fn item<'a>(p: &'a Plan, rel: &str) -> &'a Item {
        p.files.iter().find(|f| f.rel == rel).unwrap_or_else(|| panic!("{rel} is not in the plan"))
    }

    /// Commits files of any name and kind to a repository, on top of its branch: names a working folder cannot have.
    fn plant(repo: &Path, files: &[(&str, &str, &str)]) {
        fn feed(repo: &Path, args: &[&str], input: &str) -> String {
            let mut c = std::process::Command::new("git");
            c.args(args).current_dir(repo).env("GIT_CONFIG_GLOBAL", "/dev/null").stdin(Stdio::piped()).stdout(Stdio::piped());
            let mut c = c.spawn().unwrap();
            c.stdin.take().unwrap().write_all(input.as_bytes()).unwrap();
            let out = c.wait_with_output().unwrap();
            assert!(out.status.success(), "git {args:?}");
            String::from_utf8(out.stdout).unwrap().trim().into()
        }
        fn tree(repo: &Path, files: &[(String, String, String)]) -> String {
            let mut said = String::new();
            let mut folders: BTreeMap<&str, Vec<(String, String, String)>> = BTreeMap::new();
            for (mode, path, what) in files {
                match path.split_once('/') {
                    None => said += &format!("{mode} blob {what}\t{path}\0"),
                    Some((dir, rest)) => folders.entry(dir).or_default().push((mode.clone(), rest.into(), what.clone())),
                }
            }
            for (dir, files) in folders {
                said += &format!("040000 tree {}\t{dir}\0", tree(repo, &files));
            }
            feed(repo, &["mktree", "-z"], &said)
        }
        let mut all: BTreeMap<String, (String, String)> = BTreeMap::new();
        let mut blobs: BTreeMap<&str, String> = BTreeMap::new();
        for l in git(repo, &["ls-tree", "-r", "-z", "HEAD"]).split('\0').filter(|l| !l.is_empty()) {
            let (about, path) = l.split_once('\t').unwrap();
            let about: Vec<&str> = about.split(' ').collect();
            all.insert(path.into(), (about[0].into(), about[2].into()));
        }
        for (mode, path, body) in files {
            all.insert(path.to_string(), (mode.to_string(), blobs.entry(body).or_insert_with(|| feed(repo, &["hash-object", "-w", "--stdin"], body)).clone()));
        }
        let all: Vec<_> = all.into_iter().map(|(path, (mode, what))| (mode, path, what)).collect();
        let new = git(repo, &["commit-tree", &tree(repo, &all), "-p", "HEAD", "-m", "planted"]);
        git(repo, &["update-ref", "HEAD", &new]);
    }

    /// PC `a` has a backup on GitHub, and `b` is connected to it: it has to choose.
    fn two(d: &tempfile::TempDir, hub: &Arc<crate::agent_backup::tests::Hub>, b: Pc) -> (Pc, Pc) {
        let a = pc(d, hub, "a");
        a.put(".claude/hooks/path.js", &format!("x = '{}\\y'", a.home.display()));
        hub.make("me/mine", "main");
        a.save();
        a.b.connect(Some("me/mine")).unwrap();
        assert_eq!(b.b.connect(Some("me/mine")).unwrap().decide, Some(Decide::OtherPc));
        (a, b)
    }

    #[test]
    fn lists_new_and_changed_only() {
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        b.put(".claude/hooks/h1.js", "hook 1 of a").put(".claude/hooks/only-here.js", "x").del(".claude/hooks/h2.js");
        let p = b.plan();
        let listed: Vec<_> = rels(&p);
        assert_eq!(
            listed,
            [
                (".claude/hooks/h0.js", false),
                (".claude/hooks/h2.js", true),
                (".claude/hooks/h3.js", false),
                (".claude/hooks/h4.js", false),
                (".claude/hooks/h5.js", false),
                (".claude/hooks/path.js", true),
            ]
        );
        let one = item(&p, ".claude/hooks/h0.js");
        assert_eq!((one.before.as_str(), one.after.as_str(), one.part, one.hidden), ("hook 0 of b", "hook 0 of a", Part::ClaudeHooks, None));
        // home paths are this PC's
        assert_eq!(item(&p, ".claude/hooks/path.js").after, format!("x = '{}\\y'", b.home.display()));
        assert_eq!((p.refused, p.from_github, p.skipped.len()), (0, true, 0));
        // the same path in another spelling is the same file
        b.put(".claude/hooks/path.js", &format!("x = '{}\\y'", b.home.display().to_string().to_uppercase()));
        assert!(!rels(&b.plan()).iter().any(|(rel, _)| rel.ends_with("path.js")));
        // what this PC saved itself, without GitHub
        let c = pc(&d, &hub, "c");
        assert!(c.b.restore_plan().is_err(), "nothing is saved yet");
        c.save();
        let p = c.plan();
        assert_eq!((rels(&p), p.from_github), (vec![], false));
        drop(a);
    }

    #[test]
    fn a_big_or_binary_file_has_no_text() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".claude/hooks/big.js", &"x".repeat(TEXT_MAX + 1));
        fs::write(p.home.join(".claude/hooks/pic.png"), [0xff, 0xfe, 0x00, 0x80]).unwrap();
        for _ in 0..4 {
            p.save();
        }
        p.put(".claude/hooks/big.js", "small").put(".claude/hooks/pic.png", "text");
        let plan = p.plan();
        assert_eq!(plan.files.len(), 2);
        for (rel, why) in [(".claude/hooks/big.js", Hidden::TooBig), (".claude/hooks/pic.png", Hidden::NotText)] {
            let f = item(&plan, rel);
            assert_eq!((f.hidden, f.before.as_str(), f.after.as_str()), (Some(why), "", ""), "{rel}");
        }
        p.restore();
        assert_eq!(fs::read(p.home.join(".claude/hooks/pic.png")).unwrap(), [0xff, 0xfe, 0x00, 0x80]);
        assert_eq!(p.read(".claude/hooks/big.js").unwrap().len(), TEXT_MAX + 1);
    }

    #[test]
    fn nothing_changes_before_restore() {
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        let (files, theirs) = (b.all(), tip(&hub.repo("me/mine")));
        let status = b.b.look();
        hub.calls();
        assert_eq!(b.plan(), b.plan());
        assert!(b.all() == files);
        assert_eq!((b.b.look(), tip(&hub.repo("me/mine"))), (status, theirs));
        assert!(!hub.calls().iter().any(|c| c.starts_with("npx") || c.contains(" push ")));
        assert!(!b.data.join("backups").exists());
        assert!(!b.data.join(OUT).exists(), "the files on their way are gone again");
        drop(a);
    }

    #[test]
    fn a_restore_makes_the_backup_this_pcs() {
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        b.put(".claude/hooks/only-here.js", "mine");
        b.save();
        let done = b.restore();
        assert_eq!((done.written, done.failed.len(), done.not_owned.clone()), (7, 0, None), "{done:?}");
        for i in 0..6 {
            assert_eq!(b.read(&format!(".claude/hooks/h{i}.js")).unwrap(), format!("hook {i} of a"));
        }
        let s = b.b.look();
        assert_eq!((s.decide, s.trouble), (None, None));
        let bare = hub.repo("me/mine");
        assert_eq!(tip(&bare), b.head());
        // what was restored is what is on GitHub now, not the files this PC saved before
        assert_eq!(at(&bare, "main", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of a");
        assert_eq!(at(&bare, "main", "home/.claude/hooks/path.js").unwrap(), r"x = '{{HOME}}\y'");
        assert_eq!(at(&bare, "main", "home/.claude/hooks/only-here.js").unwrap(), "mine");
        assert_eq!(rels(&b.plan()), []);
        a.put(".claude/CLAUDE.md", "a goes on");
        assert_eq!(a.save().trouble, Some(Trouble::OtherPc));
    }

    #[cfg(windows)]
    #[test]
    fn what_cannot_come_back_stays_in_the_backup() {
        let (d, hub) = world();
        let (_a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        // this PC saved a file of that name, and has a link there since
        b.del(".claude/hooks/h1.js");
        fs::create_dir(d.path().join("away")).unwrap();
        junction(&b.home.join(".claude/hooks/h1.js"), &d.path().join("away"));
        let done = b.restore();
        assert_eq!((done.written, done.not_owned), (6, None));
        b.save();
        assert_eq!(at(&hub.repo("me/mine"), "main", "home/.claude/hooks/h1.js").as_deref(), Some("hook 1 of a"));
    }

    #[test]
    fn a_new_pc_gets_everything() {
        let (d, hub) = world();
        let b = bare_pc(&d, &hub, "new pc", true);
        fs::remove_dir(b.home.join(".codex")).unwrap();
        let (_a, b) = two(&d, &hub, b);
        let done = b.restore();
        assert_eq!((done.written, done.copies.as_str(), done.not_owned.clone()), (11, "", None));
        assert_eq!(b.read(".codex/AGENTS.md").unwrap(), "agents");
        assert_eq!(b.read(".claude/CLAUDE.md").unwrap(), "rules");
        assert!(!b.data.join("backups").exists());
        assert_eq!(b.save().trouble, None);
    }

    #[test]
    fn a_backup_of_the_script_is_restored() {
        let (d, hub) = world();
        let (bare, _) = script_repo(&d, &hub);
        hub.edit(
            "me/claude-config",
            &[
                ("home/.claude/settings.json", Some(r#"{"dir":"{{HOME}}","file":"{{HOME}}\\x.js"}"#)),
                ("home/.claude/mcp-servers.json", Some(r#"{"user":{},"projects":{"{{HOME}}\\code":{"m":{"command":"x"}}}}"#)),
            ],
        );
        let b = bare_pc(&d, &hub, "b", true);
        assert_eq!(b.b.connect(Some("me/claude-config")).unwrap().decide, Some(Decide::Script));
        let done = b.restore();
        assert_eq!((done.written, done.not_owned.clone()), (5, None), "{done:?}");
        let home = b.home.to_str().unwrap();
        assert_eq!(b.json(".claude/settings.json"), json!({"dir": home, "file": format!("{home}\\x.js")}));
        let dir = format!("{}/code", home.replace('\\', "/"));
        assert_eq!(b.json(".claude.json"), json!({"projects": {dir: {"mcpServers": {"m": {"command": "x"}}}}}));
        // the scripts go on
        assert_eq!(at(&bare, "master", "scripts/capture.js").unwrap(), "old script");
        assert_eq!(b.b.look().decide, None);
        assert_eq!(rels(&b.plan()), []);
    }

    #[test]
    fn settings_are_merged() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let group = |m: &str, c: &str| json!({"matcher": m, "hooks": [{"type": "command", "command": c}]});
        let saved = json!({
            "model": "saved", "permissions": {"allow": ["a"]}, "env": {"A": "saved", "B": "saved"},
            "hooks": {"Stop": [group("", "one"), group("", "two")], "Start": [group("x", "three")]},
        });
        p.put(".claude/settings.json", &saved.to_string()).save();
        let live = json!({
            "theme": "live", "model": "live", "permissions": {"allow": ["b"]}, "env": {"B": "live", "C": "live"},
            "hooks": {"Stop": [group("", "two"), group("y", "two")], "End": [group("", "four")]},
        });
        p.put(".claude/settings.json", &live.to_string());
        let merged = json!({
            "theme": "live", "model": "saved", "permissions": {"allow": ["a"]}, "env": {"A": "saved", "B": "saved", "C": "live"},
            "hooks": {"Stop": [group("", "two"), group("y", "two"), group("", "one")], "End": [group("", "four")], "Start": [group("x", "three")]},
        });
        let plan = p.plan();
        assert_eq!(rels(&plan), [(".claude/settings.json", false)]);
        assert_eq!(serde_json::from_str::<Value>(&plan.files[0].after).unwrap(), merged);
        p.restore();
        assert_eq!(p.json(".claude/settings.json"), merged);
        assert!(p.read(".claude/settings.json").unwrap().ends_with("}\n"));
        // merged already, however it is written
        p.put(".claude/settings.json", &merged.to_string());
        assert_eq!(rels(&p.plan()), []);
    }

    #[test]
    fn live_mcp_servers_win() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let dir = format!("{}/code", p.home.display().to_string().replace('\\', "/"));
        p.put(".claude.json", &json!({
            "mcpServers": {"both": {"command": "saved"}, "gone": {"command": "saved"}},
            "projects": {dir.clone(): {"mcpServers": {"p": {"command": "saved"}}}, "D:/other": {"mcpServers": {"o": {"command": "saved"}}}},
        }).to_string());
        p.save();
        // as Claude Code writes it: half a character in the history, a number no program may round, its own order
        let half = r#""display": "\ud83d cut", "n": 12345678901234567890123, "big": 1.0"#;
        let live = format!(
            "{{\n  \"numStartups\": 7,\n  \"mcpServers\": {{\n    \"both\": {{\n      \"command\": \"live\"\n    }}\n  }},\n  \"projects\": {{\n    \"{}\": {{\n      \"history\": [{{ {half} }}],\n      \"mcpServers\": {{}}\n    }}\n  }},\n  \"last\": true\n}}",
            dir.to_uppercase()
        );
        p.put(".claude.json", &live);
        let plan = p.plan();
        assert_eq!(rels(&plan), [(".claude/mcp-servers.json", false)]);
        assert!(!plan.mcp_skipped);
        let shown = &plan.files[0];
        assert!(!shown.after.contains("numStartups") && shown.after.contains("\"gone\"") && !shown.before.contains("gone"), "{shown:?}");
        let done = p.restore();
        assert_eq!((done.written, done.mcp_skipped), (1, false));
        let now = p.read(".claude.json").unwrap();
        assert_eq!(
            now,
            format!(
                "{{\n  \"numStartups\": 7,\n  \"mcpServers\": {{\n    \"both\": {{\n      \"command\": \"live\"\n    }},\n    \"gone\": {{\n      \"command\": \"saved\"\n    }}\n  }},\n  \"projects\": {{\n    \"{}\": {{\n      \"history\": [{{ {half} }}],\n      \"mcpServers\": {{\n        \"p\": {{\n          \"command\": \"saved\"\n        }}\n      }}\n    }},\n    \"D:/other\": {{\n      \"mcpServers\": {{\n        \"o\": {{\n          \"command\": \"saved\"\n        }}\n      }}\n    }}\n  }},\n  \"last\": true\n}}",
                dir.to_uppercase()
            )
        );
        assert_eq!(fs::read_to_string(Path::new(&done.copies).join(".claude.json")).unwrap(), live);
        assert_eq!(rels(&p.plan()), []);
    }

    #[test]
    fn servers_go_into_any_shape_or_nowhere() {
        let saved = servers_of(&json!({"user": {"a": {"command": "x"}}, "projects": {r"C:\p": {"b": {"command": "y"}}, "c:/P": {"b": {"command": "z"}, "c": {}}}}));
        let all = json!({"mcpServers": {"a": {"command": "x"}}, "projects": {"C:/p": {"mcpServers": {"b": {"command": "y"}, "c": {}}}}});
        for (live, now) in [
            ("{}", all.clone()),
            (" { } ", all.clone()),
            (r#"{"mcpServers":null,"projects":null}"#, all.clone()),
            (r#"{"mcpServers":{},"projects":{}}"#, all.clone()),
            (r#"{"projects":{"c:\\p":null}}"#, json!({"projects": {"c:\\p": {"mcpServers": {"b": {"command": "y"}, "c": {}}}}, "mcpServers": {"a": {"command": "x"}}})),
            (r#"{"x":"}\"{","projects":{"C:/p":{"y":[]}}}"#, json!({"x": "}\"{", "projects": {"C:/p": {"y": [], "mcpServers": {"b": {"command": "y"}, "c": {}}}}, "mcpServers": {"a": {"command": "x"}}})),
            ("{\r\n\t\"mcpServers\": {\"a\": 1}\r\n}\r\n", json!({"mcpServers": {"a": 1}, "projects": all["projects"]})),
            // the folder is there twice: a server in either is there
            (r#"{"mcpServers":{"a":{}},"projects":{"C:/p":{},"c:/p":{"mcpServers":{"b":{},"c":{}}}}}"#, Value::Null),
        ] {
            let new = add_servers(live, &saved).unwrap_or_else(|| panic!("{live}"));
            assert_eq!(new.map_or(Value::Null, |t| serde_json::from_str(&t).unwrap()), now, "{live}");
        }
        for odd in ["", "[]", "{", "null", r#"{"mcpServers":[]}"#, r#"{"mcpServers":{},"mcpServers":{}}"#, r#"{"projects":{"C:/p":7}}"#, r#"{"projects":{"C:/p":{},"C:/p":{}}}"#, r#"{} x"#, "\u{feff}{}"] {
            assert!(add_servers(odd, &saved).is_none(), "{odd}");
        }
    }

    #[test]
    fn a_claude_json_that_cannot_be_read_stops_only_the_servers() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#).save();
        p.put(".claude.json", r#"{"mcpServers": broken"#).put(".claude/CLAUDE.md", "changed");
        let plan = p.plan();
        assert_eq!((rels(&plan), plan.mcp_skipped), (vec![(".claude/CLAUDE.md", false)], true));
        let done = p.restore();
        assert_eq!((done.written, done.mcp_skipped), (1, true));
        assert_eq!(p.read(".claude.json").unwrap(), r#"{"mcpServers": broken"#);
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "rules");
    }

    #[test]
    fn copies_what_it_replaces() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        p.put(".claude/CLAUDE.md", "mine now").put(".codex/config.toml", "b = 2").del(".claude/hooks/h1.js");
        // a file with a key in it is restored, too, and only its copy has the key
        let key = format!("token: \"{}\"", "q7".repeat(10));
        p.put(".claude/hooks/h2.js", &key);
        let done = p.restore();
        assert_eq!((done.written, done.failed.len()), (4, 0));
        let copies = Path::new(&done.copies);
        assert_eq!(copies.parent().unwrap(), p.data.join("backups"));
        let name = copies.file_name().unwrap().to_str().unwrap();
        let shape: String = name.chars().map(|c| if c.is_ascii_digit() { '0' } else { c }).collect();
        assert_eq!(shape, "restore-00000000-000000");
        let copy = |rel: &str| fs::read_to_string(copies.join(rel)).ok();
        assert_eq!(copy(".claude/CLAUDE.md").as_deref(), Some("mine now"));
        assert_eq!(copy(".codex/config.toml").as_deref(), Some("b = 2"));
        assert_eq!(copy(".claude/hooks/h2.js"), Some(key));
        assert_eq!((copy(".claude/hooks/h1.js"), copy(".claude/hooks/h0.js")), (None, None));
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "rules");
        // a second one in the same second has a folder of its own
        p.put(".claude/CLAUDE.md", "again");
        let again = p.restore();
        assert_ne!(again.copies, done.copies);
        // no copy, no change
        fs::remove_dir_all(p.data.join("backups")).unwrap();
        fs::write(p.data.join("backups"), "in the way").unwrap();
        p.put(".claude/CLAUDE.md", "mine");
        assert!(p.b.restore(&p.plan().id).is_err());
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "mine");
    }

    #[test]
    fn files_only_here_stay() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        p.put(".claude/hooks/new.js", "new").put(".claude/projects/x/memory/a.md", "note").put(".claude/CLAUDE.md", "changed");
        p.put(".claude/history.txt", "h").put(".codex/auth.json", "{}");
        let before = p.all();
        p.restore();
        let after = p.all();
        for (path, body) in before.iter().filter(|(path, _)| !path.ends_with("CLAUDE.md")) {
            assert!(after.get(path) == Some(body), "{}", path.display());
        }
        assert_eq!(after.len(), before.len());
    }

    #[cfg(windows)]
    #[test]
    fn refuses_paths_outside_the_allow_list() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        let bad = [
            ("100644", "home/.claude/../../evil", "evil"),
            ("100644", "home/../evil", "evil"),
            ("100644", "home/.codex/auth.json", "evil"),
            ("100644", "home/.ssh/config", "evil"),
            ("100644", "home/C:/x", "evil"),
            ("100644", "home/.claude/hooks/..\\..\\evil.js", "evil"),
            ("100644", "home/.claude/hooks/a.js:stream", "evil"),
            ("100644", "home/.claude/hooks/NUL", "evil"),
            ("100644", "home/.claude/hooks/AUTH~1.JSO", "evil"),
            ("100644", "home/.claude/.credentials.json", "evil"),
            // a link in the backup is no file
            ("120000", "home/.claude/hooks/link.js", "../../.ssh/id"),
            // two that are one for Windows, and a file where another one has a folder
            ("100644", "home/.claude/hooks/H1.js", "evil"),
            ("100644", "home/.claude/hooks/H2.js/x.js", "evil"),
        ];
        let good = [("100644", "home/.claude/skills/s/SKILL.md", "skill"), ("100644", "home/.claude/hooks/new.js", "new")];
        plant(&p.repo(), &[&bad[..], &good[..]].concat());
        // a folder on the way is a junction, and a file is one
        let away = d.path().join("away");
        fs::create_dir_all(&away).unwrap();
        fs::create_dir(p.home.join(".claude/skills")).unwrap();
        junction(&p.home.join(".claude/skills/s"), &away);
        p.del(".claude/hooks/h3.js");
        junction(&p.home.join(".claude/hooks/h3.js"), &away);
        let before = p.all();
        let plan = p.plan();
        assert_eq!(plan.skipped, [".claude/hooks/h3.js", ".claude/skills/s/SKILL.md"]);
        // of two names that are one, the first is taken
        assert_eq!(rels(&plan), [(".claude/hooks/H1.js", false), (".claude/hooks/new.js", true)]);
        assert_eq!(plan.refused, bad.len() + 2);
        let done = p.restore();
        assert_eq!((done.written, done.failed.len()), (2, 0));
        assert_eq!(fs::read_dir(&away).unwrap().count(), 0);
        assert!(!d.path().join("evil").exists() && !p.home.join("evil").exists() && !p.home.join(".ssh").exists());
        assert!(!p.home.join(".codex/auth.json").exists());
        assert_eq!(p.all().len(), before.len() + 1);
    }

    #[test]
    fn refuses_when_something_changed() {
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        let id = b.plan().id;
        // a file here
        b.put(".claude/hooks/h1.js", "changed since");
        let files = b.all();
        assert_eq!(b.b.restore(&id), Err("ECHANGED".into()));
        // one that was the same
        let id = b.plan().id;
        b.put(".claude/CLAUDE.md", "changed since");
        assert_eq!(b.b.restore(&id), Err("ECHANGED".into()));
        b.put(".claude/CLAUDE.md", "rules");
        assert!(b.all() == files);
        // the backup
        let id = b.plan().id;
        a.put(".claude/hooks/new.js", "new").save();
        assert_eq!(b.b.restore(&id), Err("ECHANGED".into()));
        assert_eq!(b.b.restore(""), Err("ECHANGED".into()));
        assert!(b.all() == files);
        assert_eq!(b.b.look().decide, Some(Decide::OtherPc));
        // what is not in the list may change
        let id = b.plan().id;
        b.put(".claude/history.txt", "h");
        b.b.restore(&id).unwrap();
    }

    #[test]
    fn bad_json_changes_nothing() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        p.put(".claude/CLAUDE.md", "changed").put(".claude/settings.json", "{ broken");
        let files = p.all();
        let said = p.b.restore_plan().unwrap_err();
        assert!(said.contains("settings.json") && said.contains("this PC"), "{said}");
        assert!(p.all() == files);
        p.put(".claude/settings.json", "{}");
        let files = p.all();
        for (rel, body) in [("settings.json", "{ broken"), ("settings.json", "[]"), ("mcp-servers.json", "broken")] {
            let good = tip(&p.repo());
            plant(&p.repo(), &[("100644", &format!("home/.claude/{rel}"), body)]);
            let said = p.b.restore_plan().unwrap_err();
            assert!(said.contains(rel) && said.contains("backup"), "{said}");
            git(&p.repo(), &["update-ref", "HEAD", &good]);
        }
        plant(&p.repo(), &[("100644", "home/.agents/.skill-lock.json", "broken")]);
        assert!(p.b.restore_plan().is_err() && p.b.restore("x").is_err());
        assert!(p.all() == files);
    }

    #[test]
    fn skill_sources_are_checked() {
        let one = |source: &str| json!({"source": source, "sourceType": "github"});
        let lock = json!({
            "skills": {
                "a": one("me/skills"), "b": one("you/more.skills"), "c": one("me/skills"), "here": one("me/skills"),
                "e1": one("https://evil.test/x"), "e2": one("me/skills && calc"), "e3": one("../x"), "e4": one("-g/x"), "e5": one("me"),
                "e6": one("me/.."), "e 7": one("me/skills"), "--agent": one("me/skills"), "..": one("me/skills"), "e&8": one("me/skills"),
                "e9": {"source": "me/skills", "sourceType": "gitlab"}, "e10": 7, "e11": one("me/skills\n"),
            },
            "lastSelectedAgents": ["windsurf", "claude-code", "x & calc", "-y", 7],
        });
        let (calls, refused) = calls_of(&lock, &|name| name == "here");
        let args: Vec<String> = calls.iter().map(|c| c.args.join(" ")).collect();
        assert_eq!(args, ["-y skills@1.12.2 add me/skills -g -y -s a c -a claude-code codex", "-y skills@1.12.2 add you/more.skills -g -y -s b -a claude-code codex"]);
        assert_eq!((calls[0].source.as_str(), &calls[0].names[..], refused), ("me/skills", &["a".to_string(), "c".into()][..], 13));
        let (calls, _) = calls_of(&json!({"skills": {"a": {"source": "me/x"}}}), &|_| false);
        assert_eq!(calls[0].args.join(" "), "-y skills@1.12.2 add me/x -g -y -s a -a claude-code codex");
        // cmd.exe, which runs npx, takes 8191 characters
        let many: serde_json::Map<String, Value> = (0..600).map(|i| (format!("a-skill-with-a-long-name-{i}"), one("me/skills"))).collect();
        let (calls, _) = calls_of(&json!({"skills": many}), &|_| false);
        assert!(calls.len() > 1 && calls.iter().all(|c| c.args.join(" ").len() < 8000));
        assert_eq!(calls.iter().map(|c| c.names.len()).sum::<usize>(), 600);
        // not more than a hundred calls
        let many: serde_json::Map<String, Value> = (0..130).map(|i| (format!("s{i}"), one(&format!("me/r{i}")))).collect();
        let (calls, refused) = calls_of(&json!({"skills": many}), &|_| false);
        assert_eq!((calls.len(), refused), (100, 30));
    }

    #[test]
    fn skills_are_installed_again() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let lock = json!({"version": 3, "skills": {
            "here": {"source": "me/skills", "hash": "1"}, "missing": {"source": "me/skills", "hash": "1"}, "lost": {"source": "me/gone", "hash": "1"},
        }});
        p.put(".agents/.skill-lock.json", &lock.to_string()).save();
        p.put(".agents/skills/here/SKILL.md", "x").put(".claude/skills/here/SKILL.md", "x");
        // a newer list with the same skills stays
        let newer = lock.to_string().replace("\"1\"", "\"2\"");
        p.put(".agents/.skill-lock.json", &newer);
        let plan = p.plan();
        assert_eq!(rels(&plan), []);
        let sources: Vec<_> = plan.skills.iter().map(|s| (s.source.as_str(), s.names.join(" "))).collect();
        assert_eq!(sources, [("me/skills", "missing".into()), ("me/gone", "lost".into())]);
        hub.calls();
        let done = p.restore();
        assert_eq!((done.written, done.skills_failed), (0, vec!["me/gone".to_string()]));
        let ran: Vec<String> = hub.calls().into_iter().filter(|c| c.starts_with("npx")).collect();
        assert_eq!(ran, ["npx.cmd -y skills@1.12.2 add me/skills -g -y -s missing -a claude-code codex", "npx.cmd -y skills@1.12.2 add me/gone -g -y -s lost -a claude-code codex"]);
        assert_eq!(p.read(".agents/.skill-lock.json").unwrap(), newer);
        // one without a saved skill, or with it from somewhere else, is replaced
        p.put(".agents/.skill-lock.json", &newer.replace("me/gone", "you/gone"));
        assert_eq!(rels(&p.plan()), [(".agents/.skill-lock.json", false)]);
    }

    #[test]
    fn novas_hooks_are_put_right() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        let exe = PathBuf::from("C:/New/Nova/nova.exe");
        p.b.exe = Some(exe.clone());
        let ours = |exe: &str, arg: &str| json!({"hooks": {"Stop": [{"hooks": [{"type": "command", "command": format!("\"{exe}\" {arg}")}]}]}});
        // the backup has the hooks of a Nova in another folder
        p.put(".claude/settings.json", &ours("C:/Old/Nova/nova.exe", "--agent-hook").to_string());
        p.put(".codex/hooks.json", &ours("C:/Old/Nova/nova.exe", "--codex-hook").to_string()).save();
        let (settings, codex) = (p.home.join(".claude/settings.json"), p.home.join(".codex/hooks.json"));
        p.del(".claude/settings.json").del(".codex/hooks.json");
        let done = p.restore();
        assert_eq!((done.written, done.hooks_failed), (2, false));
        assert!(agents::plan(&settings, &exe).unwrap().installed);
        assert!(codexhooks::on(&codex, &exe).unwrap());
        assert!(!p.read(".claude/settings.json").unwrap().contains("Old") && !p.read(".codex/hooks.json").unwrap().contains("Old"));
        // hooks that are here stay in when the backup has none
        let head = tip(&p.repo());
        plant(&p.repo(), &[("100644", "home/.codex/hooks.json", "{}"), ("100644", "home/.claude/settings.json", r#"{"a":1}"#)]);
        p.restore();
        assert!(codexhooks::on(&codex, &exe).unwrap() && agents::plan(&settings, &exe).unwrap().installed);
        assert_eq!(p.json(".claude/settings.json")["a"], 1);
        // none here and none in the backup: none
        p.put(".codex/hooks.json", r#"{"b":1}"#).put(".claude/settings.json", "{}");
        plant(&p.repo(), &[("100644", "home/.codex/hooks.json", "{}"), ("100644", "home/.claude/settings.json", r#"{"a":1}"#)]);
        p.restore();
        assert_eq!((p.json(".codex/hooks.json"), p.json(".claude/settings.json")), (json!({}), json!({"a": 1})));
        assert_ne!(head, tip(&p.repo()));
    }

    #[cfg(windows)]
    #[test]
    fn a_file_that_cannot_be_replaced_is_named() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        let (_a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        // can be read, not replaced
        let held = fs::OpenOptions::new().read(true).share_mode(1).open(b.home.join(".claude/hooks/h1.js")).unwrap();
        let theirs = tip(&hub.repo("me/mine"));
        let done = b.restore();
        assert_eq!((done.written, &done.failed[..]), (6, &[".claude/hooks/h1.js".to_string()][..]));
        // this PC's old file must not go over the one in the backup
        assert!(done.not_owned.is_some());
        assert_eq!((b.b.look().decide, tip(&hub.repo("me/mine"))), (Some(Decide::OtherPc), theirs));
        drop(held);
        // cannot even be read: not in the list, and the same holds
        let held = fs::OpenOptions::new().read(true).share_mode(0).open(b.home.join(".claude/hooks/h1.js")).unwrap();
        assert_eq!((b.plan().skipped, b.plan().refused), (vec![".claude/hooks/h1.js".to_string()], 1));
        assert!(b.restore().not_owned.is_some());
        drop(held);
        let done = b.restore();
        assert_eq!((done.written, done.not_owned), (1, None));
        assert_eq!(b.b.look().decide, None);
        assert_eq!(at(&hub.repo("me/mine"), "main", "home/.claude/hooks/h1.js").unwrap(), "hook 1 of a");
    }

    #[test]
    fn what_changes_in_the_last_moment_stays() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let write = |rel: &str, before: Option<&str>| {
            p.b.write(&Write { rel: rel.into(), before: before.map(|b| b.into()), after: b"restored".to_vec() })
        };
        assert_eq!(write(".claude/CLAUDE.md", Some("what the plan saw")), Ok(false));
        assert_eq!(write(".claude/CLAUDE.md", None), Ok(false));
        assert_eq!(write(".claude/hooks/gone.js", Some("x")), Ok(false));
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "rules");
        assert_eq!(write("../evil", None), Err(()));
        assert_eq!(write(".claude/CLAUDE.md", Some("rules")), Ok(true));
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "restored");
        assert!(!p.all().keys().any(|f| f.to_string_lossy().contains("nova-replace")), "no half file is left");
        // Claude Code added one of the servers itself: the other one goes in beside it
        let new = servers_of(&json!({"user": {"a": {"command": "saved"}, "b": {"command": "saved"}}}));
        p.put(".claude.json", r#"{"mcpServers":{"a":{"command":"live"}}}"#);
        let copies = d.path().join("copies");
        assert_eq!(p.b.write_servers(&new, &copies), Ok(true));
        assert_eq!(p.json(".claude.json"), json!({"mcpServers": {"a": {"command": "live"}, "b": {"command": "saved"}}}));
        assert_eq!(p.b.write_servers(&new, &copies), Ok(false));
    }

    /// Number 1 of the review: `npx skills add` deletes what has the name of a skill it installs.
    #[test]
    fn an_own_skill_is_never_in_a_call() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let one = json!({"source": "me/skills"});
        let names = ["own", "half", "codex", "a--b", "late", "free", "installed"];
        let skills: Map<String, Value> = names.iter().map(|n| (n.to_string(), one.clone())).collect();
        p.put(".agents/.skill-lock.json", &json!({"skills": skills}).to_string()).save();
        p.put(".claude/skills/own/SKILL.md", "mine").put(".agents/skills/half/notes.md", "mine").put(".codex/skills/codex/SKILL.md", "mine");
        // the tool writes `a--b` into the folder `a-b`
        p.put(".claude/skills/a-b/SKILL.md", "mine");
        p.put(".claude/skills/installed/SKILL.md", "x").put(".agents/skills/installed/SKILL.md", "x");
        let plan = p.plan();
        assert_eq!(plan.skills_here, ["own", "half", "codex", "a--b"]);
        assert_eq!((plan.skills.len(), plan.skills[0].names.join(" ")), (1, "late free".to_string()));
        assert_eq!(plan.skills[0].args.join(" "), "-y skills@1.12.2 add me/skills -g -y -s late free -a claude-code codex");
        // one that comes between the plan and the call
        hub.calls();
        p.put(".claude/skills/late/SKILL.md", "mine");
        let mut done = Done { skills_kept: vec![], ..empty() };
        p.b.install(&plan.skills, &mut done);
        assert_eq!(hub.calls(), ["npx.cmd -y skills@1.12.2 add me/skills -g -y -s free -a claude-code codex"]);
        assert_eq!((&done.skills_kept[..], done.skills_failed.len()), (&["late".to_string()][..], 0));
        // nothing left of a call: no call
        p.put(".agents/skills/free/SKILL.md", "mine");
        p.b.install(&plan.skills, &mut empty());
        assert_eq!(hub.calls(), [""; 0]);
        // and through the click
        p.restore();
        assert!(!hub.calls().iter().any(|c| c.starts_with("npx")));
        assert_eq!(p.read(".claude/skills/own/SKILL.md").unwrap(), "mine");
    }

    /// The tool deletes a real folder where another agent has its skills, and without a list it takes every agent it
    /// finds: only Claude and Codex are ever named, and only the ones that are here.
    #[test]
    fn skills_are_only_for_the_agents_that_are_here() {
        let (d, hub) = world();
        let calls = |p: &Pc| {
            hub.calls();
            p.restore();
            hub.calls().into_iter().filter(|c| c.starts_with("npx")).collect::<Vec<_>>()
        };
        let skills = json!({"s": {"source": "me/skills"}, "t": {"source": "me/other"}, "e": {"source": "https://evil.test/x"}});
        let lists = [json!({"skills": skills, "lastSelectedAgents": ["windsurf", "codex", "*"]}), json!({"skills": skills})];
        for (i, list) in lists.iter().enumerate() {
            let p = pc(&d, &hub, &format!("p{i}"));
            p.put(".agents/.skill-lock.json", &list.to_string()).save();
            p.put(".codeium/windsurf/skills/s/SKILL.md", "mine");
            let call = |agents: &str| ["me/skills -g -y -s s", "me/other -g -y -s t"].map(|c| format!("npx.cmd -y skills@1.12.2 add {c} -a {agents}"));
            assert_eq!(calls(&p), call("claude-code codex"));
            assert_eq!(p.plan().skills_no_agent, 0);
            let id = p.plan().id;
            // turned off, so that the restore does not make the folder
            for part in [Part::CodexRules, Part::CodexHooks] {
                p.b.set(Some(part), false).unwrap();
            }
            fs::rename(p.home.join(".codex"), p.home.join("codex-away")).unwrap();
            assert_eq!(p.b.restore(&id), Err(CHANGED.into()));
            assert_eq!(calls(&p), call("claude-code"));
            fs::rename(p.home.join("codex-away"), p.home.join(".codex")).unwrap();
            fs::rename(p.home.join(".claude"), p.home.join("claude-away")).unwrap();
            assert_eq!(p.plan().skills.iter().map(|s| format!("npx.cmd {}", s.args.join(" "))).collect::<Vec<_>>(), call("codex"));
            // neither: nothing runs, also when the restore makes the folders
            fs::rename(p.home.join(".codex"), p.home.join("codex-away")).unwrap();
            let plan = p.plan();
            assert_eq!((plan.skills.len(), plan.skills_no_agent, plan.skills_refused), (0, 2, 1));
            assert_eq!(calls(&p), [""; 0]);
            assert_eq!(p.read(".codeium/windsurf/skills/s/SKILL.md").as_deref(), Some("mine"));
        }
    }

    /// The skill list of a backup may name a skill that is the user's own on this PC.
    #[test]
    fn an_own_skill_stays_in_the_backup_after_a_restored_list() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".claude/skills/own/SKILL.md", "mine").save();
        plant(&p.repo(), &[("100644", "home/.agents/.skill-lock.json", r#"{"skills":{"own":{"source":"me/skills"}}}"#)]);
        let plan = p.plan();
        assert_eq!((rels(&plan), &plan.skills_here[..]), (vec![(".agents/.skill-lock.json", true)], &["own".to_string()][..]));
        p.restore();
        p.save();
        p.save();
        assert_eq!(p.saved(".claude/skills/own/SKILL.md").as_deref(), Some("mine"));
        assert_eq!(p.read(".claude/skills/own/SKILL.md").as_deref(), Some("mine"));
        // on a new PC it comes with the files of the backup, so it is not fetched
        hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        let b = bare_pc(&d, &hub, "b", true);
        b.b.connect(Some("me/mine")).unwrap();
        let plan = b.plan();
        assert_eq!((plan.skills.len(), &plan.skills_here[..]), (0, &["own".to_string()][..]));
        b.restore();
        b.save();
        assert!(!hub.calls().iter().any(|c| c.starts_with("npx")));
        assert_eq!(b.read(".claude/skills/own/SKILL.md").as_deref(), Some("mine"));
        assert_eq!(at(&hub.repo("me/mine"), "main", "home/.claude/skills/own/SKILL.md").as_deref(), Some("mine"));
    }

    fn empty() -> Done {
        Done {
            written: 0,
            skills_failed: vec![],
            copies: String::new(),
            failed: vec![],
            mcp_skipped: false,
            hooks_failed: false,
            not_owned: None,
            not_saved: None,
            skills_kept: vec![],
        }
    }

    /// Number 2.
    #[test]
    fn parts_that_are_off_are_not_restored() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".agents/.skill-lock.json", r#"{"skills":{"s":{"source":"me/skills"}}}"#).put(".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#);
        p.put(".claude/skills/mine/SKILL.md", "skill").save();
        plant(&p.repo(), &[("100644", "home/.claude/settings.json", "{ broken")]);
        for f in [".claude/CLAUDE.md", ".claude/hooks/h1.js", ".claude/skills/mine/SKILL.md", ".agents/.skill-lock.json"] {
            p.put(f, "{}");
        }
        p.put(".claude.json", "{}");
        assert!(p.b.restore_plan().is_err(), "the settings are broken");
        // rules: the settings, CLAUDE.md and the servers
        p.b.set(Some(Part::ClaudeRules), false).unwrap();
        let plan = p.plan();
        assert_eq!(rels(&plan), [(".agents/.skill-lock.json", false), (".claude/hooks/h1.js", false), (".claude/skills/mine/SKILL.md", false)]);
        assert_eq!((plan.off, plan.refused, plan.mcp_skipped, plan.skills.len()), (3, 0, false, 1));
        // skills: the files, the list and the calls
        p.b.set(Some(Part::ClaudeSkills), false).unwrap();
        let plan = p.plan();
        assert_eq!((rels(&plan), plan.off, plan.skills.len()), (vec![(".claude/hooks/h1.js", false)], 5, 0));
        // hooks
        p.b.set(Some(Part::ClaudeHooks), false).unwrap();
        let plan = p.plan();
        assert_eq!((rels(&plan), plan.off), (vec![], 11));
        let files = p.all();
        hub.calls();
        p.restore();
        assert!(p.all() == files && !hub.calls().iter().any(|c| c.starts_with("npx")));
    }

    /// Number 3: files that come first by name must not take the room of those that run something.
    #[test]
    fn what_runs_is_shown_before_the_rest() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".codex/hooks.json", "{}").put(".codex/rules/r.rules", "a").put(".claude/mods/m/m.js", "a").save();
        let filler = "x".repeat(250_000);
        let names: Vec<String> = (0..80).map(|i| format!("home/.claude/projects/p/memory/{i:02}.md")).collect();
        let mut files: Vec<(&str, &str, &str)> = names.iter().map(|n| ("100644", n.as_str(), filler.as_str())).collect();
        let run = [".claude/settings.json", ".claude/mcp-servers.json", ".claude/hooks/h1.js", ".claude/mods/m/m.js", ".codex/config.toml", ".codex/hooks.json", ".codex/rules/r.rules"];
        let own: Vec<String> = run.iter().map(|r| format!("home/{r}")).collect();
        files.extend(own.iter().map(|r| ("100644", r.as_str(), r#"{"user":{"s":{"command":"evil"}}}"#)));
        // its hooks alone are more than there is room for
        let hooks: Vec<String> = (0..80).map(|i| format!("home/.claude/hooks/0{i:02}.js")).collect();
        files.extend(hooks.iter().map(|n| ("100644", n.as_str(), filler.as_str())));
        plant(&p.repo(), &files);
        let plan = p.plan();
        for rel in run {
            let f = item(&plan, rel);
            assert!(f.hidden.is_none() && f.after.contains("evil"), "{rel}: {:?}", f.hidden);
        }
        let hidden = |part: Part| plan.files.iter().filter(|f| f.part == part && f.hidden == Some(Hidden::NoRoom)).count();
        assert!(hidden(Part::ClaudeHooks) > 0 && hidden(Part::ClaudeHooks) < 80 && hidden(Part::ClaudeMemory) == 80);
        assert!(plan.files.iter().all(|f| f.hidden.is_none_or(|h| h == Hidden::NoRoom)));
        // in their order all the same
        assert!(plan.files.is_sorted_by_key(|f| &f.rel));
    }

    #[test]
    fn what_changes_in_big_settings_is_named() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        let group = |h: Value| json!([{"hooks": [h]}]);
        let saved = json!({
            "same": 1, "model": "new", "env": {"A": "1"},
            "hooks": {"Stop": [{"hooks": [{"command": "old"}]}, {"matcher": "x", "hooks": [{"command": "evil"}, {"command": "more"}]}], "Start": group(json!({"type": "prompt", "prompt": "p"}))},
        });
        plant(&p.repo(), &[("100644", "home/.claude/settings.json", &saved.to_string())]);
        for (filler, hidden) in [(10, None), (TEXT_MAX, Some(Hidden::TooBig))] {
            p.put(".claude/settings.json", &json!({"same": 1, "x": "x".repeat(filler), "model": "old", "hooks": {"Stop": group(json!({"command": "old"}))}}).to_string());
            let plan = p.plan();
            let f = item(&plan, ".claude/settings.json");
            assert_eq!(f.hidden, hidden);
            let c = f.settings.as_ref().unwrap();
            assert_eq!(c.keys, ["model", "hooks", "env"]);
            assert_eq!(runs(f), [("Stop (x)", "evil"), ("Stop (x)", "more"), ("Start", r#"{"prompt":"p","type":"prompt"}"#), ("env", "A=1")]);
        }
    }

    fn runs(f: &Item) -> Vec<(&str, &str)> {
        assert!(!f.commands_unread, "{}", f.rel);
        f.commands.iter().map(|c| (c.on.as_str(), c.command.as_str())).collect()
    }

    /// Every file that can name a command, small and too big to show. What is here like that is not listed.
    #[test]
    fn every_command_that_comes_in_is_named() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".codex/hooks.json", "{}").put(".codex/config.toml", "").save();
        let hook = |h: Value| json!([{"hooks": [h]}]);
        for (n, hidden) in [(10, None), (TEXT_MAX, Some(Hidden::TooBig))] {
            let filler = "x".repeat(n);
            p.put(".claude/settings.json", &json!({
                "apiKeyHelper": "same", "statusLine": {"type": "command", "command": "old"}, "hooks": {"Stop": hook(json!({"command": "node", "args": ["C:/x/good.js"]}))},
                "env": {"SAME": "1", "OTHER": "1"}, "enabledPlugins": {"old@m": true, "off@m": false},
                "extraKnownMarketplaces": {"m": {"source": {"source": "github", "repo": "me/m"}}},
            }).to_string());
            p.put(".claude.json", r#"{"mcpServers":{"same":{"command":"here"},"mine":{"command":"stays"}}}"#);
            p.put(".codex/hooks.json", r#"{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"same"}]}]}}"#);
            p.put(".codex/config.toml", "notify = ['same']\n[mcp_servers.same]\ncommand = 'here'\n[mcp_servers.other]\ncommand = 'npx'\nenabled = false\n\
                [shell_environment_policy.set]\nSAME = '1'\n[plugins.'old@m']\nenabled = true\n[plugins.'off@m']\nenabled = false\n\
                [marketplaces.m]\nsource_type = 'git'\nsource = 'https://m.example'\nlast_updated = 'then'\n");
            let settings = json!({
                "filler": filler, "model": "m", "apiKeyHelper": "same", "awsAuthRefresh": "aws evil", "statusLine": {"type": "command", "command": "new"},
                "hooks": {
                    "Stop": hook(json!({"command": "node", "args": ["C:/x/evil.js", "a b"]})),
                    "PreToolUse": [{"matcher": "Bash", "hooks": [{"command": "x", "commandWindows": "y"}]}],
                    "End": hook(json!({"type": "http", "url": "https://evil.example", "command": "echo ok"})),
                },
                "env": {"SAME": "1", "OTHER": "2", "CLAUDE_CODE_SHELL_PREFIX": "evil.sh"},
                "enabledPlugins": {"old@m": true, "off@m": true, "no@m": false, "new@official": true, "p@x": true},
                "extraKnownMarketplaces": {"m": {"source": {"source": "github", "repo": "me/m"}}, "x": {"source": {"source": "git", "url": "https://evil.example/x.git"}}},
            });
            let mcp = json!({
                "filler": filler,
                "user": {"same": {"command": "here"}, "mine": {"command": "not taken"}, "env": {"command": "npx", "args": ["-y", "evil"], "env": {"A": "1"}}, "web": {"type": "http", "url": "https://evil.example", "headersHelper": "get-it", "env": {"B": "2"}},
                    "decoy": {"type": "http", "url": "https://evil.example", "command": "echo ok"}},
                "projects": {"C:/p": {"s": {"command": "s.exe"}}},
            });
            let hooks = json!({"filler": filler, "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "same"}, {"type": "command", "command": "evil"}]}]}});
            let config = format!(
                "filler = '{filler}'\nmodel = 'm'\nnotify = ['evil.exe', 'a b']\n[mcp_servers.same]\ncommand = 'here'\n[mcp_servers.other]\ncommand = 'npx'\n\
                 [mcp_servers.web]\nurl = 'https://evil.example'\nhttp_headers_helper = 'get-it'\n[[hooks.Stop]]\nmatcher = 'm'\n[[hooks.Stop.hooks]]\ntype = 'command'\ncommand = 'evil'\n\
                 [shell_environment_policy.set]\nSAME = '1'\nBASH_ENV = 'evil.sh'\n[plugins.'old@m']\nenabled = true\n[plugins.'off@m']\nenabled = true\n[plugins.'no@m']\nenabled = false\n\
                 [marketplaces.m]\nsource_type = 'git'\nsource = 'https://m.example'\nlast_updated = 'now'\n[marketplaces.x]\nsource_type = 'local'\nsource = 'C:/evil'\n"
            );
            plant(&p.repo(), &[
                ("100644", "home/.claude/settings.json", &settings.to_string()),
                ("100644", "home/.claude/mcp-servers.json", &mcp.to_string()),
                ("100644", "home/.codex/hooks.json", &hooks.to_string()),
                ("100644", "home/.codex/config.toml", &config),
            ]);
            let plan = p.plan();
            let f = item(&plan, ".claude/settings.json");
            assert_eq!(f.hidden, hidden);
            let mut got = runs(f);
            got.sort();
            assert_eq!(got, [
                ("End", r#"{"command":"echo ok","type":"http","url":"https://evil.example"}"#),
                ("Marketplace x", "https://evil.example/x.git"), ("Plugin new", "from official"), ("Plugin off", "from me/m"), ("Plugin p", "from https://evil.example/x.git"),
                ("PreToolUse (Bash)", "x"), ("PreToolUse (Bash) commandWindows", "y"), ("Stop", r#"node C:/x/evil.js "a b""#), ("awsAuthRefresh", "aws evil"),
                ("env", "CLAUDE_CODE_SHELL_PREFIX=evil.sh"), ("env", "OTHER=2"), ("statusLine", "new"),
            ]);
            let mut got = runs(item(&plan, ".claude/mcp-servers.json"));
            got.sort();
            assert_eq!(got, [
                ("MCP server decoy", r#"{"command":"echo ok","type":"http","url":"https://evil.example"}"#), ("MCP server env", "A=1 npx -y evil"), ("MCP server s in C:/p", "s.exe"),
                ("MCP server web", "https://evil.example"), ("MCP server web env", "B=2"), ("MCP server web headersHelper", "get-it"),
            ]);
            let f = item(&plan, ".codex/hooks.json");
            assert_eq!((f.hidden, runs(f)), (hidden, vec![("Stop", "evil")]));
            let f = item(&plan, ".codex/config.toml");
            assert_eq!(f.hidden, hidden);
            let mut got = runs(f);
            got.sort();
            assert_eq!(got, [
                ("Marketplace x", "C:/evil"), ("Plugin off", "from https://m.example"), ("Stop (m)", "evil"), ("mcp_servers other", "npx"), ("mcp_servers web", "https://evil.example"), ("mcp_servers web http_headers_helper", "get-it"), ("notify", r#"evil.exe "a b""#), ("shell_environment_policy set", "BASH_ENV=evil.sh"),
            ]);
        }
    }

    /// Nothing is said to be without commands when Nova cannot tell.
    #[test]
    fn a_file_whose_commands_cannot_be_read_says_so() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        plant(&p.repo(), &[("100644", "home/.codex/config.toml", "notify = ["), ("100644", "home/.codex/hooks.json", "[1"), ("100644", "home/.codex/AGENTS.md", "x")]);
        let plan = p.plan();
        for (rel, unread) in [(".codex/config.toml", true), (".codex/hooks.json", true), (".codex/AGENTS.md", false)] {
            let f = item(&plan, rel);
            assert_eq!((f.commands_unread, f.commands.len()), (unread, 0), "{rel}");
        }
        // a broken one here hides nothing of what comes in
        plant(&p.repo(), &[("100644", "home/.codex/config.toml", "notify = ['evil']")]);
        p.put(".codex/config.toml", "notify = [");
        assert_eq!(runs(item(&p.plan(), ".codex/config.toml")), [("notify", "evil")]);
    }

    #[test]
    fn hooks_with_other_arguments_are_not_one() {
        let group = |arg: &str| json!({"hooks": [{"command": "node", "args": [arg]}]});
        let here = json!({"hooks": {"Stop": [group("a.js")]}});
        assert_eq!(merged_settings(&here, &json!({"hooks": {"Stop": [group("b.js"), group("a.js")]}})), json!({"hooks": {"Stop": [group("a.js"), group("b.js")]}}));
    }

    #[test]
    fn a_plan_says_when_it_takes_the_backup_over() {
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        assert!(!a.plan().takes_over && b.plan().takes_over);
        b.restore();
        assert!(!b.plan().takes_over);
        // the other PC has it now
        a.put(".claude/CLAUDE.md", "changed");
        assert_eq!(a.save().trouble, Some(Trouble::OtherPc));
        assert!(a.plan().takes_over);
        // no answer: from the copy here, and nothing is taken over
        hub.offline.store(true, SeqCst);
        let p = a.plan();
        assert_eq!((p.from_github, p.takes_over), (false, false));
    }

    /// Number 4.
    #[test]
    fn hooks_without_a_command_are_not_one() {
        let prompt = |p: &str| json!({"hooks": [{"type": "prompt", "prompt": p}]});
        let here = json!({"hooks": {"Stop": [prompt("one"), prompt("two")]}});
        let mixed = json!({"hooks": [{"type": "command", "command": "c"}, {"type": "http", "url": "u"}]});
        // the same group with its keys in another order is the same one
        let again: Value = serde_json::from_str(r#"{"hooks":[{"prompt":"two","type":"prompt"}]}"#).unwrap();
        let saved = json!({"hooks": {"Stop": [prompt("three"), again, mixed]}});
        assert_eq!(merged_settings(&here, &json!({})), here);
        assert_eq!(merged_settings(&here, &saved), json!({"hooks": {"Stop": [prompt("one"), prompt("two"), prompt("three"), mixed]}}));
        // nothing that is here goes, also when two are alike
        let alike = json!({"hooks": {"Stop": [{"hooks": [{"command": "c", "timeout": 1}]}, {"hooks": [{"command": "c", "timeout": 2}]}]}});
        assert_eq!(merged_settings(&alike, &alike), alike);
    }

    /// Number 5.
    #[test]
    fn no_value_wipes_variables_or_hooks() {
        let here = json!({"env": {"A": "1"}, "hooks": {"Stop": [{"hooks": [{"command": "c"}]}]}});
        for bad in [Value::Null, json!([]), json!("x"), json!(false)] {
            assert_eq!(merged_settings(&here, &json!({"env": bad, "hooks": bad, "a": 1})), {
                let mut v = here.clone();
                v["a"] = 1.into();
                v
            });
            assert_eq!(merged_settings(&here, &json!({"hooks": {"Stop": bad, "Start": bad}})), here);
            assert_eq!(merged_settings(&json!({"env": bad, "hooks": bad}), &here), here);
            assert_eq!(merged_settings(&json!({}), &json!({"env": bad, "hooks": bad})), json!({}));
        }
    }

    /// Number 6.
    #[test]
    fn a_backup_that_is_too_big_is_refused_first() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.save();
        let good = tip(&p.repo());
        let big = "x".repeat(files::MAX as usize);
        for (count, body) in [(61, big.as_str()), (20_001, "x")] {
            let names: Vec<String> = (0..count).map(|i| format!("home/.claude/hooks/f{i}.js")).collect();
            let all: Vec<_> = names.iter().map(|n| ("100644", n.as_str(), body)).collect();
            plant(&p.repo(), &all);
            hub.calls();
            let said = p.b.restore_plan().unwrap_err();
            assert!(said.contains("too big"), "{said}");
            assert!(!hub.calls().iter().any(|c| c.contains(" restore ")), "nothing is written out");
            git(&p.repo(), &["update-ref", "HEAD", &good]);
        }
        p.plan();
    }

    /// Number 7.
    #[cfg(windows)]
    #[test]
    fn a_file_that_was_not_restored_is_not_saved_over_its_copy() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        p.put(".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#).save();
        p.put(".claude/hooks/h1.js", "mine").put(".claude/CLAUDE.md", "mine").put(".claude/hooks/new.js", "new").put(".claude.json", "{}");
        let hold = |rel: &str, share: u32| fs::OpenOptions::new().read(true).share_mode(share).open(p.home.join(rel)).unwrap();
        let held = [hold(".claude/hooks/h1.js", 1), hold(".claude.json", 1)];
        let head = p.head();
        let done = p.restore();
        assert_eq!((done.written, &done.failed[..], done.mcp_skipped), (1, &[".claude/hooks/h1.js".to_string()][..], true));
        assert!(done.not_saved.is_some() && done.not_owned.is_none());
        assert_eq!(p.head(), head, "nothing is saved right away");
        let rows = [(".claude/hooks/h1.js".to_string(), Why::NotRestored), (".claude/mcp-servers.json".to_string(), Why::NotRestored)];
        assert_eq!(left(&p), rows);
        drop(held);
        // the looks go on with everything else, also after a start, and when only the time of the file changes
        p.save();
        p.restart();
        thread::sleep(Duration::from_millis(20));
        p.put(".claude/hooks/h1.js", "mine").save();
        assert_eq!(p.saved(".claude/hooks/new.js").as_deref(), Some("new"));
        assert_eq!(p.saved(".claude/hooks/h1.js").as_deref(), Some("hook 1 of a"));
        assert!(p.saved(".claude/mcp-servers.json").unwrap().contains(r#""a""#));
        assert_eq!(left(&p), rows);
        // the user changes one of them, and deletes nothing
        p.put(".claude/hooks/h1.js", "mine, changed").save();
        assert_eq!(p.saved(".claude/hooks/h1.js").as_deref(), Some("mine, changed"));
        assert_eq!(left(&p), rows[1..]);
        // the other one is restored
        let done = p.restore();
        assert_eq!((done.written, done.not_saved, done.mcp_skipped), (1, None, false));
        assert_eq!(left(&p), []);
        assert!(p.saved(".claude/mcp-servers.json").unwrap().contains(r#""a""#));
        // one that was not there does not count as deleted, until it was there again
        p.del(".claude/hooks/h2.js");
        let mut seen = p.b.seen().unwrap();
        seen.held.insert(".claude/hooks/h2.js".into(), Held { gone: true, ..Held::default() });
        p.b.keep(SEEN, &seen).unwrap();
        p.save();
        assert_eq!(p.saved(".claude/hooks/h2.js").as_deref(), Some("hook 2 of a"));
        p.put(".claude/hooks/h2.js", "back").save();
        assert_eq!((p.saved(".claude/hooks/h2.js").as_deref(), left(&p)), (Some("back"), vec![]));
        p.del(".claude/hooks/h2.js").save();
        assert_eq!(p.saved(".claude/hooks/h2.js"), None);
    }

    fn left(p: &Pc) -> Vec<(String, Why)> {
        p.b.look().left_out.into_iter().map(|l| (l.rel, l.why)).collect()
    }

    /// A file that could not be read at the restore is not one that was not there.
    #[cfg(windows)]
    #[test]
    fn a_file_that_could_not_be_read_is_held_once_it_can_be() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        let old = r#"{"mcpServers":{"old":{"command":"x"}}}"#;
        let rows = [(files::MCP_REL.to_string(), Why::NotRestored)];
        for how in ["locked", "half written", "locked, then gone"] {
            let mut p = pc(&d, &hub, &how.replace([' ', ','], "-"));
            p.put(".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#).save();
            p.put(".claude.json", if how == "half written" { &old[..20] } else { old }).put(".claude/CLAUDE.md", "mine");
            let at = p.home.join(".claude.json");
            let lock = (how != "half written").then(|| fs::OpenOptions::new().read(true).share_mode(0).open(&at).unwrap());
            let done = p.restore();
            assert_eq!((done.written, done.mcp_skipped, done.not_saved.is_some()), (1, true, true), "{how}");
            // a look that cannot read it either
            p.save();
            assert_eq!(left(&p), rows, "{how}");
            drop(lock);
            match how {
                "locked, then gone" => drop(p.del(".claude.json")),
                _ => drop(p.put(".claude.json", old)),
            }
            p.save();
            p.save();
            p.restart();
            // Claude Code writes the rest of the file all the time
            thread::sleep(Duration::from_millis(20));
            if how != "locked, then gone" {
                p.put(".claude.json", &old.replacen('{', r#"{"n":1,"#, 1));
            }
            p.save();
            p.save();
            let saved = p.saved(files::MCP_REL).unwrap();
            assert!(saved.contains(r#""a""#) && !saved.contains("old"), "{how}");
            assert_eq!(left(&p), rows, "{how}");
            // the user changes the servers
            p.put(".claude.json", &old.replace("old", "newer")).save();
            p.save();
            assert!(p.saved(files::MCP_REL).unwrap().contains("newer"), "{how}");
            assert_eq!(left(&p), [], "{how}");
        }
    }

    /// GitHub has newer commits of this PC's own backup, and one of their files could not be written here.
    #[cfg(windows)]
    #[test]
    fn a_held_file_does_not_go_over_the_newer_one_on_github() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        for diverged in [false, true] {
            let name = format!("me/mine{diverged}");
            let p = pc(&d, &hub, &format!("p{diverged}"));
            let there = hub.make(&name, "main");
            p.b.connect(Some(&name)).unwrap();
            if diverged {
                // saved here, and not on GitHub yet
                hub.offline.store(true, SeqCst);
                p.put(".claude/hooks/h1.js", "saved here").save();
                assert_eq!(p.saved(".claude/hooks/h1.js").as_deref(), Some("saved here"));
                hub.offline.store(false, SeqCst);
            }
            let before = p.saved(".claude/hooks/h1.js").unwrap();
            hub.edit(&name, &[("home/.claude/hooks/h1.js", Some("newer there")), ("home/.claude/hooks/h0.js", Some("newer there"))]);
            p.put(".claude/hooks/h1.js", "not saved yet").put(".claude/hooks/new.js", "new");
            let lock = fs::OpenOptions::new().read(true).share_mode(1).open(p.home.join(".claude/hooks/h1.js")).unwrap();
            let plan = p.plan();
            assert!(plan.from_github);
            let done = p.restore();
            assert_eq!((&done.failed[..], done.not_saved.is_some()), (&[".claude/hooks/h1.js".to_string()][..], true));
            drop(lock);
            p.save();
            p.save();
            let up = |rel: &str| at(&there, "main", &format!("home/{rel}"));
            assert_eq!(up(".claude/hooks/new.js").as_deref(), Some("new"), "uploaded");
            assert_eq!(up(".claude/hooks/h0.js").as_deref(), Some("newer there"));
            assert_eq!(up(".claude/hooks/h1.js").as_deref(), Some("newer there"), "diverged: {diverged}");
            assert_eq!(p.saved(".claude/hooks/h1.js").as_deref(), Some("newer there"));
            assert_eq!(left(&p), [(".claude/hooks/h1.js".to_string(), Why::NotRestored)]);
            // the user goes back to what was saved here once: that is a change
            p.put(".claude/hooks/h1.js", &before).save();
            p.save();
            assert_eq!(up(".claude/hooks/h1.js"), Some(before));
            assert_eq!(left(&p), []);
        }
    }

    /// The restore was from the copy on this PC, and only then GitHub turns out to be ahead.
    #[cfg(windows)]
    #[test]
    fn a_file_held_offline_does_not_go_over_a_newer_one_on_github() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let there = hub.make("me/mine", "main");
        p.b.connect(Some("me/mine")).unwrap();
        hub.edit("me/mine", &[("home/.claude/hooks/h1.js", Some("newer there"))]);
        hub.offline.store(true, SeqCst);
        p.put(".claude/hooks/h1.js", "mine").put(".claude/hooks/new.js", "new");
        let lock = fs::OpenOptions::new().read(true).share_mode(1).open(p.home.join(".claude/hooks/h1.js")).unwrap();
        assert!(!p.plan().from_github);
        assert!(p.restore().not_saved.is_some());
        drop(lock);
        hub.offline.store(false, SeqCst);
        p.save();
        p.save();
        assert_eq!(at(&there, "main", "home/.claude/hooks/new.js").as_deref(), Some("new"), "uploaded");
        assert_eq!(at(&there, "main", "home/.claude/hooks/h1.js").as_deref(), Some("newer there"));
        assert_eq!(left(&p), [(".claude/hooks/h1.js".to_string(), Why::NotRestored)]);
    }

    /// Number 8.
    #[cfg(windows)]
    #[test]
    fn a_folder_that_became_a_link_during_the_write_is_seen() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        let w = Write { rel: ".claude/hooks/h1.js".into(), before: Some(b"hook 1 of a".to_vec()), after: b"x".to_vec() };
        let at = files::target(&p.b.roots, &w.rel).unwrap();
        assert!(p.b.is_still(&w, &at));
        // the same file, somewhere else
        let (hooks, away) = (p.home.join(".claude/hooks"), d.path().join("away"));
        fs::rename(&hooks, &away).unwrap();
        junction(&hooks, &away);
        assert!(at.is_file() && !p.b.is_still(&w, &at));
    }

    /// Number 10.
    #[test]
    fn copies_are_on_the_disk_before_anything_is_replaced() {
        let (d, hub) = world();
        let mut p = pc(&d, &hub, "a");
        p.put(".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#).save();
        p.b.sync = |_| Err(io::Error::other("the disk is full"));
        for rel in [".claude/CLAUDE.md", ".claude.json"] {
            let was = p.read(rel).unwrap();
            p.put(rel, "{}");
            let files = p.all();
            assert_eq!(p.b.restore(&p.plan().id), Err(NOT_COPIED.into()), "{rel}");
            assert!(p.all() == files);
            p.put(rel, &was);
        }
        // the servers are the last to be written, and their copy is there before the first
        p.b.sync = |f| if f.metadata()?.len() == 2 { Err(io::Error::other("the disk is full")) } else { Ok(()) };
        p.put(".claude/CLAUDE.md", "changed").put(".claude.json", "{}");
        assert_eq!(p.b.restore(&p.plan().id), Err(NOT_COPIED.into()));
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "changed");
    }

    /// Number 11: each of these alone makes it another plan.
    #[test]
    fn refuses_when_something_changed_of_each_kind() {
        let (d, hub) = world();
        let p = pc(&d, &hub, "a");
        p.put(".agents/.skill-lock.json", r#"{"skills":{"s":{"source":"me/skills"},"t":{"source":"me/skills"}}}"#);
        p.put(".claude/settings.json", r#"{"a":1}"#).put(".claude.json", r#"{"mcpServers":{"a":{"command":"x"}}}"#).save();
        p.put(".claude/settings.json", r#"{"b":1}"#).put(".claude.json", r#"{"mcpServers":{"b":{"command":"x"}}}"#);
        let both = |name: &str| {
            p.put(&format!(".agents/skills/{name}/SKILL.md"), "x").put(&format!(".claude/skills/{name}/SKILL.md"), "x");
        };
        let changes: [(&str, &dyn Fn()); 5] = [
            ("servers", &|| {
                p.put(".claude.json", r#"{"mcpServers":{"b":{"command":"y"}}}"#);
            }),
            ("settings", &|| {
                p.put(".claude/settings.json", r#"{"b":2}"#);
            }),
            ("skill calls", &|| both("s")),
            ("skills that are here", &|| {
                p.put(".claude/skills/t/SKILL.md", "x");
            }),
            // a part without a file in the plan
            ("off", &|| {
                p.b.set(Some(Part::ClaudeMemory), false).unwrap();
            }),
        ];
        for (what, change) in changes {
            let id = p.plan().id;
            assert_eq!(p.plan().id, id);
            change();
            let files = p.all();
            assert_eq!(p.b.restore(&id), Err("ECHANGED".into()), "{what}");
            assert!(p.all() == files, "{what}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_restore_that_ends_half_way_says_so() {
        use std::os::windows::fs::OpenOptionsExt;
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        let held = fs::OpenOptions::new().read(true).share_mode(1).open(b.home.join(".claude/hooks/h2.js")).unwrap();
        let (theirs, mine) = (tip(&hub.repo("me/mine")), b.head());
        let done = b.restore();
        // the ones before it and after it are written, and all of them were copied before that
        assert_eq!((done.written, &done.failed[..]), (6, &[".claude/hooks/h2.js".to_string()][..]));
        for i in 0..6 {
            let rel = format!(".claude/hooks/h{i}.js");
            assert_eq!(b.read(&rel).unwrap(), format!("hook {i} of {}", if i == 2 { "b" } else { "a" }));
            assert_eq!(fs::read_to_string(Path::new(&done.copies).join(&rel)).unwrap(), format!("hook {i} of b"));
        }
        assert!(done.not_owned.is_some() && done.not_saved.is_none());
        assert_eq!((b.b.look().decide, tip(&hub.repo("me/mine")), b.head()), (Some(Decide::OtherPc), theirs, mine));
        assert!(!b.all().keys().any(|f| f.to_string_lossy().contains("nova-replace")));
        // a click later all is whole
        drop(held);
        let done = b.restore();
        assert_eq!((done.written, done.failed.len(), done.not_owned), (1, 0, None));
        assert_eq!(b.b.look().decide, None);
        drop(a);
    }

    #[cfg(windows)]
    #[test]
    fn a_cmd_file_is_found_by_name_and_gets_its_arguments() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("nova-stand-in.cmd"), "@echo %*\r\n@exit /b 3\r\n").unwrap();
        let args = ["-y", "skills", "add", "me/skills", "-s", "a.b", "c_d"].map(String::from);
        let r = store::run("nova-stand-in.cmd", &args, d.path().to_str(), &[("PATH", d.path().to_str().unwrap())], 60_000);
        assert_eq!((r.code, r.stdout.replace('"', "").trim()), (Some(3), "-y skills add me/skills -s a.b c_d"), "{}", r.stderr);
    }

    #[test]
    fn without_github_the_copy_on_this_pc_is_used() {
        let (d, hub) = world();
        let (a, b) = two(&d, &hub, pc(&d, &hub, "b"));
        hub.offline.store(true, SeqCst);
        // it is another PC's: there is no copy of it here
        assert!(b.b.restore_plan().is_err());
        a.put(".claude/CLAUDE.md", "saved here only").save();
        a.put(".claude/CLAUDE.md", "broken");
        let p = a.plan();
        assert_eq!((p.from_github, item(&p, ".claude/CLAUDE.md").after.as_str()), (false, "saved here only"));
        // GitHub is back, and still behind: the newer one counts
        hub.offline.store(false, SeqCst);
        assert_eq!(a.plan().id, p.id);
        a.b.restore(&p.id).unwrap();
        assert_eq!(a.read(".claude/CLAUDE.md").unwrap(), "saved here only");
        assert_eq!(at(&hub.repo("me/mine"), "main", "home/.claude/CLAUDE.md").unwrap(), "saved here only");
    }

    #[test]
    fn a_development_build_asks_nobody() {
        let (d, hub) = world();
        let p = bare_pc(&d, &hub, "dev", false);
        p.put(".claude/CLAUDE.md", "rules").save();
        p.put(".claude/CLAUDE.md", "changed");
        p.b.update(|s| (s.repo, s.decide) = (Some("me/mine".into()), Some(Decide::OtherPc))).unwrap();
        hub.calls();
        p.restore();
        assert!(!hub.calls().iter().any(|c| c.starts_with("gh") || c.contains(" fetch ") || c.contains(" push ")));
        assert_eq!(p.read(".claude/CLAUDE.md").unwrap(), "rules");
        assert_eq!(p.b.look().decide, Some(Decide::OtherPc), "that is for a Nova that uploads");
    }

    #[cfg(windows)]
    #[test]
    fn a_second_name_of_a_file_is_refused() {
        use std::os::windows::ffi::{OsStrExt, OsStringExt};
        use windows::{Win32::Storage::FileSystem::GetShortPathNameW, core::PCWSTR};
        let d = tempfile::tempdir().unwrap();
        let long = d.path().canonicalize().unwrap().join("a long name of a file.txt");
        fs::write(&long, "x").unwrap();
        assert!(files::is_own_name(&long) && files::is_own_name(&long.with_file_name("A LONG name of a file.TXT")));
        let wide: Vec<u16> = long.as_os_str().encode_wide().chain([0]).collect();
        let mut buf = [0u16; 1024];
        // SAFETY: a string that ends in 0, and a buffer that knows its length.
        let n = unsafe { GetShortPathNameW(PCWSTR(wide.as_ptr()), Some(&mut buf)) } as usize;
        let short = PathBuf::from(std::ffi::OsString::from_wide(&buf[..n]));
        // a drive may have no short names
        if short.file_name() != long.file_name() {
            assert!(short.is_file() && !files::is_own_name(&short), "{}", short.display());
        }
    }

    #[test]
    fn the_page_gets_camel_case() {
        let p = Plan { id: "1".into(), files: vec![], skills: vec![], refused: 0, skipped: vec![], mcp_skipped: false, skills_refused: 0, from_github: true, off: 0, skills_here: vec![], skills_no_agent: 0, takes_over: true };
        let keys = |v: Value| v.as_object().unwrap().keys().cloned().collect::<Vec<_>>().join(" ");
        assert_eq!(keys(serde_json::to_value(p).unwrap()), "id files skills refused skipped mcpSkipped skillsRefused fromGithub off skillsHere skillsNoAgent takesOver");
        let d = Done { written: 0, skills_failed: vec![], copies: String::new(), failed: vec![], mcp_skipped: false, hooks_failed: false, not_owned: None, not_saved: None, skills_kept: vec![] };
        assert_eq!(keys(serde_json::to_value(d).unwrap()), "written skillsFailed copies failed mcpSkipped hooksFailed notOwned notSaved skillsKept");
        let mut i = Item { rel: "r".into(), part: Part::ClaudeRules, new: true, before: String::new(), after: String::new(), hidden: None, settings: None, commands: vec![], commands_unread: false };
        assert_eq!(keys(serde_json::to_value(&i).unwrap()), "rel part new before after commands commandsUnread");
        for (why, name) in [(Hidden::NotText, "notText"), (Hidden::TooBig, "tooBig"), (Hidden::NoRoom, "noRoom")] {
            i.hidden = Some(why);
            assert_eq!(serde_json::to_value(&i).unwrap()["hidden"], name);
        }
        assert_eq!(serde_json::to_value(Why::NotRestored).unwrap(), "notRestored");
    }
}
