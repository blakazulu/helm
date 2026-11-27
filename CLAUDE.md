# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Helm is a desktop terminal built from one self-contained page, `helm.html`, that runs in three worlds:

- **The Helm desktop app (Tauri 2, Windows):** `src-tauri/` wraps the page in WebView2 with a Rust backend (real shells, files, git, file watcher, admin, Explorer clipboard). This is the main way Helm runs.
- **The Claude artifact**, published to claude.ai and installable through the Claude desktop app's "Install as app" feature; installed, it uses the artifact `desktop` capability for shells, files and git.
- **Demo mode** anywhere else (browser, artifact panel, local preview): a fake `~/Code` folder and fake shells.

- Live artifact: https://claude.ai/artifact/DLfcCBCoSNzAxmDz84cafK (also in `artifact.json`). There is only one artifact; never publish a new one, always republish to this URL.
- The page has no build step: everything is in `helm.html` (CSS, markup, one inline script). The app is `src-tauri/` (Rust) plus `tools/build-web.ps1`, which wraps `helm.html` into `dist/index.html`. Tests live in `e2e/` (Playwright).
- `mockups/` holds the design rounds that led here; they are reference only, not shipped.
- `docs/` explains architecture, the decisions the user made, open work, and the feature roadmap (`docs/ROADMAP.md`). Read `docs/DECISIONS.md` before changing behavior or look.

## Commands

Local preview (demo mode only; real mode needs the installed app):

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1
```

PowerShell 7 is required, and script execution is disabled by default on this machine, hence the bypass flag.

That writes `_preview.html` (git-ignored): `helm.html` wrapped in a doctype and `<meta charset=utf8>`, the way the artifact host serves it. Without the wrapper the page renders in quirks mode with broken characters. Serve the folder with the `mockups` entry in `.claude/launch.json` (`python -m http.server 5517`) and open `http://localhost:5517/_preview.html`.

End-to-end tests (Playwright, in `e2e/`; first time: `npm install` and `npx playwright install chromium` there):

```powershell
cd e2e; npm run e2e        # all; e2e:app = the Tauri app only, e2e:demo = _preview.html only
```

