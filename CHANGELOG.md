# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release notes the artifact versions it covers (the version numbers claude.ai shows for https://claude.ai/artifact/DLfcCBCoSNzAxmDz84cafK).

## [Unreleased]

### Added
- Project folder with documentation: README, CLAUDE.md, architecture, decisions, open work, and a local preview script.

## [0.6.0] - 2026-11-26

Artifact versions 13 and 14.

### Changed
- The app is now called Helm (title, sidebar, install banner, access prompts).
- New app icon, "Fleet": six colored terminal windows circling a hub with a prompt, on a dark tile.

## [0.5.0] - 2026-11-26

Artifact versions 9 to 12.

### Added
- File icons ("chips"): tinted tiles with a short code for each file type, in the sidebar and the preview header.
- Right-click on package.json lists its scripts and runs them with npm, pnpm, yarn or bun; single files (.ps1, .py, .js, .ts, .sh, .bat, .go) get a Run item.
- The bottom bar can be moved and resized in width and height; its buttons refit to the size, and it remembers where you put it.
- Right-click on the bar: Show, Fold and Close for a window, layouts for all windows (Grid, Side by side, Stacked, Cascade, Focus front window), Fold all, Unfold all, Close ended windows, Reset bar position.
- A Files dropdown at the end of the bar lists pinned files; right-click a file there for Show, Fold and Close without closing the list.
- Closing a file with unsaved changes asks Save, Don't save or Cancel.
- Dropping selected text on another window opens a popup inside that window with Cancel and Paste.

### Changed
- Right-click on a file no longer shows the shell list.
- Double-click on a file pins it to the board instead of peeking.

### Fixed
- A failed pointer capture could stop a window or bar drag partway.

## [0.4.0] - 2026-11-26

Artifact versions 6 to 8.

### Added
- Settings (gear next to +): interface font, code font and text size, with Ctrl+=, Ctrl+- and Ctrl+0.
- Side-by-side diff for changed files.
- The sidebar starts on C:\Code and tracks git changes for every project in it, with a branch pill and change count on each project.

### Changed
- Text is 16px by default everywhere, and controls scale with it.
- "Drop a folder for Claude" moved to the bottom of the sidebar, replacing the help text there.
- Files open on Edit by default.
- The demo now shows a Code folder with several projects.

## [0.3.0] - 2026-11-26

Artifact versions 4 and 5.

### Added
- Shell picker on the + button: PowerShell 7 (default), Windows PowerShell, Command Prompt, Git Bash and WSL when installed, with Set default.
- Run as administrator (on by default) through Sudo for Windows in Inline mode, with an ADMIN tag on elevated windows.
- Right-click menus on the board, folders and files.

## [0.2.0] - 2026-11-26

Artifact version 3.

### Added
- Peek, then pin: click a file for a preview overlay with Preview, Edit and Diff; pin it to keep it on the board; Ctrl+S saves.
- Claude agent windows: drop a folder on the Claude target to start Claude Code there.
- Mission control bar listing every terminal and agent with a working or idle dot.
- Changed-file badges from git status, with a glow when a file changes.

## [0.1.0] - 2026-11-25

Artifact versions 1 and 2.

### Added
- First version, then called Canvas Terminal: a free board of floating glass terminal windows with a file sidebar, drag and drop, flowing links between windows, spring motion, and a demo mode until the app is installed.
- Design mockups for the first concepts and for the file views.
