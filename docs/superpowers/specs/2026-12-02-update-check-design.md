# Update check and in-app update: design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Implemented in [update.rs](../../../src-tauri/src/update.rs) and [part 780](../../../page/script/780-update-check-a-popup-at-the-bottom-left.js), tested in [update.spec.ts](../../../e2e/tests/update.spec.ts). The repo is now `blakazulu/nova`, the file is `Nova_<version>_x64-setup.exe`, and the test variables start with `NOVA_`, not `HELM_`. The review on 2026-12-02 added rules about hosts and admin rights that this text does not have: see "Update check and in-app update" in [DECISIONS.md](../../DECISIONS.md). Steps: [the plan](../plans/2026-12-02-update-check.md).

**Status:** design, 2026-12-02. Look: `mockups/round21/3-release.html` (the user's pick). Model: Findra's update window (`C:\Code\Personal\findra\docs\superpowers\specs\2026-09-28-update-window-design.md`).

## Why

Installers now come from GitHub releases (`docs/superpowers/specs/2026-12-01-installer-release-design.md`). Nobody finds out about a new version unless they look. When Helm starts it should say so, and let the person update without leaving the app. 0.11.2 and older cannot do this: the first version with the checker is installed by hand once.

## What the person sees

- **At every start**, Helm asks GitHub for the latest release. If it is newer than the running version, a popup slides up at the **bottom left** of the window (look: `3-release.html`): "A new Helm is ready", `0.11.2 -> 0.11.3`, the installer size, up to three lines of what changed, and three choices:
  - **Update now.** If agents are working or terminals are open, the popup first says what will close ("2 agents are working and 5 terminals are open") and asks once, with an orange "Close and update" button. Otherwise it goes straight on. Helm downloads the installer, checks it, closes through its normal close path (the unsaved-files question included; answering Cancel there cancels the update and the popup returns to its first state), installs, and opens again.
  - **On next close.** Helm downloads and checks the installer now, quietly. The popup becomes "Ready for when you close Helm" (with "Update now instead" and "Cancel"). When the person quits Helm for any reason, the installer runs and Helm does not open again.
  - **Dismiss** (and the x). Hides the popup for this launch only. It comes back at every start until Helm is updated.
- **Downloading** shows a bar and "2.1 of 4.3 MB". Cancel stops it and deletes the partial file.
- **Failures** that follow an action (a download that does not arrive, a checksum that does not match, an installer that did not run) say so in the popup, say that nothing was installed, and offer Try again and Dismiss. A check that fails at start (no internet, GitHub down) shows nothing.
- **Settings > About** gets "Check for updates when Helm starts" (on by default) and a **Check now** button. Check now asks whatever the switch says, because the person asked, and answers in the row ("You have the latest version", "Could not reach GitHub"), or opens the popup when there is an update.

## The check

- One anonymous HTTPS GET of `https://api.github.com/repos/blakazulu/helm/releases/latest`, once per start, a few seconds after the page is ready (never during start-up). No account, no identifiers, user agent `Helm`, the version is not sent.
- It keeps the tag, the release notes, and the installer asset `Helm_<version>_x64-setup.exe` (name, size, download URL, `digest` of the form `sha256:...`). `/latest` never returns drafts or pre-releases.
- It offers an update only when the tag is `vX.Y.Z`, is newer than `CARGO_PKG_VERSION` by a plain numeric compare, and the installer asset and its digest are both present. Anything else: no popup, no message.
- **What changed** is the bullet lines under `## Changes in this version` in the release notes (`notes()` in `tools/release-check.mjs` writes that heading; keep the two in step and test it). The popup shows the first three, shortened, and none when the section is missing.
- Debug builds (`cargo tauri dev`) do not check at start. In sandbox mode (`HELM_E2E=1`) the address can be replaced with `HELM_UPDATE_URL`, and only there, so the tests can use a local fake GitHub.

## Download, checks and hand-off

- Only when the person chooses Update now or On next close. Into `<app data>\updates\` (`e2e::app_data_dir()`), as the asset's own name.
- HTTPS only. The URL and every redirect must stay on `github.com` or a host ending in `.githubusercontent.com`, or the download is refused before a byte is written. The declared size must be at most 64 MB. The download stops at the declared size.
- Nothing runs until the file's length equals the declared size **and** its SHA-256 equals the release's `digest`. A release without a digest is never offered. This protects against a broken, truncated or swapped download. It does not protect against someone who controls the GitHub account and publishes a bad installer with a matching digest; the build record (`gh attestation verify`) and, one day, code signing cover that. The README says so plainly.
- The installer is the Helm NSIS installer, per user, so **no administrator prompt**. Update now starts it with `/S /UPDATE /R`: silent, update mode (it refuses a downgrade), and start Helm again as the signed-in user afterwards (`/R` runs it unelevated; Helm's own Start as administrator setting then behaves as at any start). On next close starts it with `/S /UPDATE` and no `/R`.
- The installer must **outlive Helm**. It is started outside Helm's kill-on-close job (`job.rs`), and Helm exits right after starting it. The installer's own check (`CheckIfAppIsRunning`) stops Helm if it is still there. A test proves the installer survives Helm's close.
- A failure after the installer has started is the installer's to report. Helm does not watch it.
- `updates\` is emptied at every start, and by uninstalling.

## Privacy, logs and docs

- The README says Helm makes one anonymous request to GitHub at start, that it downloads and installs only after a click, and how to turn the check off. Settings shows the same in one line under the switch.
- Logs carry the outcome, the sizes and times only: never the notes, the URL or the version numbers beyond "newer found".
- `CHANGELOG.md` (the in-app update, and the first version that has it), `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` and the Keyboard/Settings notes in `CLAUDE.md` change with it. `e2e/areas.json` gets the new Rust module and the page region.

## Goals, non-goals, anti-goals

- **Goals:** the person always learns about a new version; updating takes two clicks; a bad download never runs.
- **Non-goals:** automatic updates without a click; release channels or pre-releases; delta updates; updating a source build; an "update available" mark outside the popup; a way to skip one version.
- **Anti-goals:** closing work without saying so; a request or file on disk that the person did not start with a click (apart from the one anonymous check); any secret in the build (so no Tauri updater plugin, which needs a signing key and conflicts with the release rule that the build gets no secrets).

## Approaches

1. **Findra's way, in Helm's Rust (chosen).** One request, our own download with the host rule and digest check, the NSIS installer run silently. Matches the rest of Helm and the release setup; no secret; the user's pick.
2. **Tauri's updater plugin.** Handles download and install, but needs a signing key and a `latest.json` in each release. Breaks the release rule that the build job has no secrets.
3. **Only tell the person and open the releases page.** Simplest, but it is not "update in the app".

## Left to the builder

- Module name and split in Rust (`update.rs`; the HTTP client crate, newest stable; `sha2` for the digest). Command names and the page's state object (`UP`, `up*`), following the Drift and Remote status patterns.
- How the page counts working agents and terminals for the warning (`ckWaiting`, `AGP`, `tiles`), and how it asks Rust to exit after the installer has started.
- Exact timings and the spring of the popup (slide up and fade in about 320 ms, out faster; reduced motion fades only; never animated by a key press).
- The popup in the demo: it never checks there.

## Tests (e2e, `@update`)

A local fake GitHub (latest-release JSON, an asset, redirects) and a fake installer that logs its arguments. Cover: newer, same and older versions; missing digest; a redirect to another host; a wrong size and a wrong digest (nothing runs); Dismiss and the popup returning at the next start; the switch off; the agents warning; On next close installing at quit with `/S /UPDATE` and no `/R`; Update now with `/S /UPDATE /R`; Cancel in the unsaved-files question; and the installer surviving Helm's close.
