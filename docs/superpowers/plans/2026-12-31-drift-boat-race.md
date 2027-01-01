# Drift Becomes a 3D Boat Race: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The approved boat race of mockup round 119 replaces Nova's old Drift: one key from the board to a race and back, and it pauses when an agent needs the user.

**Architecture:** The game is a separate source folder (`drift/`) built into one committed file, `lib/drift/drift.js`, which defines `NovaDrift` and knows nothing about Nova. A small bridge part in the page loads that file on the first start, mounts it in a shadow root over the board, sends it the keys, and tells it when something waits for the user.

**Tech Stack:** three 0.188.0, esbuild 0.28.2, @fontsource/barlow-condensed 6.0.2 (the latest on 2026-12-31), plain JS page parts, Node's test runner, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-drift-boat-race-design.md`. The game to carry over: `mockups/round119/src/` (git-ignored; copy, never move or delete it).

## Global Constraints

- **No commit, no branch, no push.** Leave every change in the working tree; skip this plan format's usual "Commit" steps.
- **No Playwright run, no stress run, no `cargo tauri build/dev`.** Specs are written in the task that owns the code and run once, before a rebuild, after the user is told. Allowed while building: `node --test <file>`, `npm run check:tags` and `npx playwright test --list` in `e2e/`, `tools/preview.ps1`, and looking at `_preview.html` with the `agent-browser` CLI. One heavy job at a time, about half the CPU.
- Never stop `nova.exe` or `helm.exe` by name. Never run the installer.
- **Nothing of the game is loaded, drawn, played or listened to** before its first start or after the user leaves it.
- **No CSP change.** Scripts only from `lib/`; the font only through `new FontFace(name, bytes)`; no `data:` font, no `fetch`.
- **No terminal changes size** because of a race: never `display:none` on the board, a window or the sidebar.
- Look, driving, weapons, hazards, odds and texts are round 119's. Change one only where the spec says so.
- **Log only** starts, ends, times, place, hits, frames a second, quality, map, hold, reasons. Never which project or window asked.
- No em or en dashes and no emojis in text a user reads. Tips are `data-tip`, never `title`. "They" for the user.
- A new page part goes into `page/order.txt` and `html.parts` of `e2e/areas.json`. Every key handler names its ids in a `/* keys: ... */` comment.

## Review Focus

1. **Two quick taps on Shift while boosting** open Nova's search today (part `290`, "Shift pressed twice"). In a race they only boost. Test in Task 3.
2. **A key held down when the race stops listening** (W down, then Alt+Tab, let go in another program): after Resume the boat does not drive by itself. Test in Task 3.
3. **Ctrl+Shift+G pressed again while the race still loads:** the board is back, and no race appears a second later. Test in Task 3.
4. **The window that had the keyboard is closed while the race is up** (its agent ended, a team closed it): leaving gives the keyboard to the front window, or to nothing, with no error. Test in Task 3.
5. **Nova is resized, maximized or put in full screen during a race or while one is on hold:** the picture fits its new size at once, and also when the held race comes back. Test in Task 4.

## File Structure

| File | Responsibility |
|---|---|
| `drift/package.json`, `package-lock.json`, `build.mjs` (new) | Exact versions; builds `lib/drift/` |
| `drift/src/*.js`, `race.css` (new) | The game. Round 119's files under their names, except `main.js` and `page.txt`, which become the next five |
| `drift/src/index.js` | `mount`, the handle, the states |
| `drift/src/scene.js` | Building, sizing, drawing and dropping the 3D scene; the quality levels |
| `drift/src/hud.js` | What is read while racing: numbers, map, messages, the draw, splats |
| `drift/src/cards.js` | Pause, asking, results, loading, failure; the markup |
| `drift/src/events.js` | What a hit, a lap or a finish sounds like and says |
| `drift/draw.test.mjs`, `tools/drift-file.mjs`, `tools/drift-file.test.mjs` (new) | The draw's tests; the stale-file check and its tests |
| `lib/drift/drift.js`, `source.sha256`, `LICENSE-three`, `LICENSE-barlow-condensed` (new, built, committed) | What Nova loads |
| `page/script/065-drift-has-the-keys.js` (new) | The gate in front of every key handler |
| `page/script/770-drift-the-boat-race.js` (replaces `770-drift-a-game-behind-the-windows.js`) | The bridge: `DR` and `dr*` |
| `page/script/771-the-empty-board.js` (new) | `EB`, `ebPaint`, moved out of the old 770 |
| `page/style/146-drift.css` (new) | The race's place, the board fading back |
| `e2e/tests/drift.spec.ts` | Rewritten |

