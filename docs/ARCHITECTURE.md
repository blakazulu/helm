# Architecture

Helm is one file, `helm.html`: a `<title>`, one `<style>`, the artifact manifest tag, two xterm scripts from jsdelivr, the markup, and one inline script. This document walks through that script in the order it runs.

## Runtime: the artifact `desktop` capability

The artifact is published with `capabilities: {desktop: {}}` and a manifest tag asking for `["full-access"]`. At startup `boot()` calls `claude.use('desktop')`:

| Where the page runs | What `desktop` holds | What Helm does |
| --- | --- | --- |
| Browser, artifact panel, local preview | nothing, or only `install` | Demo mode, plus an "Install as app" banner when `install.state()` is `"available"` |
| Installed app, access not granted yet | full API | Gate card: **Allow access** asks for `full-access` (from the click) |
| Installed app with access | full API | `startReal()` |

APIs used in real mode: `fs` (readdir, stat, exists, readFile, writeFile), `pty.spawn` (shells, node-pty shaped), `childProcess.exec` (git, `where`, `reg query`, `net session`), `shell.openPath`, `os` (homedir, platform), `window.setOptions` (same options every time or the page reloads), `app.dock.setIcon` (the drawn Fleet icon), `permissions`.

## Two worlds, one interface

`FS` and the session factories start as the demo versions and are replaced in `startReal()`:

| Interface | Demo | Real |
| --- | --- | --- |
| `FS.list / load / orig / write / parent / norm / sep / home` | `demoFS` over `FILES` / `ORIG` (sample `~/Code` with nebula-app, orbit-api, pixel-notes, scripts) | desktop fs; `orig` via `git show HEAD:path` |
| `makeSession(cwd, cols, rows, shell)` | `demoSession`: fake shell (ls, cd, cat, git status, npm run) | `desktop.pty.spawn` of the chosen shell, through `sudo` when admin is on, wrapped by `withActivity` |
| `makeAgent(...)` | `demoAgent`: scripted Claude that edits a sample file | a shell session that types `claude` after the first output |
| changes | `demoChanges()` from `FILES` vs `ORIG` | `git status --porcelain=v1 -uall` per project |

Sessions expose `onData / onState / onExit / onError / write / resize / kill` (+ `type` in demo). `onState` drives the busy/idle dots: demo sessions report it directly; real ones are "busy" while output flows and "idle" 1.2 s after it stops.

## Board and windows

- `makeWindow({kind,...})` creates every window: title bar with traffic lights (close / fold / fill), drag (1:1 with grab offset, rubber-banded edges, momentum projection, springs with damping 1, or 0.8 after a fling), corner resize, double-click to fill. Windows live in `tiles[]`.
- `createTerm()` adds xterm.js (+ fit addon) for kinds `term` and `agent`, the shell label and ADMIN tag, path drops (quoted path), text drops (in-window Cancel / Paste popup), and an optional `run` command typed after the first output.
- `openFileTile()` adds a `file` window around a `fileView`.
- `drawLinks()` draws the dotted SVG curves between `t.link` pairs. `arrange(mode)` lays all windows out (grid, cols, rows, cascade, focus) with springs.

## Files

`fileView(path, opts)` is shared by the peek overlay and pinned windows. It loads through `FS.load` (text, image as data URL, binary, too large), and shows:

- **Edit:** a transparent `<textarea>` over a highlighted `<pre>` (`hl()`, regex highlighters for C-like, hash-comment and Markdown files) with a line gutter. Tab inserts two spaces, `Ctrl+S` saves (CRLF files stay CRLF). `v.caret` remembers the cursor for `insertText`.
- **Preview:** `mdHtml()` for Markdown, or the image.
- **Diff:** `diffLines()` (trimmed LCS, long unchanged runs folded) turned into side-by-side rows by `sideRows()`.

`openPeek` / `closePeek` handle the overlay; closing or switching a dirty view goes through `askSave`. `askChoice(title, body, buttons, host)` is the one dialog; `host` = a window element puts it inside that window.

## Projects and changes

