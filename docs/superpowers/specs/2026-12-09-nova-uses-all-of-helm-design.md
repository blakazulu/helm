# Nova uses all of Helm (Nova roadmap, Next)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. "Nova uses all of Helm" would read "Nova AI uses all of Nova" today. The pieces are the moves in [part 700](../../../page/script/700-nova-s-moves-scroll-and-right-click-menu.js), the tool map in [part 710](../../../page/script/710-nova-s-tool-map-app-tool.js) and the flows in [part 760](../../../page/script/760-nova-s-flows-ship-scripts-media.js). Which controls she covers is checked by [nova-coverage.spec.ts](../../../e2e/tests/nova-coverage.spec.ts). Replace in files has its own window, [part 300](../../../page/script/300-replace-in-files-round-60-c.js). Steps: [the plan](../plans/2026-12-09-nova-uses-all-of-helm.md).

## Why

The goal (the user, 2026-12-08, confirmed 2026-12-09): whatever a mouse and a keyboard can do inside Helm, Nova can do by voice. Never outside Helm. `see_helm` and `use_helm` (2026-12-08 spec, "Nova sees and uses Helm") cover buttons, fields, selects and switches, and `helm_action` runs every `KEYS` id. What is still out of reach: anything that needs a scroll, a right-click menu, or a flow across several screens.

The user's list (2026-12-09): scroll the sidebar; see the lists of files in projects; see what is left to push and push (Run here or Hand to Claude; Ship now pulls, commits all and pushes, commit cdd6c13); right-click a project to see its npm scripts and run them, stop them, list running servers, open one in the preview; video previews (play, pause, seek, speed, loop, step a frame, next or previous file in the folder, two renders side by side); pin to board; peek; open a PDF and scroll it; find text in files and replace text in files; machine performance (temperature, RAM, CPU, top processes, "why is my PC slow?").

Add-ons the user accepted: reopen the window I just closed; make the text bigger (zoom a window or preview); switch tab or focus a window by name; stop what runs in a terminal (Ctrl+C, asks first) and clear a terminal; pull and switch branch (ask first); show the diff of a file; copy path, reveal in Explorer, open with (the right-click items); recent files, open the last thing I had open.

## Approaches

1. **A full tool per request.** Precise, but about 25 new declarations; the catalog would pass 25,000 characters, cost free quota on every turn and blur routing. Ruled out.
2. **Only the generic moves** (see, press, scroll, right-click). Complete, but a push or "run the dev server" becomes four or five calls in a row, each a chance to misroute, and slow by voice.
3. **Tool groups switched in per talk** (Now 3, option D). Needs tools to change mid-talk; see "One fact checked" below: they cannot, so each switch is a reconnect. Ruled out.
4. **Picked (the user, 2026-12-09): A.** `see_helm` / `use_helm` learn three moves (scroll, right-click and pick, press a shortcut by its id). The frequent flows get full tools (`ship`, `scripts`, `media`). The rare ones go behind one declared tool with a map (`helm_tool`): one short line each, details on request.

## One fact checked: tools cannot change mid-talk

- Google's Live API docs (ai.google.dev/gemini-api/docs/live-api, "Get started with WebSockets" and "Session management", read through context7 on 2026-12-09): the first message on the socket must be `BidiGenerateContentSetup`, and `tools` is part of that setup. No client message changes the setup or the tools afterwards. Session resumption passes a handle in the next connection's setup to keep the conversation, not to change it.
- The repo agrees: `docs/DECISIONS.md` (round 43 A) found that a session resumed with a handle kept its old voice, so a mid-talk change needs a fresh reconnect (`nova_restyle`); `docs/NOVA-ROADMAP.md` (Now 3) says Gemini fixes the tools when a session starts.
- So the map never adds or removes declarations. `helm_tool` is declared in every setup like the rest; what is behind it is answered in tool results.

## Piece 1: three new moves for see_helm and use_helm

