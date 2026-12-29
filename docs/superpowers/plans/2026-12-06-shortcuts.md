# Shortcuts for (almost) everything Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The key lists here were the starting point. Today's keys are in [part 060](../../../page/script/060-keyboard-shortcuts-one-table.js), and [settings-sheet.spec.ts](../../../e2e/tests/settings-sheet.spec.ts) checks that each handler names the keys it serves. The keys that act only in one place are in [part 200](../../../page/script/200-scoped-keys-they-act-only-where-their-sc.js), the hold-Ctrl tips in [part 070](../../../page/script/070-hold-ctrl-key-tips-round-39-b.js). Design: [the shortcuts](../specs/2026-12-06-shortcuts-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nearly every Helm action gets a shortcut, every shortcut is shown (tooltips, menus, hold-Ctrl key tips) and listed in Settings > Keyboard shortcuts, and hints follow rebinding.

**Architecture:** `KEYS` (helm.html ~2770: id, label, `k` fixed keys or `def` rebindable default) plus `HK_RUN` (~7669: id -> action) stay the one registry. A helper reads a control's `data-key` id and writes its hint; `hkApply` refreshes all hints after a rebind. Key tips are one overlay built only while Ctrl is held.

**Tech Stack:** helm.html (inline CSS/JS, no build), Playwright e2e in `e2e/` (written per task, run only before a rebuild, per CLAUDE.md).

**Spec:** `docs/superpowers/specs/2026-12-06-shortcuts-design.md` (round 39 B; mockup `mockups/round39/b-hold.html`).

## Global Constraints

