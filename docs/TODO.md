# Open work

## Not verified yet (needs the installed app)

"Install as app" has not reached the user's account, so real mode has never run. Everything below was only tested in demo mode:

- Real shells through `desktop.pty.spawn`, the shell picker paths, and `sudo` Inline elevation (one UAC prompt per window).
- Sidebar on the real `C:\Code`, project detection, `git status` polling, diffs from `git show HEAD:`.
- Saving files (`fs.writeFile`, CRLF kept), opening files in their app.
- Claude agent windows typing `claude` (assumes `claude` is on PATH).
- package.json scripts and file run commands.
- Window options, the drawn Fleet icon, layout restore.

## Performance pass (requested, deferred)

The user's goal: "fast, not memory/cpu hogging." Hard rule: every existing animation keeps its look; only make it cheaper or smoother. Nothing below was measured yet.

**Idle**
1. Git polling runs `git status` on up to 6 projects plus up to 60 `fs.stat` calls each, every 4 s. Poll only while the window is focused and visible, only projects that are expanded or have a terminal open in them, and refresh when a terminal goes from busy to idle instead of on a fixed timer.
2. Looping animations (the flowing link lines, the pulsing working dots) keep the page redrawing. Keep them identical but pause them while the window is hidden or unfocused, and use compositor-friendly techniques.

**Working**
3. `backdrop-filter` blur on windows, sidebar, bar and menus is the heaviest GPU cost, worst while dragging stacked windows. This changes the look, so it needs the user's OK first. Idea: an optional "Reduce effects" switch in Settings.
4. Use the xterm WebGL renderer (`@xterm/addon-webgl` from jsdelivr) with a fallback to the DOM renderer; check that transparency still works.
5. `withActivity()` reports busy on every output chunk and `setState()` rebuilds the bar each time. Only update when the state actually changes.
6. `drawLinks()` recreates every SVG path on each pointer move. Keep one path per link and update its `d`.

**Memory**
7. Every window is a real shell process; PowerShell 7 is heavier than cmd or Git Bash. Nothing to fix in code, worth a line in the docs.
8. Scrollback is 5000 lines per terminal. Consider 2000 plus a Settings option.
9. The editor re-highlights the whole file per edit (frame-throttled). Fine for normal files; limit to visible lines for big ones.
10. `updateBadges()` is O(rows x changed files) per poll.

Before any UI edits in this pass, load the `animate` skill and read `~/.agents/skills/review-animations/SKILL.md`.
