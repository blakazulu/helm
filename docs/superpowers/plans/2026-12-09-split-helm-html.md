# Split `helm.html` and `nova_session.rs` Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. These are one-time steps for the move away from `helm.html`. To add or change a part today: put it in [page/order.txt](../../../page/order.txt) and in `html.parts` of [areas.json](../../../e2e/areas.json), as [CLAUDE.md](../../../CLAUDE.md) says. The guard in [stitch.mjs](../../../tools/stitch.mjs) now refuses a `nova.html`, and a change in `order.txt` no longer runs the whole suite ([shared.mjs](../../../e2e/smart/shared.mjs)). Design: [the design](../specs/2026-12-09-split-helm-html-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Helm's one page from part files under `page/` with a Node stitch step (output byte-identical to today's `helm.html`), and turn `nova_session.rs` into the module directory `nova_session/`.

**Architecture:** `page/order.txt` lists the part files; `tools/stitch.mjs` joins them with nothing between; every reader of `helm.html` (app build, demo preview, site build, e2e specs, `affected.mjs`) goes through it. `helm.html` leaves the repo. Rust splits as plain modules, tests first.

**Tech Stack:** Node 24 (standard library only for the stitch), PowerShell 7 wrappers, Playwright (e2e), Rust/cargo.

**Spec:** `docs/superpowers/specs/2026-12-09-split-helm-html-design.md` (read it with its closing "Calls made after the builder check").

## Global Constraints

- The stitched page is **byte for byte** `git show <BASE>:helm.html`, where BASE is the commit HEAD points at when Task 2 starts (write it in the ledger). The stitch joins bytes and never converts line endings or encodings.
- Parts are LF on every checkout: `.gitattributes` gets `page/** text eol=lf`.
- The page starts with `<title>Helm</title>` then `<style>`; no doctype, html, head or body in any part (`CLAUDE.md`). Never loosen the app CSP: CSS stays inline.
- The stitch uses only Node's standard library (Netlify builds `node tools/build-site.mjs` on Linux, where PowerShell is not guaranteed). `tools/build-web.ps1` fails with a clear message when `node` is missing.
- No behavior, look or public Rust interface changes. `cargo test --lib` stays at the same counts (594 passed, 13 ignored) before and after each Rust task.
- Area tags stay exact: a part never mixes regions with different tags or `stress` flags; `e2e:affected` is never wider than today. Only a change to `page/order.txt` runs the full suite.
- A new part must be a line in `page/order.txt` and an entry in `e2e/areas.json` `html.parts`; `npm run check:tags` fails otherwise.
- Project rules: commits are local only (no push), no AI attribution lines in commit messages, never create a branch, one heavy job at a time (Playwright at most 6 workers), e2e only before a rebuild and only for what changed (tell the user first), no stress tests, every change gets a `CHANGELOG.md` `## [Unreleased]` entry, no em or en dashes or emojis in user-facing text, UI/design changes: none in this plan.

## Review Focus

Most likely first. Each has its test in the task named.

1. **A cut inside a template string, regex or comment** changes the page: the byte-identity proof (Task 2) and the sanity test (Task 3, `pageShape`) catch it.
2. **CRLF in the working tree** (Windows, `core.autocrlf=true`): the stitch would differ from the LF original. Task 1's `partsAreLf` test reads `git ls-files --eol page/`.
3. **A part that exists but is not in `order.txt`** (silently not shipped) or a listed part that is missing: Task 1's `stitch` throws on both.
4. **Someone edits or recreates `helm.html`** by habit: Task 3's `check:tags` fails when the file exists.
5. **The Linux Netlify build** breaking on the new layout: Task 3's `build-site.test.mjs` runs `build()` on a minimal page tree in a temp folder; the stitch uses no PowerShell and no platform paths.

## Ledger notes

- BASE (the commit before the split): fill in at the start of Task 2.
- Test counts before the Rust tasks: write the `cargo test --lib` totals at the start of Task 5.

---

### Task 1: The stitch and its rules

**Files:**
- Create: `tools/stitch.mjs`, `tools/stitch.test.mjs`
- Modify: `.gitattributes` (one line)

