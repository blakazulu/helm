# Room for more tools (Nova roadmap, Now 3)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The sizes below are a measurement of 2026-12-08, and `helm_action` is now `nova_action`. The catalog is built in [part 660](../../../page/script/660-nova-acts-tools.js); its limit was raised from the 16,000 characters named here to 25,000, checked in [nova-acts.spec.ts](../../../e2e/tests/nova-acts.spec.ts). Later tools mostly avoid the catalog by going through the map in [part 710](../../../page/script/710-nova-s-tool-map-app-tool.js), designed in [Nova uses all of Helm](2026-12-09-nova-uses-all-of-helm-design.md).

## Why

Nova's tool catalog goes to Google with the setup and counts as input with every turn (roughly 3,700 tokens today, at about 4 characters a token), so a bigger catalog costs free daily quota and can blur the choice of tool. The e2e tests hold it under 16,000 characters (`nova-acts.spec.ts`); Rust accepts up to 32 KB. Today: 22 tools, 14,617 bytes. Every next item (memory, undo, Claude hand-off, reminders) needs tools, so room comes first.

## Where the bytes are (2026-12-08)

| Tool | Bytes | Note |
|---|---|---|
| `helm_action` | 6,061 | 74 actions, one labelled line each (4,921 bytes); "[window: an id, name or bar number]" is repeated 14 times |
| `nova_settings` | 1,328 | the 30 voice names (about 520 bytes) |
| the five file tools (`move_items`, `copy_items`, `rename_item`, `new_folder`, `delete_items`) | 1,929 | five near-identical declarations |
| `resume_claude`, `send_to_claude`, `open_claude`, `recent_sessions`, `claude_status` | 2,106 | the Claude loop; routing here is delicate (the eval found two misses) |
| the other 10 | 3,193 | |

## Options

**A. A compact `helm_action` list (about -1,900 bytes).** Keep a labelled line for the actions people say (windows, arranging, terminals, save, search, Ship, the cockpit). The rare ones (picture zoom to fit and actual size, pan, video frame step, start and end, loop, word wrap, search toggles and mode, sidebar edge, settings sections and so on, about 25) go in one line of ids only, "Also, by id:", since their ids say what they do. Write the window note once at the top ("[w]: takes window") instead of 14 times. Every shortcut stays runnable by Nova (the user's rule, "make sure all keyboard shortcuts can be done by nova"). No tool name changes, so the approval code, What Nova did and the eval need no change beyond the catalog.

**B. One `files` tool for the five file tools (about -1,100 bytes).** `files` with `action: move | copy | rename | new_folder | delete` and the fields they take today. Risk: the approval code, `ND_UNDO`, What Nova did's labels, the eval cases and many e2e tests name `delete_items` and the others, and a merged declaration gives the model fewer cues per action. Only if the eval keeps its score.

**C. Remove the duplicate closes (about -150 bytes).** `search.close` and `claude.close` are also `close_panel`'s; mark them as `close_panel`'s in `NOVA_BY_TOOL`, the way `app.escape` already is.

**D. Tool groups on demand (not now).** A small core plus groups a talk switches in, each switch a fresh reconnect with the recent lines. It costs a second or so mid-talk and real complexity. Worth it only once A to C are not enough.

## Recommendation

A and C now: about -2,050 bytes, to about 12,550 (and about 520 fewer tokens per turn), with no renames. Spend about 300 of the saved bytes on what the study showed works: routing lines in descriptions ("closing a window is always helm_action win.close, even a Claude window") and a short "what you cannot do" line in `ACT_RULES` (no screen, no apps outside Helm, no web, no memory yet). Then run the eval (text, both languages, three repeats) before and after: keep A and C only at the same score or better. B waits until a feature needs the room, and goes in only with the eval.

## Checks

- `nova-acts.spec.ts`: every KEYS id is still runnable, listed (labelled or by id) or accounted for; the catalog stays under 16,000 characters; a new test that every "by id" action still runs through `helm_action`.
- The eval with `NOVA_CATALOG` from the new page: text on Gemini 4 Live, three repeats, before and after.
