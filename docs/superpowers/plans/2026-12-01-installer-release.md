# Installer releases Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Use [release.md](../../../.claude/rules/release.md) for a release, not these steps: they were for the first one, 0.11.2, with the old repo name, `Helm_` file names and action versions of that day. The parts it set up are [release.yml](../../../.github/workflows/release.yml) and [release-check.mjs](../../../tools/release-check.mjs). Every step still needs its own yes from the user ([CLAUDE.md](../../../CLAUDE.md)). Why it works this way: [the design](../specs/2026-12-01-installer-release-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A version tag makes GitHub build Helm's installer and save it as a draft release that people can trace back to the public code.

**Architecture:** `tools/release-check.mjs` checks the versions and writes the release notes. `.github/workflows/release.yml` has a read-only build job. A second job, for tags only, makes the build record and the draft. Starting the workflow by hand runs only the build.

**Tech Stack:** GitHub Actions (`windows-latest`, `ubuntu-latest`), Node 24 with no packages, Rust 1.100.0, Tauri CLI 2.12.6, `gh`.

**Spec:** `docs/superpowers/specs/2026-12-01-installer-release-design.md`

## Global Constraints

- **Every push, workflow run, tag, release edit, publish and deletion needs its own yes from the user.** A yes to one step does not cover the next. No branches. No AI attribution in commits.
- A push to `master` also publishes `site/` on Netlify. Until the website goes live, no website change may be in a commit. That includes `netlify.toml`, `site/`, `tools/build-site*`, `tools/site-*`, `video/site-media.mjs`, `mockups/round20/`, the website design and plan, and the website lines in shared files.
- Never run the installer or the installed app for the user.
- Never move or reuse a tag, or replace a release file. A bad release is fixed in a new version.
- Do not change `helm.html`, `lib/`, `src-tauri/` or the version (0.11.2). Do not run the e2e or stress tests.
- Use only these actions, pinned to these commits: `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1), `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2), `actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333` (v8.0.2), `actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6` (v4.2.2).
- `run:` scripts must not contain `${{ }}`. Values reach them through `env:`.
- No em or en dashes, emojis or prices in text people see.

## Review Focus

1. **A tag on a commit that is not on `master`:** the build stops before it compiles anything. (Task 2)
2. **Windows line endings in `CHANGELOG.md`, or a section heading that only starts like the version (0.11.20 for 0.11.2):** the notes still contain exactly that version. (Task 1)
3. **The workflow is run again for a tag that already has a draft:** it stops, and the draft and its files do not change. (Task 2)
4. **Someone starts the workflow by hand on a tag:** it is still a trial, with no record and no draft. (Task 2)
5. **A file changes between the two jobs, or there is more than one installer:** the run stops before the build record. (Task 2)

---

### Task 1: Version check and release notes

**Files:** Create `tools/release-check.mjs`, `tools/release-check.test.mjs`. Modify `e2e/areas.json` (add "none" entries for `tools/release-check*.mjs` and `.github/**`).

**Interfaces:**
- Produces: `export function checkVersions({ tauri, cargo, lock, changelog, tag }: Record<string, string>): string`. The first four are file contents. `tag` is `''` for a trial. It returns the version. `export function notes(changelog: string, version: string): string`.
- On the command line, `node tools/release-check.mjs <notes file>` reads `RELEASE_TAG` (may be empty), writes the notes, and prints only the version. Any problem prints one message to stderr and exits 1.

- [ ] **Step 1: Write the failing tests** (`node:test`). `files(v)` returns small matching files for version `v`.

