# Backup of the agent setup, in Nova

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The backup is the module [agent_backup](../../../src-tauri/src/agent_backup/mod.rs) and Settings page [part 082](../../../page/script/082-agent-backup.js), tested in [agent-backup.spec.ts](../../../e2e/tests/agent-backup.spec.ts). After the first build the top of the page changed to two tiles (round 100 B), and limits, Change repo and Delete copy were settled: "Backup of the agent setup" in [DECISIONS.md](../../DECISIONS.md) has the current rules on what is saved and uploaded. Steps: [the plan](../plans/2026-12-27-agent-backup.md).

Status: approved by the user on 2026-12-27. Look: round 99 C (`mockups/round99/c-what-is-saved.html`), picked by the user on 2026-12-27.

## Why

The Claude setup is backed up by a script in a separate repo (`claude-config`, `capture.ps1`) that someone has to remember to run. The user works with Claude and Codex only in Nova, so Nova does it by itself. On by default (the user).

## Goals

- Nobody has to remember a backup. Claude and Codex are both covered.
- A new PC gets the setup back from Nova, with no script.
- Nothing secret is uploaded, and a fresh or broken PC never overwrites a good backup.

Not goals: syncing two PCs, backing up chats, projects or Nova's own settings, going back to an older version from Nova (the versions are in the repo's history), other hosts than GitHub.

## Approaches

1. **Built into Nova's Rust backend (chosen, proposed by Claude).** Works for everyone who installs Nova and is tested with it. Costs porting about 650 lines of the script.
2. Nova runs the existing scripts. Less work, but only works on the user's PC and leaves two things to keep in step.
3. Nova asks an agent to do it. Not dependable enough for a backup.

Screens (picked by the user): C, a page listed by agent, over A (rows in Agents) and B (a page with history).

## The page: Settings > AI > Backup

- Switch in the head: backup on or off. On by default.
- Two tiles (round 100 B, picked by the user on 2026-12-27): On this PC (when it last saved, Restore) and On GitHub (the repo and the last upload, or Choose a repo). The repo is chosen in a popup over Settings.
- A row for each problem, only while there is one: files left out (Show file), no Git, GitHub not signed in, upload failed, backup paused.
- One card for each agent, one switch for each part, all on by default:
  - Claude Code: rules and settings (`CLAUDE.md`, `settings.json`, `statusline.js`, MCP servers from `.claude.json`); hooks and mods; own skills, plus the list of installed ones; memory of every project.
  - Codex: rules and settings (`AGENTS.md`, `config.toml`, `rules/`); `hooks.json` and own skills (never `skills/.system`).
- A part turned off is no longer updated. Its last saved copy stays in the backup, and the row says so.
- An agent that is not installed has no card. The demo shows the page with sample data.

## Saving

- The list above is an allow list: nothing else in the two folders is ever read for a backup. `.credentials.json`, `auth.json`, `.env*`, `*.jsonl`, `*.bak*`, `node_modules`, Python's `venv` and cache folders, logs, databases, temporary files, links and junctions are refused as well.
- Nova looks for changes every 5 minutes (sizes and times first, contents only when those differ) and saves once a file is the same in two looks. No work on the page's side.
- Saved with Git, in `<Nova's data folder>\agent-backup`, one commit per save. The layout stays the script's (`home/.claude/...`, now also `home/.codex/...`, home paths as `{{HOME}}`), so the history of `claude-config` goes on. Nova writes only `home/` and its own `nova-backup.json`.
- Every file is checked for keys and passwords first (the script's patterns). A file with a match is left out, its last clean copy stays, the rest is saved, and the page names the file. Files too big to check (over 5 MB) are left out too.
- Over 20,000 files or 300 MB nothing is saved, and the page says so: a restore takes no more either.
- If `CLAUDE.md` and `settings.json` are both gone, or at least 5 files and over 30% are, saving pauses until the user presses Save anyway.

## GitHub

- **Nothing is uploaded before the user chooses a repo.** Nova is public, and memory notes are private. Saving on the PC needs no click. (The user agreed, 2026-12-27.)
- The choice uses the `gh` sign-in. It offers a new private repo `nova-agent-backup`, or one the user picks (here `claude-config`).
- Nova checks that the repo is private before every upload, and stops with a row on the page if it is not. It never force-pushes.
- The first upload to a repo is one new commit with today's files of the parts that are on. What was saved before stays on this PC.
- A backup belongs to one PC. `nova-backup.json` holds a random id, no computer name. When the chosen repo holds another PC's backup, or files the script saved, nothing is uploaded until the user picks Restore or Use this PC from now on. The other PC then stops uploading and says why.

## Restore

- Opens a list: new files, changed files (with Nova's diff), and skills to install again. Nothing changes before Restore is clicked.
- Every file it replaces is copied to `<Nova's data folder>\backups\restore-<time>` first. Files that are only on this PC stay.
- As in the script: `settings.json` is merged, MCP servers already here are kept, the rest is replaced. Installed skills come back with `npx skills@1.12.2 add`, listed before the click. Nova's own hooks are put right afterwards.
- It ends with what to do next: sign in, and open agent windows again.

## Rules it must keep

- The log holds counts, times and states only: no file names, contents or repo names.
- A development build never uploads, and sandbox mode never touches the real folders, Git remotes or `gh`.
- Every delete or replace is the user's click.

## Tests

- Rust: the allow list, refused files, secrets, home paths both ways, the pause, the one-PC rule, private check, merge and restore, all in temporary folders with a stand-in for `gh`.
- One e2e spec for the page (app and demo), run before the installer is built.

## After it ships

- `capture.ps1` and `install.ps1` stay in `claude-config` until the user has seen one backup and one restore preview work. Then the rule about `capture.ps1` leaves the global CLAUDE.md, on the user's yes.
- Version: 0.23.0 in place of 0.22.1, which was built but never committed or published. It becomes the first public Nova and holds the Helm removal too.

## Left to the builder

Module split, the exact wording of the problem rows, and how the restore list looks inside Nova's existing diff window.
