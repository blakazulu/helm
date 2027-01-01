# Drift becomes a 3D boat race

Date: 2026-12-31. Mockup: `mockups/round119/` (playable, not committed; its sources in `mockups/round119/src/` are what gets
built from, so the folder stays until they are in the repo). Replaces the game of
[2026-12-01-drift-design.md](2026-12-01-drift-design.md).

## Why

Drift is something to do while the agents work. The user finds it boring: a small flat boat that collects lights with the mouse. They
asked for a real 3D boat race with procedural terrain, planar reflections, volumetric light, particles, detailed models and PBR
materials, which hides the sidebar and is played with the keyboard. Four mockup rounds (116 to 119) got it to "fun enough".

## The user's decisions

1. **The race replaces Drift** (2026-12-31). The old game goes away completely, its best score included.
2. **It keeps the name Drift** (2026-12-31). Drifting is how the boost fills.
3. **Built as approach A below** (2026-12-31): its own file inside Nova, loaded the first time it starts.
4. **All three coasts stay, each with its own map** (round 116 and 117): the gorge at golden hour, the atoll by day, the wreck in a
   night storm.
5. **Random weapons picked up from crates and fired** (round 117), **with funny weapons and obstacles** (round 118).
6. **"Some runs should have this, some should have totally awesome weapons, be random and unique about it"** (round 119): each race
   draws its own kind, weapons, hazard and special rule.
7. **It hides the board and the sidebar and uses the keyboard** (the first request).
8. **The user may race on without answering** (2026-12-31): the question that was shown stays quiet, the next one pauses the race again. The
   old Drift made the user answer first.
9. **This design is approved** (2026-12-31).
10. **A race on hold may keep its memory** until the user returns to it or closes Nova (2027-01-01). Measured in the demo: about 430 MB, plus
   about 450 MB of video memory.

The look, the driving, the weapons, the hazards, the odds and the texts are round 119's. This document says how that game lives in
Nova, and only names a rule of the game where Nova changes it.

## Goals

- One key (Ctrl+Shift+G) or one click from the board to a race, and one key back to exactly the board the user left.
- The user never misses an agent that waits for them: the race pauses and says who is asking.
- Nova starts as fast as today and does no work for the game until it is started.
- Works in the app and in the demo, without the internet.

## Non-goals

- No multiplayer, leaderboard, controller support, boat garage, more maps, or map editor.
- No setting in Nova's Settings. The game's own pause menu holds its few choices.
- No automatic start, and no message that invites the user to play while they work.

## Anti-goals (a failure even if the race is great)

- A key meant for the race reaches a terminal, or a key meant for a terminal is lost after the race.
- A terminal changes size, scrolls or loses output because a race was played.
- An agent waits for an answer behind a race that keeps going, unless the user saw the question and chose to race on.
- Anything is loaded, drawn, played or listened to for the game before its first start, or after the user leaves it.
- Nova's security rules (CSP) are loosened for it.

## Approaches

| | How | Good | Bad |
| --- | --- | --- | --- |
| **A, picked** | One built file, `lib/drift/drift.js`, loaded on first start | Start-up stays as it is; offline; the game's code stays apart from Nova's | One more build step, only when the game changes |
| B | Part files in the page, as Drift is today | No build step | Every start of Nova reads about 1 MB more; the game's names mix with the page's |
| C | A window or frame of its own | Fully apart from the terminals | More memory; keys, focus and pausing when Claude asks cross a border |

## What the user sees

### Starting

- The Drift button at the end of the window bar, its "Play Drift / Click to play" pill on an empty dock, Ctrl+Shift+G (can be changed)
  and Nova AI's `app.drift` start it, as today.
- The board fades and steps back a little (200 ms; reduced motion: only the fade), the race takes its place, and the loading card shows
  its steps. The first start also loads the file. Measured in the mockup: about 2.5 s from start to the opening card.
- **The map is random,** never the same one twice in a row, also across restarts. The pause menu and the results keep "Next map".
- Then the opening card (the draw of the six weapons), the countdown and the race, as in the mockup.

### Where it sits