```js
test('matching files give the version, with or without a tag', () => {
  assert.equal(checkVersions({ ...files('0.11.2'), tag: '' }), '0.11.2');
  assert.equal(checkVersions({ ...files('0.11.2'), tag: 'v0.11.2' }), '0.11.2');
});
for (const name of ['cargo', 'lock']) test(`a different version in ${name} stops it`, () =>
  assert.throws(() => checkVersions({ ...files('0.11.2'), [name]: files('0.11.1')[name], tag: '' }), /0\.11\.1.*0\.11\.2/));
for (const tag of ['v0.11.3', '0.11.2', 'v0.11.2-beta', 'refs/tags/v0.11.2']) test(`the tag ${tag} stops it`, () =>
  assert.throws(() => checkVersions({ ...files('0.11.2'), tag }), /tag/));
test('a version that is not x.y.z stops it', () =>
  assert.throws(() => checkVersions({ ...files('0.11.2; echo hi'), tag: '' }), /version/));
test('the helm package is read, not another package in Cargo.lock', () => {
  const f = files('0.11.2');
  assert.equal(checkVersions({ ...f, lock: '[[package]]\nname = "helm-other"\nversion = "9.9.9"\n\n' + f.lock, tag: '' }), '0.11.2');
});
test('a missing changelog section stops it', () =>
  assert.throws(() => checkVersions({ ...files('0.11.2'), changelog: '## [0.11.20] - 2026-12-01\n\n- x\n', tag: '' }), /CHANGELOG/));
for (const eol of ['\n', '\r\n']) test(`notes hold only that version (${JSON.stringify(eol)})`, () => {
  const text = notes(['## [Unreleased]', '', '- next', '', '## [0.11.20] - 2026-12-03', '', '- later', '', '## [0.11.2] - 2026-12-01', '', '### Fixed', '', '- this one', '', '## [0.11.1] - 2026-12-01', '', '- older', ''].join(eol), '0.11.2');
  assert.match(text, /- this one/);
  assert.doesNotMatch(text, /- next|- later|- older|\r/);
});
test('notes say it is not signed, how to check it, and what it changes', () => {
  const text = notes(files('0.11.2').changelog, '0.11.2');
  for (const part of ['not signed', 'Get-FileHash .\\Helm_0.11.2_x64-setup.exe', 'SHA256SUMS.txt', 'gh attestation verify .\\Helm_0.11.2_x64-setup.exe --repo blakazulu/helm', 'administrator', 'Claude Code', 'prove that the code is safe']) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /[\u2013\u2014]/);
});
test('the real files match', () => { /* reads the four real files; the result matches /^\d+\.\d+\.\d+$/ */ });
```

- [ ] **Step 2:** Run `node --test tools/release-check.test.mjs`. Expected: FAIL, because the module does not exist.
- [ ] **Step 3:** Write the script with Node built-ins only. The notes have the intro (Windows 10 and 11; not signed, so Windows may warn; the two checks and what they cannot show; what installing changes and how to undo it), then "Changes in this version" with that section, then a link to the full changelog. Versions must match `/^\d+\.\d+\.\d+$/`.
- [ ] **Step 4:** Run the tests again. Expected: all pass. Run `node tools/release-check.mjs <scratchpad file>`. Expected: it prints `0.11.2`. Read the notes.
- [ ] **Step 5:** Add the `areas.json` entries. In `e2e/`, run `npm run check:tags`. Expected: passes.

### Task 2: The workflow

**Files:** Create `.github/workflows/release.yml`.

**Interfaces:**
- Consumes: `node tools/release-check.mjs <notes file>` with `RELEASE_TAG` (Task 1).
- Produces: the artifact `helm-installer`, kept for 7 days, with exactly `Helm_<version>_x64-setup.exe`, `SHA256SUMS.txt` (`<lowercase sha256>  <file name>`, LF line ending) and `notes.md`. For a tag, also a build record and a draft release with the first two files.

