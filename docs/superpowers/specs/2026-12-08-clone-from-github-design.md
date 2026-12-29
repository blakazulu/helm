# Clone from GitHub (design)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. See [clone.rs](../../../src-tauri/src/clone.rs), [part 380](../../../page/script/380-clone-from-github-round-45-c.js) (its file name still says round 45 C, the dialog is round 48 A) and [clone.spec.ts](../../../e2e/tests/clone.spec.ts). The key is Ctrl+Shift+I. Since 2026-12-24 any Git host works, not only GitHub ([DECISIONS.md](../../DECISIONS.md), "Clone from GitHub"). Steps: [the plan](../plans/2026-12-08-clone-from-github.md).

Mockup picked: `mockups/round48/a-dialog.html` (round 48, option A, a popup wizard; the user, 2026-12-08). It replaced round 45 C (`mockups/round45/c-inline.html`, the inline row under the folder), which was built first; the section "Round 48: the wizard" below is what runs now, and the older sections stay as the record of how it started.

## Intent

Today the user opens a terminal in the right folder and types `gh repo clone owner/repo`. Helm should do it from the sidebar, with the destination always visible, and offer what to do next.

## Decided by the user

- Starts three ways: a folder's right-click menu ("Clone from GitHub here..."), the sidebar header + button or a shortcut, and a paste anywhere in Helm that looks like a repo.
- Accepts `owner/repo`, a GitHub URL, or a whole `gh repo clone ...` line.
- When the clone finishes, it asks: Open Claude here, Open terminal, or Do nothing.
- Look: the inline row of option C (a row under the folder takes the text, fills like a progress bar, then a small card asks what next).
- While it downloads, the card shows an animated progress bar (moving stripes and a sweep, still under reduced motion) with Cancel and "Do it in background". Mockup picked: `mockups/round46/b-strip.html` (round 46, option B). Minimizing keeps the clone running and turns it into a button in the bottom strip (spinning ring and the percentage). Clicking it opens a status card listing every running clone (bar, phase, Cancel, Show in tree). When a background clone finishes, the button turns into the done card with Open Claude / Open terminal / Do nothing.

## Goals, non-goals

- Goals: works in the app and, with a simulated clone, in the demo; cancel at any time; clear errors (already exists, not found, not signed in).
- Non-goals: other hosts, branch or depth choice, submodule options, forking, Android or remote windows.
- Anti-goal: never clone into the wrong folder silently; the destination is the row's parent and is always shown.

## Approaches (how it is built)

1. **Rust runs `gh repo clone`, falling back to `git clone`, and sends progress as events (picked, my call).** Uses the user's existing `gh` login, so private repos work. Progress is parsed from `Receiving objects: n%`.
2. Frontend runs the command in a hidden Helm terminal. Rejected: progress and errors would be scraped from terminal output, and it would show up as a terminal.
3. Rust uses a git library (git2). Rejected: a big new dependency and no `gh` login for private repos.

## Design

- **Rust** (`src-tauri/src/clone.rs`): `parse_spec(text)` returns owner and repo (accepts the three forms, `.git`, `/tree/...`, `git@github.com:`; never other hosts). `clone_start(spec, dest_dir)` refuses if `dest_dir\<repo>` exists, spawns `gh repo clone owner/repo <path> -- --progress` (git fallback when `gh` is missing), emits `clone-progress {id, pct, phase}` and one `clone-done {id, path, ok, error}`. `clone_cancel(id)` ends the process tree and removes the partial folder. Logs: ids, percentages, exit codes and timings only; never the repo, URL or path (project logging rule).
- **Page** (`helm.html`): a clone row under the target folder (text field, then progress fill, then done); the done card with three buttons (Open Claude uses the existing open-Claude-in-folder path); the menu item, header button and shortcut `side.clone` (checked against `KEYS`, a `/* keys: side.clone */` comment on the handler); a paste hook outside terminals and fields that offers a toast with Clone; the destination for the non-menu starts is the highlighted folder, else the last one used (kept in `store`).
- **Background** (page): clones live in one list keyed by id, so the row, the card and the strip button all read the same state from the `clone-progress` / `clone-done` events. Minimizing only hides the card. The ring and bar animate with CSS only (no per-event DOM work: progress events are coalesced to one frame update). The strip button shows the count when more than one clone runs. Closing Helm with a running clone asks first (it would be cancelled).
- **Demo**: the same row, a timed fake progress, and a new fake folder in the demo tree.
- **Sandbox and tests**: in sandbox mode the clone source is a local folder named by `HELM_E2E_CLONE_BASE` instead of github.com, so e2e never touches the network. New `e2e/tests/clone.spec.ts` (app and demo), new area tag in `e2e/areas.json`, a Rust module entry, and `cargo test` for `parse_spec`.
- **Docs**: CHANGELOG `[Unreleased]`, `docs/ARCHITECTURE.md`, a line in `docs/DECISIONS.md`.