**Interfaces:**
- Produces (later tasks rely on these exact names):
  - `export function partList(root: string): string[]`: reads `<root>/page/order.txt` (one path per line, relative to `page/`, blank lines and lines starting `#` ignored) and returns the paths in order. Throws `Error` with the message `page/<path> is listed in order.txt but missing` for a listed file that does not exist, and `page/<path> is not listed in order.txt` for any file under `page/` (except `order.txt`) that is not listed.
  - `export function stitch(root: string): string`: the page text, the listed parts joined in order with nothing between them. Throws `page/<path> does not end with a newline` for a part whose last byte is not `\n`.
  - `export function assertNoHelmHtml(root: string): void`: throws `helm.html must not exist: the page is built from page/ (see page/order.txt)` when `<root>/helm.html` exists.
  - Command line: `node tools/stitch.mjs [--out <file>]` writes the stitched page to the file, or to stdout without `--out`; exit code 1 and the message on stderr on any thrown error.

- [ ] **Step 1: Write the failing tests in `tools/stitch.test.mjs`** (`node:test`, a temp folder per test from `mkdtempSync(join(tmpdir(), 'helm-stitch-'))`): `joins the listed parts in order with nothing between them` (two parts `a\n` and `b\n` give `a\nb\n`), `a listed part that is missing throws`, `a part not listed throws` (message above, both exact), `a part without a final newline throws`, `blank and # lines in order.txt are ignored`, `assertNoHelmHtml throws when helm.html exists and not otherwise`, `the command line writes --out and fails with exit code 1 on a missing part` (spawn `process.execPath`), and `partsAreLf` (runs `git ls-files --eol page/` in the real repo root and asserts every line starts with `i/lf` and has `w/lf`; skipped with a clear message when `page/` has no tracked files yet).
- [ ] **Step 2: Run** `node --test tools/stitch.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `tools/stitch.mjs`** per the Interfaces block (read files as Buffers and concatenate with `Buffer.concat`, decode once with `'utf8'` at the end, so bytes pass through unchanged). Add the `.gitattributes` line `page/** text eol=lf` with a one-line comment above it saying why.
- [ ] **Step 4: Run** `node --test tools/stitch.test.mjs`. Expected: all pass.
- [ ] **Step 5: Commit** `git add tools/stitch.mjs tools/stitch.test.mjs .gitattributes` with the message "Page stitch: joins page/ parts in the order of page/order.txt, byte for byte, with its rules tested". Add the `CHANGELOG.md` Changed line in Task 4, not here.

---

### Task 2: Cut `helm.html` into parts and prove the identity

**Files:**
- Create: `page/order.txt`, `page/head.html`, `page/body.html`, `page/tail.html`, `page/style/NNN-<slug>.css`, `page/script/NNN-<slug>.js`
- Create (not committed): a throwaway script `split-page.mjs` in the session scratchpad that makes all of the above
- Modify: `e2e/areas.json` (adds `html.parts`; `html.regions` and `html.file` stay until Task 3)
- Test: `tools/stitch.test.mjs` (adds the identity test)

**Interfaces:**
- Consumes: `stitch(root)` from Task 1; `e2e/areas.json` `html.regions` (anchor, tags, stress) and `html.head`.
- Produces: the `page/` tree, and `html.parts` in `e2e/areas.json`: an array in `order.txt` order of `{ "file": "<path relative to page/>", "tags": ["@..."], "stress": true? }`, one entry per listed part (the three non-numbered parts carry `html.head`'s tags).

- [ ] **Step 1: Record BASE** (`git rev-parse HEAD`) in the ledger. The working tree must have no other change to `helm.html`.
- [ ] **Step 2: Write the cut script** (scratchpad, not committed). Rules, exactly:
  - Boundaries (1-based line numbers of `helm.html`): line 1; every line that starts (after leading spaces) with an `html.regions` anchor (each found exactly once, as `affected.mjs` already does); the line equal to `</style>` that closes the first `<style>` (today line 3033); the first line equal to `<script>` after it (today line 3080); the last line (`</script>`, today 21712). Pieces run from a boundary to the line before the next.
  - `head.html` = lines 1 to 2 (`<title>Helm</title>` and `<style>`). Pieces before `</style>` go to `style/`. The piece from `</style>` up to and including the `<script>` line is `body.html` (it holds the xterm script tags and the markup). Pieces after go to `script/`. The last line (`</script>`) is `tail.html`.
  - A piece over 800 lines is cut again at inner divider lines (lines starting `/* ----`, `// ----` or `/* ====`) nearest 800-line multiples; a piece with no inner divider stays whole. Pieces keep the tags of the region they came from; adjacent pieces of regions with identical tags and `stress` may be merged while the result stays under 800 lines.
  - Names: `NNN-<slug>` where NNN counts 010, 020, ... in order and `<slug>` is the anchor text lower-cased, non-alphanumerics to `-`, at most 40 characters.
  - Every piece is written byte-exact (split on `\n` keeping the newline); `page/order.txt` lists the files in order; `html.parts` is written from the same pieces.
- [ ] **Step 3: Write the failing identity test** in `tools/stitch.test.mjs`: `the stitched page equals helm.html at BASE`: `stitch(ROOT) === execFileSync('git', ['show', 'BASE:helm.html'], {encoding:'utf8', maxBuffer: 64e6})` with the BASE commit id pasted in from the ledger (this test is deleted in Task 3, when `helm.html` goes; it is the proof, not a standing test). Run it: FAIL (no `page/` yet).
- [ ] **Step 4: Run the split script.** Run the identity test again: it must pass; if not, fix the script (never edit a part to make it pass) and rerun from a clean `page/`.
- [ ] **Step 5: Check the parts** with `node --test tools/stitch.test.mjs` (the `partsAreLf` test now runs on tracked files: `git add page` first) and `git diff --stat` (only new files plus `e2e/areas.json`).
- [ ] **Step 6: Commit** `page/`, `e2e/areas.json` and the test with the message "Page parts: helm.html cut at its section dividers into page/ (moves code only, no line changed); the stitched page equals helm.html byte for byte. git blame -C -C follows lines across this commit". `helm.html` still exists and is still what everything builds from.

---

### Task 3: Everything builds from the stitch; `helm.html` goes

**Files:**
- Modify: `tools/build-web.ps1`, `tools/preview.ps1` (comment only), `tools/build-site.mjs`, `tools/build-site.test.mjs`, `e2e/areas.json`, `e2e/affected.mjs`, `e2e/setup/demo.setup.ts`, `e2e/tests/cockpit-parser.spec.ts`, `nova-coverage.spec.ts`, `nova-settings.spec.ts`, `offline.spec.ts`, `session-place.spec.ts`, `settings-sheet.spec.ts`, `shortcuts-new.spec.ts`, `shortcuts-scoped.spec.ts`, `e2e/fixtures/tui-samples.ts` (a comment line only if it names the file as a source), `.claude/rules/architecture.md` (front-matter path)
- Create: `e2e/fixtures/page.ts`, `e2e/affected.test.mjs`
- Delete: `helm.html`, the identity test from Task 2

**Interfaces:**
- Consumes: `stitch`, `assertNoHelmHtml` (Task 1); `html.parts` (Task 2).
- Produces:
  - `e2e/fixtures/page.ts`: `export function pageSource(): string` (runs `node tools/stitch.mjs` and caches the text for the process).
  - `e2e/affected.mjs`: `pageParts(): { parts: { file: string; tags: string[]; stress: boolean }[]; errors: string[] }` (replaces `htmlRegions`; errors for a part in `order.txt` with no `html.parts` entry, an entry with no part, an unknown tag, or `helm.html` existing); and a pure export `tagsForChange(file: string, parts): { tags: string[] } | { full: string }` (a `page/order.txt` change returns `{ full: 'page/order.txt: changes what the page is made of' }`; a listed part returns its tags; anything else under `page/` returns `{ full: ... }`).
  - `areas.json`: `html` becomes `{ "head": [...], "parts": [...] }` (the `file` and `regions` keys go); the file rule `{ "glob": "helm.html", "tags": "html" }` becomes `{ "glob": "page/**", "tags": "html" }`.

- [ ] **Step 1: Write the failing tests.** `e2e/affected.test.mjs` (`node --test`): `tagsForChange maps a part to its own tags`, `a change to page/order.txt is the full suite`, `pageParts reports a part missing from html.parts`, `pageParts reports helm.html existing`. `tools/build-site.test.mjs`: change its fixtures to build a minimal page tree (`page/order.txt`, `page/head.html`, `page/script/010-a.js` containing the `NEEDS` lines, `page/tail.html`) in the temp root, and add `build() on that tree writes site/demo/index.html that contains the stitched text` and `checkSource still names a missing NEEDS entry` against the stitched text. Add a stitched-page sanity test in `tools/stitch.test.mjs`: `pageShape`: `stitch(ROOT)` starts with `<title>Helm</title>\n<style>\n`, ends with `</script>\n`, and contains exactly one line equal to `<script>` after the first `</style>` line. Run all three files: expected FAIL.
- [ ] **Step 2: Implement.** `build-web.ps1`: replace the `Get-Content helm.html` read by running `node <tools>/stitch.mjs --out <temp file>` and reading that file as UTF-8 (fail with "Node is needed to build the page" if `node` is not on the path). `build-site.mjs`: `const html = stitch(root)` instead of the `helm.html` read. The seven specs and `demo.setup.ts`: replace each direct read of `helm.html` with `pageSource()` (the marker and "exactly once" assertions stay as they are). `affected.mjs`: `pageParts` and `tagsForChange` as above; `check()` calls `pageParts()`, `assertNoHelmHtml`, and prints `<n> page parts in order`; the changed-file loop uses `tagsForChange` for `page/**` files (the diff-line-range logic for `helm.html` goes). `areas.json` as above. `architecture.md` front-matter: `"helm.html"` becomes `"page/**"`.
- [ ] **Step 3: Delete `helm.html`** (`git rm helm.html`) and the Task 2 identity test.
- [ ] **Step 4: Run** `node --test tools/stitch.test.mjs tools/build-site.test.mjs e2e/affected.test.mjs` (pass), then `cd e2e; npm run check:tags` (pass: tests tagged, parts mapped, no `helm.html`), then `pwsh -NoProfile -ExecutionPolicy Bypass -File tools/build-web.ps1` and confirm `dist/index.html` has the same size as before the split (note the size from a build at BASE in the ledger: build once at the start of Task 2).
- [ ] **Step 5: Run the affected e2e**: tell the user first what runs and why, then `npm run e2e:area -- boot settings nova` (the specs that changed readers plus a smoke of the page) in `e2e/`; expect no new failures (two known flaky tests: `app-smoke` log ERROR line, `keytips` timing; rerun them alone once).
- [ ] **Step 6: Commit** "The page is built from page/ everywhere: build-web, preview, the site build, the e2e specs and e2e:affected go through the stitch; areas.json maps each part to its tags; helm.html is gone and check:tags fails if it comes back".

---

### Task 4: Docs, rules, changelog and roadmap

**Files:**
- Modify: `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md`, `.claude/rules/architecture.md`, `.claude/rules/site.md`, `.claude/rules/e2e.md` (if it names the file), `netlify.toml` (comment), `CONTRIBUTING.md`, the root `ARCHITECTURE.md` if it is a second copy, `lib/README.md`, `CHANGELOG.md`

**Interfaces:** none (text).

- [ ] **Step 1: Find every mention**: `grep -rn "helm.html" --include=*.md --include=*.toml --include=*.ps1 --include=*.mjs --include=*.ts .` excluding `mockups/` and `node_modules`. List them in the ledger.
- [ ] **Step 2: Update each** to the new facts: the page is built from `page/` (parts in `page/order.txt`; the stitch is `tools/stitch.mjs`; `helm.html` does not exist); where a doc points at a section "in `helm.html`", say "in the page" and name the part file that holds it (look it up in `page/order.txt` by the section's divider text). `CLAUDE.md` page rules: the page still starts with `<title>` then `<style>` (that is `page/head.html`), `cargo tauri dev` still needs a restart after editing a part, the e2e routine's "helm.html regions" become "page parts" (`html.parts`). `docs/DECISIONS.md` gets a section "The page is built from parts (2026-12-09)" (why: easy to edit; the identity proof; `helm.html` gone; Phase 2 is measurement first). `docs/ROADMAP.md` item 1 says the page half is done and what is left (the Rust half and Phase 2).
- [ ] **Step 3: `CHANGELOG.md`** `## [Unreleased]` Changed: "Helm's page is now built from part files under `page/` (the same single page as before, joined by `tools/stitch.mjs`); nothing changes in how Helm looks or behaves."
- [ ] **Step 4: Verify** `cd e2e; npm run check:tags` still passes and `grep` finds no stale source claim about `helm.html`.
- [ ] **Step 5: Commit** "Docs, rules and roadmap for the page parts".

---

### Task 5: `nova_session/` with its tests in their own file

**Files:**
- Move: `src-tauri/src/nova_session.rs` to `src-tauri/src/nova_session/mod.rs` (`git mv`)
- Create: `src-tauri/src/nova_session/tests.rs`
- Modify: `e2e/areas.json` (`rust`), `e2e/affected.mjs` (the Rust file listing)

**Interfaces:**
- Produces: `nova_session/mod.rs` keeps every public path (`nova_session::Nova`, `mic_paused`, `ACT_RULES`, ...) and ends with `#[cfg(test)] mod tests;`; `tests.rs` starts with `use super::*;`. `areas.json` `rust` keys a directory as `"nova_session/"` (value as today's `"nova_session.rs"` entry); `affected.mjs` lists `src-tauri/src/*.rs` and `src-tauri/src/*/*.rs`, accepts a `rust` key for either `<file>.rs` or `<dir>/`, and a changed file under a mapped directory takes that entry's tags and the cargo filter `nova_session::`.

- [ ] **Step 1: Ledger the baseline:** `cargo test --manifest-path src-tauri/Cargo.toml --lib` totals (594 passed, 13 ignored) and `cargo clippy --manifest-path src-tauri/Cargo.toml --lib` clean.
- [ ] **Step 2: Write the failing check:** `e2e/affected.test.mjs` gains `a changed src-tauri/src/nova_session/tests.rs maps to the nova_session entry's tags and filter` and `check lists nested rust files` (against `areas.json`); run: FAIL.
- [ ] **Step 3: Move and cut.** `git mv` the file; move the `#[cfg(test)] mod tests { ... }` block (from line 3191 to the end) verbatim into `tests.rs` (drop the outer `mod tests {` braces and one indent level; keep `use super::*;` as its first line); replace the block in `mod.rs` by `#[cfg(test)] mod tests;`. Where a test needs a private item of the parent, widen that item to `pub(super)` (never `pub`). Update `areas.json` and `affected.mjs` as in the Interfaces block.
- [ ] **Step 4: Verify:** `cargo test ... --lib` shows exactly the baseline counts; `cargo clippy` clean; `node --test e2e/affected.test.mjs` and `npm run check:tags` pass.
- [ ] **Step 5: Commit** "nova_session is a module directory; its tests live in nova_session/tests.rs (moves code only)".

