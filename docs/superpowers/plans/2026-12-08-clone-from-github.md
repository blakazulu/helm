# Clone from GitHub Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. One key below is wrong for today's app: Clone is Ctrl+Shift+I, because Ctrl+Shift+G starts Drift ([part 060](../../../page/script/060-keyboard-shortcuts-one-table.js), `side.clone`). The Rust side is [clone.rs](../../../src-tauri/src/clone.rs), the dialog [part 380](../../../page/script/380-clone-from-github-round-45-c.js). Later changes, such as other Git hosts, are in [DECISIONS.md](../../DECISIONS.md). Design: [Clone from GitHub](../specs/2026-12-08-clone-from-github-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clone a GitHub repo from Helm's sidebar (inline row, animated progress, background button in the bottom strip, then Open Claude / Open terminal / Do nothing).

**Architecture:** A new Rust module `clone.rs` parses the repo text, runs `gh repo clone` (fallback `git clone`) and streams progress over a Tauri `Channel`. The page keeps one `CLONES` list; the sidebar row, the status card and the strip button all render from it. The demo has a timed fake behind the same shim call.

**Tech Stack:** Rust (Tauri 2, existing `machine::end_tree`, `e2e::active()`), `helm.html` (vanilla JS), Playwright specs in `e2e/`.

**Spec:** `docs/superpowers/specs/2026-12-08-clone-from-github-design.md`. Mockups: `mockups/round45/c-inline.html` (row, card, done choices) and `mockups/round46/b-strip.html` (background button in the strip). Match their look and wording.

## Global Constraints

- Read `CLAUDE.md`, `docs/ARCHITECTURE.md` (sidebar, strip, Tauri shim) and `docs/DECISIONS.md` first. No em-dashes, en-dashes or emojis in any text. No new branch. Commit only when the user asks; no AI attribution lines in commit messages.
- Logging: ids, percentages, exit codes, timings, counts only. Never the repo name, URL, destination path or git output.
- Keep every existing animation unchanged. New animation is CSS only. Never per-output-chunk DOM work: progress events update state, and one `requestAnimationFrame` repaints.
- Both worlds: app behavior behind `IN_TAURI`; the demo gets a fake clone through the same shim call.
- Shortcuts: add to the `KEYS` table, and name the id in a `/* keys: side.clone */` comment on the handler. Check the key is free first (Ctrl+Shift+G is the first choice).
- Asks first: Helm never deletes an existing folder. Cancel removes only the folder this clone created.
- Window or CSP config is not touched. Use the latest stable of anything added (no new crates are expected).
- Tests: do NOT run e2e while building. Rust: `cargo test --manifest-path src-tauri/Cargo.toml --lib -- clone::`. Page checks: `tools/preview.ps1` and the `agent-browser` CLI. The Playwright spec is written in Task 6 and run only before a rebuild, after telling the user.
- CPU budget: one heavy job at a time, Playwright at most 6 workers.

## Review Focus

- The folder already exists at the destination: the row shows "showcase already exists in Personal", nothing is touched or deleted.
- Cancel during the download removes the partial folder, and only it; a second clone of the same repo started meanwhile is refused as "exists".
- Pasted text with spaces or a trailing newline, `.git`, `/tree/main/src`, `git@github.com:o/r.git`, a `gh repo clone o/r -- --depth 1` line; other hosts (`gitlab.com`) and names with `..`, `/`, `\` or `:` are rejected.
- Two clones at once: separate ids, bars and strip count; one failing does not stop the other.
- `gh` missing or signed out, repo not found or private: a plain error in the card ("Not signed in to GitHub: run gh auth login" / "Repository not found"); closing Helm with a clone running asks first and, if confirmed, ends the git process tree (no orphan).

---

### Task 1: Spec parser (Rust)

**Files:**
- Create: `src-tauri/src/clone.rs`
- Modify: `src-tauri/src/lib.rs` (add `mod clone;` next to `mod exec;`)

**Interfaces:**
- Produces: `pub struct Spec { pub owner: String, pub repo: String }` (derive `Debug, PartialEq, Clone, serde::Serialize`) and `pub fn parse_spec(text: &str) -> Option<Spec>`.

- [ ] **Step 1: Write failing tests** in `clone.rs` (`#[cfg(test)] mod tests`), table-driven, named `parses_forms` and `rejects_bad`. `parses_forms` expects `Spec{owner:"blakazulu",repo:"showcase"}` from: `blakazulu/showcase`, `  blakazulu/showcase\n`, `https://github.com/blakazulu/showcase`, `https://github.com/blakazulu/showcase.git`, `http://www.github.com/blakazulu/showcase/tree/main/src`, `git@github.com:blakazulu/showcase.git`, `gh repo clone blakazulu/showcase`, `gh repo clone blakazulu/showcase -- --depth 1`, `git clone https://github.com/blakazulu/showcase.git`. `rejects_bad` expects `None` for: `""`, `showcase`, `https://gitlab.com/a/b`, `a/b/c` (no host, three parts), `../x`, `a/..`, `a b/c`, `a/b:c`, `a\b`, `gh repo view a/b`.
- [ ] **Step 2: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib -- clone::` and see it FAIL (no `parse_spec`).
- [ ] **Step 3: Implement** `parse_spec`: trim; strip a leading `gh repo clone ` or `git clone `; keep the first whitespace-separated token; accept `https?://(www.)?github.com/o/r[/...]`, `git@github.com:o/r`, or exactly `o/r`; drop a trailing `.git`; owner and repo must match `^[A-Za-z0-9][A-Za-z0-9._-]*$` and not be `.` or `..`.
- [ ] **Step 4: Run the tests** and see them PASS.
- [ ] **Step 5: Commit** (only if the user has asked for commits; otherwise leave staged for the final review).

