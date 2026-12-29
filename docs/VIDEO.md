# Nova video: features and script

A video of up to 3 minutes that shows friends what Nova is and why it exists. Narration in English, voiced with VoiceStudio.

This is the plan and script of that first film, kept as it was, so it shows Nova before Codex, OpenCode, teams, the inner browser and Nova AI. The current one-minute film, "Every agent. One board.", is described in [video/nova-film/README.md](../video/nova-film/README.md), and the website's pictures and clips in [video/nova-capture/README.md](../video/nova-capture/README.md). What Nova does today is in the [README](../README.md).

## Why Nova exists

As a senior developer today, I hardly write code. I write prompts, review results, make decisions, watch GitHub and Netlify, and run several agents on the same project or on different projects at once. VS Code, WebStorm and Antigravity are built around an editor, with agents added on the side. Nova is built around the agents, with an editor added on the side.

| | IDEs (VS Code / WebStorm / Antigravity) | Nova |
| --- | --- | --- |
| Main object | The file you are editing | The agents and terminals that are running |
| Scope | One project per window | Every project on one board |
| Agents | Their own built-in agents, in a chat panel | The Claude Code CLI you already use, as is, as many as you want |
| Your job | Writing code | Prompting, reviewing, deciding, shipping |

## Features to show

### Agents
- **The board:** terminals and Claude windows from every project on one canvas, linked with flowing lines, laid out as grid, side by side, focus and more.
- **Project colors:** each project's color on its sidebar dot, folders, and the border, scrollbars and link lines of its windows.
- **Status strip on every Claude window:** Working, Needs you, Finished or Failed, with the current todo item, todo progress, last tool line, elapsed time and context used.
- **Needs you:** a waiting Claude's bar button turns amber, its hover card shows its state, Ctrl+J jumps to the next one ("1 of 3"), and an answer is one click. If the question changed meanwhile, Nova types nothing and says so.
- **Notifications:** "alpha needs you" from Windows while you are in another app.
- **The cockpit panel (Ctrl+.):** Needs you, Running, Ship and Servers.
- **Sessions:** resume any recent Claude session from any project in one click.

### Design
- **The mockup chooser:** Claude makes mockups, the preview window's Mockups strip shows them as thumbnails, click one to see it full size, click again to pick it, and Send to Claude types the pick into the Claude window that made them.

### Review and ship
- **Changes at a glance:** change dots on the project rail, a popover with branch, ahead and behind, and the changed files; side-by-side diffs against the last commit.
- **Ship and Push all:** commit and push by each project's own convention (branches, version bump, changelog), a checklist that runs step by step and ends with the "0 0" check, never a force-push.

### Dev servers and the phone
- **Server dots and cards:** a live port dot on the rail, a card with framework, address, uptime, log, Restart, Stop and Kill port (which names the process holding the port).
- **Preview window:** the localhost page on the board at phone, tablet or desktop size, rotated, reloading on save.
- **QR code:** scan it and the site opens on your real phone.

