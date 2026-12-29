# Helm on Tauri: design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. This is the design of the first desktop build, when the app was called Helm and one `helm.html` also ran as a Claude artifact. The artifact is gone since 2026-11-29 ([decision](../../DECISIONS.md)), the page is now part files listed in [page/order.txt](../../../page/order.txt), and xterm ships with the app ([lib/README.md](../../../lib/README.md)) instead of loading from a CDN. For how the app works now read [ARCHITECTURE.md](../../ARCHITECTURE.md); the matching plan is [the Tauri plan](../plans/2026-11-26-tauri-app.md).

Date: 2026-11-26. Status: updated after the builder check; for the user's approval.

## Intent

Helm today is a Claude artifact (`helm.html`) that only does real work once the Claude desktop app's "Install as app" feature reaches the user's account, which it has not. The user wants to use Helm every day **now**, as a real Windows app, and wants it **fast and light** ("not memory/cpu hogging"). Tauri gives a small native Rust program that owns the window, shells, files and git, while showing the same Helm interface in WebView2.

The artifact is not retired: it stays the instant design playground. One `helm.html` serves both.

## Goals

- A Windows app built from this repo that runs Helm's existing real mode for real: shells, agents, sidebar on `C:\Code`, git badges and diffs, saving, opening files, running scripts.
- Same `helm.html` keeps working unchanged as the artifact and in the local demo preview.
- Lower idle cost than the artifact design: git changes come from a file watcher, not a timer.
- Runs as administrator by default, with one UAC prompt at launch.
- Helm draws its own top edge, on a Windows 11 frosted (Mica) backdrop.
- Copy, cut and paste files between Explorer and Helm, in both directions.

## Non-goals (first build)

- No shared installer, auto-updates or code signing. Only the user's PC.
- No Mac or Linux build.
- No new Helm features beyond the window frame, the admin launch and the Explorer clipboard.
- No drag and drop from Explorer into Helm. (WebView2 does not give pages file paths, and Tauri's native drop handling would break Helm's own in-page drags on Windows.) Helm's internal drags stay exactly as they are.
- No split of `helm.html` into multiple files, and no bundling of xterm locally (that is a later "Tauri becomes the main app" step).

## Anti-goals (a failure even if it runs)

- Breaking the artifact or demo mode.
- Changing any existing animation or the look of anything except the new top edge and the backdrop.
- Idle CPU or disk churn from Helm itself (polling loops, flashing console windows).
- Shell processes left running after Helm closes.
- An admin app that runs code it did not expect: tampered CDN scripts must be refused.

## Constraints

- Windows 11, this PC: Node 24, Visual Studio Build Tools 2019 and 2026 (C++), WebView2 158. **Rust and the Tauri CLI are not installed yet**; installing them (rustup with the MSVC toolchain, Tauri 2 CLI) is the first build step.
- `helm.html` must remain a valid artifact page: no doctype/html/head/body in the file, scripts only from jsdelivr/cdnjs/unpkg, stylesheets only from Google Fonts.
- Helm's interface code only talks to the `FS` and session layer, built in `startReal()` on top of a `desktop` object (see `docs/ARCHITECTURE.md`). That boundary is what the Tauri backend plugs into.
- The Claude desktop API's `childProcess.exec(command)` runs the string through **cmd.exe**, and Helm relies on that (`where pwsh`, `echo %ComSpec%`, `reg query ...`, `net session`, `git show "HEAD:path"`).
- Project rules (CLAUDE.md, DECISIONS.md): one artifact, mockups before visual changes, every animation unchanged, changelog entry per change.

## Approaches considered

1. **Imitate the Claude desktop API (picked).** Tauri provides an object with the same shape as `desktop` (`fs`, `pty`, `childProcess`, `shell`, `os`), each function calling Rust. Nearly all of `helm.html` runs unchanged and the two worlds cannot drift. A few purpose-built Rust actions are added where they pay off.
2. **Purpose-built backend.** Rust offers high-level actions and Helm is refactored to them. Fewer page-to-Rust calls, git without spawning processes, a narrower command surface. Rejected for now: a large refactor of working code, and the artifact path would need rewriting to match. Its speed benefits are taken into approach 1 as targeted actions.
3. **Ready-made Tauri plugins.** Official fs/shell plugins plus a community pty plugin. Least Rust, but terminals would depend on a small third-party plugin, and scoping the official plugins to all of `C:\Code` takes heavy permission configuration.

