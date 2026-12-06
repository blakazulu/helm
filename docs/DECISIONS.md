# Decisions

What the user chose while building Helm, in order, and why. Keep to these unless the user changes them.

The mockup files named below (`mockups/roundN-*.html`) were deleted on 2026-11-29; `git show f668771:mockups/<name>` brings one back.

## Concept and style

- **Goal:** "a new terminal, colorful, drag and drop, shows my files in the sidebar, something unusual and advanced", installable as a Claude artifact app.
- **Three concepts were mocked** (`mockups/round1-concepts.html`): Prism (tabbed panes), Canvas (free board of floating windows), Orbit. All three in **apple-design** style at the user's request. **Picked: Canvas**, which became Helm.
- **Look:** dark only, glass materials (heavy for the sidebar, lighter for windows), Apple system colors, springs with damping and response, momentum and rubber-banding. Every existing animation stays exactly as it is.

## Files and Antigravity ideas

- Inspired by Antigravity. Three file views were mocked (`mockups/round2-file-views.html`): File tiles, Split dock, Peek then pin. **Picked: Peek, then pin.**
- All three Antigravity extras were kept: **Claude agent windows**, the **mission control bar**, and **changed-file badges with diffs**.
- Files open on **Edit** by default (not Preview or Diff).
- The diff is **side by side**.
- **Single click peeks, double-click pins** to the board.
- **Double-click on a folder opens Claude in it** (2026-12-05, the user; it opened a terminal before). Terminals stay in the folder's right-click menu.
- **Helm sends Ctrl+L to Claude to close the blank space a list leaves** (2026-12-05, the user's idea): only after the user typed, with scrollback, blank rows under Claude's own input box, never while it works or asks, at most once per 5 s. Resizing the terminal and back did not remove the space; Claude's redraw does.
- **Mockup options are separate pages** (2026-12-05, the user): the session note tells Claude to make one `.html` per option in `mockups/`, never one page with a switcher.
- **`@` in a Claude window opens a file picker like Spotlight** (round 29, 2026-12-05, the user picked variant 1, the Spotlight bar with a preview): only for an `@` at the start of a word, so an e-mail types as usual. Enter adds `@path` to the prompt and closes, Ctrl+Enter adds and stays open. Since 2026-12-05 (the user): the bar sits right at the prompt's input line, and Space or Esc (or a click outside, or Enter with no match) types the `@` and the typed text as written; Backspace in an empty box cancels.
- Closing an unsaved file asks **Save / Don't save / Cancel**.

## Shells

- Shell picker on `+` and on right-click (board and folders). **Default: PowerShell 7**, switchable with Set default (in Settings > Shells since round 6).
- **Every shell runs as administrator** by default (switchable). Done with Sudo for Windows in Inline mode, which the user turned on (registry `Enabled` = 3), or by running the Claude app elevated.
- **The empty board (the user, 2026-12-06):** a double-click opens a Claude window there, in the sidebar folder (it was a terminal); the right-click menu lists Claude here first, then the shells.
- **New file (the user, 2026-12-06):** a folder's right-click menu (and empty sidebar space) has New file above New folder: an empty "New file" with no extension, its name ready to type.
- Right-click on a **file** shows no shell list: Peek, Pin, Open, and runnable items (package.json scripts, or a run command).

## Layout and look details

- The sidebar shows **C:\Code** (many projects), not a single project. Each git project tracks its own changes.
- **"Drop a folder for Claude"** sits at the bottom of the sidebar; the old help text there was removed.
- **16px** default text everywhere, with **Settings** for interface font, code font and size.
- **Top bar and Settings (round 6, `mockups/round6-topbar.html`):** three designs were mocked (Board windows, System Settings sheet, Command center). **Picked: System Settings sheet.** The app's top bar reads Fleet icon, "Helm", ADMIN, then Settings and Keyboard shortcuts; the gear leaves the sidebar there. The artifact and the demo (no top bar) keep Settings and Keyboard shortcuts in the sidebar header. Settings is one centered glass sheet over a dimmed board with sections on the left; every setting lives there, including Default shell and the administrator switch (moved out of the + menu). Keyboard shortcuts is its last section: searchable, grouped by area, drawn from one table in the code. `Ctrl+,` opens Settings everywhere (terminals included) except while a dialog is open. `Ctrl+/` opens the shortcuts the same way, except when a terminal (or agent window) has the focus: there it stays the shell's (undo), the user's decision.
- **File icons: Chips** (tinted tile with a short type code), picked from Chips / Sheets / Shapes. Drawn for Helm, not taken from an icon set.
- **Voice (round 23, `mockups/round23`):** a mic button for Claude windows only, using Claude Code's own voice dictation, turned on in tap mode by Helm's window settings (the user, 2026-12-02). Picked: variant 3, the button beside the prompt that widens while recording. Moved 2026-12-04 (round 27, `mockups/round27`, variant C): the mic is the blue Talk zone at the left end of the Claude status row, which is taller (46px) to hold it; red with a timer and Send while recording.
- **The bar:** movable, resizable in width and height (contents refit), remembers its place. Until it is moved it sits in the middle of the whole window, not of the board beside the sidebar (the user, 2026-12-02); a bar too wide for that stays on the board. Right-click: Show / Fold / Close per window and layouts (Grid, Side by side, Stacked, Cascade, Focus). Ends with a **Files** dropdown; right-clicking a file there opens Show / Fold / Close on top of the list without closing it.
- **Dragging selected text** shows the blue drag ghost. Dropping it on another window (file or terminal) opens a popup **inside that window** with only **Cancel** and **Paste**.

## Performance

- Goal: "fast, not memory/cpu hogging". Rule: every existing animation keeps its exact look; only make it cheaper.
- Approved: a **Reduce effects** switch in Settings that turns off the glass blur (off by default).
- Terminal history defaults to 2,000 lines, adjustable in Settings.

## The Tauri app

- The user moved Helm to **Tauri** (Rust backend, WebView2 front end) so it runs as a real Windows app without waiting for the artifact install feature. One shared `helm.html` serves the app, the artifact and the demo; the artifact stays as the fast design playground.
- **Start as administrator**, on by default: Helm itself elevates once at launch (one UAC prompt), instead of Sudo for Windows per window. Restart now applies a change.
- **Window frame: Glass strip.** Three top-edge designs were mocked (`mockups/round3-top-edge.html`). The user first picked Capsule, then changed the pick to **Glass strip**: a slim glass strip across the top with "Helm", the ADMIN badge and Windows-style minimize, maximize and close, over Windows 11 Mica (Reduce effects turns Mica off).
- **Explorer clipboard:** copy, cut and paste files both ways; clashes ask Replace (Merge for folders), Keep both or Skip.
- **Closing** asks about unsaved files the same way closing a file window does; Cancel keeps Helm open.
- **Logging** added at the user's request: a readable daily log for failures and timings that can be handed to Claude. Never terminal output, file contents, clipboard contents or typed text.
- **End-to-end tests** added at the user's request: Playwright drives the real app (sandbox mode, on a second screen when there is one) and the demo page with one command.
- **Latest versions:** use the latest stable version of anything added (Tauri 2.12, Rust edition 2024, xterm 6; Tauri 3 was alpha, so not used).
- **Installer:** NSIS, per-user (no admin rights to install), product name Helm, Start menu shortcut, Fleet icon.

## The agent cockpit (round 7)

- **Three designs were mocked** (`mockups/round7-cockpit.html`: Bar-centric, Cockpit panel, On the windows). **Picked: all three combined**, on one state model and one set of actions, with one change to the bar.
- **The bar:** an agent's button turns amber while it waits; **hovering it shows the rich status card** (state, task, todo progress, last line, elapsed, context); **a click brings the window forward with a ping**. The bar **never shows answer chips** (variant 1's expanding chips were dropped).
- **The panel:** a right glass panel with Needs you, Running and Ship tabs, toggled by **Ctrl+.** (taken everywhere, terminals included: shells and Claude Code have no use for it and xterm sends nothing for it). It lies over the board's right edge instead of narrowing the board, so no window is resized or refit while it moves. From the keyboard it shows and hides at once.
- **The windows:** a status strip under every agent window's title bar (one strip, the full variant 3 look), an answer tray that slides up inside a waiting window (options, plus yes, continue, do it, and yes to all for several questions), a NEEDS YOU tag, a bell to mute the window. The top bar holds the Needs you pill (with "1 of N"), Running, Ship and the panel button; in the browser version they sit in a small capsule at the board's top right.
- **Ctrl+J** cycles through waiting windows, but stays the terminal's while a terminal has the focus (Claude Code's new line, Enter in shells): never steal keys a terminal needs. Ctrl+Shift+J cycles from inside a terminal too (desktop app).
- **Ship is a sheet** like Settings, reachable from the panel's Ship tab, the Ship pill and the rail's git popover. Conventions are an editable table in Settings > Ship, prefilled from the user's push rules, not logic spread around. A commit only happens with a message the user typed, after the files are shown. Never a force-push. Two modes: Run here, or Hand to Claude ("push" in a new agent window).
- **State comes from the screen** (Claude Code's TUI read from xterm's buffer, on output-quiet edges and, while Helm has the focus, every 1.5 s for working agents in view), with **Claude Code hooks as the optional, preferred signal** installed only from Settings on a click (backup first, merge, never removing anything; uninstall removes exactly Helm's entries). Changed 2026-11-29 at the user's request ("for future installations hooks must be installed automatically"): Helm installs them by itself once, on its first start, and an Uninstall in Settings stays uninstalled. Helm never answers for the user.
- **Notifications** only when Helm is in the background or the window is out of sight; muting is per window. By default they carry only the project and its state; the screen's text needs Settings > Agents > Show the message in notifications.
- **Answers are never stale:** a button answers only the question it was drawn for (the screen is read again on the click), and menus are answered with the option's number key. Keep-alive windows (only ever "hi") stay out of counts and notifications.

## Search (round 9)

- **Three designs were mocked** (`mockups/round9-search.html`: Spotlight, Sidebar search, Search window). **Picked: variant 1, Spotlight**: one centered glass bar for both file names and search in files; Tab, "/" or "#" switches between them in the same bar; content mode widens it with the results on the left and a live preview on the right.
- **Shift twice** opens file names (two quick taps, no other key between); it stays with a terminal or the editor unless Settings > Search turns that on (off by default). **Ctrl+Shift+F** opens search in files from anywhere, terminals included; again or Esc closes it. Opened from the keyboard the bar shows at once (no motion); from a click (Search in this folder) it fades in.
- **Speed is the main requirement:** the app keeps an in-memory index of every file under the sidebar root (built off the main thread, kept current by a watcher, fuzzy matched on all cores) and searches contents with ripgrep's own crates, streaming results and cancelling on each keystroke. Queries are never logged.

## The machine, Android, jobs and watches (round 10)

- **Three designs were mocked** (`mockups/round10-machine.html`: Strip, Dock windows, Control center). **Picked: all three combined.**
- **The strip (variant 1) is machine only:** four live sparklines in the app's top bar (CPU, GPU, VRAM, GPU temperature; CPU and memory without an NVIDIA card). A click opens the Machine dropdown: six graphs, the top processes by VRAM or RAM with End (asks first), the GPU power presets (60%, 90%, the card's default; asks first; a card whose floor is above 60% shows its real percentage), and Open Control center. Outside the app (no top bar) the strip sits in the sidebar's foot, two by two, so it never covers a window.
- **The Control center (variant 3)** is one sheet like Settings with Machine, Android, Scheduled jobs and Watches. It opens from a top-bar button (in the demo, next to Settings in the sidebar header and on the rail) and with **Ctrl+Shift+M** (at once, no motion; from a terminal too). A click springs it in like Settings.
- **Dock windows (variant 2):** every section has a Window button that turns it into a small Helm window on the board, pinnable to a corner (dragging unpins it); closing the window puts the section back in the Control center, which shows where it went meanwhile. Each watch can also be a tiny tile on the board.
- **Sampling:** nothing while Helm is in the background or minimized; one light sample a second while the strip shows; processes only while the dropdown, the Machine section or its window is open. Watches and Windows' own task timers run regardless. CPU temperature is not shown (Windows has no reliable source without a driver): Helm says "CPU temperature not available" rather than a made-up number.
- **Safety:** End refuses Windows' own processes, services, Helm and Helm's own window processes; the power limit and pausing or resuming a Windows task always ask first. Pairing codes are passed to adb and forgotten. Tests never touch the real GPU, adb or Task Scheduler (sandbox fakes).

