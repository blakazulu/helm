# Drift stunts and start screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put round 121's stunts, air tricks and three-coasts start screen into the real Drift.

**Architecture:** `mockups/round121/src/` is a changed copy of `drift/src/`. Its stunts move over as they are, without the parts that only the mockup needs. The start screen becomes a new state, `start`, inside the game, so Nova's keys, holds and question cards reach it the way they reach a race.

**Tech Stack:** three.js, plain JavaScript modules, esbuild (`drift/build.mjs`), node:test, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-01-drift-stunts-and-start-screen-design.md`

## Global Constraints

- **No commits, pushes or branches.** Each task ends with its checks and a look at `git diff --stat`. The user says when to commit.
- **E2e runs only in Task 5**, after telling the user. Tasks 1 to 4 write specs and check them with the fast tests and a muted page.
- Every stunt keeps the place, size and name it has in the mockup.
- Not moved: `show`, `flyCam`, `W.look`, `handle.race/showMap/jump/game`, `page.js`'s other two views, number keys, "Try a stunt", `localStorage`.
- No new maps, trick score, stunt list or unlocks. The security rules in `tauri.conf.json` do not change.
- No em-dashes, en-dashes or emojis in text the user sees. Games run muted in checks. At most 6 Playwright workers, one heavy job at a time.
- After each change in `drift/`: `node drift/build.mjs`, and `lib/drift/` goes with it.
- Never delete `mockups/round121/src`.

## Review Focus

1. Enter held down on the start screen: the race starts once, and the repeats do not skip its opening card. (Task 2)
2. A question comes while the last race is being dropped for "Choose another map": its card shows, and "Not now" leads to the start screen. (Task 2)
3. Settings opened from the top bar over the start screen and closed again: still the start screen, no pause card, and the keys work. (Task 3)
4. 3D graphics fail right after Race: the failure card shows, and "Back to the board" and retry work. (Task 2)
5. A small window (640 x 420): Race and every map can be reached. (Task 2)

---

### Task 1: Stunts and air tricks in the game

**Files:**
- Create: `drift/src/stunts.js`, `drift/stunts.test.mjs`, `e2e/tests/drift-stunts.spec.ts`
- Modify: `drift/src/race.js`, `scene.js`, `props.js`, `events.js`, `hud.js`, `cards.js` (the trick key hint)
- Modify: `CLAUDE.md` (the list of node tests), `e2e/areas.json` if `check:tags` asks for it

**Interfaces:**
- Produces: `class Stunts(W, props)` with `list: {n, i, o}[]`, `under(boat)`, `step(dt, race)`; `outline(id: 'fjord'|'lagoon'|'storm') => {n: string, i: number, o: number}[]`; `wrap(d, M)`. Race events `stunt`, `trick`, `clean`, `badland`. `handle.test.stunt(n) => {name, on: boolean, off: boolean, rescued: boolean}` (test option only): drives the user's boat at stunt `n` and reports.

- [ ] **Step 1: Write `drift/stunts.test.mjs`**, for each map: `outline(id).map(s => s.n)` equals the list below, in any order; each `i` lies in `0..C.M`; `Math.abs(o)` is at most `C.w[i]` (`makeCourse(LOOKS[id])`); no two stunts are closer than 6 course points (`wrap`).
  - fjord: Tipping barge, Canyon wall, Dry dock, Gorge wall, Log flume, Pipeline, Hairpin wall, Boathouse roofs
  - lagoon: Whale bounce, Stilt houses, Waterspout lift, Pipeline, Shipwreck wall, Lily pads, Tipping barge
  - storm: Whale bounce, Car ferry, Anchor chain, Broken lighthouse, Tipping barge, Harbour wall, Fish sheds, Dry dock
- [ ] **Step 2: Run** `node --test drift/stunts.test.mjs`. Expected: FAIL, `stunts.js` not found. If a stunt in the mockup breaks the 6-point or width rule, the rule is wrong, not the stunt: loosen it and say so.
- [ ] **Step 3: Move the code.** Copy `stunts.js`. Take the mockup's hunks for the other files one by one (`diff drift/src/X mockups/round121/src/X`), leaving out everything in "Not moved". Keep `L` in `frame()`. `rescue()` clears `air`, `ai`, `airT`, `tp`, `tr`, `lift`, `grind`.
- [ ] **Step 4: Add `handle.test.stunt`** beside `run` and `finish` in `index.js`, from the steering in `mockups/round121/src/test/_sim3.html.txt`.
- [ ] **Step 5: Write `e2e/tests/drift-stunts.spec.ts`** (`@drift`, demo project). It opens `about:blank`, adds `lib/drift/drift.js` with `addScriptTag({path})` and mounts with `{test: true, sound: false}`, so nothing of Nova is there. Tests:
  - `the game needs nothing of Nova's page`: on each map 3 s of race; no page error; `typeof L` is `'undefined'`.
  - `every stunt is reached and left again`: `on` and `off` true, `rescued` false, for all.
  - `six boats finish three laps on every map`: after `finish()`, all six have a time.
  - `tricks`: roll, front flip and backflip let go in time each give `trick` then `clean`, and boost rises; one held to the water gives `badland` and speed falls below 60%; after `rescue` the next landing without keys gives no `clean`.
