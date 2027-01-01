# Contributing to Nova

Thanks for wanting to make Nova better. This page covers running Nova from source, testing a change, and the few rules that keep Nova fast and private.

Nova is MIT licensed. If you publish a fork or build something on it, keep the [LICENSE](LICENSE) notice and credit [Nova by blakazulu](https://github.com/blakazulu/nova) with a link back.

## What you need

- Windows 10 or 11
- [PowerShell 7](https://aka.ms/powershell) (`pwsh`)
- [Git](https://git-scm.com)
- [Rust](https://rustup.rs) and the Tauri CLI: `cargo install tauri-cli --locked`. Releases are built with the versions in `.github/workflows/release.yml`
- [Node 24](https://nodejs.org) (builds the page and runs the tests)
- Python 3, only to serve the demo page locally

## Try the demo

The demo runs in any browser with sample projects and pretend shells. The published one is at [nova.esekpo.co.il/demo](https://nova.esekpo.co.il/demo/). To run your own copy, from the repo folder:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\tools\preview.ps1
python -m http.server 5517
```

Then open http://localhost:5517/_preview.html. The first command stitches `page/` and wraps the page in a doctype and charset into `_preview.html`, which git ignores.

## Run the app

```powershell
cd src-tauri
cargo tauri dev      # a debug Nova on your real folders; restart it after editing a part under `page/`
cargo tauri build    # release build plus the installer in target\release\bundle\nsis\
cargo test           # Rust unit tests
cargo clippy
```

A debug build keeps its own data in `%LOCALAPPDATA%\Helm-dev`, copied once from an installed Nova. The installed app keeps its data in `%LOCALAPPDATA%\Helm`: Nova was called Helm, and some folders and ids keep that name on purpose, so nobody loses their settings.

If you work inside an installed Nova, never stop it by name (`taskkill /IM nova.exe`): that also ends the terminal you type in.

## Where things are

| Path | What it is |
| --- | --- |
| `page/` | The whole front end, as part files (order in `page/order.txt`, joined by `tools/stitch.mjs`): styles, markup and one script. |
| `lib/` | What is built into Nova: xterm.js and markdown-it (the published files, unchanged) and Drift's built file, each with its licenses (see `lib/README.md`). |
| `drift/` | The sources of Drift, the 3D boat race. After a change: `npm install` there once, then `node drift/build.mjs`, which writes `lib/drift/`. |
| `src-tauri/` | The Windows app: Rust backend, Tauri config, icons, installer hooks. |
| `src-tauri/vendor/tauri/` | Tauri 2.12.7 with one security patch (see `src-tauri/vendor/NOVA-PATCH.md`). It keeps its own license (MIT or Apache-2.0, files in that folder). |
| `src-tauri/mods/` | The auto-model and watch mods that Nova can install into Claude Code. |
| `tools/` | `stitch.mjs` (joins the page), `preview.ps1` (demo page), `build-web.ps1` (wraps the page for the app and adds `lib/`), `build-site.mjs` (the website's demo), `release-check.mjs` (versions and release notes). |
| `site/` | The website, [nova.esekpo.co.il](https://nova.esekpo.co.il/). Every push to `master` publishes it. |
| `e2e/` | Playwright tests for the app and the demo, plus unit tests of the team engine, and stress and performance runs. |
| `docs/` | Architecture deep dive, design decisions, roadmap, stress results, research. `docs/superpowers/` has the dated designs and plans. |
| `mockups/` | The design round in progress, on your own PC only: git ignores it. |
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
| `npm run e2e:affected` | Once your change is done. Runs the tests that your changes touch since each last passed on your PC, plus the smoke tests. A test with no result yet is compared with `origin/master`. |
| `npm run e2e:affected -- --dry` | Only prints the selection. `--working` looks at uncommitted changes only, `--rust` also runs the matching `cargo test`. |
| `npm run e2e:area -- windows sidebar` | Run chosen areas. |
| `npm run e2e:full` | Every test, in the app and the demo. It takes long and is not needed for a pull request, unless a maintainer asks. |
| `npm run e2e:perf` | Idle CPU, memory and a 50,000-line output burst. |
| `npm run stress -- --minutes 60` | Only when a maintainer asks for it. Results in `docs/STRESS.md`. |

These need no app and no browser, and all of them together take under a minute. Run the ones for what you changed, from the repo folder:

```powershell
node --test e2e/smart/smart.test.mjs e2e/affected.test.mjs      # which tests run
node --test tools/stitch.test.mjs tools/build-site.test.mjs     # joining the page, the website's demo
node --test tools/release-check.test.mjs                        # versions and release notes
node --test tools/markdown.test.mjs tools/sheets.test.mjs       # Markdown, Excel and CSV previews
node --test drift/draw.test.mjs tools/drift-file.test.mjs       # Drift's weapon draw, the check for an old built file
node --test e2e/terminal-lines.test.mjs                         # links in a terminal
node --test e2e/team-rules.test.mjs e2e/team-messages.test.mjs e2e/team-engine.test.mjs e2e/team-memory.test.mjs
```

The app tests run Nova in **sandbox mode**: a throwaway folder with its own git projects, settings, logs and browser data. Your own folders and settings are never touched, and Nova never asks for admin rights there. Test windows open on a second screen when you have one (`NOVA_E2E_SCREEN` picks a screen).

Test conventions:

- Tag every test `@app` or `@demo`, plus an area tag from `e2e/areas.json` (`npm run check:tags` checks this).
- A new feature adds `e2e/tests/<feature>.spec.ts` for the app, and for the demo where the feature exists there.
- A new part of the page goes into `page/order.txt` and into `html.parts` in `e2e/areas.json`; a new Rust module into `rust` there.
- At most 6 Playwright workers, as in `e2e/playwright.config.ts`.
- Type text with the `typeText` helper, not `page.keyboard.type` (keys follow the active keyboard layout).
- Wait for the app (output, a prompt, a log line) instead of fixed pauses.

## Rules that keep Nova Nova

1. **One page, app and demo.** Every feature works in the Nova app and, where it makes sense, in the browser demo, through the shared `FS` and session interfaces. App-only behavior sits behind `IN_TAURI`.
2. **Privacy in logs.** Log failures, counts and timings. Never terminal output, file contents, clipboard contents, typed text, prompts, answers, commit messages, search queries, searched paths or URLs. `CLAUDE.md` has the full list.
3. **Performance.** No DOM work per output chunk or per scroll event; schedule one frame instead. Libraries for previews load on first use, never at startup.
4. **Motion stays as it is.** Performance work may make an animation cheaper, never different.
5. **Shortcuts and colors.** A new shortcut goes into the one table, `KEYS`, and its handler names its id. A new color works in light and dark.
6. **Visual changes start with a picture.** For a new look or layout, open an issue with a mockup or screenshot first, so we can agree on the direction before code.
7. **Changelog.** Every change adds a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), written for users ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
8. **Security boundaries.** Never loosen the app's Content Security Policy for previews, never frame a dev server straight in Nova's page, and keep the vendored Tauri patch until upstream fixes it.

## Pull requests

1. Fork the repo and branch from `master`.
2. Make the change, with tests and a changelog line.
3. Run `npm run e2e:affected` in `e2e/` and the `cargo test` command it prints. Say in the pull request what you ran and what you did not.
4. Open the pull request with a short description and, for anything visual, a screenshot.

## Releases

Only the maintainer releases. A version tag makes GitHub build the installer as a draft release (`.github/workflows/release.yml`), with a checksum file and a public build record. The maintainer installs that exact file before it is published. A bad release is fixed in a new version: a tag or a release file is never replaced.
