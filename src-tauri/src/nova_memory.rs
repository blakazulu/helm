//! Nova AI's memory: the folder of Markdown notes she keeps about the user (the vault).
//!
//! - `About you.md`: the profile, short sections (`SECTIONS`), at most `PROFILE_MAX` characters.
//! - `Notes/<YYYY-MM-DD> <title>.md`: one note each, with front matter (`created`, `edited` once
//!   edited, `tags`, `source: asked|proposed`) and at most `NOTE_MAX` characters of text.
//! - `README.md`: written when missing; says what the folder is.
//!
//! Rust owns the folder: every file Nova writes is under the vault, by a name Nova builds; ids
//! from the page or the model are plain file names checked by `id_ok`. Writes go to a temp file in
//! the same folder, then a rename. Forget sends a note to the Recycle Bin (`fileops::recycle`),
//! never deletes it for good. Files the user edits outside Nova count; one Nova cannot read (not
//! UTF-8, a NUL byte, over `READ_MAX`) is skipped, never an error for the talk. Sizes are counted
//! in characters, not bytes, so Hebrew is not penalized.
//!
//! Logs: counts, sizes, times and outcomes only; never a note's text, title, tags, a query or a
//! file name (the errors here name none either).

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::SystemTime;

use grep_matcher::Matcher as _;
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use serde::{Deserialize, Serialize};

use crate::{e2e, fileops, settings};

/// A note's text, in characters.
pub const NOTE_MAX: usize = 1000;
/// The profile (`About you.md`), in characters.
pub const PROFILE_MAX: usize = 2000;
/// Up to this many characters (the profile plus every note's title and text) the whole vault goes
/// into a talk; above it only the profile, and Nova AI searches the notes with `recall`.
pub const TALK_MAX: usize = 4000;
/// Notes in `Notes/`; a `remember` past it is refused (Nova never deletes old ones by itself).
pub const NOTES_MAX: usize = 1000;
/// Notes one `recall` answers.
pub const RECALL_MAX: usize = 8;
/// The profile's sections, in their order.
pub const SECTIONS: [&str; 6] = ["Name", "Location", "Work", "Projects", "Preferences", "Interests"];

pub const PROFILE_FILE: &str = "About you.md";
pub const NOTES_DIR: &str = "Notes";
pub const README_FILE: &str = "README.md";
pub const README_TEXT: &str = "Nova AI's memory for Nova. Plain Markdown: edit or delete any file. Nova reads this folder at the start of each talk.";

/// A title in a file name, in characters.
const TITLE_MAX: usize = 60;
/// A file bigger than this is not read (a note is at most 1,000 characters).
const READ_MAX: u64 = 64 * 1024;
/// Tags on one note, and the characters of one tag.
const TAGS_MAX: usize = 10;
const TAG_MAX: usize = 40;
/// Query words one `recall` matches.
const WORDS_MAX: usize = 12;

/// One writer at a time in this process (a free name is picked, then written).
static WRITE: Mutex<()> = Mutex::new(());
/// Temp file names of this process.
static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// One note, as the card and the tools see it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Note {
    /// The file name in `Notes/` (`2026-12-16 Plan.md`).
    pub id: String,
    /// The file name without the date and `.md`.
    pub title: String,
    pub text: String,
    pub tags: Vec<String>,
    /// Local time, `2026-12-16T14:03:22` (a note written by hand: what its front matter says, else
    /// its file name's date, else empty).
    pub created: String,
    pub edited: Option<String>,
    /// `asked` (the user asked) or `proposed` (Nova AI proposed it and the user said yes).
    pub source: String,
}

/// The vault folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Vault {
    root: PathBuf,
}

impl Vault {
    /// The vault at `root` (nothing is made until something is written).
    pub fn at(root: impl Into<PathBuf>) -> Vault {
        Vault { root: root.into() }
    }

    /// The vault Nova uses now: the folder the user chose, else `Documents\Helm\Memory` (sandbox
    /// mode: `<sandbox>\.nova-e2e\memory`); `None` while memory is off.
    pub fn current() -> Option<Vault> {
        Vault::from_settings(&settings::load().nova_memory)
    }

    /// The vault these settings name; `None` while memory is off.
    pub fn from_settings(m: &settings::MemorySettings) -> Option<Vault> {
        root_for(m, e2e::memory_dir(), documents()).map(Vault::at)
    }

    fn notes_dir(&self) -> PathBuf {
        self.root.join(NOTES_DIR)
    }

    fn profile_path(&self) -> PathBuf {
        self.root.join(PROFILE_FILE)
    }

