# Contributing to Helm

Thanks for wanting to make Helm better. This page covers running Helm from source, testing a change, and the few rules that keep Helm fast and private.

Helm is MIT licensed. If you publish a fork or build something on it, keep the [LICENSE](LICENSE) notice and credit [Helm by blakazulu](https://github.com/blakazulu/helm) with a link back.

## What you need

- Windows 10 or 11
- [PowerShell 7](https://aka.ms/powershell) (`pwsh`)
- [Rust](https://rustup.rs) and the Tauri CLI: `cargo install tauri-cli --locked`
- [Node 24](https://nodejs.org) (builds the page and runs the tests)
- Python 3, only to serve the demo page locally

## Try the demo

The demo runs in any browser with sample projects and pretend shells. From the repo folder:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1
python -m http.server 5517
```

Then open http://localhost:5517/_preview.html. The first command stitches `page/` and wraps the page in a doctype and charset into `_preview.html`, which git ignores.

## Run the app

```powershell
cd src-tauri
cargo tauri dev      # a debug Helm on your real folders; restart it after editing a part under `page/`
cargo tauri build    # release build plus the installer in target\release\bundle\nsis\
cargo test           # Rust unit tests
cargo clippy
```

## Where things are

| Path | What it is |
| --- | --- |
| `page/` | The whole front end, as part files (order in `page/order.txt`, joined by `tools/stitch.mjs`): styles, markup and one script. |
| `lib/` | xterm.js, built into Helm: the published files, unchanged, with their MIT licenses (see `lib/README.md`). |
| `src-tauri/` | The Windows app: Rust backend, Tauri config, icons, installer hooks. |
| `src-tauri/vendor/tauri/` | Tauri 2.12.7 with one security patch (see `vendor/HELM-PATCH.md`). It keeps its own license (MIT or Apache-2.0, files in that folder). |
| `tools/` | `preview.ps1` (demo page) and `build-web.ps1` (wraps the page for the app and adds `lib/`). |
| `e2e/` | Playwright tests for the app and the demo, plus stress and performance runs. |
| `docs/` | Architecture deep dive, design decisions, roadmap, stress results. |
| `mockups/` | The design round in progress (reference only, not shipped). |
| `video/` | Scripts that record and narrate the promo video. |

Start with [ARCHITECTURE.md](ARCHITECTURE.md), then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the details and [docs/DECISIONS.md](docs/DECISIONS.md) before changing how something behaves or looks.

## Testing a change

Playwright drives both the real desktop app and the demo page. First time:

```powershell
cd e2e
npm install
npx playwright install chromium
```

Then:

| Command | When |
| --- | --- |
| `npm run e2e:affected` | While working. Maps your changes (vs `origin/master`; `--working` for uncommitted only) to test areas and runs just those, plus the smoke tests. `--rust` also runs the matching `cargo test`. |
| `npm run e2e:area -- windows sidebar` | Run chosen areas. `--dry` only prints the selection. |
| `npm run e2e:full` | Once before a pull request. |
| `npm run e2e:perf` | Idle CPU, memory and a 50,000-line output burst. |
| `npm run stress -- --minutes 60` | Before a release, or after changing terminal, watcher or search code. Results in `docs/STRESS.md`. |

The app tests run Helm in **sandbox mode**: a throwaway folder with its own git projects, settings, logs and browser data. Your own folders and settings are never touched, and Helm never asks for admin rights there. Test windows open on a second screen when you have one (`HELM_E2E_SCREEN` picks a screen).

Test conventions:

- Tag every test `@app` or `@demo`, plus an area tag from `e2e/areas.json` (`npm run check:tags` checks this).
- A new feature adds `e2e/tests/<feature>.spec.ts` for the app, and for the demo where the feature exists there.
- Type text with the `typeText` helper, not `page.keyboard.type` (keys follow the active keyboard layout).
- Wait for the app (output, a prompt, a log line) instead of fixed pauses.

## Rules that keep Helm Helm

1. **One page, app and demo.** Every feature works in the Helm app and, where it makes sense, in the browser demo, through the shared `FS` and session interfaces. App-only behavior sits behind `IN_TAURI`.
2. **Privacy in logs.** Log failures, counts and timings. Never terminal output, file contents, clipboard contents, typed text, prompts, search queries or URLs.
3. **Performance.** No DOM work per output chunk or per scroll event; schedule one frame instead. Libraries for previews load on first use, never at startup.
4. **Motion stays as it is.** Performance work may make an animation cheaper, never different.
5. **Visual changes start with a picture.** For a new look or layout, open an issue with a mockup or screenshot first, so we can agree on the direction before code.
6. **Changelog.** Every change adds a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), written for users ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
7. **Security boundaries.** Never loosen the app's Content Security Policy for previews, never frame a dev server straight in Helm's page, and keep the vendored Tauri patch until upstream fixes it.

## Pull requests

1. Fork the repo and branch from `master`.
2. Make the change, with tests and a changelog line.
3. Run `npm run e2e:full` in `e2e/`.
4. Open the pull request with a short description and, for anything visual, a screenshot.