## Dev servers and the preview window (round 11)

- **Three designs were mocked** (`mockups/round11-devservers.html`: On the rail, Servers panel, Preview-first). **Picked: variant 1, plus variant 2's panel, plus variant 3's side strip with a toggle on the preview window.**
- **The rail (variant 1):** each project chip and project row shows a live dot with the port while its server runs. Resting on the dot (not the chip, which keeps its git popover) shows the server card: log tail, Open preview, browser, Restart, Stop, Phone (QR), and Kill port with the process that holds it. A click on the dot opens the preview.
- **The Servers tab (variant 2):** a fourth tab in the cockpit panel, every server across projects with its live log, local and LAN addresses, QR and actions, plus Other ports (listening processes no Helm terminal owns) with Kill, which always asks first and names the process (program, PID, command, folder, start time).
- **The preview window (variant 3's strip):** a board window with phone 375, tablet 768 and desktop sizes, rotate, back and forward, an address bar for pages on this PC only, reload, reload on save, open in the system browser, and a button that shows or hides the side strip (Mockups, Phone, Server); the strip's state, tab, device, rotation and reload on save are remembered.
- **No devtools button:** WebView2 opens DevTools for the whole webview, not for one frame, and the shipped app builds without devtools; so the preview has no devtools toggle (open the page in the browser for that).
- **Detection:** the terminal's screen on its busy and idle edges (never per output chunk) for servers in Helm terminals, plus the PC's listening ports only while the Servers tab, a card or a preview is open, and on focus. Start runs a project's dev, start, preview or serve script (or python -m http.server for a static folder) in a terminal window in the project, so the log is a real terminal.
- **Safety:** the dev page never sits straight in Helm's page: in the app it is framed by the dev wrapper (`http://helmdev.localhost`, no script), so Helm's own CSP never names localhost and HTML previews cannot reach a dev server; only the frame created as the preview window's may hold the wrapper. The frame has `allow-scripts allow-same-origin allow-forms` (the origin is the dev server's) and never top navigation or modal dialogs. Tauri is vendored with one fix so a frame can never take channel data (terminal output); no capability has `remote`. Kill port uses the Machine dropdown's End checks; Stop ends a process without asking only when it runs under that terminal; in sandbox mode only Helm's children and processes in the sandbox can be ended; the Claude app has no Kill.
- **Reload on save** is off by default for servers that reload the page themselves (Vite, Next.js, Astro and the like) and never fires for logs, databases or anything written within 1.5 s of a load. Python's http.server starts on this PC only (`--bind 127.0.0.1`); the phone action restarts it with `--bind 0.0.0.0`.
- **Send to Claude** types "Go with <file> (<path>)." and Enter into the Claude window in that project whose screen names the mockups folder (the one that made them), else the project's front-most Claude window, or one you pick.

