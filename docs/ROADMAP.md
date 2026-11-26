# Roadmap

What to add to Helm next, based on how the user actually works. Built from every Claude Code session on this PC (about 420 session files across 50 projects, 2026-09-14 to 2026-11-26): 4,056 typed prompts plus the shell commands Claude ran for them. Counts below are approximate.

Prior art: the user's own `watch` mod for Claude Code (`~/.claude/mods/watch`) already does several of these inside one Claude session (waiting questions with answers, a ship button, CI, deploys, running items, machine stats, crons). Helm should do the same across all projects and sessions at once. Reuse its parsing logic (`waiting.ts`, `ship.ts`, `poll.ts`) where it fits.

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
| Hands logs to Claude | ~50 | "c:\Code\Work\sh-overwolf\logs\2026-11-04_14-55-53", "check the new logs" |
| Watches GPU, RAM, heat; kills processes | ~60 prompts, 500 `Stop-Process`, 250 `nvidia-smi` | "why is my vram so loaded when nothing is happening?", "limit the gpu to 60%" |
| Builds and installs on the phone | ~60 | "build and install on my phone", "192.168.7.5:43121 712030" (wireless adb pairing) |
| Manages sessions across windows | ~40 | "/compact", "i accidentally closed the session - continue", "continue automatically at 14:01", "move all claude sessions to the new repo" |
| Runs scheduled or repeating jobs | ~30 | "create a /loop that checks every 30 minutes", "when is the next scan?", "backup twice a day" |

## Phase 1: the agent cockpit (highest value)

The user runs many Claude sessions in parallel and spends most of their typing on three things: answering, asking for status, and pushing. Helm already hosts the agents, so it is the natural place for all three.

### 1. "Needs you" inbox and answer chips
- Detect when an agent window is waiting on the user: a question with numbered or lettered options, a yes/no, a permission prompt, or plain idle after a question.
- Show it on the agent window, its bar button (a distinct "waiting" state next to working and idle) and in one inbox listing every waiting agent across projects.
- Render the options as buttons; one click types the answer into that session. Quick buttons for "yes", "continue", "do it", and "yes to all" for multi-part questions ("1: yes, 2: yes").
- Source of truth: Claude Code hooks (`Notification`, `Stop`) writing a small state file per session that Helm watches, with output parsing as a fallback. The watch mod's `waiting.ts` already parses options.

### 2. Live status per agent, so "status?" is never needed
- On each agent window and bar button: elapsed time, the current task or todo item, the last meaningful output line, and context used.
- Desktop notification (and a ping on the bar) when an agent finishes, fails, or starts waiting. Option to mute per window.
- A "Running" panel: every agent, subagent, background command, dev server and long script, with elapsed time and a stop button.
- Hide keep-alive sessions (the Prism keeper that only receives "hi") from counts and notifications.

