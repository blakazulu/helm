# Remote status row marks Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The page side is [part 420](../../../page/script/420-remote-status-round-13.js), where the state called `RM` here is `REM`, and the checks run in [remote.rs](../../../src-tauri/src/remote.rs). Tests: [remote.spec.ts](../../../e2e/tests/remote.spec.ts) and [remote-app.spec.ts](../../../e2e/tests/remote-app.spec.ts). It has no spec file: the design was the round 13 mockup, which `git show f668771:mockups/round13-remote.html` brings back. `helm.html` line numbers and `html.regions` no longer apply.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each project row and rail chip in Helm shows small marks for CI, the live Netlify site, PRs and the changelog, and the changes popover gets a Remote section with the details, Open logs and Ask Claude why. Then the watch mod stops showing and polling the same things.

**Architecture:** A new Rust module `remote.rs` gets each active project's remote status by running `gh` and netlify-cli directly (no shell) and parsing their JSON. The page polls it through one command, `remote_status`, keeps the results in `RM`, and paints marks and the popover from them. The demo uses fixed sample data; the Claude artifact shows nothing.

**Tech Stack:** Rust (Tauri 2 command, `exec::run_program`, serde), helm.html (vanilla JS/CSS), Playwright e2e, the watch mod (TypeScript, `claude plugin test`).

