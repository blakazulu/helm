# Codex and OpenCode in Helm, and the first-launch choice

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The first-launch sheet described here became one step of the first run's setup, [part 597](../../../page/script/597-first-run-setup-round-88-a.js). The agents themselves are in [part 135](../../../page/script/135-ai-agents.js) and [aicli.rs](../../../src-tauri/src/aicli.rs). Codex windows have live status and alerts since then ([codexhooks.rs](../../../src-tauri/src/codexhooks.rs)); OpenCode has none, for the reason given under "Codex and OpenCode" in [DECISIONS.md](../../DECISIONS.md).

The user, 2026-12-23: picked round 87 A (first launch, one checklist) and D (daily opening, every agent listed).

## What it does
- **First launch (new users only, the app):** one sheet before the tour: Claude Code, Codex, OpenCode, each with its state (installed, signed in; not on this PC), a switch or Install, and which one opens first. Continue opens that one. An update never shows it; existing users use Settings > Agents, where the same list is.
- **Install** only on the user's own click, in a terminal on the board they can watch (Show). Claude and Codex: the maker's own install script. OpenCode: npm, or its download page without Node.
- **Daily:** + menu, board menu, folder menus and project cards list each agent that is on. Ctrl+Shift+A and a double-click on the board open the one that opens first.
- **Windows:** own color, mark and name; saved and restored. Codex returns to its session when Helm knows for sure which one it was; OpenCode starts fresh.
- **Nova:** `open_terminal` takes `agent`; `list_windows` names the kind; Nova never types a command into them.

## Decisions
- A Codex or OpenCode window is kind `term` with `t.ai`, never kind `agent`: `agent` means Claude all over the page (hooks, screen reading, answers, Ship). Alternative (one kind for all, a flag per feature) touches 23 parts and risks answering Codex as if it were Claude.
- The OpenCode desktop app counts as installed: Helm runs the `opencode-cli.exe` it ships (the user has only the app).
- Finding looks at PATH and each agent's usual folders. Sign-in is asked only for Claude and Codex, only when the list shows; only yes or no leaves Rust. OpenCode is only "Installed": asking it would start its background service.
- Not in this version: live status, answering from Helm, a status row for Codex and OpenCode, and agents working together (item 5).