---

### Task 6: Move Nova's wording and rules out of the session file

**Files:**
- Create: `src-tauri/src/nova_session/rules.rs`, `src-tauri/src/nova_session/words.rs`
- Modify: `src-tauri/src/nova_session/mod.rs`

**Interfaces:**
- Produces: `mod rules;` and `mod words;` in `mod.rs`, each re-exported with `pub use rules::*;` and `pub use words::*;` so every existing path (`nova_session::ACT_RULES`, `stop_only`, `bye_said`, `MissGuard`, `sounds_like_command`, `says_cant`, ...) is unchanged. `rules.rs`: the prompt and text constants (`PHASE2_RULES`, `ACT_RULES`, `WAKE_RULE`, `TALK_RULE`, `SAMPLE_SYSTEM`, `RESTYLE_SAY`, `CONTEXT_HEAD`, `STALL_TEXT`, `TOOL_SLOW_TEXT`, `MIC_PAUSED_TEXT`, `MIC_BACK_TEXT`, `NUDGE_TEXT`, and their small helpers `system_text`, `lang_rule`, `talk_system`). `words.rs`: the word lists and the pure functions over them (`STOP_WORDS`..`bye_alone`, `ACT_EN`..`says_cant`, `NOT_CANT`, `MissGuard` and its impl, `sample_kind_word`, `sample_lang_word`).