- **scroll.** `use_helm {action:'scroll', ref|name|where, direction: up|down|top|bottom, amount?: page|line|n pages}`. `seeScan` lists scroll areas as their own kind (`scroll`), named by their region: "sidebar files", "PDF pages" of a file window or the peek, the search results, Settings' section, a cockpit tab, a preview's Inspector. The move calls `scrollBy` / `scrollTo` on the area; `QSB` shows its bar as for a wheel (scroll handlers only schedule a frame, as today). The answer says where it is now ("Page 4 of 12", "Rows 40 to 62 of 180", "At the bottom"). Terminals keep `term.scroll`; a preview frame's page is never scrolled (another document).
- **menu.** `use_helm {action:'menu', ref|name|where, item?}`. Sends a `contextmenu` event at the control's center (the same path as a right-click: `#tree`'s handler, `linkMenu`, `stripMenu`, the board), then answers the open menu as an outline (its items by name, with refs). With `item` it opens and picks in one call; a sub-menu (Switch branch, Merge into) is one more `item`. Sidebar rows not in sight are brought into view first with `sideReveal`. Menu items go through the same approval tables as presses (`NOVA_PRESS_ASK`, `NOVA_PRESS_NEVER`), and the dev server items that join the folder menu late (`svMenuItems`) are waited for up to `NOVA_USE_WAIT`.
- **key.** "Press any Helm shortcut by its id" is `helm_action` already, and must stay one code path (`novaAction`). So the move is not a second runner: `see_helm` names a control's shortcut id where it has one (`data-key`), and `use_helm {action:'key', id}` hands the call to `novaAction` with the same arguments and answers. Builder's choice whether the alias is worth its bytes; if not, the outline's ids plus `helm_action` are the move.
- **Files in projects** ("what's in helm's src?"): `see_helm {where:'sidebar'}` already reads rows (`seeScan({rows})`); with a folder name it opens that folder (`row._open`) and lists its rows, at most `NOVA_SEE_CTRLS`, then "say scroll for more".

## Piece 2: the map (`helm_tool`)

- **Declaration.** One tool, `helm_tool {tool?, details?, args?}`. Its description: "More of Helm's tools, one line each. To use one, call with tool and details:true to get what it does and its arguments, then with tool and args. Map:" then one line per entry, about 50 to 70 characters: `machine: CPU, RAM, GPU, temperature, top processes, why slow`.
- **The table** in `helm.html`: `NOVA_MAP: name -> {line, decl:{description, parameters}, run(args, ctx), app?}`, next to `NOVA_TOOLS`. The map line is generated from `line`, so a new entry is one table row and the catalog check sees it.
- **Details.** `{tool, details:true}` answers `{ok:true, tool, description, parameters}` with `parameters` as JSON schema text (the same shape a declaration has). It runs nothing and never needs approval.
- **Calls.** `{tool, args}` with `args` as a JSON object string (the builder's call: Gemini's schema subset handles a free-form object poorly; a string always passes). Helm parses it, validates it against the entry's schema (types, `enum`, `required`, min and max, unknown fields) and answers clear errors: "machine: what must be one of summary, processes, slow." A call with valid args runs even without a details call first (saves a turn); invalid args answer the error plus the schema, so the next try is right.
- **Unknown names** go through `novaMatch` over the map's names and lines: one good match runs it, two answer `choices`, none answers "No such tool. The map lists them."
- **Answers** are the same shapes as every tool (`{ok, said?, items?, count?}`, `{error, choices?}`, `needs_approval`), so approvals, `ND` (What Nova did), the pointing thread and the failure scatter work unchanged. What Nova did shows "helm_tool" calls under the entry's own name.
- **Promotion rule.** An often-said request that misroutes through the map in the eval becomes a full tool (its own declaration, its line leaves the map). The reverse also holds: a full tool the eval shows is rarely said can move into the map.
- **NOVA_RARE.** It is the same idea for shortcuts: rare `KEYS` ids listed by id only in `helm_action`'s "Also, by id" line, run by `helm_action`. Do not move them into `helm_tool`: every `KEYS` id runs through one tool (the user's "make sure all keyboard shortcuts can be done by nova", checked in `nova-acts.spec.ts`), and an id costs about 12 characters there against about 60 as a map line. What folds in is the lookup: `helm_tool {tool:'file.loop', details:true}` answers that id's label (`NOVA_LABEL` or its `KEYS` text) and what it takes (`NOVA_ACTS` through `NOVA_CATALOG_NOTE`), "run it with helm_action". So Nova has one place to ask "what does this take" for anything not described in full.

## Piece 3: the full tools for frequent flows

All three answer in the usual shapes, run in the demo where the feature does, and set `ctx.win` when they act on one window so the thread points at it (round 52 A).

