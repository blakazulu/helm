# Nova's surface, slice 1 (the dock, the pad and time) Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Current parts: the dock [762](../../../page/script/762-nova-s-surface-the-dock-round-65-b.js), the cards [764](../../../page/script/764-nova-s-surface-the-cards.js), the `show` tool [766](../../../page/script/766-nova-s-surface-the-show-tool.js), the pad [768](../../../page/script/768-nova-s-pad-round-66-c.js) and time [769](../../../page/script/769-nova-s-time-round-66-d.js). The dock that could stand at any edge now lives in the hub ([part 763](../../../page/script/763-nova-s-surface-in-the-hub.js)). Tests: [nova-surface.spec.ts](../../../e2e/tests/nova-surface.spec.ts). All slices: [the overview](2026-12-10-nova-surface-overview.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nova's dock of chips and cards (round 65 B, final) with the `show` tool and its first two kinds, the checklist pad (round 66 C) and the timer chip with its time card (round 66 D), in the app and the demo.

**Architecture:** Five new script parts after Nova's flows (`762` dock, `764` card shell, `766` the `show` tool and the kind registry, `768` pad, `769` time) and three style parts after the key tips (`260`, `262`, `264`). Everything is page state in `localStorage` through `store`; the only Rust changes are the tool's log word, its eval answer and cases, and one rule line. The framework knows nothing about kinds: a kind is a row in `NS_KINDS` (`nsReg`), so slices 2 to 6 only add rows.

**Tech Stack:** Plain JS in the stitched page, CSS (Helm's `--k` scale, springs as CSS `linear()` from the mockup's `spring(200,24)`), Rust (`nova_live`, `nova_eval`, `nova_session::rules`), Playwright e2e (app and demo projects).

**Spec:** `docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md` (read it whole, especially "The framework", "How Nova shows a card", "Pad", "Time" and "Calls to check"). The look: `mockups/round65/b-dock.html` (+ `r64.css`, `r64.js`), `mockups/round66/c-pad-checklist.html`, `mockups/round66/d-time-chip.html`. Overview of all slices: `docs/superpowers/plans/2026-12-10-nova-surface-overview.md`.

## Global Constraints