### Task 2: Clone runner and progress events (Rust)

**Files:**
- Modify: `src-tauri/src/clone.rs`, `src-tauri/src/commands.rs` (three commands next to `git_run`), `src-tauri/src/lib.rs` (register in `generate_handler!`, manage `clone::Clones` state), `src-tauri/src/e2e.rs` only if it owns the env reading.

**Interfaces:**
- Consumes: `parse_spec` (Task 1); `machine::end_tree` (read its exact signature); `e2e::active()`; the `Channel` pattern used by `grep_start`.
- Produces:
  - `pub struct Progress { pub phase: String, pub pct: u8, pub speed: Option<String> }` and `pub fn parse_progress(chunk: &str) -> Option<Progress>` (takes the last progress line in a chunk, git separates them with `\r`).
  - `#[derive(Serialize)] #[serde(tag = "kind", rename_all = "camelCase")] pub enum CloneEvent { Progress { id: String, pct: u8, phase: String, speed: Option<String> }, Done { id: String, ok: bool, path: String, error: Option<String> } }`
  - Commands: `clone_parse(text: String) -> Option<Spec>`, `clone_start(id: String, text: String, dest: String, on_event: Channel<CloneEvent>) -> Result<String, String>` (returns the target path at once, then runs on a thread), `clone_cancel(id: String) -> Result<(), String>`.