Picked by the user: **1, plus targeted Rust actions, plus integrity-pinned CDN scripts.**

## Decisions made with the user

- **One shared `helm.html`** detects its host at startup: Claude desktop API, Tauri, or neither (demo).
- **One admin switch for the whole app.** In the Tauri app, the existing **Run as administrator** switch (bottom of the `+` and right-click shell menus) becomes **Start as administrator**, on by default. On: one UAC prompt when Helm opens, then Helm and everything it starts (shells, Claude windows, scripts) is admin; the taskbar title reads "Helm (admin)" and windows show the ADMIN tag. Off: no prompt, everything runs as the normal user, no ADMIN tags. Changing it applies on the next launch, so the switch shows a **Restart now** button. If the user declines UAC, Helm opens in normal mode with a short note. When Helm is not elevated, shells are always normal: no Sudo, and no "not running as admin" warning. The artifact keeps its current per-window Sudo behavior.
- **Explorer clipboard, both directions** (Tauri only): files copied or cut in Explorer can be pasted into a sidebar folder; sidebar items can be copied or cut and pasted in Explorer; files on the clipboard paste into a terminal as quoted paths.
- **Just this PC.** Built locally, launched from a Start menu shortcut; updating means rebuilding.
- **Helm draws its own top edge**: no Windows title bar; a top strip drags the window and double-click maximizes; small Helm-styled minimize, maximize and close buttons in the top-right corner; Windows 11 Mica backdrop so the desktop shows blurred behind Helm's colors. Reduce effects also turns the backdrop off.
- **Integrity-pinned scripts**: the xterm scripts get `integrity` hashes and `crossorigin="anonymous"`, in both the artifact and the app.

## Design

### Repo layout

- `src-tauri/`: the Rust app (Tauri 2), its config, capabilities and icons.
- The page Tauri loads is **generated** from `helm.html` by wrapping it in a doctype and `<meta charset=utf8>`, exactly like `tools/preview.ps1` does for the local preview (without the wrapper WebView2 renders in quirks mode). The generated folder (for example `dist/`) is git-ignored and produced by Tauri's before-dev and before-build commands.
- `app.withGlobalTauri` is on, so `helm.html` can reach Tauri through `window.__TAURI__` without a JS build step or npm packages.

### Host detection in `boot()`

1. If `window.__TAURI__` exists: `desktop = tauriDesktop()` (the shim below), skip the artifact permission gate, install banner and `window.setOptions`, and go straight to `startReal()`.
2. Otherwise the current flow: Claude desktop API if `claude.use('desktop')` gives `fs`, else demo.

Existing admin detection already works in Tauri: when Helm runs elevated, `net session` succeeds, `ADMIN.mode` becomes `elevated`, and the Sudo path is skipped.

### The `desktop` shim (Tauri side of approach 1)

Same names and result shapes Helm uses today:

| Shim | Rust behavior |
| --- | --- |
| `fs.readdir(dir)` | entries `{name, isFile, isDirectory, isSymbolicLink}` |
| `fs.stat(p)` | `{size, mtimeMs, isFile, isDirectory, ...}` |
| `fs.exists(p)` | bool |
| `fs.readFile(p, 'utf8' \| 'base64')` | string |
| `fs.writeFile(p, text, 'utf8')` | writes; replaces the file |
| `childProcess.exec(cmd, {cwd, timeout})` | runs `cmd /C <cmd>` with no console window; returns `{stdout, stderr, code, signal, truncated}`; enforces the timeout and an output cap |
| `pty.spawn(file, args, {cwd, cols, rows})` | starts a ConPTY process (`portable-pty`); returns an object with `pid`, `onData`, `onExit`, `onError`, `write`, `resize`, `kill` |
| `shell.openPath(p)` | opens with the default app |
| `os.platform()`, `os.homedir()` | `win32`, the home folder |
| `app.dock.setIcon`, `window.setOptions`, `permissions.*` | harmless no-ops (`setOptions` returns `{reloading:false}`, permissions report granted) |

