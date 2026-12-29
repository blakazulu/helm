# Backup of the agent setup: implementation plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The code follows the layers planned here: [files.rs](../../../src-tauri/src/agent_backup/files.rs), [store.rs](../../../src-tauri/src/agent_backup/store.rs) and [restore.rs](../../../src-tauri/src/agent_backup/restore.rs). The first card of Task 4 became two tiles (round 100 B), a first upload holds only today's files, and the whole backup has limits too, not only the 5 MB for a file named here: see "Backup of the agent setup" in [DECISIONS.md](../../DECISIONS.md). Design: [the backup](../specs/2026-12-27-agent-backup-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkboxes.

**Goal:** Nova saves the Claude and Codex setup by itself, uploads it to a private GitHub repo once connected, and restores it.

**Architecture:** A Rust module `src-tauri/src/agent_backup/` in three layers (which files and how they are cleaned; the Git store and GitHub; restore), a 5 minute worker thread, thin commands, and one Settings page part. Git and `gh` run through `crate::remote::Runner`, so tests use a stand-in.

**Tech stack:** Rust (crates already in `Cargo.toml` only; `regex` through what is there, else ask), Git, `gh`, plain page script and CSS, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-agent-backup-design.md`. Behavior to port: `C:\Code\Personal\claude-config\scripts\*.js` (read only; never run them, never write there).

## Global constraints

- **No commits, branches or pushes.** The user commits. Leave changes in the working tree; other uncommitted changes (Helm removal, 0.22.1) are not yours.
- Tests never touch the real `~/.claude`, `~/.codex`, `~/.agents`, `gh` or GitHub: temporary folders and stand-ins, remotes are local bare repos.
- Never print or log contents of the user's real config files. Nova's log gets counts, times and states only: no file names, contents, repo names or URLs.
- Allow list only. Always refused: `.credentials.json`, `auth.json`, `.env`, `.env.*`, `*.jsonl`, names containing `.bak`, `node_modules`, `.git`, links and junctions, `.claude-plugin/types`, `skills/synced`, Codex `skills/.system`.
- Look every 5 minutes. Pause when over 30% of the files are gone, or both `CLAUDE.md` and `settings.json`. Files over 5 MB are left out.
- Nothing is uploaded before Connect GitHub. The repo must be private, checked before every upload. Never force-push.
- A debug build never uploads; sandbox mode never runs `gh` or a remote (`e2e::active()`, `cfg!(debug_assertions)`).
- UI text: no em or en dashes, no emojis, short and plain. New colors work in light and dark.
- CPU: `CARGO_BUILD_JOBS=12`; run `cargo test --lib -- agent_backup::` only, one cargo at a time. No e2e runs by builders. Never stop `nova.exe` or `helm.exe` by name.

## Review focus

1. A file that cannot be read right now (locked, no access): its last saved copy stays, it never counts as deleted. (Task 1, 2)
2. A repo file with a path outside the allow list or with `..`: never restored, never written. (Task 3)
3. Nova killed in the middle of a save (`index.lock` left, half written files): the next look works again. (Task 2)
4. Offline or GitHub failing: saved locally, a problem row, uploaded at a later look. (Task 2)
5. A home path with spaces or Hebrew letters: tokens go both ways without loss; non UTF-8 files are kept byte for byte. (Task 1)

## Files

- Create `src-tauri/src/agent_backup/mod.rs` (state, status, worker), `files.rs` (list, secrets, home tokens), `store.rs` (Git, GitHub), `restore.rs`.
- Modify `src-tauri/src/lib.rs`, `commands.rs`, `e2e/areas.json`.
- Create `page/script/082-agent-backup.js`, `page/style/132-agent-backup.css`; modify `page/order.txt`, `page/script/080-settings-sheet.js`, `page/script/560-function-tauridesktop.js`.
- Create `e2e/tests/agent-backup.spec.ts`. Docs: `CHANGELOG.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md` if it lists this.

### Task 1: What is saved, and cleaning it (`files.rs`)

**Produces:**
```rust
pub struct Roots { pub home: PathBuf, pub claude: PathBuf, pub codex: PathBuf }   // .agents and .claude.json are under home
pub enum Part { ClaudeRules, ClaudeHooks, ClaudeSkills, ClaudeMemory, CodexRules, CodexHooks }  // serde camelCase
pub fn part_of(rel: &str) -> Option<Part>;            // None = not on the allow list; `rel` like ".claude/hooks/a.js"
pub struct Found { pub rel: String, pub abs: PathBuf, pub size: u64, pub mtime: i64 }
pub fn list(r: &Roots, off: &[Part]) -> Listing;      // Listing { files: Vec<Found> sorted by rel, unreadable: Vec<String> }
pub enum Why { Secret, TooBig, Unreadable }
pub enum Clean { Keep(Vec<u8>), Out(Why) }
pub fn clean(r: &Roots, f: &Found) -> Clean;          // scan, then home paths to {{HOME}} / {{HOME_POSIX}} in text files
pub fn to_tokens(text: &str, home: &Path) -> String;
pub fn from_tokens(text: &str, home: &Path) -> String;
```
`.claude.json` gives one made-up file `.claude/mcp-servers.json` (`{"user":..,"projects":..}`, the script's format), never itself. Skills named in `.agents/.skill-lock.json` are not copied; the lock file is, with ClaudeSkills. Codex: `AGENTS.md`, `config.toml`, `rules/**` (rules), `hooks.json`, `skills/**` (hooks). `.toml`, `.rules`, `.css`, `.html`, `.py`, `.sh`, `.yaml`, `.yml` count as text besides the script's list. A root outside `home` (`CLAUDE_CONFIG_DIR`) still maps to `.claude/` and `.codex/`.

- [ ] Tests first: `lists_only_the_allow_list`, `refuses_credentials_links_and_logs`, `parts_turned_off_are_not_listed`, `installed_skills_are_only_a_list`, `mcp_servers_come_without_the_rest`, `every_secret_pattern_is_found` (one built sample for each pattern of `secrets.js`, assembled in the test so no real-looking key is in the source), `over_5_mb_is_left_out`, `tokens_round_trip` (all four spellings of the path; a home of `C:\Users\דנה כהן`; `C:\Users\Dan` leaves `C:\Users\Daniel` alone), `bytes_stay_when_not_utf8`, `a_locked_file_is_unreadable_not_gone`.
- [ ] See them fail, implement, see them pass, `cargo clippy` clean for the module.

### Task 2: Saving and GitHub (`store.rs`, `mod.rs`)

**Consumes:** Task 1. **Produces:**
```rust
pub struct State { on: bool /*true*/, off: Vec<Part>, pc: String, repo: Option<String>, branch: String,
  saved_at: i64, uploaded_at: i64, left_out: Vec<LeftOut>, trouble: Option<Trouble>, decide: Option<Decide> }  // <data>/agent-backup.json
