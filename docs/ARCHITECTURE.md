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

## The Helm desktop app (Tauri)

The third world: `src-tauri/` is a Tauri 2 app (Rust, WebView2) that loads the same page. `tools/build-web.ps1` wraps `helm.html` in a doctype and charset into `dist/index.html` (Tauri's `beforeDevCommand` and `beforeBuildCommand` run it). `IN_TAURI` (`window.__TAURI__`, `withGlobalTauri`) adds the `tauri` class, builds the window frame and the close guard, and makes `boot()` go straight to `startReal()` with `desktop = tauriDesktop()`: no install banner, no access gate, no `setOptions`.

### The shim

`tauriDesktop()` has the Claude `desktop` API's names and result shapes; each call is an `invoke` (Rust errors become `Error`s so `e.message` works as before).

| Page call | Rust command | Module |
| --- | --- | --- |
| `fs.readdir / stat / exists / readFile / writeFile` | `helm_readdir`, `helm_stat`, `helm_exists`, `helm_read_file`, `helm_write_file` | `fsops` |
| `childProcess.exec(cmd, {cwd, timeout})` | `helm_exec` (`cmd /C`, no console window, timeout ends the whole tree) | `exec` |
| `pty.spawn(file, args, opts)` and the session's `write / resize / kill` | `pty_spawn` (output and exit over a `Channel`), `pty_write`, `pty_resize`, `pty_kill` | `pty` |
| `helm.readText(path)` (file view: text plus `lossy` when not UTF-8, shown read-only) | `helm_read_text` | `fsops` |
| `shell.openPath` | `helm_open_path` (an elevated Helm opens through Explorer as the desktop user) | `os` |
| `os.platform / homedir` | `helm_os` (cached) | `os` |
| `helm.gitStatus(top)`, `helm.findRepos(dirs)` | `git_status`, `find_repos` | `git` |
| `helm.watchSet(tops, onChange)` | `watch_set` (change events over a `Channel`) | `watch` |
| `helm.adminState / setStartAdmin / restartApp` | `admin_state`, `set_start_admin`, `restart_app` | `admin`, `settings` |
| `helm.clipRead / clipWrite`, `helm.transferPlan / transferRun` | `clip_read`, `clip_write`, `transfer_plan`, `transfer_run` (progress over a `Channel`) | `clip`, `transfer` |
| `helm.recycle / deletePermanent / rename / newFolder`, `helm.lockers` | `fs_recycle`, `fs_delete`, `fs_rename`, `fs_new_folder`, `fs_lockers` | `fileops`, `locks` |
| `log.*` (batched), Settings > Detailed logs / Open logs folder | `log_write`, `log_set_detailed`, `log_open_folder` | `logging` |
| sandbox check at boot, Reduce effects read-out | `helm_e2e`, `window_frame` | `e2e`, `frame` |
| close handler started (unsaved paths) | `close_ack` | `closing` |

`app.dock.setIcon`, `window.setOptions` and `permissions` are no-ops that answer like a granted, installed app.

### Rust modules

- `lib.rs`: start order. Sandbox setup (`e2e::prepare`), the log, Start as administrator (`admin::startup`, which may relaunch through UAC and end this process before any window), the CPU and memory sampler, the kill-on-close job, then the Tauri builder (state, window corners, test-screen placement, commands). `RunEvent::Exit` logs "Helm closing".
- `commands`: thin wrappers. Blocking work runs on a worker thread and goes through `logging::timed_with` (failures with their reason, slow calls as warnings).
- `job`: one global Windows job with kill-on-close. Every child process (shells, `exec`, git) joins it, so when Helm exits or crashes Windows ends everything it started. Shells and `exec` also get a job of their own so `kill` and timeouts end their whole tree.
- `pty`: ConPTY shells. Per terminal a reader, a pump that batches output (at most one event per 8 ms or 64 KiB, UTF-8 kept whole), a waiter and an input thread.
- `fsops`, `exec`, `os`: files (long paths, Node-style error codes; saves go to a temp file swapped in with `ReplaceFileW`, keeping attributes, in place only when another program holds the file), commands, OS facts and opening files.
- `git`, `watch`: one-call project status and discovery; the `notify` watcher (300 ms debounce, build folders ignored, overflow throttled).
- `admin`, `settings`: Start as administrator and `%LOCALAPPDATA%\Helm\settings.json`.
- `clip`, `transfer`: the Windows file clipboard (`CF_HDROP` + drop effect) and safe copy and move (temp file + rename, source removed only after a full copy).
- `fileops`: the sidebar's Delete (Recycle Bin through `IFileOperation` with undo; network shares refused), permanent delete (links removed as links, never followed), rename (never replaces; Explorer's name rules) and New folder.
- `locks`: "what is locking this" from the Restart Manager (a folder stands for up to 200 files under it; answers within 2 s or gives up), asked by the page after a failed delete, rename, move or paste.
- `frame`: Windows 11 rounded corners and a read-out of the backdrop (Mica or none).
- `closing`: the close fallback (above, under Window and closing) and the `close_ack` state.
- `logging`, `perf`: the daily log in `%LOCALAPPDATA%\Helm\logs` and Helm's CPU and memory every 5 minutes.
- `e2e`: sandbox mode and test-screen placement (below).