Terminal output must stream without per-byte overhead (batched per read). `kill` must end the whole process tree.

### Targeted Rust actions (used only in Tauri; the artifact keeps its current JS paths)

- **Project status in one call**: run `git status --porcelain=v1 -uall` for a project and return parsed entries with file modification times, replacing one `exec` plus up to 60 `stat` calls. `refreshRepo()` uses it when available.
- **Project discovery in one call**: given a folder listing, return which subfolders contain `.git`, replacing up to 80 `exists` calls in `findRepos()`.
- **File watcher** (`notify`): watch the active projects (same rule as `activeRepos()`), debounce, and send the page a "changed" event with the project and paths; the page calls `refreshFor(path)`. Ignore churn inside `node_modules`, build output and most of `.git`, but do react to `.git/HEAD` and `.git/index` (commits, checkouts, staging). With the watcher running, the 4 s timer drops to a slow safety net.

### Admin launch

- Helm starts normally, reads the **Start as administrator** setting, and if it is on and Helm is not elevated, relaunches itself elevated and exits. If the user cancels UAC, Helm continues unelevated and shows a short note.
- The setting must be readable before the window opens, so it lives in a small settings file in the app's data folder, written through a Rust action when the switch changes. In the app this file is the source of truth for the admin setting; the artifact keeps using `canvas-terminal-admin` in localStorage.
- In the app the shell-menu switch is relabeled **Start as administrator**, shows **Restart now** after a change (restart relaunches Helm with the new setting; unsaved files go through the normal save prompt first), and `ADMIN.mode` never takes the Sudo path: elevated app means `elevated`, otherwise shells are normal and the admin warning is not shown.
- When elevated, the window title (shown on the taskbar) reads "Helm (admin)" and the top strip shows a small ADMIN badge.

### Explorer clipboard (Tauri only)

Rust reads and writes the Windows file clipboard (the file-list format Explorer uses, plus its cut/copy marker), which a web page cannot see. This works while Helm is elevated, because Windows does not block clipboard access the way it blocks drag and drop.

- **Explorer to Helm:** with a folder selected in the sidebar, `Ctrl+V` or right-click **Paste** copies the clipboard files there, or moves them if they were cut. A name clash asks **Replace**, **Keep both** or **Skip** (with an "apply to all" choice when several clash). Large copies show progress and do not freeze the window.
- **Helm to Explorer:** right-click a sidebar file or folder, **Copy** or **Cut** (or `Ctrl+C` / `Ctrl+X` with it selected), then paste in Explorer. Cut follows Explorer's convention: the paste target moves the files.
- **Into a terminal:** `Ctrl+V` in a terminal while the clipboard holds files pastes their quoted paths at the prompt; plain text pastes as today.
- The sidebar refreshes the affected folder afterwards, and the watcher picks up git changes.
- These menu items and shortcuts appear only in the app, not in the artifact or demo.

### Window and look

- No Windows decorations; transparent window with the Mica effect. Helm's background gradients become partly transparent so Mica shows through. The artifact keeps its current opaque background: the Tauri look applies only when a `tauri` class is set at startup.
- The top strip is a drag region; double-click maximizes. Minimize, maximize/restore and close are Helm-styled buttons in the top-right corner (not macOS traffic lights, which Helm uses inside its windows).
- Reduce effects turns off Mica (solid backdrop) as well as the blur.
- **The exact look of the top strip and buttons is a visual decision: show the user a mockup before building it** (project rule).

### Logging (added at the user's request)

A complete logging system covering errors and performance, written so a log file can be handed to Claude to diagnose a problem.

