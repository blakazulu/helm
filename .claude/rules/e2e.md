---
paths:
  - "e2e/**"
  - "src-tauri/src/e2e.rs"
  - ".taurignore"
---

# End-to-end test rules

When and what to run is the testing routine in `CLAUDE.md` (`CONTRIBUTING.md` has the short version for people from outside). This file is how the tests work and how to write them.

## What a change asks for

`npm run e2e:affected` looks up each changed file in `e2e/areas.json`: `files` (globs, the first that fits wins), `rust` and `html.parts`. `-- --dry` prints the choice and runs nothing.

- A spec asks for itself. The rest of a page part or a Rust module asks for its area tags.
- These fixtures have tags of their own: `fake-claude.mjs`, `fake-adb.*`, `clipboard.ts`, `explorer.*`, `deck.ts`, `media.ts`, `files/**`, `tui-samples.ts`, `recycle.ts`, `mouse.ts`, `mute.ts`. **A file that no glob fits runs every area:** the other fixtures (`app.ts`, `sandbox.ts`, `fake-codex.mjs` ...), `playwright.config.ts`, `src-tauri/vendor/**` (see `src-tauri/vendor/NOVA-PATCH.md`), the scripts in `video/` (not `video/site-media.mjs`), and `tools/stitch.test.mjs`, `tools/markdown.test.mjs` and `tools/sheets.test.mjs`.
- So a new fixture that only some tests use gets a line in `files`. Markdown, `docs/`, `site/` and the other Node tests ask for nothing.
- Logic that needs no window belongs in a Node test (`node --test`, the list is in `CLAUDE.md`): `e2e/team-*.test.mjs` run the team engine with stand-ins, and `e2e/team-dom.mjs` is a small stand-in for the page.

## Sandbox mode

- `app` tests launch `src-tauri/target/debug/nova.exe` (built by the `build-app` setup project with `cargo tauri build --debug --no-bundle`) in sandbox mode: `NOVA_E2E=1`, `NOVA_E2E_ROOT=<temp sandbox>`, connected over CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>`).
- Sandbox mode (`src-tauri/src/e2e.rs`) puts logs, the WebView2 profile and settings (`e2e::app_data_dir()`) under `<sandbox>\.nova-e2e\`, never the user's `C:\Code` or `%LOCALAPPDATA%\Helm`, and never relaunches through UAC. The page reads the root into `E2E_ROOT` via the `nova_e2e` command.
- Each test file gets a fresh sandbox (`alpha`: git, one modified and one untracked file; `beta`: clean git; `notes`: plain folder) and its own app.
- `stop()` (from `launchApp`) ends the app's process tree plus every process whose command line names a sandbox path (orphaned WebView2 processes) and waits until they exit; then `await removeSandbox(root)` deletes it (async on purpose: Node 24's `fs.rmSync` ignores `maxRetries`). A test that launches its own app does both in `finally`.
- The app tests point `CK.agentCmd()` at `e2e/fixtures/fake-claude.mjs`, which logs every key it receives. Other stand-ins there: `fake-codex.mjs` (auto-model for Codex), `claude-print.ts` (`claude -p`), `fake-github.ts` and `fake-installer.mjs` (updates), `fake-adb.*` (Android).

## Test screen (second-screen rule)

- The e2e build creates the window hidden (`e2e/tauri.e2e.json` repeats the app's window with `"visible": false`). In sandbox mode `e2e::place_window` (called from `lib.rs` setup) centers it on the test screen, then shows it, and logs `test window placed` with the screen and rect. Test windows never open on the main screen first.
- The window never takes the keyboard focus (`e2e::never_take_focus`, a hook that refuses activation, plus `"focus": false` in `tauri.e2e.json`), so the user's typing never lands in a test. Never call `setFocus` in a test (Tauri presses a real Alt key when Windows refuses).
- The screen: `NOVA_E2E_SCREEN` (a device name like `\\.\DISPLAY1`, or a 0-based index from the left) if its work area is at least 1280x800, else the largest non-primary screen of at least 1280x800, else the primary. Same rule in Rust (`e2e::pick_screen`) and TypeScript (`e2e/fixtures/screen.ts`, used by `tests/screen.spec.ts` and to place a `--headed` demo browser via `--window-position`): keep them in step. Demo tests are headless by default.
- Screenshots: only Nova's webview content. Never full-screen or desktop captures, also not to check placement; read positions.

## Writing tests

- Tag tests `@app` or `@demo` (projects pick by tag) plus at least one area tag from `e2e/areas.json` (`@windows`, `@sidebar`, `@search` ...) on the `test.describe`. Fixtures `app`, `sandbox`, `preview` come from `e2e/fixtures`.
- Type text with `typeText(page, text)` (insertText), never `page.keyboard.type`: key presses come out in the user's active layout (Hebrew). `keyboard.press` is for non-text keys only.
- Wait for the app (terminal echo, prompt, log line), not fixed `waitForTimeout` pauses. Poll page state with `expect.poll(() => page.evaluate(...))`, not `page.waitForFunction` (its in-page polling hits the CSP's no-eval rule).
- Only `clipboard.spec.ts` writes the Windows clipboard (its helpers retry while another program has it open).
- A test that starts a Drift race calls `mute(page)` (`e2e/fixtures/mute.ts`) first: the user hears the app's window.
- Close requests go through one long-lived PowerShell helper (`windowsClose` in `close.spec.ts`) so their timing holds under load.
- App tests run at most a quarter of the logical processors at once (project `workers`; `NOVA_E2E_APP_WORKERS` overrides). 12 at once kept the machine at 100% CPU and made timing checks flaky. A whole run has 6 workers, app and demo together (`workers` in `playwright.config.ts`, the user's limit): demo tests fill what the app tests leave.

## Stress and soak (only when the user asks)

- `npm run stress -- --minutes 60 [--only soak,flood,churn,disk,search,failure,uptime] [--build]`.
- `e2e/stress/`: `run.mjs` builds `src-tauri/target/perf/release/nova.exe` with the test config when missing; `stress.spec.ts` the scenarios, `lib.ts` the samplers, `sampler.ps1` the process numbers, `flood.mjs` the output generator. Fake agents use `fake-claude.mjs` with `FAKE_CLAUDE_SCENARIO=loop`.
- Results (CSVs, the app's log, JSON summaries) go to `e2e/test-results/stress/`. The stress project's Playwright output folder is `test-results/stress/playwright`, the other projects use `test-results/e2e`, so no Playwright run empties the results (each project empties only its own output folder at start).
- Findings and numbers: `docs/STRESS.md`.

## Tauri CLI

`.taurignore` hides `e2e/` and `drift/` from the Tauri CLI; without it the CLI takes their `package.json` for the front-end folder and `beforeBuildCommand` fails.