- Work on `master`; no branch. Commit after each task with a plain message: no `Co-Authored-By`, no AI attribution. Never push.
- **E2e runs only in Task 8** (the user's rule: e2e only before a rebuild, only what changed, and the user is told first). Tasks 1 to 7 write their tests but do not run Playwright; they check with `node tools/stitch.mjs > /dev/null`, `cd e2e && npm run check:tags` and `npx playwright test --list tests/<file>` (the spec compiles), plus the page in the demo: `pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1`, serve with `python -m http.server 5517`, then `agent-browser open http://localhost:5517/_preview.html` and `agent-browser eval "<expression>"` (run `agent-browser skills get core` once first). Verify state through JS, never screenshots alone (rAF may be frozen). Rust tests may run in the task that changes Rust.
- Never stress tests. Never the Nova eval (`nova_eval::live_tool_routing`): the user runs it.
- Names: JS `ns*`, state `NS`, kinds `NS_KINDS`; CSS `.ns-*`. Never `.dk*` (the Control center's dock windows) and never `canvas-terminal-dock`.
- Storage keys (through `store.get/set` only): `canvas-terminal-nova-dock` (layout), `canvas-terminal-nova-pad`, `canvas-terminal-nova-time`. A value that is not the expected object shape is replaced by the default, never thrown on.
- Logging: `log.info('nova','surface',{what, kind, asked?, edge?, n?})`, `log.info('nova','pad',{op, n})`, `log.info('nova','time',{op, timers, reminders})`, `log.info('nova','due',{kind, late})`. `kind` is a key of `NS_KINDS` (else `'other'`). Never item text, labels, reminder text, file paths or names.
- Every key is a `KEYS` row whose handler carries `/* keys: <ids> */`; every new id gets an `HK_RUN` / `NOVA_RUN` entry, a `NOVA_SAME`, a `NOVA_BY_TOOL` or a `NOVA_SKIP` reason (`page/script/660-nova-acts-tools.js`).
- New ids: `nova.dock` (`def:'Ctrl+Shift+Comma'`, App area, `d:"Show or hide Nova's dock"`, `s:'The chips and cards Nova shows. Works from a terminal too'`), `nova.cardadd` (`k:['Enter']`, `d:"Add a line to Nova's pad or time card"`, `s:"In a Nova card's field: a to-do, a timer or reminder, or the pad's file name"`).
- Sizes in CSS are `calc(Npx*var(--k))`; card limits in JS are at the 16 px text size and scale with `SET.size/16`: `NS_MINW 250`, `NS_MAXW 680`, `NS_MINH 140`, dock width 60, gap to the board edge 6, snap distance 56.
- Motion: chip in, scale 0.2 to 1 with the spring (`spring(200,24)` as `linear()`); card open, scale 0.35 from the chip plus opacity and `blur(6px)` to 0 over 300 ms (`cubic-bezier(.23,1,.32,1)`); card fold 190 ms toward the chip to 0.6; the gold `ping` 1.5 s twice; the card's fresh ring 1.4 s; FLIP for chips and the dock. `prefers-reduced-motion`: fades only (180 ms), no ping, no pulse, no FLIP. No existing animation changes.
- Never per-output-chunk or per-scroll DOM work; repaints coalesce in one `requestAnimationFrame` (`nsPaintSoon`); a drag writes one transform per frame; the time part paints once a second only while a timer runs and `!document.hidden`.
- Text from the user, files or Nova is set with `textContent` or `esc()`, never as HTML.
- Both worlds: everything in this slice works in the demo; Windows notifications are app only (the demo shows a toast).
- User-facing text: no em or en dashes, no emojis. Exact copy is in the spec's Pad and Time sections and in the tasks below.
- A new part goes into `page/order.txt` and into `e2e/areas.json` `html.parts` in the same task that creates it, at the same position. Styles go right after `style/250-hold-ctrl-key-tips-round-39-b.css`; scripts right after `script/760-nova-s-flows-ship-scripts-media.js`. New area tag `@novasurface` ("Nova's dock and cards: chips, cards, layout, the show tool, the pad and time") in `areas`; the e2e `describe` blocks are tagged `@novasurface` plus `@app` / `@demo`.
- The catalog stays under 20,000 characters (16,456 before this slice; expect about 17,150).

## Review Focus

1. **A small board** (Helm snapped to half a 1080p screen, or the sidebar wide): the dock, the tab and every card, placed by the user or not, stay inside the board and reachable; a saved card bigger than the board is shrunk to fit, never lost off screen. Test in Task 2.
2. **Time that jumps:** a reminder whose moment passes while the PC sleeps or Helm is minimized (timers throttled) comes due once on wake or focus, never twice; one missed while Helm was closed is "Missed" without a chime when over 15 minutes late, and due with one chime when under. Test in Task 7 (with `NS.skew`).
3. **Hebrew and long text** in to-dos and timer labels: `dir="auto"`, one line with ellipsis on the chip, wrapping in the card, the 300 character cut, nothing pushes the header tools out of the card. Test in Task 5.
4. **Broken saved state:** `canvas-terminal-nova-dock`, `-pad` or `-time` holding `"[]"`, a number, an object with wrong field types or a `geo` with `NaN`: Helm starts with defaults for that key and logs `surface` `{what:'reset store'}`, nothing throws. Test in Task 1 (dock) and Tasks 5 and 7 (pad, time).
5. **Send to Claude while the target changes:** the Claude window closes, asks a question or the user types a prompt there while the paste waits: nothing is typed, the toast says why, and a row whose window closed drops its Claude line. Test in Task 5.

---

### Task 1: The dock's parts, state and placement

**Files:**
- Create: `page/style/260-nova-s-surface-round-65-b.css` (dock, chips, tray, tab, hint, snap, drop line; port `mockups/round65/b-dock.html` lines 10 to 110 and 164 with the renames `.dk`→`.ns-dock`, `.dk-c`→`.ns-chip`, `.dk-more`→`.ns-tray`, `.dk-tab`→`.ns-tab`, `.dk-hint`→`.ns-hint`, `.dk-snap`→`.ns-snap`, `.dk-drop`→`.ns-drop`, `.dk-g`/`.dk-hd`/`.dk-hide`→`.ns-grip`/`.ns-dots`/`.ns-hide`; the grip's dots `color:var(--dim)` and hover background `rgba(255,255,255,.10)`; `.ns-off{display:none}`; `.lite` fills instead of `backdrop-filter`)
- Create: `page/script/762-nova-s-surface-the-dock-round-65-b.js`
- Modify: `page/order.txt`, `e2e/areas.json` (`areas` gets `@novasurface`; parts: the style with `["@novasurface"]`, the script with `["@novasurface","@hotkeys"]`)
- Modify: `page/script/650-the-failure-scatter-round-57-b.js` (`novaInit` at 359: `nsInit()` as its last line; `novaApply` at 275: `nsApply()` at its end)
- Modify: `page/script/240-the-board.js` (`clampAll` at 79: `nsClampAll()` after `novaClampAll()`)
- Test: `e2e/tests/nova-surface.spec.ts` (create)

**Interfaces:**
- Produces:
  - `NS_KEY = 'canvas-terminal-nova-dock'`; `NS_DEF(): {edge:'right', along:null, fx:.5, fy:.5, orient:'v', hidden:false, order:[], hide:[], geo:{}, pinned:[]}`.
  - `NS: {el, cs, tray, tab, hint, snap, drop, layer, S, chips: Map<string, Chip>, seq, z, noClick, raf, dirty: Set<string>, saveT, skew: 0}` where `Chip = {kind, btn: HTMLButtonElement, card: HTMLElement|null, unseen: boolean, seq: number, px: number, py: number}`. `NS.skew` (ms) is added to the clock by `nsClock()`; only tests set it.
  - `NS_KINDS: Record<string, KindDef>`; `nsReg(kind: string, def: KindDef): void`. `KindDef = {title, icon (svg string), color (CSS colour, e.g. 'var(--yellow)'), w (default card width), live?: boolean, has?: () => boolean, label: () => string, tip: () => string, meta: () => string, body: (box: HTMLElement) => void, chip?: (btn: HTMLElement) => void, line: string, params: object (JSON schema), act: (args, ctx) => answer | Promise<answer>, nd: (args) => string, maxw?: number}`.
  - `nsClock(): number` (`Date.now() + NS.skew`); `nsK(): number` (`(SET.size||16)/16`).
  - `nsInit(): void` (reads the store, registers the window `pagehide` save, mounts nothing until a chip exists); `nsMount(): void` (builds `nav.ns-dock` with `aria-label "What Nova shows"`, `.ns-layer`, `.ns-tab`, `.ns-hint`, `.ns-snap` in `#surface`, z-index 30 to 34).
  - `nsChip(kind: string, o: {asked: boolean, by: 'nova'|'page'|'user'}): Chip` (creates or refreshes the kind's chip, puts a new kind after the live group in `S.order`, unhides it when `asked`, springs it in and pings it; unasked adds `.new`, and when the dock is hidden `.new` and a ping on the tab).
  - `nsRender(): void` (chips in `S.order`, the separator after a leading live group, the tray "N hidden" when any are hidden).
  - `nsDims(): {w, h}` (`board.clientWidth`, `board.clientHeight`); `nsIsH(): boolean`; `nsSide(): 'left'|'right'|'below'|'above'`; `nsSlot(edge, dw, dh, along): {x, y}`; `nsPlaceDock(): void` (the mockup's `edgeRange`, with the right edge starting below Nova's ball when `novaVisible()` and Nova's centre is within 1.5 ball radii of that edge: `NOVA.y + novaBall(NOVA.cur||NOVA.size) + 24`, else centred).
  - `nsPaintSoon(kind: string): void` (marks `NS.dirty`, one rAF repaints the chip's label, tip and custom chip, and the open card's meta and body).
  - `nsSave(): void` (300 ms after the last call; also on `pagehide`).
  - `nsApply(): void` (`SET.nova===false` puts `.ns-off` on the dock, tab, hint and layer; on takes it off and places the dock).
  - `nsClampAll(): void` (re-places the dock and calls `nsLayout()` once Task 2 defines it; until then only the dock).

- [ ] **Step 1: Write the failing tests** in `e2e/tests/nova-surface.spec.ts` (header comment naming the spec; `bodies` run in both projects as `nova-map.spec.ts` does; a helper `reg(page)` registers a test kind `__t` with `{title:'Test', icon:'', color:'var(--gold)', w:300, label:()=>'T', tip:()=>'Test tip', meta:()=>'m', body:b=>{b.textContent='body'}, line:'a test kind', params:{type:'object',properties:{}}, act:()=>({ok:true,said:'ok'}), nd:()=>'Test'}` and removes it after):
  - `'a chip makes the dock: right edge, inside the board, one chip with the gold dot'`: after `nsChip('__t',{asked:false,by:'nova'})`, `.ns-dock` is visible, `.ns-chip[data-kind=__t]` has class `new`, its label text is `T`, `aria-label` is `Test tip`; the dock's rect is inside `#board`'s rect and its right edge within 8 px of the board's right edge.
  - `'no chip, no dock'`: with no chips `.ns-dock` is not displayed.
  - `'Nova off hides the dock and on brings it back'`: `SET.nova=false;applySettings()` gives `.ns-dock.ns-off`; back on removes it.
  - `'the layout survives a reload'`: set `NS.S.order` with two test kinds, `nsSave()`, reload, both chips come back in that order (register again after reload).
  - `'a broken saved layout starts from the defaults'` (Review Focus 4): for each of `"[]"`, `"7"`, `{"edge":5,"geo":{"__t":{"x":"NaN"}}}` stored in `canvas-terminal-nova-dock`, reload, `NS.S.edge==='right'`, no page error, a `surface` log line with `what:'reset store'`.
- [ ] **Step 2: Check the spec compiles:** `cd e2e && npx playwright test --list tests/nova-surface.spec.ts` lists 10 tests (5 per project).
- [ ] **Step 3: Implement** the CSS part and the script part with the interfaces above; add both to `page/order.txt` and `e2e/areas.json`; add the three hook calls. `nsLoad()` validates every field by type (edge in the five words, numbers finite, arrays of strings, `geo` entries with finite `x`, `y`, `w` and `h` finite or null) and falls back per key.
- [ ] **Step 4: Verify:** `node tools/stitch.mjs > /dev/null`; `cd e2e && npm run check:tags`; in the preview `agent-browser eval "nsReg('__t',{title:'T',icon:'',color:'var(--gold)',w:300,label:()=>'T',tip:()=>'t',meta:()=>'',body:b=>{},line:'',params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>''});nsChip('__t',{asked:false,by:'nova'});document.querySelector('.ns-dock').getBoundingClientRect().width>0"` prints `true`.
- [ ] **Step 5: Commit:** `git add page/style/260-nova-s-surface-round-65-b.css page/script/762-nova-s-surface-the-dock-round-65-b.js page/order.txt e2e/areas.json page/script/650-the-failure-scatter-round-57-b.js page/script/240-the-board.js e2e/tests/nova-surface.spec.ts` then `git commit -m "Nova's surface: the dock, its saved layout and placement"`.

### Task 2: The card shell

**Files:**
- Create: `page/script/764-nova-s-surface-the-cards.js` (`["@novasurface"]`, after 762)
- Modify: `page/style/260-nova-s-surface-round-65-b.css` (cards: `r64.css` lines 107 to 131 and `b-dock.html` lines 112 to 139, renamed `.nc`→`.ns-card`, `.nc-h`/`.nc-ic`/`.nc-t`/`.nc-m`/`.nc-tools`/`.nc-bw`/`.nc-bi`/`.nc-b`→`.ns-h`/`.ns-ic`/`.ns-t`/`.ns-m`/`.ns-tools`/`.ns-bw`/`.ns-bi`/`.ns-b`, `.rz`→`.ns-rz`, `.layer`→`.ns-layer`)
- Modify: `page/order.txt`, `e2e/areas.json`
- Modify: `page/script/650-the-failure-scatter-round-57-b.js` (`novaEnded` at 182: `nsTalkEnded()`), `page/script/390-keys-app-bigger-app-smaller-app-size0-ap.js` (the end of the Esc chain: `nsEscEnd(e)`, under its existing `/* keys: ... app.escape ... */` comment), `page/script/060-keyboard-shortcuts-one-table.js` (`app.escape`'s `s` gains ", a Nova card")
- Test: `e2e/tests/nova-surface.spec.ts`

**Interfaces:**
- Consumes: Task 1's `NS`, `NS_KINDS`, `nsChip`, `nsDims`, `nsSide`, `nsSave`, `nsK`.
- Produces:
  - `nsOpen(kind: string, o?: {fresh?: boolean, focus?: boolean}): void` (builds `article.ns-card[data-kind]` with `role="region"`, `aria-label` = title and meta, header tools Pin "Pin: keep it after the talk", Fold "Back to the dock", Close "Close" (a live kind whose `has()` is true gets Fold's job and the label "Back to the dock"), eight `.ns-rz` handles, the body filled by `def.body`; opens from the chip; never takes the focus unless `o.focus`).
  - `nsFold(kind): void`; `nsClose(kind): void` (fold, then the chip shrinks away and leaves `NS.chips`; a live kind with `has()` only folds); `nsPin(kind, on?: boolean): void` (`S.pinned`).
  - `nsLayout(): void` (cards with a `S.geo` entry go exactly there, clamped and shrunk to the board; the others are packed beside the dock with the mockup's `pack()` lanes, **treating every user-placed card and Nova's ball plus caption box as obstacles**: a lane slot that intersects an obstacle moves past it, then to the next lane).
  - `nsFront(card): void` (z order among cards).
  - `nsTalkEnded(): void` (closes the chips of kinds that are not live and not pinned).
  - `nsEscEnd(e: KeyboardEvent): boolean` (end of Helm's Esc chain: true and folds the unpinned open cards when nothing else took the Esc and the target is not inside `.xterm`, an input, a textarea or `[contenteditable]`); a card's own keydown: Esc folds that card (pinned: blurs), `/* keys: app.escape */`.
  - A document `pointerdown` (capture) folds unpinned open cards when the press is outside `.ns-card`, `.ns-dock`, `.ns-tab`, `.menu` and `#nova .nova-hit`.
- [ ] **Step 1: Write the failing tests** (in both projects unless noted):
  - `'a chip click opens its card from the chip, a second click folds it'`: `.ns-card[data-kind=__t]` visible with `body` text, the chip gets `.on` and `aria-expanded="true"`; second click removes the card.
  - `'a pinned card stays open on a click outside; an unpinned one folds'`.
  - `'Close removes the chip; a live kind with content only folds'`: register `__l` with `live:true, has:()=>true`; its Close keeps the chip.
  - `'moving and resizing are kept, within 250 to 680 by at least 140'`: drag the header by (−120, 40) and the `se` handle by (+1000, +1000); `NS.S.geo.__t` has the new x, y and `w===680*nsK()` (rounded), height at most the board height minus 16; after reload the card opens there.
  - `'automatic placement flows around a card the user placed'`: place `__a` by hand in the middle of the right lane, open `__b` and `__c`: no two card rects intersect.
  - `'a small board keeps every card reachable'` (Review Focus 1): set the viewport to 900 x 600 with a saved `geo` of 680 x 900 at x 1600: the card is inside the board and its height fits.
  - `'Esc inside a card folds it; Esc in a terminal does not'` (demo: the demo terminal).
  - `'the end of a talk closes unpinned non-live chips'`: `nsTalkEnded()` leaves pinned and live chips.
- [ ] **Step 2:** `npx playwright test --list tests/nova-surface.spec.ts` lists the new tests.
- [ ] **Step 3: Implement** the part and the hooks. Drag: one helper `nsTrack(e, {th, start, move, end})` (the mockup's `track`, one rAF per move, `NS.noClick` for 120 ms after a drag); geometry saved with `nsKeepGeo(kind, patch)`.
- [ ] **Step 4: Verify:** stitch, `check:tags`, and in the preview open a test kind and evaluate `document.querySelector('.ns-card').getBoundingClientRect()` is inside `#board`'s rect.
- [ ] **Step 5: Commit:** `git commit -m "Nova's surface: cards that open from their chip, move, resize and fold"` (with the files above).

### Task 3: Dock moves, hiding, menus and the key

**Files:**
- Modify: `page/script/762-nova-s-surface-the-dock-round-65-b.js`, `page/style/260-nova-s-surface-round-65-b.css`
- Modify: `page/script/060-keyboard-shortcuts-one-table.js` (the `nova.dock` row after `nova.talk` at line 19)
- Modify: `page/script/390-keys-app-bigger-app-smaller-app-size0-ap.js` (`HK_RUN` at 21: `/* keys: nova.dock */ 'nova.dock':()=>nsDockKey(),`)
- Modify: `page/script/660-nova-acts-tools.js` (`NOVA_RARE` at 83 gets `'nova.dock'`; `NOVA_NOW` at 518 gets `'nova.dock':()=>NS.S.hidden?'The dock is hidden.':'The dock is shown.'`)
- Modify: `page/script/650-the-failure-scatter-round-57-b.js` (`novaMenu` at 323: a group with "Dock: show or hide" (hint `hkSub('nova.dock')`) and "Reset the dock layout")
- Test: `e2e/tests/nova-surface.spec.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `nsChipDrag(chip: Chip, e: PointerEvent): void` (past 5 px; the gold drop line; FLIP; writes `S.order`).
  - `nsDockDrag(e: PointerEvent): void` (past 3 px from the dots; within 56 px of an edge the snap outline shows **the slot computed with the size the dock takes on that edge**: 60 px wide on left and right, the row height on top and bottom; the drop lands in that exact slot; elsewhere `edge:'free'` with `fx`, `fy`).
  - `nsHideChip(kind)`, `nsShowChip(kind)`, `nsShowAll()`.
  - `nsSetHidden(on: boolean, from: 'grip'|'tab'|'key'|'menu'|'nova'): void` (hiding folds unpinned cards; the tab at the nearest edge; the hint once per hide for 5 s, **placed beside the tab, else above or below it, never over an open card's `.ns-h` rect, skipped when no place is free**).
  - `nsReset(): void` (`NS_DEF()` with `hidden` kept, order rebuilt: live kinds by arrival, then the rest newest first; sizes and places glide).
  - `nsDockKey(): void` (`SET.nova===false`: toast "Nova is off. Turn it on in Settings > Nova"; during the tour (`ONB`): nothing; else `nsSetHidden(!NS.S.hidden,'key')`).
  - `nsChipMenu(kind, x, y)`, `nsDockMenu(x, y)`, `nsTrayMenu()` through Helm's `openMenu(x, y, {title, noShells, groups})`: the chip menu has Open the card / Fold the card, Pin: keep it after the talk / Unpin, Hide this chip, Card back to its spot (only with a `geo` entry), Move up / Move down (Move left / Move right in a row), then Hide the dock (hint `hkSub('nova.dock')`) and Reset layout; the tray menu lists hidden chips (hint "new" or "Show") and "Show all" with two or more; the dock menu has Hide the dock and Reset layout. The menu key and Shift+F10 on a chip open its menu.
  - The grip's hide button, the tab and the hint carry `data-key="nova.dock"` and `data-tl` (key tips); the hint text: "Dock hidden. Bring it back from this tab, {k:nova.dock} or Nova's right-click menu."
- [ ] **Step 1: Write the failing tests:**
  - `'the dock key hides and shows the dock, and so does Nova'`: `Ctrl+Shift+Comma` gives `.ns-tab.on` and the dock `visibility:hidden`; again brings it back; `novaRunTool('helm_action',{id:'nova.dock'})` answers `said` "The dock is hidden.".
  - `'the snap outline is where the dock lands'`: for each edge, drag the dots there, read `.ns-snap`'s rect before the release and the dock's rect after: equal within 1 px.
  - `'the hide hint never covers a card title'`: open a card next to the dock, hide the dock: the hint's rect does not intersect `.ns-h`'s rect (or the hint is not shown).
  - `'a chip dragged along the dock lands where the line showed and stays after reload'`.
  - `'hide a chip, find it in the tray, show it again'`: tray label "1 hidden", the tray menu item "Show" brings it back.
  - `'Reset layout puts the dock, order, hidden chips and cards back'`.
  - `'Move up from the chip menu reorders without a mouse drag'`.
- [ ] **Step 2:** `--list` shows them; `npm run check:tags` passes (the `nova.dock` id is in `KEYS`, `HK_RUN` and `NOVA_RARE`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify** in the preview: `agent-browser press Control+Shift+Comma` then `agent-browser eval "NS.S.hidden"` prints `true`.
- [ ] **Step 5: Commit:** `git commit -m "Nova's surface: move the dock, hide chips and the dock, reset, and the Ctrl+Shift+, key"`.

### Task 4: The `show` tool

**Files:**
- Create: `page/script/766-nova-s-surface-the-show-tool.js` (`["@novasurface","@nova"]`, after 764)
- Modify: `page/order.txt`, `e2e/areas.json`
- Modify: `page/script/650-the-failure-scatter-round-57-b.js` (`ndWords` at 515: `case 'show'` returns `NS_KINDS[a.kind]?.nd(args)` or "Showed the <title>")
- Modify: `page/script/690-nova-sees-and-uses-helm.js` (`SEE_REGIONS` at 44: a row `{id:'cards', sel:'.ns-dock,.ns-tab,.ns-card', name: el => el.matches('.ns-card') ? 'card ' + seeQ(<title>) : "Nova's dock", short: ...}` before `window`; `SEE_WHERE` at 70: `dock`, `cards`, `card` → `'cards'`; `SEE_QUIET` at 31 gets `.ns-q`)
- Modify: `page/script/700-nova-s-moves-scroll-and-right-click-menu.js` (`SEE_SCROLLS` at 9: `{sel:'.ns-bi', name:()=>'Nova card'}`)
- Modify: `src-tauri/src/nova_live.rs` (`TOOL_NAMES` at 26: `"show"`), `src-tauri/src/nova_eval.rs` (`Answers`: `"show"` answers `{ok:true, said:"Shown."}`), `src-tauri/src/nova_session/rules.rs` (`ACT_RULES` at 8: append "When a tool shows a card, say the short version in one sentence; the card holds the rest. Never read a list aloud."), `src-tauri/tests/fixtures/nova/eval-cases.json` (cases below)
- Test: `e2e/tests/nova-surface.spec.ts`, `e2e/tests/nova-acts.spec.ts` (the catalog size comment and limit), `e2e/tests/nova-see-use.spec.ts` (its catalog comment), `e2e/tests/nova-coverage.spec.ts` (walk the dock, the chip menu and an open card)

**Interfaces:**
- Consumes: Tasks 1 to 3; `novaSchemaCheck(name, schema, args)` (`710`), `novaResult`, `novaUntrusted(text, what)`, `NOVA_UNTRUSTED_NOTE` (`760`), `novaPick`, `dialogOpen`, `ONB`.
- Produces:
  - `NS_SHOW_HEAD = "Shows Nova's cards in her dock and changes what they hold. kind picks the card; args is a JSON object of the kind's fields, as its line says (leave it out to just show the card); open:true only when the user asked to see it. details:true answers a kind's fields."`
  - `nsNowLine(): string` (`'Now: ' + weekday + ' ' + YYYY-MM-DD + ' ' + HH:MM + ' local.'`, from `nsClock()`).
  - `NOVA_TOOLS.show = {decl: all => ({name:'show', description: NS_SHOW_HEAD + ' ' + nsNowLine() + ' Kinds: ' + lines, parameters:{type:'object', properties:{kind:{type:'string', enum: <registered kinds not starting with __>}, args:{type:'string'}, open:{type:'boolean'}, details:{type:'boolean'}}, required:['kind']}}), run: (a, ctx) => nsShowTool(a, ctx)}` where `lines` is `kind + ': ' + def.line` joined by `'; '`.
  - `nsShowTool(a: {kind, args?, open?, details?}, ctx): Promise<answer>`: unknown kind → `{error:'No such card. Kinds: pad, time.', choices}`; `details` → `{ok, tool: kind, description: def.line, parameters: JSON.stringify(def.params)}`; args: `''`/missing is `{}`, else `JSON.parse` (a parse error → `{error:'show: args must be a JSON object.', parameters}`), nulls dropped, `novaSchemaCheck(kind, def.params, args)` → `{error, parameters}`; then `await def.act(args, ctx)`; an answer without `error` then shows the kind: `asked = a.open === true && !dialogOpen && !ONB` → `nsChip(kind, {asked, by:'nova'})` and `asked ? nsOpen(kind, {fresh:true}) : nothing`; the card, if open, gets `fresh`; log `surface` `{what:'shown', kind, asked}`.
- [ ] **Step 1: Write the failing tests:**
  - `'the catalog declares show with its kinds and the time'`: `novaTools(true)` has `show`; its `kind.enum` holds the registered kinds without `__` ones; the description contains `NS_SHOW_HEAD` and matches `/Now: \w+ \d{4}-\d{2}-\d{2} \d{2}:\d{2} local\./`.
  - `'details answers the kind\'s fields and runs nothing'`, `'bad args answer the field and the schema and run nothing'` (a test kind counting its runs, as `nova-map.spec.ts` does with `__mapRuns`).
  - `'open:true opens the card; without it the chip lands with the gold dot'`.
  - `'a question on screen keeps the card closed'`: with `askChoice` up, `open:true` only lands the chip.
  - `'What Nova did words show calls'`.
  - In `nova-acts.spec.ts`: the catalog stays under 20,000 (update the measured-number comment with the new size).
  - In `nova-coverage.spec.ts`: the dock, its chip menu and an open test card have no unnamed control and no unnamed scroll area.
  - Rust: `nova_live::tests::every_page_tool_is_a_log_word` passes with `show` (it scans the page parts); add to `nova_eval`'s `Answers` test a `show` case answering `{ok:true}`.
  - Eval cases (not run): `show-pad-add-en` ("add renew the TLS certificate to my list, due Friday" → `show`, `kind=pad`, `args`), `show-pad-add-he` ("תוסיפי לרשימה שלי לחדש את התעודה עד יום שישי"), `show-pad-read-en` ("what's on my to-do list?" → `show`, `kind=pad`, `open`), `show-timer-en` ("set a timer for eight minutes for the pasta" → `show`, `kind=time`, `args`), `show-timer-he` ("טיימר לשמונה דקות לפסטה"), `show-remind-en` ("remind me at two thirty to call Dana back" → `show`, `kind=time`, `args`), `show-remind-he` ("תזכירי לי בשתיים וחצי להתקשר לדנה"), `dock-hide-en` ("hide your dock" → `helm_action|helm_tool`). Hebrew turns get `say` with Latin names in Hebrew letters as the file's head explains.
- [ ] **Step 2:** `--list` for the three spec files; `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_live:: nova_eval:: nova_session::rules` fails only on the missing `show` name before the Rust edit (run it once before and once after).
- [ ] **Step 3: Implement** the part, the hooks, the Rust edits and the eval cases. Write the declaration literally as `{name:'show',description:...` in the part: `nova_live`'s test finds page tools by scanning for `name:'<x>'` followed by `description:`.
- [ ] **Step 4: Verify:** the same `cargo test` passes; stitch; `check:tags`; preview `agent-browser eval "novaTools(true).find(t=>t.name==='show').description.length"` is under 800, and `JSON.stringify(novaTools(true)).length` is under 20,000.
- [ ] **Step 5: Commit:** `git commit -m "Nova: the show tool, one tool for every card kind"`.

### Task 5: The pad (checklist)

**Files:**
- Create: `page/script/768-nova-s-pad-round-66-c.js` (`["@novasurface","@cockpit"]`, after 766), `page/style/262-nova-s-pad-round-66-c.css` (`["@novasurface"]`, after 260; port the mockup's `.ck*` and `.r66-add` rules as `.ns-pd*` and `.ns-add`, never `.ck*`, which is the cockpit's)
- Modify: `page/order.txt`, `e2e/areas.json`
- Modify: `page/script/060-keyboard-shortcuts-one-table.js` (the `nova.cardadd` row after `nova.keysave`), `page/script/660-nova-acts-tools.js` (`NOVA_BY_TOOL` at 43: `'nova.cardadd':'show'`)
- Modify: `page/script/440-agent-cockpit.js` (`ckApply` at 251: after the state is set, `if(a.st!==prev)nsAgentState(t,prev,a.st)`, a state change only)
- Test: `e2e/tests/nova-pad.spec.ts` (create)

**Interfaces:**
- Consumes: Tasks 1 to 4; `openMenu`, `novaPasteNoEnter(t, text)` (`670`), `tfLive` (`275`), `openAgent`, `CK.agentCmd()`, `novaClaudeReady(t)`, `ckName(t)`, `hkOrder()`, `CK_LABEL`, `toast`.
- Produces:
  - `PAD_KEY = 'canvas-terminal-nova-pad'`; `PAD = {items: PadItem[], file: string|null, seq}` with `PadItem = {id, t, done, due: string|null, nova, at, sent: {wid, p0, st}|null}`; `PAD_MAX = 200`, `PAD_TEXT = 300`.
  - `padLoad(): void`, `padSave(): void`, `padLeft(): number`, `padDueWord(due: string): {text, cls: 'od'|'today'|''}` ("Today 17:00", "Tomorrow", "Friday", a date "12 Dec"; past: "Yesterday" or the date, class `od`).
  - `padFind(ref: string): {item}|{error, choices?}` (a number in the card's order, else `novaPick` over the texts; two close answer `choices`).
  - `padAct(args, ctx): answer` (the kind's `act`): `add` (list, each cut to `PAD_TEXT`, `due` applied, `nova:true`), `item` + `set` (`done`, `open`, `remove`, `due` with `due`), `clear_done`, none (a read). Answers exactly: add one: "Added." plus " Due <day>." when dated plus " N left."; add several: "Added N."; done: "Marked done. N left."; open: "Back on the list."; remove: "Removed."; due: "Due <day>."; clear_done: "Cleared N done."; a read: "N left." plus ", N overdue" plus ", N due today", and `plan` = `novaUntrusted` of up to 5 open lines (`"1. text (due 12 Dec)"`), `said` ending with `NOVA_UNTRUSTED_NOTE`; empty: "The list is empty.". `due` must be `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM` (else `{error:'pad: due must be a date like 2026-12-12.'}`).
  - `params`: `{type:'object', properties:{add:{type:'array', items:{type:'string'}}, due:{type:'string'}, item:{type:'string'}, set:{type:'string', enum:['done','open','remove','due']}, clear_done:{type:'boolean'}}}`; `line`: "the to-do list. args: add (list), due (YYYY-MM-DD), item (number or words) with set (done, open, remove, due), clear_done".
  - The card body per the spec (ring, summary, rows, "Send to Claude", add field with `aria-label "Add a to-do"`, `data-key="nova.cardadd"`); the body is `.ns-q`; rows `dir="auto"`; checkbox `aria-label "Tick to-do N"`; due button `aria-label "Due date of to-do N"`.
  - `padSend(id, at: HTMLElement): void` (the menu: head "Send to Claude", the live Claude windows front first with `CK_LABEL` state and "window n", then "New Claude window in <sidebar folder>"); `padSendTo(item, w): Promise<void>` (`novaPasteNoEnter(w, item.t)`; ok: `item.sent = {wid: w.wid, p0: w.ckPrompts||0, st:'input'}`, toast "Pasted into Claude in <name>. Not sent: press Enter there."; else the toast with its reason and nothing kept). A new window waits as `tfOpenSend` does (`novaClaudeReady`, 30 s).
  - `nsAgentState(t, prev: string, st: string): void` (for every pad item sent to `t`: `ckPrompts > p0` and `st==='working'` → `'working'`; `'working'` then `done` or `idle` → `'done'`; `ended` or the window gone → `sent = null`; then `nsPaintSoon('pad')`). Row lines: "In Claude's input in <name>", "Claude in <name>, working", "Claude finished, check it".
- [ ] **Step 1: Write the failing tests** (`e2e/tests/nova-pad.spec.ts`, both projects unless noted):
  - `'show pad adds, ticks, dates and removes by voice'`: `novaRunTool('show',{kind:'pad',args:JSON.stringify({add:['Renew the API keys'],due:'<tomorrow>'})})` answers "Added. Due Tomorrow. 1 left." (the day word as `padDueWord` gives it); `{item:'api keys',set:'done'}` answers "Marked done. 0 left."; the card is not opened (no `open`); `canvas-terminal-nova-pad` holds the item.
  - `'a read answers counts and wraps the lines as untrusted'`: `plan` starts with `<untrusted what="pad">` and `said` contains `NOVA_UNTRUSTED_NOTE`; never more than 5 lines.
  - `'two close matches answer choices'`.
  - `'the card: ring, summary, add with Enter, the due cycle'`: typing "Order coffee beans" + Enter adds a row (focus stays in the field); the due button cycles No date, Today 17:00, Tomorrow, Friday, No date.
  - `'Hebrew and long text stay inside the card'` (Review Focus 3): a 400 character Hebrew to-do is kept at 300 characters, its row has `dir="auto"`, the header's tools stay inside the card's rect.
  - `'Send to Claude pastes without Enter and follows the window'` (demo: the demo's Claude; app: the fake agent): the input shows the text, no Enter was sent, the row reads "In Claude's input in <name>"; after a prompt and working state "Claude in <name>, working".
  - `'Send to Claude refuses when Claude asks or the window closed'` (Review Focus 5): with a question up nothing is typed and the toast says "is asking you something"; closing the window drops the row's Claude line.
  - `'a broken saved pad starts empty'` (Review Focus 4).
  - `nova.cardadd` is in `KEYS` and `NOVA_BY_TOOL` (the generic `nova-acts.spec.ts` and `settings-sheet.spec.ts` checks cover it).
- [ ] **Step 2:** `--list`; `check:tags`.
- [ ] **Step 3: Implement** (register with `nsReg('pad', {...})`: title "To-dos", yellow, `w:350`, label `N left`, tip "To-dos, N left", meta "N left").
- [ ] **Step 4: Verify** in the preview: `agent-browser eval "novaRunTool('show',{kind:'pad',open:true,args:JSON.stringify({add:['a','b']})}).then(r=>r.said+'|'+document.querySelectorAll('.ns-card[data-kind=pad] li').length)"` prints `Added 2.|2`.
- [ ] **Step 5: Commit:** `git commit -m "Nova's pad: the checklist card, by voice and by hand, with Send to Claude"`.

### Task 6: The pad in a file

**Files:**
- Modify: `page/script/768-nova-s-pad-round-66-c.js`
- Test: `e2e/tests/nova-pad.spec.ts`

**Interfaces:**
- Consumes: Task 5; `FS.load(path)`, `FS.write(path, text)`, `FS.list`, `within(root, path)` (`370`), `spRoot()`, `novaJoin` (a relative name onto the sidebar folder, as Nova's file tools do).
- Produces:
  - `padLink(path: string|null): Promise<{ok}|{error}>` (null unlinks: "Keep in Helm"). The chip menu gains "Keep in a file..." which turns the card's footer into one inline field (`aria-label "File for the to-dos"`, placeholder "TODO.md", relative to the sidebar folder, Enter links through `nova.cardadd`, Esc goes back); `.md` is added when there is no extension; an existing file is read first and its lines kept; a missing one is created on the first change. While linked the menu has "Keep in Helm" and the card's meta ends with " · <file name>". No new dialog.
  - `padParse(text: string): {items, other: string[]}` (lines `- [ ] text`, `- [x] text`, an optional ` (due YYYY-MM-DD)` or ` (due YYYY-MM-DDTHH:MM)` at the end; every other line kept in place in `other` with its position) and `padFormat(items, other): string` (the same layout back; a round trip of an untouched file gives the same bytes, line endings kept).
  - While linked: `padRead()` before the card opens and before every change (a read error shows "Could not read <name>. Nothing was changed." on the card and refuses the change), `padWrite()` after it; `canvas-terminal-nova-pad` keeps only `{file}`.
- [ ] **Step 1: Write the failing tests:** `'a linked file round-trips its other lines byte for byte'` (headings, blank lines, CRLF); `'a change writes the checklist line, a read error changes nothing'`; `'Keep in Helm unlinks and keeps the items'`; `'a path outside the sidebar folder is refused'`.
- [ ] **Step 2:** `--list`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify** in the demo preview: link `~/Code/nebula-app/TODO.md`, add one item, `FS.load` shows `- [ ] ...`.
- [ ] **Step 5: Commit:** `git commit -m "Nova's pad: keep it in a Markdown file you choose"`.

### Task 7: Time: the timer chip and the time card

**Files:**
- Create: `page/script/769-nova-s-time-round-66-d.js` (`["@novasurface"]`, after 768), `page/style/264-nova-s-time-round-66-d.css` (`["@novasurface"]`, after 262; the mockup's `.dt*`, `.dx-n`, ring rules as `.ns-tm*`)
- Modify: `page/order.txt`, `e2e/areas.json`
- Modify: `page/script/050-settings-fonts-and-size.js` (`SET_DEFAULT` at 16: `novaChime:true`), `page/script/650-the-failure-scatter-round-57-b.js` (`novaMenu`'s checks: "Chime for timers and reminders" toggling `SET.novaChime`, saved as the captions item does)
- Test: `e2e/tests/nova-time.spec.ts` (create)

**Interfaces:**
- Consumes: Tasks 1 to 4; `desktop.helm.notify(kind, title, body, onClick)` (app), `toast`.
- Produces:
  - `TIME_KEY = 'canvas-terminal-nova-time'`; `TIME = {timers: Timer[], rem: Reminder[], seq}`, `Timer = {id, label, total (s), end: number|null (ms), left (s), up: boolean, nova}`, `Reminder = {id, text, at (ms), st: 'later'|'due'|'done'|'missed', nova}`; `TIME_MAX_T = 20`, `TIME_MAX_R = 100`, `TIME_FRESH = 15*60e3`, `TIME_SNOOZE = 10`.
  - `timeLoad(): void` (validates; then `timeCatchUp(true)`), `timeSave(): void`.
  - `timeLead(): Timer|null` (soonest running, else soonest paused); `timeLeft(t): number` (s, from `nsClock()`).
  - `timeArm(): void` (one `setTimeout` to the soonest end or reminder moment, capped at 2^31-1 ms, re-armed on change, `visibilitychange` and `focus`); `timeCatchUp(atStart: boolean): void` (marks everything due by now: a timer `up`, a reminder `due`; at start a reminder or timer more than `TIME_FRESH` late becomes `missed` with no chime); `timeDue(kind: 'timer'|'reminder', item): void` (once per item: the chip's `.due` and ping, the card's fresh ring, `nsChime()` when `SET.novaChime!==false`, and when `document.hidden || !document.hasFocus()` a Windows notification in the app: kind `'reminder'` or `'timer'`, title "Reminder" or "Time is up", body the text or label, a click opens the time card; the demo toasts "Reminder: <text>"; log `due` `{kind, late}`).
  - `nsChime(): void` (Web Audio, sine 880 Hz then 1,318.5 Hz at +0.13 s, peak gain 0.06 after a 12 ms attack, exponential decay over 1.1 s, stopped at 1.2 s; one shared `AudioContext` made on first use; fails silently).
  - `timePaint(): void` (the 1 s paint: only while a timer runs and `!document.hidden`, the chip ring, mm:ss and the open card's rows).
  - `timeParse(text: string): {timer:{minutes, label}}|{remind:{at, text}}` (the mockup's rules: `N min|mins|minute|minutes label` is a timer, `HH:MM text` is a reminder today or tomorrow when past, anything else a 5 minute timer named by the text).
  - `timeAct(args, ctx): answer`: a timer (`minutes` 0.1 to 1,440, `label` default "Timer"): "<N> minutes, <label>. Ends HH:MM." (one minute: "One minute"); a reminder (`remind` with `at` 'YYYY-MM-DDTHH:MM' or `in_minutes` 1 to 43,200): "I will remind you at HH:MM today." / "tomorrow" / "on <weekday> <day> <month>"; a past `at` → `{error:'time: that time has passed.'}`; `item` + `set` (`pause`, `resume`, `add_minute`, `cancel`, `done`, `snooze` with optional `minutes`): "Paused.", "Going again.", "One more minute.", "Cancelled.", "Done.", "Snoozed to HH:MM."; a read: "N running, N due." with up to 5 rows in an untrusted `plan` ("Tea, 03:12 left", "Call Dana at 14:30").
  - `params`: `{type:'object', properties:{minutes:{type:'number', minimum:0.1, maximum:1440}, label:{type:'string'}, remind:{type:'string'}, at:{type:'string'}, in_minutes:{type:'number', minimum:1, maximum:43200}, item:{type:'string'}, set:{type:'string', enum:['pause','resume','add_minute','cancel','done','snooze']}}}`; `line`: "timers and reminders. args: minutes with label (a timer), remind with at (YYYY-MM-DDTHH:MM) or in_minutes (a reminder), item (number or words) with set (pause, resume, add_minute, cancel, done, snooze)".
  - The kind: `nsReg('time', {title:'Time', live:true, has: () => open timers or reminders exist, color:'var(--orange)', w:356, chip: the ring + mm:ss + badge + paused, label: mm:ss of the lead or "Time", tip: "<label>, mm:ss left. N more" or "Timers and reminders", meta: "N running, N due" or "Nothing running", ...})`. The card body and copy as the spec's Time section; `.ns-q` on the body.
- [ ] **Step 1: Write the failing tests** (`e2e/tests/nova-time.spec.ts`; tests move the clock with `NS.skew` and call `timeCatchUp(false)` / `timeArm()` instead of waiting):
  - `'a timer by voice: the chip is the timer'`: `show time {minutes:8,label:'pasta'}` answers "8 minutes, pasta. Ends HH:MM." (HH:MM from `nsClock()`), the chip shows `08:00` or `07:59` in mono and a ring; pause makes the label dim.
  - `'a reminder by voice says the absolute time back'`, `'a past time is refused'`.
  - `'due: the dot, the chime, one notification, once'`: skew past the end, `timeCatchUp(false)` twice: one `due` log line, `nsChime` called once (spy), the chip has `.dot.due`; in the app one `agent_notify` call with kind `reminder` (sandbox mode answers false); in the demo a toast.
  - `'missed while closed'` (Review Focus 2): store a reminder 20 minutes in the past, reload: `st==='missed'`, no chime, the row reads "Missed, HH:MM"; one 5 minutes in the past: due with one chime.
  - `'Snooze 10 min and Done on a due reminder'`, `'+1, pause and remove on a timer'`, `'the add field parses "10 min tea" and "14:00 call Dana"'` (Enter, `nova.cardadd`).
  - `'the time card cannot be closed while it holds something'`.
  - `'the chime item in Nova\'s menu turns the chime off'`.
  - `'a broken saved time starts empty'` (Review Focus 4).
- [ ] **Step 2:** `--list`; `check:tags`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify** in the preview: `agent-browser eval "novaRunTool('show',{kind:'time',args:JSON.stringify({minutes:1,label:'tea'})}).then(r=>r.said)"` then after `NS.skew=61000;timeCatchUp(false)` the chip has `.due`.
- [ ] **Step 5: Commit:** `git commit -m "Nova's time: the timer chip and the card of timers and reminders"`.

### Task 8: The demo, the docs and the run before the rebuild

**Files:**
- Modify: `page/script/600-nova-on-the-board-round-34-c.js` (`NOVA_DEMO` at 33: after the English switch, a step `{s:'listening',d:2.4,w:'You',c:'Add renew the TLS certificate to my list, due Friday.'}`, `{s:'working',d:1.2,c:'',tool:{name:'show',args:{kind:'pad',args:'{"add":["Renew the TLS certificate"],"due":"<the coming Friday>"}'},run:true}}`, `{s:'speaking',d:2.2,w:'Nova',c:'Added, due Friday.'}`, then a timer step for "Timer, ten minutes for tea." the same way; `novaTick` at 421: a step with `run:true` calls `novaRunTool(s.tool.name, s.tool.args)` (the due date computed when the step runs))
- Modify: `docs/ARCHITECTURE.md` (a new section "Nova's surface (round 65 B)" after "What Nova did": the parts, `NS`, `NS_KINDS` and `nsReg`, placement, layout store, the `show` tool, pad and time, the hooks into `novaInit`, `novaApply`, `novaEnded`, `clampAll`, `ckApply`, the Esc chain; the storage keys table gets the three keys; the shim table nothing), `.claude/rules/architecture.md` (one line: a Nova card is a `NS_KINDS` row through `nsReg`; never a new panel), `CHANGELOG.md` (`## [Unreleased]`: "Added: Nova's dock: Nova shows to-dos, timers and reminders as chips that open into cards you can move, resize, pin, reorder and hide; Ctrl+Shift+, shows or hides the dock." and "Added: Nova's to-do pad and timers by voice or by hand, with Send to Claude per to-do and an optional Markdown file."), `docs/ROADMAP.md` (Batch 6 "Notes and to-dos by voice" built; "Reminders and timers" shown, spoken in slice 3)
- Test: `e2e/tests/nova.spec.ts` (the demo's scripted talk now ends with a pad chip and a time chip)

- [ ] **Step 1:** Write the demo test: after the scripted talk, `.ns-chip[data-kind=pad]` and `.ns-chip[data-kind=time]` exist and What Nova did lists "Pad: added 1" and "Time: timer 10 min".
- [ ] **Step 2:** Implement the demo steps and the docs.
- [ ] **Step 3:** Stitch, `check:tags`, `npx playwright test --list` for every changed spec file.
- [ ] **Step 4: Tell the user** what will run and why before running it: "`npm run e2e:affected` for this slice (the areas it prints, likely @novasurface, @nova, @hotkeys, @cockpit, @settings and @smoke, in both projects), and `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_live:: nova_eval:: nova_session::`." If `e2e:affected` comes out as the full suite, say so and why. Then run them (Playwright at most 6 workers, video off).
- [ ] **Step 5:** Fix what fails (each fix in the task's own file, then rerun only the failed spec files); then commit: `git commit -m "Nova's surface: the demo's talk adds a to-do and a timer; docs"`.
- [ ] **Step 6:** Hand over: the catalog size now, the eval cases added (for the user to run `nova_eval::live_tool_routing`), and that the installer can be built (never run it for the user).

---

## Self-review notes

- Spec coverage: framework (Tasks 1 to 3), open items of round 65 (auto placement around user cards: Task 2; snap equals landing and stronger grip: Tasks 1 and 3; hint never over a title: Task 3), the key (Task 3), `show` and its privacy and words (Task 4), coverage and accessibility (Task 4, menus and keyboard reorder in Task 3), pad incl. file and Send to Claude (Tasks 5 and 6), time incl. restart, chime and notifications (Task 7), demo and docs (Task 8). Speaking reminders is slice 3 by design.
- Names used across tasks: `nsReg`, `nsChip`, `nsOpen`, `nsFold`, `nsClose`, `nsPin`, `nsLayout`, `nsSetHidden`, `nsReset`, `nsDockKey`, `nsTalkEnded`, `nsEscEnd`, `nsApply`, `nsClampAll`, `nsPaintSoon`, `nsClock`, `nsChime`, `nsAgentState`, `nsShowTool`, `padAct`, `timeAct`.
