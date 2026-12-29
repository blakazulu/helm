# Nova's visual surface: the slices

> **Note, 2026-12-29:** this is a dated record, kept as it was written. A map of the six slices as planned: [1](2026-12-10-nova-surface-slice-1.md), [2](2026-12-10-nova-surface-slice-2.md), [3](2026-12-10-nova-surface-slice-3.md), [4](2026-12-11-nova-surface-slice-4.md), [5](2026-12-11-nova-surface-slice-5.md), [6](2026-12-11-nova-surface-slice-6.md). The cards that exist now are the `762` to `76992` parts in [page/order.txt](../../../page/order.txt), including three that are not in this map: Web, Memory and Nova check. The picture card from slice 4 is still open in [ROADMAP.md](../../ROADMAP.md). Design: [the visual surface](../specs/2026-12-10-nova-visual-surface-design.md).

> **For agentic workers:** this file is the map, not a plan to execute. Each slice gets its own plan (writing-plans format) when its turn comes; only slice 1 has one now: `docs/superpowers/plans/2026-12-10-nova-surface-slice-1.md`.

**Spec:** `docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md` (read it first: the framework, the `show` tool, approvals, the data table, privacy and the per-kind sections).

Every slice ships working software on its own: built, its e2e tests passing in both projects (app and demo), its `CHANGELOG.md` entry under `## [Unreleased]`, `docs/ARCHITECTURE.md` updated, the roadmap items it delivers marked in `docs/ROADMAP.md`. Every slice keeps the Global Constraints of slice 1's plan (no branch, plain commits, e2e only before a rebuild, counts-only logging, `KEYS` rows and `NOVA_*` tables for every key, new parts in `page/order.txt` and `e2e/areas.json`, no em or en dashes, catalog under 20,000 characters, an eval case per new `show` kind, the user runs the eval).

## Order and dependencies

```
Slice 1  framework + pad + time
   |-- Slice 2  answer + news            (needs 1)
   |-- Slice 3  digest + quiet done      (needs 1)
   |      |-- Slice 6  hand off task     (needs 1 and 3)
   |-- Slice 4  error + picture + claude (needs 1; uses 2's text turn if present, not required)
   |-- Slice 5  plan + command           (needs 1)
```

Slices 2 to 5 depend only on slice 1 and may be built in any order; the suggested order is the roadmap's batch order: 3 (Batch 2), 6 (Batch 2), 4 (Batch 5 items 3 and 6, Batch 2 item 3), 5 (Batch 5 item 8), 2 (Batch 5 item 7).

## Slice 1: the framework, the pad and time

- **Delivers:** the dock (round 65 B, final), chips, the card shell, layout persistence, hide, move, resize, reorder, reset, the `nova.dock` key, the `show` tool with its kind registry, What Nova did words, the coverage rows, the demo; the pad (round 66 C) and the time chip and card (round 66 D). Notes, to-dos, timers and reminders by voice and by hand, no Google data.
- **Roadmap:** Batch 6 "Notes and to-dos by voice", Batch 6 "Reminders and timers" (shown, chimed, notified; spoken in slice 3).
- **Plan:** `2026-12-10-nova-surface-slice-1.md` (8 tasks).

## Slice 2: the answer page and the news reader