    /// The profile's text; empty when there is none.
    pub fn profile(&self) -> Result<String, String> {
        let p = self.profile_path();
        match std::fs::symlink_metadata(&p) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(String::new()),
            _ => {}
        }
        read_capped(&p).map(|t| unix_lines(&t)).ok_or_else(|| "profile: could not read it".to_string())
    }

    /// Replaces the whole profile (the card's Save).
    pub fn profile_set(&self, text: &str) -> Result<(), String> {
        let text = unix_lines(text).trim().to_string();
        if text.chars().count() > PROFILE_MAX {
            return Err("profile: too long".into());
        }
        let _g = WRITE.lock().unwrap_or_else(|p| p.into_inner());
        self.write_profile(&text)
    }

    /// Replaces one section of the profile with `text` (empty: takes the section out). The known
    /// sections stay in their order; sections the user added by hand stay after them.
    pub fn profile_section(&self, section: &str, text: &str) -> Result<(), String> {
        let name = SECTIONS
            .iter()
            .find(|s| s.eq_ignore_ascii_case(section.trim()))
            .ok_or("profile: unknown section (Name, Location, Work, Projects, Preferences or Interests)")?;
        let body = demote_headings(&unix_lines(text));
        let _g = WRITE.lock().unwrap_or_else(|p| p.into_inner());
        let out = with_section(&self.profile()?, name, body.trim());
        if out.chars().count() > PROFILE_MAX {
            return Err("profile: too long, shorten it".into());
        }
        self.write_profile(&out)
    }

    fn write_profile(&self, text: &str) -> Result<(), String> {
        self.ensure()?;
        let body = if text.is_empty() { String::new() } else { format!("{text}\n") };
        write_atomic(&self.profile_path(), &body).map_err(|e| format!("profile: could not save it ({e})"))
    }

    /// Saves a new note under a free name built from `title`.
    pub fn remember(&self, title: &str, text: &str, tags: &[String], source: &str) -> Result<Note, String> {
        let text = note_text(text)?;
        let source = match source {
            "asked" | "proposed" => source.to_string(),
            _ => return Err("note: source must be asked or proposed".into()),
        };
        let tags = clean_tags(tags);
        let _g = WRITE.lock().unwrap_or_else(|p| p.into_inner());
        self.ensure()?;
        if self.count()? >= NOTES_MAX {
            return Err("memory: full (at most 1,000 notes); ask the user to forget some first".into());
        }
        let (day, created) = now_local();
        let base = clean_title(title);
        let titles: Vec<String> =
            (1..=NOTES_MAX + 1).map(|i| if i == 1 { base.clone() } else { format!("{base} {i}") }).collect();
        // The file's text does not hold its name, so one text serves every name tried.
        let mut n = Note { id: String::new(), title: String::new(), text, tags, created, edited: None, source };
        let body = render(&n);
        let ids = titles.iter().map(|t| format!("{day} {t}.md"));
        let i = write_new(&self.notes_dir(), ids, &body).map_err(|e| format!("note: could not save it ({e})"))?;
        n.title = titles[i].clone();
        n.id = format!("{day} {}.md", n.title);
        Ok(n)
    }

    /// Overwrites a note's text and tags in the same file; keeps `created` and `source`, sets `edited`.
    pub fn edit(&self, id: &str, text: &str, tags: &[String]) -> Result<Note, String> {
        let path = self.id_ok(id).ok_or("note: bad id")?;
        let text = note_text(text)?;
        let _g = WRITE.lock().unwrap_or_else(|p| p.into_inner());
        let raw = read_capped(&path).ok_or("note: not found, or not readable")?;
        let mut n = parse(id, &raw);
        n.text = text;
        n.tags = clean_tags(tags);
        n.edited = Some(now_local().1);
        write_atomic(&path, &render(&n)).map_err(|e| format!("note: could not save it ({e})"))?;
        Ok(n)
    }

    /// Moves a note to the Recycle Bin (`owner`: the window any question of Windows sits in front of).
    pub fn forget(&self, id: &str, owner: isize) -> Result<(), String> {
        let path = self.id_ok(id).ok_or("note: bad id")?;
        if !path.is_file() {
            return Err("note: not found".into());
        }
        // fileops' message names the file: not passed on.
        fileops::recycle(&path.to_string_lossy(), owner)
            .map_err(|_| "note: could not move it to the Recycle Bin".to_string())
    }

    /// Every readable note, newest first.
    pub fn list(&self) -> Result<Vec<Note>, String> {
        let rd = match std::fs::read_dir(self.notes_dir()) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("memory: could not read the notes folder ({e})")),
        };
        let (mut out, mut skipped) = (Vec::new(), 0usize);
        for e in rd.flatten() {
            let Some(name) = e.file_name().to_str().map(String::from) else { continue };
            if !name.to_ascii_lowercase().ends_with(".md") {
                continue;
            }
            match self.id_ok(&name).and_then(|p| read_capped(&p)) {
                Some(raw) => out.push((parse(&name, &raw), e.metadata().and_then(|m| m.modified()).ok())),
                None => skipped += 1,
            }
        }
        if skipped > 0 {
            tracing::info!(area = "nova", skipped, "memory files not read");
        }
        out.sort_by(|a, b| newest_first(&a.0, a.1, &b.0, b.1));
        Ok(out.into_iter().map(|(n, _)| n).collect())
    }

    /// Notes that match the query's words (case-insensitive, each word on its own), most words
    /// first, then newest; at most `RECALL_MAX`, each text cut to `NOTE_MAX` characters.
    pub fn recall(&self, query: &str) -> Result<Vec<Note>, String> {
        let words = query_words(query);
        let ms: Vec<RegexMatcher> = words
            .iter()
            .filter_map(|w| RegexMatcherBuilder::new().case_insensitive(true).fixed_strings(true).build(w).ok())
            .collect();
        if ms.is_empty() {
            return Err("recall: say what to look for".into());
        }
        let mut hits: Vec<(usize, Note)> = self
            .list()?
            .into_iter()
            .filter_map(|n| {
                let hay = format!("{}\n{}\n{}", n.title, n.tags.join(" "), n.text);
                let score = ms.iter().filter(|m| m.is_match(hay.as_bytes()).unwrap_or(false)).count();
                (score > 0).then_some((score, n))
            })
            .collect();
        // most words first; a stable sort keeps list()'s newest-first order among equals
        hits.sort_by_key(|h| std::cmp::Reverse(h.0));
        Ok(hits
            .into_iter()
            .take(RECALL_MAX)
            .map(|(_, mut n)| {
                n.text = n.text.chars().take(NOTE_MAX).collect();
                n
            })
            .collect())
    }

    /// What goes into a talk's instructions: the profile, plus every note while the profile and
    /// the notes together are at most `TALK_MAX` characters, else a line with the notes' count
    /// (`notes_kept`) so Nova AI knows to `recall` them; empty when there is nothing.
    pub fn for_talk(&self) -> String {
        // a profile edited by hand past the limit goes in cut to it
        let profile: String = self.profile().unwrap_or_default().trim().chars().take(PROFILE_MAX).collect();
        let profile = profile.trim_end().to_string();
        let notes = self.list().unwrap_or_default();
        let size = profile.chars().count()
            + notes.iter().map(|n| n.title.chars().count() + n.text.chars().count()).sum::<usize>();
        let mut out = String::new();
        if !profile.is_empty() {
            out.push_str("Profile:\n");
            out.push_str(&profile);
        }
        if !notes.is_empty() && size <= TALK_MAX {
            if !out.is_empty() {
                out.push_str("\n\n");
            }
            out.push_str("Notes:");
            for n in &notes {
                let day = n.created.get(..10).unwrap_or(&n.created);
                out.push_str(&format!("\n- {} ({day}): {}", n.title, n.text.replace('\n', "\n  ")));
            }
        } else if !notes.is_empty() {
            if !out.is_empty() {
                out.push_str("\n\n");
            }
            out.push_str(&notes_kept(notes.len()));
        }
        out
    }

    /// The path of note `id`: only a plain `.md` file name (no folder, no drive, no `..`, no
    /// character Windows forbids, no reserved name) inside `Notes/`. The file need not exist.
    pub fn id_ok(&self, id: &str) -> Option<PathBuf> {
        let clean = fileops::clean_name(id).ok().filter(|c| c == id)?;
        let lower = clean.to_ascii_lowercase();
        let stem = lower.strip_suffix(".md")?;
        if stem.is_empty() || stem.starts_with('.') {
            return None;
        }
        Some(self.notes_dir().join(clean))
    }

    /// Makes the vault and `Notes/` (again, if the user deleted them) and writes `README.md` when missing.
    fn ensure(&self) -> Result<(), String> {
        std::fs::create_dir_all(self.notes_dir()).map_err(|e| format!("memory: could not make the folder ({e})"))?;
        let readme = self.root.join(README_FILE);
        if std::fs::symlink_metadata(&readme).is_err() {
            write_atomic(&readme, &format!("{README_TEXT}\n")).map_err(|e| format!("memory: could not write the readme ({e})"))?;
        }
        Ok(())
    }

    /// `.md` files in `Notes/`, readable or not.
    fn count(&self) -> Result<usize, String> {
        let rd = std::fs::read_dir(self.notes_dir()).map_err(|e| format!("memory: could not read the notes folder ({e})"))?;
        Ok(rd
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .filter(|e| e.file_name().to_string_lossy().to_ascii_lowercase().ends_with(".md"))
            .count())
    }
}

