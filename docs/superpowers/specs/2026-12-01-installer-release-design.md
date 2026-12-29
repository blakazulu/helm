# Installer releases: design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The rules in force are in [release.md](../../../.claude/rules/release.md) and the steps in [release.yml](../../../.github/workflows/release.yml). The repo and the installer were renamed: the main file is `Nova_<version>_x64-setup.exe`, and each release still has a copy named `Helm_<version>_x64-setup.exe` on purpose, because an installed Helm looks for that name. "No automatic updates" was followed a day later by [the update check](2026-12-02-update-check-design.md). The extra fixed-name file `Nova-setup.exe` is newer than this design and still under Unreleased in [CHANGELOG.md](../../../CHANGELOG.md). See also [the plan](../plans/2026-12-01-installer-release.md).

Status: approved by the user on 2026-12-01. Nothing is built, pushed, tagged or published yet.

## Why

The website should make developers want to use Helm, so they need something to download. The user wants an installer on GitHub Releases before the site goes live. Helm starts as administrator and is not signed, so people should be able to check where the file came from.

## Approaches

| Approach | Trade-off |
| --- | --- |
| A. Build on the user's PC and upload | Quickest. People cannot check that the file came from the public code. |
| **B. Build on GitHub from a version tag (picked by the user, 2026-12-01)** | People can check where the file came from, and every release works the same way. More setup, and Helm has never been built there. |
| C. Get a trusted signature first | Best when installing. Needs identity checks, usually costs money, and delays the site. |

Signing can be added to B later.

## Goals

- A version tag gives a **draft** release with the installer, its checksum, and a record linking it to the code.
- The user installs and tests that exact file. Only the user decides when it is published.
- No paths from the user's PC in the installed app.

## Non-goals

- Code signing, automatic updates inside Helm, other platforms, and package managers such as winget.
- The e2e or stress tests on GitHub. The user's testing rules stay as they are.
- Any change to what Helm does, its installer, or its version. The first release is 0.11.2.

## What exists today

- The app code has not changed since the 0.11.2 release commit (`31cd1b9`). There are no releases, tags or workflows. GitHub Actions is on, with read-only access by default.
- The installed `helm.exe` has the user's Windows username 554 times, all in Rust library paths. A GitHub build uses its own folders.
- The build needs Rust, the Tauri CLI and PowerShell 7. `src-tauri/windows/installer.nsi` is a modified copy of Tauri's template, so the Tauri CLI must be the same version as on the user's PC.

## Design

One new file, `.github/workflows/release.yml`, with two jobs. It starts in two ways:

- **By hand (a trial run):** only the build job runs. It makes no tag, release or public record.
- **By a tag like `v0.11.2`:** both jobs run.

**1. Build** (`windows-latest`, can only read the repo, and checks it out without keeping its sign-in)

1. Reads the version from `tauri.conf.json` and stops unless `Cargo.toml` and `Cargo.lock` have the same one and `CHANGELOG.md` has a section for it. For a tag, it also stops unless the tag is `v` plus that version and its commit is on `master`.
2. Installs Rust 1.100.0 and Tauri CLI 2.12.6 (`--locked`), the versions used on the user's PC, and builds with the exact library versions in `Cargo.lock` (`cargo tauri build -- --locked`).
3. Stops unless there is exactly one installer, named `Helm_<version>_x64-setup.exe`. Writes its SHA-256 to `SHA256SUMS.txt`.
4. Takes the release notes from that version's section in `CHANGELOG.md`. Passes the installer, checksum and notes to the next job and keeps them for 7 days.

