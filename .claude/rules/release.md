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
- Design: `docs/superpowers/specs/2026-12-01-installer-release-design.md`.