---

### Task 1: The folder, the build, the stale-file check and the draw

**Files:**
- Create: `drift/package.json`, `drift/package-lock.json`, `drift/build.mjs`, `drift/src/` (copy of `mockups/round119/src/`), `drift/draw.test.mjs`, `tools/drift-file.mjs`, `tools/drift-file.test.mjs`
- Modify: `drift/src/runs.js`, `tools/build-web.ps1`, `tools/build-site.mjs`, `.gitignore` (`drift/node_modules/`), `.gitattributes` (`drift/** text eol=lf`, `lib/drift/** -text`), `e2e/areas.json`

**Interfaces:**
- Produces:
  - `drawRun(want, toys, mem, rnd = Math.random) -> {kind, arms, peril, twist, toys, title}` in `runs.js`. It changes `mem` in place and touches no storage; the `localStorage` code goes. `want`: `'any' | 'silly' | 'wild'`.
  - `driftHash(root) -> string`: sha256 over the relative path and the content (CRLF read as LF) of every file in `drift/src/`, then `drift/build.mjs` and `drift/package-lock.json`, sorted by path.
  - `checkDrift(root) -> void`: throws `Error('lib/drift/drift.js is older than its sources. Run node drift/build.mjs')` when `lib/drift/source.sha256` is missing or differs. `node tools/drift-file.mjs` prints that message and exits 1, or exits 0.
  - `node drift/build.mjs`: esbuild with `format:'iife'`, `globalName:'NovaDrift'`, `target:'chrome120'`, minified, loaders `.css` as `text` and `.woff2` as `binary`; writes the four files of `lib/drift/`.

- [ ] **Step 1: Write the failing tests.** `drift/draw.test.mjs`, 3000 draws from one `mem` with a seeded `rnd`:
```js
test('six different weapons, one of them a guard item', ...)          // new Set(arms).size===6; arms.some(k=>GUARD[kind]...) for silly, wild, both
test('silly, awesome and mixed races come 2 : 2 : 1', ...)            // counts within 5% of 1200, 1200, 600
test('a hazard in every awesome and mixed race, none in a silly one', ...)
test('never moon gravity with meteors', ...)
test('weapons of the last race come back less often than the others', ...)
test('the same kind of hazard or rule never twice in a row', ...)
test('an empty, a broken and an old memory all work', ...)            // {}, {bag:5,last:'x'}, {best:12}
```
  `tools/drift-file.test.mjs`, in a temp root: `checkDrift` passes with a matching hash; throws the exact message after one source byte changes, and when the hash file is missing; a CRLF copy of the same sources passes.
- [ ] **Step 2: Run** `node --test drift/draw.test.mjs tools/drift-file.test.mjs`. Expected: fail (no such modules).
- [ ] **Step 3: Implement.** Export `GUARD` from `runs.js`. `mem.bag` and `mem.last` are replaced by `[]` when they are not arrays. For now `drift/src/index.js` exports only `drawRun`. `build-web.ps1` runs `node tools/drift-file.mjs` before it stitches and stops when it fails. In `build-site.mjs` the call goes into the `startedAs` branch, not into `build()`, whose tests use a small made-up root.
- [ ] **Step 4:** `areas.json` `files`, before `lib/**`: `lib/drift/**` and `drift/**` get `["@drift"]`, `tools/drift-file*.mjs` gets `none`. The text of `@drift` becomes "Drift, the 3D boat race over the board".
- [ ] **Step 5: Run** `cd drift && npm install && node build.mjs`, then `node --test drift/draw.test.mjs tools/drift-file.test.mjs tools/build-site.test.mjs e2e/smart/smart.test.mjs e2e/affected.test.mjs` from the root. Expected: all pass; `node tools/drift-file.mjs` exits 0.