`REPOS` maps each git project to `{top, branch, chg}`. Projects are found from the root (`git rev-parse --show-toplevel`) and from any listed folder that holds `.git` (`findRepos`, at most 80 folders per listing). `refreshChanges()` runs every 4 s but only checks *active* projects (`activeRepos()`: the root's repo, project rows visible in the sidebar, projects with a window or the peek in them), each when due: 4 s if a terminal in it is working, 15 s otherwise and only while Helm has focus, never while hidden. `refreshSoon()` checks a project 400 ms after one of its terminals goes from working to idle; focus and visibility changes check due projects right away; saves call `refreshFor()`. `refreshRepo()` parses porcelain output and stats up to 60 files for mtimes so edits to already-changed files still glow. In the Tauri app this is one Rust call (`git_status`: `git --no-optional-locks -c core.quotepath=false status --porcelain=v1 -uall`, parsed and statted in Rust; no index rewrite, UTF-8 names), project discovery is one `find_repos` call, and a `notify` file watcher (300 ms debounce, `src-tauri/src/watch.rs`) watches the tops of `activeRepos()`. The page sends the set with `watch_set` 400 ms after the sidebar, windows or peek change (only when the set differs); each change event refreshes that project at once (at most once a second, and once more if it arrives mid-check). The watcher drops changes in `node_modules`, `target`, `dist` and similar build folders and most of `.git`, but keeps `.git/HEAD`, `.git/index` and `.git/refs/heads/*`. The timer runs every 60 s in the app (4 s if the watcher cannot start, or if `watch_set` reports projects it could not watch; those keep the 4 s / 15 s rule while watched ones only need 50 s). `git_status` runs with `-b` and returns `{branch, entries}`, so the branch pill follows checkouts made outside Helm (the separate `rev-parse` is skipped in the app). When the change buffer overflows (an `npm install`, a build), notify sends a Rescan; Rust forwards at most one per 5 s (skipping projects notified in the last 3 s) plus one trailing rescan at the end of the interval. Helm's own folders (`e2e::own_dirs`: the data and log folder and the WebView2 profile, sandbox ones too) are never reported, even inside a watched home folder. `CHG` (normalized path to `{st, mtime}`) is the union; `updateBadges()` first counts changes per folder by walking each changed path's parents once, then paints rows (M, U, D, a dot on folders, branch pill and change count on project rows).

Paths are compared with `FS.norm` (Windows: backslashes, lower case, no trailing slash).

## Shells, admin, scripts

- `detectShells(win)` runs `where pwsh`, `where powershell`, `%ComSpec%`, `wsl --list --quiet` and checks Git Bash paths. Each shell has `file` and `args(cwd)`; the working folder is passed as arguments too (pwsh `-WorkingDirectory`, cmd `/k cd /d`, Git Bash `CHERE_INVOKING` + `cd`) so it survives `sudo`.
- Admin: `net session` succeeding means the app is already elevated; otherwise `reg query HKLM\...\Sudo /v Enabled` = 3 means sudo Inline, and shells spawn as `sudo.exe <shell> <args>`.
- `fileRunners()` builds the file right-click run items: `package.json` scripts with the folder's package manager (lockfile detection), or a direct run command per extension.

## Performance design

- **Terminal drawing:** `useGpu(t)` loads `@xterm/addon-webgl@0.18.0` (matches xterm 5.5) on up to 12 terminals; transparency still works. A lost WebGL context disposes the addon and xterm falls back to its DOM renderer.
- **Activity:** `withActivity()` reports busy only on the idle-to-busy edge. `setState()` ignores repeats and calls `stripState()`, which updates one button and the summary instead of rebuilding the bar. `bringToFront()` only toggles the `cur` class.
- **Links:** `drawLinks()` schedules one `drawLinksNow()` per frame; paths live in `linkPaths` and only their `d` changes, so the flow animation keeps running during drags.
- **Editor:** the gutter is one text node rebuilt only when the line count changes; files over about 60 KB recolor after a 150 ms pause instead of every frame.
- **Reduce effects:** `html.lite` removes every `backdrop-filter` and raises surface opacity. No animation changes.
- Browsers do not paint hidden windows, so the looping CSS animations (flow, pulse) already cost nothing while Helm is hidden; they were left exactly as they were.

## Menus, bar, settings

- `openMenu(x, y, ctx)` + `renderMenu(m, ctx)`: header, `before` items, `groups`, the shell list with **Set default** (unless `noShells`), `after` items, and the admin switch. `ctx.build` swaps in custom content (Settings). `ctx.sub` opens a stacked sub-menu that leaves the parent open.
- The bar: `renderStrip()`, `fitStrip()` (scales buttons with `--ss` to the bar height, wrapping into rows), `placeStrip()` / `saveStrip()` for its remembered position and size, the Files dropdown, and its right-click menu (`winItems`, `arrange`).
- Settings: `SET` (ui font, code font, size) in `canvas-terminal-settings`; `applySettings()` loads Google Fonts on demand, sets `--k`, `--ui`, `--mono` and updates open terminals.

## Storage keys (localStorage)

The `canvas-terminal-` prefix is from the app's first name and is kept so nothing resets.

| Key | Holds |
| --- | --- |
| `canvas-terminal-root` | Sidebar folder (real mode) |
| `canvas-terminal-layout` | Terminal windows: folder, shell, position, size, links (real mode) |
| `canvas-terminal-shell` | Default shell id |
| `canvas-terminal-admin` | Run as administrator on/off |
| `canvas-terminal-settings` | Fonts, size, terminal history, Reduce effects |
| `canvas-terminal-strip` | Bar position and size |
