# The Fleet Deck sidebar and the Nova hub Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Two parts of this plan were replaced later: stepping into one folder level at a time (folders open in place since round 84) and the floating bar (removed on 2026-12-14). The deck is on by the build flag `DECK_BUILD` in [part 050](../../../page/script/050-settings-fonts-and-size.js), not by a setting. Tests that show today's behavior: [fleet-deck.spec.ts](../../../e2e/tests/fleet-deck.spec.ts), [fleet-deck-drawer.spec.ts](../../../e2e/tests/fleet-deck-drawer.spec.ts) and [nova-hub.spec.ts](../../../e2e/tests/nova-hub.spec.ts). Reasons are in [DECISIONS.md](../../DECISIONS.md), the design in [the deck and hub design](../specs/2026-12-13-fleet-deck-nova-hub-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the scattered bottom of the board (the bar, Nova's chip dock, Nova's free ball) with one docked hub, and the sidebar tree with the Fleet Deck (project cards, a step-in drawer, the Claude dock footer), losing no function of either.

**Architecture:** Two independent halves on the existing page parts. The hub is a new docked layout that holds today's `#strip` as its left wing, a small Nova in its center and `NS.el` as its right wing; today's whole layout survives as the "floating bar" mode. The deck replaces the inside of `#side-full` behind a build flag (`SET.deck`) until its last task, keeping `#side`, `#side-full`, `#tree`, `#claude-drop`, `#follow-btn`, `#new-btn`, `#root-in` and `#tsearch` as element ids so the file manager's code and most tests keep their hooks.

**Tech Stack:** plain JS and CSS page parts stitched by `tools/stitch.mjs`, Playwright e2e (app and demo projects), `e2e/areas.json`.

**Spec:** `docs/superpowers/specs/2026-12-13-fleet-deck-nova-hub-design.md` (read it whole, with `sidebar-mock/fleet-deck.html`, `sidebar-mock/fleet-deck-spec.md` and `mockups/round73/c-nova-hub.html` + `r73.css` + `r73.js`; the mocks are read-only).

## Before Task 1: the open questions

The spec ends with 16 open questions. Show them to the user and wait for answers; build the spec's recommendation for any the user leaves open. Tasks name the question they depend on (`Q8` and so on). Task 1 depends on none and may start at once.

## Build order, and why

1. **Task 1, the folder double-click,** first: the user asked for it directly, it is independent of both halves and ships alone.
2. **The hub (Tasks 2 to 7) before the deck:** the user named the bottom bar and the dock as "the problem", and the floating bar keeps today's complete layout as a working mode, so every hub task ships without taking anything away (a user who dislikes a step can float the bar).
3. **The deck (Tasks 8 to 11) behind `SET.deck`** (off until Task 11 flips it): 34 e2e specs reach into today's tree, so the flag keeps them green while the deck is built, and Task 11 migrates them once.
4. **Task 12:** the one e2e run before the rebuild, after telling the user.

## Global Constraints

