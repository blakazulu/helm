# Remove the Claude artifact world: implementation plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The reason is recorded as "The Claude artifact is gone" in [DECISIONS.md](../../DECISIONS.md); do not bring that world back. The two worlds left, the app and the demo, are described in [CLAUDE.md](../../../CLAUDE.md). The part of this plan that adds Claude's hooks by itself is in [agents.rs](../../../src-tauri/src/agents.rs). `docs/TODO.md` is now [ROADMAP.md](../../ROADMAP.md), and `helm.html` is the parts under `page/`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Helm runs only as the installable Tauri app and as the browser demo; every code path, setting, test and doc that exists only for the Claude artifact real mode (`claude.use('desktop')`) is gone.

**Architecture:** After this change `REAL` is true only in the Tauri app, so every branch reached only when `REAL && !IN_TAURI` is dead and goes, and every `else` after `if(IN_TAURI)` inside real-mode-only code goes. `!REAL` branches are the demo and stay. Nothing new is built.

**Tech Stack:** `helm.html` (one page, no build), Tauri 2 / Rust (comments only), Playwright e2e.

**Spec:** The user's decision on 2026-11-29 ("only the installable app"; yes to removing the artifact code), and the inventory of artifact-only code taken that day (summarized per task below). Line numbers drift; find code by the quoted anchors.

## Global Constraints

- The Tauri app and the demo behave exactly as before, except for the artifact-only UI listed here. Every existing animation stays exactly as it is.
- `childProcess.exec` stays: the Tauri shim sends it to `helm_exec`. Keep `FS.orig`, `gitInit`, watches (`wtRun`), `shipGit.exec`, the `detectShells` probes for pwsh/powershell/ComSpec/wsl, `showGate` and `realFailed`.
- Keep for the demo: `#set-btn`, `#keys-btn`, `#rail-set`, `#cc-btn`, `#rail-cc`, `html:not(.tauri)` rules, `.banner`, in-app notes, every demo backend, `PV_B64` (demo media cap), `b64bytes`, `IMG_MAX`, `DEMO_BIN`, the fuzzy matcher and `jsGrep` family, `SESSION_ID`, `demoClaude`, `quoteFor`, `drawIcon`.
- Keep the areas.json anchors `/* ---- gate / banner / toast ----` and `function tauriDesktop(` unchanged. `npm run check:tags` must pass after every task.
- User-facing text: no em or en dashes, no emojis.
- Every task ends with `cd e2e; npm run e2e:affected -- --working` green, and one `CHANGELOG.md` line under `## [Unreleased]` is added in Task 7 for the whole removal.
- Never log anything new.

## Review Focus

1. **A page with `window.claude` present** (an old artifact panel or claude.ai preview) must boot the demo with its banner, never hang waiting on `claude.use`. Test in Task 1.
2. **The app's start failure** must still show the gate with Try again (`realFailed`). Covered by `real-mode.spec.ts` "if real mode cannot start"; run it in Task 1.
3. **A saved `canvas-terminal-admin` from an old demo session** must not put an ADMIN tag on demo terminals or break Settings. Test in Task 2.
4. **Ship commits with quotes, `%` or newlines in the message** still go through `git_run` unchanged after the exec branch is removed. Existing cockpit Ship tests; run them in Task 5.
5. **Settings search for "sudo" or "artifact"** shows no stale rows and no empty group heading. Test in Task 6.

---

### Task 1: Boot, page shell and demo copy

**Files:**
- Modify: `helm.html`: manifest tag `id="claude-artifacts-manifest"`; `boot()` from `desktop=window.claude?await window.claude.use('desktop')` to its end; shim stubs `app:{dock:{setIcon:ok}}`, `window:{setOptions:`, `permissions:{`; `isMac` (declared with `let FS=demoFS,REAL=false,desktop=null,isMac=false`); `.mac` CSS rules; demo shell texts "Install as app to get your real shell." and "Install as app to run real commands."
- Modify: `e2e/areas.json` (manifest anchor)
- Test: `e2e/tests/demo.spec.ts`, `e2e/tests/real-mode.spec.ts`