### Window and closing

No Windows title bar (`decorations: false`, `transparent`, Mica). The page draws the Glass strip (`buildTopbar`): "Helm", the ADMIN badge, minimize, maximize or restore, close; the strip is the drag region (`data-tauri-drag-region="deep"`). The window sets `dragDropEnabled: false` (otherwise Tauri replaces the webview's drop target and no HTML5 drop fires); `guardPage()` blocks the reload keys (F5, Ctrl+R; Rust also turns WebView2's browser keys off), the browser's right-click menu outside text fields, and Explorer file drops outside Helm's drop spots. A close request during a paste first asks Wait / Close anyway. `guardClose()` listens to `onCloseRequested`, so the strip's close, Alt+F4, the taskbar and any other close request all pass through it: with unsaved files it restores and focuses the window and runs `confirmUnsavedAll()` (the per-file Save / Don't save / Cancel prompt). Cancel or a failed save calls `preventDefault`; otherwise the queued log lines are sent and Tauri destroys the window (no second request), the app exits and the kill-on-close job ends every child. Every request is acknowledged to Rust at once (`close_ack`, with the unsaved paths). Helm can always close: `closing.rs` (`on_window_event`) closes the app when a request finds the previous one unacknowledged for 3 s (a stuck or crashed page), logging the last known unsaved paths; and while the prompt or any other dialog is up, a request only brings Helm to the front, but three deliberate requests while it is up (each at least 1 s after the last one counted, all within 5 s) close it without waiting (a save that never finishes); quick repeats (a held Alt+F4, a triple click) count once, logged as a warning with the unsaved paths.

### Dev loop, build and tests