---

### Task 2: The game as a library

**Files:**
- Create: `drift/src/index.js`, `scene.js`, `hud.js`, `cards.js`, `events.js`
- Modify: `drift/src/race.css`, `audio.js`; delete `main.js` and `page.txt` from `drift/src/`
- Test: a page in the scratchpad, driven with `agent-browser` (its checks move into `drift.spec.ts` in Task 3)

**Interfaces:**
- Produces: `NovaDrift.mount(host: HTMLElement, options) -> handle`. One mount at a time; a mount after `stop()` starts clean.

```
options = {
  last: 'fjord'|'lagoon'|'storm'|null,   // start() picks one of the other two
  kind: 'any'|'silly'|'wild', level: 'high'|'medium'|'low', sound: boolean,
  best: {[map]: seconds}, mem: object,   // mem goes to drawRun
  test: boolean,                         // the 'test' level, and handle.test
  quiet: () => boolean,                  // read once a frame: true plays at a quarter of the volume (200 ms ramp)
  on: { state(s), goTo(), raceOn(), left(), keep(patch), log(event, data), fail(reason) }
}
handle = {
  start(): Promise<void>, pause(), resume(), hold(), back(), stop(),
  ask(q | null),                         // q = {title, text, more}; null: nothing waits any more
  key(e): boolean,                       // keydown and keyup; true when the game used it (and called preventDefault)
  release(),                             // every held key counts as let go
  info(): {state, map, kind, level, clock, lap, place, drawn, fps, sound},
  test?: { run(seconds), finish() }      // steps the race without drawing; finish(): until every boat is in
}
state = 'load' | 'race' | 'count' | 'pause' | 'ask' | 'done' | 'held' | 'fail' | 'off'
```
- `on.keep(patch)` carries only what changed: `{map}`, `{kind}`, `{level, by: 'user'|'auto'}`, `{sound}`, `{best: {[map]: seconds}}`, `{mem}`.
- `on.fail(reason)`: `'webgl' | 'lost' | 'threw'`. For `webgl` and `lost` the game shows its own card first and keeps running its cards; for `threw` it has already stopped itself.

**What changes against round 119:**
- Everything lives in a shadow root on `host`; `html[data-look]` and `body` rules become `.race[data-look]`; `$` looks inside the root; sizes come from a `ResizeObserver` on `host` (a size of 0 is ignored), not from `innerWidth`. No listener on `window` or `document`: keys come only through `key(e)`.
- The font: three weights and the italic as bytes, `new FontFace('Barlow Condensed', bytes, {weight, style})`, added to `document.fonts` at `mount`, taken out at `stop`.
- Gone: the pretend Nova, `clearBoard`, `open`/`leave`, the URL options, `window.RACE`, the "try" button.
- `KeyQ` boosts too; the key line reads `Shift` `or Q` `boost`. A key with Ctrl, Alt or Meta is never the game's.
- `ask(q)` while loading waits for the end of the load; over the results it hides them and brings them back when closed. Its buttons: "Go to it" (`on.goTo`), "Resume the race" (`on.raceOn`, then the count). `ask(null)` turns the open card into "Answered" / "The race waited for you." with "Resume"; with no card open it only clears a waiting one.
- Resume always counts 3, 2, 1, except before the start signal, as in the mockup. Esc in a card resumes, on the asking card it counts as "Resume the race".
- `start()` and "Next map" can be stopped at every loading step: `stop()` during a load drops what was built, and nothing is drawn afterwards.
- `hold()` stops the loop and the sound and keeps the scene. `back()` shows the pause card, or the asking card when `ask(q)` came meanwhile.
- `stop()`: no canvas, no loop, no timer, no sound (the `AudioContext` is closed), and the WebGL context is given back.
- Quality: when the picture scale is at its lowest step and a race still runs under 48 frames a second for 5 s, `on.keep({level: <one below>, by: 'auto'})` once. A click on a level gives `by: 'user'`.
- A `webglcontextlost` event shows "The graphics card stopped the race." with "Start again" and "Leave". An error in the loop, a build step or a key is caught once: stop, then `on.fail('threw')`.
- `on.log`: `started {ms, map, level}`, `over {map, place, time, hits, fps, level}`, `failed {reason}`.
- Level `test`: the smallest numbers of `LEVEL.low`'s kind at which a race on each map still ends with every boat in and `start()` takes under 5 s without a graphics card.