## Window and layout shortcuts

- **Defaults are Ctrl+Shift keys**, taken everywhere, terminals included, and Windows Terminal uses the same family. Checked against xterm 6 (a test records it): Ctrl+Shift+letters, digits, brackets and period send nothing to the shell; Ctrl+Shift+2 sends Ctrl+@ (as Ctrl+Space does), Ctrl+Shift+Enter a plain Enter, and Ctrl+Shift+F1 to F5 their modifier sequences (ESC [1;6P and the like), which shells and Claude Code ignore. Ctrl+letters, Alt+letters and Alt+digits (readline, PSReadLine's digit argument, Claude Code) and Ctrl+arrows stay the shell's.
  - **Ctrl+Shift+A** new Claude window (A for agent, next to Ctrl+Shift+T for a terminal).
  - **Ctrl+Shift+X** close the front window. Not Ctrl+Shift+W: outside the Helm app it closes the browser window. From the keyboard it asks first ("Close <name>? It is still running.", Close / Cancel, Enter is Close only after the dialog's guard, Esc cancels) for any Claude window that has not ended and for a terminal running a command; a file asks about unsaved changes as before.
- **Closing a working Claude window always asks**, from the close light and the menus too (one rule for both). Otherwise the close light closes at once, as before.
  - **Ctrl+Shift+H** fold (hide) the front window, again to unfold. **Ctrl+Shift+Enter** fill the board, again to restore (in a terminal it would only send a plain Enter).
  - **Ctrl+Tab** and **Ctrl+Shift+Tab** next and previous window (the user's pick, 2026-11-29; they work from a terminal and the editor too, since xterm only sends a plain Tab or Shift+Tab for them), **Ctrl+Shift+1 to 9** a window by number, in the bar's order with open files last. Ctrl+Shift+2 is Ctrl+@ in xterm, which Ctrl+Space also sends, so it is not a key a terminal needs.
  - **Ctrl+Shift+F1 to F5** arrange: grid, side by side, stacked, cascade, focus (the bar menu's order). Letters would have used up five more; Ctrl+Shift+arrows are PowerShell's selection keys.
  - **Ctrl+Shift+.** goes to the cockpit's Needs you tab (Ctrl+. shows the cockpit).
  - Not Ctrl+Shift+Z (redo in the editor), Ctrl+Shift+- (Ctrl+_, undo in bash), Ctrl+Shift+V (paste) or Ctrl+Shift+Tab (Shift+Tab, Claude Code's mode switch).
- **Changing them:** Settings > Keyboard shortcuts, in the approved sheet's look: the keys of a window, layout or Needs you shortcut are a button; a click records (Escape cancels, Backspace goes back to the default), Reset all restores every default. A combo any other Helm shortcut uses is refused with the name of that shortcut; so are Ctrl+Alt (AltGr), the Windows key and keys without Ctrl or Alt. A combo a terminal needs is kept with a warning, and inside a terminal that key stays the shell's. The other shortcuts (Settings, Control center, search, the cockpit, the sidebar, editor and terminal keys) keep their keys.
- The editor's and text fields' own keys (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, Ctrl+X, Ctrl+C, Ctrl+V, Ctrl+A), Esc in any combo and Windows' Ctrl+Esc and Ctrl+Shift+Esc can never be bound, and a text field or the editor keeps every combo without Shift. Stored keys are checked again each time Helm starts; any that would be refused now are dropped.
- Keys go by position (`e.code`), so they work on the Hebrew layout. From the keyboard nothing moves beyond what the mouse does: layouts glide on arrange's springs, and the cockpit shows at once.
- In a browser (the demo) the browser may keep some Ctrl+Shift keys for itself; the Helm app gets them all.

## Window edges and minimize

- Every window resizes from all four edges and all four corners, with a "W × H" label (board pixels) next to the pointer while it does. The zones sit mostly outside the frame so the lights, the drag region, scrollbars, the minimap and terminal selection keep their clicks. Same limits as the old corner grip, which keeps its look.
- **The orange light now minimizes** the window into its button in the bar (the user's request); it no longer folds. Its button is dimmed with a small mark under it; a click brings the window back to the same place and size. Clicks animate (a genie-like scale and fade into the button); keys are instant, as every other window key.
- **Fold stays** on Ctrl+Shift+H and in the bar's right-click menu (Fold, Fold all, Unfold all). Double-click on a title bar keeps filling the board.
- **Minimize key: Ctrl+Shift+D** (D for down to the bar), rebindable like the other window keys. Ctrl+Shift+M is the Control center; Ctrl+Shift+W closes the browser window in a browser and cannot be taken there; Ctrl+Shift+B sits next to Ctrl+B (sidebar) and would be easy to mix up; Ctrl+Shift+arrows are PowerShell's selection keys. xterm 6 sends nothing for Ctrl+Shift+D, so no terminal loses it.
- Watch windows have no bar button, so their orange light still folds them.
- The machine strip in the app's top bar sits at the top right, right next to the window buttons (two auto margins had left it floating in the middle of the free space).

## A problem while a terminal runs (round 12)

- Options in `mockups/round12-terminal-notice.html`: Strip (a row under the title bar), Badge (an amber mark in the title bar with a popover), Pill (floating over the terminal's foot). **Picked: Badge.**
- It replaced the dim "Helm: ..." line written into the terminal: ConPTY owns that screen, and its next repaint (any resize) erased or garbled the line. The badge stays until dismissed; a second problem counts up ("2 problems") and the popover shows the latest.

## Name and icon

- Name options were offered; **picked: Helm**.
- Icon options: Wheel, Heading, Fleet, Monogram. **Picked: Fleet** (six terminal windows circling a hub with a `>` prompt, on a dark tile).

## What runs under Claude, and the watch mod (round 17)

- **Everything the user's watch mod shows moves to Helm** (2026-11-30, the user). In the windows where Helm shows it, the mod keeps its pane and band closed and only feeds Helm. Everywhere else, and with an older Helm, it works as before.
- Three places were mocked (`mockups/round17`: the Cockpit panel, a drawer in each window, a side column). **Picked: 2, the drawer.**
- The user then asked for much better animations. Three were built to try (2a Walk the line, 2b Crab parade, 2c Liquid glass). **Picked: 2b, "and i want walk the line"**, built as both together: the crabs leap out of the row onto the lines of their cards, walk along them (where a crab stands is how far its work is), and leap back.
- A crab only celebrates work that finished. One that was stopped falls apart into its pixels; anything else just leaves. A key opens the drawer at once, and reduced motion only fades.
- The mod's questions use the answer buttons, always with Send, a single question too, so one click never sends an answer.
- Helm can ask a mod for four things only: stop one agent or job, keep the cache warm, switch auto-model, choose auto-model's models for that session (round 18). A click older than 15 s is never acted on.

## Mockup rounds

- **The newest mockups come first, with a separator that shows which round is the latest, and the mockup window opens maximized** (2026-11-30, the user). When showing mockups in chat, list the newest first too. A round is the files of one folder made one after the other (a pause of 4 minutes starts the next), by creation time: round 17 had two rounds in one folder, and all its files were saved again later.

## The website (round 20, 2026-12-01)

- It is for developers: "to know what we built and showcase it - so they will want to use it".
- **Picked: "Try it right here"**, with the working demo right under the headline. Not picked: a guided tour of clips, and a one-page overview.
- Three looks were mocked (`mockups/round20`: Helm glass, clean product, print manual). **Picked: Helm glass**, with Helm's own Send to Claude button. The page tells that story.
- The user turned down a diff section: "sounds like every ide on the planet - we need our own uniquness there". **Picked sections: Agents, Mockups, Dev servers and Drift.** Diffs and search get no section.
- **An installer goes on GitHub Releases before the site goes live.** That is a separate job, and the user is asked again before anything is published.

## Installer releases (2026-12-01)

- **Picked: build on GitHub from a version tag**, as a draft release with a checksum and a build record. Not picked: building on the user's PC and uploading it (nobody can check where it came from), and getting a signature first (it would delay the site).
- The first release is 0.11.2. It is **not signed** for now, and people are told so before they install.
- Only the user decides when a draft is published, after installing that exact file. A bad release is fixed in a new version: tags are never moved or reused.
- GitHub does not run Helm's tests. They stay on the user's PC, under the user's rules.
- **Ship's starting push rules stay as they are** (`SHIP_DEFAULT`), for everyone (the user, after the review): they match projects by folder name. The choice was this, or empty rules in a new version.

## Drift, a game behind the windows (round 19)

- The user often watches the board while agents work and asked for a game in the background, with the sidebar folded. Four were mocked (`mockups/round19`): two hands-on (Drift, a boat among the windows; Bug hunt, clicking bugs) and two to glance at (Reef, a fish per Claude window; Night sky, stars from finished tasks). **Picked: Drift** (2026-12-01, the user).
- The windows are islands. Mouse only: it never takes the keys. Started from its button at the end of the bar or Ctrl+Shift+G (can be changed); it folds the sidebar and unfolds it when it stops, only if it folded it.
- **A Claude window waiting on the user pauses it.** Only the water dims, so the user answers in the window; Go to it jumps there, and only Resume goes on.
- **Double-click on the water does nothing while Drift is on** (2026-12-01, the user): no stray terminals while steering. The + button and right-click still open terminals.
- Costs nothing while off, and nothing while Helm is unfocused or minimized (the round stands still). The best score is kept; on or off is not.
- Spec: `docs/superpowers/specs/2026-12-01-drift-design.md`.

## The models auto-model may use (round 18)

- Three places for a gear on the auto-model button were mocked (`mockups/round18`: a small panel, the models in the row, the Settings page). **Picked: the panel, and also in Settings. The panel changes the current session, Settings changes all of them** (2026-11-30, the user).
- **The newer choice counts.** A change in Settings also reaches a session with its own choice, and that session can be changed again after it. The panel says which one it follows, and can go back to Settings.
- Fable stays off until it is turned on, as before. The next stronger allowed model does the work of one that is off, else the strongest allowed one. That also goes for risky and unclear work, which is meant for Opus. A model the user names (`!fable`) always runs, unless the conversation is too long to switch.
- The mod owns the rules and the file (`~/.claude/auto-model/settings.json`), so they also work outside Helm (`/auto-model models`). Without the mod, Helm shows none of this.
- Both buttons show a spinner until Claude answers (the user: "it takes it some time to load it").

## Claude's status in Helm (round 16)

- Three places were mocked (`mockups/round16`: a row under each window, the limits once in the sidebar, details on hover). **Picked: Row under each window, for everyone, with a switch that is on by default** (2026-11-30, the user). It replaces Claude Code's status line in Claude windows that Helm opens.
- The status line is the only place Claude Code gives the limits and the context, so it has to keep running: Helm's prints nothing, and runs the user's own unseen (the user's saves the limits for Prism).
- **The user's Claude Code settings are never changed for this**: each window starts with `claude --settings <file>`. An update cannot lose anything, Claude Code outside Helm is untouched, and an older Helm is never started with an argument it does not know (it would open its window).
- Checked in Claude Code 2.1.332: a status line that prints nothing still takes one empty line.

## Mockups button and hook

- **The mockup button on a Claude window opens the project's existing mockups and types nothing** (2026-11-30, the user). It used to ask Claude for three mockups.
- **A hook tells Claude to save mockups in `mockups` (or `mocks`), the folders Helm watches, and it goes in when Helm is installed** (2026-11-30, the user). Only Claude in a Helm window gets the note. The project's and the user's own instructions come first.
- An Uninstall in Settings > Agents stays, also across updates. One exception: versions up to 0.10.3 lost the hooks in an update and cannot tell that from an Uninstall, so the first install over one of them puts the hooks back.

## Libraries in Helm

- **xterm is built into Helm (`lib/xterm`), no longer loaded from jsdelivr** (2026-11-30, the user). Helm must start and open terminals without the internet. Preview libraries (PDF, Word, Excel) still load on first use.

## Pasted pictures (round 15)

- Three places were mocked (`mockups/round15`: a tray above the prompt, on the divider line, a row at the bottom). **Picked: Row at the bottom, with green labels** (2026-11-30, the user). It replaces round 14's strip under the status strip.
- Pictures go in as one paste, so Claude Code attaches them and shows `[Image #N]`. Claude Code picks the numbers, so Helm reads them off the screen and never counts by itself.

## Window place

- **Helm opens maximized the first time, and after that exactly as it was left** (2026-11-30, the user): place, size, screen, maximized or not.

## A session's place

- **A Claude session opened again comes back at its last position and size** (2026-11-30, the user: "i opened a lot of sessions and when i open them again - i want them in the last position and size that they were"). Kept by session id, never by folder. Helm does not open sessions by itself at the start.
- Only the user changes a place: a move, a throw (where it lands), a resize, filling, and an Arrange layout, since the windows really go there. A smaller board, the sidebar, minimizing and folding do not. A session that filled the board fills it again, and its green button gives back the normal size. It never comes back minimized or folded.
- Open twice (Helm still allows it): the second window opens like any new one, and only the first keeps the place, until it closes or its Claude ends. After `/clear`, the old session keeps its last place and the new one starts with the window's.
- Only Claude windows count, not a `claude` typed into a plain terminal.

## Paths in terminal output

- **A left click on a path opens its full menu; right-click does not** (2026-11-30, the user; it was right-click before). Only a plain click: a drag, a double-click and Shift+click stay the terminal's own text selection, so the menu waits 220 ms for a second click. **Ctrl+click** opens directly. Programs and scripts still ask before they run.

## The Claude artifact is gone (2026-11-29)

- **Helm is the installable app only**, plus the browser demo. The user: "i dont think the artifact anymore - only the installable app". The artifact world (`claude.use('desktop')`: install banner, Allow access, Run as administrator through Sudo for Windows, the Claude-app backends for search, machine, dev servers, git and recent sessions) was removed from the code, and the published artifact on claude.ai was deleted at the user's request. Earlier entries that mention the artifact are history.
- The repo went public the same day under the MIT License; forks keep the notice and credit Helm by blakazulu.

## Update check and in-app update (2026-12-02)

- **Findra's way, not Tauri's updater.** The user: "like we do on findra". One request to GitHub's latest-release API (`update.rs`), a download of the installer that release already carries, a check of its size and SHA-256 (the digest GitHub publishes), then the NSIS installer in silent update mode. Tauri's updater would need a signing key and an update manifest Helm does not keep; the installer is unsigned by decision (the release page says so).
- **A popup at the bottom left on every launch until updated** (mockups/round21/3-release.html, "What's new"): Update now, Update on next close, Dismiss (this launch only, nothing saved). It shows the bullets (at most 20, in a scrolling list) from the release's `## Changes in this version`.
- **Update now warns when work will end.** Agents that are working and open terminals end when Helm closes, so the popup says how many and asks first; the unsaved-files question comes before anything is downloaded. `/R` opens Helm again after the install.
- **On next close** downloads at once, installs when Helm quits, and does not open Helm again.
- **Privacy and safety:** one request at start, none while the switch (Settings > About) is off, never in a debug build; nothing downloaded without a click; downloads only from github.com or `*.githubusercontent.com` over HTTPS, every redirect hop checked, at most 64 MB. The installer runs detached, outside Helm's kill-on-close job, so it survives Helm closing. Logs carry outcomes only, never a version, note text or address.

- **Final review fixes (2026-12-02):** the release check may ask `api.github.com`, a download never may (`Policy::allow_api`). The installer is checked again against the offer's size and SHA-256 right before it runs and is started without Helm's admin token (`spawn_as_desktop_user`), because the updates folder is writable by the user's other programs. One download at a time (Rust refuses a second with `busy`), Cancel returns to the offer at once, reads time out after 30 s of silence, TLS uses Windows' own certificates, and Update now asks again about new work and unsaved files after the download. Known and left: a restart with an install scheduled, and two Helms at once, can lose the scheduled install.

## Process rules from the user

- **Testing** (2026-11-30): no stress tests unless the user asks. E2e tests only for what changed, only before a rebuild, and only after telling the user.
- Show mockups or options before visual changes; small tweaks to a chosen direction can go straight in.
- No em or en dashes and no emojis in user-facing text.

## What's new (round 24, 2026-12-02)

- Picked variant 1 (`mockups/round24/1-sheet.html`): the update popup keeps a short line per change and gets **Show changes**, which opens a centered sheet with the new release only. Past versions are in **Settings > What's new**, one fold-out per version, read from `CHANGELOG.md` built into the program. **Check now** closes Settings when it finds a new version.

## Needs you (2026-12-02)

- The user: "Needs you" pops up only when a reply from Claude comes in and needs answers. Never from re-reading an old question, and not while you are already typing your answer.

## Git in the window (round 25, 2026-12-02)

- Picked variant 1, "Chip" (`mockups/round25/window-git.html`): a git chip in every terminal and Claude window's bar, after the shell name: branch, ahead / behind, a dot for uncommitted changes.
- The user's correction: **hovering the chip shows nothing** (only its tooltip). A **click** opens the menu: Pull, Push, Fetch, then **Switch branch** and **Merge <branch> into**, each opening a sub-menu of branches beside it, the same way.
- New Claude windows (a folder dropped on the Claude button, a folder's "Claude in ...", the shortcut) open in the middle of the visible board, not at its right edge.

## Nova (rounds 30 to 34, 2026-12-06)

- Nova is a voice assistant **inside Helm** (not a separate app), on Gemini Live, free tier only. Name and wake phrase **"Hey Nova"**, said in English; it wakes on that or on a **click** on Nova. English and Hebrew, answering in the language spoken to and switching on request. Work goes to Claude: Nova opens or reopens a Claude session and passes the instructions. Spec: `docs/superpowers/specs/2026-12-06-nova-voice-assistant-design.md`.
- The look took five rounds. Round 30 showed four (Orb, Thread, Halo, Swarm); the swarm, a turning globe of points, went on. Round 31 made it richer three ways (Nebula, Galaxy, Flow); round 32 mixed Nebula and Flow; round 33 improved Nebula three ways (Deep, Neural, Crystal); round 34 joined **Neural and Deep** and tried what goes around it (nothing, an orbit, motes).
- **Picked: round 34 C, Motes** (`mockups/round34/c-motes.html`), **since replaced by round 42 A** (see "Nova's swarm (rounds 40 to 42, 2026-12-06)" below; the behavior here stays, the look and the state colors are round 42's): a sphere of about 1,300 glowing points joined by faint threads (three nearest neighbours each), a smaller nebula inside turning the other way, pulses of light travelling the threads with short tails, nodes flashing as pulses arrive, a wave of flashes per spoken syllable, the side facing the user lighting up while the user talks, the back softly out of focus, a two-layer glowing core, and a sparse cloud of tiny twinkling motes around it. The earlier dust rings were rejected.
- Five states in Helm's colors: resting gray, listening blue (`--blue`, as the Talk zone), thinking purple, working in Claude Claude orange (`--claude`, the sphere flattens toward a ring and turns faster), speaking teal.
- **Floating:** drag it anywhere; the **mouse wheel over it resizes it, 420 to 1280 px**; a click without a drag talks. Captions under it show what was heard and said, right to left for Hebrew. Ctrl+Shift+Y (can be changed) and Settings > Nova show or hide it.
- In Helm (the builder's calls): only the round middle of the sphere takes the mouse, so the windows around it stay usable; it stays inside the board; it draws nothing while hidden, while Helm is minimized or not visible (`document.hidden` stops every frame), or while it rests and Helm is unfocused, and 30 frames a second at rest. **A state other than resting keeps drawing while Helm is unfocused** (the controller's ruling, 2026-12-06): in phase 2 Nova speaks while the user is in another app. The demo plays the mockup's scripted conversation on a click, with Nova's name.

## Nova's swarm (rounds 40 to 42, 2026-12-06)

- The user asked for a new look for Nova. Round 40 B was a gold globe in the style of Brahma Echo; round 41 A made it out of dots (a dotted gold globe); round 42 let the dots change shape three ways (always changing, by state, on waking). **Picked: round 42 A, "but all the shapes from all three"** (`mockups/round42/a-random.html` + `morph.js`, our own code; nothing is taken from Brahma Echo's repository, which has no license).
- Nova is a **swarm of gold dots in lines** that flows into a new random shape every 7 to 10 seconds: globe, torus, double helix, galaxy, nested cubes, a rippling sheet, a trefoil knot, an atom and round 41 A's dotted gold globe. Each dot eases (cubic in-out) to its place in the next shape after its own short delay; a morph takes about 2.2 s and a new one starts from where the dots are, without a jump.
- Front dots brighter and larger, back dots dimmer and tinted by the state; a **glowing heart in the state color**: resting and speaking gold, listening cyan, thinking amber, working violet (these replace round 34's Helm palette colors); a soft bloom.
- **The user's rules:** all effects must look smooth (after seeing jitter in an early round 42 listening state: the voice level is eased and becomes one slow breathing wave across the shape, never per-dot noise), and it must look flawless and sharp when big (drawn at the device pixel ratio, round dots that grow with the box, more dots in a bigger box).
- The builder's calls: the shape stays inside Nova's box in every state, shape and size, the largest shape (speaking, full voice) ends with a clear gap below the "Mic on" chip and above the captions at every size (the reviewer's finding; the globe is about 55 to 61% of the box across), and Nova's caption label and the Settings stage are gold too; 16,000 dots at 1280 px, 6,000 at 420; **a running morph is never "rest"**: it draws at the live 60 frames a second and drops back to 30 when it ends, and at rest with Helm unfocused no morph starts (the controller's ruling, 2026-12-06: every effect smooth); the mouse tilt of the mockup stays out (accepted); reduced motion stays on the globe with a slow spin and no pulse. Settings > Nova's small orb takes the gold heart glow too (the controller's ruling); the tour shows Nova itself.

## Nova's voice and personality (round 35, 2026-12-06)

- Picked option C, "Studio" (`mockups/round35/c-studio.html`): Settings > Nova is a small studio. A stage on top where Nova answers "Good morning" (English or Hebrew) with the picks, voices on the left (All / Female / Male / Neutral), personalities on the right (Straight, Wisecracker, Butler AI, Coach, Your own) with a humor level (None, A little, Plenty, Merciless). Nova's on/off switch sits by the section's name. The Google AI keys move to their own section, **Google AI keys**, right after Nova.
- The user asked for a **description under every voice** (Google's first sentence, such as "Soft, calm, and soothing voice with a higher pitch").
- Whatever the persona, Nova teases no one but the user, never jokes about people the user works with, and humor None means no jokes at all. "Your own" words come after Helm's fixed rules, so Nova still never answers Claude's questions itself and still asks before moving files.

## Nova in the welcome tour (round 36, 2026-12-06)

- Picked option C, "Set up inside" (`mockups/round36/c-setup-inside.html`): the tour gets a sixth step, **Nova**, before "You are ready". It spotlights Nova's sphere with a round cutout and a wider card beside it: what Nova does, the two steps to get a key (a free key at aistudio.google.com/apikey, then paste it here; it is kept in Windows Credential Manager), a key field with Save, and the free-tier disclosure. **The key is pasted right in the card**, no trip to Settings. Foot: pips, Skip tour, Later, Next.
- Save works as Settings > Google AI keys does (add, then test, same messages); a key that works says "Key saved. Click Nova to try it." (phase 1 has no wake word yet). The demo shows the step with a line that keys are added in the Helm app.
- Users who took the tour before Nova get the same card once (the one-time card, without pips, Back or Skip), after start, only in the app, only with no key saved; Later, Escape or a key that works ends it for good.
- The builder's calls: the tour shows Nova for the step even when it is hidden and puts it back after; the one-time card does not show while Nova is switched off in Settings.

## Nova talking: the mic sign, captions and devices (round 37, 2026-12-06)

- Picked option A, "Chip and two lines" (`mockups/round37/a-chip.html`); Nova's animation itself is unchanged. While the microphone is open a small **"Mic on" chip with a pulsing red dot** sits centered on top of Nova, fading in and out (reduced motion: opacity only, no pulse). **The controller's ruling (2026-12-06, final review): the chip shows as soon as the microphone opens** (Rust's `mic` event), not at the first `listening`: the same look, just earlier, and words said while Nova connects are kept and sent once Google answers the setup.
- **The controller's ruling (2026-12-06, final review): a Live rung out of quota is skipped for 60 s, not for the Pacific day.** AI Studio shows Live with no daily cap on the free tier, only tokens per minute, so the notice says "The free per-minute limit for {model} is reached. Switching to {next}." The text rung (3.5 Flash Lite) has a daily cap and stays used up until midnight Pacific.
- Under Nova **two caption lines**: your last words (dim, label "You" in blue) and Nova's answer (bright, label "Nova" in teal). **Notices** (a model switch, the day's limit, a refused key) are an **orange line** under them with a small dot. The demo's scripted conversation uses the same lines. The captions stay while a session is live and fade 6 s after the last one.
- Settings > Nova gets **Microphone and Speaker** rows in the card with "Show Nova on the board", "Default" first (the Windows default).
- The controller's rulings: Nova and a Claude window's dictation never use the microphone at once (a click on the other says so); hiding Nova, turning it off or the tour's Nova step end a session. Play and Hear it in the studio play real samples in the app; the demo says the voices are in the app. The builder's call: a picked device that is not connected still shows in its list, marked "(not connected)".
- **The user's three changes (2026-12-07):** resizing Nova shows no size readout any more (the "480 px" label is gone); Settings > Nova gets a switch **"Show what you and Nova say"** (on by default; off, your words and Nova's answer never show, at once also mid-talk); the **"Mic on" chip moves from above Nova to the middle of the app's top bar**, centered over the whole window (same look and meaning; it never takes the mouse, so the bar still drags the window through it; with too little room between the bar's buttons its label goes and the red dot stays). The demo, which has no top bar, shows it at the top middle of the page. The builder's calls: the switch hides the two caption lines only, so notices (a refused key, no microphone, a model switch) still show; the swarm keeps its size (the captions below still bound it).

## Shortcut keys you can see (round 39 B, 2026-12-06)

- The user wants nearly every action on a key and every key visible. Three ways were mocked (`mockups/round39/`): A, tooltips and menus only (calm, but a key is learned only by hovering); B, hold Ctrl; C, always visible (keys written on the bar all the time, the busiest look). **Picked: B, hold Ctrl** (`mockups/round39/b-hold.html`), on top of A's tooltips and menu keys, which every option had.
- Holding Ctrl alone for half a second shows a small keycap on every visible button that has a shortcut, like Office's key tips: only the last key (X, D, the Enter arrow, 1 to 9). **Blue means Ctrl+Shift, green (dark text) Ctrl alone, purple Shift-based**; the bar shows the legend "Blue Ctrl+Shift, green Ctrl" while they are up. The window lights' tips sit just below the lights; the bar's window buttons carry 1 to 9 on their top edge (the controller's review: at the right end they hid the labels), as do other buttons with words on them. Releasing Ctrl, any other key, a click or the wheel hides them at once; nothing clutters the screen until asked, and Ctrl held alone types nothing, so it is safe in a terminal.
- The builder's calls (the spec's "my call" and the controller's rulings): a Settings > Appearance switch "Hold Ctrl to show shortcut keys", on by default; a pointer down cancels, so a Ctrl+drag in the sidebar never shows them; nothing runs while Ctrl is not held; hidden, covered or minimized controls get no tip, and with Settings or a question open only what is inside it does. Blue is exactly Ctrl+Shift (Ctrl+Shift+Alt is not); every other key that is not Ctrl alone (Alt+1, F5) is purple too, and the legend then adds "purple other keys". Reduced motion: the tips fade only.

## Nova acts (2026-12-06)

- The user: "I want Nova to actually do the things that the keyboard shortcuts do." Nova acts through Gemini Live tools: one `helm_action(id)` runs any shortcut action by its `KEYS` id (its description lists the ids with their labels, so a new shortcut is a new Nova action), and typed tools do what needs input (the Claude tools, search and files). One tool per id was turned down: 117 declarations in every setup would eat the free tier's tokens per minute.
- Keys and Nova run the same code: every action that needs no input and makes sense by voice is an `HK_RUN` entry, which its key handler calls. The rest are in one skip list with the reason (`NOVA_SKIP`): keys that act on what has the keys (arrows, Esc, terminal, editor and viewer keys), typing and the mouse, answering a question or Claude (only the user does), the permanent delete (never), and what a typed tool does instead. A new `KEYS` id must be in one or the other (a test fails otherwise). (2026-12-07: most of the skipped keys now run on what the call names, see "Nova asks for spoken approval, and does every shortcut"; a new id is runnable, the same as another, done by a typed tool, or skipped with its reason.)
- The page owns the catalog: it sends its tool list with `nova_start`; Rust checks it (a list of named declarations, at most 32 KB) and declares it in every Live setup after `end_conversation`. The text rung has no tools and Nova says there that it can only talk.
- Every tool call is answered exactly once: the page's answer, or "That took too long." after 30 s. A failure Helm toasts while the action runs (no window in front, no git repository) is the answer Nova says. An action that asks first (closing a Claude window, a running command or an unsaved file) leaves its question on screen and Nova says to answer it; nothing runs by voice while a question is up. Nova shows "working" while a call runs, and the quiet end waits for it.
- The builder's call on a dropped link: calls of the dropped socket are never answered, not on the resumed session either (an answer for an old socket's call could break the resumed one); the page is told to stop them and their late answers are dropped, so the user asks again. A call Gemini cancels (the user talks over it) is dropped the same way. Nova's heart leaves "working" for listening when its calls are dropped. The page runs calls one at a time, so a toast is only ever the answer of the call that showed it.
- Logs: the tool's name only as one of Helm's fixed words, ok or failed, and ms; never arguments, answers or a name the model made up. The setup log has the catalog's size in bytes.
- `win.jump` takes the window number as `n`; Nova never hides itself (`app.nova`) or starts the tour (`app.tour`, whose Nova step holds Nova; since 2026-12-07 the tour starts once the talk ends): either would end the talk with the call unanswered, so Nova says to say goodbye first; `win.layouts` opens the bar's menu over the bar; the file actions (save, Inspector, pin, open in its app) go to the open peek, else the front file window.
- The builder's call on "no question" when typing into Claude: a question is what the cockpit counts as one (a menu on screen, or "Needs you" with its question). A reply that only ends in a question, which the cockpit has already settled to idle or done (the same rule that keeps it out of "Needs you"), does not block Nova; a menu or a window waiting on you always does, and Nova never answers either. Typing also waits while Nova's own text is still going in, and is refused while you have text half typed in that box.
- The builder's call on open_claude with instructions: Nova waits up to 10 s inside the call, then says the text goes in once Claude is ready and keeps waiting in the background, up to a minute from the open, even after the talk ends (you asked for it in that talk). It gives up, with a note on screen, if the window closes, Claude ends or fails, you send a prompt there yourself, or the minute runs out; answering Claude's start-up question (trust this folder) does not count as sending a prompt. "Window n" is the window's place in the bar, as the window shortcuts count.
- The builder's calls on the file tools: a file or folder is a path from the sidebar folder (or an absolute one inside it) or a name, matched against the search index's files and the folders found under the sidebar folder; two good matches ask. A ".." anywhere in a path (also "..." or ".. ", which Windows reads as "..") is refused before anything is looked up, and so is anything outside the sidebar folder; the sidebar folder itself is never moved, renamed or deleted. A move or copy runs only after the user's click in Helm's question on screen (see below; superseded 2026-12-07 by the spoken approval phrase); a name already in the target folder is never replaced: the moved or copied one gets a number added (keep both), which the question says. Delete opens Helm's own Recycle Bin question and waits up to 20 s for your click (the call queue and the 30 s limit allow no more); after that, or when the call is called off, Nova says the question is up and only your click there deletes. A long move or copy goes on past 20 s the same way. Rename, New folder and Delete are in the app only, like the sidebar's file actions; search, open, project status, move and copy work in the demo too. New folder takes its name at once (`fs_new_folder` with a name, refused when taken) instead of making "New folder" and renaming it. search_files and search_in_files also show their search in the search bar (for search in files with Match case, Whole word, regex and the globs turned off, so it shows what Nova counted). A folder search shows the files of the best folder in the search bar (its path from the sidebar folder, then "/"), since the bar lists files; the answer names that folder (the user: "search for a folder").
- Final review fixes (2026-12-06): projects are the sidebar folder's own folders plus every git project under it, also deeper ones the sidebar never opened (the search index's list, as the search bar's project menu has them). The system text tells Nova the rules too: bigger jobs (reorganizing a folder, changing code) go to Claude through open_claude with instructions; before a move or copy, say what goes where (Helm then asks on screen; superseded 2026-12-07: Nova asks for the spoken approval phrase); when a tool answers choices, ask; never answer Claude's questions; files only under the sidebar folder; say briefly what it did.
- Every wait inside a call ends 27 s after the call came (the queue counts), so the page answers before Rust's 30 s "That took too long.". Delete and move or copy take as their answer only the toast shown while they start (busy) and their own result, never another toast shown while they wait; Cancel in the delete question answers "You cancelled it. Nothing was deleted." (not an error). helm_action's toggles say where they left things (the sidebar folded or shown, the Control center, the agent panel, the Claude list, Drift, the front window filled or folded, the Inspector), and an action that would do nothing says why (the search bar never opens over Settings; the sidebar does not move while a rename is open). win.fill is the same action as win.max, so only win.max is in the catalog.
- Typing into Claude reads the screen again right before Enter: a menu that came up meanwhile gets no Enter (a note says so). Two Esc presses within a second in a Claude window clear what Helm counts as half typed there (Claude Code clears its box on the second Esc); Ctrl+U and Ctrl+C clear it at once. When Nova skips Enter for a menu, its text counts as typed in that box. An action still running when the call's time is up answers "Helm is still doing it." with no state. open_claude called off while it waits for Claude leaves the window open and shows a note that nothing was typed. A catalog Rust refuses no longer stops Nova: it starts without tools, talking only, with one log line.
- Superseded on 2026-12-07 by "Nova asks for spoken approval" below: Moves and copies are confirmed on screen like deletes (the user, 2026-12-07: a spoken yes could not be proven reliably from transcripts). move_items and copy_items are one call: Nova says what goes where, and Helm asks in its own question, like Delete's: the title "Move a.txt to dest?" (or "Copy 3 items to ...?"), what goes where, a note when a name is already there (both kept, the new one with a number), Cancel, and Move or Copy as the default, so Enter runs it and Esc cancels. The call waits up to 20 s (the call's budget) and answers what the user chose; with no click by then the question stays up, Nova says to click Move there, and a later click still runs it (its result toast is not taken for another call's answer). A call called off leaves the question for the user the same way. This replaces the spoken yes of fix rounds 1 to 3 (turn numbers, voice proof, yes words), which is gone.

## Nova asks for spoken approval, and does every shortcut (2026-12-07)

- The user: "the on screen approval - i dont like it - if an action requires user approval - ask for it specifically - for example - close the settings window - nova should say - please say 'I approve closing settings'. the same for other actions." This replaces the on-screen question for Nova's move, copy and delete (the section above). The sidebar's own delete and paste, by mouse and keys, keep their questions.
- What needs approval: deleting (to the Recycle Bin only, never for good), moving, copying, renaming, closing anything (windows, Settings, Ship, the Control center, the Claude list, the agent panel, the search bar, the peek), minimizing, folding and unfolding, filling the board, arranging windows (grid, side by side, stacked, cascade, focus), pasting into a terminal, Ctrl+C in a terminal, saving a file, folding the sidebar, resetting its width, hiding the Inspector, stopping Drift, and resuming Claude sessions. What runs at once: new folder, sending to Claude, opening and showing things, searching, switching tabs and sections, bringing a window to the front, scrolling, the picture, PDF and video keys, listing and status, and bringing minimized windows back. The rule is one table in `helm.html` (`NOVA_ACTS`, an `approve` flag per action; for a toggle it depends on the state: opening the Control center runs, closing it asks). End process, Kill port and pausing a task are not Nova actions, so their own questions stay as they are.
- How: the first call answers at once with `needs_approval` and the phrase, "I approve" plus the action's words ("I approve closing settings", "I approve minimizing 3 windows", "I approve folding dagi and helm", "I approve deleting notes.txt"). Nova asks the user to say it and never says it as the user's. The same call again runs only when the user was heard approving it; a call for anything else replaces the request; the approval is used once.
- Heard approval, all of: the user's caption (Gemini's transcript of the microphone) has "approve" in any form, or the Hebrew מאשר, מאשרת, מאשרים, אישור; at least one word naming the subject (a window's or file's name, the object like "settings" or "grid", a count; in English or Hebrew, fuzzy as Nova's name matching; the verb alone never counts, so "I approve closing settings" never approves closing a window); no negation just before it ("don't", "not", "no", לא, אל); the caption started after the request, within 2 minutes, in the same talk, while Nova was not speaking and at least 800 ms after she stopped. A later "no", "cancel", "wait", לא or בטל takes it back. The builder's call: the caption only needs a word of the subject, not the exact phrase, because transcripts drop and change words; the window or file names the phrase holds must be named back when it names them.
- Nova's own voice: Rust never sends the microphone to Gemini while her voice plays, or for 300 ms after (the barge gate); only a barge, which stops her voice first, sends it. So her "I approve ..." is never in the user's caption; the 800 ms quiet rule is a second guard.
- "make sure all keyboard shortcuts can be done by nova": `helm_action` takes `window` (names or bar numbers, several, or "all"), `n`, `direction`, `option` and `text`. The keys that act on what has the keys now run on what the call names: a terminal's copy, paste, Ctrl+C and scroll; the picture, PDF and video keys of the open file; the search bar's mode, options and results; Settings' and the Control center's sections; the agent panel's tabs; a preview window's back and forward. Ids that are another's action (`win.fill` is `win.max`) or that a typed tool does (Delete is `delete_items`, Esc is the new `close_panel`) say so. Left out, each with its reason: arrow keys and clicks inside lists and menus, typing (the shell's line editing, the editor, @ mentions, addresses), the right-click, Ctrl held alone, reload, Claude's dictation (it needs the microphone Nova uses), answering a question or Claude, the permanent delete, and hiding Nova or ending the talk by key.
- "when it's multiple things at once - it can't do it": close, minimize, restore, fold and unfold take several windows or all of them in one call, with one approval for the set. Filling the board, focus and the per-window actions take one window. The welcome tour, asked for by voice, starts once the talk ends.
- "to give it more control over windows - each open window should get an id and description": every window gets an id for its life ("w" and a number, never reused while Helm runs, never shown on screen). `list_windows` (at once) lists each one: id, kind, title, project (the folder's name, no paths), the state of a Claude window (working, waiting, idle, done) or a terminal (running, idle), its place in the bar, and whether it is in front, minimized or folded. Every `window` argument takes these ids (first), names or bar numbers; Nova calls `list_windows` when a request names windows loosely and acts on ids.
- "when it responds after doing something i said - keep the responses short - if i ask it to rearrange as a grid - it should respond - done": after an action works, Nova confirms in one to three words in the user's language and her persona's style (Straight "Done.", Wisecracker "Sorted. Obviously.", Butler "Very good.", Coach "Grid's up!", Your own in its own style), with no restating and no follow-up offer; a failure is one short sentence with the reason; information (lists, status, search results) stays as long as needed. The tools stopped saying what they did on a plain success ("Moved 1 item.", "Closed settings."), so there is nothing for Nova to read out; answers that carry something needed stay (the approval phrase, refusals, which file or project a spoken name matched, a toggle's new state).
- "it only opened 1" (resume the last 4 sessions): `resume_claude` takes `count` (the newest N, of one project or of all projects, at most 8) or `which` as a list of numbers ("2 and 4", as `recent_sessions` numbers them) or words of titles, opens each in its own window, skips and brings forward one already open, and asks one approval for the set.

## Captain's log, the easter egg (round 26, 2026-12-03)

The user asked for an easter egg on three clicks of Helm's name or icon and picked all of the mockup's ideas together (`mockups/round26/easter-egg-2-all.html`): the icon spins like a ship's wheel, a ship sails along the bottom of the board at the same time as a big terminal types a hello and its checks, and that terminal then grows into a big Captain's log (four counters, Ports of call, Ship's records). The ship and its wake were made richer on request. The first two clicks turn the icon a notch. The app's top bar icon and name left the drag region for it (no maximize on a double-click there); the sidebar header's "Helm" works too, which is the way in the demo. The demo shows sample numbers.