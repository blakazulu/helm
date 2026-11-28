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

**Install:** run that setup file and follow it. Helm installs to `%LOCALAPPDATA%\Helm`, adds Helm to the Start menu with the Fleet icon (a desktop shortcut is an option on the last page, unticked by default), and can be removed from Settings > Apps like any app. Open it from the Start menu. When you uninstall, ticking **Delete the application data** also removes Helm's saved layout, settings and logs; left unticked, they all stay for the next install.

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

**Top bar** (desktop app)
- The Fleet icon, "Helm" and an ADMIN badge when it runs as administrator, then buttons for Settings, Keyboard shortcuts and the Control center, each with a tooltip naming its key.
- The machine strip at the top right: four live sparklines (CPU, GPU load, VRAM, GPU temperature; CPU and memory on a PC without an NVIDIA card). Click it for the Machine dashboard.
- A "Needs you" pill with a count, Running, Ship and the cockpit panel button.

**Board and windows**
- Terminals, Claude agents and files are glass windows you can fling, fold and fill. Lines flow between related windows.
- New windows open at 800 x 600. Resize from any edge or corner; a small label shows the size while you drag.
- The orange button minimizes a window into its button in the bar (a file goes into Files). Its shell keeps running; click the button to bring it back where it was.
- Double-click the empty board for a terminal. Drag a folder onto the board for a terminal there. Right-click the board for a shell picker.
- Terminals draw on the GPU, so heavy output stays smooth.

**Sidebar**
- A rail: drag its edge to resize (double-click resets), `Ctrl+B` folds it to one chip per project, and a click on a chip peeks the full sidebar.
- Starts on `C:\Code` (falls back to your home folder). Every project gets its own color, shown on its chip, its row, and the borders of terminals and Claude windows working in it.
- Rest the pointer on a project chip or row for the git changes popover: branch, ahead and behind, and the changed files (click one for its diff).
- The Claude popover lists recent sessions and recent folders (both fold and unfold, and Helm remembers) and starts Claude Code in a folder. **Drop a folder for Claude** does the same.
- Works like Explorer (desktop app): multi-select with Ctrl and Shift click, Ctrl+A and Shift+arrows; copy, cut and paste with Explorer's own clipboard; drag to move, Ctrl+drag to copy; Delete to the Recycle Bin (with a confirm) or Shift+Delete for good; F2 rename; New folder. When a program holds a file, the message names it.
- Right-click a folder to open a terminal (any shell) or Claude there, start a dev server or search in it. Right-click a file for Peek, Pin, Open in its app and run. For `package.json` it lists its scripts and runs them with npm, pnpm, yarn or bun.
- File icons are tinted chips with a short type code. Changed files turn yellow (`M`), new files green (`U`).

**Files**
- Opens on Edit with syntax colors; `Ctrl+S` saves. Changed files have a side-by-side Diff against the last commit. Closing with unsaved changes asks Save, Don't save or Cancel.
- Previews: Markdown, PDF (pages, thumbnails, search), Word, HTML, CSV and Excel sheets, and images (zoom, pan, Fit and Actual size). Most open with an Inspector panel (`Ctrl+I`).
- Video and audio play in place with a floating control capsule; large videos stream straight from disk.
- A slim minimap beside long files, and quiet scrollbars that appear when you scroll or move to the edge.
- Drag selected text onto another file or a terminal: a popup inside that window asks Cancel or Paste.

**Claude agents (the cockpit)**
- Each Claude window shows a status strip: Working, Needs you, Finished or Failed, with the current task, todo progress and context use.
- `Ctrl+.` opens the cockpit panel. **Needs you** lists waiting windows with an answer tray (answers are checked against the question before they are typed), **Running** lists Claude windows, busy terminals and dev servers, and **Ship** and **Servers** are the other tabs.
- **Ship** follows each project's push convention (branches, merge, changelog check, version bump) with a checklist and a commit message you type. Edit the conventions in Settings > Ship.
- Windows notifications when a Claude finishes, fails or waits while Helm is in the background; the bell on a window mutes it.
- Settings > Agents can install optional Claude Code hooks for more reliable states. It shows what it adds, backs up `settings.json`, and Uninstall removes only those entries.