### 3. Ship button per project
- Sidebar project rows gain ahead/behind counts against origin and a dirty count (already have changes).
- One Ship action that follows the repo's push convention from the global CLAUDE.md (songhunt master to staging with the version bump hook, `poc` main to staging, `aiemd_platform`/`home` main to dev, ScalpelPDF's push-twice hook, main-only repos).
- Checklist with live steps: changelog has an `[Unreleased]` entry, commit, push, merge to the second branch, push again, final `git rev-list --left-right --count` showing `0 0` as a green check.
- "Push all": ship every project with changes, including edits from other sessions, after all agents in it are idle.
- Two modes: run the steps directly, or hand them to an agent window (like the watch mod's ship request) when judgment is needed.

## Workspace basics (requested by the user)

Visual items here need mockups and a pick before building.

### File previews for more types
Today Preview covers Markdown and images only (`fileView`). Add, in peek and pinned windows:
- **Images:** zoom and pan, fit / actual size, checkerboard behind transparency, size and dimensions; SVG, WebP, GIF, ICO too.
- **Video and audio:** a player (mp4, webm, mov, mp3, wav), with scrubbing and frame size; covers the Voice Studio and render outputs.
- **PDF:** page view with page thumbnails, zoom and search (pdf.js from a CDN the CSP allows).
- **Documents:** Word (`.docx`) rendered read-only (for example mammoth.js), HTML files rendered in a sandboxed frame (mockups), Markdown as today.
- **Sheets:** CSV, TSV and Excel (`.xlsx`, through SheetJS) as a scrollable table with sticky headers, sheet tabs, column widths and sort; large files load the first rows first.
- Binary files over the size limit keep "Open in its app".
- Real mode reads binary files through `FS.load` as data URLs or blob URLs; the Tauri backend may need a streaming read for large videos.

### Sidebar: resizable and collapsible
- Drag the sidebar's edge to change its width (with a minimum and maximum), double-click the edge to reset; the width is remembered (`store`, keeping the `canvas-terminal-*` key prefix).
- Collapse it to a thin rail (or hide it fully) with a button and a hotkey; the board takes the space, and windows spring to the new edge.
- Hovering the collapsed rail can peek the sidebar over the board without changing the layout.

### Custom scrollbars everywhere, one per window
Today only some parts have a styled scrollbar (the editor, Markdown preview, diff, sidebar list, and xterm's own); the rest use the default one or hide it.
- One Helm scrollbar look for every scrollable area: sidebar, file views (edit, preview, diff, and the new PDF, sheet and document previews), menus and sub-menus, Settings, the inbox and panels, the bar's Files dropdown, dialogs. Thin and see-through at rest, wider and brighter on hover or drag, fading out when idle; it matches the terminal scrollbar so everything feels like one app.
- Every open window scrolls on its own when its content does not fit: its own scrollbar inside its glass frame, never a page-level scroll, and scrolling one window never moves another or the board.
- Wheel and trackpad scroll go to the window under the pointer, with rubber-banding at the ends to match the window springs.
- Horizontal scrollbars where content is wide (diffs, sheets, long lines with wrap off).
- Built with CSS (`scrollbar-width`, `::-webkit-scrollbar`, which WebView2 supports) plus a small shared overlay only where CSS cannot do the fade or the hover growth; no per-scroll-event DOM work (performance rule).

### Search: file names and file contents, both very fast
- **File name search (`Shift` pressed twice):** a popup over the board with a search box. Fuzzy match on file names and paths across the sidebar root (`C:\Code`), results as you type, highlighted matched letters, chip icons and the project name per result. Enter peeks the file, `Ctrl+Enter` pins it, arrows move, `Esc` closes. Recently opened files show first before typing. The double press must be two quick `Shift` taps with no other key in between, and must not fire while typing in a terminal (only when the terminal is not focused, or make it a setting).
- **Search in files (`Ctrl+Shift+F`):** the sidebar switches from the file tree to a search view: query box with match case, whole word and regex toggles, include / exclude globs, and a scope (whole root, one project, one folder from right-click). Results group by file with the matching lines and a count; clicking a line peeks the file scrolled to that line with the match highlighted. `Esc` or the same hotkey returns to the tree.
- **Speed is the main requirement:**
  - File names: an in-memory index of every path under the root, built once in Rust at startup (skipping `.git`, `node_modules`, build folders and `.gitignore`d files) and kept current by the file watcher, so each keystroke searches memory only and answers in a few milliseconds even for hundreds of thousands of files.
  - Contents: run in Rust with ripgrep's own crates (`ignore` for parallel, gitignore-aware walking, `grep-searcher` / `grep-regex`), across all CPU cores, skipping binary and very large files. Results stream to the page in batches as they are found, a new keystroke cancels the running search, and typing is debounced lightly (about 100 ms).
  - The page renders results with a virtualized list, so thousands of hits never build thousands of DOM rows.
  - Claude desktop mode (no Rust): fall back to `rg` through `childProcess.exec` when it is installed, otherwise a slower JS walk. Demo mode searches the in-memory `FILES`.

### Hotkeys
Today: `Ctrl+S` save, `Ctrl+Shift+C` copy in terminals, `Ctrl+Shift+T` new terminal, `Ctrl` `+` / `-` / `0` text size. Add:
- Toggle sidebar, new Claude window, close window, fold / fill window.
- Next and previous window, jump to window 1 to 9 (matching bar order), focus the "needs you" inbox.
- Arrange layouts (grid, side by side, stacked, cascade, focus).
- `Shift` twice: file name search; `Ctrl+Shift+F`: search in files (see Search below).
- Settings, and a hotkey cheat sheet (`Ctrl+/`).
- A Hotkeys page in Settings to see and change them; hotkeys must not steal keys a terminal needs (`Ctrl+C`, `Ctrl+D`, `Ctrl+R` and the like stay with the shell while a terminal has focus).

## Phase 2: the dev loop around the agents

### 4. Sessions: history, resume, move, continue later
- Per project, list past Claude sessions (from `~/.claude/projects/*/*.jsonl`) with date, first prompt and size; open one with `claude --resume <id>` in a new agent window.
- Restore the board after a restart: reopen each project's terminals and agents where they were.
- "Continue at HH:MM": type `continue` into an agent at a set time (used when hitting usage limits).
- Move a session to another folder when a repo is renamed or moved.
- Agent launch flags as a setting (for example the permission mode), so every agent window starts the same way.

### 5. Dev servers and preview window
- Detect running dev servers (vite, `http.server`, `npm run dev`) per project with their ports; one-click open, restart, and "kill whatever holds this port".
- A preview window on the board: a live web view of a localhost URL with phone, tablet and desktop widths, reload on save.
- Mockup viewer: open an HTML mockup file (or a folder of them) side by side, and send the chosen option back to the agent that made them.
- QR code of the LAN URL for testing on the phone.

### 6. CI and deploy status
- Per project: last GitHub Actions run (`gh run list`), state and duration, live while running; rerun and cancel.
- Netlify: last deploy state and time, link to the live site; a Deploy action for sites with auto builds off.
- On failure: "Ask Claude why" sends the failed log to an agent window in that project.

### 7. Logs into agents
- Per project, a list of the newest log files or folders (sh-overwolf and songhunt log folders, diagnostics files), newest first.
- Drag a log onto an agent window, or "Analyze with Claude", to start the `analyze-user-logs` flow with the path filled in.
- From any terminal: "Send selection to Claude" and "Send last error to Claude", with errors highlighted in the output.
- Drop or paste an image into an agent window to pass its path (screenshots and phone photos come up often).

## Phase 3: the machine and the long jobs

### 8. Machine strip
- CPU, RAM, GPU load, VRAM and temperatures in the bar or a small window; the top processes by VRAM and RAM with a kill button.
- GPU power cap presets (for example 60% and 90% through `nvidia-smi -pl`) for training and generation runs that make the PC unusable.
- "What is locking this folder" when a delete fails.

### 9. Android device panel
- Connected devices (`adb devices`), saved wireless pairings (IP, port, code), connect in one click.
- Build and install the latest APK for the project, logcat tail in a terminal window, pull files from the phone.

### 10. Scheduled jobs and watches
- One list of everything scheduled: Claude `/loop` and cron tasks, Windows scheduled tasks the user created, project bots (job-hunter scans).
- Next run, last result, run now, pause, and the log of the last run.
- Watch tiles: run a command every N minutes (a PR's state, a store review status) and ping when the output changes.

## Later and smaller ideas

- Jira for the work projects: open tickets for the repo, start an agent on a ticket, mark done after shipping.
- Project env view: see and set `.env` and Netlify environment variables without pasting secrets into chat.
- A "recently created" list ("where are the mocks?", "where is the doc you created?"); search itself is under Workspace basics.
- Hebrew-layout decoder hint for text typed on the wrong keyboard layout.
- Hook warnings (oversized CLAUDE.md, blocked turns) shown as bar notices instead of chat text.
- Handoff for interactive commands an agent cannot run (logins, password prompts): open a real terminal pre-filled with the command, tell the agent when it exits.
- Safe copy tile for large moves (robocopy with progress and a free-space check).

## Order and dependencies

1. Finish the Tauri real mode in `docs/TODO.md` first; most items need Rust commands (file watching, process lists, notifications).
2. Phase 1 needs a reliable agent state signal. Start with the hooks-based state file (item 1), since items 1 and 2 both use it.
3. Item 3 (Ship) only needs git through `childProcess.exec` and works in both real modes.
4. Workspace basics need no backend work beyond binary file reads, so they can go in alongside any phase; hotkeys and the sidebar are the quickest wins.
5. Phases 2 and 3 are independent of each other and can be picked in any order.