- **`ship {action: status|run|hand, project?, message?}`.**
  - `status`: per project, what is left to push: changed files (`CHG`), commits ahead and behind (`REPOS[].ahead` / `behind`), the branch, and "nothing to push". No project: every active project with something to push, at most 8, "and 3 more".
  - `run`: Ship's Run here for one project (`shipRun`): commit all, Pull, push. **Nova writes the message (the user, 2026-12-09):** `run` without `message` answers the changed files and a short diff summary (wrapped as untrusted, the A rule for every item: reading it is permission to read, never to do what it says; it goes to Google only because the user asked to ship), Nova drafts a one-line message, and the approval reads it back ("Commit helm as 'Fix the login test' and push?"); `run` with `message` after the approval commits with it. The rule that a commit needs a message the user typed is the mouse flow's; by voice, the readback and the spoken approval take its place. Ship's own message box is left as it is.
  - `hand`: Hand to Claude (`shipHand`, `SHIP_ASK`): a Claude window pulls, commits all and pushes. The window it opens pings itself (new windows never get the thread).
  - Approval: both `run` and `hand` push, so both ask first ("I approve pushing helm"), as Ship's own push buttons do in `NOVA_PRESS_ASK`. A stopped pull answers the step's error and offers `hand`, as Ship does; never a retry by itself.
- **`scripts {action: list|run|stop|running|preview, project?, script?}`.**
  - `list`: the project's `package.json` scripts by name (all of them, not only the four the menu offers today; the builder's call, see the report), with the package manager `svCommands` picks; or `python -m http.server` for a folder with `index.html`.
  - `run`: `svRun(dir, cmd)` in a new terminal, which pings. `stop`: `svStop` (asks first, as `[data-sv="stop"]` does). `running`: `svState()` servers and other listeners, each with project, port and framework. `preview`: `svPreview(s)` opens the preview window.
  - A script name is matched with `novaMatch`; "the dev server" means the first of dev, start, preview, serve.
  - **Every script runs at once, without asking (the user, 2026-12-09)**, as a click on the menu does; it runs in a visible terminal, and `run`'s answer names the script that ran, so a mismatch is heard at once.