## Left to the builder

Exact shortcut key if Ctrl+Shift+G is taken; wording of errors; whether the header + button already exists in the sidebar head.

## Round 48: the wizard (what runs now)

- **Starts:** the folder menu ("Clone from GitHub here..." opens the wizard for that folder), Ctrl+Shift+I (`side.clone`, the tree only; the wizard for `cloneDefaultDest()`, so a highlighted git project stands for the folder it sits in; no motion when opened from the key) and a pasted repo outside a terminal or field (the wizard opens with it filled in; no question first).
- **Dialog:** Helm's `.dlg` glass over the whole window (`#clone-wz`, `dialogOpen` while open), a three-step indicator (Repository, Destination, Clone). Enter is `clone.next` (Next, then Clone, then Open Claude here; a focused button answers itself), Esc is `clone.close` (Close; while it clones, Do it in background, never Cancel). The X and a click beside it do what Esc does. Closing puts the focus back where it was. A question (`askChoice`) sends the wizard to the background first.
- **Repository:** the field is read on every key (`cloneApi.parse`); a link's extra part is named ("The /tree/main/site part is left out"); after 350 ms the repo is asked of GitHub (`clone_lookup`, `gh repo view`) and a card shows its visibility, description, branch, size and last push, or "Not found on GitHub" with the closest of the user's repos. With the field empty the user's newest repos (`clone_repos`, `gh repo list`, cached 5 minutes) are suggestions; gh signed out shows a callout with Sign in (a terminal running `gh auth login`) and Not now.
- **Destination:** the full path it will create, a folder name field and Change folder... (Windows' folder picker, `clone_pick_folder`; the demo lists its folders in the dialog). `clone_check` says whether the folder is there, the name usable, the target there already (the same repo or not, last pulled when, and a free `name-N`) and the nearest git project at or above it. Exists: Clone is off, with Open the existing one, Name it name-N and Change folder.... Inside a git project: a warning with Use <the folder beside the project> and Change folder..., and the footer's Clone here anyway.
- **Clone:** the percentage, speed and time left, git's five phases with object counts, the path; Cancel and Do it in background (round 46 B unchanged: the bar's button and its status card, whose second button is now Open the dialog). A clone shown in the wizard is not on the button.
- **Done:** a small check, "<name> is ready" with files, size, branch and time, the path with Show in sidebar, Open Claude here (Enter) and Open terminal, and Close. A finished clone on the bar's button opens this step.
- **Errors:** Rust's refusals go back to the step they belong to (not a repo: Repository; exists, gone or a bad name: Destination); a clone that fails shows the reason at the Clone step with Try again (back to Destination).
- **Rust:** `clone_start` takes an optional folder name; `Progress` carries git's object counts and `Done` the new folder's `stats`. Sandbox mode: `HELM_E2E_CLONE_BASE` is also gh's repo list and lookup, `HELM_E2E_CLONE_GH` (`signed_out`, `no_gh`) what gh says, `HELM_E2E_PICK_FOLDER` the folder picker's answer.
- **Tests:** `e2e/tests/clone.spec.ts` (app and demo): the parse table, the menu, key and paste starts, the checks (inside a git project, exists with a free name, a bad name), the folder picker, not found, cancel, Esc into the background, two at once, the done step from the bar's button, gh signed out.