**Interfaces:**
- Produces: `boot()` = `if(IN_TAURI){...unchanged...}else{startDemo(); banner}`. Banner text: `Demo with sample files. Get the Helm app for your real shells.` with "Get the Helm app" linking to `https://github.com/blakazulu/helm` (`target=_blank`, `rel=noopener`).

- [ ] **Step 1: Write the failing test** in `demo.spec.ts`: `test('a page with window.claude still boots the demo')`: add an init script `window.claude={use:()=>new Promise(()=>{})}` before loading `_preview.html`; expect `.banner` to contain `Demo with sample files` and `Get the Helm app` within 5 s, and `.gate` to have count 0.
- [ ] **Step 2: Run it**: `npx playwright test tests/demo.spec.ts -g "window.claude"`. Expected: FAIL (boot waits on `claude.use`).
- [ ] **Step 3: Simplify `boot()`** as in Interfaces; drop `desktop.install`, `dock.setIcon`, `setOptions`, `permissions.state('full-access')` and the three access gate cards; remove the shim stubs, `isMac`, `.mac` CSS and the manifest tag; reword the two demo shell texts to "Get the Helm app to run real commands."
- [ ] **Step 4: Point the areas.json anchor** at `<script src="https://cdn.jsdelivr.net/npm/@xterm/xterm@6.0.0` (same `@boot` tags); run `npm run check:tags`. Expected: PASS.
- [ ] **Step 5: Run** `npx playwright test tests/demo.spec.ts tests/real-mode.spec.ts`. Expected: PASS, including "if real mode cannot start, Helm says why, and Try again starts it".
- [ ] **Step 6: Commit** `helm.html e2e/areas.json e2e/tests/demo.spec.ts` as "refactor: boot only the app or the demo; drop the artifact gate and manifest".

### Task 2: Files, sessions and administrator

**Files:**
- Modify: `helm.html` in `startReal()`: `FS.load` (`else{text=await desktop.fs.readFile(p,'utf8')`), `FS.bytes` base64 branch, `FS.media` (`const st=await desktop.fs.stat(p);if(st.size>PV_B64)`), `makeSession` (`const viaSudo=ADMIN.want&&ADMIN.mode==='sudo'`). Admin: `detectShells` (`where sudo`, `net session`, `reg query ...\Sudo`, `ADMIN.sudoPath`), `ADMIN` fields `want`/`sudoPath`/`warned`, `isElevated`, `adminNote`, the `runAdmin` row, its handler, its `pfSync` key, its group `!IN_TAURI&&ADMIN.mode!=='na'`, `kWeb` and its use, `if(E2E_ROOT)ADMIN.want=false`, the terminal warning `if(REAL&&!IN_TAURI&&ADMIN.want&&!t.elevated&&ADMIN.mode==='none'`. Non-Windows branches in `startReal` and `detectShells` (`if(!win){...zsh/bash/fish...ADMIN.mode='na'}`).
- Test: `e2e/tests/admin.spec.ts`, `e2e/tests/settings-sheet.spec.ts`