**Search**
- Press Shift twice to find a file by name under the sidebar folder (loose matching, recent files first). `Ctrl+Shift+F` or `Tab` searches inside files. Results peek at the matching line; `Ctrl+Enter` pins.

**Machine and Control center** (`Ctrl+Shift+M`)
- One sheet with Machine (graphs, top processes with a guarded End, GPU power presets), Android (devices, wireless pairing, build and install, logcat), Scheduled jobs (your Windows tasks: run now, pause, resume) and Watches (a command run every few minutes, with a ping when its output changes).
- Each section has a Window button that docks it on the board as a small window.

**Dev servers**
- A green dot with the port on a project's chip and row while its dev server runs. Rest on it for the server's card: address, uptime, log, Open preview, Restart, Stop, a QR code for your phone, and Kill port.
- The Servers tab lists every server, plus programs holding other ports.
- The preview window shows a localhost page at phone, tablet or desktop size, with reload on save, and a side strip with the server's controls.

**Shells**
- `+` (or right-click) picks PowerShell 7, Windows PowerShell, Command Prompt, Git Bash or WSL. PowerShell 7 is the default; Settings > Shells changes it.
- **Run as administrator** (artifact app, in Settings > Shells; the Windows app has Start as administrator in Settings > Administrator instead) is on by default. It needs Sudo for Windows in **Inline** mode (Settings > System > Advanced) or the Claude app running as administrator. Each admin window shows a Windows approval prompt.

**Bar (mission control)**
- Lists every terminal and agent with a live working/idle dot (amber when a Claude needs you), plus a **Files** dropdown. Hover a Claude button for its status card.
- Drag its handle to move it, its edge or corner to resize; it remembers both.
- Right-click it to Show, Minimize, Fold or Close a window, or to arrange all windows: Grid, Side by side, Stacked, Cascade, Focus front window.

**Settings** (`Ctrl+,`)
- A sheet over the board: Appearance, Terminal, Shells, Administrator, Agents, Ship, Logs, About and Keyboard shortcuts, with a search.
- Fonts and text size (16px default, `Ctrl+=`, `Ctrl+-`, `Ctrl+0`), terminal history (2,000 lines by default), Reduce effects (no glass blur), default shell, Detailed logs, the logs folder.
- **Keyboard shortcuts** (`Ctrl+/`): every shortcut, grouped and searchable. Window, layout and Needs you shortcuts can be rebound by clicking their keys.

**Performance notes**
- Git is checked only for projects you are using; in the app a file watcher triggers it, with a 60 s timer as a safety net.
- Each window is a real shell process. PowerShell 7 uses noticeably more memory than Command Prompt or Git Bash, so pick a lighter default shell if you keep many windows open.
- Measured numbers are in [docs/STRESS.md](docs/STRESS.md).

## Keyboard

The full list is in Helm: Settings > Keyboard shortcuts (`Ctrl+/`), and the window, layout and Needs you shortcuts can be rebound there. The main ones:

| Keys | Action |
| --- | --- |
| `Ctrl+,` | Open Settings |
| `Ctrl+/` | Show every keyboard shortcut |
| `Ctrl+Shift+M` | Open or close the Control center |
| `Ctrl+B` | Fold the sidebar to the rail and back |
| `Ctrl+Shift+T` | New terminal (default shell) |
| `Ctrl+Shift+A` | New Claude window |
| `Ctrl+Shift+X` | Close the front window |
| `Ctrl+Shift+D` | Minimize the front window to the bar |
| `Ctrl+Shift+H` | Fold the front window |
| `Ctrl+Shift+Enter` | Fill the board with the front window |
| `Ctrl+Shift+F1` to `F5` | Arrange: grid, side by side, stacked, cascade, focus |
| `Ctrl+Shift+1` to `9` | Jump to a window |
| `Shift` `Shift` | Search file names |
| `Ctrl+Shift+F` | Search in files |
| `Ctrl+.` | Show or hide the cockpit |
| `Ctrl+J` | Next Claude window that needs you (`Ctrl+Shift+J` inside a terminal) |
| `Ctrl+Shift+C` | Copy terminal selection |
| `Ctrl+S` | Save the file you are editing |
| `Ctrl+I` | Show or hide the Inspector |
| `F2`, `Delete` | Rename, delete in the sidebar |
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
