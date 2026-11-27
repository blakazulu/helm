# Open work

## Manual checks for the user (Helm desktop app)

Everything else is covered by `npm run e2e` (sandbox mode). These need your real system, so they are yours to do once.

### Install

1. Run `src-tauri\target\release\bundle\nsis\Helm_<version>_x64-setup.exe` (after `cargo tauri build` in `src-tauri`). It asks no admin rights and installs to `%LOCALAPPDATA%\Helm`.
2. Start menu: **Helm** is there with the Fleet icon. Open it.
3. The taskbar shows the Fleet icon. Close Helm and check Task Manager: no `pwsh`, `cmd`, `bash` or `claude` left from Helm.
4. Settings > Apps > Installed apps lists Helm. Uninstall with **Delete the application data** unticked: `%LOCALAPPDATA%\Helm\logs`, `%LOCALAPPDATA%\Helm\settings.json` and `%LOCALAPPDATA%\com.helm.app` all stay. Install again, then uninstall with it ticked: all three are gone (and `%LOCALAPPDATA%\Helm` if nothing else is in it).

### Start as administrator (UAC)

Start Helm from the Start menu, from a normal (not elevated) session. Logs: `%LOCALAPPDATA%\Helm\logs`. Setting: `%LOCALAPPDATA%\Helm\settings.json` (absent = on).

1. **Accept.** With no settings file, start Helm. Expect exactly one UAC prompt; click Yes. Helm opens; the taskbar and window title read "Helm (admin)" and the strip shows ADMIN. New terminals show the ADMIN tag; `net session` in one succeeds; no per-window prompts. In Settings > Administrator the switch reads Start as administrator and is on. Log: `admin state elevated=true ... relaunched=true`.
2. **Decline.** Close Helm, start it again, click No at UAC. Helm opens once (no second prompt), toast "Running without admin", title "Helm", terminals have no ADMIN tag. Log: `admin approval declined; running without admin` and `admin state elevated=false ... declined=true`.
3. **Turn off from an elevated Helm.** Start Helm and accept UAC. Open a file, edit it without saving. Settings > Administrator: turn the switch off; Restart now appears. Click it: the save prompt appears; Cancel keeps Helm open. Click Restart now again, choose Don't save: Helm closes and reopens with no UAC prompt, title "Helm", no ADMIN tags, `settings.json` has `"start_admin": false`, layout and settings intact. Log of the old Helm: `restart done as="desktop user"`; the new one: `admin state elevated=false start_admin=false`. If the new window does not open, or opens as admin, report it with the log.
4. **Off stays off.** Close Helm and start it again: no prompt, normal Helm.
5. **Turn on from a normal Helm.** Settings > Administrator: switch on, Restart now: Helm closes, one UAC prompt, Yes: "Helm (admin)".

### Explorer clipboard (Explorer's own window)

Do these once with Start as administrator on (Helm shows ADMIN) and once with it off. Use a scratch folder, for example `C:\Code\clip-test` with a few files and a subfolder, and open it in Helm's sidebar.

1. Copy in: in Explorer select two files and a folder, Ctrl+C. In Helm click a sidebar folder, press Ctrl+V. Expect "Copied 3 items"; the folder opens and lists them; the Explorer originals are still there.
2. Cut in: in Explorer select a file, Ctrl+X. In Helm right-click a folder > Paste. Expect "Moved 1 item"; the file is gone from the Explorer folder (press F5 there).
3. Copy out: in Helm right-click a sidebar file > Copy (or click a file, Ctrl+C). In Explorer open another folder, Ctrl+V. Expect a copy; the Helm file stays.
4. Cut out: in Helm click a sidebar folder, Ctrl+X. In Explorer paste into another folder. Expect the folder to move; Helm's sidebar drops it within a second or two.
5. Clash: copy a file in Explorer that already exists in the target sidebar folder, paste in Helm three times: Skip (nothing changes), Keep both (`name (2).ext` appears), Replace (content replaced). Copy two clashing files and tick Apply to all once.
6. Big folder: copy a folder of about 2,000 files in Explorer, paste in Helm. The toast counts up ("Copying N of M"), and you can drag windows and type in a terminal while it runs.
7. Terminal: copy two files in Explorer (one with a space in the name), click a terminal, Ctrl+V. Expect `'C:\...\with space.txt' C:\...\other.txt ` at the prompt (PowerShell; Command Prompt uses double quotes). Copy some text in a browser, Ctrl+V in the terminal: text pastes as before.
8. Into itself: right-click a folder > Copy, then right-click one of its subfolders > Paste. Expect "Cannot paste <name> into itself".
9. Root: copy a file in Explorer, click empty space under the sidebar rows (no row stays selected), press Ctrl+V: it lands in the sidebar's own folder. Right-click that empty space: Paste and New folder are there.
10. Cut out, admin: with Helm as admin, Cut a sidebar file and paste it in Explorer. Expect the file to move (gone from its old folder in Explorer, F5) and to disappear from Helm's sidebar within about 5 seconds, or at once when you click back into Helm. If the file stays in its old folder in Explorer, note it: that is the one case the tests could not run (they never run as admin).

