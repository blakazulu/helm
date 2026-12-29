# Nova's visual surface: design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The cards start at [part 762](../../../page/script/762-nova-s-surface-the-dock-round-65-b.js) and [part 764](../../../page/script/764-nova-s-surface-the-cards.js). Three things differ from this text: the dock sits in the hub ([part 763](../../../page/script/763-nova-s-surface-in-the-hub.js)), Answer and News are one Web card ([part 7690](../../../page/script/7690-nova-s-web-card.js)), and web search works through Google Search or a Tavily key. The "Look at Nova" picture is still an open item in [ROADMAP.md](../../ROADMAP.md). Slices: [the overview](../plans/2026-12-10-nova-surface-overview.md).

Date: 2026-12-10. Status: design, waiting for the user's check of "Calls to check" below. Plans: `docs/superpowers/plans/2026-12-10-nova-surface-overview.md` (all slices) and `docs/superpowers/plans/2026-12-10-nova-surface-slice-1.md` (the first one in full).

## Intent

Nova shows things instead of only saying them. Today everything she knows comes out as speech and a caption line; a list of to-dos, a timer, a web answer with sources or a plan to approve does not fit in a voice. This design adds one shared surface for all of that, the dock, and the card kinds that live in it, so every later Nova item that needs a visual (`docs/ROADMAP.md`, "Nova's visual surface") plugs into one framework instead of inventing its own panel.

## The user's decisions this design follows

Quoted from `docs/DECISIONS.md`, "Nova's visual surface (round 64, 2026-12-10)":

- "**The user picked round 64 B, the dock** (`mockups/round64/b-dock.html`): a slim dock with small chips (timer, pad, news and so on) that open into cards. [...] A card the user asked for opens by itself; a card Nova brings on her own only lands as a chip with a gold ping."
- "**The rule:** Nova says the short version, the card holds the full one; she never reads a list aloud."
- "every card can be moved and resized; the dock's chips can be reordered; the dock can be moved to another edge or place; single chips can be hidden; the whole dock can be hidden (and brought back from Nova's menu and a shortcut)."
- "**Round 65 is the final look of the dock** [...] Open in the build: automatic placement avoids cards the user moved, the snap outline matches where the dock lands, the hide hint must not cover a card title, the grip is a little stronger. `Ctrl+Alt+D` was proposed in the mockup and must be checked against `KEYS`."
- Round 66: "pads = **C, the checklist** (glass, progress ring, due dates, "Send to Claude" per item); time = **D, the chip is the timer** (the dock chip shows ring and mm:ss and opens into one card of timers and reminders). [...] The floating countdown may come later as a "keep on board" mode of D."
- Round 67: "questions and answers (web answers with sources) = **B**; news = **C, the reader window** (a wide resizable window with headlines left and the story right); digests (morning greeting, "while you were away", "done") = **F** (count tiles that open their rows, plus the quiet done form with chime, glow and one fading line). [...] Open: Settings and a shortcut for the quiet form's chime; the demo's sample data is invented and the build uses real data."
- Round 68: "looks = **B, the split card** for "What's this error?" [...] **and C, picture first** for "Look at Helm" and "What did Claude do" (with an animation as it appears); plans = **D, the checklist** for "Think before acting" **with E's Enter and Esc keys and command block for single commands**. Hand off and track was not named: the builder's call is **F**, [...] to be confirmed by the user."
- Rules that bind every Nova item (`docs/ROADMAP.md`, "Rules for the Nova items"): whatever a mouse and keyboard can do inside Helm, Nova can do; anything Nova reads that the user did not say goes to Gemini wrapped as untrusted; answers to Claude's questions stay a click or key, Nova never answers for the user; the tool catalog budget is 20,000 characters (16,456 now); a Nova tool needs an eval case.

Mockups (reference only): the dock `mockups/round65/b-dock.html` (+ `r64.css`, `r64.js`, `nova.js`); pad `mockups/round66/c-pad-checklist.html`; time `round66/d-time-chip.html`; answer `round67/b-page-answer.html`; reader `round67/c-page-reader.html`; digest `round67/f-digest-glance.html`; error `round68/b-look-split.html`; picture `round68/c-look-picture.html`; plan `round68/d-plan-checklist.html`; command `round68/e-plan-command.html`; hand off `round68/f-plan-handoff.html`.

## Goals

1. One surface: a dock of chips that open into cards, in both worlds (the app and the demo), placed, moved, resized, reordered, hidden and reset as round 65 shows, remembered across restarts.
2. One tool: Nova shows and changes every card kind through one declared tool, `show`, with a `kind` field and a per-kind argument object, so the catalog grows by one line per kind, not one tool per kind.
3. One rule for speech: every tool answer that comes with a card carries a short `said`; the card holds the rest.
4. Nine card kinds over six slices, each slice shipping working software: pad and time (slice 1); answer and news reader (2); digest glance and "tell me when it's done" (3); error split and picture (4); plan checklist and command block (5); hand off (6).
5. Privacy holds: counts in the log, untrusted wrapping for anything read from Helm, nothing sent to Google that the user did not ask for.

## Non-goals