```
+--------------------------------------------------------------+
| Nova's top bar (app): move, NOVA AI, minimize, close         |
+--------------------------------------------------------------+
| 4 of 6                                          Lap 1/3      |
| Pike                                            0:08.47      |
| Otter              the race, over the board,                 |
| You                the sidebar and the dock      +---------+ |
|                                                  |   map   | |
| 172 km/h     [E] Black hole                      |         | |
+--------------------------------------------------------------+
```

- It fills everything under the top bar. In full screen (F11) and in the demo it fills everything.
- Above it: the top bar and what opens from it. Under it: the board, the sidebar, the dock, Nova AI's star, peeks and side panels.
- **Toasts** live inside the board's surface, which cannot rise above the race, so while the race is up they show in a spot of the race's own.
- **Questions** (`askChoice`) open inside that surface too. One that opens during a race puts the race on hold first, so the board is back
  and the question is seen.
- **"Claude finished"** reaches the user as today: a Windows notification in the app, the note in the demo. Nova skips it for a window that
  is on the screen (`ckSeen`), so while the race is up every window counts as not seen.
- What is under it stays as it is: no window is minimized, moved or resized, and the sidebar keeps its state. The covered part cannot be
  clicked or tabbed into (`inert`).
- The built-in browser's websites are drawn over Nova's page by Windows, so the race must count as something that lies over
  them (`brOver`, `brAbove`), like Settings does: a picture of the page takes the website's place.
- The race keeps its own look in light and dark mode.

### Pausing