- [ ] **Step 1: Ledger** the `cargo test --lib` totals.
- [ ] **Step 2: Move** the items verbatim (comments with them), one file at a time, `cargo check` after each; widen private items to `pub(super)` only where the other file or `tests.rs` needs them.
- [ ] **Step 3: Verify:** same counts as the ledger; `cargo clippy` clean; `git diff --stat -M` shows moved lines, not rewritten ones.
- [ ] **Step 4: Commit** "nova_session: Nova's rules text and word lists in their own files (moves code only)".

---

### Task 7: Move the session handle and the talk setup

**Files:**
- Create: `src-tauri/src/nova_session/handle.rs`, `src-tauri/src/nova_session/setup.rs`
- Modify: `src-tauri/src/nova_session/mod.rs`

**Interfaces:**
- Produces: `handle.rs`: `Nova` and its `impl`, `Side`, `Claimed`, `Running`, `Ui`, `Slot` with its `Drop`, `Pending`, `lock`, `NovaEvent`, `PlayPeak`; `setup.rs`: `Mode`, `Env`, `chime`, `prepare`, `prepare_in`, `remember`, `context_text`. `mod.rs` keeps the session loop (the rest) and re-exports with `pub use` so no outside path changes (`crate::nova_session::Nova`, `prepare`, ...).