**2. Draft release** (tags only; runs none of Helm's code or libraries)

1. Downloads the files from the build job and checks the checksum again.
2. Stops if a release or draft for that tag already exists, and never overwrites one. Otherwise, it creates the draft release with `gh release create --draft --verify-tag`.
3. Makes the build record (attestation) for the installer **last**, so a rerun after the record stops at step 2. If this step fails, the draft must never be published. It must not be deleted just to run again either, because a failed step does not prove that no record was made.

Only this job can write releases and build records (`contents: write`, `id-token: write`, `attestations: write`). The build job runs third-party library code, so it gets none of these.

**Safety:** GitHub's own actions are the only ones used, each pinned to a full commit. Values from GitHub, such as the tag name, reach scripts as environment variables and are never pasted into the script text. No secrets are added. Two runs for the same tag cannot overlap.

**The build record is public and permanent.** It is made while the release is still a draft, and deleting the draft does not remove it from the public log. That is why a tag push needs its own yes.

**Build files can be downloaded before anything is published.** For 7 days, any signed-in GitHub user can download the files of a trial or tag build, before the privacy check and the user's test. After a tag run, that untested installer also passes `gh attestation verify`. Both yes questions say this. Deleting the files early needs its own yes.

## What people see

The release notes, the README and the website's Get Helm section say:

- The installer is **not signed**, so Windows may warn about an unknown publisher.
- How to check the file: compare `Get-FileHash` with `SHA256SUMS.txt`, or run `gh attestation verify <file> --repo blakazulu/helm` (after `gh auth login`). These show that the file matches the release and where it was built. They do not replace a signature or prove that the code is safe.
- What installing changes: Helm starts as administrator by default, and the installer adds Claude Code hooks. Both can be undone.

The website's download button links to `https://github.com/blakazulu/helm/releases/latest`. That page shows no release until one is published, so the README and website text is prepared locally and goes live only after that.

## Steps, each with its own yes

1. **Push the workflow.** The commit has only the workflow, this design and its plan, the `.github/**` entry in `e2e/areas.json`, and the notes about releases in `CHANGELOG.md`, `CLAUDE.md` and `docs/DECISIONS.md`. Four of those files also have website changes that are not committed, so only the release lines are staged, and the staged diff is checked before the commit. The push makes Netlify publish the placeholder again, unchanged.
2. **Trial run.** Start the workflow by hand. Download its installer, check the checksum, unpack it without running it, and search it for the user's username and project paths. Tauri compresses the page inside `helm.exe`, so the same search also covers the source files that go into the page (`helm.html` and `lib/`) at that commit. Fixes to the workflow need another push and another yes.
3. **Push the tag `v0.11.2`.** This makes the public build record and the draft release.
4. **The user tests the draft's file.** Check the checksum, build record and personal paths on that exact file first. The user installs it and checks that Helm opens; Claude never runs the installer. Testing on a PC that has never had Helm is worth doing, because this PC has its settings and the installer may behave differently here.
5. **Publish the draft**, then check the public page and download the file again to compare it.
6. **Push the website.** This is the website plan's own step.

**If the draft is bad:** do not publish it, move its tag or replace its file. Fix the problem and release it as the next version. Deleting the draft or its tag also needs a yes.

## Checks

- **Before the first push:** the workflow's version check and release notes are in a small Node script, `tools/release-check.mjs`, with tests (`node --test`). They cover versions that do not match, a missing changelog section, a wrong tag, and notes that contain only that version. Check the workflow's permissions and pinned actions by reading it.
- **Only GitHub can show** that the build, the build record and the draft release work. The trial run covers the build. The build record and draft cannot be tested before the first tag.
- Helm's e2e tests are not needed, because the app does not change. `.github/**` and `tools/release-check*.mjs` get "none" entries in `e2e/areas.json`.

## Calls for the user to check

1. The first release is 0.11.2, because the app code has not changed since then.
2. Every release starts as a draft, and only the user decides when to publish it.
3. Rust and Tauri stay pinned to the versions on the user's PC, and are updated on purpose.
4. A bad release is fixed in a new version. Tags are never moved or reused.
5. The GitHub build does not run Helm's tests. They stay on the user's PC, under the user's rules.
6. Decided after the review: Ship's starting push rules (`SHIP_DEFAULT` in `helm.html`) stay in 0.11.2. They match projects by folder name, for everyone.