| What happens | What the race does |
| --- | --- |
| Esc, or the race loses the keyboard for any reason (another program, a click in the top bar) | Pause menu |
| Something waits for the user: a Claude window (`ckWaiting()`, today's rule), another agent's window such as Codex (`aiSt`), or a team that needs a decision (`TMR.need`) | A card that says who: "Claude is asking", "Codex is asking" or "Your team needs you", with the project's name |
| More than one waits | The card names the first and says how many more |
| It starts waiting while the race loads or shows its results | The card comes when the load ends, or over the results; closing it brings the results back |
| Nothing waits any more while the card is up (answered on the phone, for example) | The card changes to "Answered" with Resume |

- Resume always needs the user's click or key, and counts 3, 2, 1.
- **The user may race on without answering:** the card's second button is "Resume the race", as in the mockup. That question does not pause
  the race again; a new question does, from the same window too. A race that comes back from hold follows the same rule.
- **Go to it** puts the race on hold and jumps to the window (`jump`). Everything that jumps to a window while a race is up does the
  same (a click on a notification, for example).
- **On hold:** the board is back, nothing of the race is drawn, played or listened to. Drift's button is lit and its tooltip says "Back to the
  race" (on an empty dock the pill says it). The button, the shortcut or Nova AI bring back the pause menu, with the race as it was. A race on hold stays until the user
  returns to it or closes Nova; it is not saved.
- "Leave, back to the board" and Ctrl+Shift+G while the race is up end it.
- **Nova AI during a race:** she can talk, look things up, and start or stop Drift. An action of hers that opens, closes, moves or changes
  something in Nova, or that needs the user's approval, puts the race on hold first, so the user sees what she does and can approve it.

### Keys

- The game's keys are the mockup's: W A S D or arrows, Space, Shift, E (also F and Enter), H, C, R, M, Esc. They go by the key's place,
  so they work on a Hebrew layout.
- **Q boosts too.** Pressing Shift five times in a row opens Windows' Sticky Keys question, and boosting on a straight can do that. The
  key line at the top names both.
- While the race is up, three Nova shortcuts still work: Drift, Talk to Nova AI (`nova.talk`, Ctrl+Shift+Q) and full screen. Every other
  one does nothing, so nothing opens or closes where the user cannot see it. A key pressed with Ctrl or Alt never drives the boat, so
  Ctrl+Shift+Q does not boost.
- When the race goes away, the keyboard returns to the window that had it.

### Sound

- The race's own sounds, on by default as in the mockup; M and the pause menu turn them off, and that is remembered.
- While a talk with Nova AI is on, the race plays at a quarter of its volume, so she can hear the user.

### Texts that change

| Where | New text |
| --- | --- |
| The shortcut's line in Settings | "Start or stop Drift" / "A 3D boat race with weapons. It pauses when Claude needs you. Works from a terminal too" |
| The empty board | "Bored? Ctrl+Shift+G starts Drift, a 3D boat race" |
| Nova AI's list of actions | "Start or stop Drift, a 3D boat race", and she can say that it is on, on hold or off |
| The website's features page | "A 3D boat race for while the agents work. Every race has other weapons. It pauses when Claude needs you. Ctrl+Shift+G starts it." |

## How it is built

### The files

| Path | What |
| --- | --- |
| `drift/src/` | The game's sources: round 119's `src/`, without the pretend Nova around it |
| `drift/package.json`, `package-lock.json` | three, esbuild and Barlow Condensed, exact versions (the latest stable ones on the day of the build) |
| `drift/build.mjs` | Makes `lib/drift/drift.js`: one classic script with three, the game, its CSS and the font inside |
| `lib/drift/drift.js`, `LICENSE-three`, `LICENSE-barlow-condensed` | Committed. Everything that copies `lib/` (the app, the demo preview, the website's demo) has them with no change |
| `page/script/770-drift-the-boat-race.js` | The bridge between Nova and the game. Replaces today's part 770 |

- **The built file is committed** because the app, the preview and the website are all built with Node alone, with no `npm install`, and
  it must stay so.
- **It cannot go stale unnoticed.** The build writes a hash of its sources and lock file into `lib/drift/`. `build-web.ps1` and
  `build-site.mjs` compare it and stop with "Run node drift/build.mjs" when it differs. A test in `node --test` covers both outcomes.
- `.gitattributes`: `drift/**` LF, `lib/drift/**` byte for byte.

### The border between Nova and the game

- The script defines one name, `NovaDrift`, with `mount(host, options)`. It gives back a handle: start, pause (with a reason and, for
  asking, who asks, where, and how many more), resume, hold, stop, volume, and a way to read its state. The game tells Nova what happened through
  callbacks: state changed, the user pressed Go to it, the user left, a choice to remember, a line for the log.
- **The game knows nothing about Nova** (no tiles, store, log or settings), and Nova knows nothing about boats.
- **The game lives in a shadow root,** so its CSS and ids cannot meet Nova's (both have `.side`, `.card`, `#map` and more). Its key
  listeners exist only while it is up.
- `DR` stays a `var` with `on`, because the bar, Settings and the cockpit read it before the part has run. The sidebar code that hid and
  brought back the sidebar for the old game goes, and so do the old water, HUD and pause card.

### Security rules

Tested on 2026-12-31 in a page with Nova's own rules: a font from a `data:` address is blocked (the mockup's way), and so is fetching one
of Nova's own files; a font made from bytes (`new FontFace(name, bytes)`) loads, also inside a shadow root. So the font travels inside
`drift.js` and is handed over as bytes. No rule changes. The script itself is Nova's own file and is allowed as it is.

### The graphics card

- Chromium keeps 16 WebGL pictures alive at once and drops the oldest beyond that. Terminals use up to 12, so the race's one fits. Tests
  open 12 terminals and a race and check that no terminal lost its own.
- While covered, terminals keep taking output but should not draw. Their size must not change: hiding them with `display:none` would
  resize them, so it is not allowed. The builder measures whether pausing their drawing is worth it.
- Quality is the mockup's High, Medium and Low. The first start uses High, or Low when Reduce effects is on. The race already lowers its
  resolution when it falls under 48 frames a second; when it reaches the lowest step and is still slow, the next start uses the level
  below. A level that the user picks stays.
- Reduced motion as in the mockup: no shaking, no tilting camera, no lightning flashes.

### When it goes wrong

| What | What the user sees |
| --- | --- |
| The file does not load | The board stays, a toast: "Drift could not start" |
| No 3D graphics on this PC | The mockup's card with that text, and Leave |
| The graphics card drops the race | A card: "The graphics card stopped the race." with Start again and Leave |
| The game throws | The race closes, the board is back, the toast above. An error in the game never stops Nova |

### What is kept

`canvas-terminal-drift` holds: the last map, the kind of weapons the user asked for, the quality, sound on or off, the best lap for each
map, and what the draw needs to not repeat itself (the mockup keeps that under a key of its own). The old `{best}` is dropped when the
new shape is first saved. The ghost boat of the best lap stays in memory only, as in the mockup.

### Log

Started (load time, map, quality), race over (place, time, hits, average frames a second, quality), on hold, stopped, failed (reason).
Nothing else.

## Tests

- **`node --test drift/draw.test.mjs tools/drift-file.test.mjs`:** the draw over a few thousand races: six different weapons with a guard item among them, weapons of the last
  race coming back less often than others, all three kinds in their share, a hazard in every awesome and mixed race and none in a silly one, never moon gravity with
  meteors; and the stale-file check.
- **`e2e/tests/drift.spec.ts`,** rewritten, `@drift`, app and demo unless noted:
  - The button, the pill and the shortcut start it and stop it; before the first start `drift.js` was never asked for; after stopping there
    is no canvas, no loop, no sound and no key listener.
  - Keys go to the race and not to the terminal behind it; after it, typing reaches the same terminal; other Nova shortcuts do nothing.
  - Every terminal has the same rows, columns and place before, during and after.
  - A waiting Claude pauses it; the card names it; Go to it puts it on hold and jumps; the button brings back the same race at the same
    second; Answered; Resume counts down (demo, as today).
  - Resume the race without answering: that question stays quiet, the next one pauses it. A waiting Codex window and a team that needs a
    decision pause it too.
  - Losing the focus pauses it. A question of Nova's, and an action of Nova AI's that changes the board, put it on hold.
  - A finished Claude window tells the user although its window is "on screen" under the race. A toast shows over the race.
  - A whole race from the start to the results, on each map, with the clock run fast and no drawing (the mockup does one in under a second).
  - Offline, and with no refused request or error in the console (app: Nova's real rules).
  - The two failures that can be staged: the file missing, and no WebGL.
  - What is kept survives a reload.
- Tests draw at a small test quality, since the demo runs without a graphics card.
- `hotkeys.spec.ts`, `nova-acts.spec.ts` and `nova-hub.spec.ts`: what they say about Drift. The sidebar rule of the old game is tested only
  in `drift.spec.ts` and goes with it.
- `e2e/areas.json`: `@drift` for the bridge, `drift/**` and `lib/drift/**`; the area's description.
- **Measured by hand on a release build, not a pass or fail:** Nova's start time with and without the change, a race's frames a second
  with six busy terminals behind it, and the memory of a race on hold.

## Docs

`CHANGELOG.md`; `docs/DECISIONS.md` (rounds 116 to 119, what was shown and picked, and the old Drift section marked as replaced);
`docs/ARCHITECTURE.md`, `.claude/rules/architecture.md` (Drift), root `ARCHITECTURE.md` and `docs/architecture.html`; `CLAUDE.md`
(the `drift/` folder and its commands); `lib/README.md` (the versions inside `drift.js`, their licenses, and how to update them); the
website's features page (a push publishes it).

## Calls made by the designer, for the user to check

- The top bar stays visible in the app, so Nova can be moved, minimized and closed. In the mockup the race covered it.
- The board fades back as one piece. In the mockup each window flew down to the dock; in Nova that would really touch every window.
- A finished agent and a toast show without pausing the race.
- Codex windows and teams pause the race too. The old Drift paused only for Claude.
- Nova AI's actions put the race on hold instead of being refused.
- Q as a second boost key.
- A quarter of the volume during a talk with Nova AI.
- Best laps are remembered between starts; ghost boats are not.
- A race on hold stays until Nova closes, whatever memory it uses (now the user's decision 10).

## Left to the builder

- Names inside the bridge and the handle, the exact layer number, and how the covered board fades.
- How drawing of covered terminals is paused, if it is.
- How the clock is run fast in tests, as long as it is not reachable in a release build's page by accident.
- Splitting the longest source files (`arms.js`, `main.js`, `wild.js`) while they move.
