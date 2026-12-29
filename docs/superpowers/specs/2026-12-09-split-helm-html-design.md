# Split `helm.html` into part files, and `nova_session.rs` into modules (design)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The status line below is from the day it was written. The split it proposes is how the page is made now: parts listed in [page/order.txt](../../../page/order.txt), joined by [stitch.mjs](../../../tools/stitch.mjs), with tags in [areas.json](../../../e2e/areas.json); the Rust side is [nova_session](../../../src-tauri/src/nova_session/mod.rs). `helm.html` no longer exists, and neither may a `nova.html`. For adding a part, follow [CLAUDE.md](../../../CLAUDE.md) rather than this text. Steps: [the plan](../plans/2026-12-09-split-helm-html.md).

Status: proposed 2026-12-09, waiting for the user's approval. Roadmap: `docs/ROADMAP.md`, "Improve what exists", item 1.

## Intent

The user wants the best possible architecture for Helm's code: `helm.html` (21,712 lines) is hard to edit and slow to open, and `nova_session.rs` (6,478 lines, 3,290 of them tests) is the same problem on the Rust side. Two goals, in this order:

1. **Easy to edit and review:** a change lives in a small file named for what it does.
2. **Faster start, where it is real:** splitting alone does not parse less code. Real gain only comes from not loading big, rarely used features until their first use. That is a second phase, decided by a measurement.

## Goals, non-goals, anti-goals

Goals:
- The page is built from part files by one stitch step; the built page is the same single page the app and the demo load today.
- Phase 1 proves itself: the stitched page is **byte for byte identical** to today's `helm.html` before any other change.
- `nova_session.rs` becomes the module directory `nova_session/` (Rust modules, no stitching).
- Tools, tests, docs and the site build follow the new layout; nothing the user does day to day gets harder.

Non-goals:
- ES modules or a rewrite of the page's shared state (about 21,000 lines share globals and the tests read them by name; the risk is far above the gain).
- A bundler, minifier or any build step at runtime. Helm stays one page with no step between the stitched file and the browser.
- Changing behavior, the look, or any Rust interface.

Anti-goals (a success on paper that is a failure):
- A split that makes `e2e:affected` less precise, or that breaks the site demo on Netlify.
- Two ways to build the page that can drift apart.
- A `helm.html` that someone edits by habit while the build ignores it.

## Constraints

- **Security policy** (`tauri.conf.json`, never loosened): stylesheets only from Google Fonts, so CSS cannot be separate files at runtime; it stays inline and is joined at build time. Scripts may come from Helm's own files.
- **Page rules** in `CLAUDE.md`: the page starts with `<title>` then `<style>`, has no doctype, html, head or body; xterm loads from `lib/xterm`; Helm starts offline.
- **Netlify builds the site on Linux** (`node tools/build-site.mjs`), where PowerShell is not guaranteed. The stitch must therefore be Node, and `build-web.ps1` calls it.
- The page is one `<script>` with one shared scope: part order is meaning (a `const` or `class` is not hoisted). The stitch keeps the exact order.

## Approaches

- **A. Source parts, joined at build time.** Chosen. Editing gets easy; security, offline use, the site demo and tests are untouched; provably identical output.
- **B. Real script files at runtime** (classic scripts, one global scope). Per-file error traces, but CSS still has to be joined (two mechanisms), the demo and site copies need the folder, and load time does not change.
- **C. ES modules.** Cleanest on paper, a rewrite in practice; rejected for risk.
- **D. A, then lazy-load big rare features as real script files on first use.** Chosen as phase 2, only if the measurement justifies it. The security policy already allows it.

The user picked **A, then D if measured** (2026-12-09).

## Phase 1 design: parts and the stitch