- [ ] **Step 1: Write failing tests** `parse_progress_lines`: `"Receiving objects:  62% (412/664), 3.10 MiB | 3.10 MiB/s"` gives `{phase:"Receiving objects",pct:62,speed:Some("3.10 MiB/s")}`; `"Resolving deltas:  40% (10/25)"` gives phase "Resolving deltas", pct 40, speed None; `"Cloning into 'x'..."` gives None; a chunk `"Counting objects: 10%\rCounting objects: 20%\r"` gives pct 20. And `target_path`: `target_path("C:\\Code\\Personal", &spec)` is `C:\Code\Personal\showcase`; `clone_start` returns Err("showcase already exists in Personal") when the folder exists (test with a temp dir).
- [ ] **Step 2: Run** the module tests and see them FAIL.
- [ ] **Step 3: Implement.** `clone_start`: reject when `dest` is not an existing directory or the target exists (message `"<repo> already exists in <dest folder name>"`); build the command `gh repo clone owner/repo <target> -- --progress` (hidden window, piped stderr), or `git clone --progress <url> <target>` when `gh` is not on PATH; in sandbox mode (`e2e::active()`) use `git clone --progress <HELM_E2E_CLONE_BASE>\owner\repo <target>`. A thread reads stderr bytes, splits on `\r` and `\n`, and sends `Progress` at most every 100 ms and only when pct changed; at exit sends one `Done` (ok when exit code 0; on failure the error text is mapped to: not signed in, "Repository not found", or "Clone failed (code N)"; the partial folder is removed on failure). `Clones` state maps id to child pid for `clone_cancel`, which ends the tree with `machine::end_tree`, removes the target folder this clone created, and makes `Done{ok:false,error:Some("Cancelled")}`. Also end every running clone when the app exits (hook next to where other children are ended). Log with `timed_with`-style helpers: id, pct milestones (25/50/75/100), code, millis.
- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib -- clone::` and `cargo clippy --manifest-path src-tauri/Cargo.toml` and see both clean.
- [ ] **Step 5: Add** `"clone.rs": { "tags": ["@clone", "@sidebar"] }` to `e2e/areas.json` `rust`, and the area `"@clone": "clone from GitHub: the sidebar row, the status card, the strip button"` to `areas`. Run `npm run check:tags` in `e2e/`.

### Task 3: Page state and shim (app and demo)

**Files:**
- Modify: `helm.html` (new section starting with the comment line `/* ---- Clone from GitHub ---- */`, placed after `/* ---- Delete, Rename, New folder ---- */`'s block; the shim next to `gitRun`), `e2e/areas.json` (a `html.regions` anchor for the new comment line with tags `["@clone","@sidebar"]`).

**Interfaces:**
- Consumes: `clone_parse`, `clone_start`, `clone_cancel` (Task 2) through `call(...)`/`Channel` as `grepStart` does.
- Produces (page globals, all in the new section):
  - `desktop.helm.cloneParse(text) -> Promise<{owner,repo}|null>`; `desktop.helm.cloneStart(id, text, dest, onEvent) -> Promise<string>` (target path); `desktop.helm.cloneCancel(id)`. The demo versions parse with one regex and run a timed fake (about 8 s, 5 % steps, adds the folder to the fake tree, then Done).
  - `CLONES: Map<id, {id, owner, repo, dest, path, pct, phase, speed, state: 'asking'|'running'|'done'|'error', cardOpen: boolean, error?: string}>`.
  - `cloneBegin(destDir, text) -> Promise<void>` (parse, create the entry, call `cloneStart`, wire events), `cloneCancelId(id)`, `cloneRepaint()` (rAF-coalesced; re-renders the row, card and strip button from `CLONES`), `lastCloneDest` (kept in `store`).

- [ ] **Step 1: Write the failing check as an e2e spec stub** is deferred to Task 6; here verify in the preview. Implement the shim, `CLONES`, `cloneBegin` (errors from `cloneStart` such as "already exists" set `state:'error'` and show in the card, never throw to the console), and the events handler that sets `pct/phase/speed` then calls `cloneRepaint()`.
- [ ] **Step 2: Verify in the preview** (`tools/preview.ps1`, `agent-browser`): in the page console `await cloneBegin('<demo root path>','blakazulu/showcase')` then `CLONES.size===1`, `pct` rises to 100 and `state` becomes `done`; `cloneBegin(..., 'gitlab.com/a/b')` ends in `state:'error'`. Expected: no console errors.
- [ ] **Step 3: Add the anchor** to `e2e/areas.json` and run `npm run check:tags` in `e2e/`. Expected: pass.

### Task 4: The row, the card and the three ways to start (page)

**Files:**
- Modify: `helm.html` (CSS for the row, card and bar placed in the Clone section's style block; folder menu `its.push` near line 8678 and `rootMenuItems` near line 8683; `KEYS` near line 3093; the key handler near line 9052; the paste handling; `showPasted`), `e2e/areas.json` if a handler comment line needs an anchor.

**Interfaces:**
- Consumes: Task 3's `CLONES`, `cloneBegin`, `cloneCancelId`, `cloneRepaint`, `lastCloneDest`; existing `rowFor`, `selectRow`, `showPasted(dir)`, `withBusy`, `toast`, `hkSub`.
- Produces: `cloneAskIn(dir)` (opens the input row under `dir`), the card renderer `cloneCardHtml(entry)`, the menu item `Clone from GitHub here...`, `KEYS` id `side.clone`, and `clonePasteOffer(text)`.

- [ ] **Step 1: Row.** `cloneAskIn(dir)`: expand `dir` in the tree, insert a text row under it (look and sizes as `c-inline.html` step 1), focus it, Enter calls `cloneBegin(dir, value)` (invalid text keeps the row open with a small "Not a GitHub repo" hint), Esc and blur-with-empty remove it. While running, the row shows the folder icon, `repo` and a thin animated bar (A/C mockup rows; use the existing row markup so selection and keys keep working); when `done` the row becomes a normal folder row (the sidebar already lists it after `showPasted(dir)`).
- [ ] **Step 2: Card.** Beside the row, `cloneCardHtml`: title "Cloning owner/repo", percentage, the animated bar (moving stripes plus sweep, CSS only, as `mockups/round46/r46.css` `.pbar`; keep the `prefers-reduced-motion` rule), the phase and speed line, buttons Cancel and "Do it in background". Done: "Cloned repo" with Open Claude here, Open terminal, Do nothing (Task 5 wires the first two; here all three close the card). Error: the message and a Close button.
- [ ] **Step 3: Starts.** Menu item on folders and on the root menu; `KEYS` row `{id:'side.clone',k:['Ctrl','Shift','G'],d:'Clone a GitHub repo into the highlighted folder',app:true}` (use another free key if taken, and update the README of shortcuts if the project has one), handled where `side.newdir` is, destination = highlighted folder else `lastCloneDest` else the sidebar root, with `/* keys: side.clone */` added to that handler's comment; paste anywhere (a `paste` listener on the document that ignores terminals, inputs and the file editor): if `await desktop.helm.cloneParse(text)` is non-null, show a toast "Clone owner/repo?" with a Clone button that calls `cloneBegin(dest, text)` directly (no input row, the text is already known).
- [ ] **Step 4: Verify in the preview** with `agent-browser`: right-click a folder, choose the item, type `blakazulu/showcase`, Enter; the row shows the bar and the card; verify state through JS (`CLONES`), not screenshots (rAF freezes when the pane is hidden). Expected: a `showcase` row appears and the card says Cloned.
- [ ] **Step 5: Run** `node --test tools/build-site.test.mjs` (the site build uses names from `helm.html`). Expected: pass.

### Task 5: Background, the strip button, the status card, open actions (page)

**Files:**
- Modify: `helm.html` (strip rendering code that builds `.items` buttons; the close-with-running-work check used by `closing`; CSS `.pbar`, `.ring`).

**Interfaces:**
- Consumes: Task 3 and 4 (`CLONES`, `cloneCardHtml`, `cloneRepaint`); the existing "open Claude in a folder" and "new terminal in a folder" functions (find them where Nova's `open_terminal` tool and the project menus call them).
- Produces: `cloneMinimize(id)`, `cloneToggleStatus()`, a strip button `#clone-btn` (ring and percentage; the count "Cloning 2" when more than one), the status card listing every running clone (bar, phase, Cancel, Show in tree), and `cloneOpenClaude(path)` / `cloneOpenTerminal(path)`.