- [ ] **Step 6: Check.** `node --test drift/stunts.test.mjs drift/draw.test.mjs` passes. `node drift/build.mjs`, then run the same calls by hand on a muted page with `agent-browser` for all three maps. Measure frames a second on each map before and after at the same level: no more than 10% lower.

### Task 2: The start screen in the game

**Files:**
- Create: `drift/src/start.js`, `drift/src/start.css`, `drift/src/img/{fjord,lagoon,storm}.webp` (1600 x 900, quality 80; now from `mockups/round121/src/test/`, replaced in Task 4)
- Modify: `drift/src/index.js`, `cards.js`, `looks.js`, `drift/build.mjs` (loader `'.webp': 'dataurl'`), `e2e/tests/drift-stunts.spec.ts`

**Interfaces:**
- Consumes: `outline(id)` from Task 1.
- Produces: `LOOKS[id].line: string` (the mockup's `INFO[id].line`); `makeStart(game, {race(), leave()}) => {show(), hide(), key(e) => boolean, tab(back: boolean)}`; state `'start'`; `handle.start()` ends at `'start'` instead of in a race; `handle.test.race(map?)` presses Race. `game.L` is the chosen map from the start screen on, so `info().map` names it.

- [ ] **Step 1: Add tests to `drift-stunts.spec.ts`:**
  - `it opens on the start screen and builds nothing`: state `start`, `info().drawn` 0, no canvas; `last: 'storm'` is chosen; an unknown `last` chooses fjord.
  - `keys`: Right and Left go round the three; Enter gives `load`, then `race`, on the chosen map; Esc calls `left` once; Tab goes round the controls and never leaves.
  - `a click chooses, a second click races`; `Pick a map for me` never gives the map that is chosen.
  - `Enter held`: one `keydown`, then repeats until the race is up; the clock is still below -3.65 (the opening card shows).
  - `a question`: `ask({...})` on the start screen gives `ask`, the second button reads `Not now`, and it leads back to `start`; the same when `ask` comes right after "Choose another map".
  - `hold and back`: `hold()` then `back(true)` gives `start` with the same map; Enter within 800 ms does nothing. After `back()` it works at once.
  - `Choose another map` from the pause menu and the results gives `start`, with that map chosen and no canvas left.
  - `no 3D graphics` (`getContext` returns null): the failure card after Race; retry and "Back to the board" work.
  - `640 x 420`: Race, the three maps and "Back to the board" can each be scrolled to and clicked; no sideways scroll.
- [ ] **Step 2: Build `start.js`** from the mockup's `panels` view and `foot`, in the game's shadow root, with the course drawing (`track`), the signature line, the best lap ("No lap yet" without one), Race, Weapons (Any, Silly, Awesome), "Pick a map for me" and "Back to the board". The weapons choice is kept with `tell('keep', {kind})`.
- [ ] **Step 3: Add the state to `index.js`.** `start()` no longer picks or loads; Race does `pick(id)` and `load()`. `COVERS` gets `'start'`. Where `game.W` is read in `openAsk`, `resume`, `back` and `pause`, no race is a normal case: a closed question or a hold returns to the start screen, and `pause()` does nothing there. `data-a="next"` becomes `data-a="maps"`, text "Choose another map": `halt()`, `scene.drop()`, state `start`. The Enter that skips the opening card ignores repeats.
- [ ] **Step 4: Check.** `node drift/build.mjs`; the tests' calls by hand on a muted page; look at 1440 x 860, 1280 x 720 and 390 x 844, and with reduced motion. Compare with `1-start-three-coasts.html`. Focus is visible on each control, and text contrast is at least 4.5:1 on the pictures.

### Task 3: Nova's side

**Files:**
- Modify: `page/script/770-drift-the-boat-race.js` (`drKept`, `drKeep`, its head comment), `e2e/tests/drift.spec.ts`
- Modify where they describe a start as a race: the texts for `app.drift` in `page/script/060`, `600`, `660` and `690`

**Interfaces:**
- Consumes: state `'start'`, `handle.test.race(map?)`.
- Produces: the kept value gets `course: 2`. `best` is read only when the saved `course` is 2; everything else is read as before.

- [ ] **Step 1: Change the spec's helpers.** `racing(page)`: when the state is `start`, call `DR.race.test.race()`, then wait for `race`. New `starting(page)`: wait for `start`.
- [ ] **Step 2: Add and change tests** (app and demo):
  - `Ctrl+Shift+G, Enter: a race`, typed with real keys, and no key reaches the terminal.
  - `Esc on the start screen gives the board and the keys back to the same terminal`.
  - `a Claude that waits shows over the start screen`: Go to it, then the button, gives the start screen again; Not now keeps that question quiet.
  - `an action of Nova AI puts the start screen on hold`.
  - `Settings over the start screen`: open, close, still `start`, and Enter races.
  - `best laps of the old courses do not count`: a saved `{v:2, map:'storm', kind:'wild', best:{storm:61}}` gives map storm, kind wild and `best` `{}`; a new lap is kept and survives a reload.
  - The two tests that expect another map at each start now expect the last map to be chosen.
- [ ] **Step 3: Change the bridge** as in Interfaces. `drNeed()` after `start()` stays: a question that waits already now shows over the start screen.
- [ ] **Step 4: Check** with `_preview.html`, muted: the same steps by hand. `cd e2e; npm run check:tags` passes.

### Task 4: Pictures and documents

**Files:**
- Replace: `drift/src/img/*.webp`
- Modify: `CHANGELOG.md` (`Unreleased`), `docs/ARCHITECTURE.md` and `docs/architecture.html` (the Drift section), `docs/DECISIONS.md` (what was chosen while building), `.claude/rules/architecture.md` if it names the states, `site/features/index.html` (the Drift line)

- [ ] **Step 1: Take the three pictures again** from the built game at High, 1600 x 900, without the HUD, each showing the map's signature stunt. Together at most 400 KB.
- [ ] **Step 2: Changelog**, under the entry "Drift is now a 3D boat race": the start screen with the three maps, the stunts of each map, and the tricks with their keys. Best laps need no entry: 0.28.0 has no 3D race, so no released version has laps to lose.
- [ ] **Step 3: The other documents**: the state `start`, `stunts.js`, `start.js`, `course: 2`, the new tests.
- [ ] **Step 4: Check.** `node --test tools/build-site.test.mjs tools/drift-file.test.mjs tools/release-check.test.mjs` passes.

### Task 5: Before the installer

- [ ] **Step 1: One fresh reviewer** reads the whole diff against the spec. Fix what is real.
- [ ] **Step 2: Tell the user** what will run and why, then `cd e2e; npm run e2e:affected`. Fix failures and list unreliable tests.
- [ ] **Step 3: Ask** whether to build the installer and whether to commit. Do neither without a yes.