- [ ] **Step 1: Write the scratchpad page:** a plain page that loads `lib/drift/drift.js` with Nova's CSP from `tauri.conf.json` in a `<meta>`, mounts into a `div` that does not fill the window, and collects every `on.*` call in `window.calls`.
- [ ] **Step 2: Port,** splitting `main.js` as in the file table. Split `arms.js`, `models.js` or `wild.js` only where a seam is obvious.
- [ ] **Step 3: Build and check,** each with `agent-browser eval`. Expected:
  - on each map: `start()`, `test.finish()`, `info().state === 'done'`, all six boats in the results, `calls` has one `started` and one `over`;
  - ten starts in a row never repeat a map back to back;
  - `ask(q)` during a load, during a race and over the results behaves as above; `ask(null)` says "Answered";
  - `stop()` in the middle of a load: 2 s later no `canvas` in the page and `info().state === 'off'`;
  - five rounds of mount, start, stop: no "Too many active WebGL contexts" in the console, and `document.fonts` as before;
  - no refused request and no error in the console.
- [ ] **Step 4: Look at it.** One screenshot of each map at `high`, next to the same map in `mockups/round119/`: the same picture, except for the key line.
- [ ] **Step 5: Run** `node drift/build.mjs && node --test drift/draw.test.mjs tools/drift-file.test.mjs`. Expected: pass.

---

### Task 3: Start, leave, the keys and the place on the screen

**Files:**
- Create: `page/script/065-drift-has-the-keys.js`, `page/script/770-drift-the-boat-race.js`, `page/script/771-the-empty-board.js`, `page/style/146-drift.css`, `e2e/tests/drift.spec.ts` (rewritten)
- Delete: `page/script/770-drift-a-game-behind-the-windows.js`
- Modify: `page/order.txt`, `e2e/areas.json`; `050-settings-fonts-and-size.js:58`, `310-mission-control-strip.js:7-8`, `360-sidebar.js:693`, `400-sidebar-resize-rail-of-projects.js:24-28,91`, `020-helpers.js` (`toast`, `toastHold`), `326-inner-browser.js` (`brAbove`), `page/style/140-mission-control-strip.css:28`

**Interfaces:**
- Consumes: `NovaDrift.mount` (Task 2).
- Produces:
  - `var DR = {st: '', get on(), get up(), race, host, from, seen, test, ...}`; `st` is `'' | 'up' | 'hold'`, `on` means not `''`, `up` means `'up'`. A `var`, because parts that run earlier read `DR?.up`.
  - `drToggle()`: off starts, up leaves, on hold comes back. `drStart(): Promise<void>`, `drStop()`, `drHold(why)`, `drBack()`; each does nothing in the wrong state.
  - `drGate(e)` in part `065`, registered on `window` for `keydown`, `keyup` and `keypress` with `capture: true`, before any other key listener of the page.
  - The place: `<div id="drift"><div class="dr-stage"></div><div class="toast" role="status"></div></div>`, last in `body`; `.dr-stage` is the mount's `host`.

