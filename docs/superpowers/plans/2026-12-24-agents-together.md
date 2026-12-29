# Agents Working Together Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Two names changed: `helm.exe --team-tool` is `nova.exe --team-tool`, and the manager is the orchestrator. "A team's windows do not come back after a restart" was true of this first version; [part 324](../../../page/script/324-teams.js) now keeps a team and offers it again. The tool server is [team.rs](../../../src-tauri/src/team.rs), the requests are in [part 136](../../../page/script/136-agents-ask.js). Design: [the design](../specs/2026-12-24-agents-together-design.md), then [the team flow](../specs/2026-12-24-team-flow-design.md).

> Built by Claude itself in the session (the user's choice), task by task. No commits until the user asks.

**Goal:** agents ask each other for help in linked windows, and a team of manager, builder and reviewer works until a goal is met.
**Architecture:** `helm.exe --team-tool` is a small MCP server each agent window starts. It leaves requests as files in the agents folder (already watched) and waits for Helm's reply file. The page decides everything: who may ask, which window opens, whose turn it is.
**Spec:** `docs/superpowers/specs/2026-12-24-agents-together-design.md`

## Decided while planning
- Tools by role (`HELM_TEAM_ROLE`): none `ask_agent(agent, task)`; helper, builder, reviewer `get_work()`, `finish_work(result, problems)`; manager `give_task(title, task, done, total, same_problem)`, `goal_met(summary)`.
- `finish_work` waits and returns the next work, so nothing is typed into a terminal and a second round needs no new message.
- The start line holds only fixed text. Tasks and answers go through the tool's files, which are removed once read, and are never logged.
- `HELM_TEAM_KEY`: a random word for each window; a request with another key is ignored.
- One team at a time. A team's windows do not come back after a restart; their conversations stay in Claude's and Codex's own lists.
- A member that stops without finishing (a usage limit, Esc, its own question) turns the team orange, with Continue and Stop.

## Tasks
1. `src-tauri/src/team.rs`: the server, request and reply files, the config file for Claude; tests with a fake Helm. Commands `team_take`, `team_reply`, `team_config`.
2. `page/script/136-agents-ask.js`: start lines for the three (`tmArgs`), requests, the card in the asker's window, the helper's window, its link and answer card, Don't ask again for this session. Demo script.
3. `page/script/324-teams.js` and `page/style/203-agents-together.css`: setup sheet, the group (frame, bar, lights, fold, fill, minimize), layouts make room for it, the loop, highlight, needs you.
4. Entries: + menu, project menu, Settings > Agents switch, Nova (start, status, pause, stop).
5. `e2e/tests/agents-together.spec.ts`, `areas.json`, `order.txt`, docs, changelog.

## Review focus
- The asker's window closes while its helper works; the helper closes before it answers.
- Two requests from one window at once; a request with a wrong key.
- Stop or Pause while a tool call waits. A program that cancels its call.
- Paths with spaces in each shell. A project the agent does not trust yet.
- Moving, filling and minimizing the team while a layout is on, and with none.