### Control center (Ctrl+Shift+M)
- **Machine:** CPU, GPU, VRAM and temperature sparklines in the top bar; six graphs, top processes by VRAM or memory, End (asks first, never touches Windows or Nova), GPU power presets.
- **Android:** devices over USB and Wi-Fi with battery, wireless pairing, one-click Connect, Build and install, Install latest APK, Logcat.
- **Scheduled jobs:** your own Windows scheduled tasks and project bots, Run now and Pause.
- **Watches:** a command every few minutes (a PR's review state, a store review, a deploy) that pings and notifies when its output changes.
- **Dock windows:** any section pops out as a small window pinned to a corner of the board.

### Files and search
- **Spotlight:** Shift twice for fuzzy file names ("plcard" finds PlayerCard.tsx across 300,000 files in milliseconds), Ctrl+Shift+F for search in files.
- **Previews of everything:** PDF, Word and Excel with an Inspector panel, multi-GB videos that stream from disk, audio with a waveform, images that zoom with momentum.
- **Sidebar as Explorer:** copy, cut, paste, drag to move, Recycle Bin; a locked file names its program ("in use by WINWORD.EXE (1234)").

### Under the hood
- Native Rust/Tauri app, next to nothing while idle, polls only while it has focus. (When this was written, Nova also ran as a Claude artifact; that ended on 2026-11-29.)
- Not in the video: GitHub Actions and Netlify deploy status per project. It was still to come then, and Nova has it now.

## Script (about 2:55)

The scenes, captions and narration live in `video/script.json` (the recorder and the narration read it). Short and fast: each scene is a single moment.

| # | Slot | On screen | On-screen text | Narration |
| --- | --- | --- | --- | --- |
| 1 | 5 s | Title card | IDEs are dead. Now it's time for something new. | IDEs are dead. Now it's time for something new. |
| 2 | 10 s | Logo, then the board fills; each window links to its project's home terminal, so the lines draw in | One board. Every agent. Every project. | This is Nova. Every agent, every project, one board. Watch the lines: each window links to the one it came from. |
| 3 | 14 s | Right-click the board, pick PowerShell 7; the window opens where you clicked | Right-click the board. Pick the shell. | Right-click the board and pick the shell you want. PowerShell, cmd, Git Bash. It opens right where you clicked. |
| 4 | 12 s | Drag a folder from the sidebar onto "Drop a folder for Claude"; Claude opens in it | Drag a folder onto Claude. It starts there. | Got a folder? Drag it onto Claude. Claude starts right there. |
| 5 | 20 s | Needs you: Ctrl+J, one-click answers, the amber bar button, the cockpit panel | Needs you? One click, or Ctrl+J. | When an agent needs you, Nova tells you. Ctrl J takes you there, and one click answers it. |
| 6 | 18 s | Claude makes three mockups; the preview's Mockups strip; pick one; Send to Claude | Claude makes mockups. You pick one. | Ask Claude for mockups. See them side by side, pick one, and send your choice straight back. |
| 7 | 16 s | Git popover, side-by-side diff, Ship with the checklist | Review the diff. Ship it. Your rules. | Review the diff. Ship it. Every project follows its own rules. |
| 8 | 20 s | Server card, the preview at phone size, reload on save, the QR code | Dev servers. Phone size. Scan to open on your phone. | Nova finds your dev servers. See the site at phone size, reload on save, and scan one code to open it on your phone. |
| 9 | 20 s | Machine dropdown, Control center (Android, jobs, watches), a watch tile | Machine. Android. Jobs. Watches. | The machine. Your Android phone. Scheduled jobs. And watches that ping you when a deploy is ready. |
| 10 | 24 s | Shift twice, "hdr" finds Header.tsx; resume a session; the previews | Find anything. Open anything. | Find any file, instantly. Resume any session. And open anything: spreadsheets, PDFs, images, video, audio, even web pages. |
| 11 | 9 s | Two lines on a card, then the logo | VS Code is where you write code. Nova is where you run the people who write it for you. Mission control for your agents. | VS Code is where you write code. Nova is where you run the people who write it for you. Nova. |

## Recording and narration

- `node video/narrate.mjs <voice profile id> "<output folder>" <seed>` renders one WAV per scene with VoiceStudio (speed 1.08). Then `node video/record.mjs --shots` records the screen (demo data only, 1920 x 1080, about 3 minutes) and mixes the narration at each scene's start. Output: `video/out/nova-video.mp4`. `--short` makes the 60-second version from `video/script-60.json` (`video/out/nova-video-60.mp4`).
- Demo data only: the fake ~/Code folder (nebula-app, orbit-api, pixel-notes, docs), fake shells, the demo Claude and its fake dev servers. Nothing on this PC is read or shown.
- The pixel-notes Claude window is scripted for the video (it makes the three mockups the demo folder already has), because the demo's own Claude works on nebula-app's files.
- Real footage still worth filming: a real phone beside the screen (scene 8), and optionally a real project with its own mockups (scene 6).