**Rules:**
- **The gate** returns at once unless `DR?.up`. Then: `hkOfEvent(e)` equal to `hkGet('app.drift')`, `hkGet('nova.talk')` or `F11`, and Alt+F4, go on untouched. Everything else goes to `DR.race?.key(e)`, then `e.stopImmediatePropagation()`; a key with Ctrl, Alt or Meta, or an F key, also gets `preventDefault()`. Tab, Enter and Space that the game did not use keep their default, so the cards' buttons work.
- **Start:** `DR.from = document.activeElement`; `st = 'up'`; the board steps back (`#side` and `#surface`: opacity 0 and scale .97 in 200 ms, reduced motion only the opacity); the first time a `<script src="lib/drift/drift.js">` is added, as `tfLib()` in part `275` does it; then mount and start. A second `drToggle()` at any moment of this leaves, also before the file is there.
- **Covering:** every child of `#app` and `body` that is not `#drift`, `#topbar`, `#ck-notes`, a script or a style, and is not `inert` already, becomes `inert`; the list is kept and undone on hold and on leaving.
- **The place:** fixed, from the top bar's lower edge (`calc(34px*var(--k))` in the app, 0 in full screen and the demo) to the bottom; above everything except `#topbar`, and `#ck-notes` stays above it while a race is up. No `transform`, `filter` or `opacity` on `#app`, which would trap `#ck-notes` below.
- **Covered terminals:** once the fade is done, `#surface` moves out of view with `transform: translateX(-300vw)`. xterm stops drawing a terminal that is out of view by itself and draws it whole when it is back; its size stays. The board's scroll place stays too.
- **The browser:** `#drift` counts as above it (`brAbove`), and `brLook()` runs when the race comes and goes.
- **Losing the keyboard:** `focusout` from `#drift` to something outside it, window `blur`, and `visibilitychange` to hidden: `DR.race.release()`, then `pause()`.
- **Leaving** (Ctrl+Shift+G, "Leave, back to the board"): `stop()`, `#drift` removed, the board back the same way, `st = ''`, `log.info('drift', 'stopped')`. The keyboard goes to `DR.from` when it is still in the page and visible, else `hkFocus(front)` when there is a front window, else nowhere.
- **Toasts** go to `#drift .toast` while a race is up.
- The sidebar code for the old game (`DR.folded`, `DR.own`), `drSize`, the canvas's right-click case and `canvas.drift` go. The bar's `idle` no longer looks at `DR`: a covered bar needs no button to stop the race.
- `drBtn()`: `.on` and `aria-pressed` while `DR.on`.

- [ ] **Step 1: Write the tests** in `drift.spec.ts` (`@drift`; app and demo, with `DR.test = true` before each start):
```ts
'before the first start drift.js was never asked for; it is asked for once in two starts'
'the button, the pill on an empty dock and Ctrl+Shift+G start it and leave it'
'after leaving: no #drift, no canvas of it, no key reaches it, nothing is inert'
'keys go to the race; after it, typing reaches the same terminal'         // W, A, S, D and text typed in the race: the terminal got nothing
'two quick taps on Shift do not open the search'                          // SP.open stays false; info().state 'race'
'the shortcuts for a new window, the sidebar, the cockpit and Settings do nothing in a race'   // each read with hkGet or its fixed key
'a changed Drift shortcut starts and leaves it too'
'every terminal has the same rows, columns and place before, during and after'
'losing the focus pauses it; a key held then does not drive after Resume'
'pressing the shortcut again while it loads: the board, and no race 3 s later'
'the window that had the keyboard is gone: leaving gives it to the front window, with no error'
'twelve terminals and a race: no terminal loses its picture'              // app: no webglcontextlost on a terminal
'offline, and with no refused request'                                    // app
```
- [ ] **Step 2: Implement** the parts and the changes above. `771` is the old `EB`/`ebPaint` code unchanged except for its text (Task 5).
- [ ] **Step 3: Check in the preview** (`tools/preview.ps1`, `agent-browser` on `_preview.html`): the button, the shortcut from a terminal, typing after leaving, two Shift taps, the sidebar and windows exactly as before, light and dark, 1280 and 2560 wide, no console errors.
- [ ] **Step 4: Run** `cd e2e && npm run check:tags && npx playwright test --list drift.spec.ts`. Expected: both pass and the list names every test above.

