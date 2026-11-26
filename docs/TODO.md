# Open work

## Not verified yet (needs the installed app)

"Install as app" has not reached the user's account, so real mode has never run. Everything below was only tested in demo mode:

- Real shells through `desktop.pty.spawn`, the shell picker paths, and `sudo` Inline elevation (one UAC prompt per window).
- Sidebar on the real `C:\Code`, project detection, `git status` polling, diffs from `git show HEAD:`.
- Saving files (`fs.writeFile`, CRLF kept), opening files in their app.
- Claude agent windows typing `claude` (assumes `claude` is on PATH).
- package.json scripts and file run commands.
- Window options, the drawn Fleet icon, layout restore.

## Performance pass: done, still to measure

Done in the page (see the "Performance design" section of ARCHITECTURE.md): smarter git checks, GPU terminals, no bar rebuild per output chunk, link lines updated in place, lighter editor gutter, Terminal history setting (2,000 default), Reduce effects switch, faster badge counting.

Left on purpose:
- The looping animations (flowing lines, pulsing dots) were not changed. Browsers already stop painting them while Helm is hidden. While visible, flowing lines that pass under glass windows make the blur recompute each frame; Reduce effects removes that cost.
- Nothing was measured on the real app yet. Once Helm runs for real (installed artifact or Tauri), profile idle CPU with several terminals and projects open, and heavy output (an `npm install`), before doing more.

## Tauri build (planned)

Goal: Helm as a real Windows app (Rust backend, WebView2 front end) that runs today, without the artifact install feature.

- Add a third backend next to demo and Claude desktop: Tauri `invoke` commands for shells (pty, for example the `portable-pty` crate), files (list, read, write, stat), git, and opening files. Pick the backend at startup; UI code keeps using `FS` and sessions.
- Done: git polling replaced with a file watcher (`notify` crate) that calls `refreshFor(path)`; the timer is a 60 s safety net in the app.
- Handle admin shells natively instead of through Sudo for Windows.
- Keep the artifact as the design playground; decide how the two stay in sync (one shared `helm.html`).
- Plan it before building: brainstorm and write a plan first.