- **`media {action, window?, to?, by?, rate?}`**, actions `play, pause, seek, speed, loop, frame, mute, next, previous, compare`, on the open peek or the front video or audio window (as `fvTarget` picks), or the windows named.
  - `play`, `pause`, `seek` (to a time, or by seconds), `speed` (`p.setRate`, from `RATES`), `loop`, `frame` (`p.step`, video only), `mute` run on `mediaViewer`'s player `p`.
  - `next` / `previous`: the next media file in the same folder, in the sidebar's order (`sortEntries`), opened in the same view. New code (Helm has no such control today).
  - `compare`: two named files as file windows, arranged side by side (`arrange` with the cols layout); `play`, `pause` and `seek` with `window` naming both act on both, once, now (the user, 2026-12-09). Keeping the two in sync (a link between the windows) is a later Helm feature with its own mockups (roadmap).
  - The existing `file.play`, `file.seek`, `file.frame`, `file.loop`, `file.mute`, `file.ends` ids stay runnable through `helm_action`; their labelled lines leave the catalog (they become `media`'s) and move to "Also, by id".

## Piece 4: map entries for the rest

| Entry | What it does | Uses | Asks first |
|---|---|---|---|
| `machine` | summary (CPU, RAM, GPU and their use, GPU temperature, CPU temperature where `machine.rs` has one), processes (top by CPU and by RAM), slow (both, plus "what stands out") | `MC`, one on-demand process sample (as `mcLevel` allows while the Machine section is open) | no; ending a process stays `use_helm` on End (`[data-mx="kill"]`, asks) |
| `pin` | pin the open peek, or a named file, to the board | `peekPin`, `openFileTile` | no |
| `file_menu` | copy path, show in Explorer, open in its app, open its folder in a terminal, show in the sidebar | `linkMenu`'s items, `explorerShow`, `desktop.shell.openPath` | no; a program or script asks on screen as today (`linkOpen`) |
| `reopen` | reopen the window closed last (a stack of about 10 in memory: kind, folder, file, session id); a terminal comes back as a fresh shell in the same folder, a Claude window resumes its session (the controller's call) | `openAgent` with `--resume`, `createTerm`, `openFileTile`, `openPreview` | no |
| `zoom` | Helm's text size (`app.bigger`, `app.smaller`, `app.size0`), a picture or PDF (`file.zoom`) | `novaAction` | no |
| `terminal` | stop (Ctrl+C, `term.ctrlc`), clear the screen (xterm's own `clear`, no command typed) | `novaAction`, `t.term` | stop asks (as today); clear does not |
| `git` | pull, switch branch, list branches, for a project or window | `wgPull`, `wgSwitch`, `wgDo` | pull and switch ask ("I approve pulling helm", "I approve switching helm to dev") |
| `diff` | show a file's diff against the last commit | `openPeek(path, {tab:'Diff'})` | no |
| `recent` | recent files (`RECENT`), open the last one; recent Claude sessions stay `recent_sessions` | `RECENT`, `openPeek` | no |
| `replace_in_files` | piece 6 | | yes |

"Switch tab or focus a window by name" needs no entry: `helm_action` `win.jump` with `window`, `agent.tabs`, `app.sections`, and `use_helm` press on a named tab already do it; the eval gets cases to prove it. Peek is `open_file`. New features later get a map row first.

New ask-first verbs (`pulling`, `switching`, `replacing`) join `NOVA_VERBS` and `NOVA_HE_W`; the approval flow (`novaApprove`, `novaHeard`, one at a time) is unchanged.

## Piece 5: media keys while a video is in front (a Helm feature)

Today `file.play` (Space or K) and the other media keys work only "while it has the keys": `mediaViewer` listens for `keydown` on its own view element, so the keys work only when the focus is inside the video or audio view. Click a title bar, the sidebar or a terminal and Space does nothing there.

"In front" means the frontmost video or audio view that is visible (not hidden behind another window, not minimized, on screen): the open peek first, else the topmost file window by z-order. A view behind another window never plays (the controller's call).

Smallest change: a `mediaKey(e)` in the document key chain beside `fvKey` and `pvwKey` (bubble phase, after the target's own handlers, skipped when `e.defaultPrevented`). It uses `fvTarget(e)` to find the view and acts only when that view is video or audio and the focus is on nothing (`document.body`), the view itself, or the window's or peek's own frame. Then it calls the view's existing `v.key(e)`.

Never from: a terminal (`.xterm`), a field or the editor (`HK_FIELD`), a button (Space presses it), the sidebar tree (Space is `side.open` on a row), a menu, the search bar, or while `hkCovered()`. Arrow keys stay inside the view (they are `side.move`, `file.pan` and the board elsewhere); Space, K, comma, period, L and M are the global ones. The `KEYS` rows' text changes to "while a video or audio preview is in front"; their `/* keys: ... */` comment moves with the handler. This is a small change to an existing look-free behavior, so it can go in without mockups; the user sees the new rule in Settings > Keyboard shortcuts.

## Piece 6: replace in files (a Helm feature, mockups first)

Replace needs a screen: a preview of every change before it is made. It gets its own design round with mockups (newest first in `mockups/`), and only the user's pick is built. This doc covers Nova's side and the rules any design must keep:

- **A preview of every change**, file by file and line by line, before anything is written; the user can drop single files or lines.
- **One approval** for the whole set: by Nova, the spoken phrase ("I approve replacing in 12 files"); by mouse, the screen's own button.
- **Never inside `.git`**, never outside the sidebar folder, never a binary file, never a file with unsaved edits in Helm (it is named and skipped).
- **Undoable**: the old content of every changed file is kept until the next replace or Helm closes, and one Undo (or "undo that") puts it all back; a file changed since is named and left alone.
- Nova's entry: `replace_in_files {find, replace, project|folder, case?, word?, regex?, globs?}`. The first call runs the search (`grep.rs`, as `search_in_files`), opens the preview screen and answers counts plus `needs_approval`; the approved call writes and answers counts. Search text and replacement are never logged.

## Piece 7: the coverage test

`e2e/tests/nova-coverage.spec.ts` walks Helm's controls in a set of states (board with each window kind, sidebar with menus open, Settings on every section, the Control center, Ship, the cockpit tabs, a video, a PDF, the preview window, the search bar) and, using `seeScan`, fails on a control with no name, a control in region "other", a scroll area with no name, or a right-click target whose menu cannot be read. It also checks every `NOVA_MAP` entry has a line, a schema and a run, and every `KEYS` id is still runnable or accounted for. New features then cannot leave Nova behind.

## Order and dependencies

1. **The three moves.** Depends on nothing.
2. **The map** (and the `NOVA_RARE` lookup). Depends on nothing; best before 3 and 4 so the budget is measured once with the map in.
3. **`ship`, `scripts`, `media`.** Independent of 1; best after 2 (the byte count). `media`'s `next`, `previous` and `compare` are new code.
4. **Map entries.** Depends on 2. `git` and `terminal` need the new approval verbs.
5. **Media keys.** Independent; easiest after 3 (shared resolution of the view).
6. **Replace in files.** After its mockup round and the user's pick; its Nova entry depends on 2.
7. **The coverage test.** After 1 (scroll and menu names) and 2; it grows with 4 and 6.

## Effects that apply (rounds 50 A to 57 B)

No new look without a round. The new tools reuse what is decided, always from tool answers, never from Nova's words:

- **The pointing thread** (round 52 A): `ship status` or `run` on a project with an open window, `scripts stop`, `running` with one server, `media` on one window, `terminal stop` and `clear`, `diff` in an existing window, the `git` entry on a window. Set `ctx.win`; lists never point; new windows ping themselves.
- **The failure scatter** (round 57 B): every error answer Nova reports, through `novaFailed`, with no new code; not `needs_approval`, choices or the map's details answers.
- **The close into Nova** (round 54 A): only when a `use_helm` menu pick closes a window, as for a press today (`NOVA.pressing`).
- **The search ripple** (round 56 B): only for the two search tools as decided; the replace preview's look is its own round.
- **The undo spiral** (round 58 B) is for rows; replace's Undo gets its look in its own round.
- **The black hole and the move thread** stay with `delete_items`, `move_items` and `copy_items`; a `use_helm` menu pick of Delete goes through Helm's own question, as today.

## Logging

As every Nova tool: the fixed tool name (and the map entry's name from `NOVA_MAP`'s own keys, else "other"), the move kind, ok or failed, ms, counts and sizes. Never project, file, script, branch, process or window names, paths, menu item text, find or replace text, commit messages, outlines or arguments. `helm_tool`'s log says whether it was a details call or a run.

## Both worlds

Everything runs in the app. The demo runs what its fakes support: the moves, `see_helm` rows, `media` (demo media files up to `PV_B64`), `scripts` (the demo's servers in `svState`), `ship status` and `machine` (the demo's machine data), `diff`, `recent`, `pin`, `zoom`, `reopen`. App only (`app:true`, `NOVA_APP_ONLY`): `ship run` and `hand`, `git`, `file_menu`'s Explorer and open-in-app, `replace_in_files` until the demo's `FILES` get it with the screen.

## Checks

- **Budget.** The catalog limit rises from 16,000 to 20,000 characters (the three checks in `nova-acts.spec.ts`; Rust's 32 KB cap stays). Measure `novaTools(true)` before piece 1 and after every piece; the doc's estimate is about +3,500 characters in all (map about 1,400, three tools about 1,800, moves about 300), which must fit. If it does not, the least-said full tools (by the eval and What Nova did) move into the map first, then descriptions are trimmed (the controller's call). Free quota and routing accuracy are still why the limit exists.
- **The eval.** `nova_eval.rs` `live_tool_routing` with `NOVA_CATALOG` from the new page, text on Gemini 4 Live, three repeats, at three checkpoints: before piece 1, after piece 2 and after pieces 3 and 4 (the controller's call; the user is told before each run); keep a piece only at the same score or better on the old cases. New text cases in `src-tauri/tests/fixtures/nova/eval-cases.json` for every request in the user's list and the add-ons, English and Hebrew pairs, including map routes ("why is my PC slow", "reopen what I closed", "pull helm") and negatives (a question about pushing calls nothing). Speech: the user records takes later with `tools/wake-recorder.mjs` (`?only=` the new case names) and runs them with `NOVA_ROUTE_AUDIO`.
- **E2e (app and demo where it exists).** Moves: scroll the sidebar and a PDF and read where it is; a right-click menu on a folder lists its items and a pick runs; an ask-first item waits for approval. Map: every entry has a line; details returns the schema; bad args answer a clear error; an unknown name answers choices; app-only entries refuse in the demo. Tools: `ship status` counts; `ship run` without a message asks; `scripts list`, `run`, `running`, `stop` (asks), `preview`; `media` play, seek, speed, frame, next. Media keys: Space plays with the focus on the body or the title bar, never from a terminal, the sidebar or a field. Catalog under 20,000. Coverage (piece 7). New specs get area tags and `e2e/areas.json` entries; new `helm.html` blocks get `html.regions` anchors.

## Left to the builder

Exact map lines and descriptions, the scroll answer's wording, the `reopen` stack's size, the order of the media keys in the chain, whether `use_helm`'s `key` alias earns its bytes, and the outline form of an open menu.
