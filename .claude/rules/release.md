---
paths:
  - ".github/**"
  - "tools/release-check.mjs"
  - "tools/release-check.test.mjs"
  - "src-tauri/windows/**"
---

# Release workflow rules

The approvals and the never-rules for releases are in `CLAUDE.md` (Releases). This file is for editing the workflow and the installer.

- Rust and the Tauri CLI are pinned in `.github/workflows/release.yml` to the versions on the user's PC.
- `src-tauri/windows/installer.nsi` is a changed copy of that Tauri CLI's NSIS template: update the two together.
- Actions are pinned to full commits.
- One build goes out under three names: `Nova_<version>_x64-setup.exe` (the update check looks for this one), `Helm_<version>_x64-setup.exe` (for the update check of the old Helm) and, from the first release after 0.25.3, `Nova-setup.exe` (a name that never changes, for a direct link). `SHA256SUMS.txt` lists all three.
- Design: `docs/superpowers/specs/2026-12-01-installer-release-design.md`.
