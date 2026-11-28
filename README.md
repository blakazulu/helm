# Helm

A colorful, Apple-style desktop terminal where shells, files and Claude Code agents float on one board, for working across every project in `C:\Code`.

Helm is a single page, [helm.html](helm.html), that runs two ways: as its own Windows app (built with Tauri, see [Run Helm as an app](#run-helm-as-an-app)) and as a Claude artifact installed from the Claude desktop app.

- **Artifact:** https://claude.ai/artifact/DLfcCBCoSNzAxmDz84cafK
- **Source:** [helm.html](helm.html) (everything: styles, markup, script) and [src-tauri/](src-tauri) (the app's Rust backend)

## Run Helm as an app

**Build** (needs Rust and the Tauri CLI: `cargo install tauri-cli --locked`):

```powershell
cd src-tauri
cargo tauri build
```

This makes `src-tauri\target\release\bundle\nsis\Helm_<version>_x64-setup.exe`, a per-user installer (no admin rights needed to install).

**Install:** run that setup file and follow it. Helm installs to `%LOCALAPPDATA%\Helm`, adds Helm to the Start menu with the Fleet icon, and can be removed from Settings > Apps like any app. Open it from the Start menu. When you uninstall, ticking **Delete the application data** also removes Helm's saved layout, settings and logs; left unticked, they all stay for the next install.

**Start as administrator** is on by default: Helm asks Windows for approval once when it opens, then Helm and everything it starts (shells, Claude windows, scripts) runs as administrator, and the taskbar reads "Helm (admin)". The switch sits at the bottom of the `+` and right-click shell menus; a change applies the next time Helm starts, and **Restart now** applies it at once. Decline the prompt and Helm opens without admin ("Running without admin"). The setting lives in `%LOCALAPPDATA%\Helm\settings.json`.

**Files and Explorer:** copy or cut files in Explorer, then select a sidebar folder in Helm and press `Ctrl+V` (or right-click the folder > Paste). The other way round, right-click a sidebar file or folder > Copy or Cut (or `Ctrl+C` / `Ctrl+X`), then paste in Explorer. A name that is already there asks Replace, Keep both or Skip. `Ctrl+V` in a terminal while files are on the clipboard types their quoted paths.

**Closing:** the close button, `Alt+F4` and the taskbar all ask about unsaved files first (Save, Don't save, Cancel). When Helm closes, every shell and program it started closes with it. If Helm ever stops answering, press close again after a few seconds and it closes anyway.

**Logs:** `%LOCALAPPDATA%\Helm\logs`, one file per day (Settings > Logs > Open logs folder). They hold failures and timings, never terminal output, file contents, clipboard contents or anything you type.

**Tests:** `npm run e2e` in `e2e/` tests the app and the demo, see [End-to-end tests](#end-to-end-tests).

## Install as a Claude artifact app

1. Open the artifact link in the Claude desktop app.
2. Use **Install as app** (artifact menu or the banner on the page). This is a beta feature; if you don't see it, it has not reached your account yet.
3. Open Helm from your apps and click **Allow access** so it can run shells and read and write files.

Until it is installed, Helm runs a demo with a sample `~/Code` folder and fake shells.

## What it does

**Board**
- Terminals, Claude agents and files are glass windows you can fling, resize, fold and fill. Lines flow between related windows.
- Double-click the empty board for a terminal. Drag a folder onto the board for a terminal there.
- Right-click the board for a shell picker that opens a terminal where you clicked.

**Sidebar**
- Starts on `C:\Code` (falls back to your home folder) and remembers the folder you pick.
- Every git project is marked with its branch and how many files changed. Changed files turn yellow (`M`), new files green (`U`), and glow when they change.
- File icons are "chips": tinted tiles with a short type code (TS, PY, MD, `{}` and more).
- Click a file to peek at it, double-click to pin it to the board.
- Right-click a folder: open a terminal (any shell) or Claude there. Right-click a file: Peek, Pin, Open in its app, and run it. For `package.json` the menu lists its scripts and runs them with npm, pnpm, yarn or bun.
- **Drop a folder for Claude** at the bottom starts Claude Code in that folder.

**Files**
- Opens on Edit with syntax colors; `Ctrl+S` saves. Markdown and images have Preview.
- Changed files have a side-by-side Diff against the last commit.
- Closing a file with unsaved changes asks Save, Don't save or Cancel.
- Drag selected text onto another file or a terminal: a popup inside that window asks Cancel or Paste.

**Shells**
- `+` (or right-click) picks PowerShell 7, Windows PowerShell, Command Prompt, Git Bash or WSL. PowerShell 7 is the default; Settings > Shells changes it.
- **Run as administrator** (artifact app, in Settings > Shells; the Windows app has Start as administrator in Settings > Administrator instead) is on by default. It needs Sudo for Windows in **Inline** mode (Settings > System > Advanced) or the Claude app running as administrator. Each admin window shows a Windows approval prompt.

**Bar (mission control)**
- Lists every terminal and agent with a live working/idle dot, plus a **Files** dropdown of pinned files.
- Drag its dotted handle to move it, its right edge or top-right corner to resize; it remembers both.
- Right-click it to Show, Fold or Close a window, or to arrange all windows: Grid, Side by side, Stacked, Cascade, Focus front window.

**Settings** (the gear in the Windows app's top bar, or next to `+` in the artifact; `Ctrl+,`)
- A sheet over the board with Appearance, Terminal, Shells, Administrator (Windows app), Logs, About and Keyboard shortcuts.
- Interface font, code font and text size (16px default, `Ctrl+=`, `Ctrl+-`, `Ctrl+0`).
- Terminal history: how many lines each terminal keeps (2,000 by default).
- Reduce effects: turns off the glass blur, the heaviest thing to draw. Animations stay the same.
- Default shell, the administrator switch, Detailed logs, the logs folder (or Copy log), the version and the link to Helm on claude.ai.
- **Keyboard shortcuts** (`Ctrl+/`): every shortcut, grouped and searchable.

**Performance notes**
- Terminals draw on the GPU, so heavy output (installs, builds) stays smooth.
- Git is checked only for projects you are using, and right after a terminal finishes, not on a constant timer.
- Each window is a real shell process. PowerShell 7 uses noticeably more memory than Command Prompt or Git Bash, so pick a lighter default shell if you keep many windows open.

## Keyboard

The full list is in Helm: Settings > Keyboard shortcuts (`Ctrl+/`). The main ones:

| Keys | Action |
| --- | --- |
| `Ctrl+,` | Open Settings |
| `Ctrl+/` | Show every keyboard shortcut |
| `Ctrl+B` | Fold the sidebar to the rail and back |
| `Ctrl+Shift+T` | New terminal (default shell) |
| `Ctrl+Shift+C` | Copy terminal selection |
| `Ctrl+S` | Save the file you are editing |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Text size up / down / reset |
| `Esc` | Close a peek, menu, dialog or Settings |

## Develop

The page has no build: edit `helm.html`, preview it, then republish to the same artifact. For the app, `cargo tauri dev` in `src-tauri` builds and starts a debug Helm on your real folders (its `beforeDevCommand`, `tools/build-web.ps1`, wraps `helm.html` into `dist/index.html`); restart it after editing `helm.html`.

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1
```

Serve the folder (`python -m http.server 5517`, also in `.claude/launch.json`) and open `http://localhost:5517/_preview.html`. The local preview always runs demo mode.

### End-to-end tests

Playwright drives both the real desktop app and the demo page. Needs Node 24, Rust and the Tauri CLI.

```powershell
cd e2e
npm install
npx playwright install chromium
npm run e2e        # everything: builds the app and the demo page first
npm run e2e:app    # the desktop app only
npm run e2e:demo   # the demo page only
npm run e2e:perf   # measurements: idle CPU, memory, a 50,000-line burst (not part of npm run e2e)
```

While building, run only what a change touches: `npm run e2e:affected` reads the changes since `origin/master` (or `--base <ref>`, or `--working` for uncommitted edits), maps each file, and for `helm.html` each changed line, to area tags through `e2e/areas.json` (helm.html is split into named regions at its section comments), adds two smoke tests and runs those areas in the app and the demo. It prints the areas and why, the `cargo test` filters for changed Rust modules (`--rust` runs them) and a reminder to run the stress suite when terminal, pty, watcher or search code changed. Changes it cannot place run the full suite. `npm run e2e:area -- windows sidebar` runs chosen areas, `--dry` only prints the selection, and `npm run check:tags` checks that every test has an area tag. Run `npm run e2e:full` once before a push or an installer build; `npm run hooks:install` adds an opt-in git pre-push hook that does that for you (`npm run hooks:install -- --remove` removes it).

Stress and soak runs (long; not part of `npm run e2e`): `npm run stress -- --minutes 60` runs every scenario on a release build in sandbox mode: a soak with 12 terminals and 6 fake Claude windows, a flood of output with typing latency measured, 500+ windows opened and closed, a disk storm, searches under load, failure cases (a dead shell, a dead WebView2 page process, a locked file or clipboard, missing tools) and log rotation. `--only soak,flood` picks scenarios, `--flood-minutes`, `--big` (files in the large project) and `--sample` (seconds between samples) tune them, `--build` rebuilds the release test build (`src-tauri/target/perf`, no installer). Each run writes CSVs (`page.csv`, `proc.csv`), the app's log and a JSON summary to `e2e/test-results/stress/` (a later run of the same scenario replaces its JSON summary; the CSV folders are named by time). The latest results are in [docs/STRESS.md](docs/STRESS.md).

The app runs in sandbox mode (`HELM_E2E=1`, `HELM_E2E_ROOT=<temp folder>`): it works on a throwaway folder with test git projects and keeps its settings, logs and browser data inside that folder, so your own folders and settings are never touched. The tests build the app with `e2e/tauri.e2e.json` on top of its config, which adds a test-only permission (resizing the window from the page) and creates the window hidden; a normal build never has either. In sandbox mode the app shows its window centered on the test screen, so it never appears on your main screen first: the screen named by `HELM_E2E_SCREEN` (a display name such as `\\.\DISPLAY1`, or a number counting screens from the left, starting at 0), otherwise the largest screen other than the main one with at least 1280x800 of usable space, otherwise the main screen. Screens smaller than that (such as a small status display) are never used. The demo tests run headless; with `--headed` their browser opens on the same screen. A failed test leaves a screenshot and the app's log in `e2e/test-results/e2e/`.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DECISIONS.md](docs/DECISIONS.md), [docs/TODO.md](docs/TODO.md), [CHANGELOG.md](CHANGELOG.md).
