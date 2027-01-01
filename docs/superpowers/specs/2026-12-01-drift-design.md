# Drift: a game behind the windows (design)

> **Replaced 2026-12-31** by [the 3D boat race](2026-12-31-drift-boat-race-design.md). The game described here and its code are gone.

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The game's code is part 770 with its tests in [drift.spec.ts](../../../e2e/tests/drift.spec.ts). "Helm" is now Nova. Starting a round hides the sidebar completely since 2026-12-14 instead of folding it to the rail, and Drift's button moved with the bar into the dock's left wing ([DECISIONS.md](../../DECISIONS.md), "The Nova AI hub"). Built from [the Drift plan](../plans/2026-12-01-drift.md).

Date: 2026-12-01. Picked design: `mockups/round19/1-drift.html` (round 19, variant 1).

## Why

The user often just watches Helm while agents run. Drift gives them something to do with the mouse in that time, on the board itself, behind the windows, without taking the keyboard from the terminals and without hiding when an agent needs them.

## What it is

The board turns into open water and every visible window is an island. A small boat follows the mouse while the user holds the button on open water. Glowing lights float in the open water; sailing through one scores a point and a new one appears elsewhere. A round lasts 60 seconds. The best score is kept.

Look and feel are the mockup's: dark blue water with slow wave arcs, a sand-colored shore band and a pulsing foam ring around each island, a wake behind the boat, gold glowing lights with a burst on pickup, foam when the boat bumps an island, a dashed line from the boat to the pointer while steering. The HUD is the mockup's glass pill at the top center of the board: name, lights, time left, best, a hint, Pause; after a round: score, best, Play again.

## Goals

- Mouse only. The game never takes keyboard focus; typing keeps going to the focused terminal.
- Pauses itself the moment a Claude window is waiting on the user (`ckWaiting()` not empty): the board dims, a card says which window is asking with a Go to it button (`jump(t)`). Once nothing is waiting, the card changes to Answered / Resume. Resuming is always the user's click.
- Islands are live: moving, resizing, opening, closing, folding or minimizing a window changes the water at once.
- Works in the app and in the demo.

## Non-goals

- No sound, no levels, no leaderboard, no other games (round 19's other variants were not picked).
- No automatic start.

## Anti-goals (a failure even if it works)

- Any cost while the game is off: no canvas, no loop, no listeners beyond the toggle.
- Any cost while Helm is unfocused, hidden or minimized: the loop stops (same rule as `mcLevel()` and the cockpit timers).
- Per-frame DOM work, or touching the existing animations (springs, links, glows) in any way.
- Stealing clicks from windows, the bar, menus or popovers.
- Logging anything beyond on/off and round end with a score count.

## Starting and stopping

- A Drift button at the end of the bar (`renderStrip`), after the Files dropdown, lit while the game is on. The bar shows even with no windows open while the game is on (otherwise there is no button to stop it; the shortcut also works).
- A shortcut, Ctrl+Shift+G by default, in the `KEYS` table as a rebindable entry (`def`, `HKB`), run through `hkKey`, with the `/* keys: ... */` comment on its handler.
- Starting folds the sidebar to the rail if it is open (`sideAim` path, the same as Ctrl+B) and remembers that it did; stopping unfolds it only if Drift folded it and the user has not changed the sidebar since.
- On/off is not remembered across restarts (Helm always starts with the game off). The best score is: `canvas-terminal-drift` in `store`.

## How it is built (decided)

- One `<canvas>` inside `#board`, first child, under `#links` and every tile, created when the game first starts and removed when it stops. It covers the visible board area even when the board scrolls (`board.scroll`), and island rects are measured in the same visible coordinates.
- Pointer: the canvas gets pointer events only on open water, which falls out of the stacking order (tiles, the bar and overlays sit above it). Board-level handlers that react to empty-board clicks (the board right-click menu, deselect, rubber-band or whatever exists today) must keep working: left-button press on the water steers, right-click still opens the board menu.
- One `requestAnimationFrame` loop owned by the game, running only while the game is on, Helm has focus and the page is visible; restarts on focus/visibility. Frame step is capped (the mockup caps at 50 ms).
- Islands come from `tiles` that are not `away(t)` (not folded, not minimized), using their board rects, read once per frame (or cached and invalidated on tile changes; builder's choice). Watch tiles count as islands too.
- Physics, spawn rules, collision push-out and drawing follow the mockup's code (`mockups/round19/1-drift.html`), scaled by `--k` where sizes are in px (boat, light radius, HUD).
- Reduced motion (`RM`): the water's wave arcs and the island foam ring stand still; the boat, lights and bursts still move (they are the game).
- Reduce effects (`html.lite`): the HUD and pause card drop backdrop blur like other glass.
- The canvas follows the board size through the board's existing ResizeObserver or its own; device pixel ratio respected.

## Tests

- `e2e/tests/drift.spec.ts`, tagged `@app` and `@demo` plus a new area tag `@drift` (added to `e2e/areas.json` `areas`, with a `html.regions` anchor for the Drift block in helm.html).
- Cover: the bar button and the shortcut start and stop it; starting folds an open sidebar and stopping restores it; no canvas and no loop while off; the loop stops on blur; a waiting agent (fake Claude) pauses it and shows the card, Go to it jumps to that window, Resume needs a click; typing into a terminal while the game runs reaches the terminal; right-click on the water still opens the board menu; best score survives a reload.
- The keys table check in `settings-sheet.spec.ts` must pass with the new entry.

## Docs

- `CHANGELOG.md` `[Unreleased]`: an Added entry.
- `docs/DECISIONS.md`: round 19, what was shown and that Drift was picked.
- `CLAUDE.md` architecture: a short Drift paragraph (names: the toggle, the loop rule, the canvas).

## Calls made after the builder check (mine, for the user to check)

- **Pause look:** only the water dims; windows stay bright and usable, so the user answers Claude in place. The pause card takes the HUD's place at the top center.
- **HUD and card layer:** above the windows, like the bar (small, top center). Accepted: it can cover a sliver of a window's top edge.
- **Blur or hidden:** the round freezes silently (the timer runs on the capped frame step, not wall-clock time) and continues on return. No card.
- **No open water:** a light that has no free spot is skipped and retried a second later. The boat starts at the open spot nearest the bottom center. A window dropped or resized over the boat pushes it out (the mockup's push-out runs every frame).
- **Steering over a window:** pointer capture on the canvas keeps steering while the held pointer crosses an island, until release.
- **Pause precedence:** a waiting agent's card wins over the user's Pause and the round-over view; Resume goes back to what was there before.
- **Board clicks:** the right-click menu on empty board widens its target check to accept the canvas, so it still opens on the water.
- **Double-click (user's decision, 2026-12-01):** while Drift is on, double-clicking the water does nothing (no new terminal; `win.board-dbl` is suspended). The + button and the right-click menu still open terminals. Add this to the tests.

## Left to the builder

- Function and state names (prefix suggestion: `dr`).
- Exact HUD markup, as long as it matches the mockup.
- Caching strategy for island rects.
- Whether the round timer pauses while the pause card is up (it should: a paused game is fully frozen).
