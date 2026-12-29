# Nova sees and uses Helm (Nova roadmap, Next)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The tools named `see_helm` and `use_helm` here are `see_app` and `use_app` today, in [part 690](../../../page/script/690-nova-sees-and-uses-app.js); `helm_action` is `nova_action`. That part also holds `NOVA_PRESS_NEVER`, the list of buttons Nova AI may not press, which has grown since. Tests: [nova-see-use.spec.ts](../../../e2e/tests/nova-see-use.spec.ts). The later pieces were designed in [Nova uses all of Helm](2026-12-09-nova-uses-all-of-helm-design.md).

## Why

The user's goal (2026-12-08): whatever can be done with a mouse and a keyboard inside Helm can be done by Nova, nothing outside Helm. Every keyboard shortcut already runs through `helm_action`, and a few flows have their own tools. The rest of Helm (any button, menu item, switch, field, toast, the cockpit, the preview, Ship, Settings) Nova can neither see nor use, so today she answers "I can't do that yet" or guesses.

## Approaches

1. **One tool per feature** (as today: `open_file`, `send_to_claude`...). Precise and checked, but never complete: every new Helm feature needs a new tool and catalog bytes, and the goal is "everything".
2. **Generic: see and press what Helm shows** (picked). Borrowed from the study's computer use, but on Helm's own page instead of the screen: Helm reads its own controls from the page (role, name, state, where they are), gives Nova a short outline, and presses, types or picks by name. One pair of tools covers every control there is and every one added later. Cost: a press is a generated click, so a control that only reacts to a real drag needs a named move instead (later piece).
3. **Pixels** (a picture of Helm and coordinates). The study shows it is slow, costly and error-prone; ruled out except for "Look at Helm" on request (later piece).

Typed tools stay for the common flows the user named (send a mockup to Claude, start a dev server, Ship), because one sentence there spans several screens.

## The design, piece 1: see Helm (`see_helm`)

A tool with no required arguments (optional `where`: a window id or name, a panel or `all`) that answers with an outline of what is shown right now, top layer first:

```
dialog "Delete 2 files?": buttons [Delete] [Cancel]
toast "Claude in helm finished": buttons [Open] [x]
settings: Nova > Listening: switch "Wake on Hey Nova" on; select "Microphone" = Default
window w3 "helm - Claude" (front): buttons [Pin] [Mockups] [Close] [Minimize] [Maximize]
cockpit: tab Servers; row "helm - npm run dev, port 5173": buttons [Open] [Stop]
sidebar: folder "helm" open; 12 items; search box ""
```

- **What counts as a control:** buttons, links, switches, checkboxes, tabs, menu items, select boxes and text fields that are visible and not inside a terminal or a preview frame. The name comes from `aria-label`, the visible text or `title`, in that order. Each gets a short ref (`b12`) valid until the next outline.
- **What it never includes:** terminal screen text, file contents, the preview frame's page, typed field contents of password-like fields, keys. Field values only for Helm's own fields (search box, Settings), cut to 60 characters. Titles and names go to Google as `list_windows` already sends them; none of it is logged (the log gets counts and timings).
- **Size:** at most about 60 controls and 2,500 characters; the front layer first, the rest summarized ("4 more windows: say a name to see one").
- **Grouping** by Helm's regions: the top layer (dialog, menu, toast, popover), Settings, the front window, the cockpit, the sidebar, the bars. A region helper per region names it; anything not in a region falls under "other", which the coverage test flags.

## Piece 2: use Helm (`use_helm`)

`use_helm {ref or name, action: press | type | pick | toggle, text?, option?}`:

- **press:** the page sends the control the events a mouse click sends (pointer down, up, click) at its center; menus and popovers that close on an outside click see an inside one.
- **type:** focus the field, set its value through the same input events typing sends (Hebrew works), optionally press Enter. Never into a terminal (terminals keep their own tools and the paste approval).
- **pick / toggle:** a select's option by name; a switch to on or off (no change if already so).
- **Checked after:** Helm reads the outline again; if nothing changed (same layer, same state), the answer is `ok` with `unverified`, as `send_to_claude` does, and Nova says she can't see it take effect.
- **Approvals:** a control whose action deletes, ends a process, kills a port, pushes, force-anything or answers Claude's question is classified by a table of Helm's own action ids (`NOVA_PRESS_ASK`, `NOVA_PRESS_NEVER`): ask-first ones need the spoken approval (same flow as delete_items); never ones (answers to Claude's questions, the approval toast itself, Turn Nova off) are refused with the reason.
- **Approvals Nova cannot press for the user:** the spoken-approval toast is in `NOVA_PRESS_NEVER`.

## Piece 3 and later (separate designs)

Named moves for what only drags do (move, resize, reorder), "Look at Helm" (a picture of Helm's window on request), the coverage test that walks every control and fails on a nameless or region-less one, and the typed flow tools (mockup to Claude, dev servers, Ship).

## Checks

- E2e (app and demo): the outline names the top dialog's buttons first; Settings' switch and its state; a press on a toast button runs it; type into the sidebar search filters; a press that changes nothing is `unverified`; an ask-first button waits for the approval; a never button is refused; no terminal text is ever in an outline.
- The eval: new cases ("what's on the screen?", "press Open on the toast", "turn off captions in Settings", "search the sidebar for readme"), text and speech, before and after; the catalog stays under 16,000 characters.

## Left to the builder

The exact outline wording, the ref format, and the per-region helpers.
