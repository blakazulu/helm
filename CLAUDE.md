# CLAUDE.md

Guidance for Claude Code (claude.ai/code) in this repository.

## What this is

Nova is a desktop terminal built from one self-contained page (CSS, markup, one inline script), kept as part files under `page/` and joined by `tools/stitch.mjs` (`nova.html` does not exist; the page is one file only once stitched), that runs in two worlds:

- **The Nova desktop app (Tauri 2, Windows), the main way Nova runs:** `src-tauri/` wraps the page in WebView2 with a Rust backend (real shells, files, git, file watcher, admin, Explorer clipboard). `tools/build-web.ps1` stitches `page/` and wraps the page into `dist/index.html`.
- **Demo mode** anywhere else (browser, local preview): a fake `~/Code` folder and fake shells.

- The repo is public (MIT): https://github.com/blakazulu/nova.
- Nova was also a Claude artifact until 2026-11-29; that world, its code and the published artifact were removed (`docs/DECISIONS.md`). Do not bring it back.
- `drift/` is the source of Drift, the 3D boat race. After a change there run `node drift/build.mjs` (once before that, `npm install` in `drift/`): it writes `lib/drift/`, which is committed with it and never edited. A build stops when it is old.
- `mockups/` holds only the design round in progress (reference only, not shipped). Code, tests and docs still name past rounds: rounds 1 to 13 (and their screenshots) come back with `git show f668771:mockups/<name>`; the onboarding round and rounds 14, 18 and 19 come back from commit `574bf3d` the same way; rounds 15 to 17 and 20 to 22 were never committed, so `docs/DECISIONS.md` and the specs are the only record of what they showed and what was picked.
- `site/` is the website (https://nova.esekpo.co.il/ and `/features/`; the old `helm.esekpo.co.il` redirects there). **Every push to `master` publishes it** (Netlify, `netlify.toml`), so never push unfinished site work. Site details: `.claude/rules/site.md`.
- `docs/`: `ARCHITECTURE.md` (how the code works, read it for any area you change), `DECISIONS.md` (the user's decisions: **read it before changing behavior or look**), `ROADMAP.md` (everything still to build: Now, Later, Never), `STRESS.md` (stress findings), `architecture.html` (the clickable map: update its text with the root `ARCHITECTURE.md`), `VIDEO.md` (the first film; the current one is in `video/nova-film/README.md`).
- Code rules per area load from `.claude/rules/` when you touch the files: `architecture.md` (page parts, src-tauri), `e2e.md` (e2e), `site.md` (site), `release.md` (workflow, installer).

## Commands

Local preview (demo mode only; real mode needs the installed app). PowerShell 7 is required and script execution is disabled on this machine, hence the bypass:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1
```

It writes `_preview.html` (git-ignored): the stitched page wrapped in a doctype and `<meta charset=utf8>` (without it: quirks mode and broken characters). Serve the folder with the `mockups` entry in `.claude/launch.json` (`python -m http.server 5517`) and open `http://localhost:5517/_preview.html`. Node 24 is needed to build or preview the page (`tools/stitch.mjs` joins the parts).

The app (Rust and the Tauri CLI; `cargo` lives in `~/.cargo/bin`):

```powershell
cd src-tauri
cargo tauri dev     # debug Nova on your real folders; restart it after editing a part under `page/` (it stitches once at start)
cargo tauri build   # release + per-user NSIS installer: target\release\bundle\nsis\Nova_<version>_x64-setup.exe
cargo test; cargo clippy
```

**Never stop Nova by name** (`taskkill /IM nova.exe`, `Stop-Process -Name nova`, `pkill nova`): the user's installed Nova is also `nova.exe`, and it hosts this very session's terminal. Until the old Helm is uninstalled, its `helm.exe` is also installed and running: never stop that by name either. To end a dev build, stop only that exe by its path: `Get-Process nova | ? Path -like '*\target\*' | Stop-Process -Force`. A dev build keeps its own data and WebView2 profile in `%LOCALAPPDATA%\Helm-dev` (copied once from the installed Nova on its first start; delete the folder to copy it fresh).

Never run the installer or the release app on the user's behalf (it changes their system and shows a UAC prompt); hand them the installer path.

End-to-end tests (Playwright, Node 24, in `e2e/`; first time: `npm install` and `npx playwright install chromium` there). Run them only as the testing routine below says:

```powershell
cd e2e
npm run e2e:affected   # the normal run before a rebuild
npm run e2e            # all: builds the debug app (e2e/tauri.e2e.json) and the demo page, tests both; e2e:app / e2e:demo for one
npm run e2e:perf       # idle CPU, memory and a 50,000-line burst (e2e/perf/perf.spec.ts says how to run it on a release build)
```

Other checks: `node --test e2e/smart/smart.test.mjs e2e/affected.test.mjs` (which tests run), `node --test tools/build-site.test.mjs` (site build), `node --test tools/release-check.test.mjs` (release notes), `node --test tools/stitch.test.mjs` (joining the page parts), `node --test drift/draw.test.mjs drift/stunts.test.mjs drift/tricks.test.mjs tools/drift-file.test.mjs` (Drift's weapon draw; where its stunts are; when Space is a trick; the check for an old built file), `node --test tools/markdown.test.mjs tools/sheets.test.mjs` (Markdown preview; Excel times and CSV columns), `node --test e2e/terminal-lines.test.mjs` (the lines that links in a terminal are read from), `node --test e2e/layout-tree.test.mjs` (where the windows of a layout go), `node --test e2e/team-rules.test.mjs e2e/team-messages.test.mjs e2e/team-engine.test.mjs e2e/team-memory.test.mjs` (a team with several builders: its rules, messages, the engine with stand-ins for windows and git, and memory).

## Testing routine (every builder follows it)

The user's rules (2026-11-30) come first:

- **E2e tests run only before a rebuild (an installer build), and only for what changed.** Not while building a change, not after each edit.
- **Tell the user before starting an e2e run:** what will run and why. When every area comes out as affected, say that too.
- **Never run stress tests unless the user asks.** A reminder that `e2e:affected` prints is no reason to run them.

1. **Before a rebuild: only the affected tests.** `npm run e2e:affected` (user's picks, 2026-12-24) runs `npm run check:tags` first (every test has an area tag, `page/order.txt` and `html.parts` agree, `nova.html` does not exist), then:
   - It remembers which code each test last passed on (`e2e/.memory`, git-ignored; `e2e/smart/memory.mjs`) and runs only the tests that a change since then touches (area tags, `e2e/areas.json`), the edited specs and what failed last time. A test with no result yet is compared with `origin/master`. The `@smoke` tests come along whenever anything runs.
   - A change in `page/order.txt`, `lib.rs`, `commands.rs`, `Cargo.toml` or `Cargo.lock` asks only for the part, module or command it is about (`e2e/smart/shared.mjs`), and a new version number in `tauri.conf.json` only for what shows it. A change it cannot place (fixtures, Playwright config, the rest of `tauri.conf.json`, `e2e.rs`, start-up code, an updated package, unknown files) runs every area and says why.
   - A test that is the same in both worlds runs in the app; the demo runs its own tests and the first shared one of each file (`--twins`: all).
   - Files with a failure run once more on their own. What passes then is listed as unreliable (fix the test: tell the user), and only what fails twice fails the run.
   - `--dry` only prints the selection and counts; `--base <ref>` or `--working` leaves the memory out. `npm run e2e:area -- windows sidebar` runs chosen areas. Do not edit `page/`, `src-tauri/`, fixtures or a spec during a run: its passes would not be remembered, or not be true.
2. **Rust: `cargo test` for the changed modules.** `e2e:affected` prints the command (`cargo test --manifest-path src-tauri/Cargo.toml --lib -- search:: grep::`); `--rust` runs it too, `--rust --no-e2e` runs only that.
3. **The full suite (`npm run e2e:full`: every test, the shared ones in both worlds) only when the user asks.** `npm run hooks:install` adds an opt-in pre-push hook that runs it (`-- --remove` takes it out); never install it for the user.
4. **Stress (`npm run stress`) only when the user asks.**
5. **Reviews read code; they do not run suites.**

- Every feature adds `e2e/tests/<feature>.spec.ts` covering the app, and the demo where the feature exists there.
- Keep `e2e/areas.json` current: a new area tag goes into `areas`, a new Rust module into `rust`, a new spec gets area tags on its `describe` blocks. The page is split into part files (`page/order.txt` lists them) and `html.parts` maps each part file to its area tags: a new part goes into both. A part missing from `html.parts` or from `page/order.txt` fails `check:tags`, and an unlisted `page/` file makes `e2e:affected` run every area.

## Releases

`.github/workflows/release.yml` builds the installer on GitHub. Design: `docs/superpowers/specs/2026-12-01-installer-release-design.md`.

- **Every step needs its own yes from the user:** pushing, a trial run, a tag, publishing a draft, and deleting anything. A push to `master` also publishes `site/`.
- **Trial:** `gh workflow run release.yml --ref master` only builds and keeps the files for 7 days. No tag, release or public record, but any signed-in GitHub user can download the files: say so before asking.
- **Release:** bump the version and move the changelog entries first. A tag `v<version>` on a `master` commit then makes a draft release and a public, permanent build record (its build files are also downloadable for 7 days). If the run fails, never rerun it or delete the draft without asking. Check the draft's files (hash, `gh attestation verify`, no personal paths). The user installs and tests that exact file before the draft is published; never run it for them.
- **Never move or reuse a tag, or replace a release file.** Fix a bad release in a new version.
- `tools/release-check.mjs` checks the versions, tag and changelog and writes the release notes. Never rename their `## Changes in this version` heading: the update popup reads it (`update.rs`, `notes_from`).
- The build job runs third-party code, so it can only read the repo: never give it write access or secrets. The draft job can write, so it never checks out or runs Nova's code.

## Page rules that shape the code

- No `<!doctype>`, `<html>`, `<head>` or `<body>` in the page; it starts with `<title>` then `<style>` (that is `page/head.html`). `tools/build-web.ps1` (app) and `tools/preview.ps1` (demo) add the skeleton.
- xterm and its addons are part of Nova: `lib/xterm` (published files, byte for byte, see `lib/README.md`), loaded by relative path and copied into `dist/` by `tools/build-web.ps1`. Nova must start and open terminals offline (`e2e/tests/offline.spec.ts`); never load a start-up script from the network.
- The app's CSP (`tauri.conf.json`): scripts only from Nova's own files and jsdelivr (preview libraries, on first use); stylesheets only from Google Fonts. Hence xterm's CSS is inlined and Settings' font choices load from Google Fonts.
- `localStorage` goes through `store.get/set` (try/catch). Keys keep the old `canvas-terminal-*` prefix on purpose so saved settings survive the rename.
- Renaming something in the page that the site build uses (`NEEDS` in `tools/build-site.mjs`) fails the build: update both.

## Hard rules for all code

- **Both worlds:** keep new features working in the app and, where they make sense, the demo; Tauri-only behavior goes behind `IN_TAURI`.
- **Animations:** keep every existing animation exactly as it looks (springs, materialize, flowing links, pulsing dots, glows, ping). Performance work may make them cheaper, never different; the one exception is a setting the user chooses (Settings > Link flow: fewer frames a second, off by default).
- **Performance:** never per-output-chunk DOM work, never per-scroll-event DOM work (scroll handlers only schedule a frame).
- **Logging:** failures, timings, counts, states and sizes only. One exception (the user, 2026-12-16): `nova_trace.rs`'s talk record in development builds only (never a release build, sandbox mode or Nova's own log). Never log terminal output or screen text, file contents, clipboard contents, typed text, prompts, answers, commit messages, session ids, search queries, globs or searched paths, watch output, task commands, pairing codes, device addresses, URLs, titles or CI text.
- **Frames and IPC:** never loosen the app CSP for previews, and Nova's CSP never names localhost; an HTML preview frame never gets `allow-same-origin`; never frame a dev page straight in Nova's page; never add a `remote` capability; keep the vendored Tauri patch until upstream fixes it.
- **Ask first:** deleting files (Recycle Bin or for good), End (processes), power presets, pausing a task, Kill port.
- **Claude Code integration:** answers are typed only from a click or key on a cockpit button, and only for the question it was drawn for. Nova never writes `statusLine` into Claude Code's settings; status line mode prints nothing and keeps running the user's own command. Of Nova's hook events only `SessionStart` and `SubagentStart` print (`MOCKUPS_NOTE`). Ship never force-pushes. The user's watch and auto-model mods are the other halves of Nova's formats: change both together.
- **Teams with several builders:** Nova makes no branch and no commit on the user's branch, and deletes no work that is not in the project without asking. Answers, a yes to a website, Go on, Resume, Push, Send to the team, Put it in and Throw it away act only on the user's own click, for what the button was drawn for. Start does too, or Nova AI's call after the user's spoken approval of what she read out (never with "Work without asking me for permission" on). A team whose goal is met also gets new work from the orchestrator's `next_goal`, which Nova accepts only after the user's own sent message in its window. Nobody but the engine and the user types into a team at work, Nova AI included. One `team_git` call at a time for a team. More: `.claude/rules/architecture.md`.
- **Sandbox mode:** relaunch-as-admin code checks `e2e::active()` and never relaunches in sandbox mode.
- **Window config:** a change to the app's window in `tauri.conf.json` is repeated in `e2e/tauri.e2e.json` (with `"visible": false`; Tauri replaces the `windows` list rather than merging it, and `app.setup.ts` fails when the two drift apart).
- **Shortcuts:** `KEYS` is the one table; every handler names the ids it serves in a `/* keys: ... */` comment (`e2e/tests/settings-sheet.spec.ts` checks they match). A new or changed shortcut updates both.
- Use the latest stable version of anything added.

## Working conventions

- Design changes: show options or mockups first and wait for the user's pick (the global rule); small tweaks to an existing direction can go straight in. Present options inline (widget) or as files in `mockups/`, always newest first; do not create new artifacts.
- Test the page with `_preview.html` in the browser pane or with the `agent-browser` CLI (preferred from the terminal; it renders WebGL and real animations). The pane is often hidden, which freezes `requestAnimationFrame` (tiles created in rAF and spring moves do not run), so verify state through JS rather than screenshots.
- Every change gets an entry under `## [Unreleased]` in `CHANGELOG.md`. Versions up to 0.16.0 are in `CHANGELOG-ARCHIVE.md`.