- `app` tests launch `src-tauri/target/debug/helm.exe` (built by the `build-app` setup project with `cargo tauri build --debug --no-bundle`) in sandbox mode: `HELM_E2E=1`, `HELM_E2E_ROOT=<temp sandbox>`, and connect over CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>`). Sandbox mode (`src-tauri/src/e2e.rs`) puts logs, the WebView2 profile and settings (`e2e::app_data_dir()`) under `<sandbox>\.helm-e2e\`; the page reads the root into `E2E_ROOT` via the `helm_e2e` command. Relaunch-as-admin code must check `e2e::active()` and never relaunch in sandbox mode.
- Test screen: the e2e build creates the window hidden (`e2e/tauri.e2e.json` repeats the app's window with `"visible": false`; `app.setup.ts` fails if the two drift apart, since Tauri replaces the `windows` list rather than merging it). In sandbox mode `e2e::place_window` (called from `lib.rs` setup) centers it on the test screen, then shows it, and logs `test window placed` with the screen and rect. The screen: `HELM_E2E_SCREEN` (device name like `\\.\DISPLAY1`, or a 0-based index from the left) if its work area is at least 1280x800, else the largest non-primary screen of at least 1280x800, else the primary. Same rule in Rust (`e2e::pick_screen`) and TypeScript (`e2e/fixtures/screen.ts`, used by `tests/screen.spec.ts` and to place a `--headed` demo browser via `--window-position`; demo tests are headless by default). Never take full-screen or desktop screenshots to check placement; read positions.
- Each test file gets a fresh sandbox (`alpha`: git, one modified and one untracked file; `beta`: clean git; `notes`: plain folder) and its own app. `stop()` (from `launchApp`) ends the app's process tree plus every process whose command line names a path in the sandbox (orphaned WebView2 processes) and waits until they have exited; then `await removeSandbox(root)` deletes it (async on purpose: Node 24's `fs.rmSync` ignores `maxRetries`). A test that launches its own app does both in `finally`.
- App tests run at most a quarter of the logical processors at once (project `workers`, `HELM_E2E_APP_WORKERS` overrides); 12 at once kept the machine at 100% CPU and made timing checks flaky. Demo tests fill the other workers.
- Type text with `typeText(page, text)` (insertText), never `page.keyboard.type`: key presses come out in the user's active layout (Hebrew). `keyboard.press` is for non-text keys only. Wait for the app (terminal echo, prompt, log line) instead of fixed `waitForTimeout` pauses, and poll page state with `expect.poll(() => page.evaluate(...))`, not `page.waitForFunction` (its in-page polling hits the CSP's no-eval rule).
- Only `clipboard.spec.ts` writes the Windows clipboard (its helpers retry while another program has it open). Close requests go through one long-lived PowerShell helper (`windowsClose` in `close.spec.ts`) so their timing holds under load.
- Tag tests `@app` or `@demo` (projects pick by tag); fixtures `app`, `sandbox`, `preview` come from `e2e/fixtures`. Every feature adds `e2e/tests/<feature>.spec.ts` covering the app, and the demo where the feature exists there.
- `.taurignore` hides `e2e/` from the Tauri CLI; without it the CLI takes `e2e/package.json` for the front-end folder and `beforeBuildCommand` fails.

The app (Rust and the Tauri CLI; `cargo` lives in `~/.cargo/bin`):

```powershell
cd src-tauri
cargo tauri dev     # debug Helm on your real folders; restart it after editing helm.html
cargo tauri build   # release + per-user NSIS installer: target\release\bundle\nsis\Helm_<version>_x64-setup.exe
cargo test; cargo clippy
```

Never run the installer or the release app on the user's behalf (it changes their system and shows a UAC prompt); hand them the installer path.

End-to-end tests (`e2e/`, Node 24): `npm run e2e` builds the debug app with `e2e/tauri.e2e.json` and the demo page, then tests both (`e2e:app`, `e2e:demo` for one). `npm run e2e:perf` measures idle CPU, memory and a 50,000-line burst (see `e2e/perf/perf.spec.ts` for running it on a release build). The app runs in **sandbox mode** (`HELM_E2E=1`, `HELM_E2E_ROOT`): a throwaway folder with its own settings, logs and WebView2 profile, never the user's `C:\Code` or `%LOCALAPPDATA%\Helm`, and never a UAC relaunch. **Second-screen rule:** test windows open on the largest non-primary screen of at least 1280x800 (or `HELM_E2E_SCREEN`), never on the main screen first. Screenshots: only Helm's webview content, never full-screen or desktop captures.

Publish: use the Artifact tool with `file_path` = `helm.html` and `url` = the artifact URL above (read the artifact first if this conversation has not published it). The `desktop` capability is stored on the artifact and carries forward; do not pass `capabilities` unless changing them.

## Artifact page rules that shape the code

- No `<!doctype>`, `<html>`, `<head>` or `<body>` in `helm.html`; it starts with `<title>` then `<style>`. The host adds the skeleton.
- CSP: scripts only from jsdelivr/cdnjs/unpkg; stylesheets only from Google Fonts. That is why xterm's CSS is inlined and font choices in Settings load from Google Fonts.
- `claude.use('desktop')` resolves asynchronously. Check `desktop?.fs` (not the object) to know whether real mode is available; outside the installed app only `desktop.install` exists.
- Permission prompts (`full-access`) must come from a user click, never on load. `desktop.window.setOptions` must get the same options every time or the page reloads forever.
- `localStorage` is wrapped in `store.get/set` (try/catch). Keys still use the old `canvas-terminal-*` prefix on purpose so saved settings survive the rename.

## Architecture (all inside the one script)

**Two worlds behind one interface.** `FS` and `makeSession` / `makeAgent` start as demo implementations (`demoFS`, `demoSession`, `demoAgent` over the in-memory `FILES`/`ORIG` maps) and are swapped for real ones in `startReal()` (desktop fs, `desktop.pty.spawn`, `desktop.childProcess.exec` for git). UI code only talks to `FS.list/load/orig/write/parent/norm` and session objects with `onData/onState/onExit/onError/write/resize/kill`. Keep new features working in both worlds. The `desktop` object comes from `claude.use('desktop')` in the Claude app, or from `tauriDesktop()` in the Tauri app (`IN_TAURI`, `<html class="tauri">`): the same names and result shapes, each call going to a Rust command; `boot()` then skips the banner, access gate and `setOptions`. On Windows, real `FS.norm` trims trailing separators, so compare against `FS.sep`, never `FS.norm(FS.sep)` (that is `""`).

**Windows on the board.** `makeWindow()` builds every window (title bar, traffic lights, drag with rubber-banding and momentum springs, corner resize, fold/fill). `createTerm()` adds an xterm terminal (kind `term` or `agent`), `openFileTile()` adds a file window (kind `file`). All live in `tiles[]`; `drawLinks()` draws the flowing SVG lines between linked windows; `arrange()` lays them out (grid, side by side, stacked, cascade, focus).

**File view.** `fileView()` is shared by the peek overlay (`openPeek`) and pinned file windows: Preview (Markdown, images), Edit (textarea over a highlighted `<pre>`, `hl()`), and a side-by-side Diff (`diffLines` + `sideRows`) against the last commit. Saves go through `FS.write`; closing an unsaved file goes through `askSave` / `askChoice`. PDF, Word, HTML, CSV, TSV and Excel files get a preview with the Inspector side panel (`pvKind`, `pvMount`, `makePreview`, `inspPanel`; design: `mockups/round5-previews.html` variant 2): binary ones load through `FS.bytes(path, cap, head)` (Tauri `helm_read_bytes`, raw bytes; Claude app base64 `readFile`; demo `DEMO_BIN`, built on first open) as kind `doc` (Preview only); HTML, CSV and TSV stay text with Preview first. Libraries (`PV_LIBS`: pdf.js, mammoth, read-excel-file) load from jsdelivr with SRI only on first use (`pvLib`); never add one to startup. Word HTML goes through `cleanDocHtml` (allowlist); HTML renders in a frame with `sandbox` and never `allow-same-origin`, a CSP meta that blocks the network, and scripts stripped until Run scripts; in the Tauri app the frame loads `helmpreview://<id>` (`src-tauri/src/preview.rs`, its own CSP header) because a `srcdoc` frame inherits the app CSP's script hashes, and WebView2 puts Tauri's globals in every frame (the `helm-frames` plugin deletes `__TAURI__` there; never loosen the app CSP for previews). `INSP` (`canvas-terminal-inspector`) is the panel state; Ctrl+I (`pvKey`) only acts when a file view has the focus. The preview log gets types, sizes and times only.