- Visible copy: plain English, hyphens only, no em or en dashes, no emojis. Commit messages plain, with no AI attribution or co-author line (the user's rule).
- Keep every existing animation exactly as it looks (CLAUDE.md); a retargeted animation keeps its curve, timing and look and changes only its start or end point (the spec's animation table).
- No per-output-chunk DOM work, no per-scroll-event DOM work (scroll handlers only ask for a frame), no layout read per animation frame.
- Both worlds: every feature works in the app and the demo unless the spec says app only (`SIDE_FILES()` operations); Tauri-only code behind `IN_TAURI`.
- Logging: fixed words and counts only (`deck` with `op` `step|back|forward|filter`, `depth`, `n`; `hub` with `op` `float|dock|size|rise|settle`, `ms`); never a path, project, folder or file name, or search text.
- Storage: `store.get/set` only; new key `canvas-terminal-hub` = `{float:boolean, size:'s'|'m'|'l', noted:boolean}`; `canvas-terminal-side` gains `deck:{view:'deck'|'drawer', top:string|null, sub:string}`.
- Mock values (base px at the 16 px text size, scaled by `--k`): hub dock 54 px tall, radius 16 16 0 0, grid `1fr 104px 1fr`; hub button 80 px, bottom 7 px; Nova's hub box 96 px, `NOVA_HUB_N` 1,200 dots; card radius 14, padding 11/12/10; head buttons 30 px; stage slide 340 ms `--spring` plus 220 ms opacity; card hover 240 ms; rows 32 px; card opens 38 px above the dock.
- Shortcuts: `KEYS` is the one table; every handler names its ids in a `/* keys: ... */` comment; a new id needs an `HK_RUN` entry or a `NOVA_SKIP` / `NOVA_SAME` / `NOVA_BY_TOOL` entry (`e2e/tests/settings-sheet.spec.ts`, `nova-acts.spec.ts` check both).
- Page parts: every new part goes into `page/order.txt` and `e2e/areas.json` `html.parts` in the same order with its tags; `npm run check:tags` must pass.
- **Testing routine (the user's rules):** no e2e runs while building. Each task writes its spec and checks it with `node tools/stitch.mjs > /dev/null`, `cd e2e && npm run check:tags`, `npx playwright test --list tests/<file>` and the demo preview (`pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1`, serve with `python -m http.server 5517`, then `agent-browser open http://localhost:5517/_preview.html` and `agent-browser eval "<expression>"`; run `agent-browser skills get core` once first; verify state through JS, never screenshots alone). E2e runs only in Task 12, after telling the user. No stress runs.
- Other agents have uncommitted work in `page/script/080`, `100`, `560`, `580`, `650`, `690`, `page/style/130`, `src-tauri/src/*` and untracked `page/style/282`, `page/script/595`. Before touching one of those files, run `git status` and `git diff <file>`; stage only your own hunks (`git add -p` is interactive and not available: if a file holds someone else's changes, stop and ask the coordinator).
- Never push. The site publishes on every push to `master`.

## Review Focus

- **A fast double-click on a folder row or card** (the step happens on the first click): the second click must not open, peek or step whatever row slid under the pointer. Test in Task 8.
- **The mouse back button pressed while the pointer is over a window or the board** (not the sidebar): nothing happens, and the page still never navigates (no unload in the demo, `history.length` and `location.href` unchanged). Test in Task 9.
- **Many windows (12 or more) on a 1280 px board** in docked mode: the left wing scales, drops labels, then overflows into "+N"; the hub stays centered and never overlaps a wing; Ctrl+Shift+1 to 9 still follow the bar's order. Test in Task 3.
- **A talk that ends while the rise flight is still flying** (a click on the hub right after a click on it): the same flight turns back and lands in the hub, and the hub's small swarm comes back; no stray flight canvas. Test in Task 5.
- **A project folder renamed, moved or deleted (inside Helm or outside) while its drawer is open:** the drawer follows a move (`followMove`) or falls back to the deck with no error when the project is gone. Test in Task 10.

---

### Task 1: Double-click on a folder no longer opens Claude

**Files:**
- Modify: `page/script/360-sidebar.js:125-126` (the folder row's `dblclick` listener and its `/* keys: side.term */` comment)
- Modify: `page/script/060-keyboard-shortcuts-one-table.js:141` (remove the `side.term` row)
- Modify: `page/script/660-nova-acts-tools.js:52` (remove `'side.term':'open_claude'` from `NOVA_BY_TOOL`)
- Modify: `docs/DECISIONS.md` (Files and Antigravity ideas, line 20), `docs/ARCHITECTURE.md` (the file manager paragraph's "double-click and Enter act on the focused row only"), `CHANGELOG.md` (`## [Unreleased]`, Removed)
- Test: `e2e/tests/sidebar-folder-dblclick.spec.ts` (new)

**Interfaces:**
- Consumes: none.
- Produces: no `side.term` id anywhere (later tasks must not bring it back).

- [ ] **Step 1: Write the test.** Two describes, `'Folder double-click (app)'` with `{ tag: ['@app', '@sidebar'] }` and `'(demo)'` with `['@demo', '@sidebar']`, each with `test('a double-click on a folder opens no window')`: count `tiles.length`, `dblclick()` a folder row (`#tree .row.dir`), wait 600 ms, assert `tiles.length` unchanged and no `tiles` entry of kind `agent` was added; and `test('the shortcuts table no longer lists side.term')`: `KEYS.flatMap(a=>a.items).some(i=>i.id==='side.term')` is `false`.
- [ ] **Step 2: Check it lists:** `cd e2e && npx playwright test --list tests/sidebar-folder-dblclick.spec.ts` shows 4 tests.
- [ ] **Step 3: Remove** the listener, the `side.term` KEYS row and the `NOVA_BY_TOOL` entry. Keep the board's own double-click (`win.board-dbl`) and the file row's double-click (`file.window`).
- [ ] **Step 4: Update the docs:** DECISIONS line 20 becomes "**Double-click on a folder no longer opens Claude** (removed by the user, 2026-12-13; it was added 2026-12-05). Claude in a folder: the Claude drop zone, the folder's right-click menu and Ctrl+Shift+A." CHANGELOG under Removed: "Double-clicking a folder in the sidebar no longer opens Claude there. Use the folder's right-click menu or drop it on Drop a folder for Claude."
- [ ] **Step 5: Verify:** `node tools/stitch.mjs > /dev/null`, `cd e2e && npm run check:tags`, and in the preview `agent-browser eval "KEYS.flatMap(a=>a.items).some(i=>i.id==='side.term')"` prints `false`.
- [ ] **Step 6: Commit** `git add page/script/360-sidebar.js page/script/060-keyboard-shortcuts-one-table.js page/script/660-nova-acts-tools.js docs/DECISIONS.md docs/ARCHITECTURE.md CHANGELOG.md e2e/tests/sidebar-folder-dblclick.spec.ts` then `git commit -m "Double-click on a folder no longer opens Claude"`.

---

### Task 2: The hub frame: docked mode, the left wing, and the floating bar kept

**Files:**
- Create: `page/style/145-the-nova-hub.css` (after `140-mission-control-strip.css` in `page/order.txt`), `page/script/315-the-nova-hub.js` (after `310-mission-control-strip.js`)
- Modify: `page/script/310-mission-control-strip.js` (`renderStrip` and `fitStrip` call `hubFit()` when `hubOn()`; `placeStrip` returns early when docked), `page/script/240-the-board.js` (the board's bottom inset for `pullIn` / `clampAll` / fill: `hubReserve()`), `page/script/320-function-arrange.js` (layouts end at `boardH - hubReserve()`), `page/order.txt`, `e2e/areas.json` (new area `@hub`: "the bottom dock: the windows wing, Nova's hub, the chips wing, the floating bar"; the two parts with `["@hub","@windows"]`)
- Test: `e2e/tests/nova-hub.spec.ts` (new)

**Interfaces:**
- Consumes: `strip`, `renderStrip()`, `fitStrip()`, `placeStrip()`, `surface`, `board`, `clampAll()`.
- Produces: `const HUB` (a `var`, read before its part runs) = `{float:boolean, size:'s'|'m'|'l', el:HTMLElement|null, core:HTMLElement|null, wingR:HTMLElement|null}`; `hubOn(): boolean` (docked mode active and the dock shown); `hubReserve(): number` (board px the dock takes at the bottom, 0 when floating or not shown); `hubSet(float:boolean, how:'menu'|'grip'|'start'): void`; `hubFit(): void` (refit wings, overflow, center); `hubRect(): {l,t,w,h}|null` (board px); `hubPt(): {x,y}|null` (the hub button's center, page px).

- [ ] **Step 1: Write the tests** (`'Nova hub: the frame (app)'` / `(demo)`, tags `@app|@demo`, `@hub`, `@windows`):
  - `docked by default: #strip sits inside #hub, the dock touches the board's bottom edge and is centered on the board` (assert `#hub` contains `#strip`; `|hubRect().t + hubRect().h - board.clientHeight| <= 1`; `|hubRect().l + hubRect().w/2 - board.clientWidth/2| <= 1`, per Q8).
  - `the left wing keeps the bar's behavior` (a window button's click calls `jump` and brings it to the front; the amber class while `t.ag.st==='waiting'`; the minimize genie lands in its button: `mzButton(t)` is inside `#hub`).
  - `fill and the layouts end at the dock's top` (green light on a window, then its bottom `<= board.clientHeight - hubReserve() + 1`; `arrange('grid')` likewise for every window; Q10).
  - `Float the bar restores today's bar` (`hubSet(true,'menu')`: `#strip` is a child of `#surface` again, `strip.classList.contains('placed')` follows `canvas-terminal-strip` as before, `hubReserve()===0`; `store.get('canvas-terminal-hub').float===true` after a reload).
  - `Nova off and no windows: no dock and no reserve`.
- [ ] **Step 2: Check it lists** (`npx playwright test --list tests/nova-hub.spec.ts`).
- [ ] **Step 3: Implement** `315-the-nova-hub.js`: `hubMount()` builds `#hub` in `#surface` (after `#board`) with `.wing.l` (moves `#strip` in; `#strip` gets class `in-hub`, its handle becomes the grip), `.hub` (button, `aria-label` "Nova. Click to talk" plus the bound `nova.talk` key, `data-key="nova.talk"`), `.wing.r` (empty until Task 6). `hubLoad()` reads `canvas-terminal-hub` (default `{float:false,size:'m',noted:false}`). A ResizeObserver on `#hub` and on `#surface` runs `hubFit()` (one per frame). `hubSet` moves `#strip` between the wing and `#surface`, saves, calls `clampAll()` and logs `hub` `{op:'float'|'dock'}`. The CSS copies `.hubdock`, `.wing`, `.hub` from `mockups/round73/c-nova-hub.html` (values in Global Constraints), under `.in-hub` selectors so the floating `#strip` keeps every rule it has.
- [ ] **Step 4: Verify** with stitch, `check:tags` and the preview: `agent-browser eval "hubOn()&&!!document.querySelector('#hub #strip')"` prints `true`; `agent-browser eval "hubSet(true,'menu'),hubOn()"` prints `false`.
- [ ] **Step 5: Commit** the two new parts, the modified parts, `page/order.txt`, `e2e/areas.json`, the spec: `git commit -m "The Nova hub: a docked bar on the board's bottom edge, the floating bar kept"`.

---

### Task 3: The left wing's tools, overflow, Dock size and the menus

**Files:**
- Modify: `page/script/315-the-nova-hub.js`, `page/style/145-the-nova-hub.css`, `page/script/310-mission-control-strip.js` (`stripMenu` gains "Dock to the edge" when floating, "Float the bar" and "Dock size" when docked), `page/script/450-the-drawer-and-its-cards.js` (`ckPills`: in the demo the pills go into the left wing after the window buttons; the app is unchanged), `page/script/770-drift-a-game-behind-the-windows.js` (the Drift button is an icon in the wing, name in its tooltip)
- Test: `e2e/tests/nova-hub.spec.ts` (add a describe)

**Interfaces:**
- Consumes: Task 2's `HUB`, `hubFit`, `hubSet`.
- Produces: `hubSize(s:'s'|'m'|'l'): void` (wings' `--ss` 0.85 / 1 / 1.15); `HUB.over: HTMLElement|null` (the "+N" overflow button).

- [ ] **Step 1: Write the tests** (`'Nova hub: the wing (app|demo)'`, `@hub @windows`):
  - `Layouts is an icon button that opens the layouts menu upward, Drift an icon that toggles Drift` (menu items Grid, Side by side, Stacked, Cascade, Focus with their keys).
  - `twelve windows on a 1280 px board: the wing scales to --ss 0.75, drops labels, then puts the rest under +N; the hub stays centered and wings never overlap it` (open 12 terminals at `page.setViewportSize({width:1280,height:800})`; assert `HUB.over` visible with the right count, the hub's center within 1 px of the board's, the wing's right edge `<=` the hub button's left edge; `hkOrder()` unchanged by the overflow).
  - `the +N menu lists the hidden windows and a pick jumps there`.
  - `right-click on the wing: the bar menu with Float the bar and Dock size; Dock size Large sets --ss 1.15 and is kept`.
  - `dragging the grip up 24 px floats the bar` (pointer down on the grip, move up 30 px, up; `HUB.float===true`).
  - `demo: the cockpit pills sit in the left wing after the window buttons` (demo describe only).
  - `the first start in docked mode shows the toast once` (copy exactly: "The bar, Nova and her chips are now one dock at the bottom. Right-click it to float the bar."; `noted` true after; a reload shows nothing).
- [ ] **Step 2: Check it lists.**
- [ ] **Step 3: Implement** the overflow in `hubFit()`: max wing width = `(boardW - 104*k)/2 - 8*k`; first `--ss` down by 0.9 steps to 0.75 (as `fitStrip`), then `.short` on the wing (glyph and number only, the label in `title`), then move the last buttons out (kept in `HUB.overList`) behind `HUB.over` ("+N", `aria-haspopup="menu"`, menu rows built with `winItems`). Recompute on `renderStrip`, `stripState` only when a label width changed (signature), the ResizeObserver, and `applySettings`.
- [ ] **Step 4: Verify** in the preview with 12 terminals (`for(let i=0;i<12;i++)newTerm()`): `agent-browser eval "!!HUB.over&&!HUB.over.hidden"` prints `true`.
- [ ] **Step 5: Commit** `git commit -m "The hub's windows wing: Layouts and Drift icons, overflow, Dock size, Float the bar"`.

---

### Task 4: Nova at rest in the hub

**Files:**
- Create: `page/script/605-nova-in-the-hub.js` (after `600-nova-on-the-board-round-34-c.js`; tags `["@hub","@nova"]`)
- Modify: `page/script/600-nova-on-the-board-round-34-c.js` (`novaBtnPt()` returns `hubPt()` when `hubOn()`; `novaSizes`, `novaKeep`, `novaClampAll` skip the board rules while `NOVA.inHub`; the dot share uses `NOVA_HUB_N` while in the hub), `page/script/650-the-failure-scatter-round-57-b.js` (`novaApply`: in docked mode `SET.novaShow` false means "in the hub", not hidden; `novaMenu` gains the hub's items; coordinate per Global Constraints, this file has another agent's changes), `page/style/160-nova-on-the-board-round-34-c.css` or `145-the-nova-hub.css` (the hub's swarm, `.out` red ring, `.hl` label)
- Test: `e2e/tests/nova-hub.spec.ts` (add a describe)

**Interfaces:**
- Consumes: `hubOn()`, `hubPt()`, `HUB.core`, `novaMount()`, `novaOnTalk()`, `novaBtnLand()`, `novaFlyStart(show)`, `novaShow(on)`.
- Produces: `NOVA.inHub: boolean`; `novaHubRest(on:boolean): void` (puts `#nova`'s canvases into `HUB.core` at a 96 px box, or back to `#surface`); `NOVA_HUB_N = 1200`; `novaHubState(): 'hub'|'risen'|'board'|'off'`.

- [ ] **Step 1: Write the tests** (`'Nova hub: Nova at rest (app|demo)'`, `@hub @nova`):
  - `with Show Nova on the board off, Nova rests in the hub: a 96 px box centered on the hub, 1,200 dots drawn, no drag, the wheel does nothing` (assert `novaHubState()==='hub'`, the dots' canvas box, `G.share`-derived drawn count `<= 1200`; a wheel event over the hub leaves `NOVA.want` unchanged).
  - `a click on the hub starts a talk as NOVA AI does` (demo: the scripted talk starts; app: `novaOnTalk` called, spied through `NOVA.lastVia`).
  - `while the microphone is on the hub has the red ring and the NOVA label, and never the swarm in red` (`.hub.out`; `NOVA.col` stays a state color).
  - `Ctrl+Shift+Y flies Nova from the hub to the board and back with the gather flight` (a `canvas.nova-fly` exists during, `novaHubState()` `board` then `hub`; `SET.novaShow` follows).
  - `with Nova on the board the hub shows the gold ring and label with no swarm, and a click talks`.
  - `effects at rest play their hidden variants at the hub` (in `nova-effects.spec.ts`: the black hole test hook `NOVA.hole([path])` in the demo gives `NOVA.fxLast.from==='button'` and its canvas centered within 2 px of `hubPt()`; a close through `helm_action win.close` at rest gives dots landing at the hub and `novaBtnLand` on `.hub`).
  - `floating mode keeps today's meaning: Show Nova on the board off hides her into NOVA AI`.
- [ ] **Step 2: Check it lists.**
- [ ] **Step 3: Implement** `novaHubRest` (reparent the two canvases into `HUB.core`, set `NOVA.inHub`, `NOVA.size` to the hub box without saving `want`, `novaSync()`), `novaHubState`, the hub button's click (`novaBtnClick`) and right-click (`novaMenuAt(e, hub, 'hub')`). `novaApply` in docked mode: shown on board when `SET.novaShow`, else `novaHubRest(true)`; the rest rules (`novaRun`, `novaResting`) unchanged.
- [ ] **Step 4: Verify** in the preview: `agent-browser eval "novaHubState()"` prints `"hub"` after `SET.novaShow=false;novaApply()`.
- [ ] **Step 5: Commit** `git commit -m "Nova rests in the hub; effects at rest start from the hub"`.

---

### Task 5: The rise and the settle, the risen place and the captions

**Files:**
- Modify: `page/script/605-nova-in-the-hub.js`, `page/script/600-nova-on-the-board-round-34-c.js` (`novaCapFit(measure)` takes the dock's top as a floor when risen; `novaKeep` gets the floor), `page/script/650-the-failure-scatter-round-57-b.js` (`novaOnTalk` and `novaEnded` call `novaRise(true|false)`; coordinate), `page/script/7693-nova-s-digest-round-67-f.js` (a spoken cue outside a talk rises her while she speaks), `page/script/580-first-run-tour.js` (`novaHold` rises her for the tour's step; coordinate, this file has another agent's changes)
- Test: `e2e/tests/nova-hub-rise.spec.ts` (new; `@hub @nova`)

**Interfaces:**
- Consumes: Task 4's `NOVA.inHub`, `novaHubRest`, `novaHubState`; `novaFlyStart(show)` with `novaBtnPt()` returning the hub.
- Produces: `novaRise(up:boolean): void`; `novaRisenBox(): {x,y,S}` (board px; S from `novaSizes` with the room above the dock); `NOVA_SETTLE_MS = 1500`.

- [ ] **Step 1: Write the tests** (app and demo describes):
  - `a talk rises Nova out of the hub to her saved size, centered over the hub, her ball's lowest point a caption's height plus 12 px above the dock` (demo: start the scripted talk; poll `novaHubState()==='risen'`; assert the box center x within 1 px of `hubPt().x` in board px, `NOVA.size` = `novaSizes(...)`-fitted `NOVA.want`).
  - `the rise and settle are the gather flight with the hub as its point` (a `canvas.nova-fly` during the rise; its curve's end is the hub: `NOVA.fly.bx/by` within 1 px of `hubPt()`).
  - `captions sit between the risen ball and the dock and never under the dock` (`.nova-cap` bottom `<=` the dock's top).
  - `the talk's end settles her 1.5 s after she is back to resting, with the land ring on the hub`.
  - `a second click mid-rise turns the same flight back into the hub` (Review Focus; afterwards exactly zero `canvas.nova-fly` and `novaHubState()==='hub'`).
  - `the wheel over the risen Nova resizes and saves want; she cannot be dragged while risen`.
  - `reduced motion: the rise is a fade in place` (`page.emulateMedia({reducedMotion:'reduce'})`).
- [ ] **Step 2: Check it lists.**
- [ ] **Step 3: Implement** `novaRise(up)`: up: compute `novaRisenBox()`, place `#nova` there (not shown), `novaHubRest(false)`, `novaFlyStart(true)`; down: after `NOVA_SETTLE_MS` of resting with no talk, `novaFlyStart(false)` and on landing `novaHubRest(true)`. Log `hub` `{op:'rise'|'settle', ms}`. The hub's swarm fades out (260 ms) while risen (CSS on `.hub.out canvas`).
- [ ] **Step 4: Verify** in the preview: start the demo talk (`novaOnTalk()`), then `agent-browser eval "novaHubState()"` prints `"risen"` within 2 s.
- [ ] **Step 5: Commit** `git commit -m "Nova rises out of the hub while she talks and settles back"`.

---

### Task 6: The chips wing and the cards above their chips

**Files:**
- Create: `page/script/763-nova-s-surface-in-the-hub.js` (after `762`; tags `["@hub","@novasurface"]`)
- Modify: `page/script/762-nova-s-surface-the-dock-round-65-b.js` (`nsPlaceDock`, `nsRange`, `nsSlot`, `nsPlaceTab`, `nsSetHidden`, `nsDockDrag`: the edge `'hub'` in docked mode; the saved `S.edge` stays the floating mode's), `page/script/764-nova-s-surface-the-cards.js` (`nsLayoutCards`: a card that is neither pinned, moved nor live opens above its chip and closes the other such card, Q9; lanes above the dock), `page/style/260-nova-s-surface-round-65-b.css`
- Test: `e2e/tests/nova-hub-chips.spec.ts` (new; `@hub @novasurface`)

**Interfaces:**
- Consumes: `HUB.wingR`, `hubOn()`, `hubRect()`, `NS`, `nsFlip(change)`, `nsLayout()`.
- Produces: `nsInHub(): boolean`; `nsAboveChip(card:HTMLElement, chip:HTMLElement): {l:number,t:number}` (board px: centered on the chip, bottom 38 px above the dock's top, clamped 8 px in).

- [ ] **Step 1: Write the tests** (demo and app; the demo talk lands a pad and a timer chip):
  - `in docked mode the chips sit in the right wing in their saved order, slim` (`NS.el.parentElement===HUB.wingR`, `.ns-chip.sm` count, order from `NS.S.order`).
  - `a chip opens its card straight above it` (card center x within 1 px of the chip's, card bottom = dock top - 38 px).
  - `opening another unpinned card closes the first; a pinned or moved card stays open` (Q9).
  - `hiding the chips collapses the right wing with the FLIP glide and shows no tab; Ctrl+Shift+, brings them back` (`NS.tab` not `.on`; the wing width 0 then restored).
  - `reorder by drag and the +N tray work in the wing`.
  - `floating mode: the dock goes back to its saved edge with its tab and snap outline as today`.
  - `the risen Nova and her captions never sit under a card the lanes placed`.
- [ ] **Step 2: Check it lists.**
- [ ] **Step 3: Implement** the `'hub'` edge (the dock is a flex child of `HUB.wingR`, no left/top writes; `nsSide()` returns `'above'`), `nsAboveChip`, and the hide path (`nsSetHidden` in the hub runs `nsFlip(()=>HUB.wingR.classList.toggle('gone',h))` instead of the slide and tab).
- [ ] **Step 4: Verify** in the preview after the demo talk: `agent-browser eval "nsInHub()&&NS.el.parentElement===HUB.wingR"` prints `true`.
- [ ] **Step 5: Commit** `git commit -m "Nova's chips live in the hub's right wing; cards open above their chip"`.

---

### Task 7: The panels, key tips, Nova's view of the hub, and the hub's docs

(One task because each piece is small and none stands alone.)

**Files:**
- Modify: `page/style/150-agent-cockpit-round-7.css` and `page/style/160-nova-on-the-board-round-34-c.css` (`.ck-panel` and `.nd` end `calc(hubReserve + 12px)` above the board's bottom in docked mode via a `--hubh` custom property set by `hubFit`, Q11), `page/script/070-hold-ctrl-key-tips-round-39-b.js` (legend above the dock), `page/script/690-nova-sees-and-uses-helm.js` (`see_helm` names the hub, its wings and their buttons; `use_helm` can press the hub's buttons except Float the bar; coordinate, this file has another agent's changes), `docs/ARCHITECTURE.md` (new "The Nova hub" section; updates in "Menus, bar, settings", "Nova on the board", "Nova's surface"), `docs/DECISIONS.md` (a section "The Nova hub (round 73 C, 2026-12-13)" with the user's answers and rulings 3 to 9 of the spec's list), `.claude/rules/architecture.md` (the bar line and Nova's place rules), `CHANGELOG.md` (Added / Changed), `docs/ROADMAP.md` (remove what is done)
- Test: `e2e/tests/nova-hub.spec.ts` (add tests)

- [ ] **Step 1: Write the tests:** `the cockpit and What Nova did end 12 px above the dock in docked mode and at the board's bottom when floating`; `holding Ctrl shows the window numbers on the wing's buttons and the legend above the dock`; `see_helm lists the hub's wing buttons and chips` (demo: call the tool through `novaRunTool('see_helm',{where:'bar'})` and assert the answer names "Nova hub").
- [ ] **Step 2: Check it lists**, then implement, then verify in the preview (`agent-browser eval "getComputedStyle(document.getElementById('ck-panel')).bottom"` equals `hubReserve()+12` px in docked mode).
- [ ] **Step 3: Write the docs** listed above.
- [ ] **Step 4: Commit** `git commit -m "Hub: the cockpit and What Nova did end above the dock; key tips, see_helm and docs"`.

---

### Task 8: The deck scaffold behind SET.deck: head, cards, Claude dock footer

**Files:**
- Create: `page/style/035-the-fleet-deck.css` (after `030-sidebar-resizable-folds-to-a-rail.css`; tags `["@sidebar","@rail"]`), `page/script/405-the-fleet-deck.js` (after `400-sidebar-resize-rail-of-projects.js`; tags `["@sidebar","@rail"]`)
- Modify: `page/body/030-div-class-app-id-app.html` (nothing removed; the deck's head, stage and foot are built by script inside `#side-full` while `SET.deck`), `page/script/400-sidebar-resize-rail-of-projects.js` (`renderRail` calls `deckPaint()`), `page/script/050-settings-fonts-and-size.js` (`SET.deck`, default `false` until Task 11), `page/script/040-demo-world.js` (sample root: add a grouping folder `Work` with two projects and one loose file, Q1/Q2), `page/order.txt`, `e2e/areas.json` (`@sidebar` description becomes "the Fleet Deck sidebar: cards, the step-in drawer, the file manager's actions, selection, drag")
- Test: `e2e/tests/fleet-deck.spec.ts` (new; `@sidebar @rail`, app and demo; every test starts with `SET.deck=true;applySettings()`)

**Interfaces:**
- Consumes: `REPOS`, `repoChanges(top)`, `projColor(top)`, `chipCode(name)`, `rmMarks(top)`, `svState(top)`, `tileProj(t)`, `ckWaiting()`, `repoFor(cwd)`, `claudeRecent()`, `openAgent(cwd)`, `newTerm`, `showGit`, `SEL`, `selectRow`, `selClick`, `rootPath`, `spProjects()` (the search bar's project list: `REPOS` plus the index's `IDX.repos` under the root).
- Produces: `const DECK` (a `var`) = `{on:boolean, view:'deck'|'drawer', top:string|null, sub:string, fwd:string[], el:HTMLElement|null}`; `deckProjects(): {groups: {name:string|null, items:{top:string,name:string,git:boolean}[]}[], loose:string[]}`; `deckPaint(): void` (patches cards in place by signature); `deckCard(top:string): HTMLElement|null`; `deckPing(top:string|null): void`.

- [ ] **Step 1: Write the tests:**
  - `a card per project, grouped: Work is a header with its two projects, the loose file is a row under the cards` (Q1, Q2; `deckProjects()` shape; DOM order alphabetical, Q3).
  - `a card shows the project color, monogram, branch or "folder", the change pill, the server pill and the remote marks` (demo: nebula-app has `:5173`, `3 chg`, branch `main`; `--pc` equals `projColor(top)`).
  - `.has-win and the foot follow the board: Needs you while a Claude window waits, "N shell" and "N Claude"` (open a terminal and the demo Claude in nebula-app).
  - `resting 150 ms on a card rings that project's windows and no other; leaving takes it off; no window is dimmed` (`.tile.deck-hl` count; Q4).
  - `the card's ✻ and >_ open Claude and a terminal in the project` (`tiles.at(-1).cwd===top`).
  - `resting on the change pill opens the changes popover; resting on the server pill opens the server card`.
  - `the Claude dock footer: a click opens the Claude list above it, a folder dropped on it starts Claude there, the subtitle names the list's bound key` (Q14).
  - `Ctrl+click and Shift+click select cards; Delete asks for the selection` (app only for Delete).
  - `the root pill turns into the root input on a click; Enter sets the root, Esc cancels`.
  - `demo: the head has Helm, Settings, Keyboard shortcuts and Control center; three clicks on Helm start the easter egg; the machine strip sits above the Claude dock` (demo describe only).
  - `the collapse button sits at the head's left end and folds to the rail` (Q6).
- [ ] **Step 2: Check it lists.**
- [ ] **Step 3: Implement** `405-the-fleet-deck.js`: `deckMount()` (head, stage with `#view-deck` and `#view-drawer`, foot that adopts `#claude-drop` restyled as the Claude dock), `deckProjects()`, card markup per the spec's table (classes from `sidebar-mock/fleet-deck.html`: `.pcard`, `.pchip`, `.pcard-name`, `.pcard-sub`, `.pcard-right`, `.sv-badge`, `.chg-pill`, `.pcard-foot`, `.mini-stat`, `.pcard-actions`, `.qa-btn`), `deckPaint()` with a per-card signature, the hover ping (150 ms timer, `.tile.deck-hl`), the card menus (`renderMenu` with today's folder items). CSS from the mock, scaled by `--k`.
- [ ] **Step 4: Verify** in the preview: `agent-browser eval "SET.deck=true,applySettings(),document.querySelectorAll('#side-full .pcard').length"` prints the demo's project count.
- [ ] **Step 5: Commit** `git commit -m "Fleet Deck: project cards, head and Claude dock footer (behind a flag)"`.

---

### Task 9: The step-in drawer, Back and Forward, the mouse buttons

**Files:**
- Create: `page/script/406-the-fleet-deck-drawer.js` (after `405`; tags `["@sidebar","@clipboard"]`)
- Modify: `page/script/360-sidebar.js` (`renderDir` / `entryLi`: while `DECK.on`, a folder row's click steps in instead of `toggle()`; `visRows` and `selAll` take the one level; `e.detail>1` and clicks within 300 ms of a step are ignored), `page/script/060-keyboard-shortcuts-one-table.js` (new rows `side.back` `k:['Backspace','|','Alt','←']` plus `KM('Mouse back')`, d "Back: up a folder, then to the projects"; `side.forward` `k:['Alt','→']` plus `KM('Mouse forward')`, d "Forward into the folder you left"; `side.open` d becomes "Step into a folder, peek a file"), `page/script/390-keys-app-bigger-app-smaller-app-size0-ap.js` (`HK_RUN['side.back']`, `HK_RUN['side.forward']`), `page/script/660-nova-acts-tools.js` (both ids are runnable; their catalog lines "Go back in the sidebar" / "Go forward in the sidebar"), `page/script/370-the-sidebar-as-a-file-manager.js` (empty drawer space stands for the current folder; spring-loaded folders during a drag)
- Test: `e2e/tests/fleet-deck-drawer.spec.ts` (new; `@sidebar @clipboard @hotkeys`, app and demo)

**Interfaces:**
- Consumes: Task 8's `DECK`, `deckCard`; `renderDir(path, ul)`, `patchDir(ul, entries)`, `selectRow`, `SEL`, `transferInto`, `openPeek(path, opts)`, `openFileTile(path)`, `updateBadges()`.
- Produces: `deckStep(top:string, sub:string, how:'click'|'key'|'reveal'|'drag'): Promise<void>`; `deckBack(): boolean` (false when already on the deck); `deckForward(): boolean`; `deckLevelPath(): string|null` (the folder the drawer shows); `DECK_NAV_GUARD_MS = 300`; `DECK_SPRING_MS = 600`.

- [ ] **Step 1: Write the tests:**
  - `a click on a card slides into its drawer: crumb "← Fleet" and the project name, the changed files strip at the root with M / A chips, the rows of the root` (demo nebula-app; `DECK.view==='drawer'`; strip chip count = changed files, at most 12 then "+N").
  - `a click on a folder row steps in: crumb "← Up" and "nebula-app/src"; the strip is gone below the root; folder rows show their change summary`.
  - `"← Up" steps out a level, "← Fleet" slides back to the cards`.
  - `the mouse back button over the sidebar is Back, the forward button Forward, and the page never navigates` (push a dummy history entry first so a real back would leave: `history.pushState({t:1},'')`; set `window.__mark=1`; through CDP `Input.dispatchMouseEvent` `{type:'mousePressed'|'mouseReleased', button:'back', x, y}` over a drawer row; assert the drawer went up a level, `window.__mark===1`, `location.href` unchanged; repeat with `button:'forward'` and assert it stepped back in).
  - `the mouse back button over the board does nothing and never navigates` (Review Focus).
  - `Backspace and Alt+Left with the sidebar focused go back; Alt+Right goes forward; Backspace in the rename input deletes a character` (app for rename).
  - `a fast double-click on a folder row steps in once and opens nothing in the new level` (Review Focus: `DECK.sub` one level deeper, no peek, no window).
  - `a file row peeks after 220 ms, a double-click pins it` (as today).
  - `selection is per level and stepping clears it; a copied item can be pasted after stepping` (app).
  - `dragging a file onto a folder row and resting 600 ms steps into it; dropping there moves it` (app).
  - `Ctrl+V and New folder on empty drawer space act on the current folder` (app).
  - `KEYS has side.back and side.forward, and each is in HK_RUN` (checks the table and the `/* keys: */` comments through the existing settings-sheet test as well).
- [ ] **Step 2: Check it lists.**
- [ ] **Step 3: Implement** `406-the-fleet-deck-drawer.js`: `deckStep` renders the level into `#tree` (`renderDir`), animates the stage slide only between views and a 140 ms opacity fade between levels, saves `canvas-terminal-side.deck`, logs `deck` `{op:'step', depth}`; `deckBack` / `deckForward` keep `DECK.fwd` (cleared by a new step in, Q16). The no-navigation guard: one `document` capture listener for `mouseup`, `pointerup`, `auxclick` that calls `preventDefault()` for `e.button===3||e.button===4` always, and runs `HK_RUN['side.back'|'side.forward']` when `e.target.closest('#side,#rpeek')`; plus the history sentinel (`history.pushState({helm:1},'')` at boot; on `popstate` push it again and, when the last pointer position is over the sidebar, run Back). In the app, turn off WebView2 swipe navigation if the Tauri 2 version in use exposes it (check its docs with context7 first); otherwise the sentinel is enough.
- [ ] **Step 4: Verify** in the preview: `agent-browser eval "SET.deck=true,applySettings(),deckStep(DEMO_ROOT+'/nebula-app','src','key').then(()=>deckLevelPath())"` prints the src path; `agent-browser eval "deckBack(),DECK.sub"` prints `""`.
- [ ] **Step 5: Commit** `git commit -m "Fleet Deck: the step-in drawer, Back and Forward, and the mouse back button"`.

---

### Task 10: Everything that reaches into the sidebar, mapped onto the deck

**Files:**
- Modify: `page/script/360-sidebar.js` (`sideReveal(p)` and `sideShow` step the drawer to the folder and select the row; `sideFollow` per Q7; the folder filter `treeFilter` / `tfList` / `tfPaint` filter cards and list deeper folder matches as rows that `deckStep` there, Q5), `page/script/400-sidebar-resize-rail-of-projects.js` (`focusProject` and `openProject` call `deckStep(top,'','reveal')`; the rail peek shows the deck stepped into the chip's project; `side.edge` resets to the default width), `page/script/410-git-changes-popover.js` (anchors: the card's change pill), `page/script/430-claude-popover.js` (`cpPlace` above the Claude dock), `page/script/610-the-black-hole-delete-round-51-a.js` and `page/script/630-the-move-and-copy-round-55-b.js` ("in sight" is this level and in view; `novaMvAnchor` falls back to the folder row of this level, the crumb's back button, or the card, per the spec's 1.8), `page/script/370-the-sidebar-as-a-file-manager.js` (`followMove` updates `DECK.top` / `DECK.sub` for a renamed or moved project or folder; a gone project returns the drawer to the deck)
- Test: `e2e/tests/fleet-deck-drawer.spec.ts` (add a describe `'Fleet Deck: reaching in'`), `e2e/tests/nova-effects.spec.ts` (the black hole and move anchors with the deck on)

**Interfaces:**
- Consumes: Task 9's `deckStep`, `deckBack`, `deckLevelPath`; Task 8's `deckCard`, `deckPing`.
- Produces: `deckReveal(path:string): Promise<boolean>` (the drawer at the path's folder with its row selected; `sideReveal` calls it while `DECK.on`).

- [ ] **Step 1: Write the tests:**
  - `Show in sidebar on a deep file steps the drawer to its folder and selects it, and brings a hidden sidebar back first`.
  - `follow: focusing a window highlights its card in the deck view; with a drawer open the drawer steps to the window's folder; not within 4 s of the user touching the sidebar` (Q7).
  - `a rail chip's peek shows the deck stepped into that project`.
  - `the folder filter filters cards, lists a deeper folder match, and a pick steps there; Esc closes it` (Q5).
  - `renaming the project whose drawer is open keeps the drawer on it; deleting it returns to the deck` (Review Focus; app).
  - `the black hole of a row in this level plays from Nova; of a row in another level plays where Nova is` (`NOVA.fxLast.from` `nova` then `here`).
  - `a Nova move into a folder of another level anchors at the crumb's back button` (demo `move_items`).
- [ ] **Step 2: Check it lists**, implement, verify in the preview (`agent-browser eval "deckReveal(DEMO_ROOT+'/nebula-app/src/routes/auth.ts')"` resolves `true` and `deckLevelPath()` ends in `routes`).
- [ ] **Step 3: Commit** `git commit -m "Fleet Deck: Show in sidebar, follow, the rail peek, the filter and Nova's effects find their rows"`.

---

### Task 11: Turn the deck on, migrate the tests, retire the tree, and the deck's docs

**Files:**
- Modify: `page/script/050-settings-fonts-and-size.js` (`SET.deck` default `true`; per Q15 the flag and the tree path go once the user has used the deck: remove the old in-place folder toggle path from `360-sidebar.js` in this task only if the user said so, else leave a note in `docs/ROADMAP.md`), `page/script/580-first-run-tour.js` (the tour's sidebar targets: the deck head's buttons, the Claude dock; coordinate), `e2e/fixtures/deck.ts` (new helper `sideOpen(page: Page, path: string): Promise<void>` = `deckReveal(path)` and wait for the row; map it in `e2e/areas.json` `files` to `["@sidebar"]`), the 34 specs that use `#tree` (replace opening folders by clicking with `sideOpen`; keep their assertions)
- Modify docs: `docs/ARCHITECTURE.md` ("The sidebar as a file manager", "Sidebar: resize, rail, peek and popovers", "Projects and changes": the deck), `docs/DECISIONS.md` (a section "The Fleet Deck sidebar (the user's mock, 2026-12-13)" with the user's answers and rulings 2, 10 and 11), `.claude/rules/architecture.md` (Sidebar section), `CHANGELOG.md`, `docs/ROADMAP.md`, `site/` copy only if it describes the tree (check `grep -ri "tree" site/`; site work is published on push, so leave it unpushed)
- Test: all specs touching `#tree` (list them with `grep -l "#tree" e2e/tests/*.ts`)

- [ ] **Step 1: Add `sideOpen`** and migrate each spec; run `npx playwright test --list` for each changed file.
- [ ] **Step 2: Flip the default** and check `node --test tools/build-site.test.mjs` (the site build's `NEEDS` list must still be found).
- [ ] **Step 3: Write the docs** listed above.
- [ ] **Step 4: Verify** in the preview with a cleared store (`localStorage.clear()`, reload): the deck shows, the tree's in-place folders do not.
- [ ] **Step 5: Commit** `git commit -m "The Fleet Deck is the sidebar; tests open folders through it"`.

---

### Task 12: The run before the rebuild, and the hand-over

- [ ] **Step 1: Tell the user first and wait for the go:** `npm run e2e:affected` (from `e2e/`). It comes out as the full suite because `page/order.txt` changed (say so). No Rust changed unless Task 9's WebView2 setting did (then add `--rust`). Workers as the config sets them (the app project's quarter of the logical processors; at most 6 in the demo project), video off. No stress.
- [ ] **Step 2: Ask** whether to run the idle measurement for Nova in the hub at rest (Q13): `npm run e2e:perf` with Nova in the hub against Nova hidden, 60 s, Helm focused. Report the numbers; above 3 points of one core, propose the still frame and wait.
- [ ] **Step 3: Run** what the user approved. Fix failures with the `systematic-debugging` approach; re-run only the failing specs (`npx playwright test tests/<file> --workers=6`), then the affected run once more if a fix touched shared code.
- [ ] **Step 4: Hand over:** the commits, what was tested, the open questions still on recommendations, and that nothing was pushed. Do not build or run the installer.