**Spec:** `mockups/round13-remote.html` variant 1 ("Row marks", the user's pick) plus the decisions in this header. Parsing rules come from `~/.claude/mods/watch/hooks/poll.ts` (port them, do not reinvent).

## Global Constraints

- Only active projects (`activeRepos()`), only while Helm has focus and is visible. Every 180 s; every 45 s for 20 minutes after a push seen in that project (its `ahead` went from more than 0 to 0); the popover's ↻ forces one project now.
- Netlify's site list is fetched at most once per 180 s for all projects together. PRs at most once per 600 s.
- PR repos come from `%USERPROFILE%\.claude\watch\repos.json` (`{"prRepos":["microsoft/winget-pkgs"]}`); missing file means no PRs.
- `gh` is run as `gh`; netlify as `node %APPDATA%\npm\node_modules\netlify-cli\bin\run.js`. Both through `exec::run_program`, timeout 30 s (Netlify 60 s). Missing tool or not signed in: that kind is skipped for the session, one `log.warn`, never a toast.
- No changelog check for `mypart`, `postman-testing`, `vidaa-demo`.
- Logs carry counts, states and times only: never URLs, commit messages, PR titles or error text from CI.
- Keep every existing animation as it looks. Marks are painted in place (no row rebuilds), never per output chunk.
- UI copy: no em-dashes or en-dashes, no emojis.
- Sandbox mode (`e2e::active()`): `remote_status` reads `<sandbox>\remote.json` (same shape as its result) instead of running anything.

## Review Focus

- A project whose remote is not GitHub (Bitbucket songhunt): no CI mark, no error, Netlify still matched by repo URL.
- `gh` not installed or signed out: no CI or PR marks, one warn in the log, nothing repeated every poll.
- 15 active projects: one Netlify site list per cycle, at most 4 projects checked at once.
- Offline: the last known marks stay (dimmed as stale after 15 minutes), no error state.
- The popover open while a poll lands: it repaints in place (same as git changes do).

---

### Task 1: Rust parsers (`remote.rs`, pure)

**Files:**
- Create: `src-tauri/src/remote.rs`
- Modify: `src-tauri/src/lib.rs` (add `mod remote;`), `e2e/areas.json` (`"rust": {"remote.rs": {"tags": ["@remote"]}}`, `"areas": {"@remote": "CI, live site, PRs and release marks"}`)

**Interfaces:**
- Produces (all `pub`, serde `Serialize` with camelCase):
  - `struct Ci { state: String /* ok|fail|running */, summary: String, detail: String, note: String, url: String, at: i64 }`
  - `struct Deploy { state: String, summary: String, url: String, at: i64 }`
  - `struct Pr { label: String, number: u64, state: String /* open|merged|closed */, checks: String /* ok|fail|running|none */, url: String, at: i64 }`
  - `struct Release { version: String, has_changelog: bool, unreleased: u32, touched: bool, problem: String /* ""|missing|stale */ }`
  - `struct Remote { top: String, ci: Option<Ci>, deploy: Option<Deploy>, prs: Vec<Pr>, release: Option<Release>, at: i64 }`
  - `fn summarize_ci(runs_json: &str, now: i64) -> Option<Ci>`, `fn ci_detail(job_json: &str, annotations_json: &str) -> (String, String)`, `fn sites_from(json: &str) -> Option<Vec<Site>>`, `fn site_for(remote: &str, branch: &str, shas: &[&str], sites: &[Site]) -> Option<&Site>`, `fn deploy_from(json: &str, origin_sha: &str, origin_at: i64, site: &Site, now: i64) -> Deploy`, `fn prs_from(json: &str, repo: &str) -> Vec<RawPr>`, `fn match_prs(name: &str, prs: &[RawPr], now: i64) -> Vec<Pr>`, `fn unreleased_count(changelog: &str) -> u32`, `fn release_for(name, version, changelog: Option<&str>, touched: bool, pending: bool) -> Option<Release>`, `fn remote_of(url: &str) -> String`, `fn slug_of(url: &str) -> String`.

- [ ] **Step 1: Write failing unit tests** in `remote.rs` `mod tests`, one per function, using the samples from `~/.claude/mods/watch/tests/watch.test.ts` (same inputs, same expected values): failed beats running beats passed; `ciDetail` names job and step (`build › Run e2e`) and the first failure annotation; `remote_of("https://x@bitbucket.org/a/b.git") == "bitbucket.org/a/b"`; `slug_of("git@github.com:blakazulu/findra.git") == "blakazulu/findra"`; `deploy_from` gives `running` for a building deploy, `ok` for `skipped`, `fail` for `error`, and `running` ("waiting for Netlify") when no deploy matches and the push is under 20 minutes old; `match_prs("findra", …)` keeps open PRs and ones closed within 3 days, newest 2; `unreleased_count` counts list items under `## [Unreleased]` until the next `## `; `release_for("mypart", …) == None`; `problem == "stale"` when pending and not touched.
- [ ] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml --lib remote::` fails (no functions).
- [ ] **Step 3:** Implement the functions by porting `poll.ts` (`summarizeCi`, `ciDetail`, `sitesFrom`, `siteFor`, `deployFrom`, `prsFrom`, `rollup`, `matchPrs`, `unreleasedCount`, `releaseFrom`, `releaseProblem`, `remoteOf`, `slugOf`) with `serde_json::Value`. Labels capped at 90 chars.
- [ ] **Step 4:** Same command passes; `cargo clippy` clean for the module.
- [ ] **Step 5:** Commit `feat(remote): parsers for CI, Netlify, PRs and the changelog`.

### Task 2: Rust runner and the `remote_status` command

**Files:**
- Modify: `src-tauri/src/remote.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs` (register `commands::remote_status`)
- Test: unit tests in `remote.rs`; sandbox fixture read

**Interfaces:**
- Consumes: Task 1 parsers; `exec::run_program`; `git::run`; `e2e::active()`, `e2e::sandbox root`.
- Produces: `#[tauri::command] async fn remote_status(tops: Vec<String>, force: bool) -> Result<Vec<Remote>, String>`; `pub fn status(tops: &[String], force: bool, now: i64) -> Vec<Remote>`.

- [ ] **Step 1: Failing tests:** `status_reads_the_sandbox_fixture` (with `HELM_E2E_ROOT` pointing at a temp dir holding `remote.json`, `status` returns its entries for the asked tops only); `tool_missing_is_remembered` (a runner stub returning "not found" once marks gh skipped; the second call does not run it).
- [ ] **Step 2:** Run `cargo test … remote::`; they fail.
- [ ] **Step 3:** Implement: per top (at most 4 threads at once) read `git remote get-url origin`, branch, `git rev-parse origin/<branch>` and its `%ct`; CI only for a GitHub slug (`gh api repos/<slug>/commits/<sha>/check-runs?per_page=100`, then job and annotations for the first failure); Netlify sites cached in a `Mutex` for 180 s, deploys per matched site (`api listSiteDeploys --data {"site_id":…,"per_page":8}`); PRs cached 600 s; release from `package.json` version (else latest tag) and `CHANGELOG.md` plus whether it is in `git status --porcelain`. A tool that is missing or signed out sets a `static` skip flag for the process. Command wrapper: worker thread plus `logging::timed_with("remote","status",…)` with `projects`, `ci`, `deploys`, `prs` counts.
- [ ] **Step 4:** Tests pass; `cargo build` clean.
- [ ] **Step 5:** Commit `feat(remote): remote_status command`.

### Task 3: Page state, polling and demo data

**Files:**
- Modify: `helm.html` (new block after `lastCommit`, with a `html.regions` anchor `/* ---- remote status (round 13` tagged `@remote` in `e2e/areas.json`); shim `desktop.helm.remoteStatus:(tops,force)=>call('remote_status',{tops,force})`.

**Interfaces:**
- Produces: `const RM={by:new Map() /* norm top -> Remote */, at:0, hot:new Map() /* norm top -> until ms */, busy:false}`; `rmPoll(force?: boolean, only?: string)`; `rmOf(r) -> Remote|null`; `rmPaint()` (calls Task 4 and the popover repaint); `DEMO_REMOTE` (songhunt: CI failed with detail and note, live ok, winget PR running; helm: changelog stale; showcase: Netlify building).
- Consumes: `activeRepos()`, `REPOS`, `IN_TAURI`, `REAL`.

- [ ] **Step 1: Failing demo test** `e2e/tests/remote.spec.ts` (`@demo @remote @sidebar`): after boot `rmOf(REPOS.get(FS.norm(dfull('pixel-notes'))))` has `ci.state==='fail'` (map the demo sample onto the three demo projects: pixel-notes fail, nebula-app live building, orbit-api changelog stale).
- [ ] **Step 2:** Run `cd e2e; npx playwright test --project=demo remote`; fails.
- [ ] **Step 3:** Implement polling: a 15 s ticker that asks only for tops that are due (180 s, or 45 s while `RM.hot` is live), skipped while `!document.hasFocus()||document.hidden`; `refreshRepo` sets `RM.hot` for 20 minutes when a repo's `ahead` goes from more than 0 to 0; the artifact (REAL and not IN_TAURI) never polls.
- [ ] **Step 4:** Test passes.
- [ ] **Step 5:** Commit `feat(remote): poll remote status for active projects`.

### Task 4: Row marks and rail chip marks

**Files:**
- Modify: `helm.html` (CSS beside `.pdot`; `projPaint()` and `renderRail()` call `rmMarks(el, r)`).

**Interfaces:**
- Produces: `rmMarks(el: HTMLElement, r)`; marks HTML `<span class="rmk"><i class="ok|fail|run|warn" title="…"></i>…</span>`, order CI, live, each PR, then an amber `warn` when `release.problem` is set. Patch in place: only touch the DOM when the mark string changed (keep it in `el._rmk`).

- [ ] **Step 1: Failing demo test** (same spec): the pixel-notes row has `.rmk i.fail`; the nebula-app row has `.rmk i.run`; orbit-api has `.rmk i.warn`; a project without remote data has no `.rmk`; the rail chip for pixel-notes (open a terminal there so it is live) has the same marks.
- [ ] **Step 2:** Run it; fails.
- [ ] **Step 3:** Implement with the mockup's look (7 px dots, 4 px gap, the running dot is the conic spinner; under reduced motion it does not spin). Titles: "CI failed: <summary>", "Live on Netlify", "<label> PR #<n>: checks running", "Changelog not updated".
- [ ] **Step 4:** Passes; `npm run e2e:area -- sidebar remote` passes.
- [ ] **Step 5:** Commit `feat(remote): marks on project rows and rail chips`.

### Task 5: The Remote section in the changes popover

**Files:**
- Modify: `helm.html` (`gitHTML(r)` appends `rmHTML(r)`; a click handler on `#gpop` for `[data-rm]` buttons).

**Interfaces:**
- Produces: `rmHTML(r) -> string` (empty when no data); buttons `data-rm="logs"` (opens `ci.url` through `desktop.helm.openUrl`), `data-rm="why"` (types into the project's Claude window, like `svPvSend`, the text: `CI failed on <name> for commit <sha7> (<summary>; <detail>). Find out why from the logs (<url>) and tell me the cause and the fix.`; no Claude window: opens one with `openAgent(top)` and types it once it is ready), `data-rm="refresh"` (`rmPoll(true, top)`), each row `data-url` opens its page.

- [ ] **Step 1: Failing demo test:** opening the popover on pixel-notes shows "Remote", "CI failed", the detail box, "Open logs" and "Ask Claude why"; Ask Claude why with a Claude window in the project puts the text on its screen (`ckLines`); the helm-like stale project shows "Changelog not updated".
- [ ] **Step 2:** Run; fails.
- [ ] **Step 3:** Implement the mockup's layout (`.sec` label "Remote" with "checked HH:MM ↻", one row per item, the red detail box under a failed CI).
- [ ] **Step 4:** Passes.
- [ ] **Step 5:** Commit `feat(remote): Remote section in the changes popover`.

### Task 6: App test, changelog, docs

**Files:**
- Create: `e2e/tests/remote-app.spec.ts` (`@app @remote`)
- Modify: `CHANGELOG.md` (Unreleased, Added), `docs/ARCHITECTURE.md` (a "Remote status" paragraph), `CLAUDE.md` (one line under Architecture naming `remote.rs`, `RM`, `rmPoll`, `rmMarks`, `rmHTML`)

- [ ] **Step 1: Test:** write `<sandbox>\remote.json` for `alpha` (CI fail) and `beta` (live ok) before launch; the alpha row gets `.rmk i.fail`, beta `.rmk i.ok`; the popover shows Remote; the log has a `remote status` line with counts and no URL.
- [ ] **Step 2:** `npx playwright test --project=app remote-app` passes; then `npm run e2e:full` (known unrelated failures: Ctrl+R, clipboard text paste).
- [ ] **Step 3:** Commit `feat(remote): app test, docs and changelog`.

### Task 7: Watch mod cleanup (outside the repo)

**Files (in `~/.claude/mods/watch/`):**
- Modify: `hooks/register.tsx` (remove the CI, live, PR and ver cells, the CI failed, deploy failed, PR and changelog problem rows, `askWhy`, `askChangelog`, check-run, Netlify and PR polling, `readRelease`, `refreshLocal` and `queueLocal`), `hooks/poll.ts` (drop now unused exports), `types/index.d.ts`, `tests/*.test.ts` (drop tests for removed code; keep the pane cases asserting the header and Running), `.claude-plugin/plugin.json` description.
- Keep: header (repo name and branch), cache cell, auto cell, Running, the Waiting on you band.

- [ ] **Step 1:** Update the pane test cases: CI, live and changelog rows are hidden.
- [ ] **Step 2:** `claude plugin test ~/.claude/mods/watch` fails on the old cells.
- [ ] **Step 3:** Remove the code listed above.
- [ ] **Step 4:** `claude plugin validate` and `claude plugin test` pass.
- [ ] **Step 5:** Back up a copy first to the scratchpad; offer `.\capture.ps1` in `C:\Code\Personal\claude-config` afterwards.