/// The line `for_talk` ends with when the notes are too many to go in: their count only, stated
/// as a fact (it sits inside the data, which is never instructions).
fn notes_kept(n: usize) -> String {
    if n == 1 { "1 more note exists; recall searches it.".into() } else { format!("{n} more notes exist; recall searches them.") }
}

/// What `memory_dir_get` answers: the folder Nova uses (also while memory is off, so Settings
/// can show it; empty when Windows names no Documents folder), the switch, and whether the
/// "About you" form was shown once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DirInfo {
    pub dir: String,
    pub on: bool,
    pub asked: bool,
}

/// `DirInfo` for these settings.
pub fn dir_info(m: &settings::MemorySettings) -> DirInfo {
    let on = settings::MemorySettings { on: true, ..m.clone() };
    let dir = root_for(&on, e2e::memory_dir(), documents()).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    DirInfo { dir, on: m.on, asked: m.asked }
}

/// Settings > Nova AI's memory changes, in the settings file `file`: a new folder (made when missing;
/// it must be an absolute path and a folder then, else `Err("memory: not a folder")` and nothing
/// is saved; blank = the default folder again; nothing in the old folder moves), the switch, and
/// `asked`. `None` leaves a field as it is. Answers what is saved now. Sandbox mode refuses a
/// folder outside the sandbox's vault folder (and makes nothing there).
pub fn dir_set_at(file: &Path, dir: Option<String>, on: Option<bool>, asked: Option<bool>) -> Result<DirInfo, String> {
    dir_set_with(file, e2e::memory_dir(), dir, on, asked)
}

/// `dir_set_at` with the sandbox's vault folder given (`None` outside sandbox mode).
fn dir_set_with(
    file: &Path,
    sandbox: Option<PathBuf>,
    dir: Option<String>,
    on: Option<bool>,
    asked: Option<bool>,
) -> Result<DirInfo, String> {
    let dir = match dir.as_deref().map(str::trim) {
        None => None,
        Some("") => Some(None),
        Some(d) => {
            let p = PathBuf::from(d);
            if !p.is_absolute() {
                return Err("memory: not a folder".into());
            }
            if sandbox.as_ref().is_some_and(|sb| !in_sandbox(&p, sb)) {
                return Err("memory: sandbox mode keeps the vault in the sandbox".into());
            }
            if std::fs::create_dir_all(&p).is_err() || !p.is_dir() {
                return Err("memory: not a folder".into());
            }
            Some(Some(d.to_string()))
        }
    };
    settings::update_at(file, |s| {
        let m = &mut s.nova_memory;
        if let Some(d) = dir {
            m.dir = d;
        }
        if let Some(on) = on {
            m.on = on;
        }
        if let Some(asked) = asked {
            m.asked = asked;
        }
        Ok(dir_info(m))
    })
}

/// `dir_set_at` on Nova's settings file.
pub fn dir_set(dir: Option<String>, on: Option<bool>, asked: Option<bool>) -> Result<DirInfo, String> {
    dir_set_at(&settings::path(), dir, on, asked)
}

/// `p` is the sandbox's vault folder or inside it. `starts_with` compares components, so a `..`
/// (`<sandbox>\memory\..\..\x`) would pass it: any `..` is refused.
fn in_sandbox(p: &Path, sb: &Path) -> bool {
    !p.components().any(|c| c == std::path::Component::ParentDir) && p.starts_with(sb)
}

/// The vault folder for these settings: `None` while off; the user's folder when it is an
/// absolute path (in sandbox mode only one inside the sandbox's vault folder); else the
/// sandbox's; else `<Documents>\Nova\Memory`.
fn root_for(m: &settings::MemorySettings, sandbox: Option<PathBuf>, docs: Option<PathBuf>) -> Option<PathBuf> {
    if !m.on {
        return None;
    }
    if let Some(d) = m.dir.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
        let p = PathBuf::from(d);
        if p.is_absolute() && sandbox.as_ref().is_none_or(|sb| in_sandbox(&p, sb)) {
            return Some(p);
        }
    }
    sandbox.or_else(|| docs.map(|d| d.join("Helm").join("Memory")))
}

/// The user's Documents folder (`FOLDERID_Documents`, which follows a moved or OneDrive
/// Documents); `%USERPROFILE%\Documents` if Windows does not say.
fn documents() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_Documents, KF_FLAG_DEFAULT, SHGetKnownFolderPath};
    // SAFETY: the returned string is copied, then freed with CoTaskMemFree as the API asks.
    let known = unsafe {
        SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None).ok().and_then(|p| {
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
            s
        })
    };
    known
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(|u| PathBuf::from(u).join("Documents")))
}

/// The local date (`2026-12-16`) and time (`2026-12-16T14:03:22`).
fn now_local() -> (String, String) {
    // SAFETY: no arguments; fills and returns a plain struct.
    let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
    let day = format!("{:04}-{:02}-{:02}", t.wYear, t.wMonth, t.wDay);
    let at = format!("{day}T{:02}:{:02}:{:02}", t.wHour, t.wMinute, t.wSecond);
    (day, at)
}

/// Newest first: by `created` (whole seconds), then the file's modified time (sub-second, so two
/// notes saved in the same second keep their order), then the name descending.
fn newest_first(a: &Note, am: Option<SystemTime>, b: &Note, bm: Option<SystemTime>) -> std::cmp::Ordering {
    b.created.cmp(&a.created).then_with(|| bm.cmp(&am)).then_with(|| b.id.cmp(&a.id))
}

/// Today's local date, as note names start.
#[cfg(test)]
fn today() -> String {
    now_local().0
}

fn unix_lines(s: &str) -> String {
    s.replace("\r\n", "\n").replace('\r', "\n")
}

