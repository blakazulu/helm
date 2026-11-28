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

### Agent cockpit with real Claude Code

Tests use a fake Claude Code; this is the real one. Use a scratch project.

1. Start a Claude window. Its strip shows Working while it thinks, Needs you when a permission prompt appears. Answer from the Needs you tray (Allow, Deny, a numbered option): the same key presses Claude Code expects arrive, and the window carries on. Answer once from the tray and once in the window itself.
2. Two prompts in a row for different commands: the first tray answer never approves the second.
3. Settings > Agents > Claude Code hooks > Install: it shows what it adds, `~/.claude/settings.json` gets three Helm entries, nothing of yours is removed, and a backup appears in `%LOCALAPPDATA%\Helmackups`. Uninstall: only Helm's entries go. Check your own hooks survived both ways.

### Ship with a real remote

Make a throwaway repo with a remote first (for example an empty private GitHub repo), with a `CHANGELOG.md` that has an `[Unreleased]` entry.

1. Change a file, open Ship: the changed files, the checklist and the branches look right; with no commit message nothing commits.
2. Ship with a message: commit, fetch, push; the remote shows the commit. Then a two-branch convention (main, then staging): merge and both pushes happen.
3. A project with a version bump command: the changelog section is moved into a dated version in the same commit.
4. Only then try it on a real project, and check `git rev-list --left-right --count origin/<branch>...<branch>` is `0 0`.

### Notifications in Windows

With Helm minimized or behind another window, let a Claude finish, fail and ask a question. A Windows notification appears each time, naming only the project and what happened (unless Show the message is on). Clicking it brings Helm and the window forward. The bell on a window mutes it; Windows Focus assist does not break Helm.

### GPU power presets (as admin)

Helm as admin, on the real RTX card: Machine > a power preset asks first (Cancel is selected). Apply one and check `nvidia-smi -q -d POWER` shows the new limit; set the original back. Without admin the presets say why they cannot apply.

### Android with a real phone

1. USB: the phone appears with its battery. Wireless: pair (Helm keeps name, address and port, not the code), then Connect.
2. Build and install on an Android project runs in a terminal window; Install latest installs the newest APK and starts the app.
3. Logcat streams and filters; the phone unplugged shows as gone.

### Windows scheduled tasks

In the Control center > Scheduled jobs, pick a harmless task of your own (one that only writes a file). Run now (asks first) runs it and the last result updates; Pause then Resume (asks first) changes its state in Task Scheduler. Windows' and other vendors' tasks are not listed.

### Dev servers on a real project

1. Start a real Vite or Next project from the project's right-click menu: the rail dot goes orange then green with the port; its card shows the name and version, uptime and log.
2. Open preview at phone, tablet and desktop size; save a file and the page reloads. Open in browser works.
3. The QR code opens the page on your phone on the same Wi-Fi (Windows may show a firewall prompt the first time; allow private networks).
4. Leave a server running outside Helm: it shows under Other ports. Kill port asks first and names the process; the port frees.

### Large video streaming

Open a real video of several GB (pinned and peeked): it opens at once, seeks anywhere without a long wait, and Helm's memory in Task Manager stays flat.

### Spotlight on the real `C:\Code`

Start Helm with `C:\Code` as the sidebar folder. Shift twice: names are found within a minute of starting (the index builds in the background), `node_modules` and ignored files are skipped, and Helm's memory (WebView2 plus helm.exe) stays reasonable after a few searches (the index itself is about 23 MB per 300,000 files). Make, rename and delete a file in Explorer: the results follow.

### Desktop shortcut option in the installer

Run the installer: the last page offers "Create desktop shortcut", unticked by default. Install once without it (no shortcut on the desktop) and once with it (shortcut appears); uninstalling removes it.

### Minimize and restore

Minimize a terminal (orange button and `Ctrl+Shift+D`): it shrinks into its bar button, the button is dimmed, the shell keeps running (a build keeps printing). Click the button: it returns to the same place and size with its output. A minimized Claude that needs you still shows amber and `Ctrl+Shift+J` restores it. Quit and start Helm again: layout is as expected.

### Your real folders

- An `npm install` (or a build) in a terminal on a real project: the board stays smooth, and git badges catch up within a few seconds after it ends.
- Claude windows start `claude` (it must be on PATH).

## Performance

The latest numbers (a 60-minute soak with 12 terminals and 6 Claude windows, output floods, window churn, a disk storm, search under load, failure cases) are in [STRESS.md](STRESS.md); rerun them with `npm run stress` from `e2e/` before a release or after terminal, pty, watcher or search changes.

Kept as history (the first baseline, 2026-11-26, `npm run e2e:perf` on a release build in sandbox mode, Ryzen 9 9900X3D): idle with 3 terminals and 5 git projects used 1.1% of one core in all and 408 MB private memory (helm.exe 12 MB, WebView2 299 MB, shells 97 MB); a 50,000-line burst took 3.5 s with no page long task and a longest frame gap of 7 ms. Idle cost is mostly the page's looping animations in WebView2. `npm run e2e:perf` still measures this; the table that was here is replaced by STRESS.md, which has the same kind of numbers over far longer runs.

## Artifact app (Claude desktop "Install as app")

"Install as app" has not reached the user's account, so the artifact's real mode (the `desktop` capability) has never run. The Tauri app now covers the same features for real; the artifact path is still only tested in demo mode: shells through `desktop.pty.spawn` and Sudo for Windows, `git status` polling through `childProcess.exec`, `window.setOptions` and the drawn dock icon.

## Ideas

- Profile the looping animations (flowing lines, pulsing dots) on the real app before changing anything; while visible, lines that pass under glass windows make the blur recompute each frame, and Reduce effects removes that cost. Every animation must keep its exact look.
- See `docs/ROADMAP.md` for features.
