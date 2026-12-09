# Helm architecture

A map of how Helm fits together, for anyone who wants to read, change or fork it. For every function name and edge case, see the deep dive in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). For a clickable version of this page, open the [interactive architecture map](https://raw.githack.com/blakazulu/helm/master/docs/architecture.html) ([source](docs/architecture.html)).

## The big idea: one page, a Rust backend under it

All of Helm's interface is one self-contained web page, built from the parts in [`page/`](page/) (joined by `tools/stitch.mjs`): styles, markup and a single script, with no bundler. The terminal library it needs, xterm.js, ships with it in [`lib/`](lib/README.md), so Helm starts without the internet. Helm is an installable Windows app; the same page also runs in a browser as a demo, and only the layer under it changes:

| Mode | Where it runs | What gives it real powers |
| --- | --- | --- |
| **Helm app** | A Windows app built with Tauri 2 and WebView2 | A Rust backend in `src-tauri/` |
| **Demo** | Any browser | Nothing: sample files and pretend shells in memory |

The page never asks which mode it is in when it does ordinary work. It talks to two small interfaces, and each mode plugs its own implementation in at startup.

Helm started as a Claude artifact; that path was removed on 2026-11-29, and the app is the way to run Helm.

```mermaid
flowchart TB
  subgraph Page["page/ (the whole interface)"]
    UI["Board, sidebar, file views, cockpit,<br/>search, Control center, dev servers, settings"]
    IF["Two interfaces:<br/>FS (files) and sessions (shells)"]
    UI --> IF
  end
  IF -->|demo| Demo["Demo: in-memory files,<br/>scripted shells and agent"]
  IF -->|app| Shim["tauriDesktop() shim:<br/>same names, same results"]
  Shim -->|invoke and channels| Rust["Rust backend (src-tauri/src)"]
  Rust --> OS["Windows: ConPTY shells, files, git,<br/>clipboard, Task Scheduler, NVML, adb"]
```

### The two interfaces

- **`FS`**: list a folder, load a file, load its last committed version, write, and a few path helpers. The demo starts with a fake `~/Code`; `startReal()` swaps in the real one.
- **Sessions** (`makeSession`, `makeAgent`): a shell or a Claude window with `onData`, `onState`, `onExit`, `write`, `resize` and `kill`. Terminals and agents in the UI only ever use these.

### The shim

In the app, `tauriDesktop()` gives the page a `desktop` object (files, shells, commands) whose names and result shapes the page was written against. Each call becomes a Tauri `invoke` of a Rust command. Rust-only extras (git status in one call, the file watcher, search, machine data and more) sit under `desktop.helm`.

## Inside the page

The script is long but organized in blocks, each owning one part of the screen:

| Part | Main pieces | What it does |
| --- | --- | --- |
| Board and windows | `makeWindow`, `createTerm`, `openFileTile`, `arrange`, `drawLinks` | Glass windows with spring physics, resize from every edge, minimize into the bar, flowing link lines, layouts |
| Bar | `renderStrip`, `stripState` | Every terminal and agent with a live state dot, the Files dropdown |
| Sidebar | `REPOS`, `CHG`, `updateBadges`, `renderRail`, `SEL` | File tree, git badges, project colors, the folded rail, Explorer-style file operations |
| File view | `fileView`, `openPeek`, `makePreview` | Edit with syntax colors, side-by-side diff, previews for documents, sheets, images and media, the Inspector panel |
| Agent cockpit | `t.ag`, `AGP`, `ckPaint`, `ckTryAnswer`, `shipRun` | Reads Claude Code's screen to know its state, the answer tray, notifications, Ship |
| Search | `SP`, `spBackend` | Spotlight-style file name search and search in files |
| Control center | `MC`, `AD`, `JB`, `WT` | Machine graphs and processes, Android, scheduled jobs, watches |
| Dev servers | `svState`, `openPreview` | Finds running servers, preview window with device sizes, QR code |
| Remote status | `REM`, `rmPoll` | GitHub CI, Netlify and pull requests as marks on project rows |
| Settings | `openPrefs`, `KEYS`, `applySettings` | The settings sheet, one shortcut table, text size and fonts |

## The Rust backend

`src-tauri/src/` holds one module per job. `commands.rs` is a thin layer: blocking work runs on a worker thread and is timed into the log.

| Group | Modules | Job |
| --- | --- | --- |
| Core | `lib`, `commands`, `job`, `closing`, `logging`, `perf`, `settings`, `admin` | Startup order, a kill-on-close job so every child process dies with Helm, safe closing, logs, Start as administrator |
| Shells and files | `pty`, `exec`, `fsops`, `os`, `fileops`, `transfer`, `clip`, `locks` | ConPTY terminals, commands, reading and writing files, Recycle Bin, copy and move, the Explorer clipboard, "who is locking this file" |
| Projects | `git`, `watch`, `remote` | Git status in one call, a file watcher that triggers refreshes, CI and deploy status through `gh` and netlify-cli |
| Search | `search`, `grep` | An in-memory index of every file name with fuzzy matching on all cores; search in files with ripgrep's crates |
| Agents | `agents`, `claude` | Optional Claude Code hooks, notifications, recent Claude sessions |
| Previews | `preview`, `media` | Private origins that serve HTML previews, the dev-server wrapper and streamed video |
| Machine | `machine`, `android`, `jobs`, `servers` | CPU and GPU samples, processes, adb, Task Scheduler, listening ports |
| Window | `frame`, `e2e`, `patch_check` | Rounded corners and Mica, sandbox mode for tests, a compile-time check that the Tauri patch is in place |

## How data flows

### Terminal output

```mermaid
sequenceDiagram
  participant Shell as Shell (ConPTY)
  participant Pty as pty.rs
  participant Page as the page
  participant Xterm as xterm.js (GPU)
  Shell->>Pty: output bytes
  Pty->>Page: batches over a Channel (at most one per 8 ms)
  Page->>Xterm: write(batch)
  Xterm-->>Page: parsed
  Page-->>Pty: pty_ack (flow control)
  Note over Pty: Over 512K unacknowledged:<br/>the pump waits, the shell's writes block
```

A flood of output never piles up in the page: Rust pauses the reader until xterm catches up.

### Git changes

```mermaid
flowchart LR
  Disk["A file changes on disk"] --> Watch["watch.rs<br/>(notify, 300 ms debounce)"]
  Watch --> Refresh["refreshFor(project)<br/>at most once a second"]
  Refresh --> Status["git_status<br/>(one Rust call, never rewrites .git/index)"]
  Status --> CHG["CHG: every change in every project"]
  CHG --> Paint["updateBadges: rows, rail chips, glows, diffs"]
```

Only active projects are watched (the root's project, visible rows, projects with a window open). A 60 second timer is only a safety net.

### Agent state

Helm never asks a model what Claude is doing. It reads the bottom of the terminal's screen with a pure parser (`AGP`) on the busy and idle edges, after you type, and every 1.5 seconds for agents in view while Helm has the focus. Optional Claude Code hooks write small state files that a watcher picks up, and the newer reading wins. Two more hooks only tell Claude to save HTML mockups in the project's `mockups` folder, which Helm watches. Every view (status strip, bar button, hover card, cockpit) reads the same model, `t.ag`, and repaints once per frame.

### Search

The file name index is built off the main thread when the sidebar folder is set, then kept current by its own watcher. Name queries are fuzzy-matched on all cores. Search in files streams results back in batches, and a new search cancels the old one.

## Security model

- **The page is locked down.** A strict Content Security Policy: scripts only from Helm itself (Tauri adds hashes for its inline script) and from jsdelivr, where the PDF, Word and Excel preview libraries are pinned to exact versions with integrity hashes. Frames may only load Helm's own preview origins.
- **Previews get their own origins.** HTML previews load from `helmpreview://`, video from `helmmedia://` (random one-file tokens), dev servers inside a wrapper on `helmdev://`. None can reach the network or Helm's backend.
- **Patched Tauri.** WebView2 gives every frame Tauri's internals, so the vendored Tauri only serves channel data to Helm's own origin. A test tries to steal terminal output from a frame and must fail.
- **Everything ends with Helm.** All child processes join a Windows job with kill-on-close.
- **Logs are clean.** Failures, counts and timings only.

## Performance principles

- Terminals render with WebGL (up to 12 at once, with a fallback).
- No DOM work per output chunk or per scroll event; everything is coalesced to one frame.
- State changes update one button, never rebuild a list.
- Polling happens only for what is visible and only while Helm has the focus.
- Heavy libraries (pdf.js, mammoth, read-excel-file) load on first use only.

Measured numbers: [docs/STRESS.md](docs/STRESS.md).

## Tests

Playwright drives the real app (over the WebView2 DevTools protocol, in a sandbox folder) and the demo page. `e2e/areas.json` maps every file and every page part to test areas, so a change runs only the tests it affects. Stress runs cover hours of soak, output floods, hundreds of windows, disk storms and failure cases. See [CONTRIBUTING.md](CONTRIBUTING.md#testing-a-change).

## Where to go next

| You want to | Read |
| --- | --- |
| Find a function or an edge case | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Know why something works the way it does | [docs/DECISIONS.md](docs/DECISIONS.md) |
| See what is planned | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Build, run and test | [CONTRIBUTING.md](CONTRIBUTING.md) |