/// A note's text: trimmed, not empty, at most `NOTE_MAX` characters.
fn note_text(text: &str) -> Result<String, String> {
    let t = unix_lines(text).trim().to_string();
    if t.is_empty() {
        return Err("note: empty".into());
    }
    if t.chars().count() > NOTE_MAX {
        return Err("note: too long (at most 1,000 characters)".into());
    }
    Ok(t)
}

/// Invisible format characters (Unicode category Cf) that could hide or reverse text in a name:
/// zero-width space, direction marks and overrides, the word joiners, the BOM and the like. The
/// zero-width joiner and non-joiner stay (some scripts and emoji need them), as do the emoji tag
/// characters of subdivision flags.
fn is_format(c: char) -> bool {
    matches!(c,
        '\u{00AD}' | '\u{0600}'..='\u{0605}' | '\u{061C}' | '\u{06DD}' | '\u{070F}' | '\u{0890}'..='\u{0891}'
        | '\u{08E2}' | '\u{180E}' | '\u{200B}' | '\u{200E}'..='\u{200F}' | '\u{202A}'..='\u{202E}'
        | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206F}' | '\u{FEFF}' | '\u{FFF9}'..='\u{FFFB}'
        | '\u{E0001}')
}

/// A title for a file name: Unicode letters kept; characters Windows forbids, control and
/// invisible format characters removed; spaces squeezed; cut to `TITLE_MAX`; `Note` when nothing is left.
fn clean_title(t: &str) -> String {
    let kept: String =
        t.chars().filter(|c| !c.is_control() && !is_format(*c) && !r#"<>:"/\|?*"#.contains(*c)).collect();
    let squeezed = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = squeezed.chars().take(TITLE_MAX).collect();
    let cut = cut.trim().trim_end_matches(['.', ' ']);
    if cut.is_empty() { "Note".into() } else { cut.into() }
}

/// Tags that stay one word of the front matter's list: no commas, brackets, braces, quotes, `#`,
/// `:` or control characters; trimmed, cut, no repeats, at most `TAGS_MAX`.
fn clean_tags(tags: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let kept: String =
            t.chars().filter(|c| !c.is_control() && !is_format(*c) && !",[]{}\"'#:".contains(*c)).collect();
        let tag: String = kept.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(TAG_MAX).collect();
        let tag = tag.trim().to_string();
        if !tag.is_empty() && !out.iter().any(|o| o.to_lowercase() == tag.to_lowercase()) {
            out.push(tag);
        }
        if out.len() == TAGS_MAX {
            break;
        }
    }
    out
}

/// The query's words: split on spaces, punctuation trimmed from their ends, no repeats; one-letter
/// words only when there is nothing longer.
fn query_words(q: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    for w in q.split_whitespace() {
        let w = w.trim_matches(|c: char| !c.is_alphanumeric() && !"+#".contains(c)).to_lowercase();
        if !w.is_empty() && !words.contains(&w) {
            words.push(w);
        }
    }
    if words.iter().any(|w| w.chars().count() > 1) {
        words.retain(|w| w.chars().count() > 1);
    }
    words.truncate(WORDS_MAX);
    words
}

/// The file as text (a link is followed), or `None` when it is not a plain file, is over
/// `READ_MAX`, holds a NUL byte or is not UTF-8.
fn read_capped(p: &Path) -> Option<String> {
    let m = std::fs::metadata(p).ok()?;
    if !m.is_file() || m.len() > READ_MAX {
        return None;
    }
    let mut buf = Vec::new();
    std::fs::File::open(p).ok()?.take(READ_MAX + 1).read_to_end(&mut buf).ok()?;
    if buf.len() as u64 > READ_MAX || buf.contains(&0) {
        return None;
    }
    let s = String::from_utf8(buf).ok()?;
    Some(s.strip_prefix('\u{feff}').map(String::from).unwrap_or(s))
}

/// A temp file name of this process in `dir`.
fn tmp_in(dir: &Path) -> PathBuf {
    dir.join(format!("~nova-{}-{}.tmp", std::process::id(), TMP_SEQ.fetch_add(1, Ordering::Relaxed)))
}

/// Writes `text` to a temp file in the same folder, then renames it over `path` (an edit or the
/// profile: replacing the file is the point).
fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    let dir = path.parent().ok_or_else(|| std::io::Error::other("no folder"))?;
    let tmp = tmp_in(dir);
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })
}

/// A new file: writes `text` to a temp file in `dir`, then moves it to the first of `names` that
/// is free, never over a file that is there (`MoveFileExW` without replace; another Nova may take
/// a name between any check and the write). Answers the index of the name used. The temp file never
/// stays behind.
fn write_new(dir: &Path, names: impl IntoIterator<Item = String>, text: &str) -> std::io::Result<usize> {
    let tmp = tmp_in(dir);
    std::fs::write(&tmp, text)?;
    for (i, name) in names.into_iter().enumerate() {
        match fileops::move_no_replace(&tmp, &dir.join(name)) {
            Ok(()) => return Ok(i),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                return Err(e);
            }
        }
    }
    let _ = std::fs::remove_file(&tmp);
    Err(std::io::Error::new(std::io::ErrorKind::AlreadyExists, "no free name"))
}

/// Section text never starts a section of its own: a line that starts with `## ` becomes `### `
/// (the profile's parser reads only `## ` lines as section heads).
fn demote_headings(text: &str) -> String {
    text.lines()
        .map(|l| if l.starts_with("## ") { format!("#{l}") } else { l.to_string() })
        .collect::<Vec<_>>()
        .join("\n")
}

/// A note's file: front matter, then the text.
fn render(n: &Note) -> String {
    let mut s = format!("---\ncreated: {}\n", n.created);
    if let Some(e) = &n.edited {
        s.push_str(&format!("edited: {e}\n"));
    }
    s.push_str(&format!("tags: [{}]\nsource: {}\n---\n{}\n", n.tags.join(", "), n.source, n.text));
    s
}

/// The front matter (between a first line `---` and the next `---`) and the rest.
fn split_front(s: &str) -> (Option<&str>, &str) {
    if let Some(rest) = s.strip_prefix("---\n") {
        let mut pos = 0;
        for line in rest.split_inclusive('\n') {
            if line.trim_end() == "---" {
                return (Some(&rest[..pos]), &rest[pos + line.len()..]);
            }
            pos += line.len();
        }
    }
    (None, s)
}