- [ ] **Step 1: Write the workflow.**
  - Starts: `workflow_dispatch`, and `push` of tags matching `v*`. Top level: `permissions: {}`, and `concurrency` with group `release-${{ github.ref }}` and `cancel-in-progress: false`.
  - **`build`** (`windows-latest`, `timeout-minutes: 60`, `permissions: contents: read`, `shell: pwsh`). Each script starts with `$ErrorActionPreference = 'Stop'` and `$PSNativeCommandUseErrorActionPreference = $true`.
    1. `checkout` with `fetch-depth: 0` and `persist-credentials: false`.
    2. `node tools/release-check.mjs` writes the notes to a folder outside the checkout. `RELEASE_TAG` is `github.ref_name` only when `github.event_name == 'push'`, otherwise empty. For a tag push, `git merge-base --is-ancestor "$env:GITHUB_SHA" origin/master` must pass.
    3. `rustup toolchain install 1.100.0 --profile minimal`. `RUSTUP_TOOLCHAIN: 1.100.0` is set for the whole job. Then `cargo install tauri-cli --version 2.12.6 --locked`.
    4. In `src-tauri`, `cargo tauri build -- --locked`. After that, `git status --porcelain` must print nothing.
    5. Require exactly one `.exe` in the NSIS folder, with the expected name. Write `SHA256SUMS.txt`, and copy the three files into one empty folder.
    6. `upload-artifact` with `if-no-files-found: error` and `retention-days: 7`.
  - **`draft`** (`needs: build`, `if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')`, `ubuntu-latest`, `timeout-minutes: 15`, `shell: bash`, `permissions: contents: write, id-token: write, attestations: write`). It has no checkout.
    1. `download-artifact` with `name: helm-installer`.
    2. Require exactly the three files, with the installer named for the tag, and `sha256sum --strict --check SHA256SUMS.txt` to pass.
    3. Check for an existing release with `gh api --paginate repos/$GITHUB_REPOSITORY/releases`, because drafts cannot be found by tag. Stop if any has this tag, or if the request fails.
    4. `gh release create "$TAG" --draft --verify-tag --title "Helm <version>" --notes-file notes.md` with the installer and `SHA256SUMS.txt`. Pass `GH_TOKEN` (`github.token`) only to steps 3 and 4, and `GH_REPO` too, because there is no checkout. Never use `--clobber` or `gh release upload`.
    5. `attest` with `subject-path` set to the installer. It comes last, so a rerun after it stops at step 3.
- [ ] **Step 2:** Check the file with a short Python script (PyYAML, if it is already installed; do not install anything). Expected: it parses, every `uses:` matches a pinned commit above, no `run:` contains `${{`, and the permissions are exactly those above. YAML may read the key `on` as `true`, and the script must allow for that. Without PyYAML, read it by hand and report that.
- [ ] **Step 3:** Check the PowerShell blocks with PowerShell's parser (`[System.Management.Automation.Language.Parser]::ParseInput`) and the bash blocks with `bash -n`. Expected: no errors. Test the file checks of both jobs in scratchpad folders with stand-in files. One good set must pass. A changed file, a second `.exe`, and a wrong name must each fail. Test the release check with stand-in lists: no release passes, and a draft or published release with the tag stops it.
- [ ] **Step 4:** Go through the five Review Focus lines, and write down the workflow line that covers each one.

### Task 3: Records, review and the first push

**Files:** Modify `CHANGELOG.md`, `CLAUDE.md`, `docs/DECISIONS.md`.

- [ ] **Step 1:** Add to `CHANGELOG.md` under `[Unreleased]`: "Installers are now built on GitHub from the public code, with a checksum and a build record you can check." Add release steps to `CLAUDE.md`: every step needs the user's yes, drafts first, never move a tag, the pinned versions (update the Tauri CLI and `installer.nsi` together), and the trial run. In `docs/DECISIONS.md`, record the choice of B, first release 0.11.2, and not signed for now.
- [ ] **Step 2:** Run `node --test tools/release-check.test.mjs`. Expected: all pass. `git diff --stat -- helm.html lib src-tauri` must print nothing. Get one fresh, read-only review of the changes before any push, because the workflow can publish. Fix Critical and Important findings, with tests where possible.
- [ ] **Step 3:** Prepare the commit without changing the working files. For the four shared files (`CHANGELOG.md`, `CLAUDE.md`, `docs/DECISIONS.md`, `e2e/areas.json`), make a version from `HEAD` plus only the release lines, and stage it with `git apply --cached`. Stage the new files by name: the workflow, the two `release-check` files, and the installer design and plan. Never use `git add -A` or `git add .`.
- [ ] **Step 4:** Check what is staged. `git diff --cached --name-only` must list exactly those nine files. `git diff --cached` must have no website lines, apart from mentions of the website in the installer design and plan. The staged `e2e/areas.json` must be valid JSON, and the working files must still have the website changes.
- [ ] **Step 5: STOP. Show the staged file list and ask: "Commit and push this?"** After a yes: commit as `Build installers on GitHub as draft releases`, and fetch. If `origin/master` has moved, stop and tell the user. Otherwise, push `master` and check that `git rev-list --left-right --count origin/master...master` prints `0 0`. Check that the live site still shows the placeholder.

