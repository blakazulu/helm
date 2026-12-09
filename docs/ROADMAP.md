# Roadmap

What to add to Helm next, based on how the user actually works. Built from every Claude Code session on this PC (about 420 session files across 50 projects, 2026-09-14 to 2026-11-26): 4,056 typed prompts plus the shell commands Claude ran for them. Counts below are approximate.

Prior art: the user's own `watch` mod for Claude Code (`~/.claude/mods/watch`) already does several of these inside one Claude session (waiting questions with answers, a ship button, CI, deploys, running items, machine stats, crons). Helm should do the same across all projects and sessions at once. Its `waiting.ts` reads a reply with a model call, so the cockpit reads Claude Code's screen instead; its ship request shaped Hand to Claude.

Every item keeps the Helm rules: works through the `FS` and session interfaces (demo, Claude desktop, Tauri), design changes get mockups first, existing animations stay as they are.

## What the sessions show

| What the user does | How often | Example prompts |
| --- | --- | --- |
| Answers an agent's question with a short reply | ~400 | "yes", "1: yes, 2: a (subagent-driven)", "approved", many relayed by the watch mod |
| Asks whether work is done | ~180 | "status?" (~95 times as a bare word), "what's left?", "is anything running in the background?" |
| Commits, pushes, ships | ~250 | "push", "push all changes - even from other sessions", "Ship X ... finish with the git rev-list 0 0 check" |
| Asks for mockups and picks one | ~100 | "show me 3 mocks", "I like option 1 but needs better animation" |
| Runs and previews local sites | 5,000+ vite and 2,000+ localhost references in commands | "i want to see the onboarding on localhost" |
| Deploys and checks CI | ~70 prompts, 500+ `gh run`, 159 `netlify deploy` | "the builds are running on github?", "Netlify deploy failed" |
| Hands logs to Claude | ~50 | a pasted log folder path, "check the new logs" |
| Watches GPU, RAM, heat; kills processes | ~60 prompts, 500 `Stop-Process`, 250 `nvidia-smi` | "why is my vram so loaded when nothing is happening?", "limit the gpu to 60%" |
| Builds and installs on the phone | ~60 | "build and install on my phone", a pasted address and pairing code (wireless adb pairing) |
| Manages sessions across windows | ~40 | "/compact", "i accidentally closed the session - continue", "continue automatically at 14:01", "move all claude sessions to the new repo" |
| Runs scheduled or repeating jobs | ~30 | "create a /loop that checks every 30 minutes", "when is the next scan?", "backup twice a day" |

## Still open from the first list

Done and removed (2026-12-08): restoring the board after a restart (terminals and `claude --resume`), CI and Netlify status with "Ask Claude why" (`remote.rs`), pasted pictures into agent windows, the cross-project session list in the Claude popover, Send to Claude for mockups, Explorer-style copy and move with progress.

### Sessions
- "Continue at HH:MM": type `continue` into an agent at a set time (used when hitting usage limits).
- Move a session to another folder when a repo is renamed or moved.
- Agent launch flags as a setting (for example the permission mode), so every agent window starts the same way.
- A session list per project, not only the popover across all projects.

### CI and deploy: the actions
- Rerun and cancel a GitHub Actions run from the row.
- Netlify: a Deploy action for sites with auto builds off.

### Logs into agents
- Per project, a list of the newest log files or folders, newest first.
- Drag a log onto an agent window, or "Analyze with Claude", to start the `analyze-user-logs` flow with the path filled in.
- From any terminal: "Send selection to Claude" and "Send last error to Claude", with errors highlighted in the output.

## What a developer would add next

Ordered by how much daily friction each removes.

1. **Test runner tile.** Detect the project's test command, run it in a tile, show pass and fail counts, rerun only the failures, and send a failure with its output to the project's agent. The user runs suites constantly and the CPU budget rule already exists, so the tile can enforce worker limits.
2. **Parallel agents in git worktrees.** Start an agent in its own worktree of the project, show the branches side by side, and merge or discard from the board. Several agents on one repo is the next step up from several projects, and today they trample each other's files.
3. **A "while you were away" digest.** One card after the window has been unfocused for a while: which agents finished, failed or wait for you, which CI runs changed, which deploys went out. Built from state Helm already holds (cockpit, `REM`, jobs), so mostly UI.
4. **Usage and limits view.** Show Claude Code's usage windows and reset times per session in one place and tie them to "Continue at HH:MM", so a limit hit schedules its own resume.
5. **Pre-ship checks.** Ship scans the diff for secrets and large files, runs a configured check command, and warns when a changelog entry is missing, before the commit.
6. **Terminal search and scrollback tools.** Find in a terminal's output, jump between errors, copy the last command's output. Needed for "Send last error to Claude" anyway.
7. **Task runner per project.** `package.json` scripts, `cargo` tasks and saved commands as buttons that open a terminal tile, with the dev-server tile (round 11) as the model.
8. **Pull request from Ship.** After the push, open or update the PR (`gh pr create`) with the changelog entries as the description, and show its review state in the row marks.
9. **Settings and layout export.** One file with settings, shortcuts, saved watches and project conventions, for a new PC or a clean reinstall (the user already backs up the Claude setup the same way).
10. **Crash and hang report.** If Helm or a shell host dies, the next start offers the last log lines (counts only, as the logging rule says) and a one-click report.