- **Files:** `%LOCALAPPDATA%\Helm\logs\helm-YYYY-MM-DD.log`, one per day, kept 14 days, each capped at 20 MB. Plain readable lines: timestamp, level, area, message, then `key=value` details.
- **Errors:** every failed Rust action (what was attempted and why it failed), every JavaScript error and unhandled promise rejection in the page, and Rust panics with a backtrace. Errors are written to disk immediately.
- **Performance:** startup phase timings; duration of every Rust action, with a warning above 500 ms; git status and watcher activity; terminal throughput per window; page long tasks over 200 ms; Helm's own CPU and memory every 5 minutes.
- **Levels:** error, warn and info always on; a **Detailed logs** switch in Settings adds debug. Settings also gets **Open logs folder**.
- **Privacy:** never terminal output, file contents, clipboard contents or anything typed; only metadata (paths, sizes, timings, exit codes, counts).
- **Artifact and demo:** no file access, so the same logging calls keep a small in-memory ring buffer that Settings can copy.

### Closing

Closing the window ends every shell and agent started by Helm (process trees), stops the watcher and exits. Unsaved files still go through Helm's Save / Don't save / Cancel prompt before the window closes.

### Security

- CDN scripts are integrity-pinned (both hosts).
- The app's content security policy allows only the CDNs Helm uses, Google Fonts, and Tauri's own IPC.
- The page is local; there are no remote pages and no navigation away from Helm.

### App icon and launch

The Fleet icon (`drawIcon()`) is exported to PNG and turned into the app's icon set. The first build produces the app executable (and, at the builder's choice, a simple installer) plus a Start menu shortcut.

### End-to-end testing (added at the user's request)

Every feature is tested end to end, not only with unit tests.

- **Real app, real Rust:** Playwright (newest stable) connects over the Chrome DevTools Protocol to the built Helm window's WebView2 (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>`) and drives the real interface: clicks, keys, drags, menus. The Rust backend really runs shells, files and git.
- **Sandbox mode:** when `HELM_E2E=1` is set, Helm uses `HELM_E2E_ROOT` as the sidebar folder, a separate settings and logs folder under it, and never relaunches as administrator. Each run builds a temporary fixture folder with throwaway git projects. It never touches `C:\Code` or the user's settings.
- **Both worlds:** the same suite runs against the artifact/demo page (`_preview.html`) in a normal browser, so the artifact cannot regress unnoticed.
- **One command:** `npm run e2e` (in `e2e/`) builds what it needs and runs everything; failures keep a screenshot and the app's log file.
- **Manual only:** the UAC prompt itself and pasting inside Explorer's own window (Windows does not let tests click them). Everything around them (the admin state Helm reports, the file clipboard Helm reads and writes) is covered automatically.

## How we'll know it works

- **Rust tests** for porcelain parsing, the exec wrapper (timeout, output cap, exit codes), and repo discovery.
- **The checklist in `docs/TODO.md`** ("Not verified yet"), run for real in the app: each shell type, admin on and off (including declining UAC), `C:\Code` sidebar and badges, diffs, saving with CRLF, opening files, Claude windows, package.json scripts, layout restore.
- **Clipboard round trips** with Explorer: copy in, cut in (source gone), copy out, cut out, name clashes, a large folder, and pasting paths into a terminal, with Helm elevated and not.
- **Artifact and demo regression**: the local preview still works (agent-browser), and the artifact is republished and opens.
- **Performance**: idle CPU with several terminals and projects open should be near zero; heavy output (`npm install`) stays smooth; no shells left in Task Manager after closing Helm.

## Calls made by Claude (check these)

- Explorer clipboard paste targets the folder selected in the sidebar; with a file selected, its folder.
- Name clashes offer Replace / Keep both / Skip, with apply-to-all.
- Restarting for the admin switch goes through the normal unsaved-file prompt.
- The admin setting lives in an app settings file in the Tauri app and in localStorage in the artifact.

## Left to the builder

Crate versions; clipboard crate choice; pty streaming mechanism (events or channels); debounce timings; exact watcher ignore list; installer type; dev-loop details (how `tauri dev` serves the generated page); folder layout inside `src-tauri/`; how settings file and localStorage are kept in sync.