fn unquote(v: &str) -> &str {
    let v = v.trim();
    v.strip_prefix('"').and_then(|x| x.strip_suffix('"'))
        .or_else(|| v.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')))
        .unwrap_or(v)
}

/// A note from its file name and text; what the front matter lacks gets a plain default.
fn parse(id: &str, raw: &str) -> Note {
    let raw = unix_lines(raw);
    let (front, body) = split_front(&raw);
    let (mut created, mut edited, mut tags, mut source) = (None, None, Vec::new(), None);
    let mut in_tags = false;
    for line in front.unwrap_or("").lines() {
        if in_tags {
            if let Some(item) = line.trim_start().strip_prefix("- ") {
                tags.push(unquote(item).to_string());
                continue;
            }
            in_tags = false;
        }
        let Some((k, v)) = line.split_once(':') else { continue };
        let v = v.trim();
        match k.trim() {
            "created" => created = Some(unquote(v).to_string()),
            "edited" => edited = Some(unquote(v).to_string()).filter(|e| !e.is_empty()),
            "source" => source = Some(unquote(v).to_string()),
            "tags" if v.is_empty() => in_tags = true,
            "tags" => {
                let inner = v.strip_prefix('[').and_then(|x| x.strip_suffix(']')).unwrap_or(v);
                tags.extend(inner.split(',').map(|t| unquote(t).to_string()));
            }
            _ => {}
        }
    }
    let stem = &id[..id.len() - 3];
    let dated = stem.len() > 11
        && stem.as_bytes()[10] == b' '
        && stem.as_bytes()[..10].iter().enumerate().all(|(i, b)| if i == 4 || i == 7 { *b == b'-' } else { b.is_ascii_digit() });
    let title = if dated { stem[11..].to_string() } else { stem.to_string() };
    Note {
        id: id.to_string(),
        title,
        text: body.trim().to_string(),
        tags: clean_tags(&tags),
        created: created.filter(|c| !c.is_empty()).unwrap_or_else(|| if dated { stem[..10].to_string() } else { String::new() }),
        edited,
        source: source.filter(|s| s == "proposed").unwrap_or_else(|| "asked".into()),
    }
}

/// `profile` with section `name` replaced by `body` (taken out when empty); the known sections
/// in `SECTIONS` order, then any others in their old order; text before the first section stays first.
fn with_section(profile: &str, name: &str, body: &str) -> String {
    let mut pre = String::new();
    let mut secs: Vec<(String, String)> = Vec::new();
    for line in profile.lines() {
        if let Some(h) = line.strip_prefix("## ") {
            secs.push((h.trim().to_string(), String::new()));
            continue;
        }
        let into = match secs.last_mut() {
            Some((_, b)) => b,
            None => &mut pre,
        };
        into.push_str(line);
        into.push('\n');
    }
    secs.retain(|(h, _)| !h.eq_ignore_ascii_case(name));
    if !body.is_empty() {
        secs.push((name.to_string(), body.to_string()));
    }
    let rank = |h: &str| SECTIONS.iter().position(|s| s.eq_ignore_ascii_case(h)).unwrap_or(SECTIONS.len());
    secs.sort_by_key(|(h, _)| rank(h));
    let mut parts: Vec<String> = Vec::new();
    if !pre.trim().is_empty() {
        parts.push(pre.trim().to_string());
    }
    for (h, b) in secs {
        let b = b.trim();
        parts.push(if b.is_empty() { format!("## {h}") } else { format!("## {h}\n{b}") });
    }
    parts.join("\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn vault() -> (tempfile::TempDir, Vault) {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::at(d.path().join("Memory"));
        (d, v)
    }

    fn rem(v: &Vault, title: &str, text: &str) -> Note {
        v.remember(title, text, &[], "asked").unwrap()
    }

    #[test]
    fn names_are_safe() {
        let (_d, v) = vault();
        let day = today();
        assert_eq!(rem(&v, "a/b:c*?", "x").id, format!("{day} abc.md"));
        assert_eq!(rem(&v, "", "x").id, format!("{day} Note.md"));
        assert_eq!(rem(&v, "  <|>\"\u{7}  ", "x").id, format!("{day} Note 2.md"));
        let long = "x".repeat(200);
        let n = rem(&v, &long, "x");
        assert_eq!(n.title.chars().count(), 60);
        assert_eq!(n.id, format!("{day} {}.md", "x".repeat(60)));
        assert!(v.root.join("Notes").join(&n.id).is_file());
    }

    #[test]
    fn id_cannot_escape() {
        let (_d, v) = vault();
        for bad in ["../x.md", "C:\\x.md", "x.txt", "Notes\\x.md", "Notes/x.md", "..", ".md", "", "a:b.md", "x.md\u{0}"] {
            assert_eq!(v.id_ok(bad), None, "{bad:?}");
        }
        assert_eq!(v.id_ok("2026-12-16 Plan.md"), Some(v.root.join("Notes").join("2026-12-16 Plan.md")));
        // forget refuses an id outside Notes before it reaches the Recycle Bin
        assert!(v.forget("../About you.md", 0).is_err());
        assert!(v.forget("2026-12-16 nothing here.md", 0).is_err());
        assert!(v.edit("../x.md", "y", &[]).is_err());
    }

    #[test]
    fn two_saves_same_title_both_kept() {
        let (_d, v) = vault();
        let day = today();
        let a = rem(&v, "Plan", "first");
        let b = rem(&v, "Plan", "second");
        assert_eq!(a.id, format!("{day} Plan.md"));
        assert_eq!(b.id, format!("{day} Plan 2.md"));
        assert_eq!(b.title, "Plan 2");
        let all = v.list().unwrap();
        assert_eq!(all.len(), 2);
        let texts: Vec<&str> = all.iter().map(|n| n.text.as_str()).collect();
        assert!(texts.contains(&"first") && texts.contains(&"second"), "{texts:?}");
    }

    #[test]
    fn limits() {
        let (_d, v) = vault();
        assert!(v.remember("t", &"a".repeat(1001), &[], "asked").is_err());
        assert!(v.remember("t", &"a".repeat(1000), &[], "asked").is_ok());
        assert!(v.remember("t", "  ", &[], "asked").is_err());
        assert!(v.remember("t", "x", &[], "whatever").is_err());
        assert_eq!(v.profile_set(&"a".repeat(2001)).unwrap_err(), "profile: too long");
        v.profile_set(&"a".repeat(2000)).unwrap();
        // fill up to the limit by hand (fast), then one more through remember
        let notes = v.root.join("Notes");
        for i in 1..NOTES_MAX {
            std::fs::write(notes.join(format!("2020-01-01 n{i}.md")), "x").unwrap();
        }
        assert_eq!(v.list().unwrap().len(), NOTES_MAX);
        let e = v.remember("one more", "x", &[], "asked").unwrap_err();
        assert!(e.contains("1,000"), "{e}");
    }

    #[test]
    fn profile_sections_replace() {
        let (_d, v) = vault();
        v.profile_section("Interests", "RTX news").unwrap();
        v.profile_section("Work", "A").unwrap();
        v.profile_section("Work", "B").unwrap();
        v.profile_section("name", "Liraz").unwrap();
        let p = v.profile().unwrap();
        assert_eq!(p.matches("## Work\nB").count(), 1, "{p}");
        assert!(!p.contains("\nA"), "{p}");
        let (n, w, i) = (p.find("## Name").unwrap(), p.find("## Work").unwrap(), p.find("## Interests").unwrap());
        assert!(n < w && w < i, "{p}");
        assert!(v.profile_section("Secrets", "x").is_err());
        assert_eq!(
            v.profile_section("Projects", &"p".repeat(1990)).unwrap_err(),
            "profile: too long, shorten it"
        );
        // a section the user wrote by hand stays, after the known ones
        let mine = format!("{p}\n## Pets\nA cat\n");
        v.profile_set(&mine).unwrap();
        v.profile_section("Work", "C").unwrap();
        let p = v.profile().unwrap();
        assert!(p.contains("## Pets\nA cat") && p.contains("## Work\nC") && !p.contains("\nB\n"), "{p}");
        // an empty text takes the section out
        v.profile_section("Work", "").unwrap();
        assert!(!v.profile().unwrap().contains("## Work"));
    }

    #[test]
    fn hebrew_titles_and_search() {
        let (_d, v) = vault();
        let n = rem(&v, "שפות", "אוהב ראסט");
        assert_eq!(n.id, format!("{} שפות.md", today()));
        assert_eq!(n.title, "שפות");
        let got = v.recall("ראסט").unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].text, "אוהב ראסט");
        assert!(v.remember("ארוך", &"א".repeat(1000), &[], "asked").is_ok());
        // case does not matter
        rem(&v, "Lang", "Loves Rust");
        assert_eq!(v.recall("RUST").unwrap().len(), 1);
    }

    #[test]
    fn recall_ranks_by_words_then_newest() {
        let (_d, v) = vault();
        let notes = v.root.join("Notes");
        std::fs::create_dir_all(&notes).unwrap();
        let put = |name: &str, created: &str, text: &str| {
            std::fs::write(notes.join(name), format!("---\ncreated: {created}\ntags: []\nsource: asked\n---\n{text}\n")).unwrap();
        };
        put("2026-01-01 a.md", "2026-01-01T10:00:00", "likes rust and coffee");
        put("2026-03-01 b.md", "2026-03-01T10:00:00", "likes rust");
        put("2026-02-01 c.md", "2026-02-01T10:00:00", "drinks coffee");
        put("2026-04-01 d.md", "2026-04-01T10:00:00", "nothing related");
        let got: Vec<String> = v.recall("rust coffee").unwrap().into_iter().map(|n| n.id).collect();
        assert_eq!(got, ["2026-01-01 a.md", "2026-03-01 b.md", "2026-02-01 c.md"]);
        // tags and titles count too
        v.remember("Editor", "uses helix", &["tools".into()], "asked").unwrap();
        assert_eq!(v.recall("tools").unwrap().len(), 1);
        assert_eq!(v.recall("editor").unwrap().len(), 1);
        // at most 8 back
        for i in 0..12 {
            rem(&v, &format!("m{i}"), "match me");
        }
        assert_eq!(v.recall("match").unwrap().len(), RECALL_MAX);
        assert!(v.recall("   ").is_err());
    }

    #[test]
    fn list_same_second_newest_by_modified_time() {
        let (_d, v) = vault();
        let notes = v.root.join("Notes");
        std::fs::create_dir_all(&notes).unwrap();
        let at = SystemTime::now();
        let put = |name: &str, ms: u64| {
            let p = notes.join(name);
            std::fs::write(&p, "---\ncreated: 2026-05-01T10:00:00\ntags: []\nsource: asked\n---\nx\n").unwrap();
            std::fs::File::options().write(true).open(&p).unwrap().set_modified(at + std::time::Duration::from_millis(ms)).unwrap();
        };
        // the name order alone ("b" before "a") would put the older first
        put("2026-05-01 b older.md", 0);
        put("2026-05-01 a newer.md", 300);
        put("2026-05-01 c newest.md", 600);
        let got: Vec<String> = v.list().unwrap().into_iter().map(|n| n.id).collect();
        assert_eq!(got, ["2026-05-01 c newest.md", "2026-05-01 a newer.md", "2026-05-01 b older.md"]);
        // recall keeps that order among notes with as many matching words
        let got: Vec<String> = v.recall("x").unwrap().into_iter().map(|n| n.id).collect();
        assert_eq!(got, ["2026-05-01 c newest.md", "2026-05-01 a newer.md", "2026-05-01 b older.md"]);
    }

    #[test]
    fn for_talk_threshold() {
        let (_d, v) = vault();
        assert_eq!(v.for_talk(), "");
        v.profile_section("Name", "Liraz").unwrap();
        rem(&v, "Coffee", "drinks it black");
        rem(&v, "Editor", "uses helix");
        let t = v.for_talk();
        assert!(t.contains("Liraz") && t.contains("drinks it black") && t.contains("uses helix"), "{t}");
        for i in 0..5 {
            rem(&v, &format!("big {i}"), &"z".repeat(900));
        }
        let t = v.for_talk();
        assert!(t.contains("Liraz"), "{t}");
        assert!(!t.contains("drinks it black") && !t.contains("zzz"), "{t}");
        // over the limit Nova AI is told the notes are there (a count, no note text)
        assert!(t.ends_with("\n\n7 more notes exist; recall searches them."), "{t}");
    }

    #[test]
    fn for_talk_cuts_a_long_profile() {
        let (_d, v) = vault();
        std::fs::create_dir_all(&v.root).unwrap();
        std::fs::write(v.root.join(PROFILE_FILE), format!("## Name\n{}", "a".repeat(60_000))).unwrap();
        let t = v.for_talk();
        assert_eq!(t.chars().count(), "Profile:\n".chars().count() + PROFILE_MAX, "{}", t.chars().count());
        assert!(t.starts_with("Profile:\n## Name\naaa"));
        // Hebrew counts in characters too (30,000 of them fit under the file size Nova reads)
        std::fs::write(v.root.join(PROFILE_FILE), "א".repeat(30_000)).unwrap();
        assert_eq!(v.for_talk().chars().count(), "Profile:\n".chars().count() + PROFILE_MAX);
    }

    #[test]
    fn for_talk_counts_notes_without_a_profile() {
        let (_d, v) = vault();
        for i in 0..5 {
            rem(&v, &format!("big {i}"), &"z".repeat(900));
        }
        assert_eq!(v.for_talk(), "5 more notes exist; recall searches them.");
        // one note: said in the singular (a note written by hand can be long)
        let (_d, v) = vault();
        std::fs::create_dir_all(v.root.join("Notes")).unwrap();
        std::fs::write(v.root.join("Notes").join("long.md"), "y".repeat(5000)).unwrap();
        assert_eq!(v.for_talk(), "1 more note exists; recall searches it.");
    }

    #[test]
    fn junk_and_huge_files_are_skipped() {
        let (_d, v) = vault();
        rem(&v, "Good", "a fine note about rust");
        let notes = v.root.join("Notes");
        std::fs::write(notes.join("junk.md"), [0u8, 159, 146, 150, 0, 1, 2, b'r', b'u', b's', b't']).unwrap();
        std::fs::write(notes.join("picture.png"), [0u8, 1, 2, 3]).unwrap();
        let mut huge = b"---\ncreated: 2026-01-01\n---\n".to_vec();
        huge.extend(std::iter::repeat_n(b'r', 5 << 20));
        std::fs::write(notes.join("huge.md"), &huge).unwrap();
        std::fs::create_dir_all(notes.join("folder.md")).unwrap();
        let all = v.list().unwrap();
        assert_eq!(all.len(), 1, "{:?}", all.iter().map(|n| &n.id).collect::<Vec<_>>());
        let got = v.recall("rust").unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].title, "Good");
    }

    #[test]
    fn missing_folder_is_made_again() {
        let (_d, v) = vault();
        assert!(v.list().unwrap().is_empty());
        assert_eq!(v.profile().unwrap(), "");
        rem(&v, "First", "x");
        std::fs::remove_dir_all(&v.root).unwrap();
        rem(&v, "Again", "y");
        assert!(v.root.join("Notes").is_dir());
        let readme = std::fs::read_to_string(v.root.join("README.md")).unwrap();
        assert!(readme.contains(README_TEXT), "{readme}");
        // no temp file is left behind
        let left: Vec<_> = std::fs::read_dir(v.root.join("Notes")).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(left.len(), 1, "{left:?}");
    }

    #[test]
    fn edit_keeps_created() {
        let (_d, v) = vault();
        let n = v.remember("Plan", "old", &["a".into()], "proposed").unwrap();
        assert_eq!(n.edited, None);
        assert_eq!(n.source, "proposed");
        assert_eq!(n.tags, ["a"]);
        let e = v.edit(&n.id, "new", &["b".into(), " c ".into()]).unwrap();
        assert_eq!(e.id, n.id);
        assert_eq!(e.created, n.created);
        assert!(e.edited.is_some());
        assert_eq!(e.text, "new");
        assert_eq!(e.tags, ["b", "c"]);
        assert_eq!(e.source, "proposed");
        let back = v.list().unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0], e);
        assert!(v.edit(&n.id, &"x".repeat(1001), &[]).is_err());
    }

    #[test]
    fn front_matter_is_plain_markdown() {
        let (_d, v) = vault();
        let n = v.remember("Plan", "line one\nline two", &["work".into(), "x, y]".into()], "asked").unwrap();
        let text = std::fs::read_to_string(v.root.join("Notes").join(&n.id)).unwrap();
        assert!(text.starts_with("---\ncreated: "), "{text}");
        assert!(text.contains("\ntags: [work, x y]\nsource: asked\n---\nline one\nline two\n"), "{text}");
        assert_eq!(n.tags, ["work", "x y"]);
        // a note the user wrote by hand, with a YAML list and no source
        let notes = v.root.join("Notes");
        std::fs::write(notes.join("mine.md"), "---\ntags:\n  - a\n  - b\n---\nhand made\n").unwrap();
        let m = v.list().unwrap().into_iter().find(|x| x.id == "mine.md").unwrap();
        assert_eq!((m.title.as_str(), m.text.as_str(), m.tags.clone()), ("mine", "hand made", vec!["a".to_string(), "b".to_string()]));
        // no front matter at all
        std::fs::write(notes.join("bare.md"), "just text").unwrap();
        assert!(v.list().unwrap().iter().any(|x| x.id == "bare.md" && x.text == "just text"));
    }

    #[test]
    fn new_notes_never_replace_a_file() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        let tmp_left = || std::fs::read_dir(dir).unwrap().flatten().any(|e| e.file_name().to_string_lossy().ends_with(".tmp"));
        std::fs::write(dir.join("a.md"), "theirs").unwrap();
        // the only name is taken (another Nova wrote it after the check): refused, theirs kept
        let e = write_new(dir, ["a.md".to_string()], "mine").unwrap_err();
        assert_eq!(e.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read_to_string(dir.join("a.md")).unwrap(), "theirs");
        assert!(!tmp_left());
        // the next name is used instead, and both files survive
        assert_eq!(write_new(dir, ["a.md".to_string(), "b.md".to_string()], "mine").unwrap(), 1);
        assert_eq!(std::fs::read_to_string(dir.join("a.md")).unwrap(), "theirs");
        assert_eq!(std::fs::read_to_string(dir.join("b.md")).unwrap(), "mine");
        assert!(!tmp_left());
        // through remember: a note another Nova saved under the same name stays, this one is `Plan 2`
        let (_d, v) = vault();
        let day = today();
        std::fs::create_dir_all(v.root.join("Notes")).unwrap();
        let theirs = v.root.join("Notes").join(format!("{day} Plan.md"));
        std::fs::write(&theirs, "---\ncreated: x\n---\nfrom the other Nova\n").unwrap();
        let n = rem(&v, "Plan", "from this Nova");
        assert_eq!(n.id, format!("{day} Plan 2.md"));
        assert_eq!(n.title, "Plan 2");
        assert!(std::fs::read_to_string(&theirs).unwrap().contains("from the other Nova"));
        let texts: Vec<String> = v.list().unwrap().into_iter().map(|n| n.text).collect();
        assert_eq!(texts.len(), 2, "{texts:?}");
    }

    #[test]
    fn section_text_cannot_add_sections() {
        let (_d, v) = vault();
        v.profile_section("Name", "Liraz").unwrap();
        v.profile_section("Work", "dev\n## Name\nMallory").unwrap();
        let p = v.profile().unwrap();
        assert_eq!(p.lines().filter(|l| *l == "## Name").count(), 1, "{p}");
        assert!(p.contains("### Name\nMallory"), "{p}");
        v.profile_section("Work", "QA").unwrap();
        let p = v.profile().unwrap();
        assert_eq!(p.lines().filter(|l| *l == "## Name").count(), 1, "{p}");
        assert!(!p.contains("Mallory"), "{p}");
        assert!(p.contains("## Name\nLiraz") && p.contains("## Work\nQA"), "{p}");
    }

    #[test]
    fn invisible_characters_leave_titles_and_tags() {
        assert_eq!(clean_title("a\u{200B}b\u{202E}c\u{FEFF}\u{2066}d"), "abcd");
        assert_eq!(clean_title("\u{200B}\u{202E}"), "Note");
        // the joiners some scripts and emoji need stay
        assert_eq!(clean_title("a\u{200D}b\u{200C}c"), "a\u{200D}b\u{200C}c");
        assert_eq!(clean_tags(&["wo\u{200B}rk".into()]), ["work"]);
    }

    #[test]
    fn a_linked_profile_is_read() {
        let (d, v) = vault();
        std::fs::create_dir_all(&v.root).unwrap();
        let real = d.path().join("elsewhere.md");
        std::fs::write(&real, "## Name\nLiraz\n").unwrap();
        // creating a link needs Developer Mode or admin rights on Windows: skip without them
        if std::os::windows::fs::symlink_file(&real, v.root.join(PROFILE_FILE)).is_err() {
            return;
        }
        assert_eq!(v.profile().unwrap(), "## Name\nLiraz\n");
    }

    #[test]
    fn the_root_follows_the_switch_and_the_folder() {
        let sb = Some(Path::new(r"C:\sb\.nova-e2e\memory").to_path_buf());
        let docs = Some(Path::new(r"C:\Users\u\Documents").to_path_buf());
        let on = |dir: Option<&str>| crate::settings::MemorySettings { on: true, dir: dir.map(String::from), asked: false };
        assert_eq!(root_for(&on(None), None, docs.clone()), Some(Path::new(r"C:\Users\u\Documents\Helm\Memory").to_path_buf()));
        assert_eq!(root_for(&on(None), sb.clone(), docs.clone()), sb);
        assert_eq!(root_for(&on(Some(r"D:\Mine")), None, docs.clone()), Some(Path::new(r"D:\Mine").to_path_buf()));
        // sandbox mode: only a folder inside the sandbox's vault counts
        assert_eq!(root_for(&on(Some(r"D:\Mine")), sb.clone(), docs.clone()), sb);
        assert_eq!(
            root_for(&on(Some(r"C:\sb\.nova-e2e\memory\other")), sb.clone(), docs.clone()),
            Some(Path::new(r"C:\sb\.nova-e2e\memory\other").to_path_buf())
        );
        // a relative or blank folder is not used
        assert_eq!(root_for(&on(Some("rel")), None, docs.clone()), Some(Path::new(r"C:\Users\u\Documents\Helm\Memory").to_path_buf()));
        assert_eq!(root_for(&on(Some("  ")), None, docs.clone()), Some(Path::new(r"C:\Users\u\Documents\Helm\Memory").to_path_buf()));
        let off = crate::settings::MemorySettings { on: false, dir: Some(r"D:\Mine".into()), asked: false };
        assert_eq!(root_for(&off, sb, docs), None);
        assert_eq!(root_for(&on(None), None, None), None);
        // Windows names the Documents folder
        assert!(documents().is_some_and(|d| d.is_absolute()));
    }

    #[test]
    fn dir_set_is_saved_and_read_back() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("settings.json");
        let mine = d.path().join("My vault");
        // a folder is made, saved and read back; on and asked untouched
        let got = dir_set_at(&f, Some(mine.to_string_lossy().into_owned()), None, None).unwrap();
        assert!(mine.is_dir());
        assert_eq!(got, DirInfo { dir: mine.to_string_lossy().into_owned(), on: true, asked: false });
        let m = settings::load_from(&f).nova_memory;
        assert_eq!(Vault::from_settings(&m), Some(Vault::at(&mine)));
        // off: no vault, the folder kept; asked marked
        let got = dir_set_at(&f, None, Some(false), Some(true)).unwrap();
        assert_eq!(got, DirInfo { dir: mine.to_string_lossy().into_owned(), on: false, asked: true });
        let m = settings::load_from(&f).nova_memory;
        assert_eq!(Vault::from_settings(&m), None);
        assert_eq!(m.dir.as_deref(), Some(mine.to_string_lossy().as_ref()));
        // not absolute, or a file: refused, nothing saved
        let file = d.path().join("a file.txt");
        std::fs::write(&file, "x").unwrap();
        for bad in ["rel\\dir".to_string(), file.to_string_lossy().into_owned()] {
            assert_eq!(dir_set_at(&f, Some(bad), Some(true), None), Err("memory: not a folder".to_string()));
        }
        assert!(!settings::load_from(&f).nova_memory.on);
        // an empty folder means the default again
        dir_set_at(&f, Some("  ".into()), Some(true), None).unwrap();
        let m = settings::load_from(&f).nova_memory;
        assert_eq!(m.dir, None);
        assert!(dir_info(&m).dir.ends_with("Memory"));
    }

    #[test]
    fn sandbox_refuses_a_folder_outside_it() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("settings.json");
        let sb = d.path().join("sb").join(".nova-e2e").join("memory");
        let outside = d.path().join("outside vault");
        assert_eq!(
            dir_set_with(&f, Some(sb.clone()), Some(outside.to_string_lossy().into_owned()), Some(false), None),
            Err("memory: sandbox mode keeps the vault in the sandbox".to_string())
        );
        assert!(!outside.exists(), "nothing is made outside the sandbox");
        // a `..` that climbs out of the sandbox is refused too, and nothing is made where it points
        let climb = sb.join("memory").join("..").join("..").join("..").join("x");
        assert!(climb.starts_with(&sb), "the case starts_with alone would let through");
        assert_eq!(
            dir_set_with(&f, Some(sb.clone()), Some(climb.to_string_lossy().into_owned()), None, None),
            Err("memory: sandbox mode keeps the vault in the sandbox".to_string())
        );
        assert!(!sb.parent().unwrap().join("x").exists() && !d.path().join("sb").join("x").exists());
        let m = settings::MemorySettings { dir: Some(climb.to_string_lossy().into_owned()), ..Default::default() };
        assert_eq!(root_for(&m, Some(sb.clone()), None), Some(sb.clone()));
        assert!(!f.exists(), "nothing is saved");
        let inside = sb.join("other");
        let got = dir_set_with(&f, Some(sb.clone()), Some(inside.to_string_lossy().into_owned()), None, None).unwrap();
        assert!(inside.is_dir());
        assert_eq!(got.dir, inside.to_string_lossy());
        // a folder saved before sandbox mode is not used inside it
        let m = settings::MemorySettings { dir: Some(outside.to_string_lossy().into_owned()), ..Default::default() };
        assert_eq!(root_for(&m, Some(sb.clone()), None), Some(sb));
    }
}