---

### Task 4: Pausing for the user, going there, and coming back

**Files:**
- Modify: `page/script/770-drift-the-boat-race.js`; `450-the-drawer-and-its-cards.js` (`ckSeen:240`, `ckFocus:325`, `ckRender:462` already calls `drNeed`), `135-ai-agents.js:170` (`aiState`), `3241-a-team-with-several-builders.js:110` (`ttPaint`), `310-mission-control-strip.js:57` (`jump`), `330-unsaved-edits-ask-before-a-file-closes.js:5` (`askChoice`), `145-the-nova-hub.css`
- Test: `e2e/tests/drift.spec.ts`

**Interfaces:**
- Consumes: `drHold`, `drBack`, `DR.seen` (Task 3); `handle.ask`, `hold`, `back` (Task 2).
- Produces:
  - `drWaits() -> [{key, title, text, go()}]`, oldest first:
    - each of `ckWaiting()` that is not a window of the team at work (`!ttOf(t)`): key `'c:' + t.aid + ':' + t.ag.since`, title "Claude is asking", text `` `Claude in ${ckName(t)} needs an answer from you. The race waits.` ``, `go` is `jump(t)`;
    - each other window with `t.aiSt === 'waiting'`: key `'a:' + t.id + ':' + t.aiSince`, with `aiOf(t.ai).name` in place of Claude;
    - `TT && TMR.need(TT)`: key `'t:' + need.c.id`, title "Your team needs you", text `` `${need.c.title} The race waits.` ``, `go` is `ttFront(); ttKeys()`.
  - `t.aiSince = Date.now()`, set in `aiState` when the state changes. `t.ag.since` already changes with the state.
  - `drNeed()`: drops keys from `DR.seen` that no longer wait; the first wait not in `DR.seen` goes to `race.ask` with `more` `` `${n} more ${n===1?'waits':'wait'} after this.` `` or `''`; none gives `race.ask(null)`. Called from `ckRender`, `aiState`, `ttPaint` and `drBack`.

**Rules:**
- `on.raceOn`: every key of `drWaits()` goes into `DR.seen`. `on.goTo`: `drHold('go')`, then the first wait's `go()`.
- **`drHold(why)`** when `DR.up`: `race.hold()`, the board back, `#drift` hidden, `st = 'hold'`, `log.info('drift', 'on hold', {why})`, `why` one of `go jump ask nova`. The first lines of `jump` and `askChoice` call it (`'jump'`, `'ask'`), so `ckFocus` and `hkShow`, which go through `jump`, need nothing of their own; if `ckFocus` turns out not to call `jump` on some path, that path calls it too.
- **On hold** Drift's button is lit, its tooltip is "Back to the race" with the shortcut, and on an empty dock the pill's first line says "Back to the race" and its second "On hold".
- **`drBack()`** covers the board again and calls `race.back()`, then `drNeed()`.
- `ckSeen(t)` is `false` while `DR?.up`, so a finished agent sends its notification.

- [ ] **Step 1: Write the tests:**
```ts
'a waiting Claude pauses it and the card names its project; the clock stands still'                       // demo
'Go to it: on hold, the window in front with the keyboard; the button brings back the same race at the same second'
'Resume the race without answering: that question stays quiet; the next one from the same window pauses it'
'answered elsewhere: the card says Answered, and Resume counts 3, 2, 1'
'three wait: the card names the oldest and says 2 more wait after this'
'a waiting Codex window pauses it'                      // aiState(t,'waiting') on a terminal with t.ai='codex'
'a team that needs a decision pauses it, and Go to it shows the team'                                     // demo team
'it starts waiting while the race loads, and over the results; closing the card brings the results back'
'a question of Nova (askChoice) puts the race on hold and can be answered'
'a Claude that finishes in a race is told, although its window is on the board'                           // CK.sent grows by one 'done'
'a toast shows over the race'
'resized while on hold and in a race: the canvas has the shape of its place'                              // within 1%
```
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Check in the preview:** the demo's scripted Claude asks during a race; Go to it, answer, back, finish. Then once more with "Resume the race".
- [ ] **Step 4: Run** `node --test e2e/team-rules.test.mjs e2e/team-engine.test.mjs` (its list of names the engine part uses may need `drNeed`), `npm run check:tags`, `npx playwright test --list drift.spec.ts`. Expected: pass.

