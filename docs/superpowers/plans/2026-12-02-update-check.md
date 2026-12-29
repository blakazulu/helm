# Update check and in-app update Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The Rust half is [update.rs](../../../src-tauri/src/update.rs), the popup [part 780](../../../page/script/780-update-check-a-popup-at-the-bottom-left.js). Names changed: `NOVA_UPDATE_RUN` instead of `HELM_UPDATE_RUN`, `Nova_<version>_x64-setup.exe` and the repo `blakazulu/nova`. The popup reads the release notes under a fixed heading, which [release-check.mjs](../../../tools/release-check.mjs) writes: do not rename it. The round 21 mockups were never committed. Design: [the update check](../specs/2026-12-02-update-check-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At every start Helm asks GitHub for a newer release and, in a popup at the bottom left, offers Update now, Update on next close, or Dismiss, installing the checked installer without leaving the app.

**Architecture:** A new Rust module `update.rs` holds a pure core (release parsing, version compare, host rule) and the effects (one HTTPS request, a checked download, starting the NSIS installer outside Helm's kill-on-close job). Commands in `commands.rs` expose it. The page (`helm.html`) owns the popup, the counts for the warning, the close path and the Settings rows. Tests are Rust unit tests plus app e2e against a local fake GitHub and a fake installer.

**Tech Stack:** Rust (Tauri 2, one HTTP client crate, `sha2`), the one-file page, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-update-check-design.md`. Look: `mockups/round21/3-release.html` (copy its CSS and markup, with classes renamed `.upd*` and ids `upd-*`, so nothing clashes with the page).

## Global Constraints

- **No commits, no pushes, no branch** (the user asks for them; master only). Never `git add -A` or `git add .`: the working tree also holds unpushed website files that must stay out of every commit, because a push to `master` publishes `site/`.
- Rust: newest stable crates. The HTTP client is one crate; use the version already in `Cargo.lock` if it fits (`reqwest` 0.13.x is there), with rustls and no default features it does not need. `sha2` for the digest.
- Offer an update only for a tag `vX.Y.Z` (digits only) newer than `CARGO_PKG_VERSION`, with an installer asset named `Helm_<X.Y.Z>_x64-setup.exe` and a `digest` of the form `sha256:<64 hex>`.
- HTTPS only; the URL and every redirect on `github.com` or `*.githubusercontent.com`; declared size at most 64 MB (`64 * 1024 * 1024`); stop at the declared size; length and SHA-256 must both match before anything runs.
- Installer arguments: Update now `/S /UPDATE /R`; On next close `/S /UPDATE`. The installer is started outside Helm's job (`job.rs`) and survives Helm closing.
- The check is one anonymous GET, user agent `Helm`, no version sent, once per start, after the page is ready. Debug builds do not check at start. `HELM_UPDATE_URL` (the API address, `http://127.0.0.1` allowed) and `HELM_UPDATE_RUN` (a program run in place of the installer, given the file path then the installer arguments) work **only** when `e2e::active()`.
- Logs: outcomes, sizes and times only. Never notes text, URLs, or version numbers beyond a count or "newer".
- Page rules: no start-up script from the network; every CSS size `calc(Npx*var(--k))`; the popup never takes the keyboard focus and is not animated by a key press; reduced motion fades only; works at the smallest window size and large UI scale. Demo mode never checks.
- No em or en dashes, no emojis, in any text a person reads. Every change goes under `## [Unreleased]` in `CHANGELOG.md`.
- Testing routine (CLAUDE.md): Rust `cargo test --manifest-path src-tauri/Cargo.toml --lib -- update::` per task with `-j` at half the cores. **E2e runs only in Task 8's last step (the affected tests), after telling the user what runs and why. The one exception: Tasks 4 to 6 each run only the new `update.spec.ts`, and only if the user said yes to that when the plan was approved (ask once before Task 4, and say so if the answer is no: then those tasks check their tests by reading and run them in Task 8).** No stress tests. `src-tauri/target` was deleted, so the first cargo build compiles Tauri from scratch (about 6 minutes).

## Review Focus

1. GitHub answers 403 (rate limit), an HTML error page, an empty body or broken JSON: no popup, no console error, Helm starts normally. Test in Task 2 (check) and Task 7 (page).
2. A tag that is not plain `vX.Y.Z` (`v0.12`, `v0.11.3-rc1`, `latest`), a latest release older than or equal to the running one (a dev build ahead of GitHub): ignored. Task 1.
3. A download that stops half way, runs out of disk space or is cancelled: the partial file is deleted, the popup says nothing was installed and offers Try again. Task 2 and Task 7.
4. The person answers Cancel in the unsaved-files question during Update now: nothing is downloaded or started, and the popup is back at its first state. Task 7.
5. The popup at the smallest window and at the largest UI scale: fully inside the window, buttons not clipped, nothing under it becomes unreachable except the corner it covers. Task 7.
6. No internet at start: the check ends quickly in the background and never delays the first window or terminal. Task 7.

## File Structure

- Create `src-tauri/src/update.rs`: core and effects. Register `mod update;` in `lib.rs`.
- Modify `src-tauri/src/settings.rs` (a field), `src-tauri/src/commands.rs` (commands), `src-tauri/src/lib.rs` (command list, managed state, the exit hook), `src-tauri/Cargo.toml`.
- Modify `helm.html`: popup CSS and markup, `UP` state with `up*` functions, the `desktop.helm` bridge entries, the Settings > About rows.
- Create `e2e/fixtures/fake-github.ts`, `e2e/fixtures/fake-installer.mjs`, `e2e/tests/update.spec.ts` (tags `@app @update`, plus `@settings`), a Rust test of the notes format, and one pin of the `## Changes in this version` heading in `tools/release-check.test.mjs`.
- Docs: `README.md`, `CHANGELOG.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md` (two short lines only: it is over 40 KB), `e2e/areas.json`.

### Task 1: The pure core

**Files:** Create `src-tauri/src/update.rs`; modify `lib.rs` (`mod update;`).

**Interfaces:**
- Produces:
  - `pub struct Offer { pub version: String, pub notes: Vec<String>, pub size: u64, pub url: String, pub sha256: String }` (Serialize, Clone).
  - `pub fn is_newer(current: &str, tag: &str) -> bool`.
  - `pub fn notes_from(body: &str) -> Vec<String>`.
  - `pub fn offer_from(json: &str, current: &str) -> Option<Offer>`.
  - `pub struct Policy { pub https_only: bool, pub extra_hosts: Vec<String> }` with `Policy::real()`.
  - `pub fn host_allowed(url: &str, policy: &Policy) -> bool`.
  - `pub enum InstallMode { Now, OnClose }` and `pub fn installer_args(mode: InstallMode) -> Vec<&'static str>`.

- [ ] **Step 1: Write the failing tests** (module `tests` in `update.rs`):
  - `newer_only_for_plain_versions`: `is_newer("0.11.2","v0.11.3")` true; `"v0.12.0"`, `"v1.0.0"` true; `"v0.11.2"` and `"v0.11.1"` false; `"v0.11"`, `"v0.11.3-rc1"`, `"0.11.3"`, `"latest"`, `""` false; `is_newer("0.11.9","v0.11.10")` true (numeric, not text, compare).
  - `notes_are_the_first_three_bullets_under_the_changes_heading`: a body made like `notes()` in `tools/release-check.mjs` (copy its text) with four bullets gives 3, each trimmed of `- ` and cut to 90 characters on a word; a body without the heading gives an empty list.
  - `offer_needs_the_installer_and_its_digest`: a latest-release JSON with the right asset and `"digest":"sha256:<64 hex>"` gives an `Offer` (version `0.11.3`, size, url, lowercase hex); a missing asset, a missing digest, a digest of another kind (`md5:`), a wrong-length hex, a size over 64 MB, or an asset named for another version gives `None`; so does broken JSON and an empty string.
  - `hosts`: `host_allowed` true for `https://github.com/x`, `https://objects.githubusercontent.com/x`, `https://release-assets.githubusercontent.com/x`; false for `http://github.com/x`, `https://github.com.evil.com/x`, `https://evilgithubusercontent.com/x`, `https://githubusercontent.com.evil.io/`, `https://user@evil.com/`, `ftp://github.com/`, `https://github.com:444/x` is true only for the default port; with `extra_hosts: ["127.0.0.1"]` and `https_only: false`, `http://127.0.0.1:5000/x` is true.
  - `installer_arguments`: `Now` is exactly `["/S","/UPDATE","/R"]`; `OnClose` exactly `["/S","/UPDATE"]`.
- [ ] **Step 2:** Run `cargo test --manifest-path src-tauri/Cargo.toml --lib -j <half the cores> -- update::`. Expected: the tests fail to compile or fail (nothing exists).
- [ ] **Step 3:** Implement the signatures above. Parse the URL by hand or with the `url` crate already in the tree; compare the host exactly (never `contains` or `ends_with` without the leading dot).
- [ ] **Step 4:** Run the same command. Expected: all pass.

### Task 2: The check and the download

**Files:** Modify `src-tauri/src/update.rs`, `Cargo.toml` (HTTP client, `sha2`).

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `pub enum CheckError { Network, Bad }`.
  - `pub fn check(api_url: &str, current: &str, policy: &Policy) -> Result<Option<Offer>, CheckError>`.
  - `pub enum DownloadError { Refused, Network, Size, Checksum, Cancelled, Disk }` with `fn code(&self) -> &'static str` (`"refused"` and so on, lowercase).
  - `pub fn download(offer: &Offer, dir: &Path, policy: &Policy, cancel: &AtomicBool, progress: &mut dyn FnMut(u64)) -> Result<PathBuf, DownloadError>`; the file is named as the asset (`Helm_<version>_x64-setup.exe`).
  - `pub fn clean(dir: &Path)`.

- [ ] **Step 1: Write the failing tests** against a tiny local HTTP server on `127.0.0.1` (`std::net::TcpListener`, one thread, scripted responses; policy `https_only: false, extra_hosts: ["127.0.0.1"]`):
  - `check_returns_the_offer_for_a_newer_release`, `check_is_none_for_the_same_version`, `check_is_bad_for_403_html_empty_and_broken_json` (each its own response; `Err(CheckError::Bad)`), `check_is_network_when_nothing_listens`.
  - `download_checks_the_digest_and_size_then_returns_the_file` (bytes of known SHA-256; progress reaches the size; the file's bytes equal the body).
  - `download_refuses_a_wrong_digest_and_deletes_the_file` (`Checksum`, no file left in `dir`), `..._a_short_body` and `..._a_long_body` (`Size`; a long body stops at the declared size, never writes more), `download_refuses_a_redirect_to_another_host` (`Refused`, nothing written), `download_follows_a_redirect_on_an_allowed_host`, `download_stops_when_cancelled` (`Cancelled`, no file left), `download_refuses_http_when_https_only` (`Refused` without any request reaching the server).
  - `clean_empties_the_folder_and_leaves_it`.
- [ ] **Step 2:** Run the tests. Expected: fail.
- [ ] **Step 3:** Implement with the blocking client: custom redirect policy that checks `host_allowed` at every hop (at most 5), a connect and total timeout (10 s to connect, 120 s for a download body, 15 s for the check), write to `<name>.part` then rename after both checks, hash while writing, delete the part on every error. A disk error maps to `Disk`.
- [ ] **Step 4:** Run the tests. Expected: all pass.

### Task 3: Settings, commands and the hand-off

**Files:** Modify `settings.rs`, `commands.rs`, `lib.rs`, `update.rs`.

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `AppSettings.update_check: bool` (default `true`; missing field in an old file means `true`).
  - `pub fn start_installer(program_and_args: ...)`: `pub fn start_installer(file: &Path, mode: InstallMode) -> Result<(), String>`. It spawns detached with no console window (`DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW`), and outside the kill-on-close job (never `job::global().assign`; if the Helm process itself is in a job that does not allow breakaway, say so in a code comment and use the Explorer hand-off Findra uses). Under `e2e::active()` with `HELM_UPDATE_RUN` set it runs that program with the file path first and then the installer arguments.
  - Commands (all through `blocking` and `timed_with("update", ...)`): `update_check(manual: bool) -> UpdateCheck` where `UpdateCheck` serializes as `{"state":"newer","offer":{...}}`, `{"state":"same"}`, `{"state":"off"}` (switch off and not manual, or a debug build without `HELM_UPDATE_URL`) or `{"state":"error"}`; `update_download(offer: Offer, progress: Channel<u64>) -> Result<(), String>` (the `DownloadError` code as the error); `update_cancel()`; `update_install(now: bool) -> Result<(), String>` (`true`: start the installer with `Now`, then `app.exit(0)`; `false`: remember the file for the exit hook); `update_unschedule()`; `update_settings(on: Option<bool>) -> bool` (returns the value, sets it when given).
  - State: `UpdateState { file: Mutex<Option<PathBuf>>, cancel: Arc<AtomicBool>, scheduled: Mutex<bool> }`, managed in `lib.rs`.
  - The exit hook in `lib.rs` (the run event for exit): when `scheduled` and the file still exists, `start_installer(file, OnClose)`.
  - `update::clean(<app data>/updates)` at every start, before the page can ask.

- [ ] **Step 1: Write the failing tests:** `settings.rs`: `update_check_defaults_on_and_survives_old_files` (a file without the field loads `true`; false round-trips). `update.rs`: `start_installer_runs_the_fake_in_sandbox` (with `HELM_E2E` and `HELM_UPDATE_RUN` pointing at a small program that writes its arguments to a file: file path first, then `/S /UPDATE /R`; use the existing e2e env test helpers) and `start_installer_ignores_the_override_outside_sandbox`.
- [ ] **Step 2:** Run `cargo test ... -- settings:: update::`. Expected: fail.
- [ ] **Step 3:** Implement the field, the functions and commands, the managed state, the registration in `lib.rs`'s command list and the exit hook. Debug builds without `HELM_UPDATE_URL` answer `off` to the start-up check; `manual: true` always asks (against `HELM_UPDATE_URL` in sandbox, else the real address).
- [ ] **Step 4:** Run `cargo test` for `settings::` and `update::`, then `cargo clippy --manifest-path src-tauri/Cargo.toml -j <half>`. Expected: tests pass, no new warnings.

### Task 4: The popup and its flow

**Files:** Modify `helm.html` (CSS beside the other popovers, markup built on demand, functions as a new section with a `/* ... */` heading anchor added to `e2e/areas.json` `html.regions` with tags `update`, `settings`), `e2e/areas.json` (area `update`).

**Interfaces:**
- Consumes: Task 3's commands through `desktop.helm` (add `updateCheck(manual)`, `updateDownload(offer, onProgress)`, `updateCancel()`, `updateInstall(now)`, `updateUnschedule()`, `updateSettings(on)`, each `call('update_...')`; the download one with a Channel as `grep_start` does).
- Produces: `UP` (a `var`, like `DR`): `{state, offer, got, err, dismissed}`; `upCheck(manual)`; `upShow(state)`; `upDismiss()`; `upUpdateNow()`; `upOnClose()`; `upCancel()`; `upBack()`. States: `offer`, `confirm`, `down`, `sched`, `fail`, `install`, `none`. `upCounts()` returns `{working, terms}` from the same sources as the cockpit (`ckWaiting` neighbours, `tiles` of kind `term`/`agent`).

- [ ] **Step 1: Write the failing tests** in `e2e/tests/update.spec.ts` (page level first, driving `UP` with a fake offer through `page.evaluate`, so the markup and states are tested before the backend is wired): `popup_offer_shows_version_size_notes_and_three_choices`, `dismiss_hides_it_and_keeps_nothing`, `update_now_with_nothing_running_goes_straight_to_downloading`, `update_now_with_agents_or_terminals_asks_first_with_the_counts` (text `2 agents are working and 5 terminals are open` for those numbers, singular forms for 1), `back_returns_to_the_offer`, `on_next_close_shows_ready_with_update_now_instead_and_cancel`, `failure_says_nothing_was_installed_and_offers_try_again`, `popup_is_inside_the_window_at_the_smallest_size_and_largest_scale` (rect inside `innerWidth` and `innerHeight`, every button fully visible), `popup_never_takes_focus_and_is_a_status_region` (`document.activeElement` unchanged; `role=status`, `aria-live=polite`), `reduced_motion_fades_only` (emulated media: no `transform` transition on entry). Demo project: `upCheck` does nothing in demo mode.
- [ ] **Step 2:** Run only this spec (`cd e2e; npx playwright test update.spec.ts --workers=2` after telling the user it will run; it is a new test of the change in progress, so say so once). Expected: fail.
- [ ] **Step 3:** Implement from `round21/3-release.html`: the same layout, texts and states (the confirm text and counts as in the mockup; singular and plural), spring in 320 ms and out 180 ms, origin bottom left, `:active` scale. Update now: `confirmUnsavedAll()` first (Cancel there returns to `offer`, nothing downloaded), then download with progress, then `updateInstall(true)`. On next close: download, then `updateInstall(false)`, state `sched`; Cancel there calls `updateUnschedule()`. Any error code maps to a `fail` line (`checksum`: "The download did not match its checksum", `size`: "The download was not the size GitHub lists", `network`: "The download did not arrive", `refused`/`disk`: matching short lines), always followed by "Nothing was installed." and "Helm X keeps working.". Log only states and codes.
- [ ] **Step 4:** Run the spec. Expected: pass.

### Task 5: The start-up check and Settings > About

**Files:** Modify `helm.html`.

**Interfaces:** Consumes Task 4 (`upCheck`, `UP`) and `desktop.helm.updateSettings`. Produces rows `updateStart` (switch) and `updateNow` (button with a result line) in `PF_ROW`, listed under About after the version, kept in step by `pfSync()`.

- [ ] **Step 1: Write the failing tests** (same spec): `start_check_runs_once_after_ready_and_not_in_demo` (the call counter on the bridge: exactly one call, not before the board is ready), `switch_off_stops_the_start_check_but_not_check_now`, `check_now_says_latest_version_or_could_not_reach_github_or_opens_the_popup` (three fake answers), `settings_rows_are_found_by_search_for_update` (the settings search keywords include `update version check`), `switch_state_survives_a_restart` (relaunch the sandbox app on the same sandbox: still off).
- [ ] **Step 2:** Run the spec. Expected: the new tests fail.
- [ ] **Step 3:** Implement: `upCheck(false)` from the end of `startReal()` (or where the first board is ready), 8 s after, only `IN_TAURI`; the rows with the one-line privacy text under the switch ("Helm asks GitHub once at start. It downloads only after you click."); Check now asks with `manual: true`.
- [ ] **Step 4:** Run the spec. Expected: pass.

### Task 6: The backend end to end (fake GitHub and fake installer)

**Files:** Create `e2e/fixtures/fake-github.ts`, `e2e/fixtures/fake-installer.mjs`; modify `e2e/tests/update.spec.ts`, `e2e/fixtures/app.ts` only as far as passing `HELM_UPDATE_URL` and `HELM_UPDATE_RUN` (see how `fake-claude.mjs` is passed).

**Interfaces:** `startFakeGithub(opts): Promise<{url: string, requests: string[], stop(): Promise<void>}>` serving the latest-release JSON (version, notes, digest, size, optional redirect host, optional failures: `status`, `body`, `truncate`, `wrongDigest`) and the asset bytes. `fake-installer.mjs` writes its arguments and the file it was given to `<sandbox>/installer-args.json`, then exits 0.

- [ ] **Step 1: Write the failing tests:**
  - `a_newer_release_shows_the_popup_at_start_with_the_fake_notes`.
  - `update_now_runs_the_installer_with_S_UPDATE_R_and_helm_closes` (the args file has `/S /UPDATE /R`; the file path is inside `<app data>/updates`; the app process ends).
  - `on_next_close_runs_nothing_until_helm_quits_then_runs_S_UPDATE_without_R` (args file absent while running; present after a normal close; then no `/R`).
  - `the_installer_survives_helms_close` (the fake sleeps 3 s after writing, and its process is still alive after Helm's process tree has ended).
  - `wrong_digest_and_wrong_size_run_nothing_and_say_so`; `a_redirect_to_another_host_is_refused`; `403_html_and_broken_json_show_no_popup_and_no_console_errors`; `same_or_older_version_shows_nothing`; `a_release_without_a_digest_shows_nothing`.
  - `dismiss_comes_back_at_the_next_start` (relaunch on the same sandbox: popup again), `updates_folder_is_emptied_at_start`.
  - `no_internet_does_not_delay_the_first_window` (the fake is stopped; the board and a terminal are usable and the check ends without an error toast).
  - `log_has_outcomes_only` (no URL, notes text or version numbers in the log).
  - Cancel in the unsaved-files question: `cancel_in_the_unsaved_question_downloads_nothing` (an edited file open; the fake sees no asset request; popup back at the offer).
- [ ] **Step 2:** Run only this spec. Expected: fail.
- [ ] **Step 3:** Implement the fixtures. Fix whatever the tests find in Tasks 1 to 5 (each fix gets its test first).
- [ ] **Step 4:** Run the spec. Expected: pass, `app.consoleErrors` empty in every test.

### Task 7: Pin the notes format

**Files:** Modify `tools/release-check.test.mjs`; the Rust test from Task 1 already reads a body copied from `notes()`.

- [ ] **Step 1: Write the failing test:** `release notes keep the heading the app reads`: `notes(changelog, version)` contains the line `## Changes in this version` exactly once, followed by the changelog bullets, and its comment names `src-tauri/src/update.rs`.
- [ ] **Step 2:** Run `node --test tools/release-check.test.mjs`. Expected: fails on the missing comment (the heading already exists).
- [ ] **Step 3:** Add a comment above `notes()` in `tools/release-check.mjs` saying the app's update popup reads that heading. Do not change the notes text.
- [ ] **Step 4:** Run the test. Expected: 19 of 19 pass.

### Task 8: Docs, version and the hand-off

**Files:** `README.md` (Install and a short "Updates" part: one anonymous request at start, nothing downloaded without a click, how to turn it off, what the digest check does and does not protect against), `CHANGELOG.md` (move nothing yet: add "Helm now checks for a newer version at start and offers to update in the app" under `[Unreleased]`), `docs/DECISIONS.md` (a section dated 2026-12-02: why Findra's way and not Tauri's updater, the three choices, the agents warning), `docs/ARCHITECTURE.md` (the module and the flow), `CLAUDE.md` (two lines: the module in the Rust list and a one-sentence note in Releases that the popup reads `## Changes in this version`), `src-tauri/windows/hooks.nsh` (the uninstaller also removes `<app data>\updates`; check the file's existing uninstall hook and follow it), `e2e/areas.json` (module `update` under `rust`, the page region from Task 4), version bump to `0.11.3` in `tauri.conf.json`, `Cargo.toml`, `Cargo.lock` and a `## [0.11.3]` changelog section dated that day.

- [ ] **Step 1:** Make the doc edits. Run `cd e2e; npm run check:tags` and `node --test tools/release-check.test.mjs tools/build-site.test.mjs`. Expected: pass.
- [ ] **Step 2: STOP. Tell the user what will run and why:** `cd e2e; npm run e2e:affected` (the update area, settings, and the smoke tests; say if it comes out as the full suite), plus `cargo test ... -- update:: settings::`. Wait for the yes, run, report.
- [ ] **Step 3: STOP. Show the result and ask** whether to build the installer (needs the same checks, native build, about 6 minutes of compile) so they can test it; hand them the path. The commit, the push, the tag and the release each need their own yes. Offer `capture.ps1` only if skills, mods or settings of Claude changed (they did not).