### Sidebar file actions (Explorer's ways)

Use a scratch folder open in the sidebar. Once with Helm as admin, once without.

1. Drag a file onto another sidebar folder: the folder lights up with a ring and the file moves. Hold Ctrl when you let go: it is copied instead (the cursor shows a plus). Drag a folder onto one of its own subfolders: the cursor says no, nothing moves. Drag onto the empty space under the rows: it moves to the sidebar's own folder.
2. Select a file, press Delete: "Move <name> to the Recycle Bin?"; Cancel (or Escape) keeps it, Delete (or Enter) sends it to the Recycle Bin (restore it from there). Shift+Delete: "Delete <name> permanently?", Cancel keeps it, Delete permanently removes it (not in the bin).
2a. Ctrl+click and Shift+click several rows (and Shift+arrows, Ctrl+A): they all highlight. Drag one of them onto a folder: all move. Right-click one: the menu says "3 items" with Copy, Cut and Delete; Copy and paste them in Explorer; Delete asks "Move 3 items to the Recycle Bin?".
3. F2 on a row: type a new name, Enter. Escape keeps the old name. A name with `?` or one that is taken says why and stays open.
4. Right-click a folder (or empty space) > New folder: "New folder" appears with its name ready to type.
5. Open a file in Word or Excel (or keep a file open in another program that locks it), then Delete or rename it in Helm: the message names the program, for example "report.docx is in use by: WINWORD.EXE (1234)".

### Drag and drop with the real mouse

`npm run e2e` drags with the real mouse pointer (`e2e/tests/dragdrop.spec.ts`), but Windows refuses that synthetic input in some sessions (the tests then skip with "blocked"), so check it once by hand:

1. Drag a sidebar folder onto an empty spot of the board: a terminal opens there, in that folder.
2. Drag a sidebar file onto a terminal: its quoted path is typed at the prompt.
3. Select text in a file window and drag it onto a terminal: the Cancel / Paste popup opens inside the terminal.
4. Drag a sidebar folder onto "Drop a folder for Claude": a Claude window opens in it.
5. Drag a file from Explorer onto the sidebar: nothing happens (Helm's page stays).
6. Drag a sidebar file onto another sidebar folder with the real mouse: it moves; with Ctrl held at the drop, it is copied.

### Open in its app while Helm is admin

With Start as administrator on (Helm shows ADMIN), right-click a sidebar `.txt` file > Open in its app. Notepad (or your default editor) opens it; in Task Manager > Details, add the Elevated column: the editor shows No. Do the same with a folder: Explorer opens it.

### Your real folders

- An `npm install` (or a build) in a terminal on a real project: the board stays smooth, and git badges catch up within a few seconds after it ends.
- Claude windows start `claude` (it must be on PATH).

## Performance

Measured 2026-11-26 with `npm run e2e:perf` (`e2e/perf/perf.spec.ts`) on a release build with the test config (`cargo tauri build --no-bundle --config e2e/tauri.e2e.json`, `HELM_E2E_EXE` pointing at it), in sandbox mode, on the user's PC (Ryzen 9 9900X3D, 24 threads). Window visible on the test screen, default settings (glass blur on, Mica on). CPU is the CPU time of Helm's whole process tree (helm.exe, its WebView2 processes, the shells), from `Win32_Process` kernel + user time, before and after; memory is private bytes.

| What | Result |
| --- | --- |
| Idle, 3 PowerShell terminals, 5 git projects in the sidebar, 2 minutes after 30 s to settle | 1.1% of one core in all (0.05% of the whole CPU): WebView2 1.0%, shells 0.1%, helm.exe 0.03% |
| Memory (private) | helm.exe 12 MB; WebView2 (6 processes) 299 MB; shells (3 pwsh + 3 conhost) 97 MB |
| Burst: 50,000 lines printed in one terminal | done in 3.5 s; no page long tasks (none over 50 ms); longest gap between frames 7 ms; CPU during it about 2 cores (the shell 1.06, WebView2 0.79, helm.exe 0.18) |

Reading: idle cost is the page's looping animations (flowing lines, pulsing dots) in WebView2; Rust and the watcher are near zero. The burst never blocks the page. Not measured automatically: a real `npm install` (needs the network; the burst stands in for it) and a 5-minute idle run (the 2-minute run is steady; set `HELM_PERF_IDLE_S=300` to repeat it longer).

## Artifact app (Claude desktop "Install as app")

"Install as app" has not reached the user's account, so the artifact's real mode (the `desktop` capability) has never run. The Tauri app now covers the same features for real; the artifact path is still only tested in demo mode: shells through `desktop.pty.spawn` and Sudo for Windows, `git status` polling through `childProcess.exec`, `window.setOptions` and the drawn dock icon.

## Ideas

- Profile the looping animations (flowing lines, pulsing dots) on the real app before changing anything; while visible, lines that pass under glass windows make the blur recompute each frame, and Reduce effects removes that cost. Every animation must keep its exact look.
- See `docs/ROADMAP.md` for features.