---

### Task 5: Nova AI, the talk and the texts

**Files:**
- Modify: `060-keyboard-shortcuts-one-table.js:16`, `660-nova-acts-tools.js:63,421,516,569,622`, `690-nova-sees-and-uses-app.js:73-74`, `page/body/030-div-class-app-id-app.html:26`, `771-the-empty-board.js`, `770-drift-the-boat-race.js`
- Test: `e2e/tests/drift.spec.ts`, `nova-acts.spec.ts:129`, `nova-hub.spec.ts:100-147`, `hotkeys.spec.ts` (only where it quotes the old text)

**Interfaces:**
- Consumes: `drHold('nova')`.
- Produces: `const DR_LOOKS = new Set([...])`, the tools that change nothing the user would see: `claude_status`, `list_projects`, `list_windows`, `nova_usage`, `project_status`, `recent_sessions`, the web search tool, and any other whose `run` only reads. A tool that is not in it puts the race on hold, so a new tool is safe by default.

**Rules:**
- In `novaRunTool`, before the tool runs and only when `DR?.up`: a tool in `DR_LOOKS`, `nova_action` with id `app.drift`, and `see_app` without `folder` run as they are; every other one first calls `drHold('nova')`. `novaApprove` calls it before it shows an approval.
- `NOVA_NOW['app.drift']`: "Drift is on.", "Drift is on hold.", "Drift is off."
- `see_app`: the region of `#dr-hud,#dr-card` becomes `#drift`, named "Drift", with no controls.
- `quiet: () => !!(NOVA.live || NOVA.starting)`.
- Texts, exactly: `KEYS` "Start or stop Drift" / "A 3D boat race with weapons. It pauses when Claude needs you. Works from a terminal too"; empty board "Bored? {shortcut} starts Drift, a 3D boat race", on hold "{shortcut} goes back to the race"; action "Start or stop Drift, a 3D boat race"; Hebrew words for `drift` get `'מרוץ','סירות'` added.

- [ ] **Step 1: Write the tests:** `drift.spec.ts`: "an action of Nova AI that opens a window puts the race on hold", "list_windows and see_app do not", "app.drift starts, brings back and leaves it, and says which", "the race is quieter during a talk" (`NOVA.live` set by hand, demo). Update the three other specs to the new texts.
- [ ] **Step 2: Implement.** Read each remaining tool's `run` once to place it.
- [ ] **Step 3: Run** `npm run check:tags` and `npx playwright test --list`. Expected: pass. Search `page/` for "behind the windows": no hit.

---

### Task 6: What is kept, and when it goes wrong

**Files:**
- Modify: `page/script/770-drift-the-boat-race.js`
- Test: `e2e/tests/drift.spec.ts`

**Interfaces:**
- Produces: `canvas-terminal-drift` = `{v: 2, map, kind, level, by, sound, best: {fjord, lagoon, storm}, mem}`. `drKept()` reads it: anything without `v: 2` gives the defaults `{kind: 'any', level: liteOn() ? 'low' : 'high', by: 'auto', sound: true, best: {}, mem: {}}`, and each field with a wrong type gives its own default. An `auto` level never replaces one with `by: 'user'`.

**Rules:**
- The file does not load, or `NovaDrift` is missing after it did: the board back, toast "Drift could not start"; the next start asks for the file again.
- `on.fail('threw')`: the board back and the same toast. `on.fail('webgl' | 'lost')`: the game shows its card; "Leave" leaves.
- `log.info('drift', event, data)` for `on.log`; `log.warn` for failures.