- [ ] **Step 1: Ledger** the totals. **Step 2: Move** as in Task 6 (verbatim, `cargo check` after each file). **Step 3: Verify** counts, clippy, `git diff --stat -M`. **Step 4: Commit** "nova_session: the Nova handle and the talk setup in their own files (moves code only)".

---

### Task 8: Measure startup (Phase 2's first step; no code change to Helm)

**Files:**
- Create: `e2e/perf/startup.spec.ts` (tag `@perf`, uses `e2e/perf/procs.ts` if present, else the helpers in `perf.spec.ts`)
- Modify: `docs/DECISIONS.md` (the result), `docs/ROADMAP.md`

**Interfaces:**
- Consumes: a release build made with `CARGO_TARGET_DIR=src-tauri\target\perf` and `--config e2e/tauri.e2e.json` (see the header of `e2e/perf/perf.spec.ts`), `HELM_E2E_EXE`.
- Produces: `startup.json` in the test's output folder with, per run (3 runs, medians printed): `navigationMs` (`performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd`), `scriptMs` (CDP `Performance.getMetrics` `ScriptDuration` at the first terminal's first output), `firstTerminalMs` (process start to the first terminal with output, from `tiles`).

- [ ] **Step 1:** Write the spec; run it on the release build; write the medians into `docs/DECISIONS.md` under the page-parts section.
- [ ] **Step 2: Decide in the document, with the numbers:** if the script's share of start is under about 150 ms or a tenth of `firstTerminalMs`, write "no lazy loading: not worth it" in the roadmap and stop; otherwise write that a separate spec for Phase 2 (D) is needed and list the largest rarely used features by line count of their parts.
- [ ] **Step 3: Commit** "Startup measured on a release build; the decision about lazy loading is recorded".

---

## Self-review

- **Spec coverage:** layout and stitch (Tasks 1 to 2), identity proof (2), `helm.html` removed with its guard (3), tests by part and `areas.json` (2, 3), Netlify path (3), docs and rules (4), Rust tests first then topic split (5 to 7), Phase 2 measurement (8), line endings and calls from the builder check (Global Constraints, Tasks 1 and 3), the full-suite rule for `order.txt` (3).
- **Not here on purpose:** Phase 2's lazy loading itself (its own spec if Task 8 says it is worth it).
- **Type consistency:** `stitch`, `partList`, `assertNoHelmHtml` (Task 1) are used with those names in Tasks 2 and 3; `html.parts` entries `{file, tags, stress}` are the same in Tasks 2 and 3; `pageSource` (Task 3) is the only reader helper for the specs.