- Every handler names the ids it serves in a `/* keys: ... */` comment; `e2e/tests/settings-sheet.spec.ts` checks they match `KEYS`. A new or changed shortcut updates both.
- No combo a terminal needs while a terminal has the keys (`hkTermNeeds` ~2929); new rebindable ones are Ctrl+Shift+letter / Ctrl+Shift+F-key, validated by `hkCheck` (~2944) like the others.
- No shortcut types an answer into Claude; answers stay a click or a key on a cockpit button.
- Performance: no per-frame, per-scroll or per-output DOM work; key tips measure positions only when they appear (and on resize while shown).
- Keep every existing animation exactly as it is. Key tips: fade + scale(.9 -> 1), 150 ms `cubic-bezier(.23,1,.32,1)`; reduced motion: fade only.
- Both worlds: everything works in the demo except app-only actions (`app:true` in KEYS, behind `IN_TAURI`).
- `localStorage` only through `store.get/set`; new setting key `canvas-terminal-keytips` ('0' = off; default on).
- User-facing text: no em or en dashes, no emojis. Log only states and counts, never typed text, titles or paths.
- Every task adds its CHANGELOG line under `## [Unreleased]`; `e2e/areas.json` stays current (new spec gets area tags; `npm run check:tags` passes).
- Commits: local on master, plain messages, no AI attribution line, never push, never branch. Never touch `models.html`.
- E2e tests are written, not run (the user's rule: only before a rebuild). Each task checks the page script parses: `node -e "..."` extracting the inline script of helm.html into `new Function` (use the same check the previous tasks used: `node e2e/tools/parse-check.mjs` if it exists, else an inline equivalent) and `cd e2e; npm run check:tags`.

## Review Focus

1. Holding Ctrl while typing Ctrl+C / Ctrl+V slowly in a terminal: tips may flash but must vanish on the second key, and the key still reaches the shell.
2. Rebinding a shortcut, then hovering its control: the tooltip, menu column and key tip show the new keys, never the default.
3. A new shortcut pressed with no front window / no Claude window / no project folder: a toast says why, nothing throws.
4. Alt+1/2/3 and Ctrl+O inside a peek while a terminal elsewhere is focused: they act only when the peek or file window has the keys.
5. Window lights' new tooltips must not delay or block a click on them; the hold-Ctrl overlay never takes pointer events.

---

### Task 1: Hints from the registry

**Files:** Modify `helm.html`; Test `e2e/tests/shortcut-hints.spec.ts`; `e2e/areas.json`; `CHANGELOG.md`.

**Interfaces:** Produces `hkTip(id) -> string` (label + " (" + keys + ")"), `hkKeysOf(id, n?) -> string[]` (current keys as caps; `n` fills the digit of `win.jump`), attribute `data-key="<id>"` (and `data-key-n` for window numbers) on every control with a shortcut, `hkHints()` called from `hkApply` and after bar/menu renders.

- [ ] Write the failing tests: `hints show the keys` (bar right-click menu items Grid..Focus, Minimize, Fold, Close, Fold all show `Ctrl+Shift+F1`.. in the `.mi` right column; window lights have titles `Close (Ctrl+Shift+X)`, `Minimize (Ctrl+Shift+D)`, `Fill the board (Ctrl+Shift+Enter)`; bar window button title ends `(Ctrl+Shift+1)`); `hints follow a rebind` (rebind `win.close` to Ctrl+Shift+W through Settings > Keyboard shortcuts, then the close light's title and the bar menu's Close show `Ctrl+Shift+W`; reset restores).
- [ ] Implement: `hkKeysOf`/`hkTip` from `hkGet`/`hkName` (rebindable) or `keyText(k)` (fixed); `data-key` on: top bar Settings / Shortcuts / Control center, `#set-btn`, `#keys-btn`, `#cc-btn`, rail buttons, `#side-btn`, `#rail-show`, `#new-btn`, `#drift-btn`, window lights (`makeWindow` ~5551), bar window buttons (`renderStrip` ~6414 via `stripTitle`), cockpit pill and Hide, Needs-you pill, Machine "Open Control center" (~12879), Settings "Show Nova on the board" row, Nova sphere tooltip. Replace the hard-coded key text in those titles/`data-kbd` with `hkTip`. `renderMenu` items: pass the 5th `sub` from `hkKeysOf` for the bar menu (~6508: Arrange items, Minimize, Fold, Close, Fold all/Unfold all), board menu "Claude here" (`win.claude`), sidebar Paste (`Ctrl+V`).
- [ ] Parse check + `check:tags`; commit `Shortcut hints: every control and menu item shows its current keys`.

### Task 2: The new rebindable shortcuts

**Files:** Modify `helm.html`; Test `e2e/tests/shortcuts-new.spec.ts`; `e2e/areas.json`; `CHANGELOG.md`; `docs/ARCHITECTURE.md` (keys paragraph).

**Interfaces:** Consumes Task 1's `data-key` / `hkHints`. Produces KEYS entries with `def:` and HK_RUN entries:

| id | def | area in KEYS | action (existing code to call) |
|---|---|---|---|
| `win.foldall` | `Ctrl+Shift+F6` | Windows | all unfolded -> fold all (bar menu ~6513 logic); all folded -> unfold all |
| `claude.list` | `Ctrl+Shift+KeyL` | Claude list | open the recent sessions popover (the `#claude-drop` / `#rail-claude` click path ~8239-8276) |
| `win.git` | `Ctrl+Shift+KeyK` | Windows | `wgMenu(front)` (~10500); toast `No git repository in this window` when it has none |
| `win.mockups` | `Ctrl+Shift+KeyO` | Windows | the front window's mockups button action (~9396); toast `No mockups folder in this project` |
| `ship.open` | `Ctrl+Shift+KeyS` | Agents | `openShip()` (~10800) |
| `agent.servers` | `Ctrl+Shift+KeyP` | Agents | `ckPanel(true,true); ckTab('servers')` (~9508/9516) |
| `side.focus-list` | `Ctrl+Shift+KeyE` | Sidebar | focus the sidebar file list's highlighted row (unfold the sidebar first if folded) |
| `win.talk` | `Ctrl+Shift+KeyU` | Windows | `micClick(front)` (~8696) when front is a Claude window; toast `Talk works in a Claude window` |
| `nova.talk` | `Ctrl+Shift+KeyQ` | App | show Nova if hidden, then `novaOnTalk()` |

Labels (`d`) in KEYS: `Fold all windows, again to unfold them`, `Open the recent Claude sessions`, `Open the front window's git menu`, `Open this project's mockups`, `Open Ship`, `Show the dev servers`, `Move the keys into the sidebar file list`, `Talk to Claude in the front window`, `Talk to Nova`. Each `s` line says "Works from a terminal too" (all are Ctrl+Shift+letter, which xterm does not send).

- [ ] Write the failing tests (one per id, demo and app projects where the feature exists): pressing the default combo does the action; `settings-sheet` lists all nine; with no front window the toast shows. Plus `every handled key is listed`: extend the existing keys-comment check so a `keys:` id missing from KEYS fails (if it already does, add a test name that says so).
- [ ] Implement KEYS + HK_RUN + `keys:` comments; each control that does the same action gets `data-key` (Task 1).
- [ ] Parse check + `check:tags`; commit `Nine new shortcuts: fold all, Claude sessions, git menu, mockups, Ship, dev servers, sidebar, talk to Claude, talk to Nova`.

### Task 3: Scoped keys

**Files:** Modify `helm.html`; Test `e2e/tests/shortcuts-scoped.spec.ts`; `e2e/areas.json`; `CHANGELOG.md`.

**Interfaces:** KEYS entries with fixed `k:` (not rebindable), each handler with a `keys:` comment:

| id | k | where it acts |
|---|---|---|
| `file.view` | `['Alt','1','|','2','|','3']` | a peek or file window has the keys: Preview / Edit / Diff tab (~3837); a missing tab does nothing |
| `file.pin` | `['Ctrl','Enter']` | a peek has the keys: pin it as a window (the peek's Pin button) |
| `file.app` | `['Ctrl','O']` | a peek or file window has the keys: open in its app (app only, `app:true`) |
| `prev.reload` | `['F5']` | the preview window has the keys: reload the page (the app's reload stays off elsewhere) |
| `prev.nav` | `['Alt','←','|','→']` | the preview window: back / forward |
| `app.sections` | `['↑','|','↓']` | Settings or Control center section list has the keys: previous / next section |
| `agent.tabs` | `['←','|','→']` | cockpit tabs have the keys: previous / next tab |

- [ ] Write the failing tests: each key in its scope does the action; the same key with a terminal focused goes to the terminal (Alt+1 is not taken).
- [ ] Implement; parse check + `check:tags`; commit `Scoped keys: file view tabs, pin, open in app, preview reload and history, section and tab arrows`.

### Task 4: Hold Ctrl for key tips (round 39 B)

**Files:** Modify `helm.html`; Test `e2e/tests/keytips.spec.ts`; `e2e/areas.json`; `CHANGELOG.md`; `docs/DECISIONS.md` (round 39 = B); `docs/ARCHITECTURE.md`.

**Interfaces:** Consumes `data-key` and `hkKeysOf`. Produces `keyTipsShow()`, `keyTipsHide()`, setting `canvas-terminal-keytips`, Settings > Appearance switch `Hold Ctrl to show shortcut keys` (sub: `Each button shows its key while you hold Ctrl`).

- [ ] Write the failing tests: Ctrl held 600 ms shows `.keytip` for each visible `[data-key]` (count > 0; the close light's tip text `X`, bar window 1 tip `1`, the sidebar fold tip `B` with class `c`); keyup of Control hides them; Ctrl down then `c` before 500 ms shows none; pointerdown cancels; the switch off shows none; a rebind of `win.close` to Ctrl+Shift+W shows `W`.
- [ ] Implement per the spec section "Round 39 B: hold Ctrl": one fixed overlay (`pointer-events:none`), tips built on show from `getBoundingClientRect` of visible `[data-key]` controls (skip hidden, zero-size, off-screen, inside a minimized window), last key only (Enter as the return arrow), classes: Ctrl+Shift -> blue `#0A84FF`, Ctrl -> `c` green `#30D158` (dark text), Shift-only -> `s` purple `#BF5AF2`; lights' tips below the light; bar window buttons' tip at the right end; legend in the bar `Blue Ctrl+Shift, green Ctrl` while shown; `resize` re-measures while shown; `blur` of the window hides. Timer starts on a Control keydown with no other modifier and no repeat; any other keydown, keyup of Control, pointerdown, wheel or blur clears it.
- [ ] Parse check + `check:tags`; commit `Hold Ctrl to see every button's shortcut key`.