- [ ] **Step 1: Write the tests:**
```ts
'map, kind of weapons, level, sound and best laps survive a reload; the next race is on another map'
'the old {best: 12} and a broken value start with the defaults'
'the file is missing: the toast, the board, and a later start works'       // page.route on lib/drift/drift.js (demo)
'no WebGL: the card says so and Leave works'                               // getContext gives null for webgl2 on the race's canvas
'an error in the game closes the race and Nova goes on'                    // race.test makes one step throw
'a whole race on each map, from the start to the results'
```
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** `npx playwright test --list drift.spec.ts` and `node --test tools/build-site.test.mjs`. Expected: pass.

---

### Task 7: The words around it

**Files:**
- Modify: `CHANGELOG.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `.claude/rules/architecture.md`, `ARCHITECTURE.md`, `docs/architecture.html`, `CLAUDE.md`, `lib/README.md`, `docs/superpowers/specs/2026-12-01-drift-design.md` (one line at the top: replaced by the new spec), `site/features/index.html:228`, `video/site-media.mjs`

- [ ] **Step 1: `CHANGELOG.md`** under `## [Unreleased]`, for a user. Changed: Drift is now a 3D boat race with three coasts and other weapons each time, with the keyboard; it pauses when Claude, Codex or a team needs you, and "Go to it" keeps the race for later. Removed: the old Drift and its best score.
- [ ] **Step 2: `docs/DECISIONS.md`:** a section "Drift, a 3D boat race (rounds 116 to 119, the user, 2026-12-31)": what each round showed and what was said, the user's decisions in the spec, the designer's calls that were shown and not changed, and "replaced" on the old Drift section.
- [ ] **Step 3: The architecture documents and `CLAUDE.md`:** the `drift/` folder, `node drift/build.mjs` after a change there, the stale-file check, `DR.st`, the gate in part `065`, `drWaits`, `drHold`, `DR_LOOKS`, `canvas-terminal-drift`, and that `lib/drift/` is built, never edited. `node --test drift/draw.test.mjs tools/drift-file.test.mjs` joins the list of other checks.
- [ ] **Step 4: `lib/README.md`:** three 0.188.0 (MIT) and Barlow Condensed 6.0.2 (OFL-1.1) inside `drift/drift.js`, and how to update them.
- [ ] **Step 5: The website:** the features line, exactly: "A 3D boat race for while the agents work. Every race has other weapons. It pauses when Claude needs you. `Ctrl+Shift+G` starts it." It goes live with the next push, so the push waits for the release. In `video/site-media.mjs` the `drift` scene (it reads `DR.score`) goes; `site/media/drift.mp4` and `drift.webp` are shown on no page: leave them and tell the user.
- [ ] **Step 6: Run** `node --test tools/build-site.test.mjs tools/release-check.test.mjs` and `npm run check:tags`. Expected: pass. Read the whole diff once for a logged name, a `title=`, a dash or an emoji in user text.

---

### Task 8: A look at the whole thing

- [ ] **Step 1: In the preview** with a real graphics card: one full race on each map by hand-sent keys, light and dark, 390, 1280 and 2560 wide, reduced motion, and Reduce effects. Compare with round 119. No console errors.
- [ ] **Step 2: Measure** in the preview, with and without six terminals that keep writing behind the race: frames a second, and whether moving the board out of view changes it. If it makes no difference, take that step out and keep the plain fade. Memory of the tab before a race, on hold, and after leaving. Over about 500 MB on hold: ask the user.
- [ ] **Step 3: Report** what was checked, the numbers, and what only a real build can show: the app's own window, the built-in browser under the race, Windows notifications, sound by ear, start-up time.

## Before a rebuild (not part of the tasks)

Tell the user first, then `cd e2e && npm run e2e:affected`. `page/order.txt` changes and `020`, `310` and `330` are shared by most of Nova, so expect it to pick many areas.

On the build the user installs, measured by hand and not a pass or fail: Nova's start-up time against 0.28.0, a race with six busy terminals behind it, and the memory of a race on hold.