- [ ] **Step 1: Minimize.** "Do it in background" sets `cardOpen=false`; the clone keeps running. The strip becomes visible if it was hidden only because nothing ran (use the same show rule the other strip items use). `#clone-btn` shows the spinning ring (`--p` set from pct), the repo name and percentage; it is hidden when no clone is running or unseen-done.
- [ ] **Step 2: Status card.** Clicking `#clone-btn` toggles a card above the strip (as `b-strip.html` step 3) listing each clone with its bar, phase, Cancel, and Show in tree (expands and selects the row via `rowFor`). A clone that finishes in the background turns the strip button into "Cloned repo - choose" and clicking it opens the done card with Open Claude / Open terminal / Do nothing; Do nothing removes the button.
- [ ] **Step 3: Open actions** call the existing functions for the clone's `path` (Open Claude starts a Claude window in that folder; Open terminal a shell there), then close the card.
- [ ] **Step 4: Close guard.** Where Helm asks before closing (the `closing` flow, `@close`), add "A clone is running. Closing stops it." when any clone is `running`; confirming ends them (the backend also ends them at exit).
- [ ] **Step 5: Verify in the preview**: start two demo clones, minimize both, check `#clone-btn` text and count through JS, open the status card, cancel one (`state` becomes `error`/Cancelled, its folder is gone from the fake tree), let the other finish and press Do nothing. Expected: strip button gone, no console errors.

### Task 6: E2E spec, areas, docs, changelog

**Files:**
- Create: `e2e/tests/clone.spec.ts`
- Modify: `e2e/areas.json` (tags are already added; add the spec's `describe` tags `@clone @sidebar` plus `@app`/`@demo` as other specs do), `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `mockups/` stays as is.

**Interfaces:**
- Consumes: the app fixtures used by `e2e/tests/clipboard.spec.ts` (sandbox root, `REAL_READY`), `HELM_E2E_CLONE_BASE` pointing at a local fixture repo made in the test with `git init` and one commit.

- [ ] **Step 1: Write the spec.** Demo project: right-click menu item opens the row; typing a repo and Enter shows the card, the percentage reaches 100, the Done card has the three buttons; Do it in background hides the card and shows `#clone-btn`; clicking it opens the status card; Cancel removes the folder. App project: the same against the local fixture repo (exists check, `already exists` error on a second run, cancel mid-way leaves no folder, the parse table through `desktop.helm.cloneParse` for the Review Focus inputs). A test that the shortcut `Ctrl+Shift+G` opens the row (and `e2e/tests/settings-sheet.spec.ts` keeps passing: handler comment names `side.clone`).
- [ ] **Step 2: Docs.** `CHANGELOG.md` under `## [Unreleased]` `### Added`: "Clone from GitHub: right-click a folder, press Ctrl+Shift+G or paste a repo; it downloads in the sidebar with a progress bar, can run in the background from a bottom-strip button, and asks whether to open Claude, a terminal or nothing when done." `docs/ARCHITECTURE.md`: the `clone` module, events, `CLONES`, the strip button. `docs/DECISIONS.md`: 2026-12-08 entry with the rounds 45 and 46 picks (C inline, B strip), "gh first, git fallback", and "no header button, the folder menu, shortcut and paste cover it" (my call).
- [ ] **Step 3: Check without running the suite:** `npm run check:tags` in `e2e/` and `npm run e2e:affected -- --dry` (prints the selection only). Expected: tags found, selection lists `@clone` and `@sidebar`.
- [ ] **Step 4: Tell the user** what `e2e:affected` would run and that it runs only before the rebuild; wait for their go before running it.