### Task 4: Trial run

- [ ] **Step 1: STOP. Say that for 7 days any signed-in GitHub user can download the trial's files, before they are checked. Ask: "Start the trial build?"** After a yes: `gh workflow run release.yml --ref master`. Find the run for that commit and wait for it without polling in a tight loop.
- [ ] **Step 2:** If it fails, read the log and fix the cause locally. Before pushing the fix or running the workflow again, ask for a new yes. Expected: `build` passes and `draft` is skipped. There must be no new release, tag or build record.
- [ ] **Step 3:** Download the artifact into a new, empty scratchpad folder. Compare the hash with `SHA256SUMS.txt`. Unpack the installer with 7-Zip into another empty folder, without running it. If 7-Zip cannot unpack it, stop and report that the path check could not be done.
- [ ] **Step 4:** Search every unpacked file, as 1-byte and 2-byte text, for the user's Windows username, `C:\Code\Personal` and the user's email address. Expected: none. The page is compressed inside `helm.exe`, so search `helm.html` and `lib/` at that commit for the same text, and read what else in them is personal (project names, push rules). Check that `helm.exe` says version 0.11.2, and compare the unpacked file list with the files Helm installs. Report the results.

### Task 5: Tag and draft

- [ ] **Step 1: STOP. Run the trial on this exact commit first. Say that the build record is public and permanent, and that for 7 days any signed-in GitHub user can download the untested files, which pass the build record check. Show the exact commit, and ask: "Push the tag v0.11.2?"** After a yes: check that the commit is on `origin/master`, that `helm.html`, `lib/` and `src-tauri/` have not changed since `31cd1b9`, and that neither the local repo nor GitHub has the tag. Make an annotated tag `v0.11.2` on that commit and push only that tag.
- [ ] **Step 2:** Wait for both jobs. If the run fails, do not rerun it, delete the draft or touch the tag: report what exists (record, draft, files), and ask.
- [ ] **Step 3:** Download the draft's files with `gh release download`. Check that the release is a draft, and repeat Task 4's hash, path and version checks on them. Run `gh attestation verify <file> --repo blakazulu/helm --source-ref refs/tags/v0.11.2 --source-digest <commit> --signer-workflow blakazulu/helm/.github/workflows/release.yml`. Expected: it passes.
- [ ] **Step 4: STOP. Give the user the path to that checked file and ask them to install it** and check that Helm opens, shows 0.11.2 in Settings > About, and opens a terminal. Suggest a PC that has never had Helm. Report anything that was not tested.

### Task 6: Publish

- [ ] **Step 1: STOP. Ask: "Publish this release?"** Ask only after the user says the installer works. After a yes: check that the draft's files still match Task 5's hashes, then `gh release edit v0.11.2 --draft=false --latest`.
- [ ] **Step 2:** Without signing in, check that `https://github.com/blakazulu/helm/releases/latest` opens 0.11.2. Download the installer and checksum from their public links. Expected: both are the same files as in Task 5.

### Task 7: Download links, ready for the website push

**Files:** Modify `site/index.html` (only between `<!-- get:start -->` and `<!-- get:end -->`), `site/llms.txt`, `README.md` ("Install"), `CHANGELOG.md` (the website's entry). This can be prepared locally at any point, but not pushed before Task 6.

- [ ] **Step 1: Write the failing check** in the scratchpad. Between the markers, the page has a "Download for Windows" link to `https://github.com/blakazulu/helm/releases/latest`, says the installer is not signed, and shows both check commands with `<version>` in place of the number, so they do not go out of date. It no longer says "built from source". Building from source stays as a secondary link. README and `llms.txt` have the same download link.
- [ ] **Step 2:** Run it. Expected: FAIL. Make the changes in the page's existing style. The README keeps its build steps under "Build it yourself", and the website's `https://github.com/blakazulu/helm#get-helm` link must still work.
- [ ] **Step 3:** Run the check, then the website's page and extra checks. Expected: all pass. Long commands must not run off the side at 320 px.
- [ ] **Step 4: STOP. Show the user the result on the local preview.** Pushing the website is the website plan's step, with its own yes.