**Changes and git.** `REPOS` tracks every git project found in the sidebar (root repo plus any folder containing `.git`, via `findRepos`). `refreshRepo` runs `git status --porcelain` per project; `CHG` is the union of all changes and drives sidebar badges (`updateBadges`), glows and diffs. Only active projects are checked (`activeRepos`: the root's repo, visible project rows, projects with a window or peek): every 4 s while a terminal in them is working, every 15 s otherwise and only while Helm has focus, plus right away when a terminal goes quiet (`refreshSoon`), on focus, and on save (`refreshFor`). In the Tauri app (`IN_TAURI`, via `desktop.helm`): `refreshRepo` gets a project's status in one Rust call (`git_status`, which runs `git --no-optional-locks -c core.quotepath=false status` so it never rewrites `.git/index` and non-ASCII names come through), `findRepos` uses `find_repos`, and a file watcher (`watch_set`, `src-tauri/src/watch.rs`) on the tops of `activeRepos()` calls `refreshFor` on each change (`syncWatch` / `watchHit`, at most once a second per project); the timer then runs every 60 s (`pollMs()`), or 4 s if the watcher cannot start or some project could not be watched (`watchFailed`; those keep the 4 s / 15 s rule, `watched` ones only need 50 s). `git_status` also returns the branch (`-b` header), so the pill follows outside checkouts. In Rust, overflow rescans are throttled (one per 5 s plus one trailing) and Helm's own folders (`e2e::own_dirs`: data, logs, WebView2 profile) are never reported.

**Shells and admin.** `detectShells()` finds PowerShell 7, Windows PowerShell, cmd, Git Bash and WSL (Windows) or login/zsh/bash/fish. In the artifact, "Run as administrator" uses Windows `sudo` in Inline mode (`ADMIN.mode` = `elevated` / `sudo` / `none`); each new window then shows a UAC prompt. In the app, Start as administrator elevates Helm itself once at launch (`admin.rs`), so `ADMIN.mode` is `elevated` or `none`.

**Sidebar as a file manager (Tauri app, `SIDE_FILES()`).** Works like Explorer: select many rows (Ctrl+click, Shift+click, Shift+arrows, Ctrl+A; `SEL`, `selItems`, works in the demo too), copy / cut / paste with the Windows clipboard, drag to move (Ctrl copies), Delete to the Recycle Bin and Shift+Delete for good (both ask first, `deleteItems`), F2 rename, New folder; operations act on the selection, Paste goes into one folder; empty sidebar space (focused `#tree`, no selection) stands for the root. Paste and drags share `transferInto`; `followMove` keeps windows on a moved file; `syncListings` shows outside changes; failures name the programs holding a file (`lockers`, Restart Manager). Rust: `clip`, `transfer`, `fileops`, `locks`. See docs/ARCHITECTURE.md.

**Sidebar and rail.** The sidebar's contents live in `#side-full`; `#rail` is the folded form. One spring (`SW`, `sideTick`) drives `#side`'s width for an edge drag release, a fold and an unfold (`sideAim`); every window carries an offset spring (`t.off`/`t.ov`, added in `place` and `center`) that chases the moving board edge, and windows that would end past the new edge are pulled in by it (`pullTiles`). While the width moves (`sideBusy()`) the board's ResizeObserver skips `clampAll`; `sideSettled` runs it once at rest. Widths are base px at 16px text (`SIDE`: 220 to 420, default 250, rail 44; `sk()` = size / 16), stored in `canvas-terminal-side` with `collapsed`. Ctrl+B (`sideKey`) never fires while an xterm, a textarea or an input has the focus. `renderRail()` (from `updateBadges`) patches one chip per `REPOS` project in place (letters `chipCode`, `hashColor`, dot from `repoChanges`), `railCur()` marks the front window's project. The rail peek (`rp`, `#rpeek`) opens only from a chip click (never from resting on the rail) and moves `#side-full` itself into the overlay and back once it has faded, so rows keep their state. The changes popover (`#gpop`: `showGit` / `hideGit` / `gitHTML`) uses `REPOS` (`upstream`, `ahead`, `behind` from the status header) and `lastCommit()` (Tauri `git_last_commit`, cached 30 s); a file opens `openPeek(path,{tab:'Diff'})`. The Claude popover (`#cpop`: `openCPop` / `cpRender` / `cpChoose`) lists `claudeRecent()` (Tauri `claude_recent` in `src-tauri/src/claude.rs`; Claude desktop `claudeRecentFs`; demo `demoClaude`); a session opens `openAgent(cwd,{cmd:'claude --resume <id>'})`, which reaches `makeAgent`'s fifth argument and `t.agentCmd`. Popovers are built when they open; nothing polls. Prompts are never logged.

**Menus.** One menu system: `openMenu()` + `renderMenu()` (shell list with the default one marked, groups), with a stacked sub-menu (`subMenu`, `ctx.sub`). Used by the + button, right-click on board / folders / files / bar, and the Files dropdown.

**Settings sheet and shortcuts.** Settings is one centered glass sheet over a dimmed board (System Settings style, `.prefs` + `.pf-scrim`), built on open by `openPrefs()` and removed by `closePrefs()`; sections `PF_SECTIONS` (Appearance, Terminal, Shells, Administrator in the app only, Logs, About, Keyboard shortcuts), rows `PF_ROW`, controls kept in step by `pfSync()` (called from `applySettings`). It opens from the app's top bar (`#tb-set`, `#tb-keys`), or the sidebar header and rail in the artifact and demo (`#set-btn`, `#keys-btn`, `#rail-set`; hidden in the app), and with Ctrl+, / Ctrl+/ (`prefsKey`, by `e.code`, everywhere except while a dialog is open; Ctrl+/ never from a terminal, where it stays the shell's undo). A click opens it with a spring, a key at once. Default shell and the administrator switches live there, not in the + menu. Keyboard shortcuts are drawn from one table, `KEYS`; every handler names the ids it serves in a `/* keys: ... */` comment, and `e2e/tests/settings-sheet.spec.ts` checks the comments and the table match. A new or changed shortcut updates both.