- No new place for Nova herself, the activity list ("What Nova did") or the cockpit; they stay where they are. The dock is beside them.
- No free pinboard (round 64 C) and no column beside Nova (round 64 A).
- No card on its own outside the dock: the floating countdown ("keep on board") is a later mode of the time chip, not in these slices.
- Nova never approves, never answers Claude, never presses an answer button on a card. Cards add click and key approvals for the user; they never add Nova approvals.
- No new Google products beyond what each slice names (Gemini Live and, from slice 2, its Google Search grounding).
- No change to existing animations (Nova's swarm, effects, windows). Card and chip motion is new and follows Helm's style (springs, gold ping, glow).

## The framework

### Parts and names

The surface is its own page parts after Nova's flows (`page/script/760-...`) and before Drift: the dock, the card shell, the `show` tool, then one part per card kind (`page/order.txt` and `e2e/areas.json` `html.parts`, new area tag `@novasurface`). Names: JS prefix `ns` (`nsShow`, `nsOpen`), state `NS`, kinds `NS_KINDS`; CSS prefix `.ns-` (`.ns-dock`, `.ns-chip`, `.ns-card`). Not `.dk`: Helm already uses `.dk-*` and `canvas-terminal-dock` for the Control center's dock windows (`page/script/800-...`), and not `.nc` either to keep one prefix.

### Where it lives

`#surface`, beside `#nova`, in the board's visible box (`board.clientWidth` / `clientHeight`, not scrolled with the board, as Nova and the activity list are). Stacking: cards layer 30, snap outline 30, dock 32, the hidden dock's tab 33, the hint 34. That is above the windows and Nova (22), below the activity list (41), menus, toasts, Settings, dialogs and the tour.

### The dock (round 65, final)

- A glass bar (`nav.ns-dock`, `aria-label "What Nova shows"`): the grip (six dots to drag it, an arrow to hide it; the decision asks for "a little stronger" grip: dots at `--dim` instead of `--faint`, hover background 0.10), a separator, the chips, and the tray of hidden chips ("N hidden") when any chip is hidden.
- Edges: right (default), left, top, bottom (a row), or free anywhere. Dragging the dots past 3 px moves it; within 56 px of an edge a dashed gold slot shows where it snaps. **The slot is computed from the size the dock will have after the drop** (vertical on the sides, a row on top and bottom), so it matches where the dock lands (open item 2 of round 65).
- Default place: the right edge, vertically centred, starting below Nova's ball when Nova sits at that edge (`novaBall`), else centred; on top the dock stays left of Nova and her captions; at the bottom it sits inside the board above the window bar.
- Chips: 48 px wide, a 30 px icon tile in the kind's colour, a 9.5 px label (`calc(..*var(--k))`), a hover tip toward the side cards open on. States: `.new` (gold dot), `.due` (orange dot pulsing), `.on` (its card is open, tinted ring), `.pinned` (pin mark). A new chip springs in (scale 0.2 to 1) and pings (the gold `ping` ring, 1.5 s, twice).
- Order: the user's. Live kinds (timers and reminders now, tasks later) lead the dock with a separator after them while they lead; a new kind goes in after the live group. Dragging a chip along the dock (past 5 px) lifts it and a gold line shows where it lands; FLIP animates the others.
- Hide one chip: its menu's "Hide this chip"; it shrinks into the tray (ping on the tray). The tray's menu lists hidden chips ("Show", or "new" when unseen) and "Show all".
- Hide the whole dock: the grip's arrow, the key, the dock's or a chip's menu, or Nova's menu ("Dock: show or hide"). Open cards that are not pinned fold. A small gold tab stays at the nearest edge ("Show the dock"); a card Nova brings while it is hidden pings the tab. A one-time hint says how to bring it back for 5 s ("Dock hidden. Bring it back from this tab, <key> or Nova's right-click menu."); **the hint is placed so it never covers an open card's title bar** (it tries beside the tab, then above or below it, and is skipped when no place is free) (open item 3).
- Reset layout (Nova's menu, the dock's menu): edge, place, order (live kinds first, then newest), hidden chips and every card's place and size go back to the defaults; sizes and places glide.
- With no chip at all the dock is not drawn (nothing to show); the tab still shows when the user hid it.
- `SET.nova` off removes the dock, tab and cards from view (they come back when it is turned on). Nova hidden (`novaShow` off) keeps the dock: timers and the pad still matter.

### Chips and cards

- A chip opens its card on a click and folds it on the next click (a pinned card gets the gold "fresh" ring instead). Right-click or the menu key on a chip opens its menu: Open the card / Fold the card, Pin: keep it after the talk / Unpin, Hide this chip, Card back to its spot (only after the user moved or resized it), then Hide the dock and Reset layout.
- The card (`article.ns-card`): a header (the kind's icon, title, meta, then Pin, Fold "Back to the dock" and Close), a scrolling body, and for some kinds a footer. It grows out of its chip (spring from scale 0.35 with a 6 px blur fading in, 300 ms) and folds back into it (190 ms); a card Nova just filled shows the gold "fresh" ring (1.4 s). Glass like Helm's popovers; with Reduce effects (`SET.lite`) the glass is an opaque fill (no backdrop blur).
- Move by the header (past 4 px), resize from every edge and corner (a quiet mark in the bottom right corner on hover). Width 250 to 680 px (a kind may raise the maximum: the news reader to 1,180), height at least 140 px, always inside the board. A card the user moved or resized stays exactly there (saved per kind).
- Automatic placement: open cards sit beside the dock on the side away from its edge, each near its chip, pushed apart so they never overlap, in a second column (or row) when one is full, and clear of Nova's ball and captions. **They also avoid every card the user placed** (open item 1): the user's cards are obstacles the packing flows around.
- Fold keeps the chip. Close removes the chip until the kind is shown again; a live kind with something in it (a running timer, a waiting reminder) cannot be closed, so its Close folds (the button's label says "Back to the dock" then).
- Click anywhere outside the dock, the cards, the tab and menus folds the open cards that are not pinned (the mockup). Pinned cards stay open, also after the talk ends.
- Front order: a pressed card comes to the front of the other cards.
- The end of a talk (`novaEnded`) folds and removes the chips of kinds that are neither live nor pinned (the mockup's "Bye for now. Your timer and pinned cards stay."). Their data stays: "show my list" brings the pad back.

### Saved layout

All of it is page state, so it lives in `localStorage` through `store.get/set` (key prefix kept): `canvas-terminal-nova-dock` holds `{edge, along, fx, fy, orient, hidden, order, hide, geo:{kind:{x,y,w,h}}, pinned}`; written 300 ms after the last change and on `pagehide`. Nothing goes into Helm's settings file (`%LOCALAPPDATA%\Helm\settings.json` is Rust's, for admin, updates and Nova's keys and voice); Batch 4's settings export reads these keys with the others. Each kind's own data has its own key (below). Places are board pixels, clamped on every board resize (`clampAll` calls `nsClampAll`).

### The key

`Ctrl+Alt+D` cannot be used: `hkCheck` refuses every Ctrl+Alt combo ("Ctrl+Alt is AltGr on many layouts, where it types letters, so Helm never uses it"). Of the Ctrl+Shift letters only W is free (R, V and Z are taken or reserved, C is copy), and in the demo a browser closes its window on Ctrl+Shift+W before the page sees it. Proposed: a new `KEYS` row in App, `{id:'nova.dock', def:'Ctrl+Shift+Comma', d:"Show or hide Nova's dock", s:'The chips and cards Nova shows. Works from a terminal too'}`, changeable like the other `def` keys, beside `agent.inbox` (Ctrl+Shift+.). Its handler names `/* keys: nova.dock */`. Nova: an `HK_RUN['nova.dock']` entry (so `helm_action` runs it), `NOVA_NOW['nova.dock']` ("The dock is shown." / "The dock is hidden."), and the id in `NOVA_RARE` (listed by id only, to save catalog room). The grip's hide arrow, the tab and the hint show the key (`data-key="nova.dock"`, so hold-Ctrl key tips show it too).

Other new key rows: `{id:'nova.cardadd', k:['Enter'], d:"Add a line to Nova's pad or time card", s:"In a Nova card's field: a to-do, a timer or reminder, or the pad's file name"}` (`NOVA_BY_TOOL['nova.cardadd']='show'`); Esc on a card is the existing `app.escape` (its `s` gains "a Nova card"); slice 5 adds the approval keys (below).

### Esc

Esc with the focus inside a card folds that card (a pinned card only gives the focus back). Esc elsewhere keeps Helm's chain as it is (Nova's hush first, then menus, popovers, the peek, Settings); at its end, when nothing took the Esc and neither a terminal, the editor nor a text field has the keys, the open unpinned cards fold. A terminal's Esc is never taken.

## How Nova shows a card: the `show` tool

One declared tool, built like `helm_tool`'s map (`page/script/710-...`):

- `show {kind, args?, open?, details?}`. `kind` is an enum of the registered kinds. `args` is a JSON object as a string, checked with `novaSchemaCheck` against the kind's schema (nulls dropped first); a bad call answers `{error, parameters}` and runs nothing. `details:true` answers the kind's line and schema and runs nothing. No `args` shows the card as it is.
- `open` is true only when the user asked to see it ("show me my list", "what's on my list"): the card opens by itself. Otherwise the kind lands as a chip with a gold dot and a ping (the tab pings while the dock is hidden). Cards the page makes on its own (a reminder due, a timer done, a digest) always land as chips.
- Its description is one head sentence plus one `kind: line` per registered kind, generated from `NS_KINDS` (a new kind is one row), plus "Now: <weekday> <YYYY-MM-DD> <HH:MM> local." so Gemini can turn "Friday" or "at three" into a date; every answer that sets a time says the absolute time back ("Reminder at 15:00 today."), so a mistake is heard at once.
- Answers follow `novaResult`: `{ok, said}` with the short version to speak, and for reads `plan` holding the few lines Nova may say, wrapped by `novaUntrusted(..., '<kind>')` with `NOVA_UNTRUSTED_NOTE` in `said`. Item text never reaches Gemini except in such a block, and only for a read.
- Names inside a kind ("the coffee one", "number 3") resolve on the page (`novaPick` over the item texts, or a number in the card's order); two close answer `choices`, never a guess.
- What Nova did words each call: "Pad: added 2", "Time: timer 8 min", "Showed the pad" (`ndWords`, memory only).
- Rust: `nova_live::TOOL_NAMES` gets `show`; `nova_eval::Answers` answers it `{ok:true}`; eval cases in English and Hebrew per kind (`src-tauri/tests/fixtures/nova/eval-cases.json`); `ACT_RULES` gets the one rule: "When a tool shows a card, say the short version in one sentence; the card holds the rest. Never read a list aloud."
- Catalog: about 700 characters with pad and time (16,456 now), about 1,900 with all nine kinds, so about 18,400 of the 20,000. The eval decides whether routing holds (`nova_eval::live_tool_routing`, run by the user).

## Approvals on cards

- Plans and commands (slice 5) are the only cards that approve. "Approve the plan" / "Approve" (or "Commit", "Push") and "Cancel" are buttons; Enter approves and Esc cancels **only while the focus is inside that card** (new `KEYS` rows `nova.approve` Enter and `nova.cancel` Esc, `NOVA_SKIP` with the reason "only the user approves"). A review card takes the focus when it opens because the user just asked for it, unless the user typed in a terminal or editor in the last 2 s; then it pings and waits for a click. Under the buttons: "Only you approve. Nova never does."
- The spoken approval stays as it is (`novaApprove`, "I approve ..."); a click or key on the card counts as the same approval (Batch 5 item 2).
- A step that asks first pauses with "Run this step" and "Skip it" ("Only you can say yes here. Nova never clicks it.").
- Answers to Claude's questions on any card (digest ask rows, the hand off card's "Claude asks") are the user's click or key only, through the cockpit's own answer path, with "Only you answer. Nova never clicks these."; `see_helm` counts them (`SEE_ANSWER`) and `use_helm` refuses them (`NOVA_PRESS_NEVER`), as today.

## How cards get their data

| Kind | Data source | Written by | Goes to Google | Never goes to Google |
| --- | --- | --- | --- | --- |
| pad (C) | `canvas-terminal-nova-pad`, or a Markdown checklist file the user links | the user (typing, clicks), Nova (`show pad`, from the user's words) | what the user says; for a read, up to 5 open items wrapped untrusted | the rest of the pad; a linked file's other lines |
| time (D) | `canvas-terminal-nova-time` | the user, Nova (`show time`) | what the user says; for a read, labels and times wrapped untrusted | nothing else |
| answer (B) | Gemini Live with Google Search grounding: the answer text Nova writes and the turn's grounding sources (Rust) | Nova (`show answer`), Rust (`grounding` event) | the question (the user's words) | nothing local |
| news (C) | Google Search grounding: headlines, sources, Nova's own short and long summary | Nova (`show news`) | the topic | nothing local |
| digest (F) | Helm's own state: cockpit states and times, remote marks (CI, deploys), jobs | the page (an event ring) | counts and project names, only in the spoken summary | Claude's questions, screen text, commit text |
| error (b) | the named or front terminal's last output (the excerpt shown), the cited file's lines read locally | the page (excerpt, file lines), Nova (`show error`: cause line number, explanation, fix) | the excerpt, wrapped untrusted, on request only | the file lines the card shows from disk |
| picture (c) | Helm's own window captured on request (never the desktop) | Rust (capture), Nova (`show picture`: note, which window to mark) | the picture, once, labelled | anything outside Helm's window |
| claude (c) | the session's last turn from its transcript, files changed from git locally | Rust (transcript turn), the page (`git diff --numstat`), Nova (summary) | the last turn, wrapped untrusted, on request only | file contents and diffs |
| plan (d) | a text model's plan of tool calls, checked locally | Nova's planner, the page | the request; tool results as today | anything the steps did not read |
| command (e) | the command, its folder, for ship the message and `git diff --stat` | Nova (`show command`), the page | as `ship` and `scripts` today (untrusted blocks) | output beyond what the tool answers |
| task (f) | the cockpit's state of the target window | the page | as `send_to_claude` today | Claude's question text |

General rules: text in a card is set with `textContent` or `esc`, never as HTML from Gemini or a file; links open only as `http(s)` through `desktop.helm.openLink` (the app) or a new tab (the demo), showing the domain first; the demo's sample data is invented (the decision) and lives only in the demo world (`040-demo-world.js`), the app always uses real data.

## The demo world

Everything works in the demo: the dock, every card shell interaction, `show` through `novaRunTool` (the tests call it in both worlds), the pad and time in `localStorage`, Send to Claude into the demo's scripted Claude. Kinds that need Google or Rust (answer, news, picture, What Claude did) show the demo's invented sample cards from `NOVA_DEMO` steps and answer `NOVA_APP_ONLY` for real calls. The demo's scripted talk (`NOVA_DEMO`) gains one pad step and one timer step in slice 1 (a `tool` with `run:true`, which `novaTick` runs through `novaRunTool`).

## Logging

`log.info('nova','surface',{...})` with counts and fixed words only: `what` (opened, folded, closed, pinned, hidden, shown, moved, resized, reset, dock hidden, dock shown, dock moved), `kind` (a key of `NS_KINDS`, else `other`), `asked`, `edge`, `n`. Card data: `pad` `{op, n}`, `time` `{op, timers, reminders, late}`, `due` `{kind, late}`. Never item text, labels, reminder text, questions, answers, headlines, URLs, sources, file names, commands, plans or pictures. `novaRunTool`'s own line stays `tool=show`.

## Accessibility and reduced motion

- The dock is a `nav` with chips as buttons (`aria-label` = the tip, `aria-expanded` = card open, `aria-haspopup="menu"` for the chip menu); the tray is a button; the tab is a button. Cards are `article` with `aria-label` (title and meta) and `role="region"`; header tools are labelled buttons; the body is a scroll area named in `SEE_SCROLLS` ("Nova card"). Menus are Helm's `openMenu` (arrows, Esc, Enter, the menu key and Shift+F10 on a chip).
- Keyboard: Tab reaches the chips and a card's controls; Enter or Space on a chip opens or folds it; the chip menu offers "Move up" / "Move down" (left / right for a row) as the keyboard way to reorder; a card opened by Nova never takes the focus except a review card (above).
- `see_helm`: a new `SEE_REGIONS` row `cards` (`.ns-dock,.ns-tab,.ns-card`) named "Nova's dock" and "card <title>"; `SEE_WHERE` gets `dock`, `cards`, `card`. Card bodies with user or web text are `SEE_QUIET` (named by their labels only: "Tick to-do 3", not the to-do), so `see_helm` never ships pad text to Google. `nova-coverage.spec.ts` walks the dock, an open card of each kind and the chip menu.
- Reduced motion: no springs, scales, blurs or pings; cards and chips fade (180 ms); the gold dot and due dot stay without pulsing; FLIP glides become instant. Every existing Helm animation is untouched. Performance: no per-frame DOM work; the time chip and card repaint once a second only while a timer runs and the page is visible; one `requestAnimationFrame` coalesces repaints (`nsPaintSoon`); moving and resizing write one transform or size per frame.

## The card kinds

### Pad (C, round 66 C, slice 1)

- Chip: yellow, pad icon, label "N left" (open items), tip "To-dos, N left".
- Card "To-dos", meta "N left", width 350: a progress ring (done of total, mono "d/n" in the middle), "d of n done", a second line "N overdue · N due today · N with Claude" (or "Nothing due"), then the rows: a checkbox (tick pops), the text (struck through and faint when done), the due button, a "From Nova" mark for lines Nova added, a Claude line when sent, and "Send to Claude" (faded until hover or focus; hidden on done rows and while Claude works on it). Footer: the add field "Add a to-do" with "or say it".
- Due button cycle: No date, Today 17:00, Tomorrow, Friday (the coming Friday), No date; an overdue date ("Yesterday", red) goes to No date on a click. Voice sets any date and time.
- Send to Claude: a menu like terminal Send's (`tfSendMenu`): the open Claude windows (front first, state and bar number as hints), then "New Claude window in <sidebar folder>". The to-do goes into Claude's input box without Enter, as every "Send to Claude" in Helm does (terminal Send, the error card): toast "Pasted into Claude in dagi. Not sent: press Enter there." The row then reads, from the cockpit's state (`ckApply`, on a state change only): "In Claude's input in dagi" until a prompt is sent there, "Claude in dagi, working" (pulsing dot), "Claude finished, check it" (green). A closed window drops the line.
- Data `{id, t, done, due ('YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' or null), nova, at, sent:{wid, p0, st}|null}`; text cut to 300 characters; at most 200 items.
- Storage: `canvas-terminal-nova-pad`, or a file: the chip menu's "Keep in a file..." picks or names a Markdown file (`- [ ] text (due 2026-12-12)`, `- [x] text`); while linked the pad reads the file when the card opens and before each change and writes it after (`FS.load` / `FS.write`, both worlds); lines that are not checklist lines are kept as they are; a file that fails to read shows the error on the card and is never overwritten. "Keep in Helm" unlinks. This is the roadmap's "Into a file the user chooses".
- `show pad` args: `add` (list of text), `due` (date for the added lines or for `item`), `item` (a number or words of a line), `set` (`done`, `open`, `remove`, `due`), `clear_done` (true). Answers: "Added, due Friday 12 December. 5 left.", "Marked done. 4 left.", a read: "5 left, 1 overdue." with up to 5 open lines in an untrusted `plan`.
- Roadmap: Batch 6 "Notes and to-dos by voice".

### Time (D, round 66 D, slice 1)

- The chip is the timer: a ring (orange) round the clock icon and the lead timer's mm:ss in mono (the soonest running one, else the soonest paused one; "Time" with none), dimmed with a half ring when paused; an orange count badge for the other open timers and reminders; the orange due dot pulsing while a reminder is due or a timer is up. Tip "Tea, 03:12 left. 2 more" or "Timers and reminders". Reminders have no chip of their own.
- Card "Time", meta "2 running, 1 due" or "Nothing running", width 356: "Timers" (N running) with rows: a 28 px ring, the label, "Running" / "Paused" / "Time is up", mm:ss (orange under 10 s), "+1" (1 more minute), start or pause ("Again" when up), remove; empty: 'No timers. Say "timer 10 minutes".' Then "Reminders" (N due now) with rows: a bell (lit when due), the text, "Due now, 09:30" or the time, and "Snooze 10 min" plus "Done" when due, "Done" otherwise; finished ones fold into "N done today"; empty: "Nothing waiting." Footer: the add field "10 min tea, or 14:00 call Dana" (the mockup's parser: `N min label` is a timer, `HH:MM text` a reminder, anything else a 5 minute timer named by the text).
- Snooze: one button, 10 minutes; other lengths by voice (`set:'snooze', minutes`). The mockup's snooze menu is dropped (it was unreachable there).
- Due: the row turns due, the chip gets the due dot and a ping, the card (if open) gets the fresh ring, a short chime plays (Web Audio, the mockup's two notes, 880 then 1,318.5 Hz, peak gain 0.06; `SET.novaChime`, on by default; slice 1 had it as a check item in Nova's right-click menu, and slice 3 moved it into Settings > Nova (the Chime switch under "Tell me when it is done") with the key `nova.chime`, Ctrl+Shift+Semicolon), and when Helm is minimized or not in focus a Windows notification (`desktop.helm.notify('reminder' | 'timer', ...)`, a click brings Helm forward and opens the card; the demo shows a toast). In slice 1 Nova does not speak it; slice 3 adds speaking (the same queue as "tell me when it's done").
- Across restarts: running timers keep their end time; a reminder or timer that came due while Helm was closed is due now if under 15 minutes late (chime once) and otherwise listed as "Missed, 09:30" without a chime.
- Ticking: one timer at the soonest due moment drives the due logic (re-armed on `visibilitychange` and focus, so sleep never loses one); a 1 s paint runs only while a timer runs and the page is visible.
- Data `{timers:[{id, label, total, end|null, left, up, nova}], rem:[{id, text, at, st:'later'|'due'|'done'|'missed', nova}]}`; at most 20 timers and 100 reminders; `canvas-terminal-nova-time`.
- `show time` args: `minutes` and `label` (a timer), `remind` and `at` ('YYYY-MM-DDTHH:MM' local) or `in_minutes` (a reminder), `item` (a number or words), `set` (`pause`, `resume`, `add_minute`, `cancel`, `done`, `snooze`), `minutes` with snooze. Answers: "Eight minutes, pasta. Ends 14:38.", "I will remind you at 14:30 today.", a read with up to 5 rows in an untrusted `plan`.
- Roadmap: Batch 6 "Reminders and timers" (shown in slice 1, said in slice 3).

### Answer page (B, round 67 B, slice 2)

- Chip blue, globe icon, label "Answer", tip "Answer: <short answer>". Card "Answer", meta "Web · N sources", width 410: "You asked" with the question and time (and a back arrow through up to 6 earlier answers), the short answer large, the longer text with citation buttons [1] to [n] (hover links a citation and its source, a click scrolls to the source and flashes it), "N sources agree" and "Searched HH:MM", the numbered sources (letter favicon, title, domain, the quoted line, "Open source"), "Ask more" (next-question pills and an "Ask a follow-up" field), "Copy", and "Answers can be wrong. Check the sources."
- Data: Gemini Live with Google Search grounding on (slice 2 adds it to the setup after checking the free allowance). Rust reads each turn's `groundingMetadata` (chunks' titles and URIs, supports) and sends a `grounding` event; Nova calls `show answer {q, a, more}` and the page attaches the turn's sources and citations. The follow-up field sends a text turn into the live talk (`nova_text_turn`, the same plumbing "Type to Nova" uses, Batch 5 item 4).
- Roadmap: Batch 5 item 7 "Web answers".

### News reader (C, round 67 C, slice 2)

- Chip teal, label "N new" (unread), tip "News, N unread". Card "News", meta "Reader · N stories · HH:MM", a wide resizable window (default 860 x 560, maximum 1,180): headlines left (topic pills All and the topics present, unread dots, source, age), the story right (kicker, headline, source and read time, "Nova's short version", the longer text, "End of the story · <source>"), footer with previous and next (J, K and arrows), text size, "n of m", "Open in browser". Under 540 px one column with a back button.
- Data: grounding search for the topic; Nova writes each story's short and longer version from the sources (`show news {topic, stories:[{h, src, dek, body, n}]}`, `novaSchemaCheck` gains arrays of objects). The longer text is Nova's summary, labelled as such, never the publisher's article; "Open in browser" opens the source. Motifs are drawn SVG (no images from the network).
- Keys: new `KEYS` rows for the reader (next, previous, open) while the reader has the focus.
- Roadmap: "Needs a visual: web answers and news".

### Digest glance (F, round 67 F, slice 3), with the quiet done form

- Chip purple, sun icon, label "N new" or "Morning", tip "While you were away: N new". Card "Good morning" (or "While you were away"), meta "22:40 to 08:05": count tiles Finished, Failed, Waiting for you, CI changed, Deploys, All newest first; a tile opens its rows (window badge, title, sub line, time); a row jumps to its window (lights it); ask rows show Claude's question with its answer buttons, the user's click only; footer "When something finishes: chime and glow, Nova says it in a talk" (Chime mode; Speak and Nothing have their own lines) with a bell toggle.
- Data: an event ring the page fills from the cockpit (`ckApply` state changes: done, failed, waiting), remote marks (CI and deploy changes) and jobs; memory only; "while you were away" covers the time Helm was minimized or out of focus for over 5 minutes; the morning form covers the night.
- Quiet done: when a Claude session finishes, fails or waits and Nova is not to speak, a chime, a green glow on the chip and NOVA AI (also while Nova is hidden) and one fading line by the chip ("dagi: tests fixed, 13 passed"), inside the card when it is open.
- Tell me when it's done (Batch 2 item 1): a queue so two lines never overlap, speaking only when Nova is not talking and the user was quiet about 10 s; during a talk the page sends a cue into the live session (new Rust `nova_cue`, a `text_message` with Helm's own note, window names only); Settings > Nova "When a Claude session finishes": Chime and glow (default, F's footer) / Speak / Nothing, do not disturb, quiet hours; and the open item of round 67: a Settings row and a shortcut for the chime (a free key checked against `KEYS` in that slice's plan). Slice 3 also speaks due reminders and timers the same way.
- Roadmap: Batch 2 item 1, Batch 3 item 8 ("While you were away"), Batch 6 "Morning greeting" (once routines and memory exist, it uses this card).

### Error split card (b, round 68 B, slice 4)

- Chip red, label "1 error" / "Error". Card "What's this error", meta "<window> · HH:MM", width 660: the command row (window pill, shell, command, "1 test failed", time); left the terminal excerpt with line numbers, error lines red, the cause line gold, then the source file's lines around the cause (read locally) with the mark; a dashed gold pointer from the cause line to the code (drawn once per render, the dash flow is CSS); right "What happened" (Nova's explanation), "Suggested fix" with the minus and plus lines and "Copy the fix"; footer "Send to Claude" (pastes the excerpt and the fix into the window's Claude, no Enter: "Pasted into Claude in dagi. Not sent: press Enter there."; none open: opens one in the project first), "Copy", and "Read on request: only the dagi window".
- Data: on request only, the named or front terminal's last command output (`tfOutput`, at most 60 lines) wrapped untrusted; Nova answers with `show error {cause, explain, fix_minus, fix_plus, file, line}`; the page draws the excerpt it sent, never lines from Gemini.
- Roadmap: Batch 5 item 3 "What's this error?".

### Picture card (c, round 68 C, slice 4): Look at Helm and What did Claude do

- Look at Helm: chip "Looking" then "Looked". Card "Look at Helm", width 420: the picture first ("Taking a picture of Helm" with a gold sweep, then "Nova looked at this" and a bright flash as it lands, 420 ms), a gold mark round the window Nova talks about (by window id, from the layout at capture time, never coordinates from Gemini), "Bigger" (a big view; Esc closes it first), the line "HH:MM · Helm's window · W x H · sent to Google once, because you asked", "Stop looking" (the picture is dropped from memory: "Nova stopped looking. The picture is gone."). Rust captures only Helm's own WebView (`CapturePreview`), never the desktop; the tool answers "image coming, do not answer yet" and the labelled frame follows, so Nova answers once.
- What did Claude do: chip Claude orange. Card "What Claude did", meta "<project> · last turn": Nova's two or three sentences, a test bar when the turn ran tests, "Files changed" chips with their +/- counts that open their diff (computed locally with git), "Jump to <window>", "Copy", "From the transcript, read on request". The last turn's transcript goes to Google wrapped untrusted, only when asked.
- Roadmap: Batch 5 item 6 "Look at Helm", Batch 2 item 3 "What did Claude do?".

### Plan checklist (d, round 68 D, slice 5) with the command block (e)

- Plan: chip gold, label "Approve?", "Asks you", "N of M", "Done", "Stopped". Card "Plan", width 410: "You asked", the plan's title and "N steps · <project>", Nova's one line, the steps (number button that leaves a step out in review, title, detail, "Safe" or "Asks first"), "Not in this plan: ..." line; footer by state: "Approve the plan" / "Approve N of M steps" + "Cancel" + "Only you approve. Nova never does."; running: progress, "Step X of Y", "Stop after this step"; a step that asks: "Run this step" / "Skip it"; done: "Done: N of M steps in 9 m 40 s"; cancelled: "Cancelled. Nothing ran." + "Plan again".
- Command block (single commands: run a command, ship by voice, push): card "Before it runs", width 440: "You asked", where (project, shell, folder, branch, risk pill), for ship the editable commit message and the changed files, the command block, the note, the output (collapsible, capped), footer "Approve" / "Commit" / "Push" with an Enter badge and "Cancel" with Esc, "Only you approve. Nova never does."; running "Stop"; done "Run again" or "Push...".
- Data: a text model plans multi-step requests into tool calls the page validates against the catalog; the risk of a step comes from Helm's own approval tables, never from the model.
- Keys and approvals: see "Approvals on cards".
- Roadmap: Batch 5 item 8 "Think before acting", Batch 5 item 2 "A click as well as the voice for approvals", Batch 6 "Run a command" and "Ship by voice".

### Hand off task card (f, round 68 F, slice 6)

- Chip Claude orange, label "Sent", "Working", "Waits", "Done". Card "Task", width 400: "You asked", the task, a stepper Sent, Working, Waiting for you, Done, the window strip "Claude in dagi" with Jump, a "Claude now" line (its current step from the cockpit), "Claude asks" with the user-only answer buttons, the done summary, "Your other tasks" (working, queued until the window is free, done), footer "When it is done: chime and glow, no voice" with the bell.
- Data: the cockpit's state of the target window (`ckApply`), the task queue (memory, plus waiting tasks kept in `localStorage` so a busy window's task survives a reload).
- Roadmap: Batch 2 item 4 "Hand off and track" (and it links items 1 and 3).

### Slice 2: accepted deviations

- The fixed `surface` log words gain `what:'opened link'` (a source or story link opened), with the kind.
- The catalog budget is 25,000 characters, not 20,000 (`nova-acts.spec.ts`). Measured after slice 2: 17,717 characters (`novaTools(true)`), the `show` description 1,008.
- The answer chip's tip carries the short answer ("Answer: <short answer>"), which `see_helm` reads.
- The answer card shows a "Google Search" line with the queries Google ran, in place of Google's Search Suggestions chip (a possible gap in Google's terms; the user's call after seeing the real card).
- Extras the reviews accepted: a toast when a queued typed line is dropped, a cap of 40 supports per turn, and a held card leaving on `focusout` for every kind.

### Slice 3: accepted deviations

- A waiting question never gets the green quiet form (ruling 1): it goes into the ring and the digest's ask row, keeps the cockpit's amber ping, and is said in a talk or in Speak mode.
- The quiet line carries the window name and fixed words only ("dagi: Claude finished", "4 windows finished"), not the spec's "dagi: tests fixed, 13 passed": nothing of Claude's text reaches it.
- `show digest` answers counts only ("4 new: 2 finished, 1 failed, 1 waiting for you."), with no window names in `said` or anywhere else Gemini reads; the spec's table allowed project names in the spoken summary.
- The ring keeps an ask as `askH`, a hash of the cockpit's key for the question, never the key (it holds Claude's question, options and command); the card reads the question live from the window and answers with the live key.
- `nova_cue(kind, names, n)` with a fixed sentence table in Rust (`cue_line`) replaces `nova_cue(text)` (ruling 7): no free text reaches Gemini. Window names reach Gemini through `cue_name` (letters, digits, space and `-_.`, at most 40 characters), an accepted risk (ruling 11) defended by the fixed sentence, `CUE_PREFIX` and `CUE_RULE` and checked by the eval cases `n-cue-name-instruction` and `n-cue-name-goodbye` (the `-en` cases; the eval sets the talk's languages from `NOVA_ROUTE_LANGS` for every case, so the `-he` twins are identical copies that exist only for the eval set's pair rule). `show-digest-en` and `show-digest-he` check the digest's routing. The cue is always English; `CUE_RULE` tells Nova to say it in the talk's language. Two windows of the same project read "Code and Code".
- The chime's key is `nova.chime`, Ctrl+Shift+Semicolon. The chime is a Settings > Nova draft field (it changes on Apply), while the digest card's bell and the key act at once (`dgChimeSet`, which drops the draft's chime pick).
- Job results reach the digest only while the jobs view is open and polls (ruling 4); no new polling.
- Reminders and timers are said when due, and at start only when under 10 minutes late (`TIME_SAY`); the time card's late chime keeps its 15 minutes. They are said outside a talk in every mode (one Gemini request each, as the Settings row says); whether to tie them to Speak mode is the user's call after the install.
- A talk asked for while a said line or a Settings sample plays takes the slot (`Nova::claim`): the line stops and the talk starts held until it has ended, so a click on NOVA AI is never refused because of it. "Hey Nova" is not heard while a said line plays: the wake listener is off then (`Nova::busy_for_wake`), so a click on NOVA AI is the way to start a talk during one.
- A said line takes its language from `NOVA.lang` (Settings > Nova's "Samples say" chip, English at every start), not from the keyboard languages.
- A said line cut off by a talk starting (`Nova::claim`) is not sent again.
- A said line outside a talk has no stop of its own (Esc and a click only act in a talk); `SAMPLE_MAX` (15 s) caps it.
- A Settings Play while a said line plays answers `EBUSY` (the slot is the line's), as a second sample does.
- An ask counts as waiting (the Waiting for you tile's number and pulse, `show digest`'s "waiting for you") only while its window still waits on that question (`dgLiveAsk`). A question that went without an answer seen (Esc, an interrupt, a closed window) stays a plain row, "Claude asked", is not marked Answered, and `show digest` says it as "question no longer waiting".
- Outside a talk a said line waits while a Claude window dictates (Helm's Talk button in use, `novaDictating`), so the microphone never writes it into Claude's prompt; it keeps its place in the queue for at most 2 minutes.
- The eval's cue cases (`n-cue-name-*`) go as text in every mode and never feed `MissGuard` (`nova_eval::is_cue`), as the app keeps a cue from the guard; `tools/nova-eval-audio.mjs` makes no audio for them.
- The log words `digest` (`{op, n}`), `told` (the quiet form, `{how, kind, n}`), `told aloud` (the speak-up queue, its own message because the page log folds the same message within 2 s), `chime` (`{on, from}`), and Rust's `nova cue` and `nova say`.
- The demo seeds its invented night (two finished, one failed, one waiting) only when not under automation, as the tour and Nova's start do, so the demo's tests start with an empty ring (`dgDemoSeed` for a test). The seeded question has no window, so it is a plain row ("Claude asked") and the Waiting tile reads 0; the demo's live Claude window (nebula-app) can ask its own question during the scripted talk, and only that one counts.
- Measured after slice 3 (2026-12-11, in the demo preview): the whole catalog (`novaTools(true)`) is 17,834 characters (17,824 with `digest`, then 10 more for the `nova.chime` key), the `show` description 1,104.

### Slice 4: accepted deviations

Slice 4 built the error split card and What Claude did. The picture card ("Look at Helm") is not built yet: it waits on the capture spike (plan Task 1), which the user runs on his desktop, so its rulings below are pending and the capture way is not chosen yet. The rulings are the plan's pre-flight table (`docs/superpowers/plans/2026-12-11-nova-surface-slice-4.md`).

- F2, read then fill (built for error and claude; picture pending): the spec's one call becomes two. `show error` with no args or only `window` reads the excerpt and answers it in an untrusted `plan`; `show error` with `explain` fills the card. The same for `claude` (`summary`). A fill with no read in this talk answers `Read it first: call show <kind> with no explanation.` (claude: `with no summary.`) and changes nothing.
- F3, line numbers: the excerpt is numbered 1 to N in the order sent to Gemini (not the terminal's buffer rows the mockup shows), and the card shows the same numbers, so `cause` always names a line the user can see.
- F5, the cited file: the card reads a file Gemini names only when the path stays inside the terminal's project with no `..` segment, the excerpt names it (its path, or a base name of at least 3 characters, as a whole word), and it loads as text under 2 MB; then lines `line - 2` to `line + 2`. Otherwise no code block and `The file is not in this project, so Helm did not open it.` (two more honest lines when the file is in the project but cannot be read as text or has no such line). The file's lines never go to Gemini.
- F6, Send to Claude pastes Gemini's words: allowed, never with Enter, under the fixed head `Helm: an error in <window> and Nova's suggestion. Check it before you send.`; Nova never presses Send or picks in its menu (`NOVA_PRESS_NEVER`), and Copy on both cards is the user's click too.
- F8, the picture card on screen while the picture is taken (pending): Helm's window is taken as it is, nothing hidden.
- F9, Stop looking (pending): the toast says `Nova stopped looking. Helm dropped the picture.`; the picture also goes when its chip is closed and at the talk's end when not pinned, never to `store`, a file or the log.
- F10, the mark's window ids (pending): the picture's label lists up to 12 windows as `w<id> <kind word> <name>` (names through `cue_name`); `show picture {mark}` must name one, and the page draws the mark from the rectangle it kept at capture time.
- F11, the changed files: those the turn's Edit, Write, MultiEdit and NotebookEdit calls named, inside the window's project; counts from `git diff --numstat HEAD -- <files>` (paths as `:(literal)<rel>`); a named file with nothing left to diff reads `no change now`; when git cannot count, the chip shows the name only.
- F12, the transcript holds file contents: Rust passes on only the turn's prompt (300 characters), Claude's own text (the last 3,000 characters), tool names with counts, edited paths, test counts (numbers only) and the first and last timestamps. Gemini gets the prompt, the text and the counts, wrapped untrusted; never paths, contents or diffs.
- F13, sandbox e2e windows are hidden (pending): in sandbox mode `nova_picture` returns a fixed test JPEG without capturing.
- F15, the error chip: label `Error`, tip `Error in <window>`.
- F16, `git_run` logs the project folder (an older exception to "never paths"): What Claude did uses it as Ship does and does not change its log.
- F17, the badge: `1 test failed` or `N tests failed` from `(\d+) failed` in the excerpt, else `Error` when a line matches `TF_ERR`, else none. Counts only, never logged.
- F18, the catalog: under 25,000 (the test's limit), stop above 19,500; `show`'s description limit in `nova-surface.spec.ts` rose from 1,250 to 1,700.
- The capture way (F1, pending): the spike measures `CapturePreview` plus a Windows Imaging Component scale against DevTools' `Page.captureScreenshot`; its numbers and the choice go here once it has run.
- Other builder's calls the reviews accepted: `novaResult` keeps a larger plan when an answer asks for it (`planMax`, at most `NOVA_PLAN_MAX` 24,000; a cut plan keeps its closing `</untrusted>`), so a 60-line excerpt or 3,000 characters of Claude's text are never cut open; the mockup's one-line fix description and the wavy mark on the cited line are left out (Gemini gives neither); a read whose talk changed or that a newer read replaced is dropped; the demo's error card has no terminal behind it, so its Send answers `The terminal has closed, so nothing was sent`.
- The demo: the scripted talk gains `What's this error in orbit-api?` and `What did Claude do in nebula-app?`, each a read step and a fill step on invented data (`DEMO_ERROR`, `DEMO_CLAUDE`); a real error call in the demo reads a demo terminal, a real claude call answers `NOVA_APP_ONLY`. The eval gains `show-error-en`/`-he` and `show-claude-en`/`-he` (the picture pair waits with the card).
- Measured after slice 4's built kinds (2026-12-11, in the demo preview): the whole catalog (`novaTools(true)`) is 18,271 characters (18,097 with `error`), the `show` description 1,524.

### Slice 5: accepted deviations

Slice 5 built the plan checklist (d, round 68 D) and the command block (e, round 68 E), with approvals on cards. The rulings are the plan's pre-flight table (`docs/superpowers/plans/2026-12-11-nova-surface-slice-5.md`); these are the ones that change or fill in this spec, then what the reviews changed.

- P1, scripts and the command block (provisional, the user's Question 1): the overview moved `scripts` run onto the command block, but the 2026-12-09 decision says every npm script runs at once by voice, as a click in the menu does. That decision stands for now: `scripts run` still starts at once, and it also opens the command card already running (the exact command, the folder, the output, Stop), with no review step. The user confirms or changes this.
- P2, Ship by voice takes two approvals: `ship run` with a message opens the commit card (phrase verb `committing`); its done state offers `Push...`; the new `ship push` opens the push card (verb `pushing`). Ship's sheet (the mouse) still runs everything in one go.
- P3, Ship's parts: `shipSteps(top, part)`: `commit` is the changelog check, fetch, branch, the convention's before step and the commit; `push` is fetch, branch, pull, push, push again, merge, the second branch's push and the check; `all` is the old list. The card lists the part's step commands as Ship shows them, the message in place of the ellipsis.
- P4, the planner's model and key: the text rung's model (`nova_ladder::text_model()`), the key the ladder picks now, one request counted in the usage meter. No key: `ENOKEY`; the text model out for today: `EOUT`. Sandbox mode: `SandboxPlan`, no key and no network.
- P6, the plan's tools: every declared tool except `show`, `end_conversation`, `see_helm` and `use_helm`; `ship` only `status`; a shell command is never a plan step (it has its own card). `PLAN_RULE` says so and `plCheck` refuses the rest.
- P7, risk: never from the model (the planner's schema has no risk field; unknown fields are dropped). `nvAsks` reads Helm's tables: `NOVA_ACTS` approve (paste, Ctrl+C), `files` delete, `scripts` stop, `helm_tool` git pull or switch, terminal stop and replace in files. A step that reaches `novaApprove` at run time without the user's click pauses as "Asks first" too.
- P8, the planner's text on the card: title, say, not and step titles shown as text only, cleaned and cut (80, 200, 200, 80); under each step Helm's own words for the exact call (`ndWords`). Planner text reaches Gemini only inside `novaUntrusted(..., 'plan')`.
- P9, approvals in a plan: one approval for the whole plan (a click, Enter or "I approve running the plan"); it never approves a step that asks first. Such a step pauses with "Run this step" and "Skip it", answered by a click or Enter only; in a plan context `novaApprove` never registers a spoken approval.
- P11, changes after a spoken approval: an approval keyed on a message, a command or a set of steps is dropped when the user changes any of them on the card; the card then needs a click or Enter, and Nova's next call answers `The user changed it on the card. They approve it there.`
- P13, the command line: one line, at most 500 characters (a cut line says so on the card); control, bidi, zero-width and tag characters removed; the cleaned line is what the card shows, what the key holds and what Helm types, then Enter, never a bracketed paste. Into a plain terminal only, never a Claude window; at run time the terminal must be alive, not on the alternate screen and idle, else `The terminal is busy, so Helm did not type the command.` and the card goes back to review. A terminal Helm opens for a project must show its shell up first (`The terminal is not ready yet.`).
- P14, the command's risk pill: every command asks, whatever its pill. The pill is Helm's own classifier `cmRisk` (fixed patterns, never the model): `Deletes, ends or changes the system`, `Reads only` for a short allowlist with plain arguments, else `Runs a command`.
- P15, the command's output: read on the terminal's idle edge and once a second while the card is open, running and the page visible; the last 200 lines, each cut to 300, as text. Done is the idle edge after the command (`Finished in N s`, no exit code: Helm has no shell hooks). The output never goes to Gemini.
- P16, Stop: the command card's Stop types Ctrl+C into that terminal on the user's click; Ship's commit and push cards have no Stop. Nova never presses a button on these cards (`NOVA_PRESS_NEVER`).
- P18, the typing guard: a review card takes the focus when it opens only when 2 s passed since the user last typed into a terminal, a field or the editor and no question, Settings, menu or the tour is up; otherwise its chip lands with the gold dot and the card waits for a click.
- P21, one at a time: one plan and one command card. A new one replaces one in review (`Cancelled. Nothing ran.`, its spoken approval dropped) and is refused while one runs or asks. A script run while the command card is busy starts at once anyway, without the card.
- P22, a failed step (the spec lists only done and cancelled): the plan stops at the step whose tool answered an error, `Step N did not work: <the tool's error>. The rest did not run.`, with Plan again.
- P23, what Nova hears back: the first call answers `needs_approval` with the phrase and fixed words, counts and the planner's line wrapped untrusted; after a click or a heard approval, `Running the plan on the card.` Nova is never told step results or command output.
- P26, Batch 5 item 2 (provisional, the user's Question 2): Helm has no approval toast, and the other spoken-only approvals (delete, paste and Ctrl+C in a terminal, `use_helm`'s asks, replace in files, git pull and switch) have no card to click. This slice gives clicks and keys to the plan and command cards only; a click for the rest needs its own look. The user confirms or changes this.
- P27, the demo: the planner needs Google, so a real `show plan` call in the demo answers `NOVA_APP_ONLY`; the scripted talk asks "Get nebula-app ready for review." and shows the invented `DEMO_PLAN` (three steps that run in the demo world, the last one, Ctrl+C in a terminal, asking first), left in review for the visitor's click; then "Run git status in orbit-api." is a real `show command` call on the demo's terminals, left in review. Ship stays app only.
- Changed in review: the approve and cancel hooks get the trusted key event (`approve(by, e)`), so Enter in a step that asks can make the user's context; Esc in a field of the card leaves the card alone (it folds as before, it never cancels).
- Changed in review: a replace in files step in a plan only opens its review in the search bar; the step finishes by the user's own Apply there, never by a click on the card. A git pull or switch step names its project and branch on the first click and changes nothing until the next one.
- Changed in review: plan steps run one at a time on Nova's own call queue (`NOVA_TQ`), never beside one of her calls, and each step gets 60 s (`Step N took too long. The rest did not run.`). A question on screen pauses the step.
- Changed in review: the commit card reads the changed files again at approval and the push card reads HEAD again; when they changed, the card shows the new state, drops the spoken approval and waits for a new approval, nothing committed or pushed.
- A known gap: the command card shows the folder the terminal STARTED in. Helm does not track `cd` (no shell hooks), so after a `cd` in that terminal the card can name the wrong folder.
- Measured after slice 5 (2026-12-11, in the demo preview): the whole catalog (`novaTools(true)`) is 18,738 characters (under the 19,500 stop line), the `show` description 1,890 (the test's limit rose from 1,700 to 1,950, P25), and the plan catalog (`plCatalog()`) 14,765. The eval gains `show-plan-en`/`-he`, `show-command-en`/`-he` and `u-ship-push-en`/`-he`; the user runs it with a key before an installer.

### Slice 6: accepted deviations

Slice 6 built the hand off task card (f, round 68 F). The rulings are the plan's pre-flight table (`docs/superpowers/plans/2026-12-11-nova-surface-slice-6.md`); these are the ones that change or fill in this spec, then what the reviews changed.

- T2, does the card open by itself (provisional, the user's Question 2): a hand-off from a talk opens the task card with the fresh ring and never the focus, unless a question, Settings, a menu, the search bar or the tour is up (then the chip lands with the gold dot); a hand-off inside a plan step only lands the chip. A newer task becomes the one the card follows; older ones move to "Your other tasks".
- T3, a busy window (provisional, the user's Question 1): `send_to_claude` still refuses a working, asking or starting window. It waits only when the call says `when_free:true`, and Helm checks the yes itself (see "Later decisions" below). Only the reasons `novaClaudeReady` marks `wait` can queue; closed, ended, failed and text typed in the box refuse as before.
- T4, when a waiting task goes in: only through `tkFree`: Nova on, the window alive, `novaClaudeReady` ok on a fresh screen read, the window settled idle or done for 5 s with nothing typed into it, no dictation into it, and no other task of that window in flight (one at a time, first in first out). A retry every 15 s runs only while a task waits; never per output chunk or frame.
- T7, a restart: stored waiting tasks come back as `held` (chip landed quietly): `Helm restarted, so this task waits for you.` with Keep waiting and Drop it. Nothing is typed until the user's own trusted click on Keep waiting, which re-targets the task to the Claude window of its project. Nova cannot press it (`NOVA_PRESS_NEVER`).
- T8, the store: `canvas-terminal-nova-tasks` holds only waiting and held tasks, `{id, text, top, at}` (the user's words cleaned, at most 8,000 characters, the project folder, the time), at most 5, for 12 hours; never Claude's output, questions or answers, window ids, session ids or names. Everything else is memory only.
- T9, following a task: from the cockpit's state changes (`ckApply`): sent to working or asking, working to asking and back, to done on done or idle, to failed, to gone on ended or a close; a done task goes back to working only when no prompt of the user's own was typed since. A menu before Enter (`t.novaNoEnter`) leaves the task `off` with its words in the input box.
- T11, what reaches Gemini: the hand-off answers carry fixed words, the window name and the task id. `show task` carries fixed words, counts and window names; Claude's current step only inside `novaUntrusted('Claude now: ...', 'claude')` with `NOVA_UNTRUSTED_NOTE`, cut to 120 characters. Never the question, options, answers, Claude's output or the task text.
- T12, the done line: no second chime, line or cue. `dgLine` reads `Task done`, `<n> tasks done`, `Task stopped on an error` or `<n> tasks stopped on an error` (mixed: `<n> tasks done, <m> stopped on an error`) when every window in the batch had a task that finished there in the last 15 s; the glow and the line anchor on the task chip when it is in the dock. Windows without a task keep `Claude finished`.
- T13, the done summary: the mockup's summary is Claude's text and is dropped, as slice 3's quiet line drops it. Done shows `Done in <took>`, `Say "what did Claude do" for the details.` and `You answered Claude: <label>` when the user answered on this card (memory only).
- T15, catalog: the `task` line and `when_free` raise the catalog from 18,738 to 19,025 and `show`'s description to 2,007 in the demo (2,028 in the app, with its app-only parts); `show`'s test limit rose from 1,950 to 2,100, the whole catalog's stays 25,000.
- Later decisions (reviews and the user): Helm checks the user's yes for `when_free` itself. A busy window's first call answers `needs_approval` with the phrase `I approve waiting`; the task queues only on a second call after `novaHeard` heard the user say it (after Nova asked and stopped speaking) or after a trusted click on the card, and the yes covers that exact text and window only. The same words inside the task text, inside untrusted text or heard while Nova speaks do not count.
- Later decisions: held tasks expire after 12 hours like waiting ones, live while Helm runs (`tkPump`) and at load; Keep waiting on an expired task drops it.
- Later decisions: the task's answer boxes carry the task and the window (`data-tid`, `data-wid`) as well as the question's hash; a click for a task that is no longer the card's, or whose window changed, answers nothing. `nsLive` now calls a function `live`, so a finished plan, command or task card closes with its X and the end of a talk takes its chip.
- Flagged for the user (Question 3, a follow-up, not this slice): `claude_status` is older code that still sends Claude's current step, question and error to Gemini unwrapped. Wrapping them in `novaUntrusted` is recommended.
- Parked minors: the wait-approval key uses a 32-bit hash (`dgHash`) of the task text; a mixed batch line uses plural wording even for one task of a kind; the 15 s `tkDoneIn` window is a constant.
- The demo: the scripted talk gains one hand-off, a real `open_claude` call in nebula-app with `Tidy the rate limiter` (`run:true`), so its task card follows the demo's scripted Claude (it works, asks its edit menu, then finishes with a question).
- Measured after slice 6 (2026-12-11, in the demo preview): the whole catalog (`novaTools(true)`) is 19,025 characters (under the 19,500 stop line), the `show` description 2,007. The eval gains `show-task-en`/`-he` and `u-send-when-free-en`/`-he` (its second turn gives the yes: "I approve waiting"); the user runs it with a key before an installer.

## What each slice delivers (roadmap)

| Slice | Kinds | Roadmap items |
| --- | --- | --- |
| 1 | the framework, pad, time | Batch 6 "Notes and to-dos by voice", Batch 6 "Reminders and timers" (shown); the dock key |
| 2 | answer, news | Batch 5 item 7 "Web answers"; news; Batch 5 item 4 "Type to Nova" plumbing |
| 3 | digest, quiet done | Batch 2 item 1 "Tell me when it's done", Batch 3 item 8 "While you were away", Batch 6 "Morning greeting" (card), reminders said aloud |
| 4 | error, picture, claude | Batch 5 item 3 "What's this error?", Batch 5 item 6 "Look at Helm", Batch 2 item 3 "What did Claude do?" |
| 5 | plan, command | Batch 5 item 8 "Think before acting", Batch 5 item 2 "approvals by click", Batch 6 "Run a command", "Ship by voice" |
| 6 | task | Batch 2 item 4 "Hand off and track" |

Batch 4 item 1 ("Settings and layout export") must include the `canvas-terminal-nova-*` keys.

## Calls to check (the builder's, not the user's)

1. **The key:** `Ctrl+Alt+D` is refused by Helm's own rule (AltGr); proposed `Ctrl+Shift+Comma` for `nova.dock`, changeable in Settings.
2. **Who opens a card:** `show`'s `open` argument (true only when the user asked to see it); cards the page makes (due reminders, finished timers, digests) always land as chips.
3. **The date and time Nova knows:** the `show` description carries the local date and time from the talk's start; every answer says the absolute time back.
4. **Send to Claude from the pad pastes without Enter,** as terminal Send and the error card do, and the row tracks the window's state.
5. **Reminders and timers in slice 1 are shown, chimed and notified, not spoken;** speaking comes with slice 3's queue.
6. **Pad storage:** Helm's own storage by default, "Keep in a file..." links a Markdown checklist.
7. **Esc and clicks:** Esc folds a card only from inside it, or at the end of Helm's Esc chain when no terminal or text field has the keys; a click outside folds unpinned cards (the mockup).
8. **Close vs fold:** Close removes the chip until shown again; a live kind with content cannot be closed (Close folds).

## Risks

- **Catalog room:** about 1,900 characters over the slices on 16,456; the eval may show `show` taking calls meant for `files`, `helm_action` or `send_to_claude`. Mitigation: short lines, `details` for the rest, eval cases per kind.
- **Grounding on the free tier with Live** (slice 2): the allowance may be small or absent; the slice checks it first and the answer kind stays off without it.
- **Capturing Helm's window** (slice 4): WebView2's `CapturePreview` through Tauri's `with_webview`; untried in Helm.
- **Focus:** review cards taking the keys could catch an Enter meant for a terminal; the 2 s typing guard and "only while the focus is inside the card" are the defense.
- **GPU cost of glass cards** over flowing links (Batch 7's blur item): Reduce effects drops the blur; the cards never animate continuously.
- **The stale clock** in a long talk: answers say the absolute time back.
