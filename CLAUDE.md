# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Helm is a desktop terminal app built as a **Claude artifact**: one self-contained page, `helm.html`, published to claude.ai and meant to be installed as a desktop app through the Claude desktop app's "Install as app" feature. Installed, it uses the artifact `desktop` capability to run real shells (pty), read and write files, and run git. Anywhere else (browser, artifact panel, local preview) it runs a **demo mode** with a fake `~/Code` folder and fake shells.

- Live artifact: https://claude.ai/artifact/DLfcCBCoSNzAxmDz84cafK (also in `artifact.json`). There is only one artifact; never publish a new one, always republish to this URL.
- No build step, no package manager, no tests. Everything is in `helm.html` (CSS, markup, one inline script).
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
- Each test file gets a fresh sandbox (`alpha`: git, one modified and one untracked file; `beta`: clean git; `notes`: plain folder) and its own app, killed (process tree) when the file is done.
- Tag tests `@app` or `@demo` (projects pick by tag); fixtures `app`, `sandbox`, `preview` come from `e2e/fixtures`. Every feature adds `e2e/tests/<feature>.spec.ts` covering the app, and the demo where the feature exists there.
- `.taurignore` hides `e2e/` from the Tauri CLI; without it the CLI takes `e2e/package.json` for the front-end folder and `beforeBuildCommand` fails.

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

**File view.** `fileView()` is shared by the peek overlay (`openPeek`) and pinned file windows: Preview (Markdown, images), Edit (textarea over a highlighted `<pre>`, `hl()`), and a side-by-side Diff (`diffLines` + `sideRows`) against the last commit. Saves go through `FS.write`; closing an unsaved file goes through `askSave` / `askChoice`.

**Changes and git.** `REPOS` tracks every git project found in the sidebar (root repo plus any folder containing `.git`, via `findRepos`). `refreshRepo` runs `git status --porcelain` per project; `CHG` is the union of all changes and drives sidebar badges (`updateBadges`), glows and diffs. Only active projects are checked (`activeRepos`: the root's repo, visible project rows, projects with a window or peek): every 4 s while a terminal in them is working, every 15 s otherwise and only while Helm has focus, plus right away when a terminal goes quiet (`refreshSoon`), on focus, and on save (`refreshFor`). In the Tauri app (`IN_TAURI`, via `desktop.helm`): `refreshRepo` gets a project's status in one Rust call (`git_status`, which runs `git --no-optional-locks -c core.quotepath=false status` so it never rewrites `.git/index` and non-ASCII names come through), `findRepos` uses `find_repos`, and a file watcher (`watch_set`, `src-tauri/src/watch.rs`) on the tops of `activeRepos()` calls `refreshFor` on each change (`syncWatch` / `watchHit`, at most once a second per project); the timer then runs every 60 s (`pollMs()`), or 4 s if the watcher cannot start or some project could not be watched (`watchFailed`; those keep the 4 s / 15 s rule, `watched` ones only need 50 s). `git_status` also returns the branch (`-b` header), so the pill follows outside checkouts. In Rust, overflow rescans are throttled (one per 5 s plus one trailing) and Helm's own folders (`e2e::own_dirs`: data, logs, WebView2 profile) are never reported.

**Shells and admin.** `detectShells()` finds PowerShell 7, Windows PowerShell, cmd, Git Bash and WSL (Windows) or login/zsh/bash/fish. "Run as administrator" uses Windows `sudo` in Inline mode (`ADMIN.mode` = `elevated` / `sudo` / `none`); each new window then shows a UAC prompt.

**Menus.** One menu system: `openMenu()` + `renderMenu()` (shell list, groups, Set default, admin switch), with a stacked sub-menu (`subMenu`, `ctx.sub`). Used by the + button, right-click on board / folders / files / bar, the Files dropdown, and Settings (`buildSettings`, `ctx.build`).

**Bar ("mission control").** `renderStrip()` lists terminals and agents with live state plus a Files dropdown; it can be moved, resized in both directions (`fitStrip` rescales its buttons via `--ss`) and remembers its place (`canvas-terminal-strip`).

**Performance rules.** Terminals use the xterm WebGL renderer (`useGpu`, max 12, falls back on context loss). State changes update one bar button (`stripState`), never rebuild the bar. `drawLinks()` is coalesced per frame and updates existing paths. Settings has Terminal history (default 2000 lines) and Reduce effects (`html.lite`, no backdrop blur). Do not reintroduce per-output-chunk DOM work.

**Sizing.** All CSS font sizes and control heights are `calc(Npx*var(--k))`; `--k` = chosen size / 13 (16px default). `applySettings()` sets `--k`, `--ui`, `--mono` and updates open terminals.

## Planned: Tauri

The user plans to wrap Helm in Tauri (Rust backend, WebView2 front end) so it runs as a real app without the artifact install feature. Keep UI code talking only to the `FS` and session interfaces so a third backend (Tauri `invoke` commands) can slot in next to demo and Claude desktop. In Tauri, git refresh comes from a file watcher calling `refreshFor(path)`, with the timer as a 60 s safety net. See `docs/TODO.md`.

## Working conventions for this project

- Design changes: show options or mockups first and wait for the user's pick (the user's global rule). Small tweaks to an existing direction can go straight in. Present options inline (widget) or in the existing artifact; do not create new artifacts.
- Keep every existing animation exactly as it looks (springs, materialize, flowing links, pulsing dots, glows, ping). Performance work may make them cheaper, never different.
- Test with `_preview.html`, either in the browser pane or with the `agent-browser` CLI (preferred from the terminal; it renders WebGL and real animations). The pane is often hidden, which freezes `requestAnimationFrame`: tiles created in rAF and spring moves will not run there, so verify state through JS rather than screenshots.
- Every change gets an entry under `## [Unreleased]` in `CHANGELOG.md`.
