# Clone from GitHub (design)

Mockup picked: `mockups/round45/c-inline.html` (round 45, option C, inline in the sidebar). A and B were not picked.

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