pub enum Trouble { NoGit, NoGh, SignedOut, NotPrivate, UploadFailed, FilesGone, OtherPc }
pub enum Decide { OtherPc, Script }
pub struct Backup { .. }   // new(roots, data_dir, runner, may_upload: bool)
impl Backup {
  pub fn look(&self) -> Status;                         // what the page shows; camelCase
  pub fn tick(&self) -> Result<(), String>;             // one look for changes; one at a time (a mutex)
  pub fn set(&self, part: Option<Part>, on: bool) -> Result<Status, String>;   // None = the whole backup
  pub fn save_anyway(&self) -> Result<Status, String>;
  pub fn connect(&self, repo: Option<&str>) -> Result<Status, String>;          // None = make private nova-agent-backup
  pub fn use_this_pc(&self) -> Result<Status, String>;
}
```
- Repo in `<data>/agent-backup`, written only in `home/` and `nova-backup.json` (`{"pc":"<random id>","v":1}`). Git always runs with hooks and signing off, `core.autocrlf=false`, `core.longpaths=true`, `GIT_TERMINAL_PROMPT=0`; the user's name and email when set, else `Nova <nova@localhost>`. Commit message `Agent setup <YYYY-MM-DD HH:MM>`. Upload signs in through `gh auth git-credential`.
- A file is saved when size, time and content are the same in two looks. A file is removed from the backup only when its part is on, its folder could be read, and it is gone in two looks.
- Connecting a repo that has commits: fetch; with no `nova-backup.json` and a `home/`, `decide = Script`; with another id, `decide = OtherPc`; nothing is uploaded or changed there until `use_this_pc` or a restore. `use_this_pc` keeps the old local commits at `refs/nova/before-connect`, goes on from the remote's default branch, saves and uploads. A repo with commits but no `home/` is refused.
- Before each upload: private check, fetch, and the id still ours, else `Trouble::OtherPc` and no upload.
- `start()` in `lib.rs`: first look 60 s after start, then every 5 minutes, on its own thread; nothing in sandbox mode.

- [ ] Tests first: `the_first_save_needs_two_looks`, `no_change_makes_no_commit`, `a_secret_is_left_out_and_its_clean_copy_stays`, `a_part_turned_off_keeps_its_copy`, `an_unreadable_file_keeps_its_copy`, `pauses_when_a_third_is_gone_until_save_anyway`, `nothing_is_uploaded_before_connect`, `a_public_repo_is_never_uploaded_to`, `connects_to_an_empty_repo`, `goes_on_from_the_scripts_repo` (only `home/` and `nova-backup.json` change, old commits stay), `another_pc_stops_uploading`, `offline_saves_and_uploads_later`, `goes_on_after_a_kill` (stale `index.lock`, a half written file), `a_repo_without_a_backup_is_refused`, `a_debug_build_never_uploads`.
- [ ] See them fail, implement, see them pass, clippy.

### Task 3: Restore (`restore.rs`)

**Consumes:** Tasks 1 and 2. **Produces:**
```rust
pub struct Plan { pub id: String, pub files: Vec<Item>, pub skills: Vec<SkillSource>, pub refused: usize }
pub struct Item { pub rel: String, pub part: Part, pub new: bool, pub before: String, pub after: String, pub binary: bool }
pub struct Done { pub written: usize, pub skills_failed: Vec<String>, pub copies: String }
impl Backup { pub fn restore_plan(&self) -> Result<Plan, String>; pub fn restore(&self, id: &str) -> Result<Done, String>; }
```
- From the connected repo's newest commit, else the local one. `id` covers that commit and the live files; `restore` refuses with `ECHANGED` when either moved since the plan.
- `settings.json` and MCP servers merge as in `settings-merge.js` and `mcp-config.js`; the rest is replaced. Same content is not listed. Every replaced file is copied to `<data>/backups/restore-<time>/` first; all reading and parsing is done before the first write; writes use `replace::write_atomic`.
- `skills` lists `npx -y skills add` calls as `skills-restore.js` builds them, sources checked against `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`, names against `^[A-Za-z0-9._-]+$`, run without a shell string.
- Afterwards: `decide` is cleared and this PC owns the backup; Nova's own hooks are put right through `agents` and `codexhooks`.

- [ ] Tests first: `lists_new_and_changed_only`, `nothing_changes_before_restore`, `settings_are_merged`, `live_mcp_servers_win`, `copies_what_it_replaces`, `files_only_here_stay`, `refuses_paths_outside_the_allow_list` (`.claude/../../evil`, `.codex/auth.json`, `.ssh/config`, `C:/x`, a link in the target folder), `refuses_when_something_changed`, `bad_json_changes_nothing`, `skill_sources_are_checked`.
- [ ] See them fail, implement, see them pass, clippy.

### Task 4: The page

**Consumes:** `Status`, `Plan`, `Done`. Commands (thin, through `blocking` and `timed_with`): `agent_backup_look`, `_set`, `_save_anyway`, `_repos` (existing `clone::repos`, private ones only), `_connect`, `_use_this_pc`, `_restore_plan`, `_restore`.

- Section `backup` ("Backup", group AI, after Agents) as in `mockups/round99/c-what-is-saved.html`, built from the existing `pf-` rows and `.switch`; head switch as Nova AI's. Texts of the parts and cards are the mockup's. An off part: "Not updated. The last saved copy stays."
- First card: "Saved 4 minutes ago" / "Private GitHub repo <name>" with Restore; before connecting "On this PC only" with Connect GitHub (a small list: "New private repo", then the user's private repos). `decide` shows Restore and Use this PC from now on.
- Problem rows (orange title, one line, one button at most): files left out (Show file selects it in Explorer), no Git, no `gh`, signed out, not private, upload failed, files gone (Save anyway), other PC (Use this PC from now on).
- Restore opens Nova's existing diff view over the list; buttons Restore and Cancel; afterwards "Restored. Sign in to Claude and Codex if asked, and open their windows again."
- The demo shows the mockup's data; its switches work, Restore shows a sample list and changes nothing.
- The settings search finds it: backup, restore, github, claude-config, new pc.

- [ ] `agent-backup.spec.ts` (`@settings @agents`): the page and its switches (shared); in the app, a sandbox with a stand-in setup shows "On this PC only", a left-out file is named, and a restore puts a changed file back only after the click.
- [ ] `node e2e` tag check (`npm run check:tags`), `node --test` page checks, module and page in `areas.json`.
- [ ] Changelog under Unreleased, a DECISIONS section (page C over A and B, on by default, one click before uploading, one PC for each backup), ARCHITECTURE entry.

### Task 5: Finish (the main session)

- [ ] Whole review, version 0.23.0 (merging the unpublished 0.22.1 entry), `cargo test`, clippy, `e2e:affected` after telling the user, build, installer path to the user.
- [ ] With the user: connect `claude-config`, see one upload and one restore preview.
