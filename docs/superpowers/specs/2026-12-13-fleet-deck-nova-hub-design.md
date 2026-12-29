# The Fleet Deck sidebar and the Nova hub: design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Later decisions changed parts of this ([DECISIONS.md](../../DECISIONS.md)): the bar no longer floats and the dock sits left, center or right (2026-12-14), and folders open in place in a project instead of one level at a time (round 84, 2026-12-22). Current code: the deck in [part 405](../../../page/script/405-the-fleet-deck.js), its drawer in [part 406](../../../page/script/406-the-fleet-deck-drawer.js), the hub in [part 315](../../../page/script/315-the-nova-hub.js) and Nova AI at rest in it in [part 605](../../../page/script/605-nova-in-the-hub.js). Steps: [the plan](../plans/2026-12-13-fleet-deck-nova-hub.md).

Date: 2026-12-13. Status: picked by the user; the open questions at the end are answered (the user, 2026-12-13), the build follows the answers.

## The picks and what they come from

- **The sidebar: the Fleet Deck, exactly as the user's own mock** (`sidebar-mock/fleet-deck.html` with `sidebar-mock/fleet-deck-spec.md`; read-only reference). Project cards, a step-in drawer per project, a Claude dock footer.
- **The bottom bar and Nova's dock: round 73 C, "Nova hub"** (`mockups/round73/c-nova-hub.html` with `r73.css` and `r73.js`, its "What moved where" panel; screenshots `.superpowers/sdd/r73-c-nova-hub.png`, `r73-c-nova-hub-open.png`, `r73-c-nova-hub-talk.png`, today's look in `r73-recon-today.png`). The bar, Nova's dock and Nova's ball become one dock seated on the board's bottom edge: windows on the left wing, Nova in the middle as its hub, her chips on the right wing.
- **Not picked:** round 72 (all three: Fleet harbor, Instrument column, Quiet shell) and round 73 A (Top deck) and B (Board frame).
- **Two more rulings from the user (2026-12-13):** (1) the mouse back button over the sidebar acts as the sidebar's Back (drawer folder up, then back to the deck) and must never navigate the page; (2) **double-click on a folder no longer opens Claude** (today's behavior is removed); Claude stays reachable through the Claude dock footer, the card's Claude action, the menus and the shortcuts.

## Intent

The user: "I don't want things scattered the way they are" and "the problem is the dock and bottom bar". Today the bottom of the board holds three separate floating islands (the bar of windows, Nova's chip dock on its own edge, Nova's ball wherever it was dragged), and the sidebar is a deep multi-project tree. The new shape gives each thing one home:

- the left column is the fleet: one card per project, step into one project at a time;
- the bottom edge is one dock: what is open (windows), who is talking (Nova), what she shows (chips);
- the top bar stays as it is (NOVA AI in the middle, Needs you, Running, Ship, Cockpit, the machine strip);
- the right side stays the cockpit's (and What Nova did's, 2026-12-13).

Nothing Helm does today is lost: every sidebar and bar function below has a named new place.

## What does not change

- The top bar (app): brand, ADMIN, Settings, Keyboard shortcuts, Control center, NOVA AI centered (round 43 A, `novaBtnFit`), the Needs you / Running / Ship / Cockpit pills, the machine strip, the window buttons. Full screen behavior (2026-12-07) included.
- The windows, their chrome, links, arrange, session places, the cockpit panel and its tabs, Ship, Spotlight, Settings, the Control center, Drift itself, the peek and pinned file windows, every Nova tool and rule.
- Sidebar widths and springs, the rail, the hidden state and its arrow tab, the rail peek, the popovers (changes, Claude), project colors, the file manager's operations and their questions.
- Storage keys keep the `canvas-terminal-*` prefix.

---

## Part 1: The Fleet Deck sidebar

### 1.1 Anatomy (the mock's values; sizes are base px at the 16 px text size and scale with `--k` / `sk()` as today)

`#side` keeps its id, width spring, rail and hidden states. `#side-full` holds the deck instead of the tree:

