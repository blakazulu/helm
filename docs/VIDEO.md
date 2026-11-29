# Helm video: features and script

A video of up to 3 minutes that shows friends what Helm is and why it exists. Narration in English, voiced with VoiceStudio.

## Why Helm exists

As a senior developer today, I hardly write code. I write prompts, review results, make decisions, watch GitHub and Netlify, and run several agents on the same project or on different projects at once. VS Code, WebStorm and Antigravity are built around an editor, with agents added on the side. Helm is built around the agents, with an editor added on the side.

| | IDEs (VS Code / WebStorm / Antigravity) | Helm |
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
- **Needs you:** a waiting Claude's bar button turns amber, its hover card shows its state, Ctrl+J jumps to the next one ("1 of 3"), and an answer is one click. If the question changed meanwhile, Helm types nothing and says so.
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
- **Machine:** CPU, GPU, VRAM and temperature sparklines in the top bar; six graphs, top processes by VRAM or memory, End (asks first, never touches Windows or Helm), GPU power presets.
- **Android:** devices over USB and Wi-Fi with battery, wireless pairing, one-click Connect, Build and install, Install latest APK, Logcat.
- **Scheduled jobs:** your own Windows scheduled tasks and project bots, Run now and Pause.
- **Watches:** a command every few minutes (a PR's review state, a store review, a deploy) that pings and notifies when its output changes.
- **Dock windows:** any section pops out as a small window pinned to a corner of the board.

### Files and search
- **Spotlight:** Shift twice for fuzzy file names ("plcard" finds PlayerCard.tsx across 300,000 files in milliseconds), Ctrl+Shift+F for search in files.
- **Previews of everything:** PDF, Word and Excel with an Inspector panel, multi-GB videos that stream from disk, audio with a waveform, images that zoom with momentum.
- **Sidebar as Explorer:** copy, cut, paste, drag to move, Recycle Bin; a locked file names its program ("in use by WINWORD.EXE (1234)").

### Under the hood
- Native Rust/Tauri app, next to nothing while idle, polls only while it has focus. Also runs as a Claude artifact.
- Coming next (not in the video as a live feature): GitHub Actions and Netlify deploy status per project.

## Script (about 3:00)

| # | Time | On screen | Narration |
| --- | --- | --- | --- |
| 1 | 0:00-0:15 | Title card: "I barely write code anymore", then chips (5 agents, 3 projects, GitHub, Netlify, localhost, my phone, GPU, terminals, tabs) | "I'm a senior developer, and I barely write code anymore. I write prompts, review results and make decisions. I juggle agents across projects, and my IDE was built for a job I don't really do now." |
| 2 | 0:15-0:25 | The Helm logo, then the board fills: three Claude windows, a terminal in orbit-api, the pixel-notes dev server | "So I built Helm. A home for my agents, not for my files." |
| 3 | 0:25-0:49 | Status strips; Needs you 3; Ctrl+J "1 of 3" and a one-click answer, twice; the amber bar button's hover card; the cockpit panel (Ctrl+.) with Needs you and Running | "Every agent, on every project, on one board. I see what each one is doing and how far along it is. When one needs me, Helm tells me, even when I'm in another app. Control J takes me to the next one, and I answer with one click." |
| 4 | 0:49-1:09 | Claude in pixel-notes makes 3 mockups; thumbnails appear in the preview's Mockups strip; click one for full size, click again to pick; Send to Claude; the pick is typed into the agent | "Design works the same way. Claude makes three mockups, I see them side by side, pick one, and send my choice straight back to the agent that made them." |
| 5 | 1:09-1:31 | The git popover on nebula-app; the side-by-side diff of auth.ts; Push all with the checklist running and ending at "0 0" | "When they're done, I review the diff and ship. Every project follows its own rules: branches, version bump, changelog. All in one go." |
| 6 | 1:31-1:53 | The server card from the port pill; Restart with --host; the preview at phone size, rotated; a save reloads it; the Phone tab's QR code | "Helm finds the dev servers my agents start. I see the site at phone size, right on the board. It reloads when files change, and one scan puts it on my real phone." |
| 7 | 1:53-2:23 | The machine strip's dashboard: graphs, top processes, End python.exe (asks first). The Control center: Android, Scheduled jobs, Watches; Watches pops out to the board; a Netlify watch tile goes from building to ready and pings | "And then there's everything around the code. The machine: CPU, GPU, memory, and what's eating them. My phone: pair, build, install. My scheduled jobs. And watches that keep an eye on pull requests and deploys, and ping me when something changes. Anything I want to keep in view, I pin to the board." |
| 8 | 2:23-2:49 | Shift twice, "hdr" finds Header.tsx; resume a Claude session from the popover; then the previews one after another: a CSV sheet, a PDF with the Inspector, an image, a video playing, audio with its waveform, a web page | "Find any file, instantly. Resume any session, right where I left it. And open anything. Spreadsheets. PDFs. Images. Video. Audio. Even web pages." |
| 9 | 2:49-3:00 | Every window back on the board in a grid; the Helm logo, "Mission control for your agents." | "VS Code is where you write code. Helm is where you run the people who write it for you. Helm." |

## Shots to prepare

The recorded video covers every scene with demo data. Only these are worth filming for real, to cut in:

- A real phone filmed beside the screen (chapters 6 and 7).
- A project with a mockups folder and a Claude window that made them (chapter 4).
- One watch set up on a real PR (chapter 7).
- Three agents running at once on different projects, one of them waiting with a question (chapter 3).

## Recording the footage

`video/record.mjs` records every scene from the demo page (`_preview.html`), so it only ever shows demo data: the fake `~/Code` folder (nebula-app, orbit-api, pixel-notes), fake shells, the demo Claude, the demo's sample files in `nebula-app/docs`, its fake dev servers, machine, phone, jobs and watches. Nothing on this PC is read or shown.

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1   # builds _preview.html
node video/record.mjs --shots                                        # about 4 minutes, video 3:00
```

- It drives the page with Playwright (from `e2e/node_modules`) in a headless 1536 x 864 window drawn at 1.25x, so the frames are 1920 x 1080. A drawn pointer, click rings and key captions are added for the video only.
- Each scene runs in its slot (`SLOTS`); one that runs long pushes the rest, and the narration is placed at each scene's real start.
- The pixel-notes Claude window is scripted for the video (it "makes" the three mockups the demo already has, then builds the one sent to it), because the demo's own Claude only works on nebula-app's files.
- Output in `video/out/` (git-ignored): `helm-video.mp4` (1920 x 1080, 30 fps, with narration), `helm-video-silent.mp4`, `helm-narration.wav` (the narration as placed in the video), `chapters.json` (scene start times), `shots/` (a still per scene).
- Scenes 1 and 9 are title cards. Replace scene 1 with real footage (VS Code, many tabs) if you like; the phone in scenes 6 and 7 is still worth filming for real.

## Narration audio

Generated with VoiceStudio in the Ironwood voice (profile `65dea12a`, its saved recipe: speed 0.9, 64 steps, seed 2908, raw take plus the ffmpeg finish). Files are in `C:\Code\Tools\Voice Studio\output\helm-video\`:

- One WAV per chapter (`01-problem.wav` ... `09-close.wav`), to place under each scene and retime while editing. About 107 s of speech in total, so every scene has room to breathe. `video/record.mjs` places them at each scene's start (plus 0.4 s).

The narration text differs from the script table only in pacing: short sentences and `[pause ...]` markers. Pronunciation hint: `[[VS Code|vee ess code]]`.