**Interfaces:**
- Produces: `ADMIN.mode` is `'elevated' | 'none'` in the app and `'demo'` in the demo; `isElevated()` returns `ADMIN.mode==='elevated'`; the store key `canvas-terminal-admin` is no longer read or written. Settings has no Run as administrator row outside the app (the app's Start as administrator section is unchanged).

- [ ] **Step 1: Replace the `demo admin switch` describe** in `admin.spec.ts` with `test('the demo has no administrator switch, and an old saved switch is ignored')`: set `localStorage['canvas-terminal-admin']='true'` before load; open a terminal; expect no `.adm` (the terminal header's ADMIN tag) in it; open Settings > Shells; expect no row whose text contains `Run as administrator`.
- [ ] **Step 2: Run it.** Expected: FAIL (the row exists).
- [ ] **Step 3: Remove** the Sudo and demo-switch code listed under Files, and the base64, `readFile(...,'utf8')`, data-URL and non-Windows branches; `FS.load` always uses `desktop.helm.readText`, `FS.bytes` always `desktop.helm.readBytes`, `FS.media` always the token path.
- [ ] **Step 4: Update** `admin.spec.ts` header comment (lines about the artifact) and drop any assertion that `ADMIN.mode` is not `'sudo'`.
- [ ] **Step 5: Run** `npx playwright test tests/admin.spec.ts tests/previews.spec.ts tests/media.spec.ts tests/encoding.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** as "refactor: app-only files, sessions and administrator; drop Sudo for Windows".

### Task 3: Search backend

**Files:**
- Modify: `helm.html`: remove `spQ`, `spRgPat`, `SP_RG_SKIP`, `spHasRg`, `spWalk`, `spClaude`, `spTempDir`, `spRgRun`, `spRgSearch`, and the `SP` fields `rg`, `tmp`, `rgBusy`, `rgNext`; `spBackend=()=>!REAL?spDemo:spTauri`; reword the comments "Claude app: rg through childProcess.exec" and "demo and the Claude app".
- Test: `e2e/tests/search.spec.ts`

- [ ] **Step 1: Remove** the code above; keep `nameDelay`/`contentDelay` fallbacks (`||0`, `||100`) as they are.
- [ ] **Step 2: Run** `npx playwright test tests/search.spec.ts`. Expected: PASS in both projects.
- [ ] **Step 3: Commit** as "refactor: search has two backends, the app and the demo".

### Task 4: Machine and dev servers

**Files:**
- Modify: `helm.html`: remove `mcClaudeBackend`, `MX_CRITICAL`, the `if(REAL)return FS.sep==='\\'?mcClaudeBackend():null;` line, `||MC.b?.kind==='claude'` in `mcCanSet`, `rateFor` handling in `mcTick` (use `MC.b.rate`), the "or the Claude app on Windows" note in `mcMachineHTML`, dead `if(REAL)return null;` in `adBackend`/`jbBackend`. Remove `svClaudeBackend`, `svNetstat`, `svIpconfig`, `SV_DEV`, both `if(REAL&&FS.sep==='\\')` lines and the `kind:'none'` line in `svBackend`, the `kind==='claude'` branch of `#sv-src`, and the netstat comments. Keep `svUrlOk`, `svWithHost`, and the `@svp-start` / `@svp-end` markers.
- Test: `e2e/tests/devservers.spec.ts`, `e2e/tests/machine.spec.ts`

- [ ] **Step 1: In `devservers.spec.ts`** drop the `NETSTAT` and `IPCONFIG` constants and their assertions; rename that test to "LAN addresses and URL checks" keeping its `svWithHost` / `svUrlOk` / `svLanUrl` assertions.
- [ ] **Step 2: Remove** the code above.
- [ ] **Step 3: Run** `npx playwright test tests/devservers.spec.ts tests/machine.spec.ts`. Expected: PASS.
- [ ] **Step 4: Commit** as "refactor: machine and dev servers drop the Claude app backends".

### Task 5: Git and the Claude popover

**Files:**
- Modify: `helm.html`: `statusOf` (remove the exec `git status --porcelain=v1 -b -uall` path, header parsing and the 60 stats); `refreshRepo` (`r.again=true` unconditionally); `addRepo` (remove `if(!IN_TAURI)desktop.childProcess.exec('git rev-parse --abbrev-ref HEAD'`); `findRepos` (remove the `exists(e.path+FS.sep+'.git')` branch); `watchSoon` (`!REAL||!IN_TAURI` to `!REAL`); `lastCommit` (remove the `git log -1 --format=%h%x1f%s%x1f%cr` branch); `shipGit.run` (remove the quoting/exec branch) and `shipGit.commit` (becomes `this.run(top,['commit','-m',msg])`), comment "Claude desktop's exec". Remove `claudeRecentFs`, `headOf`, `headCommand`, `b64`, `b64utf16`, `parseSession`, `clPrompt`, `clReal`, `CL_WRAP`; `claudeRecent` becomes `!REAL?demoClaude():desktop.helm.claudeRecent(30)`.
- Test: `e2e/tests/rail.spec.ts`, `e2e/tests/git-watch.spec.ts`, `e2e/tests/cockpit.spec.ts`, `e2e/tests/projects.spec.ts`

- [ ] **Step 1: Delete** the `rail.spec.ts` test "the head-read command keeps any path out of every shell and string".
- [ ] **Step 2: Remove** the code above.
- [ ] **Step 3: Run** `npx playwright test tests/rail.spec.ts tests/git-watch.spec.ts tests/cockpit.spec.ts tests/projects.spec.ts`. Expected: PASS, including Ship (Review Focus 4).
- [ ] **Step 4: Commit** as "refactor: git and recent sessions only through the app's Rust".

### Task 6: Previews, remote status and Settings > About

**Files:**
- Modify: `helm.html`: `pvScriptsOk` and its three call sites (drop the guard, the `disabled` attribute and "Run scripts is available in the Helm app", `pvScriptsOk()&&REAL` to `REAL`); `rmOn` and its guards, `rmOpen`'s `else if(REAL)window.open`; `ARTIFACT_URL`, the `aboutUrl` row, the `copyurl` action, the `['Links',['aboutUrl']]` group, the About keywords "artifact link claude.ai", `pfVersion`'s `REAL?'Running in the Claude app':`.
- Test: `e2e/tests/settings-sheet.spec.ts`, `e2e/tests/previews.spec.ts`, `e2e/tests/remote.spec.ts`

**Interfaces:**
- Produces: Settings > About has a Links row "Source code" showing `github.com/blakazulu/helm` with an Open button (`a.mini`, `href="https://github.com/blakazulu/helm"`, `target="_blank"`, `rel="noopener"`); the app opens it with `desktop.helm.openWeb`, the demo with the link. `pfVersion()` returns `'Demo with sample files'` outside the app.

- [ ] **Step 1: Update `settings-sheet.spec.ts`**: About asserts the new href and `.url` text `github.com/blakazulu/helm`; drop the `copyurl` assertion; the nav search test types `sudo` and expects no result rows and no Shells heading; add `artifact` to the same check.
- [ ] **Step 2: Run it.** Expected: FAIL on the About href.
- [ ] **Step 3: Implement** the changes listed under Files.
- [ ] **Step 4: Run** `npx playwright test tests/settings-sheet.spec.ts tests/previews.spec.ts tests/remote.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** as "refactor: About links to the source; previews and remote status lose artifact checks".

### Task 7: Files, comments, docs and changelog

**Files:**
- Delete: `artifact.json`; remove its `areas.json` glob entry.
- Modify comments only: `helm.html` (every remaining "artifact", "Claude app", "Claude desktop" comment; keep the inlined xterm CSS and say the app's CSP is why), `tools/build-web.ps1`, `tools/preview.ps1` (lines 1-2), `src-tauri/src/commands.rs` (artifact mentions), `src-tauri/src/git.rs` (lines 1-2), `e2e/tests/window-frame.spec.ts`, `e2e/playwright.config.ts`.
- Modify docs: `CLAUDE.md` (two worlds; drop the live artifact URL, the Publish section and `claude.use`/`full-access`/`setOptions` rules, keep the CSP and `store` facts; drop the Claude-app backends from each feature paragraph), `docs/ARCHITECTURE.md` (remove the "Runtime: the artifact desktop capability" section; fix shim, sudo, base64, popover, Ship, search, machine and netstat lines), `docs/DECISIONS.md` (new entry: "2026-11-29: Helm is the installable app only; the Claude artifact world was removed. Earlier entries about the artifact are history."), `docs/TODO.md` (remove the "Artifact app" section), `ARCHITECTURE.md` line about the old path (now: removed), `CHANGELOG.md` `## [Unreleased]` > `### Removed`: "Helm no longer runs as a Claude artifact in the Claude desktop app: the install banner, the Allow access screen, Run as administrator through Sudo for Windows and the artifact link in Settings > About are gone. Use the Helm app; the browser demo stays."

- [ ] **Step 1: Make the edits.**
- [ ] **Step 2: Check** `grep -niE "claude\.use|artifact|Claude app|Claude desktop|sudo" helm.html` returns only intended lines (the `claude-artifacts` history is gone; "Claude desktop" may remain only where it names Claude Code's own files, if any).
- [ ] **Step 3: Run** `npm run check:tags` and `cargo test --manifest-path src-tauri/Cargo.toml --lib` (comments changed). Expected: PASS.
- [ ] **Step 4: Commit** as "docs: Helm is the app and the demo; remove the artifact from docs and comments".

### Task 8: Claude Code hooks install themselves

Added 2026-11-29 at the user's request: "for future installations hooks must be installed automatically".

**Files:**
- Modify: `src-tauri/src/settings.rs` (new field), `src-tauri/src/agents.rs` (new fn, header text "Nothing is changed unless the user clicks Install or Uninstall"), `src-tauri/src/lib.rs` (call it once at startup), `CLAUDE.md` and `docs/DECISIONS.md` ("installed only from Settings > Agents on a click" becomes "installed by Helm on its first start; Uninstall in Settings > Agents is respected"), `CHANGELOG.md` (`### Added`).
- Test: Rust unit tests in `agents.rs` and `settings.rs`; `e2e/tests/cockpit.spec.ts` (app).

**Interfaces:**
- Produces: `AppSettings.hooks_auto: bool` (serde default `false`: Helm has already put its hooks in once, so it never does again). `pub fn auto_install(claude: &Path, exe: &Path, backups: &Path, app: &mut AppSettings) -> Result<Option<HooksDone>, String>`: `app.hooks_auto` set returns `Ok(None)`; `plan(...).installed` true sets the flag and returns `Ok(None)`; otherwise `install(...)`, set the flag, `Ok(Some(done))`. A settings file Helm cannot parse (`read_settings` error) returns the error and leaves the flag unset (tried again next start).
- Startup (`lib.rs`, after `admin::startup` so a UAC relaunch never runs it twice): on a worker thread, `claude_settings()` (`None`: skip), call `auto_install`, save settings when the flag changed, log `hooks auto-installed backup=<bool>` or the failure reason (no file contents).

- [ ] **Step 1: Write the failing Rust tests** in `agents.rs`: `auto_install_puts_the_hooks_in_once` (temp claude settings with an unrelated hook: after the call `plan().installed` is true, the unrelated hook is still there, `hooks_auto` is true and a backup exists); `auto_install_respects_an_uninstall` (install, `uninstall`, call again: `plan().installed` false, returns `Ok(None)`); `auto_install_leaves_a_broken_file_alone` (`{not json`: `Err`, file unchanged, flag false). In `settings.rs`: `hooks_auto_defaults_to_false_and_round_trips`.
- [ ] **Step 2: Run** `cargo test --manifest-path src-tauri/Cargo.toml --lib -- agents:: settings::`. Expected: FAIL (no `auto_install`, no field).
- [ ] **Step 3: Implement** as in Interfaces; update the module header texts.
- [ ] **Step 4: Run** the same cargo test. Expected: PASS.
- [ ] **Step 5: Write the e2e test** in `cockpit.spec.ts` (app): `test('a first start puts the Claude Code hooks in, once')`: after launch, poll `<sandbox>\.claude\settings.json` until it contains `--agent-hook` for `Notification`, `Stop` and `UserPromptSubmit` (10 s); Settings > Agents shows Installed. Run it: PASS.
- [ ] **Step 6: Docs and changelog**: CHANGELOG `### Added`: "Helm sets up its Claude Code hooks on its first start, so agent states are reliable from the start. Uninstall in Settings > Agents stays uninstalled."
- [ ] **Step 7: Commit** as "feat: install the Claude Code hooks on Helm's first start".

### Task 9: Full verification

- [ ] **Step 1: Run** `cd e2e; npm run e2e:full`. Expected: every test passes in both projects.
- [ ] **Step 2: Report** the counts; do not push unless the user asks.