**Bar ("mission control").** `renderStrip()` lists terminals and agents with live state plus a Files dropdown; it can be moved, resized in both directions (`fitStrip` rescales its buttons via `--ss`) and remembers its place (`canvas-terminal-strip`).

**Performance rules.** Terminals use the xterm WebGL renderer (`useGpu`, max 12, falls back on context loss). State changes update one bar button (`stripState`), never rebuild the bar. `drawLinks()` is coalesced per frame and updates existing paths. Settings has Terminal history (default 2000 lines) and Reduce effects (`html.lite`, no backdrop blur). Do not reintroduce per-output-chunk DOM work.

**Sizing.** All CSS font sizes and control heights are `calc(Npx*var(--k))`; `--k` = chosen size / 13 (16px default). `applySettings()` sets `--k`, `--ui`, `--mono` and updates open terminals.

## The Tauri app

`IN_TAURI` (`window.__TAURI__`) picks the third world. `tauriDesktop()` is a shim with the same names and result shapes as the Claude `desktop` API, each call an `invoke` of a Rust command, so UI code keeps talking only to `FS` and session objects. Keep new features working in all three worlds; Tauri-only behavior goes behind `IN_TAURI`.

Rust modules (`src-tauri/src/`): `commands` (thin command wrappers: worker thread + `logging::timed_with`), `fsops` (list, stat, read, write), `exec` (`cmd /C`, no console, timeouts), `job` (the kill-on-close job: every child dies with Helm), `os`, `pty` (ConPTY shells, batched output over a Channel), `git` (`git_status`, `find_repos`), `watch` (`notify` watcher, `watch_set`; git refresh comes from it, the timer is a 60 s safety net), `admin` + `settings` (Start as administrator, `%LOCALAPPDATA%\Helm\settings.json`), `clip` + `transfer` (Explorer file clipboard, copy and move), `frame` (rounded corners, Mica read-out), `closing` (close fallback when the page does not answer), `logging` + `perf` (daily log, CPU and memory samples), `e2e` (sandbox mode, test-screen placement). Shim map: `fs.*` to `helm_readdir/stat/exists/read_file/write_file`, `childProcess.exec` to `helm_exec`, `pty.spawn` to `pty_spawn/write/resize/kill`, `shell.openPath` to `helm_open_path`, `os` to `helm_os`, and `desktop.helm.*` for Rust-only actions (`git_status`, `find_repos`, `watch_set`, `admin_state`, `set_start_admin`, `restart_app`, `clip_read/write`, `transfer_plan/run`). Details in `docs/ARCHITECTURE.md`.