**Layout** (under `page/`, name is the builder's call if it clashes with something):

- `page/order.txt`: the one ordered list of part files, one path per line. The stitch joins them in that order with nothing between them; every part file ends with its own newline as `helm.html` has it. A part not in the list, or a listed part that is missing, fails the build.
- `page/head.html` (the `<title>` and the opening `<style>`), `page/style/NNN-<topic>.css`, `page/body.html` (from `</style>` through the xterm script tags, the markup and the opening `<script>`), `page/script/NNN-<topic>.js`, `page/tail.html` (the closing `</script>`).
- **Cut points:** the existing section dividers. The 111 anchors in `e2e/areas.json` are the first cut for the script, the CSS dividers for the CSS. A part is about 800 lines at most; a region larger than that splits at its inner section comments. The first commit moves code only: no line is edited.

**The stitch:** `tools/stitch.mjs`, Node, exports `stitch(root)` (the page text) and has a command line (`node tools/stitch.mjs --out <file>`). Callers:
- `tools/build-web.ps1` (the app's `dist/index.html`, `beforeBuildCommand`) and `tools/preview.ps1` (`_preview.html`, used by the demo e2e setup) call it through `node`;
- `tools/build-site.mjs` imports it, replacing its read of `helm.html` (`checkSource` and `NEEDS` then check the stitched text, unchanged);
- the e2e demo setup and `affected.mjs` use it where they read `helm.html`.

**Proof of identity:** before the split commit lands, a script checks `stitch() === git show HEAD:helm.html` (byte equal, including line endings). The same check stays as a unit test of the stitch's rules (`tools/stitch.test.mjs`): order file complete, no stray part, every part ends in a newline, no `helm.html` in the repo.

**`helm.html` goes.** It is no longer a source file: the page is built into `dist/` and `_preview.html` only. `npm run check:tags` fails if a file named `helm.html` exists, so nobody edits a copy the build ignores.

**Tests by part:** `e2e/areas.json` replaces `html.regions` (anchors) by a map from part file (glob) to area tags, which is the same information at file grain and cannot drift. `e2e/affected.mjs` maps a changed part to its tags; a changed `page/order.txt` or `page/body.html` runs the full suite. The `head` tags (`@boot`, `@settings`) go to the parts that held them.

**Docs and rules:** `.claude/rules/architecture.md` loads on `page/**` instead of `helm.html`; `CLAUDE.md`, `docs/ARCHITECTURE.md` and the rules say "the page (`page/`)" and name the part for each section they point at; the changelog, `docs/DECISIONS.md` and the roadmap get their entries. `git blame` loses the file's history across the move; the split commit's message states that it moves code only, and `git blame -C -C` follows lines across it.

## Rust: `nova_session.rs` into `nova_session/`

Plain modules, in this order: `mod tests` (3,290 lines) moves to `nova_session/tests.rs` first (`#[cfg(test)] mod tests;`), then the remaining 3,190 lines are cut by topic into submodules re-exported from `nova_session/mod.rs` so every outside path (`nova_session::Nova`, `mic_paused`, `NOVA_TOOLS` users, and so on) stays valid. `areas.json` `rust` and `affected.mjs` learn `src-tauri/src/<module>/*.rs` (the tag check and the `cargo test` filter `nova_session::`). No signature, name or behavior changes; `cargo test --lib` has the same 594 passing tests before and after.

## Phase 2: measured startup, then maybe lazy loading

After phase 1 (and only then): measure the real app's start on a release build with the perf harness: process start to the first terminal drawn, and the script's parse and compile time, three runs. If the script's share is small the plan stops there and says so. If it is worth it (the builder proposes a bar, about 150 ms or a tenth of the start), a separate spec picks the features by size and by how few places call into them (candidates: Nova's swarm and effects, Drift, Captain's log, Spotlight, the Control center, previews), each loaded as a real script file on first use, with the page's call sites going through a tiny loader. Not part of this design's plan.

## What is left to the builder

- Exact part names and cut points inside the rule above; folder name if `page/` clashes.
- The Rust topic split (read the file; likely the session loop, the link and reconnect logic, the tool answers, the notices and counts).
- How `affected.mjs` reads parts (a glob map or a manifest), as long as it is exact per file.
- The order of commits: stitch and identity proof first, then the page move, then tools and docs, then Rust.

## Risks

- A cut in the middle of a statement or a template string: stopped by the byte-identity proof, and by cutting only at section dividers.
- The Netlify build: `build-site.test.mjs` runs the new path, and the stitch uses only Node's standard library.
- Missing `node` in a build that only had PowerShell: `cargo tauri build` and the release workflow already need Node (the e2e and site tools); the build script fails with a clear message if `node` is missing.
- A long-lived edit by another session on `helm.html` during the move: do the move in one sitting, with no other change to `helm.html` in flight.

## Calls made after the builder check (2026-12-09, the controller's; the user can change any)

- **Line endings.** The identity proof compares against `git show HEAD:helm.html` (LF in the index). `.gitattributes` gets `page/** text eol=lf` so the parts are LF on every checkout; the stitch joins bytes and never converts. `dist/index.html` and `_preview.html` are generated and git-ignored, so their endings do not matter.
- **Specs that read `helm.html` directly** (`cockpit-parser`, `offline`, `settings-sheet`, `shortcuts-new`, `shortcuts-scoped`, `nova-settings`, `nova-coverage`): they get the stitched text from one shared helper (`e2e/fixtures/page.ts`, `pageSource()`, which calls `stitch()` in process). Their assertions do not change. `check:tags` stitches in process too, so it needs no build.
- **`cargo tauri dev`** stitches once at start through `beforeDevCommand` (the same restart-after-editing rule as today). `e2e/tauri.e2e.json` follows whatever hook `tauri.conf.json` has; the builder checks both.
- **Area tags stay exact.** A part never mixes regions with different tags or `stress` flags: cuts sit on anchor boundaries, adjacent regions with identical tags may merge, and a region over 800 lines splits at inner section comments and keeps its tags. `e2e:affected` is never wider than today.
- **`head.html`, `body.html`, `tail.html`** carry today's `head` tags (`@boot`, `@settings`). Only a change to `page/order.txt` runs the full suite.
- **`dist/`** is generated (only `dist/lib/README.md` may be tracked); no step for it.
- **Docs in scope:** `CLAUDE.md`, `docs/`, `.claude/rules/`, `netlify.toml`'s comment, `CONTRIBUTING.md`, the root `ARCHITECTURE.md` if it is a second copy, `lib/README.md`, `e2e/fixtures/tui-samples.ts` text only if it matters. Mentions in `mockups/` stay as they are (history).
- **Rust visibility.** Inside `nova_session/` items may be widened to `pub(super)` or `pub(crate)` so the moved tests and the submodules compile; nothing public outside the module changes.
