# Shortcuts for (almost) everything, and seeing them (round 39 B)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The current keys are the `KEYS` table in [part 060](../../../page/script/060-keyboard-shortcuts-one-table.js), not the tables below: keys were added and changed since. The hold-Ctrl tips are in [part 070](../../../page/script/070-hold-ctrl-key-tips-round-39-b.js). A new shortcut follows the `KEYS` rule in [CLAUDE.md](../../../CLAUDE.md). Steps: [the plan](../plans/2026-12-06-shortcuts.md).

## Why

Helm has about 50 shortcuts, but many actions are mouse-only, and many shortcuts are invisible: the bottom bar, its right-click menu and the window lights show no keys. The user wants nearly every action on a key, every key visible, and every key listed in Settings > Keyboard shortcuts. A full, named list of actions is also what Nova's later tools will call (phase 3): Nova runs an action by its id, it never presses keys.

## Goals

- Every frequent or occasional action has a shortcut (the list below); rare ones (bar position, bell mute, Android, update card, Drift HUD) stay mouse-only.
- Every shortcut is visible in three places: the control's tooltip, the menu item's right column, and the hold-Ctrl key tips (round 39 B).
- Every shortcut is listed in Settings > Keyboard shortcuts, and a test fails when a key handler serves an id that is not in `KEYS`.
- Hints follow rebinding: a changed shortcut shows its new keys everywhere (today only the New terminal button does).
- One action list: `KEYS` (id, label, binding) plus `HK_RUN` (id -> run) is the registry. New actions are added there, so Nova phase 3 can run any of them by id.

## Non-goals and anti-goals

- No shortcut types an answer into Claude (the Claude Code integration rule): answering stays a click or a key on a cockpit button.
- No key a terminal needs (Ctrl+letter, Alt+letter, bare F-keys) is taken while a terminal has the keys.
- No per-frame or per-scroll DOM work for the key tips.

## Round 39 B: hold Ctrl

- Holding Ctrl alone for 500 ms shows a key tip on every visible control that has a shortcut: a small keycap with only the last key (X, D, the Enter arrow, 1 to 9). Blue keycap = Ctrl+Shift+key, green = Ctrl+key, purple = Shift-based. Releasing Ctrl, any other key, a click or a pointer down hides them at once.
- Positions are measured once when they appear (and on resize while shown); nothing runs while Ctrl is not held.
- Window lights: the tips sit just below the lights (X, D, Enter arrow). Bar window buttons: 1 to 9 at the button's right end.
- The bar shows the legend while the tips are up: "Blue Ctrl+Shift, green Ctrl".
- A Settings > Appearance switch "Hold Ctrl to show shortcut keys", on by default (my call).
- Holding Ctrl to Ctrl+drag in the sidebar never shows the tips (pointer down cancels).
- Reduced motion: the tips fade only, no scale.

## Tooltips and menus

- One helper `hkTip(id)` returns the label plus the current keys (`hkName(hkGet(id))` for rebindable ones, `keyText(k)` for fixed ones). Every control with a shortcut carries `data-key="<id>"`; `hkApply` refreshes all their tooltips (`data-kbd` for the top bar's tip, `title` elsewhere) after a rebind.
- The window lights get tooltips (Close, Minimize, Fill the board) with their keys.
- The bar's right-click menu shows keys for Arrange (Grid ... Focus), Minimize, Fold, Close, Fold all / Unfold all; the board's right-click shows `win.claude`; the sidebar's Paste shows Ctrl+V.
- Drift, Nova (Settings switch and the sphere's tooltip), Machine's "Open Control center", Running and Ship pills, and the `agent.inbox` key get their hints.

## New shortcuts

All rebindable (`def:`), all free combos that xterm does not send (Ctrl+Shift+letter, Ctrl+Shift+F-key):

| id | Keys | Action |
|---|---|---|
| `win.foldall` | Ctrl+Shift+F6 | Fold all windows, again to unfold all |
| `claude.list` | Ctrl+Shift+L | Open the recent Claude sessions list |
| `win.git` | Ctrl+Shift+K | Open the front window's git menu |
| `win.mockups` | Ctrl+Shift+O | Open the front window's project mockups in the preview window |
| `ship.open` | Ctrl+Shift+S | Open the Ship sheet |
| `agent.servers` | Ctrl+Shift+P | Cockpit at its Servers tab |
| `side.focus-list` | Ctrl+Shift+E | Move the keys into the sidebar file list |
| `win.talk` | Ctrl+Shift+U | Talk to Claude (dictation) in the front Claude window |
| `nova.talk` | Ctrl+Shift+Q | Talk to Nova (same as a click on Nova; shows Nova first when hidden) |

Fixed, scoped keys (no `def:`; only where the scope has the keys, never inside a terminal):

| id | Keys | Where |
|---|---|---|
| `file.view` | Alt+1 / Alt+2 / Alt+3 | Peek or file window: Preview / Edit / Diff |
| `file.pin` | Ctrl+Enter | Peek: pin it as a window (search results already do this) |
| `file.app` | Ctrl+O | Peek or file window: open in its app (app only) |
| `prev.reload` | F5 | Preview window with focus: reload the page |
| `prev.nav` | Alt+Left / Alt+Right | Preview window: back / forward |
| `app.sections` | Up / Down | Settings and Control center section lists |
| `agent.tabs` | Left / Right | Cockpit tabs |

## Approaches considered

1. **Registry from `KEYS` + `HK_RUN` (picked):** extend the existing table and run map; hints read the table. Smallest change, one source of truth, already enforced by the `keys:` test.
2. A new `ACTIONS` object replacing both: cleaner names, but rewrites every handler and the Settings screen for no user gain.
3. Hints only (no registry): fixes visibility but leaves Nova nothing to call.

## Left to the builder

Exact DOM hooks for each control, the e2e tests (a `shortcuts.spec.ts` for the new keys, the hold-Ctrl tips and the rebind-follows-hints check), `e2e/areas.json` tags, CHANGELOG and DECISIONS entries (round 39 = B).