## Improve what exists

Ordered by value. Sources: `docs/NOVA-ROADMAP.md`, `docs/STRESS.md`, `docs/TODO.md` and the code.

1. **Split the big files.** The page half is done (2026-12-09): `helm.html` is now 110 part files under `page/`, joined by `tools/stitch.mjs`, and the `html.parts` map in `e2e/areas.json` replaced the old region anchors. The Rust half is done too: `nova_session.rs` is now the folder `src-tauri/src/nova_session/` (`mod.rs`, `rules.rs`, `words.rs`, `handle.rs`, `setup.rs`, `tests.rs`). Phase 2 (lazy loading of parts) waits for the user's decision: startup was measured on a release build (2026-12-10, `e2e/perf/startup.spec.ts`). On a cold start, 864 ms pass from launch to the first terminal output, and 296 ms of that is page script (34%, which breaks the plan's rule). The proposal is still not to lazy-load: only about 27 ms of that is compile time that lazy loading could remove; 40 ms of forced layout and the 178 ms block of startup code in `startReal` stay either way. That block is the first place to look if start must get faster (it was not profiled whether it sets up rarely used features). The 6 largest rarely used features are listed in `docs/DECISIONS.md`. Numbers and reasons in `docs/DECISIONS.md`.
2. **A shippable "Hey Nova" model.** Done for the download: since 2026-12-08 Helm fetches the wake files on first use, and Settings shows their state. Still open: the `hey_nova` model is non-commercial and not shipped, so a commercial Helm needs its own trained model or a commercial engine (`NOVA-ROADMAP`, Later).
3. **Hebrew by voice.** Google hears short Hebrew commands as other languages. A rules line did not help; try a language hint in the session setup or a Hebrew-leaning rung, and measure with the audio eval.
4. **Room in Nova's tool catalog.** The catalog is 18,273 of its 20,000-character budget (2026-12-09). The map (`helm_tool`) already holds the rare tools; each new entry takes room, so watch the number as Nova grows.
5. **Drop file paths from the logs of the sidebar file operations** (rename, delete, new folder, paste, drag and transfer lines). Nova's file tools reuse them, so they break the logging rule today.
6. **A question must not be taken as a request** ("How do I open a terminal?" opens one). The rule is in and the eval has `z-how-open-en` and `z-how-open-he`; the z family was full at checkpoint 3 (2026-12-09). Watch it in real talks.
7. **Release memory after floods and first use.** The renderer holds 984 MB two minutes after a 10-minute flood, and about 49,000 DOM nodes stay alive after first use of Spotlight, the Control center and previews. Not leaks, but cap or release the cached parts. Open: Nova's size also matters (about 590 MB for WebView2 at the default size, 860 MB at 1176 px). A first-use measurement (nodes and memory after each of Spotlight, the Control center and a preview) is not in the repo yet; the 10-minute flood is a stress run and needs the user's yes.
8. **Profile the looping animations on the real app.** Done 2026-12-09: the flowing links under the glass windows were most of the idle CPU (about 55% of one core; 3% with them paused). Settings > Appearance > Link flow now offers 20 or 10 frames a second (26% and 16%); smooth stays the default. Still open: a way to stop the blur redraw under the glass that keeps the smooth look exact, and what Nova costs at rest (about 19 points, GPU canvas work; a calm cheap idle animation is parked in `docs/DECISIONS.md`). Numbers and switches: `docs/ARCHITECTURE.md` (Performance design), `e2e/perf/perf.spec.ts`.
9. **Test a real full disk** (stress only simulated write errors).
10. **Work through the manual checks in `docs/TODO.md`** (UAC, Explorer clipboard, real-mouse drag and drop, real Claude Code, Ship with a real remote). They are the part no test can cover.

## Later and smaller ideas

- Jira for the work projects: open tickets for the repo, start an agent on a ticket, mark done after shipping.
- Project env view: see and set `.env` and Netlify environment variables without pasting secrets into chat.
- A "recently created" list ("where are the mocks?", "where is the doc you created?").
- Hebrew-layout decoder hint for text typed on the wrong keyboard layout.
- Hook warnings (oversized CLAUDE.md, blocked turns) shown as bar notices instead of chat text.
- Handoff for interactive commands an agent cannot run (logins, password prompts): open a real terminal pre-filled with the command, tell the agent when it exits.

## Order and dependencies

The Tauri real mode is done; the items above need Rust commands (process lists, scheduling, git worktrees) added to `src-tauri/src` with a module entry in `e2e/areas.json`. Nova's own next steps are in `docs/NOVA-ROADMAP.md`.
