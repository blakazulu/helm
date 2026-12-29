# Agents working together

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The "manager" here is the orchestrator since 2026-12-25; only the inner role key kept the old word. Asking for help is in [part 136](../../../page/script/136-agents-ask.js), the team of three in [part 324](../../../page/script/324-teams.js), and the tool the agents call in [team.rs](../../../src-tauri/src/team.rs). How that team works was changed by [the team flow](2026-12-24-team-flow-design.md) and [the reliability work](2026-12-24-team-reliability-design.md); a team with several builders is a separate design, [from 2026-12-25](2026-12-25-dynamic-team-design.md). Steps: [the plan](../plans/2026-12-24-agents-together.md).

Round 89, the user's pick: linked windows (A) with a team on top (C). The user then asked for a manager and for no round limit unless one is set: `mockups/round89/e-team-with-a-manager.html`. OpenCode takes part like Claude and Codex.

**Why:** the user wants to open one agent and have it bring in another and get its results back, as in another app, but inside Helm's real windows.

## What the user gets
- An agent asks for help. A card in its window offers Start for every other installed agent (the one it asked for first), Start a team, Not now, and a tick: Don't ask again for this session. The tick lasts until that window closes.
- The helper opens in its own linked window with a card showing what was sent. Its answer goes back to the agent that asked.
- Make it a team, on the answer's card, opens the team's setup.
- Start a team is in the + menu and in a project's right-click menu: the goal, who is manager, builder and reviewer, and the rounds (Until done to begin with; or 3, 5, 10). One program can have more than one role, each in its own window.
- The loop: the manager splits the goal into tasks and sends one to the builder; finished work goes to the reviewer; the review goes to the manager, who sends the work back, sends the next task, or says the goal is met. A round is one build and its review.
- The member whose turn it is stands out: a thick frame and glow in its own color, with a slow pulse; the other two are dimmed until the pointer is over them. The frame turns orange when that member needs the user.
- A bar shows whose turn it is, tasks done and the round, with Pause and Stop. A team ends when the manager says the goal is met, on Stop, or at the round limit if one was set. Nothing is committed.
- With no limit, the team still pauses and asks the user when the same problem comes back 3 times, or when a program reaches its usage limit.
- On a busy board (`mockups/round89/f-team-on-a-busy-board.html`, proposed): the team is one group with a frame and its bar. If the windows are in a layout, it takes about two thirds and the others share the rest; windows placed by hand stay put and the team opens in front. Fold leaves only the bar, which turns orange with the question and its buttons when the team needs the user. The group has the three lights every Helm window has: red closes all three windows (asks first while an agent works), orange minimizes the team to one button in the bottom bar, green fills the board with it and sends the other windows to the bar, again to restore. Closing one member's window asks first and pauses the team. Stop stays reachable in every state.
- Nova can start a team, say how it is going, pause and stop it. She never presses the Start buttons on an agent's request.

## Rules
- Only the user answers permission questions. One agent never answers for another.
- A helper cannot ask for helpers of its own. One helper at a time for each window. A team is always three windows, and one of them works at a time.
- The manager cannot edit files either, and cannot approve anything for the user.
- A reviewer cannot edit files. Claude's reviewer has only read tools, so it cannot run tests; Codex's runs in its read-only sandbox; OpenCode's has editing and commands denied.
- Tasks and answers are never logged: counts, states and times only.
- Helm adds its tool only to the windows it starts. The agents' own settings files are not changed.

## Approaches
1. **A Helm tool the agents call (picked).** `helm.exe` runs as a small MCP server in each agent window, with `ask_agent` and `answer`. Works the same in all three, and nothing is typed into a terminal.
2. Helm types into the terminals and reads the screen. No tool needed, but it breaks when a program changes its screen, and could mix with the user's typing.
3. Run the helper hidden and return its text. Simplest, but there is no window to see or step into, which is what the user picked.

## How
- Claude: `--mcp-config`. Codex: `-c mcp_servers.helm...` with a long tool timeout. OpenCode: `OPENCODE_CONFIG_CONTENT` and `--standalone`, so each window has its own server.
- The tool knows its window by `HELM_AGENT_ID` and a one-time key Helm puts in that window's environment. It reaches Helm only on this PC.
- A team uses the same tool, and Helm does the passing: the manager's `next_task` starts the builder, the builder's answer goes to the reviewer, and the review is what `next_task` gives back. `goal_met` ends it. Helm counts the rounds, and the manager marks a problem that came back.
- If a helper stops without answering, its window closes, or the user presses Stop, the agent that asked is told so, never left waiting.
- The demo shows the whole flow with made-up agents.

## Tried on 2026-12-24
- Real Claude Code 2.1.357 and Codex 0.177.4, and real OpenCode 2.6.7 with a local fake model: each called the tool, waited 95 seconds and used the answer. All in their one-shot modes, not in their normal windows.
- Reviewers told to change a file, by the edit tool and by a command: none of the three could. OpenCode, with a fake model, lost both tools; the same run with them allowed did change the file.

## To check first when building
- The same in the normal windows, and waits of 10 minutes or more.
- Codex marks `-c` as deprecated. It works today; find the replacement before relying on it.
- A usage limit reached in the middle: how each program shows it.
- How a builder or reviewer gets its second task: Helm's `answer` call waits for the next one, or a new message in its window.
- OpenCode's reviewer still has `execute` and `subagent`: make sure neither is a way around the block.