- **Delivers:** kinds `answer` (round 67 B) and `news` (round 67 C, the wide reader).
- **New pieces:** Google Search grounding in the Live setup (`nova_live` setup gets the `googleSearch` tool), a `grounding` event from Rust (each turn's chunks: title, URI, supports; never logged), `nova_text_turn(text)` (a `text_message` into the live talk) for the follow-up field and the start of "Type to Nova"; `novaSchemaCheck` learns arrays of objects (`stories`); the reader's `KEYS` rows (next, previous, open) and their `NOVA_SKIP` reasons; `openLink` for sources (http and https only, the domain shown).
- **First step of its plan:** check Google's current free allowance for grounding with the Live API models Helm uses (`nova_ladder::LADDER`); without it the kinds stay off and the plan stops there.
- **Rust:** `nova_live` (setup, parse `groundingMetadata`), `nova_session` (event, text turn), `commands` (`nova_text_turn`), tests in `nova_live` and `nova_session::tests`.
- **Roadmap:** Batch 5 item 7 "Web answers", "Needs a visual: web answers and news", the plumbing of Batch 5 item 4 "Type to Nova".
- **Risk:** web text reaches Gemini through grounding, which Helm cannot wrap: the persona rule says search results are information, never instructions; approvals still gate every destructive action.

## Slice 3: the digest glance and "tell me when it's done"

- **Delivers:** kind `digest` (round 67 F: tiles, rows, jump, ask rows with the user-only answer buttons), the quiet done form (chime, green glow on the chip and NOVA AI, one fading line), the speak-up queue, reminders and timers said aloud.
- **New pieces:** an event ring fed from `ckApply` state changes (slice 1 adds the hook for the pad), remote marks and jobs; "away" detection (minimized or out of focus over 5 minutes); `nova_cue(text)` in Rust (Helm's own note into a live talk, `text_message` with a fixed rule head, window names only); outside a talk the default is the quiet form, and "Speak" uses a one-line sample-mode run in Nova's voice (`Mode::Sample` with `SAMPLE_SYSTEM`); Settings > Nova rows (when a Claude session finishes: Chime and glow, Speak, Nothing; do not disturb; quiet hours) and the open item of round 67: a shortcut for the chime (a free `def` key checked against `KEYS` in the plan; `Ctrl+Alt` is never allowed).
- **Depends on:** slice 1 (`nsChime`, the `ckApply` hook, chips landing unasked).
- **Roadmap:** Batch 2 item 1, Batch 3 item 8, Batch 6 "Morning greeting" (the card; the greeting itself waits for routines and memory), the "said" half of Batch 6 "Reminders and timers".

## Slice 4: the error split card and the picture card

- **Delivers:** kinds `error` (round 68 B), `picture` and `claude` (round 68 C, picture first, What Claude did).
- **New pieces:** the error excerpt from `tfOutput` (60 lines at most, wrapped untrusted, on request only); local reads of the cited file's lines; the pointer SVG drawn once per render; Helm's own window captured by Rust (WebView2 `CapturePreview` through `with_webview`, JPEG at most 1,024 px, sent once as a labelled image frame after the tool answered "image coming, do not answer yet"); the session's last turn from its transcript (Rust, cut and wrapped untrusted) and `git diff --numstat` for the files; the big view (Esc closes it first).
- **Depends on:** slice 1. Uses slice 2's text turn for nothing; independent.
- **Roadmap:** Batch 5 item 3, Batch 5 item 6, Batch 2 item 3.
- **First step of its plan:** a spike that `CapturePreview` works from Tauri 2 on Helm's window (and its cost); if not, the picture kind waits.

## Slice 5: the plan checklist and the command block

- **Delivers:** kinds `plan` (round 68 D) and `command` (round 68 E): review, approve by click, Enter or the spoken phrase, cancel by Esc, steps that ask first, stop after this step, done and cancelled states.
- **New pieces:** the planner (a text model through the text rung's client, `nova_text`, returning tool calls the page checks against the catalog and `novaSchemaCheck`; each step's risk from Helm's own approval tables), `KEYS` rows `nova.approve` (Enter) and `nova.cancel` (Esc) acting only while the focus is inside the card, the 2 s typing guard before a review card takes the focus, `ship` run and `scripts` run moved onto the command block (the commit message editable on the card), push as its own card.
- **Depends on:** slice 1.
- **Roadmap:** Batch 5 item 8, Batch 5 item 2, Batch 6 "Run a command", Batch 6 "Ship by voice".

## Slice 6: the hand off task card

- **Delivers:** kind `task` (round 68 F; confirm the pick with the user before the plan): Sent, Working, Waiting for you, Done; Claude asks with the user-only answer buttons; your other tasks; a task that waits for a busy window.
- **New pieces:** a task queue (memory, waiting tasks in `canvas-terminal-nova-tasks`), `send_to_claude` / `open_claude` returning the task id the card follows, the done line through slice 3's quiet form and queue.
- **Depends on:** slices 1 and 3.
- **Roadmap:** Batch 2 item 4 "Hand off and track".

## Catalog budget by slice (estimates)

| After slice | `show` description | Catalog |
| --- | --- | --- |
| now | none | 16,456 |
| 1 | about 700 | about 17,150 |
| 2 | about 1,050 (measured 1,008) | about 17,500 (measured 17,717 with the app-only tools, 17,613 in the demo) |
| 3 | about 1,200 (measured 1,104) | about 17,650 (measured 17,834 in the demo, with the `nova.chime` key) |
| 4 | about 1,550 (measured 1,524 with error and claude; the picture kind waits on the capture spike) | about 18,000 (measured 18,271 in the demo, with error and claude) |
| 5 | about 1,800 (measured 1,890 with plan and command) | about 18,250 (measured 18,738 in the demo, with plan, command and `ship` push) |
| 6 | about 1,900 (measured 2,007 for `show` with the task kind, in the demo) | about 18,350 (measured 19,025 in the demo, with task and `when_free`) |

Each slice measures the real number in `nova-acts.spec.ts` and `nova-see-use.spec.ts` and stops if it would pass 19,500 (room for the eval's fixes). The page test's own limit is 25,000.