1. **Head (`.deck-head`)**, padding 12 / 12 / 8, gap 6: the **root pill** (flex 1, 30 px tall, radius 999, `rgba(255,255,255,.07)` with a 1 px `rgba(255,255,255,.07)` border, mono 12 px, folder icon, the root path ellipsized), then three 30 px round buttons: **Follow focused window** (`#follow-btn`, blue when on, as the mock's `.h-btn.on`), **Quick find** (search icon) and **New terminal** (`#new-btn`, "+", the shell picker as today). Hover `rgba(255,255,255,.14)`, press scale .93.
2. **Stage (`.deck-stage`)**: two views that slide horizontally (transform 340 ms `--spring`, opacity 220 ms ease): the **deck view** (cards) and the **drawer view** (one project). The view out of sight is `translateX(-28px) scale(.97)` (deck, left) or `translateX(34px)` (drawer, right), opacity 0, no pointer events. Scrollbars are Helm's quiet overlay (`QSB`), as everywhere.
3. **Foot (`.deck-foot`)**: the **Claude dock**, today's `#claude-drop` in the mock's look: terracotta glass (`rgba(217,119,87,.12)`, inset 1 px ring `rgba(217,119,87,.36)`), radius 13, the 28 px Claude spark, "Drop a folder for Claude" and a subtitle line ("3 recent sessions" from the last `claudeRecent()` result, else "Recent sessions and folders", then the bound key of what a click does). Hover lifts 1 px with the stronger ring. The sidebar shell keeps today's heavy material (`rgba(22,22,30,.66)`, `blur(40px) saturate(180%)`, radius 18, the top specular line); Reduce effects (`html.lite`) works as today.

### 1.2 The deck view: which folders become cards

- **Meta row:** "PROJECTS · N" on the left, the orange "N changed" pill on the right (today's `#chg-count`, the number of projects with changes; no click action, a tooltip says what it counts).
- **One card per project under the root.** A project is a top-level folder of the root (git or not) or a git project found below a grouping folder. A **grouping folder** is a top-level folder that is not a git project and holds git projects (the same test `tfList` uses for "folders that group others", 3 levels at most, never a `SP_SKIP` build folder or a dot folder). A grouping folder is not a card: it is a **section header** in the meta row's style ("WORK · 7") with its projects' cards under it. The user's `C:\Code` is grouped this way (`Personal`, `Work`, `Tools`), so this is needed for the deck to be useful at all (Open question 1).
- **Loose files** at the root are compact rows (the drawer's file rows) in a "Files" section under the cards (Open question 2).
- **Order:** alphabetical inside each section, as the rail sorts (Open question 3).
- **Projects are discovered** from the root's listing plus the search index's project list (the list Nova's tools and the search bar's project menu already use), so a project inside a group shows without the sidebar ever listing that group by hand. A project whose folder is gone leaves the deck by the same rule it leaves the rail (2026-12-07, `repoGone`).

### 1.3 A project card (`.pcard`)

The mock's look exactly: radius 14, padding 11 / 12 / 10, margin 8 under; background a radial wash in the project color from the top left (`color-mix(in srgb, var(--pc) 18%, transparent)`, 26% on hover) over `rgba(255,255,255,.045)`; hover lifts 1 px (240 ms `--spring`) with a project-colored ring and shadow; press scale .985.

| Part | Today's source |
|---|---|
| `--pc` | `projColor(top)` (one color everywhere) |
| 30 px monogram chip | `chipCode(name)` on `--pc` |
| Name and remote marks | the folder name; `rmMarks()` (green ok, red failed, the spinning amber ring while CI runs, `rmSpin` as today) |
| Subtitle | `REPOS[top].branch` with the branch glyph, or "folder" for a non-git folder |
| Right column: server pill | the dev server's live dot and port (`svState`); resting on it shows the server card (`svPaintRail`'s card), a click opens the preview, exactly as the rail dot |
| Right column: changes pill | "N chg" (`repoChanges`); resting on it opens the changes popover (`#gpop`, 300 ms as a project row today); a click steps into the drawer |
| Left accent bar (`.has-win`) | 3 px bar in `--pc` with its glow while the project has a window on the board (`tileProj`) |
| Foot: Needs you | the amber "✻ Needs you" mini-stat while a Claude window in the project waits (`ckWaiting`, by `repoFor(t.cwd)`) |
| Foot: windows | "● N shell" for the project's terminals and, the builder's call extending the mock minimally, "✻ N Claude" for its Claude windows that are not waiting; "Idle on board" when it has none |
| Foot: quick actions | on hover, "✻" (`openAgent(top)`) and ">_" (a terminal in `top` with the default shell) |
| Right-click | today's folder menu for the project row (Claude here, the shells, dev server, Ship, Show in Explorer, Clone into, New file, New folder, Rename, Delete, Copy, Cut, Paste) |

Cards take part in the selection (`SEL`): Ctrl+click toggles, Shift+click takes a range, a selected card has the blue `.sel` ring, so copying, cutting, deleting or dragging several projects works as several rows do today. A card is a drag source (`application/x-canvas-path`, the whole selection in `application/x-canvas-paths`) and a drop target (the project's top folder, the `over` ring).

**Hover pings its windows.** Resting 150 ms on a card gives the project's board windows a project-colored ring and glow (`.tile.deck-hl`: a pseudo-element's opacity, a CSS transition; no transform on windows, so no conflict with window placement), and the other windows are dimmed (`.tile.deck-dim`, the user's answer to Open question 4). Leaving the card takes it off.

### 1.4 The drawer view: one project, one folder level at a time

- **Crumb bar:** the back button ("← Fleet" at the project's root, "← Up" in a subfolder) and the mono path from the project (`nebula-app/src/routes`, ellipsized from the left). A click on a crumb segment jumps to that level (the builder's call; the mock shows one path).
- **Changed files strip** (only at the project's root, only with changes): the orange-tinted box, "CHANGED FILES" and the count, then chips `name M` / `name A` / `name D` / `name ?` (yellow, green, red, gray status). A click peeks the file on its Diff tab (`openPeek(path,{tab:'Diff'})`), a double-click pins it. At most 12 chips, then a "+N" chip that opens the changes popover (`#gpop`) for the whole list.
- **"BROWSE FOLDER"** label, then the folder's rows (`ul#tree`, so the file manager's code and tests keep their element): 32 px rows, the Chips file icons (`fileIcon`), folders tinted with the project color (`--fc`), a folder's change summary on the right ("2 M", "1 A", counted by `updateBadges` as today), the chevron. Changed files keep the M / U / D marks and the edit glow (`glow` keyframes). The 400-row cap and `patchDir` (in-place patching) stay.
- **How deep files are reached:** a click on a folder row steps one level in (the stage does not slide for a step inside the drawer: the rows change in place with a 140 ms fade, the builder's call, so moving down a path is quick); "← Up" or the mouse back button steps out. Faster ways: the changed files strip, Quick find (Spotlight for names, Shift twice), the folder filter (1.6), Show in sidebar from any path menu or a Ctrl+click on a folder link, and following the focused window. All of these step the drawer straight to the folder and select the row.
- **Empty space** in the drawer stands for the current folder (Paste, New file, New folder, the empty-space menu, a drop), as empty sidebar space stands for the root today.

### 1.5 Interactions

| Action | Deck view | Drawer view |
|---|---|---|
| Click | a card steps into its drawer (slide) | a folder steps in; a file peeks after 220 ms (as today) |
| Double-click | nothing extra (a card is stepped into on the first click) | **a folder: nothing extra (the user removed "Claude in that folder", 2026-12-13)**; a file pins (`file.window`, as today) |
| Ctrl / Shift click | select cards | select rows of this level (`selClick`) |
| ✻ and >_ on a card | Claude or a terminal in the project | - |
| Right-click | the project's folder menu | today's file and folder menus |
| Drag | onto the board, a terminal, the Claude dock or a folder, as rows today | the same; resting 600 ms on a folder row while dragging steps into it, resting on "← Up" / "← Fleet" steps out (spring-loaded, the builder's call) |
| Mouse back button (3) | - | Back: up a folder; at the project's root, back to the deck |
| Mouse forward button (4) | re-enters the drawer last stepped out of | steps back into the folder last stepped out of (cleared by any new step in), Explorer's way |
| Backspace or Alt+Left (sidebar focused) | - | Back, as the mouse button |
| Alt+Right (sidebar focused) | Forward | Forward |
| Enter / Space | steps into the focused card | steps into a folder, peeks a file (`side.open`) |
| Arrows, Home, End, Ctrl+A, F2, Delete, Shift+Delete, Ctrl+C/X/V, Ctrl+Shift+N, Ctrl+Shift+I | over the cards | over this level's rows (today's keys, scoped to one level) |

**The mouse back and forward buttons never navigate the page.** A document-level capture listener calls `preventDefault` on `mouseup`, `pointerup` and `auxclick` for buttons 3 and 4 everywhere in Helm (Helm is one page; a back would unload it in the demo and the website's demo), and acts as Back or Forward only while the pointer is over `#side` or the rail peek. The browser's back gesture (a touchpad swipe, the BrowserBack key, Alt+Left with no sidebar focus) is caught with a history sentinel: at start the page pushes one same-URL state; a `popstate` pushes it again and, with the pointer over the sidebar, runs Back. In the app the WebView2 swipe navigation is turned off where Tauri exposes the setting; the sentinel covers the rest.

**A double-click right after a step does nothing in the new level:** clicks with `e.detail > 1` and clicks within 300 ms of a step are ignored by rows and cards, so the second click of a fast double-click never opens whatever row slid under the pointer.

**Selection is per level:** stepping clears it, as Explorer does; the clipboard (copy, cut) is kept across steps and views.

### 1.6 Quick find and the folder filter

- The head's search button opens a filter field over the stage (today's `#tsearch` input, same look as the root pill). In the deck view it filters cards and group headers by name; it also lists folder matches deeper inside projects (today's `TF.dirs`, 3 levels, listed from disk each time it opens), each as a row "project / path" that steps the drawer straight there. In the drawer view it filters the current level. Esc clears and closes it.
- The tooltip reads "Find a folder (Shift twice searches all files)"; Shift twice keeps opening Spotlight's file names as today. The mock's tooltip "Quick find (Shift twice)" is read this way so neither search is lost (Open question 5).

### 1.7 Today's sidebar functions and where each one goes

| Today | In the Fleet Deck |
|---|---|
| The tree of the root, folders opening in place | the deck (projects) plus the drawer (one folder level) |
| `Helm` header text, collapse button | the app has no title in the sidebar (the top bar has it); the collapse-to-rail button becomes a 30 px head button at the head's left end (Open question 6); Ctrl+B and the sidebar menu as today |
| Root input (`#root-in`) | the root pill; a click turns it into the same input (Enter sets the root, `side.root`; Esc cancels) |
| "Files" section, change count, folder search | the meta row's "N changed" pill; the search button (1.6) |
| Follow focused window (`sideFollow`, `sideReveal`) | see Open question 7; recommended: in the deck view the focused window's card gets a subtle ring and scrolls into view; with a drawer open, the drawer steps to the window's folder and selects the row (today's reveal, same 4 s guard after the user touched the sidebar) |
| Show in sidebar (`sideShow`), Ctrl+click a folder link | steps the drawer to the folder, selects the row; brings a hidden sidebar back first (2026-12-07 ruling kept) |
| `focusProject` / `openProject` (popovers, rail chip, gpop "+N more") | step into that project's drawer |
| Multi-select file manager, Explorer clipboard, drag and drop, rename, delete, new file and folder, clone | unchanged code on the drawer's rows and the cards (`SEL`, `selItems`, `transferInto`, `deleteItems`, `startRename`, `newFileIn`, `newFolderIn`, the clone dialog) |
| Git badges (M, U, D, folder dots, branch pill, change count) | drawer rows and folder summaries; card branch and "N chg"; the changed files strip |
| Project colors (`projPaint`, `--fc`) | `--pc` on cards, `--fc` on drawer folder icons |
| Dev server marks on project rows | the card's server pill (same card and preview) |
| Remote marks (`rmMarks`) | on the card's name line |
| Claude drop zone and popover | the Claude dock footer; `#cpop` opens above it as today |
| Machine strip in the demo's sidebar foot | above the Claude dock in the demo (the app shows it in the top bar) |
| Rail, rail peek | unchanged; the peek carries `#side-full`, so it shows the deck, stepped into the chip's project |
| Hidden sidebar, arrow tab | unchanged |
| Demo header buttons (Settings, Keyboard shortcuts, Control center) and "Helm" (the easter egg's way in, round 26) | in the deck head, demo only, before the root pill: "Helm" then the three buttons (the mock spec's own note) |

### 1.8 Nova's effects on sidebar rows

The looks stay exactly as picked (rounds 51 A, 55 B, 58 B); only what counts as "in sight" and the anchors follow the drawer:

- A row is in sight when the drawer shows its folder level and the row is in the list's view. A deleted or moved row in another level is "not in sight" (today's rule for a closed folder): the black hole plays where Nova is (or at the hub, Part 2) and the row just goes.
- The move or copy anchors (`novaMvAnchor`): the target folder's row in this level; a target deeper in this level's folder: that folder's row; a target above or outside: the crumb bar's back button; with the deck view showing: the project's card; the sidebar hidden or on the rail: the NOVA AI or hub ring only, as today.

---

## Part 2: The Nova hub

### 2.1 Anatomy (the mockup's values, scaled by `--k`)

- **The dock (`#hub`)** sits flush on the board's bottom edge, centered on the board (Open question 8), 54 px tall, radius 16 16 0 0, the heavy glass (`rgba(26,26,34,.72)`, `blur(40px) saturate(180%)`, the top specular, a shadow upward). A grid of three columns `1fr 104px 1fr`, so the hub stays in the middle and the wings stay equal; its width is its content's (max-content), at most the board's width less 16 px.
- **Left wing (the windows):** the grip at its left end, the summary ("2 working" or "All idle"), the window buttons, a separator, the Files dropdown, then **Layouts** and **Drift** as icon buttons (their names in the tooltip). In the demo the cockpit pills (today in the bar there) follow the window buttons. A background clone's button (round 46 B) sits before Files, as in today's bar.
- **The hub (`.hub`)**: an 80 px round glass button, its bottom 7 px above the board's edge (so it rises above the dock's top edge), a soft gold radial wash and a gold hairline ring (`rgba(255,200,60,.26)`; hover `.55` with a gold glow). Inside it, Nova at rest (2.3).
- **Right wing (what Nova shows):** her chips in one row, in round 65 B's slim form (`sm`), same chips and order as today, then the "+N" tray of hidden chips.
- The bar's "1 needs you" text is gone: the amber window button and the top bar's Needs you pill say it (the demo's pill sits in the left wing).

### 2.2 The left wing

Everything today's bar does, unchanged in behavior: amber while Claude waits, the rich status card on hover (round 7), a click brings the window forward with a ping, Ctrl+Shift+1 to 9 in the bar's order, minimized windows dimmed with a mark (the genie goes into their button), Files as a dropdown (opening upward), a right-click on a window button gives Show, Minimize, Fold, Close and the layouts. `renderStrip`, `stripState`, `ckDot`, `ckSum` keep writing into the same `#strip` element, which the hub holds as its left wing (so code and tests that find `#strip` keep working).

**When it does not fit:** a wing may be at most half of the board's width less half the hub and 8 px. Over that, buttons scale down (today's `fitStrip` steps of `--ss`, to 0.75), then labels drop to the glyph and the number (the full name in the tooltip), then the last buttons go into a "+N" button at the wing's end that lists them as a menu (each row as its button). The right wing does the same with its chips (slim, then into the tray).

### 2.3 Nova in the hub: at rest, rising, settling

- **At rest** Nova sits small inside the hub: the same swarm, drawn at a 96 px box (8 px over the hub's edge on every side, as the mockup's canvas), with a fixed dot share (`NOVA_HUB_N`, 1,200), her heart, glow and morphs as always, under the rest rules (30 frames a second at rest, nothing while Helm is unfocused at rest, nothing while hidden). Only the hub button takes the mouse: a click talks (the same as NOVA AI and Ctrl+Shift+Q), a right-click opens Nova's menu (`novaMenu`: What Nova did, show on the board, the cards by hand, hide the chips). No drag and no wheel at rest.
- **While she talks she rises:** when a talk starts (the microphone opens, or the demo's talk starts) she flies out of the hub to full size above the dock, centered over the hub; when the talk has ended and she is back to resting, she settles back into the hub after 1.5 s. A spoken cue outside a talk (Speak mode, round 70 A) rises her the same way while she speaks. During the talk the hub shows the red ring (`.out`, `rgba(255,69,58,.8)` with its glow) and the gold "NOVA" label at its foot; its small swarm fades out (260 ms). Only buttons turn red, never the swarm (round 43 A).
- **The rise and the settle are the gather flight** (round 43 A: dots leave on curves with their staggered delays, shrink to 35%, 1.25 s), retargeted: its button point is the hub's center instead of NOVA AI. So no new animation is added; at the end of a settle the hub's land ring plays as NOVA AI's does today.
- **Risen size and place:** her saved size (`NOVA.want`, 420 to 1280, round 34) fitted by `novaSizes` to the room above the dock; the ball centered over the hub, its lowest point a caption's height plus 12 px above the dock's top (`novaKeep` with the dock's top as the floor). The wheel over her resizes as today and saves `want`. No drag while risen (she belongs to the hub; "Show on the board" is the way to a free Nova).
- **Captions** sit between the risen ball and the dock (`novaCapFit` with the dock's top as its floor); placed at once, their fade as today. The "Show what you and Nova say" switch, notices, Hebrew right to left: unchanged.
- **Settings > Nova > "Show Nova on the board"** keeps its switch and key (`SET.novaShow`, Ctrl+Shift+Y `app.nova`) with a new meaning in docked mode: on, Nova is the free, full-size Nova of today (drag, wheel, her saved place); the hub then shows the gold ring and "NOVA" label with no swarm, and a click on it talks. Off, Nova lives in the hub. Ctrl+Shift+Y flies her between the board and the hub (the same gather flight). In floating mode (2.6) the switch means what it means today (on the board, or hidden into NOVA AI).
- **The tour's Nova step** (`novaHold`) rises her for the step and settles her after.

### 2.4 The right wing: chips and cards

- `NS.el` (the dock of round 65 B) lives in the right wing in docked mode (a new edge value `hub`); its chips, order, slim form, gold ping and dot, tray, chip menus, drag to reorder and hide single chips work as today. The dock's own edge choice, free place and snap outline apply only in floating mode; the saved edge is kept for it.
- **Hide the chips** (Ctrl+Shift+, `nova.dock`, the tray menu, Nova's menu): in docked mode the right wing collapses with the dock's own FLIP glide (`nsFlip`) and the dock narrows; the hide tab is not drawn (the hub's menu and the key bring them back). This replaces the slide-to-the-edge and the tab in docked mode only (see "Rulings this changes").
- **A card opens straight above its chip:** centered on the chip, its bottom 38 px above the dock's top, clamped 8 px inside the board. Cards still move by the head and resize by the corner, and a card the user moved keeps its place (`geo`). Opening a card that is not pinned and not moved closes the other such card (the mockup's one-at-a-time), pinned, moved and live cards stay (Open question 9). `nsLayout`'s lanes become "above the dock", flowing around the risen ball and captions and the user's cards.
- Everything else of the surface (the `show` tool, every kind, What Nova did's words, approvals on cards) is unchanged.

### 2.5 The board under the dock

- The dock reserves its height at the board's bottom: fill (the green light), the five layouts, the clamps that keep windows on the board (`pullIn`, `clampAll`) and new windows' default places end at the dock's top. A window can still be dragged lower; the dock stays above it as the bar does today. Session places (2026-11-30) are not rewritten by this, as a smaller board never rewrites them (Open question 10).
- **The cockpit and What Nova did** (right side, 2026-12-13) end 12 px above the dock's top in docked mode instead of at the board's bottom, so they never cover the right wing (Open question 11). Their slides are unchanged.
- **Drift:** its button is the left wing's icon; the dock is no island (as the bar today); starting it folds the sidebar as today.
- **Key tips:** the window buttons carry 1 to 9 on their top edge as today; the legend sits above the dock.
- **Full screen:** the dock stays at the bottom; the top bar's rules are unchanged.

### 2.6 Docked or floating: "Float the bar" keeps today's look

- **Docked (the new default):** the hub as above.
- **Floating:** exactly today's layout: the bar floats, moves and resizes (`placeStrip`, `fitStrip`, `canvas-terminal-strip`, centered on the whole window until moved), Nova's dock sits on its saved edge with its tab, snap outline and slide, Nova is free on the board or hidden into NOVA AI by "Show Nova on the board".
- **Switching:** the hub's right-click menu has "Float the bar" and "Dock size" (Small, Normal, Large: the wings' `--ss` 0.85, 1, 1.15); dragging the grip up past 24 px floats it too. The floating bar's right-click menu gains "Dock to the edge". The mode is kept in `canvas-terminal-hub` (`{float, size}`).
- **First start after the update:** docked, once, with one toast: "The bar, Nova and her chips are now one dock at the bottom. Right-click it to float the bar." (Open question 12 covers where Nova starts.)
- **Nova turned off** (`SET.nova` off): the hub and the right wing go; the left wing alone stays docked, centered; with no windows either, no dock and no reserve.

### 2.7 Nova's effects with the hub

The effects queue (`NOVA.fx`, `novaFxAdd`, one run at a time) and every look stay as picked. What changes is only the point an effect starts from or lands on when Nova is at rest in the hub:

- Risen (in a talk, which is when she acts) or on the board: the effects play from her full-size self as today (`from:'nova'`).
- At rest in the hub: the variants decided for "Nova hidden" play, with the hub's center as their point (`novaBtnPt` returns the hub's center in docked mode): the black hole's small hole, the close's dots flying into the hub with its land ring, the threads, move, copy and search starting at the hub, the failure's warm ring on the hub, the undo spiral from the hub.
- Floating mode: exactly today (NOVA AI for a hidden Nova).

### 2.8 Both worlds

- **App:** the top bar has NOVA AI, the pills and the machine strip; the deck head has no demo buttons.
- **Demo:** no top bar. NOVA AI stays at the top middle of the page (round 43 A); the cockpit pills sit in the left wing after the window buttons; the deck head has "Helm" and Settings, Keyboard shortcuts and Control center; the machine strip sits above the Claude dock; the scripted talk rises Nova out of the hub and settles her back. File operations stay app only (`SIDE_FILES()`), as today.

---

## Animations: every existing one, and how it is kept (CLAUDE.md: keep every existing animation exactly as it looks)

Kept exactly, no change: the sidebar's width spring and the windows' edge springs; the rail fold and unfold fades; the hidden state's fade and the arrow tab (150 ms, 6 px); the rail peek's scale from the left; the changes popover's slide and nub; the Claude popover's scale, fold chevron (220 ms) and row fades; the Claude drop pulse while a folder is dragged over it (now on the Claude dock footer); the remote marks' spin; the edit glow on changed rows; the drag `over` ring; the inline rename; the peek and pin; the windows' ping, pulse, minimize genie (280 ms, into the left wing's button), the window highlight on jump; the bar buttons' state dots, amber wait, the cockpit's ping on a button, the hover card, the clone button's ring and stripes; key tips and their legend; menus; the flowing links; the cockpit panel's slide; What Nova did's slide (220 / 320 ms); Nova's swarm, morphs, breathing, the speaking jitter, the heart and glow, the bloom; NOVA AI's red pulse and land ring; captions' fades; the chips' FLIP glide, gold ping and dot; the cards' open, fold, close, move and resize; the timer ring; the digest's quiet form (chime, glow, the fading line); Drift.

Kept, with a new target or anchor (the motion itself unchanged):

| Animation | New target |
|---|---|
| Gather flight (round 43 A) | also the rise and settle, with the hub as its point |
| Land ring (`novaLand`) | on the hub after a settle or a close into the hub at rest |
| Failure warm ring (`novaFail`) | on the hub at rest |
| Black hole, close, threads, send shimmer, move and copy, search ripple, undo spiral | the hub at rest as their "hidden" point; sidebar anchors per 1.8 |
| Minimize genie | into the window's button in the left wing |
| Card open (round 65 B) | from its chip above the dock |

Rulings that must change (listed again under "Rulings this changes"): the dock's slide to its edge and its tab, in docked mode, become the right wing's FLIP collapse.

New motion, all from the two picked mocks: the deck stage's slide (340 ms `--spring`, 220 ms fade), card hover lift (240 ms) and press (.985), the `.has-win` accent glow, the changed chip and Claude dock hover lift, the drawer's in-place level change (140 ms fade), the card hover ring on board windows (CSS opacity transition), the hub's hover glow (220 ms), its swarm's fade while risen (260 ms) and red ring. Reduced motion: the stage, levels and lifts only fade; the flights follow their existing reduced-motion rules (a fade in place).

## Rulings this changes (DECISIONS.md is updated when each is built)

1. "Double-click on a folder opens Claude in it" (Files and Antigravity ideas, 2026-12-05): **removed by the user, 2026-12-13**. The KEYS row `side.term` goes.
2. "The sidebar shows C:\Code (many projects)" as a tree: shown as the Fleet Deck (cards, drawer).
3. "The bar: movable, resizable ... sits in the middle of the whole window": true of the floating bar; the docked hub is centered on the board (Open question 8).
4. Drift "started from its button at the end of the bar": the left wing's icon.
5. Nova "Floating: drag anywhere; the wheel resizes": true on the board; in the hub she rests small and rises while she talks.
6. Round 43 A, hiding gathers into NOVA AI and the captions go under NOVA AI: in docked mode "hidden" is "in the hub" and the gather lands in the hub; captions sit above the dock.
7. Rounds 51 to 58, "Nova hidden: from the NOVA AI button": in docked mode, from the hub.
8. Round 64 / 65, "the dock can be moved to another edge or place; the whole dock can be hidden" with its tab: in docked mode the chips live in the right wing and hiding collapses the wing; edges and the tab stay for floating mode.
9. "What Nova did opens ... with the cockpit's top, right and bottom margins" (2026-12-13): bottom margin above the dock in docked mode (Open question 11).
10. Round 10, the machine strip "in the sidebar's foot" outside the app: above the Claude dock.
11. Round 6 / round 26, the demo's sidebar header with Settings, Keyboard shortcuts and "Helm": the deck head (demo only).

## Performance

- No per-output-chunk and no per-scroll DOM work: the deck's cards are patched in place from `updateBadges` and `ckRender` with a signature per card (as `renderRail` patches chips); a scroll in the stage only asks for a frame (`QSB`).
- The card hover ping toggles one class per window after a 150 ms rest; no layout read per pointer move.
- Hub placement and the cards above their chips are computed on change (a ResizeObserver on the dock, `clampAll`, a chip added or removed), never per frame.
- Nova at rest in the hub draws under the existing rest rules with 1,200 dots; the rise and settle canvas exists only while it flies (round 43 A's rule). Before shipping, idle CPU is measured with `e2e:perf`'s switches (Nova in the hub at rest, Helm focused, 60 s) against Nova hidden, with the user's go (Open question 13).
- The drawer lists one level (the 400-row cap); the deck's project list comes from the search index's list already kept, plus one listing of the root.

## Storage

- `canvas-terminal-hub`: `{float: boolean, size: 's'|'m'|'l', noted: boolean}` (new).
- `canvas-terminal-side`: adds `deck: {view: 'deck'|'drawer', top, sub}` so a restart reopens the same project and level (the builder's call).
- Unchanged: `canvas-terminal-strip` (floating bar), `canvas-terminal-nova` (Nova's board place and size; `shown` = on the board), `canvas-terminal-nova-dock` (chips, order, hidden chips, card geometry; its edge is the floating mode's).

## Logging

Fixed words and counts only: `deck` (`op`: `step`, `back`, `forward`, `filter`; `depth`, `n`), `hub` (`op`: `float`, `dock`, `size`, `rise`, `settle`; `ms`). Never a path, project or folder name, file name or search text.

## Accessibility

Cards are buttons in a list (`role=list`, each `role=button` with its name, branch and state in `aria-label`); the stage's hidden view is `inert`; the crumb's back button names where it goes ("Back to the projects", "Up to src"); the hub is a button ("Nova. Click to talk (Ctrl+Shift+Q)", `aria-pressed` while talking); focus never moves on hover. Reduced motion as above.

## Testing (detail in the plan)

New specs: `e2e/tests/sidebar-folder-dblclick.spec.ts`, `fleet-deck.spec.ts`, `fleet-deck-drawer.spec.ts` (including the mouse back and forward buttons over the sidebar and the no-navigation proof), `nova-hub.spec.ts`, `nova-hub-rise.spec.ts`, `nova-hub-chips.spec.ts`; additions to `nova-effects.spec.ts` (effects from the hub at rest). Area tag `@hub` is new. Both worlds wherever the feature exists in both.

---

## Open questions for the user

Each has a recommendation; the plan builds the recommendation unless the user says otherwise.

**The user's answers (2026-12-13): all 16 as recommended, except question 4.** Hovering a project card rings that project's windows **and dims the other windows** (not "no dimming"). The dimming is an opacity transition on the windows that are not the project's (`.tile.deck-dim`), only while a card is hovered, so it costs nothing at rest.

1. **Grouping folders.** The mock shows the root's own folders as cards, but the user's `C:\Code` holds `Personal`, `Work` and `Tools`, which group projects. Recommended: a grouping folder is a section header with its projects' cards under it, not a card.
2. **Loose files in the root** (the mock's own question). Recommended: a compact "Files" section under the cards, so nothing in the root is out of reach.
3. **Card order** (the mock's question). Recommended: alphabetical, as the rail; "Needs you" shows on the card instead of moving it, so cards never jump under the pointer.
4. **Hover ping** (the mock's question). Recommended: ring and glow on the project's windows, no dimming of the others (dimming terminals costs compositing and darkens text the user may be reading).
5. **The search button.** The mock calls it "Quick find (Shift twice)". Recommended: it opens the folder filter (cards, then deeper folders), and Shift twice keeps opening Spotlight's file names, so neither today's folder search nor Spotlight is lost.
6. **The collapse-to-rail button** has no place in the mock's head. Recommended: a fourth 30 px round button at the head's left end (Ctrl+B and the menu still work).
7. **Follow focused window** (the mock's question). Recommended: in the deck view only a subtle ring on the card (and scrolled into view); with a drawer open, the drawer steps to the window's folder as today's tree reveals it, with today's 4 s guard.
8. **Centered on the board or on the window.** DECISIONS (2026-12-02) centers the bar on the whole window; the mockup centers the dock on the board. Recommended: the board, since the dock is part of the board's edge (the floating bar keeps the old rule).
9. **One card at a time.** The mockup closes the open card when another chip opens; today several cards can be open in lanes. Recommended: one unpinned, unmoved card at a time above its chip; pinned, moved and live cards stay open.
10. **The space under the dock.** Recommended: fill, the layouts and the clamps end at the dock's top, so no window hides under it; a window can still be dragged lower.
11. **The cockpit and What Nova did over the dock.** Recommended: in docked mode both end 12 px above the dock instead of at the board's bottom, so the chips stay reachable.
12. **Where Nova starts after the update.** Users who keep Nova shown on the board today (the user does) would see her stay on the board. Recommended: move her into the hub once with the first-start toast; "Show Nova on the board" (Ctrl+Shift+Y) brings her back out.
13. **Nova animating in the hub at rest** costs frames while Helm is focused (today a hidden Nova costs nothing). Recommended: animate as the mockup does under the rest rules (30 frames a second, nothing while unfocused, 1,200 dots), and measure it before shipping; if it costs more than 3 points of one core over hidden, show a still frame at rest instead and ask.
14. **The Claude dock's key.** The mock's subtitle says Ctrl+Shift+A (a new Claude window), but a click on the zone opens the Claude list (Ctrl+Shift+L). Recommended: show the key of what the click does (the list's key, as bound).
15. **The old tree.** Recommended: no permanent setting; the tree stays behind a build flag only until the user has used the deck, then its code goes (one look, as with the artifact).
16. **The mouse forward button.** Recommended: yes, Forward steps back into the folder last stepped out of (cleared by a new step in), as Explorer does.