- `cargo tauri dev` in `src-tauri`: debug Helm on the real folders. Restart it after editing `helm.html`.
- `cargo tauri build`: release `helm.exe` (no console window) and the per-user NSIS installer `target\release\bundle\nsis\Helm_<version>_x64-setup.exe` (installs to `%LOCALAPPDATA%\Helm`, Start menu shortcut; `src-tauri/windows/hooks.nsh` makes the uninstaller's Delete the application data box also remove `%LOCALAPPDATA%\Helm\logs` and `settings.json`; icon from `src-tauri/icons`, made with `cargo tauri icon icons/app-icon.png` from `drawIcon()` at 1024 px).
- `npm run e2e` in `e2e/`: builds the debug app with `e2e/tauri.e2e.json` (window created hidden, a test-only resize permission) and the demo page, and runs Playwright against both: the app over the DevTools protocol of its WebView2, the demo in Chromium. `npm run e2e:perf` measures idle CPU, memory and an output burst (`e2e/perf/perf.spec.ts`).
- **Sandbox mode** (`HELM_E2E=1`, `HELM_E2E_ROOT`): the sidebar root is the throwaway folder, and settings, logs and the WebView2 profile live in `<root>\.helm-e2e\`, never in the user's folders; Helm never relaunches through UAC and Restart now is refused.
- **Second-screen rule:** in sandbox mode the window opens centered on the test screen (`HELM_E2E_SCREEN`, otherwise the largest screen other than the main one with at least 1280x800 of work area, otherwise the main one), never on the main screen first.

## Board and windows

- `makeWindow({kind,...})` creates every window: title bar with traffic lights (close / fold / fill), drag (1:1 with grab offset, rubber-banded edges, momentum projection, springs with damping 1, or 0.8 after a fling), corner resize, double-click to fill. Windows live in `tiles[]`.
- `createTerm()` adds xterm.js (+ fit addon) for kinds `term` and `agent`, the shell label and ADMIN tag, path drops (quoted for the window's shell by `quoteFor(shellKind(id), path)`: PowerShell single quotes, cmd double quotes with `%` escaped, bash single quotes), text drops (in-window Cancel / Paste popup), and an optional `run` command typed after the first output.
- `openFileTile()` adds a `file` window around a `fileView`.
- `drawLinks()` draws the dotted SVG curves between `t.link` pairs. `arrange(mode)` lays all windows out (grid, cols, rows, cascade, focus) with springs.

## Files

`fileView(path, opts)` is shared by the peek overlay and pinned windows. It loads through `FS.load` (text, image as data URL, binary, too large), and shows:

- **Edit:** a transparent `<textarea>` over a highlighted `<pre>` (`hl()`, regex highlighters for C-like, hash-comment and Markdown files) with a line gutter. Tab inserts two spaces, `Ctrl+S` saves (CRLF files stay CRLF). `v.caret` remembers the cursor for `insertText`.
- **Preview:** `mdHtml()` for Markdown, or the image.
- **Diff:** `diffLines()` (trimmed LCS, long unchanged runs folded) turned into side-by-side rows by `sideRows()`.

`openPeek` / `closePeek` handle the overlay; closing or switching a dirty view goes through `askSave`. `askChoice(title, body, buttons, host)` is the one dialog; `host` = a window element puts it inside that window.

## The sidebar as a file manager (Helm app)

`SIDE_FILES()` (Tauri and real mode) turns on Explorer's ways in the sidebar. The selection is one row (`selPath`); a click on empty space clears it and focuses `#tree` (`tabIndex=-1`), which then stands for the sidebar's own folder (`rootPath`): Ctrl+V, Ctrl+Shift+N and the empty-space right-click menu act there. Keys (only while the sidebar has the focus, never in an input, editor, terminal, menu or dialog): Ctrl+C / X / V, Delete (`deleteItem`, Recycle Bin), Shift+Delete (asks, then for good), F2 (`startRename`, an inline input), Ctrl+Shift+N (`newFolderIn`). Paste and sidebar drags share `transferInto(dir, paths, cut)` (`transfer_plan`, the clash dialog, `transfer_run`); a drag sets `sideDrag` on `dragstart`, the drop target is the folder row under the pointer (a file row stands for its folder, empty space for the root), Ctrl at the drop copies, a folder into itself is refused, and the target gets the `over` ring. In the demo, `demoTransfer` moves the sample files. `followMove(from, to)` points file windows, the peek and the selection at a renamed or moved item (`fileView`'s `v.move`). After a failure, `failToast` asks `lockers` which programs hold the item. `patchDir(ul, entries)` brings a listed folder in line in place (only changed rows are added or removed, so scroll, selection, focus and open subfolders stay; `renderDir` and `reloadDir` use it), and `syncListings()` patches open folders whose names changed (on focus, on watcher hits, and every 5 s while Helm has the focus; never during a drag, a rename or a dialog). A drop moves what its DataTransfer carries; `sideDrag` only drives the dragover highlight and is cleared by any drop, dragend or new drag. `withBusy(ops, fn)` keeps one operation per item: deep paths (moved, deleted, renamed, being created) clash with anything inside or above them, a paste target only with a change to it or a folder above it. `moveRepos` keeps `REPOS` in step with renames, moves and deletes. Failure messages add `termsIn(folder)` (Helm terminals working there).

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