The app has no Windows title bar: the page draws the Glass strip (`buildTopbar`, `.tauri .topbar`). Every close request (strip close, Alt+F4, taskbar) goes through `guardClose()`, which acknowledges it to Rust (`close_ack`) and asks `confirmUnsavedAll()` first; `closing.rs` closes Helm anyway when the page does not answer a request within 3 s, and a third request within 5 s while a prompt is up closes it too, so Helm can always close. Logging: failures and timings only; never terminal output, file contents, clipboard contents or typed text. Use the latest stable version of anything added.

## Working conventions for this project

- Design changes: show options or mockups first and wait for the user's pick (the user's global rule). Small tweaks to an existing direction can go straight in. Present options inline (widget) or in the existing artifact; do not create new artifacts.
- Keep every existing animation exactly as it looks (springs, materialize, flowing links, pulsing dots, glows, ping). Performance work may make them cheaper, never different.
- App behavior is tested with `npm run e2e` in `e2e/` (must pass before committing app changes).
- Test the page with `_preview.html`, either in the browser pane or with the `agent-browser` CLI (preferred from the terminal; it renders WebGL and real animations). The pane is often hidden, which freezes `requestAnimationFrame`: tiles created in rAF and spring moves will not run there, so verify state through JS rather than screenshots.
- Every change gets an entry under `## [Unreleased]` in `CHANGELOG.md`.
