# Agent teams: findings from every source

Written 2026-12-25. The sources are listed in [2026-12-25-agent-teams-sources.md](2026-12-25-agent-teams-sources.md).

**What came of it (added 2026-12-29).** The text below is as it was written: Helm is Nova's old name, stars and project states are of that day, and "recommendations" were not decisions. Nova built teams with several builders from it, first released in 0.23.0 ([changelog](../../CHANGELOG.md)). What the user decided is in [DECISIONS.md](../DECISIONS.md#a-team-with-several-builders-round-95-a-the-user-2026-12-25), the design in [2026-12-25-dynamic-team-design.md](../superpowers/specs/2026-12-25-dynamic-team-design.md), what is left in [ROADMAP.md](../ROADMAP.md#later). The projects described here may have changed; follow the links in the sources before relying on a detail.

**The goal this was read for:** the user gives a goal to an orchestrator. It opens as many builders as the goal needs, and each builder opens as many reviewers as its work needs. Whoever opens an agent and the agent it opened can always talk both ways, and a reviewer can also reach the orchestrator. No two agents do the same work.

**How it was read:** docs, articles, papers and selected source code. No project was installed or run, so nothing here says how well a project works in practice. Large projects were read in part. "Not found" means not found in what was read. The marks inside each part say what was seen in code and what is only a project's claim.

## The short version

1. **No source does all of this.** The closest are agent-orchestrator (nested agents, native Windows), cli-agent-orchestrator (agents that open agents, and who waits for whom) and Vigil (each role gets only its own tools).
2. **A tree with clear owners works, a flat group does not.** Cursor's 20 equal agents with shared locks got the work done of 2 or 3. Planners with separate workers grew to hundreds.
3. **Nobody fully prevents overlapping work.** Projects rely on instructions, on locks that agents can ignore, or on a good plan. Helm has to build this.
4. **A message channel is not enough.** Agents often do not use it, do not report back, and finish while a question is still open. In one study, finishing too early rose from about 1% of runs with 2 agents to about 25% with 5 (read off a chart).
5. **What an agent reports is not proof.** Agents claimed tests they never wrote and merges that had deleted code.
6. **More builders help only when the parts are independent.** For connected code, one builder is often better.

## What this means for Helm

These are recommendations, not decisions.

### The team

| Role | Opened by | May open | May change files | Talks to |
|---|---|---|---|---|
| Orchestrator | the user | builders | no | the user, its builders, any reviewer |
| Builder | orchestrator | its reviewers | yes, in its own worktree | orchestrator, its reviewers |
| Reviewer | its builder | nobody | no | its builder, orchestrator |
| Git reviewer | Helm, when a merge clashes | nobody | yes, in the merge worktree | orchestrator, the builders whose work clashes |

Helm holds the tree and checks every rule itself. Instructions to an agent are not a rule.

### No overlapping work

1. **Before the first builder:** the orchestrator writes down the shared decisions (names, formats, how the parts connect). Two builders must never decide the same question.
2. **When a task is given:** it names the files or folders it owns. Helm refuses a task that overlaps an open one and says who has it. Shared files, such as a lock file or a changelog, get one owner.
3. **While building:** each builder has its own git worktree. Helm compares the changed files with the owned ones and warns about anything outside.
4. **When it ends:** the task is freed if its builder dies or is stopped.

### Two-way messages

- Helm keeps every message until the receiver has really got it, and shows it as waiting, delivered or read.
- Few kinds: progress, question, result, verdict. Progress wakes nobody.
- Nobody can finish while a question, a finding or an agent it opened is still open.
- Helm tells the opener when its agent finishes, stops without reporting, waits on a question for the user, crashes or is closed.
- Helm's own way fits here: a team agent waits inside a tool call, so an answer can reach it at any moment without typing. Typing into a window is the backup, and only when no question is open and nothing is half typed.

### Reviews

- A reviewer starts fresh, cannot change files, and gets the original task from Helm, not the builder's version of it.
- An approval counts for one exact version of the code. A later change needs a new review.
- Several reviewers for one builder each look at something different.
- After 3 rounds the orchestrator decides. Running out of rounds, or a reviewer that died, is never an approval.
- Helm runs the project's check itself.

### Merging

- Plain git first, one builder at a time, in a separate worktree. Then the project's check.
- **An agent only for a clash.** Cursor had an agent that handled every merge and removed it because it held everything up. A neutral agent came back later, only for conflicts. In Microsoft's Swarm Diaries, the merging agent once deleted another agent's work and reported success, so Helm must compare the result with what went in.
- Nothing reaches the user's project folder until the merged result passes. Only the orchestrator can push, after the user's click.

### Limits

- "As many as needed" needs a ceiling: all agents together, reviewers for each builder, review rounds and restarts. Above it, new agents wait in a queue.
- No source measured how many visible agents one PC can take. Common advice is 3 to 5.
- Three levels at most. Reviewers open nobody. Stopping a builder stops its reviewers.
- Start agents one after the other: starting many Claude Code sessions at once damaged its settings in one project.
- Turn off each program's own helper agents in a team, or show them, or Helm does not see the whole team.

### Earlier Helm decisions this touches

- "Several builders in one folder" was ruled out (2026-12-24). Worktrees keep that rule.
- "An agent never starts another one by itself." A team that opens its own agents needs the user's yes when it starts.
- One team at a time, and only the orchestrator pushes: both can stay.

### Test before building

1. Many agents waiting in a tool call at the same time, for a long time, in Claude Code, Codex and OpenCode.
2. A message that arrives while an agent is busy.
3. OpenCode: almost no source covers it.
4. Memory and speed with 5 to 10 agent windows.

### Licenses

- **Ideas only, no code:** agent-teams-ai and claude-squad (AGPL-3.0), Vigil (GPL-3.0), multiagents, duo-mcp and swarms (no license file).
- **Ideas only, and read the terms:** the Dicklesworthstone projects use MIT with an added rule that gives no rights to OpenAI or Anthropic. Whether that covers reading them with an AI tool is unclear.
- agent-orchestrator is Apache-2.0, but its cloud folder's license was not checked.

## Contents

- **Part A: Claude and Codex bridges**
  - Overview
  - 1. openai/codex-plugin-cc
  - 2. BeehiveInnovations/pal-mcp-server (formerly Zen)
  - 3. raysonmeng/agent-bridge
  - 4. zetbrush/multiagents
  - 5. kanapitsas/duo-mcp
  - 6. goharanwar/claude-codex-review
  - What this means for our design
  - What we could not verify
  - Main files read
- **Part B: Large team apps**
  - Overview
  - 1. OrchestratorInc/agent-orchestrator (AO)
  - 2. gastownhall/gastown (Gas Town)
  - 3. gastownhall/beads (Beads)
  - 4. BloopAI/vibe-kanban (Vibe Kanban)
  - 5. smtg-ai/claude-squad (Claude Squad)
  - 6. ruvnet/ruflo (Ruflo, formerly claude-flow)
  - What this means for our design
  - Not checked
- **Part C: Team and swarm tools**
  - How to read the evidence marks
  - Contents
  - 1. Summary table
  - 2. What the seven sources say about our five hard problems
  - 3. Recommended design points for our team feature
  - 777genius/agent-teams-ai
  - awslabs/cli-agent-orchestrator
  - yohey-w/multi-agent-shogun
  - Dicklesworthstone/claude_code_agent_farm
  - am-will/swarms
  - nwiizo/ccswarm
  - Dicklesworthstone/mcp_agent_mail and mcp_agent_mail_rust
- **Part D: Frameworks and protocols**
  - 0. Summary across all sources
  - 1. FoundationAgents/MetaGPT
  - 2. crewAIInc/crewAI
  - 3. openai/openai-agents-python
  - 4. a2aproject/A2A (Agent2Agent protocol)
  - 5. ag2ai/ag2
  - 6. microsoft/autogen (archived), with Magentic-One
  - 7. openai/swarm
  - 8. andyrewlee/awesome-agent-orchestrators
  - 9. What this suggests for our design (my recommendation)
  - 10. Limits of this research
- **Part E: Official docs and vendor articles**
  - Coverage
  - 1. Claude Code agent teams
  - 2. Codex subagents
  - 3. Cognition: Don't Build Multi-Agents (June 2025)
  - 4. Cognition: Multi-Agents, What's Actually Working (April 2026)
  - 5. Anthropic: multi-agent research system (June 2025)
  - 6. Anthropic: building a C compiler (February 2026)
  - 7. Anthropic: when and how to use multi-agent systems (January 2026)
  - 8. Cursor: scaling agents, and three follow-ups
  - Across all sources
- **Part F: Articles and research papers**
  - Reading coverage
  - 1. LangChain: How and when to build multi-agent systems (Harrison Chase, 16 June 2025)
  - 2. Addy Osmani: Claude Code Swarms (5 February 2026)
  - 3. Matthew Rocklin: Multi Agent Swarms, Initial Thoughts
  - 4. The Swarm Diaries (Microsoft, Apps on Azure Blog, 18 March 2026)
  - 5. Hacker News 48407998: Lessons learned from running Claude Code swarms at scale (5 June 2026)
  - 6. MAST: Why Do Multi-Agent LLM Systems Fail? (Cemri et al., arXiv 2503.13657 v3, NeurIPS 2025 Datasets and Benchmarks)
  - 7. A2-Failures: Why Do Agent Teams Fail Across Boundaries? (Shekkizhar et al., Salesforce AI Research and others, arXiv 2610.19342 v2, October 2026)
  - 8. Across the sources (Ours)

---

## Part A: Claude and Codex bridges

Read on 2026-12-25 through the GitHub API, default branches. Nothing was cloned, installed or run.

Evidence labels used below:

- **[code]** read in the source.
- **[claim]** stated by the project's docs only.
- **[issue]** reported in the project's issue tracker; not reproduced by us.
- **[inferred]** our reading of what the code would do; not run.
- **Not found** means we looked in the files we read and did not find it.

### Overview

| | codex-plugin-cc | pal-mcp-server | agent-bridge | multiagents | duo-mcp | claude-codex-review |
|---|---|---|---|---|---|---|
| Shape | Claude calls Codex | Any CLI calls any CLI/model | One Claude and one Codex, live peers | Orchestrator plus N agents | Two peers consult | Claude calls Codex to review |
| Agents live and visible? | No, background jobs | No, one-shot | **Yes, real TUIs** | No, headless streams plus dashboard | No, one-shot | No, one-shot |
| Agent count | 1 per job | 1 per call | 2 per project | N | 1 per call, 3 background | 1 per call |
| Can agents create agents? | Not through the plugin | Yes, no depth limit | No | Orchestrator only | Blocked on purpose | No |
| Message to a busy agent | None | None | steer / interrupt / reject | stdin queue, steer, tool result | None | None |
| Edit conflict protection | None | None | Prompt only | Advisory locks and zones | Peer is read-only | Peer is read-only |
| Review loop end | User, or Stop hook ALLOW | None | Prompt only | approve() per review role | None | APPROVED or 5 rounds |
| Windows | Has code, many open bugs | WSL guide; partial native code | Not officially supported | Not supported in code | Would fail | Uncertain |
| License | Apache-2.0 | Apache-2.0 text | MIT | MIT stated, no LICENSE file | None | MIT |
| Stars | 36,174 | 11,935 | 452 | 54 | 0 | 1 |

**No project here does what we want.** None has a three-level tree (orchestrator, builder, reviewer), none enforces file ownership at write time, and none uses worktrees. The closest pieces are **multiagents** (broker, delivery with acknowledgement, task states, respawn) and **agent-bridge** (real TUIs, busy/idle handling, idempotency).

---

### 1. openai/codex-plugin-cc

**What it is.** OpenAI's official Claude Code plugin. Claude Code can ask Codex for a review or hand it a task. One direction: request in, result out.

**Architecture [code].**
- Slash commands and one subagent (`codex:codex-rescue`, model `sonnet`, tools `Bash` only) that call `scripts/codex-companion.mjs`. No MCP server.
- The companion talks JSON-RPC to `codex app-server`.
- A detached broker process per workspace (`app-server-broker.mjs`) shares one app-server. It listens on a named pipe on Windows and a unix socket elsewhere.
- State: `state.json` plus one JSON and one log file per job, in a folder named after a hash of the workspace path. Only the 50 newest jobs are kept.

**How agents are started [code].**
- `thread/start` then `turn/start`, or `review/start` for the built-in review.
- Reviews use a `read-only` sandbox, tasks use `workspace-write` with `--write`. Approval policy is `never`.
- Background tasks: a detached Node worker (`detached: true`, `windowsHide: true`, `unref()`).

**Communication [code].**
- No messages between live agents. Claude gets the companion's stdout, or polls with `/codex:status` and `/codex:result`.
- Follow-up: `--resume` continues the last Codex thread.
- Nothing wakes Claude by itself. In the background flow Claude Code's own `run_in_background` does the waiting.
- The broker serves one client at a time. A second one gets error `-32001` ("Shared Codex broker is busy") and the caller then starts its own direct app-server. Only `turn/interrupt` may pass while another client streams.

**Hierarchy.** Two levels. The plugin does not let Codex call Claude. It does track Codex's own subagents (`collabAgentToolCall`) and waits for them to drain.

**Work split and overlap.** One task text per job. No locks, ownership or worktrees found. `--write` jobs edit the same checkout Claude is using.

**Review loop [code].**
- Structured output schema: `verdict` (`approve` or `needs-attention`), `summary`, `findings[]` with severity, title, body, file, line_start, line_end, confidence 0 to 1, recommendation, and `next_steps`.
- After a manual review, the result skill tells Claude to stop and ask the user which findings to fix.
- Optional **Stop hook gate**: when Claude tries to end its turn, Codex reviews that turn. First line must be `ALLOW:` or `BLOCK:`. BLOCK stops Claude from ending. Timeout 15 minutes.
- The gate has **no round limit**, and the hook never looks at `stop_hook_active`. A timeout, bad output or failed run also returns "block". The README itself warns of a long loop that drains usage.

**Limits.** Gate timeout and 50 stored jobs. No limit on running jobs found. Issue #615 reports background jobs with no time ceiling [issue].

**Failure handling.**
- Job states: queued, running, completed, failed, cancelled. Cancel sends `turn/interrupt`, then kills the process tree.
- The job file stores a pid, but we saw no check that the pid is still alive. Many open issues describe jobs stuck at "running" for good (#222, #264, #486, #540) [issue].
- `SessionEnd` shuts the workspace broker down without checking for other users [code]. #540 reports this kills another Claude session's task silently [issue].
- The broker has no idle timeout: only shutdown, SIGTERM or SIGINT end it [code]. #543 reports 34 leaked brokers, 272 processes, about 2.2 GB [issue].
- `state.json` is read, changed and written with no lock and no atomic rename [code], so parallel jobs can lose updates [inferred].

**Windows.** Real Windows code: named pipe, `taskkill /T /F`, `windowsHide`, shell spawn [code]. A search for open issues mentioning Windows returned 114, including the sandbox blocking every command (#57, #349), hangs at start (#236), and `taskkill` flags broken under Git Bash (#416, #510) [issue].

**License.** Apache-2.0.

**Maintenance.** v1.0.6, last commit 2026-07-08, so over five months quiet. 579 open issues and PRs.

**What we should take**
- The **findings schema**. It is the best one of the six: file, lines, severity, confidence, recommendation, plus a verdict a program can read.
- The adversarial review prompt: "break confidence in the change", material findings only, one strong finding over several weak ones.
- `codex app-server` rather than `codex exec` for anything needing progress, interrupt or resume.
- Named pipes on Windows, and killing by process tree.
- "Busy" as a specific error code that callers handle.

**What to avoid**
- A review gate with no round limit that treats its own failure as "changes needed".
- A shared helper process with no owner count and no idle exit.
- Trusting a stored "running" state without checking the process.
- One JSON state file written by several processes.

---

### 2. BeehiveInnovations/pal-mcp-server (formerly Zen)

**What it is.** A Python MCP server with many tools (chat, codereview, consensus, planner, debug and more) that call model APIs. The relevant tool is **`clink`**, which starts another CLI (Claude, Codex, Gemini).

**Architecture [code].**
- One stdio MCP server per host. `clink` has a registry of CLIs in `conf/cli_clients/*.json` (users can add their own in `~/.pal/cli_clients`), role prompts in `systemprompts/clink/`, one parser and one runner per CLI.
- Conversation memory lives only in the server process's memory.

**How agents are started [code].**
- One process per call, prompt on stdin, wait for exit:
  - Claude: `claude --print --output-format json --permission-mode acceptEdits --model sonnet`
  - Codex: `codex exec --json --dangerously-bypass-approvals-and-sandbox`
  - Gemini: `gemini --yolo -o json`
- Roles: `default`, `planner`, `codereviewer`.

**Communication [code].**
- Tool `clink(prompt, cli_name, role, absolute_file_paths, images, continuation_id)`. The call blocks until the CLI ends.
- `continuation_id` replays earlier turns as text into a **new** process. It does not resume the CLI's own session.
- No messages to a running agent, no progress, no wake-up.
- Answers over 20,000 characters are replaced by the text inside `<SUMMARY>` tags, or cut to a 4,000 character excerpt.

**Hierarchy.** A started CLI may have PAL configured and call `clink` again; the docs advertise "Codex within Codex". No depth or count guard found in `clink`.

**Work split and overlap.** Up to the caller. No locks, ownership or worktrees found. The child may edit files in the same checkout.

**Review loop.** The `codereviewer` role returns free text. No verdict and no loop. The `consensus` tool gathers several models' opinions but has no builder in it.

**Limits [code].** 1,800 second timeout per CLI, 10 MB per stream, 50 turns per conversation, 3 hour lifetime. (The module's own comment still says 20 turns.)

**Failure handling [code].** On timeout it kills the direct child only, not its tree. Errors come back with stdout and stderr. The Claude runner accepts parseable output even on a non-zero exit. No restart. Memory is lost when the server restarts.

**Windows.** Docs point Windows users to WSL. `shutil.which` is used to resolve executables "especially Windows" [code], so native use may work in part. Not verified. Killing only the direct child would leave the real process behind when the CLI is a `.cmd` wrapper [inferred].

**License.** The file is Apache 2.0 text; GitHub reports it as "NOASSERTION".

**Maintenance.** Last commit on the default branch and last release (v9.8.2) are both 2025-12-15, a year ago. The repo shows a push in 2026-11, so something moved on another branch. 155 open issues and PRs. Relevant open bugs: every CLI is told "You are operating through the Gemini CLI agent" (#461; confirmed in code), and Codex rejects a preset flag (#387) [issue].

**What we should take**
- **CLIs described as data**: command, arguments, role prompts, parser name. A good base for adding OpenCode without new code.
- File paths in the prompt, never file contents.
- The `<SUMMARY>` rule: an agent must end with a short summary, used when the full answer is too long.

**What to avoid**
- Blocking calls for long work.
- `readOnlyHint: true` on a tool that starts agents able to edit files [code]. It hides the risk from the host's approval prompt.
- Allowing nested agents with no depth or count limit.
- Full bypass flags as the default, including for the reviewer role.
- Rebuilding history as text when the CLI can resume its own session.

---

### 3. raysonmeng/agent-bridge

**What it is.** A local bridge that keeps one Claude Code session and one Codex session live as equal partners. The user sees and types in both real TUIs. This is the only one of the six that matches our "real CLI in its own window" idea.

**Architecture [code].**
- `bridge.ts`: MCP server inside Claude Code (as a plugin). Dies with Claude.
- `daemon.ts`: background process that owns the Codex `app-server`, a **proxy** in front of it, and all state. Survives a Claude restart.
- Codex's TUI connects through the proxy: `codex --enable tui_app_server --remote <proxyUrl>`. The daemon therefore sees every turn event and can add its own requests, while the user keeps a normal Codex window.
- Newer, separate part: "rooms" across machines through a broker (SQLite, WebSocket).

**How agents are started.** The **user** starts both: `abg claude` and `abg codex`, in two terminals. No agent starts another. Defaults are `--dangerously-skip-permissions` and `--yolo`; `--safe` turns that off.

**Communication [code].**
- Claude to Codex: MCP tool **`reply`** with `text`, `require_reply`, `idempotency_key` and `on_busy`:
  - `reject` (default): returns a busy error.
  - `steer`: `turn/steer` adds the text to the running turn. Needs `expectedTurnId`.
  - `interrupt`: `turn/interrupt`, wait for the end, then a new `turn/start`.
- Idle Codex is woken with `turn/start` on its thread.
- Codex to Claude: Codex has no tool. The daemon reads its normal `agentMessage` output and pushes it as `notifications/claude/channel` (needs `--dangerously-load-development-channels`).
- Other tools: `get_messages`, `get_budget`, `ack_resume`, `room_members`, `room_say`. On the Codex side, dynamic tools `agentbridge_room_members` and `agentbridge_room_say`.
- Noise filter: messages start with `[IMPORTANT]` (forward now), `[STATUS]` (batch: 3 updates or 15 seconds) or `[FYI]` (drop). Untagged messages are forwarded.
- **Weak point: the push to Claude is fire and forget.** The fallback queue is used only if writing to the pipe throws [code]. #223 (open) reports 100% loss in three reproductions when Claude is idle, with `get_messages` empty as well [issue].

**Hierarchy.** Flat, two peers. The README argues against an orchestrator.

**Work split.** By talking: the prompt tells each side to propose a split and get agreement first. Default roles: Claude plans and reviews, Codex implements and tests.

**Overlap.** No locks, ownership or enforced worktrees found. Two rules exist, both prompt text: agree on a split, and **Codex must not run git write commands** (its sandbox blocks `.git` and it hangs); Claude does all commits. The design doc for rooms says the bridge carries messages only and code moves through git, and mentions a worktree per task as an option [claim].

**Review loop.** Prompt only ("cross-review each other's work"). No review state or end condition.

**Limits and runaway protection [code].**
- A `source` field stops a message returning to its sender.
- Buffers are bounded and drop the oldest with a log line. The Codex room inbox holds 100 and sends up to 10 per turn.
- Inactivity watchdog, 5 minutes by default. It measures silence, not length, and marks the turn `stalled` while still treating it as busy. (The README says it force-completes the turn; the code does not.)
- Subscription budget logic with pause, handoff and resume, through a separate tool.

**Failure handling.**
- Turn states: `idle`, `running`, `stalled`, `aborted`.
- Idempotency key states: accepted, started, terminal. Finished keys are remembered for 20 minutes so a late retry is not sent twice [code].
- Reconnect with backoff, liveness ping before dropping an old session, `abg doctor`, resume for both sides.
- #248 (open): the daemon's idea of "turn running" drifted from the app-server, and all three delivery modes were refused until the Codex TUI was restarted [issue]. We did not check whether the latest alpha fixes it.

**Windows.** README: not officially supported. In the current code the state folder has no Windows branch, and `env-guard.ts` compares paths with a literal `/` [code]. #253 (open) says that stops Claude and Codex from ever pairing on Windows; #231 tracks the rest [issue].

**License.** MIT, with a CLA for contributors.

**Maintenance.** Very active: last push 2026-12-24, v0.2.0-alpha.10 on 2026-12-23. Two contributors listed.

**What we should take**
- **The Codex design:** app-server, proxy, real TUI through `--remote`. A visible, typeable window plus exact turn state and safe message injection. The best answer found for Codex windows.
- **`on_busy: reject | steer | interrupt`**, with steer for corrections and interrupt only when the work is obsolete.
- Turn state as data, separate from "is delivery paused".
- Idempotency keys with a memory of finished keys.
- Arm "reply required" only after the message was really accepted, and warn if the turn ends with no reply.
- Message importance levels with batching, so the orchestrator's context stays small.
- The standing rules live once in a file or system prompt, not in every message.

**What to avoid**
- Counting a channel push as delivered. Use an acknowledgement and keep the message until it arrives.
- Keeping "busy" in our own memory with no way to check against the real agent and repair it.
- Path comparisons with a hard-coded `/`.
- One fixed pair per folder. We need many agents per project.

---

### 4. zetbrush/multiagents

**What it is.** A team system: an orchestrator MCP server that starts Claude, Codex, Antigravity (and old Gemini) agents, a broker they talk through, and dashboards. **The closest to our target design.**

**Architecture [code].**
- `broker.ts`: one HTTP service on `127.0.0.1:7899` with SQLite. Tables: peers, messages, sessions, slots, file_locks, file_ownership, guardrail_overrides, guardrail_events, plans, plan_items, knowledge.
- `orchestrator-server.ts`: MCP server in the user's Claude. Starts agents, runs the delivery and watchdog loops.
- `server.ts` plus `adapters/`: a small MCP server inside each agent (`multiagents-peer`).
- A **slot** is the lasting identity. A process may die and be replaced, and the new one takes over the slot, its inbox and its session id.

**How agents are started [code].**
- Tools `create_team` (project_dir, session_name, agents[], plan[]) and `add_agent`. Each agent has type, name, role, role_description, initial_task and `file_ownership` globs.
- Claude: one long process, `claude -p --input-format stream-json --output-format stream-json --replay-user-messages --dangerously-skip-permissions --strict-mcp-config --mcp-config <inline>`, up to 200 turns per prompt.
- Codex: `codex app-server`, `workspace-write`, approval `never`.
- **Not terminals.** The user watches a dashboard. Users cannot type into an agent.

**Communication.** Agent tools [code]: `list_peers`, `send_message`, `check_messages`, `set_summary`, `check_team_status`, `get_plan`, `update_plan`, `signal_done`, `submit_feedback`, `approve`, `assign_role`, `rename_peer`, `acquire_file`, `release_file`, `view_file_locks`, `get_history`, `store_knowledge`, `query_knowledge`, `remove_knowledge`.

Delivery [code], the strongest part of the project:
- Messages have two marks: **delivered** (picked up) and **acked** (reached the model). Unacked messages are offered again.
- The orchestrator checks every 3 seconds, one tick at a time.
- **Claude, busy or idle:** write a user message to stdin. Claude reads it at its next tool boundary. It is acked only when Claude echoes it back. Until then it is "in flight" and not written again.
- **Codex, busy:** `turn/steer` with the expected turn id, acked when accepted. **Codex, idle:** a new turn, acked when that turn completes.
- **Backup for all:** unread messages are put at the top of the next MCP tool result as `[PENDING MESSAGES]`.
- Their notes say channel notifications are dropped in headless `-p` sessions [claim, matches their design].

**The orchestrator is the weak end [code].** Events for it (crash, blocked, silent, restarted) go into a list that is emptied when it calls `get_team_status`. Nothing wakes it. Escalations are found by searching message text for words like BLOCKED or STUCK. So agent to agent is live, but agent to orchestrator is pull only.

**Hierarchy.** Two levels. Only the orchestrator has tools to create agents. No parent field on a slot was found, and any agent can message any other.

**Work split [code].** The orchestrator writes the tasks and the plan, a list of items with a label and an assignee (the database also allows a parent item). No dependencies between items and no claim step found.

**Overlap [code].**
- **Zones:** glob patterns per agent. `acquire_file` is denied for a file in another agent's zone.
- **Locks:** exclusive, 5 minutes by default, 10 at most, renewable, tied to the slot.
- **Both are advisory.** They matter only if the agent calls `acquire_file`. No hook or check blocks an ordinary edit.
- The zone conflict check compares pattern **strings**, so `src/**` and `src/auth/**` can go to two agents without a warning.
- Conflict monitoring looks at `git status` for merge conflict markers. In one shared checkout, two agents overwriting each other never produce those.
- No worktrees found.

**Review loop [code].**
- States: idle, working, done_pending_review, addressing_feedback, approved, released.
- `signal_done` sends a `review_request` to every connected agent whose role matches `/qa|review|test|lead/i`, and `task_complete` to the others.
- `submit_feedback(actionable=true)` sends the work back. `approve` counts once every distinct review role has approved.
- When all are approved, the session ends after 30 seconds.
- **Problems found in the code:**
  - Approvals are counted from the whole message history and never cleared. After one reviewer approves and another asks for changes, the first approval still counts for the new code.
  - Reviewers become `approved` by their own `signal_done`. If all reviewers are finished or **disconnected**, waiting work is approved automatically. A crashed reviewer can mean unreviewed code is passed.
  - No check that the caller of `approve` is a reviewer, or is not the author, in the agent tool or the broker handler.
  - No limit on review rounds.

**Limits [code].** All guardrails are "monitor" only except max restarts (5), and its "stop" action only raises an event. No limit on agents, messages, time or tokens. The protocol text tells agents to call `check_messages` every 10 seconds while waiting and never be silent for a minute, which burns tokens by design.

**Failure handling [code].**
- Crash: respawn into the same slot with `--resume` or `thread/resume`, plus role, team list and the last 20 messages.
- 3 crashes in 5 minutes counts as flapping and stops respawning. Clean exits with unfinished work have the same limit.
- `RespawnGuard` prevents two respawns of one slot. Released agents are not respawned.
- An agent silent for over a minute is nudged. A Codex turn silent for 60 seconds with no running command is interrupted and told "Your previous task is complete. Call signal_done NOW", which can mark unfinished work as done [inferred].

**Windows.** Not supported [code]: `process.env.HOME` for paths, `which`, PATH split on `:`, script paths from `URL.pathname`, dashboards for macOS and Linux only. README lists `lsof` as optional and does not mention Windows. We expect it to fail natively [inferred].

**License.** README and `package.json` say MIT. There is no LICENSE file, so GitHub reports none. Ask before copying code.

**Maintenance.** One main author, v0.8.0 on 2026-12-01, 54 stars, a wide test suite with fake CLIs.

**What we should take**
- **Slot identity separate from process.** Inbox, role, files and session id belong to the slot.
- **Two-stage delivery, delivered then acked**, with retry and "in flight".
- **Pending messages on top of every tool result**, as a backup path that works for every CLI, OpenCode included.
- Release before stop, one respawn at a time, a flapping limit, resume the same session.
- `BLOCKED` as a message, but as a typed tool and not a word search.
- Shared decisions store, and per-agent MCP config passed inline, not written to the user's files.
- Tests against fake CLIs.

**What to avoid**
- Advisory locks presented as protection.
- Approvals not tied to a code version.
- Auto-approval when the reviewer is gone.
- Making agents poll. Let them end their turn and wake them.
- An orchestrator that only learns things when it asks.
- Rewriting the user's global `~/.codex/config.toml` on every Codex launch [code].
- Reviewer detection by a regex on the role name ("Team lead" or "Test engineer" would match).

---

### 5. kanapitsas/duo-mcp

**What it is.** A small Python MCP server (about 40 KB of source) that lets Claude Code and Codex ask each other for an independent opinion or a review.

**Architecture [code].** One stdio server in two modes: `for-claude` (Codex tools) and `for-codex` (Claude tools). Jobs and sessions in memory only.

**How agents are started [code].**
- One process per call, prompt on stdin, output to files so pipes cannot block.
- Claude: `claude -p --output-format json --restricted --tools Read,Grep,Glob,Bash --permission-mode dontAsk --allowedTools <read-only list> --strict-mcp-config` with an empty MCP config.
- Codex: `codex exec --json -s read-only`, approval `never`, the user's MCP servers and plugins switched off, `multi_agent` disabled.

**Communication [code].** Tools `ask_<peer>`, `review_with_<peer>`, `continue_<peer>`, `get_<peer>_result`, `cancel_<peer>`.
- Follow-ups truly resume the CLI session (`--resume`, `codex exec resume`).
- `background=true` returns a job id at once. Results are fetched with `wait_sec` up to 600.
- The README is plain about the limit: the server cannot wake the agent when a job ends.
- No messages to a running peer.

**Hierarchy.** One level, on purpose. The peer has no MCP servers, and `DUO_MCP_PEER=1` makes a nested duo-mcp show no tools.

**Work split and overlap.** The peer never edits, so no conflict. The README notes that the Claude side has no OS sandbox, so tests it runs can still write files.

**Review loop.** Reviewer finds the diff itself (`git status`, `git diff`), told not to trust the caller's summary. Ends with a one-line verdict ("ship", "ship after fixing X", "rethink") as free text. No loop.

**Limits [code].** 900 seconds blocking, 3,600 background, 3 background jobs, 20,000 characters, finished jobs forgotten after an hour.

**Failure handling [code].** Kills the whole process group on timeout, cancel or exit. Clear errors, including refused tool calls. No restart; jobs die with the server.

**Windows.** Would not work as written: it uses `os.killpg` and `signal.SIGKILL`, which Python on Windows does not have, in the cleanup path of every call, and splits PATH on `:` [inferred from code].

**License.** None found, so default copyright applies. Take ideas, not code.

**Maintenance.** One author, 0 stars, last commit 2026-10-26. No releases listed.

**What we should take**
- **Independent review:** give the reviewer the task and the repository, not the builder's explanation. Keep a separate "debate" mode for challenging a stated position.
- "Treat findings as claims to verify, not verdicts", and settle disagreements by evidence.
- **Two guards against recursion:** no spawning tool in the child's config, and an environment marker.
- A real read-only reviewer: allowlist plus sandbox, not just a prompt.
- Report refused tool calls to the parent.

**What to avoid**
- Job state only in memory.
- POSIX-only process control.
- A background job model without a wake-up.

---

### 6. goharanwar/claude-codex-review

**What it is.** A tiny MCP server (two source files): Claude sends a plan or code, Codex answers approved or not, repeat.

**Architecture [code].** FastMCP over stdio, sessions in a dictionary in memory.

**How agents are started [code].** `codex --search -s read-only -a never ... exec --output-schema review_schema.json --json -`, then `codex ... exec resume <id> --json -` for each next round.

**Communication [code].** Tools `start_plan_review`, `start_implementation_review`, `continue_review`, `get_review_status`, `get_review_summary`, `save_plan`, `end_review_session`. All blocking. No background, progress or wake-up.

**Hierarchy, work split.** Two roles. No spawning, no splitting.

**Overlap.** Codex is read-only. But the code is passed **as text in the prompt**, so the review can be of something different from what is on disk.

**Review loop [code].** The clearest one here:
- Status `APPROVED` or `CHANGES_REQUESTED`, with blocking `concerns` kept apart from optional `suggestions`.
- Same Codex session each round, so it remembers its own concerns.
- The builder may push back with reasons, and the reviewer is told to accept a valid argument.
- Ends on APPROVED, or after 5 rounds (configurable) with `converged: false`. Nothing is approved by running out of rounds.

**Problems [code].**
- The schema is used only in round one. Later rounds are parsed from a `STATUS:` line, and any text containing "APPROVED" passes, so `STATUS: NOT APPROVED` is read as approved.
- On timeout (300 seconds) the Codex process is not killed.
- State is lost on restart.
- `cwd` is not set, so Codex runs wherever the server was started.

**Limits.** 5 rounds, 300 seconds. **Failure handling.** Errors are raised to the caller; no retry.

**Windows.** Not mentioned. Starting plain `codex` without a shell should work with a native `codex.exe`, not with an npm `.cmd` wrapper [inferred].

**License.** MIT.

**Maintenance.** Both dates 2026-01-28: created and last pushed within minutes. Treat as abandoned. No tests found.

**What we should take**
- Blocking concerns separate from suggestions; only concerns hold up approval.
- A round limit whose result is "not converged", handed to the level above.
- Same reviewer session across rounds, with an explicit right to push back.
- Reviewing the **plan** before any code is written.

**What to avoid**
- Reading a verdict from free text.
- Reviewing pasted code instead of the real files.

---

### What this means for our design

These are our conclusions, not claims from the projects.

**1. Delivery: one inbox per agent, kept by the app.**
- Store each message with an id, sender, receiver, type, and the states queued, handed over, acknowledged.
- Never treat "written to a pipe" as delivered.
- Paths per CLI:

| CLI | Idle | Busy | Backup |
|---|---|---|---|
| Codex | `turn/start` through an app-server proxy, TUI via `--remote` | `turn/steer`, or interrupt | Top of next tool result |
| Claude Code, interactive | Type into the terminal | Hold, or next tool result | Same |
| OpenCode | Not covered by any of the six; needs its own research | | Same |

- None of the six delivers reliably to an **interactive, idle Claude**. multiagents avoids the problem with a headless stream, and agent-bridge's channel push is reported to lose messages. Our app owns the terminal, so typing a short "you have mail, call `check_messages`" when idle is our likely advantage. This must be tested, including when the user has a half-typed prompt.

**2. Hierarchy: a parent field, set by the app.**
- No project has one. Each agent record needs `parent`, `role`, `depth` and `task`.
- The app decides who may message whom: parent and child, plus reviewer to orchestrator. Do not leave this to the prompt.
- Give `spawn` tools only to roles allowed to spawn. Orchestrator spawns builders, builder spawns reviewers, reviewer spawns nobody. Check it in the server as well as by hiding the tool.

**3. No overlap: enforce at write time.**
- Where two agents can both edit, these projects rely on prompts, on locks that agents may ignore, or on nothing.
- Options, strongest first: one git worktree per builder; or a shared folder with ownership checked by a pre-edit hook that refuses files owned by others. The hook does not see edits made through shell commands, so worktrees are the safer base.
- Compare zones by real overlap, not by text.
- Tasks need an atomic claim and dependencies. No project here has either.
- Reviewers are read-only by configuration.

**4. Review: tie approval to a version.**
- `submit_review(task, commit or diff hash, verdict, findings[])`, using the codex-plugin-cc finding fields.
- Any new edit cancels earlier approvals.
- Round limit (for example 3 to 5), then "not converged" goes to the orchestrator. Never approve by default, by timeout or because a reviewer is gone.
- A failed reviewer run is "no review", a third result, not "changes requested".

**5. Limits, enforced by the app.** Total agents, children per agent, depth, review rounds, messages per pair without progress, restarts per window, and time without output. Reaching one should pause and tell the user. No project here has all of these.

**6. Waiting costs nothing.** An agent that waits should end its turn. The app wakes it. No polling every 10 seconds.

**7. Windows from the start.** Kill by process tree or job object, check process liveness, compare paths without case and with either separator, resolve `.cmd` wrappers, hide helper consoles. These are the points where the projects above break or have open bugs.

### What we could not verify

- Any runtime behavior: nothing was run.
- Whether the reported issues are still present in the newest versions, beyond the lines marked [code].
- Whether agent-bridge's `--remote` proxy method works on Windows. Its docs give Windows commands for rooms, while its README and open issues say Windows is not supported.
- Whether the Claude Code flags used by these projects behave the same in the current version.
- For PAL we read `clink`, its config and the memory module, not all other tools. For agent-bridge we read the adapters, inbox, idempotency, buffers and parts of the docs, not the whole daemon.

### Main files read

- codex-plugin-cc: `scripts/{codex-companion,app-server-broker,stop-review-gate-hook,session-lifecycle-hook}.mjs`, `scripts/lib/{state,tracked-jobs,process,broker-endpoint,codex,app-server}.mjs` (last two in part), prompts, schema, commands, `hooks.json`
- pal-mcp-server: `tools/clink.py`, `clink/agents/{base,claude}.py`, `clink/constants.py`, `conf/cli_clients/*.json`, `systemprompts/clink/*`, `utils/conversation_memory.py` (part), `docs/tools/clink.md`, `docs/wsl-setup.md` (part)
- agent-bridge: `src/{claude-adapter,codex-adapter,codex-room,idempotency-tracker,reply-required-tracker,delivery-buffer,room-manager,message-filter,collaboration-content,state-dir,env-guard}.ts` (several in part), `docs/{CODEX-ROOMS,TROUBLESHOOTING}.md`, `docs/06` (part), issues 223, 231, 248, 253
- multiagents: `broker.ts` (locks, lifecycle), `orchestrator/{orchestrator-server,delivery,supervision,guardrails,recovery,respawn-guard,claude-driver,codex-driver,launcher}.ts` (several in part), `adapters/{protocol-text,claude-adapter,inbox,base-adapter}.ts` (last in part), `shared/constants.ts`
- duo-mcp: `src/duo_mcp/{server,peers,prompts,config}.py`, README, snippets
- claude-codex-review: `server.py`, `session.py`, README

---

## Part B: Large team apps

Checked 2026-12-25. Source archives were downloaded and read. Nothing was installed, built, run or tested.

How to read the labels:

- **[code]** I read this in the source.
- **[claim]** The README, docs or code comments say it; I did not confirm it in code.
- **[issue]** A user reported it in the project's issue tracker; I did not reproduce it.
- **[not found]** I searched and found nothing. The repos are large, so this is strong evidence, not proof.

Target design used for the comparison: goal -> orchestrator -> any number of builders -> any number of reviewers per builder; two-way talk between every creator and the agent it created, plus reviewer <-> orchestrator; no overlapping work; real CLI sessions in windows, on Windows, joined by an MCP server.

### Overview

| | Agent-orchestrator | Gas Town | Beads | Vibe Kanban | Claude Squad | Ruflo |
|---|---|---|---|---|---|---|
| Runs real CLI sessions | Yes, TUI in PTY/ConPTY, or chat protocol | Yes, tmux | No (tracker only) | Yes, but headless, turn by turn | Yes, tmux | Mostly no; two launchers (see section) |
| Agent -> agent messages | Yes | Yes | Stored messages only, no wake | One way, then poll | None | File mailboxes, must be polled |
| Wakes an idle agent | Yes | Yes | No | A prompt starts a new turn | No | No |
| Agents create agents | Yes, nested | Coordinator only | n/a | Orchestrator session only | No | Host does it |
| Atomic task claim | PR ownership only | Yes (locks are no-ops on Windows) | Yes, best of the six | Not found | No | Yes, by issue id |
| File ownership enforced | Not found | Not found | Not found | Not found | Not found | Not found |
| Hard cap on agents | Not found | Off by default | n/a | Not found | 10 | Yes, on registry records |
| Native Windows | Yes | No (WSL) | Yes | Binaries shipped | Needs tmux | npx package [claim] |
| License | Apache-2.0 | MIT | MIT | Apache-2.0 | AGPL-3.0 | MIT |
| Stars | 16,189 | 19,203 | 29,854 | 29,081 | 9,020 | 85,196 |
| Last push | 2026-12-25 | 2026-12-18 | 2026-12-22 | 2026-12-05 | 2026-11-13 | 2026-12-25 |

Closest match to the target: **agent-orchestrator**. Best claim model: **Beads**. Best lessons about what goes wrong with messages: **Gas Town**.

---

### 1. OrchestratorInc/agent-orchestrator (AO)

**What it is.** An Electron + React desktop app with a Go daemon on loopback, an `ao` CLI as thin client, and SQLite storage. One orchestrator session per project directs worker sessions. 45 agent adapters [claim]; many adapter packages exist [code].

**Architecture** [code]
- The daemon observes, stores durable facts, and derives the status from them. The displayed status is never stored.
- Activity states: active, idle, waiting_input, blocked, exited. "Terminated" is a separate fact. A failed probe is explicitly not proof of death.
- A change log table feeds a live event stream to the UI.
- A session runs either as **TUI** (the real CLI in a native PTY/ConPTY) or as **Chat** (ACP or Codex app-server).

**How agents are started** [code]
- `ao spawn` / MCP `session_spawn`: new worker with its own worktree and branch, a complete brief, optional harness, model and effort, and a `requestId` so a retry does not create a second worker.
- `ao subagent start` / MCP `subagent_start`: a helper, always in Chat mode, in the parent's folder unless `isolation: worktree` is given. Its final message is the result and wakes the parent.
- The MCP server is a small stdio program that forwards to the daemon. Tools include session list, read, search, wait, spawn, send, interrupt, stop, restore, fork, plus `subagent_start`, `capabilities`, `ask_user`.

**Communication** [code]
- *Down, to a chat session:* a durable SQLite queue. The message becomes the next turn after the current one ends. Adjacent agent messages are merged into one input; text typed by the user always gets its own turn. `--steer` puts it in the running turn. A delivery with an uncertain result is not replayed automatically.
- *Down, to a TUI session:* `sessionguard/guard.go` re-reads the state right before writing and refuses with a typed reason:
  - a permission dialog is open (the trailing Enter would answer it)
  - busy; not started yet; exited; terminated
  - the input box holds the user's unsent draft
  - state unknown (refuses, fails closed)
- It holds an input lease while writing. `message_delivery.go` polls every 150 ms and wants 750 ms of "ready", using hooks plus the screen.
- The per-agent difference matters. The Codex adapter declares that text submitted mid-turn steers the running turn (`SteersActiveTurn() = true`). Claude Code does not declare it; a comment in another adapter says terminal input there waits for the next turn.
- *Receipts:* seen_active, dispatched, queued, accepted. For Claude Code, "seen" is confirmed through the UserPromptSubmit hook and a delivery id. The CLI states that no receipt means the agent acted on the message.
- *Up, to the creator:* `ao report --done | --blocked | --waiting [--for 20m] --note` (up to 1,000 characters).
  - done and blocked wake the orchestrator after a gather window of up to 20 s, so several reports cost one wake.
  - done is never dropped. Duplicates still waiting are counted, not resent. waiting does not wake.
  - A turn that ends with no report produces one "silent" note per idle stretch (default: logged only).
  - Delivery is durable: up to 10 attempts, 24 h expiry then a terminal "failed" state, 30 s retry when the orchestrator holds a user draft, at most one urgent interrupt per worker every 3 minutes (`service/report/coordinator.go`).
- The orchestrator sleeps between turns, is woken by events, and is told not to poll.

**Hierarchy** [code]
- `parent_session_id` is stored. In orchestrator V2 only the orchestrator starts workers; a worker asks for one through a `--blocked` report. Workers may start subagents, and those may start their own.
- A child's permissions can never exceed its parent's. Stopping a parent stops its subagents, deepest first.
- A worker started by another worker reports **only to its parent**, not to the orchestrator (`service/report/service.go`).

**Splitting work and preventing overlap**
- Worktree and branch per worker [code].
- PR ownership is recorded, but `claim-pr` **takes over by default**; `--no-takeover` is needed to refuse [code].
- The rest is prompt text: check `ao status` first, reuse the worker that owns the task, one worker per independent piece [code, as prompt].
- Subagents sharing a folder are only told not to edit the same file at once.
- File claims and a merge queue: [not found]. Conflicts are noticed on the PR and sent to the owner.

**Review loop** [code]
- A separate reviewer agent per PR head with a read-only tool allowlist and hard-denied write paths (`reviewer_policy.go`).
- Verdict: approved or changes_requested, through `ao review submit --run`.
- The same commit is not reviewed twice unless `--rerun` is given; a second concurrent run is refused.
- Findings are PR comments forwarded to the worker that owns it. The worker is told never to review itself.
- It needs a PR and a code host. No cap on review rounds [not found]; repeated comment nudges stop at 3.

**Limits.** Reviewer timeouts: 2 min to launch, 2 min to first activity, 60 min maximum, 30 s from cancel to a forced kill of the process tree [code]. A cap on workers or nesting depth: [not found].

**Failure handling** [code]. Reaper every 5 s. A mass-death breaker for reviewers. Exited sessions can be resumed. PTY and chat hosts survive a daemon restart. Dirty worktrees are never force-deleted.

**Windows.** First class: ConPTY host, Job Objects, tree kill with a PID recheck [code]. Still, 94 open issues have "windows" in the title.

**License and maintenance.** Apache-2.0. A `private/ao-cloud` folder exists; I did not check its license. v0.16.2 on 2026-12-19, very active, 2,605 open issues and PRs.

**What users ran into** [issue]
- #4660: a worker stopped on a permission dialog blocked `ao send` in both directions for about 35 minutes. The orchestrator could see "blocked" but not the question.
- #5703: a worker could not message a terminal-mode orchestrator, guessed an address, and reached a reviewer session that answered as if it were the orchestrator.
- #3038: automatic "worker went idle" messages were asked to be removed. Idle does not mean done, and each one cost an orchestrator turn.

**What we should take**
1. The write guard with typed refusals, and receipts that never claim more than was seen.
2. Typed reports with batched wakes, plus one "ended without a report" note.
3. `requestId` on spawn, stored parent id, permission clamp, cascade stop.
4. Review runs keyed to a commit, with read-only reviewers and timeouts.
5. Status derived from facts, never stored.

**What to avoid**
1. Parent-only reporting. Our design needs the orchestrator to see reviewer messages too.
2. Review that only works through a hosted PR.
3. Nesting limited by prompt text only.
4. Claims that take over by default.
5. Letting agents guess addresses. Give each one fixed names such as `creator` and `orchestrator`.

---

### 2. gastownhall/gastown (Gas Town)

**What it is.** A Go CLI (`gt`) and daemon that run many agents in tmux. Its README now points to a successor, gastownhall/gascity (1,707 stars, MIT), where new work lands first. I did not inspect Gas City's code.

**Architecture.** State lives in Beads on a Dolt database. Roles: Mayor (coordinator), Polecats (workers), Crew (human workspace), Witness (monitor per repo), Refinery (merges per repo), Deacon, Boot and Dogs (watchdogs). Presets exist for Claude, Codex, Gemini, Cursor, OpenCode, Copilot and others [code].

**How agents are started** [code]. `gt sling <task> <repo>` takes a name from a pool, creates a worktree and branch, starts a tmux session and attaches a step workflow. `gt done` pushes the branch, files a merge request and ends the session. Identity, worktree and session are separate layers: `gt handoff` replaces the session and `gt prime` restores context.

**Communication** [code]
- **`gt nudge`** (short lived) has three modes:
  - `wait-idle` (default): polls the pane up to 15 s for a prompt with no "esc to interrupt" in two consecutive checks. If still busy it queues to disk and watches 60 s more.
  - `queue`: disk only.
  - `immediate`: types right away.
- **Queue** (`internal/nudge/queue.go`): ordered JSON files, claimed by an atomic rename to a unique name (the unique suffix exists because two renames to one name can both succeed on Windows), abandoned claims returned after 5 min, limit 50, lifetime 30 min normal or 2 h urgent.
- **Typing** (`internal/tmux/tmux.go`): lock per session, control characters stripped, 512-byte chunks, Enter confirmed by a change on screen with up to 3 retries, else back to the queue.
- **`gt mail`** (durable): stored messages with thread id, reply-to and priority, pending -> acknowledged, injected by the UserPromptSubmit hook.
- **`gt signal stop`**: a Stop-hook handler that blocks the stop when mail is waiting and remembers the last reason to avoid a loop. The shipped Claude hook template does **not** call it; its Stop entry only records costs. So the best delivery point is written but not connected.

**What went wrong with messages** (the most useful part of this repo)
- Expired nudges are deleted without telling anyone [code]. A full queue refuses the newest message whatever its priority [code].
- #4634: a top-priority escalation sat unseen for about 24 hours because routine reminders filled the 50 slots [issue].
- #4711: the Mayor never gets the background queue poller [issue]. Confirmed: the callers are deacon, crew, refinery, witness and the nudge command, and nothing under `internal/mayor/` mentions nudges [code].
- #4610: text was typed into a box that already held the user's draft, and both were sent as one message. An Escape during recovery deleted drafts. The sender saw success with nothing delivered [issue].
- #4607: a message arriving as a new turn cancelled the recipient's running tool call [issue].

**Hierarchy.** Workers cannot create agents: `sling.go` refuses by role [code]. So there is no builder -> reviewer nesting. The role comes from an environment variable, which an agent could change.

**Splitting work and preventing overlap** [code]. Tasks are Beads issues, grouped in convoys, with step workflows that have dependencies. A lock per task plus a status check refuses a task already taken unless `--force`. One worktree per worker. A merge slot lets one push to main at a time (10 retries). A conflict becomes a task sent back, with a bounded retry count. File ownership: [not found].

**Claim versus code: the merge queue.** `docs/design/architecture.md` calls batch-then-bisect "a core capability". The same page lists it as "Blocked by Phase 1", and `ProcessBatch` and `AssembleBatch` in `internal/refinery/batch.go` have no caller outside tests. Treat it as not in use.

**Review loop.** The worker reviews itself as a workflow step. A separate code-review workflow files tasks and exits. An optional setting requires approval on the PR. A builder <-> reviewer conversation: [not found].

**Limits** [code]. The worker cap defaults to -1 (none), and CPU, memory and session limits default to off. What does work by default: a task whose worker is respawned 3 times trips a breaker (added after "spawn storms"), redispatch is limited to 3 with a 5 min cooldown, and an emergency stop file freezes everyone except the Mayor.

**Failure handling** [code]. Agents report their own state (working, idle, exiting, stuck) in heartbeats, stale after 3 min. The Witness finds zombies, sessions stuck at start (90 s) and orphaned tasks. A hung session is flagged at 30 min. Three deaths in 30 s count as mass death.

**Windows.** The README says to use WSL for tmux workflows; native Windows is CLI only. `internal/lock/flock_windows.go` makes every lock a no-op, so protection from double dispatch does not work there [code].

**License and maintenance.** MIT. v1.2.1 is from 2026-06-06, last push 2026-12-18, 552 open issues and PRs. Expect the focus to stay on Gas City.

**What we should take**
1. Two kinds of message: durable mail and short-lived nudges.
2. Atomic-claim queue and a confirmed submit.
3. Respawn breaker counted per task, not per session.
4. Identity, worktree and session kept separate, so a worker can restart without losing its task.
5. Merge slot and an emergency stop.

**What to avoid**
1. Dropping messages silently, or refusing urgent ones because routine ones filled the queue.
2. Typing into a box that has a draft; sending Escape to "clean up".
3. Reporting success when a message was only queued.
4. AI agents as watchdogs, many invented role names, no limit by default, roles checked by environment variable.

---

### 3. gastownhall/beads (Beads)

**What it is.** A dependency-graph issue tracker for agents (`bd` CLI). It is not an orchestrator: it starts no agents and knows none; assignees are plain strings [code].

**Architecture.** Dolt, a versioned SQL database. Embedded mode is the default with a single writer; server mode allows several. There is an MCP server and setup for Claude, Codex and others. The HTTP backend is marked experimental.

**How agents are started.** They are not.

**Communication.** Comments and a message issue type with threads [claim; Gas Town's mail builds on it]. Nothing is delivered and nobody is woken [not found].

**Hierarchy.** For tasks, not agents: epics with child ids such as `.1` and `.1.1`.

**Splitting and tracking work** [code]
- `bd ready` lists tasks with no open blockers.
- `bd swarm validate` checks a plan before work starts: cycles, waves of ready tasks, and the most that can run in parallel.
- Hash-based ids avoid collisions between branches.

**Preventing overlap** [code]
- The claim (`internal/storage/issueops/claim.go`) is a compare-and-swap inside a transaction. Repeating it as the same agent is harmless. Another agent gets a typed error that names the holder.
- `bd ready --claim` picks and claims the next task in one transaction.
- The refusal text deliberately does not mention the unclaim command, because agents used it to push aside live claims.
- A claim is a lease: 5 min by default, extended by `bd heartbeat` from the owner only. `bd reclaim`, run by a supervisor on a timer, frees expired ones after a grace period (default twice the lease).
- `merge-slot` has one holder and a priority waiting list.
- File claims: [not found]. Two agents with different tasks can still edit the same file.

**Review loop.** None. Gates can hold a task until a condition is met.

**Limits and runaway protection.** None on agents.

**Failure handling.** Lease expiry plus reclaim covers dead agents, but something else has to run reclaim.

**Windows.** Supported: install script, winget folder, Windows lock file code [code]. The docs mention antivirus false positives. 47 open issues have "windows" in the title.

**License and maintenance.** MIT, v1.4.2 on 2026-12-21, very active, 1,954 open issues and PRs. The 1.4 database migration is one way.

**What we should take**
1. Atomic claim with a typed refusal that names the holder.
2. Lease with reclaim, but renewed by the host while the process is alive, not by the agent.
3. A ready set from dependencies, and a cycle and wave check before spawning.
4. Refusal messages that never teach the way around them.

**What to avoid**
1. Dolt as a dependency. SQLite is enough for this.
2. Relying on the agent to remember heartbeats.
3. Assuming task claims prevent file conflicts.

---

### 4. BloopAI/vibe-kanban (Vibe Kanban)

**What it is.** A kanban board that runs coding agents on tasks. The README says it is "sunsetting": the company announced its shutdown on 2026-04-10 and the project continues as community open source.

**Architecture** [code]. Rust server with a web UI and a Tauri crate. Executors for Claude Code, Codex, Gemini, Copilot, Amp, Cursor, OpenCode, Droid, Qwen and others. A workspace is a branch with one or more worktrees and can hold several sessions. Each agent turn is a separate "execution process", not a live terminal window.

**How agents are started** [code]. From the UI, or through MCP: `start_workspace`, `create_session`, `run_session_prompt`.

**Communication** [code]
- One way: the orchestrator sends a prompt, gets an execution id immediately, then polls `get_execution`.
- `get_execution` advertises a `final_message` field, but the code always returns `None` there.
- Child -> parent messages or a wake: [not found].
- The UI has a follow-up queue: one slot per session, in memory. A new message replaces the old one, it is dropped if the run failed or was killed, and it is lost on restart.
- The follow-up route that I read starts an execution without checking for a running one or using that queue. I did not trace every layer below it.

**Hierarchy** [code]. The MCP server has two modes, `global` and `orchestrator`. Orchestrator mode is limited to one workspace and loses some tools (listing and deleting workspaces). It refuses to run a prompt in its own session. The orchestrator is simply the first session in the workspace, which a comment calls a temporary policy. No deeper levels were found.

**Splitting work and preventing overlap.** Issues with blocking relations; a worktree per workspace [code]. Sessions in the same workspace share the worktree with no locks or claims [not found].

**Review loop** [code]. The user's inline comments go to the agent. A review route starts a review turn, refuses while another process runs in the workspace, and resumes that session's existing agent conversation, so it is not an independent reader when started on the builder's session. An automatic loop: [not found].

**Limits.** A cap on parallel runs: [not found], not searched exhaustively.

**Failure handling.** Runs have a stored status, can be stopped and retried from an earlier point, and the commit before each run is recorded [code]. Stuck-agent detection: [not found].

**Windows.** The npx launcher has windows-x64 and windows-arm64 targets, and agents start in process groups [code]. Not tested.

**License and maintenance.** Apache-2.0. v0.1.48 on 2026-12-05 fixed two injection bugs (git options through a remote URL, and AppleScript). Low activity expected; 481 open issues and PRs.

**What we should take**
1. A different MCP tool list per role, enforced by the server.
2. Start returns at once with an id.
3. The guard against prompting yourself.
4. The commit recorded before each run, so a change can be shown or undone per turn.
5. Treat all names and URLs from agents as untrusted.

**What to avoid**
1. Polling as the only way to learn a result.
2. A one-slot queue in memory that overwrites messages.
3. Fields that are always empty. An agent will act on them.
4. A reviewer that continues the builder's own conversation.

---

### 5. smtg-ai/claude-squad (Claude Squad)

**What it is.** A small terminal UI (about 7,300 lines of Go) for running several agents side by side. The person is the only orchestrator.

**Architecture** [code]. One tmux session and one git worktree per instance.

**How agents are started** [code]. A key press. The program can be any command, with named profiles.

**Communication.** None between agents [not found]. The app can send a prompt: it types the text, waits 100 ms and presses Enter, with no busy check and no confirmation [code].

**Hierarchy.** None. **Task tracking.** None.

**Preventing overlap.** Worktrees only. The README's "no conflicts" holds while agents work; conflicts at merge time are left to the user, and no merge handling was found.

**Review loop.** A diff tab for the person.

**Limits** [code]. A hard cap of 10 instances (`GlobalInstanceLimit` in `app/app.go`).

**Failure handling** [code]. Pause commits the work, removes the worktree and keeps the branch; resume recreates it. Instances whose tmux session died can be recovered.

**Risk: AutoYes** [code]. An experimental daemon presses Enter whenever a known prompt string appears on screen, without knowing what is being approved.

**Windows.** Windows binaries are built, but tmux is required, so it is not truly native.

**License and maintenance.** **AGPL-3.0: do not copy code.** v1.0.20 on 2026-08-20, last push 2026-11-13, slow.

**What we should take**
1. A plain hard cap that is always on.
2. Pause that keeps the work as a branch and frees the folder.

**What to avoid**
1. Blind Enter.
2. Sending without a busy check or confirmation.
3. Working out status by hashing screen content.

---

### 6. ruvnet/ruflo (Ruflo, formerly claude-flow)

**What it is.** An npm package that adds an MCP server, hooks, 48 plugins and agent definition files to Claude Code and Codex. It calls itself a meta-harness. It is not an app with agent windows.

**Architecture.** A very large MCP tool surface (about 40,600 lines in the tools folder), with state in JSON files under a project folder [code].

**How agents are started. Claim versus code:**
- `agent_spawn` only writes a registry record with status "registered". Its own note says real execution needs `agent_execute`, Claude Code's Task tool or `claude -p` [code].
- `agent_execute` is one Anthropic API call (1,024 output tokens by default), not a coding session [code].
- `coordination_orchestrate` returns `executor: 'none'` and says it does not execute the request [code].
- `hive-mind spawn --claude` starts **one** real `claude` process with a generated "queen" prompt. The "workers" are left to that session [code].
- The Codex package has a separate launcher that does start real headless worker processes: dependencies, 4 at a time and 5 minutes each by default, optional worktrees [code].
- "Agent teams" and worktree isolation in its swarm plugin are Claude Code's own features [code].

**Communication** [code]
- `hive-mind_broadcast` adds to a shared JSON list (last 100) and returns the number of workers as "recipients". Nobody is woken.
- Team tools (`team_send`, `team_inbox`) use file mailboxes with priorities. Two readers never get the same message twice. The agent has to look in its inbox.
- `team_on_stop` advances a pipeline and returns the next step, meant to be called from a stop hook.

**Hierarchy.** Queen and worker roles are records and prompts. `team_spawn` returns a "host spawn plan" and the host does the spawning [code].

**Splitting work and preventing overlap** [code]
- `claims_claim` is an atomic check and write under a lock file, refuses when taken, and supports handoff, accept, mark as stealable, and steal. A comment records why: before the lock, 4 of 4 racing agents "won" the same claim.
- The claim lifetime is accepted but "informational only"; nothing enforces it.
- Claims are by issue id with a self-declared name, and are not checked when files are edited.
- The Codex launcher refuses to create writing worktrees from a dirty repo.

**Consensus (raft, byzantine).** The tools keep votes and records in JSON. I did not find or verify a real distributed protocol.

**Review loop.** Reviewer prompt files exist. An enforced builder <-> reviewer loop: [not found].

**Limits** [code]. Swarm and team size caps are enforced when a member is registered (team default 8, maximum 50). A tool-loop breaker warns at 3 identical failures and blocks at 5. Its own guidance is 6 to 8 agents at most, to limit drift [claim].

**Failure handling.** The Codex launcher has timeouts and stops work whose dependency failed [code]. Health tools read the registry. Supervision of interactive sessions: [not found].

**Windows.** Installs through npx, documented as supported [claim]. 12 open issues have "windows" in the title.

**License and maintenance.** MIT, v3.88.1 on 2026-12-22, near-daily releases, 698 open issues and PRs. Star count is not a sign of verified orchestration here.

**What we should take**
1. Claim vocabulary: handoff, accept, stealable.
2. The size cap checked in the same locked step as the registration.
3. The repeated-failure breaker.
4. The guidance to stay small.

**What to avoid**
1. Tools whose names promise work that does not happen. A model will report it as done.
2. Counting recipients as if they had received something.
3. A huge tool list that fills the context.
4. Limits that are accepted but not enforced.
5. Topology and consensus ceremony.

---

### What this means for our design

**None of the six implements the full target.** AO has nesting and two-way messages, but its nested agents report only to their parent, and its reviewers depend on a PR. **No project enforces file ownership**, so "no overlapping work" is the part we have to build ourselves.

The points below are my recommendations, based on the findings above.

**1. Messages**
- One durable queue in the host: id, sender, recipient, thread, reply-to, kind, priority, state.
- Fixed addresses: `creator`, `orchestrator`, and the ids of the agents you created. The host fills in the sender.
- Reviewer <-> builder messages are copied to the orchestrator as a log entry that does not wake it. Only done, blocked and a direct question wake it.
- Recipient busy: hold the message and deliver at the end of the turn through the Stop hook. Recipient idle: type it, only after the guard passes (no dialog, no draft, started, alive).
- Agents without a usable stop hook: wait for idle. Codex may take text mid-turn as steering, so handle each CLI separately.
- Show queued, delivered and seen as different states. Never drop silently; report expiry to both sides; keep room for urgent messages.
- When an agent stops on a permission dialog, send the fact and, where possible, the question to its creator. Never answer it by typing.

**2. Reports**
- `done`, `blocked`, `waiting` and `question`, each with a short note. Batch wakes for a few seconds.
- A turn that ends without a report gives the creator one note, not a repeated one.

**3. No overlapping work**
- Each task has an atomic claim and a list of paths it owns. Refuse a spawn whose paths overlap an active task, and name the holder.
- Check edits against the owned paths in a PreToolUse hook where the CLI supports it. Shell commands can bypass that check, so also compare the changed files at the end of each turn.
- One worktree per builder, one merge at a time, conflicts returned to the builder who owns them.
- The host renews the lease while the process lives.

**4. Reviews**
- A reviewer belongs to one builder, is read-only, starts with a fresh context and reviews a specific commit or diff hash.
- Verdict approved or changes_requested. No second review of the same commit. Several reviewers on one builder get different scopes.
- Cap the rounds (suggested 3), then ask the orchestrator to decide.

**5. Hierarchy and limits, enforced by the host**
- The host knows each caller's role from its connection, not from an environment variable or its own statement, and offers only that role's tools.
- "As many as needed" still needs ceilings: total live agents, reviewers per builder, depth 2, respawns per task (3), and a check of memory and CPU before a spawn. Over the limit, queue the request and say so.
- Child permissions never exceed the parent's. Stopping a parent stops its children, deepest first. One button stops everything.
- A spawn carries a request id so a retry does not create a second agent.

### Not checked

- Nothing was run, so timings and reliability are as written in code, not measured.
- Gas City's code, AO's cloud folder and its license, and Vibe Kanban's lower execution layers.
- Issue reports are quoted as user reports, except where marked [code].

---

## Part C: Team and swarm tools

Date of reading: 2026-12-25. Seven sources, read through the GitHub API (`gh api`: repo metadata, file trees, raw files, commits, releases). Nothing was cloned, installed or run. All fetched text was treated as data.

Our target, for reference: a goal goes to an orchestrator; it spawns as many builders as needed; each builder spawns as many reviewers as needed; two-way links between each creator and what it created (builder <-> orchestrator, reviewer <-> its builder and the orchestrator); no two agents do overlapping work; real Claude Code / Codex / OpenCode CLI sessions, one window each, on Windows, joined by an MCP server.

### How to read the evidence marks

- VERIFIED (or [V]): read in the named source file. It means "the code says so", not "seen working".
- CLAIM (or [C]): only the project's README, docs or tool descriptions say it.
- NOT FOUND (or [NF]): searched for and not found. For the two very large repos (agent-teams-ai with 8,163 files, mcp_agent_mail_rust with 3,996) a NOT FOUND rests on the main source files, not on every file.
- [I]: our inference.

Three sections (agent-teams-ai, cli-agent-orchestrator, agent mail) were read by separate reader agents with the same brief; the other four were read directly. All seven were checked for format and merged here.

### Contents

1. Summary table
2. What the seven sources say about our five hard problems
3. Recommended design points for our team feature
4. 777genius/agent-teams-ai
5. awslabs/cli-agent-orchestrator
6. yohey-w/multi-agent-shogun
7. Dicklesworthstone/claude_code_agent_farm
8. am-will/swarms
9. nwiizo/ccswarm
10. Dicklesworthstone/mcp_agent_mail and mcp_agent_mail_rust

### 1. Summary table

| Source | Kind | Agents run as | Channel between agents | Agents create agents | Overlap control | Review loop bound | Windows | License |
|---|---|---|---|---|---|---|---|---|
| agent-teams-ai | Electron app + MCP server | headless processes on a custom CLI build | durable inbox files; stdin relay to lead; MCP `message_send` | No (roster fixed by user; lead told not to spawn) | task ownership under a lock; no file claims; worktrees opt-in for OpenCode only | none found | Yes (native) | AGPL-3.0 (ideas only) |
| cli-agent-orchestrator | Python server + MCP per agent | real CLIs in tmux windows | SQLite inbox, typed in when idle; `handoff` / `assign` / `send_message` / `read_inbox` | Yes, no depth limit; messaging only creator <-> child | none by default; opt-in worktree per call, no merge step | prompt text only, no bound | No (raises on win32) | Apache-2.0 |
| multi-agent-shogun | bash scripts + tmux | real CLIs in tmux panes | YAML inbox files + `inboxN` nudge + Stop hook | No (fixed 10) | prompt rule "one file, one worker" | 2 redos, then human (prompt rule) | WSL2 only | MIT |
| claude_code_agent_farm | one Python script + tmux | Claude Code in tmux panes | none (shared files only) | No | `[COMPLETED]` marks and prompt-only lock files | no review | No | MIT + rider excluding OpenAI/Anthropic |
| swarms | skills (prompts) | native subagents, or `codex exec` in tmux | none (prompt in, summary out) | one helper per worker | plan with `depends_on` and file paths | orchestrator check, no bound | prompts yes, tmux variant no | MIT per README, no LICENSE file |
| ccswarm | Rust workflow engine | `claude -p` / `codex exec` or one-turn live session in Herdr tabs | none (engine pipes stage output) | engine spawns up to `max_parts` from a model-written JSON split; depth 1 | read-only reviewers; one worktree per run; warning-only scope hook | `max_stage_visits` 3, `max_stages` | No | MIT |
| mcp_agent_mail (Python, deprecated) / mcp_agent_mail_rust | MCP mail + lease server | does not start agents | mailbox, pull only; hook reminder for busy agents | No (no hierarchy at all) | advisory file leases with TTL; guard at commit | no review | Python partial; Rust native build | MIT + rider excluding OpenAI/Anthropic |

No source implements our full target. The nearest on spawning and creator/child messaging is cli-agent-orchestrator; the nearest on server-enforced task rules and review states is agent-teams-ai; the nearest on file overlap is mcp_agent_mail_rust; the best loop bounds are in ccswarm; the best delivery-to-a-real-terminal details are in shogun and cli-agent-orchestrator.

### 2. What the seven sources say about our five hard problems

#### 2.1 Delivering a message to a real CLI session (busy, idle, waiting on a dialog)

Every project that types into terminals found the same facts independently:

- Store the message first; delivery is a separate step (agent-teams-ai, CAO, shogun, agent mail).
- Typing into a working session is unsafe: the Enter is lost (shogun), or the text is consumed mid-turn (Codex, per shogun's 300 second throttle), or it lands as the answer to a permission dialog (CAO refuses to type while `waiting_user_answer`).
- Paste and Enter are separate steps, and Enter can be dropped even when idle. The safe recovery is "press Enter once more only if the text is still in the input box; never paste twice" (CAO: up to 2 extra Enters after 8 seconds; ccswarm: one extra Enter; agent farm: 0.2 second gap).
- For Claude Code, hooks beat the screen. Shogun's Stop hook blocks the stop with the unread summary, so a busy agent gets its mail at the turn boundary with no typing at all, and then waits up to 55 seconds for late mail. Agent mail's PostToolUse hook injects a one-line reminder through `additionalContext` mid-turn (but only after Bash, at most every 120 seconds).
- Screen regexes for status are the largest maintenance cost in CAO (two provider files of about 170 KB and 190 KB) and shogun (a 45 KB test file for wake-ups). ccswarm instead reads the Claude transcript (`turn_duration` entry) plus a host idle state.
- An idle agent emits no events, so something must sweep: CAO sweeps every 30 seconds; shogun's watcher has a 30 second timeout; agent mail does nothing and idle agents never learn they have mail.
- Mark "read" only after proof of a reaction, and label retries as redelivery (agent-teams-ai). CAO marks delivered before typing to avoid double sends, and reports honest results: `delivered`, `queued`, `failed`, `uncertain`.
- Do not type into the window the human is focused on (shogun's `pane_is_active`).

#### 2.2 Keeping creator and created connected in both directions

- CAO is the model: the server stores "A waits for B" (`delegation_edges`), makes "my creator" the default receiver, and tells the creator automatically when the child goes idle without reporting, errors, or is deleted. Gaps to close: any message (even a progress note) ends the wait; a child stuck on a permission question or busy forever is never reported; a grandchild cannot message the root (so reviewer <-> orchestrator must be added on purpose); deleting a middle agent orphans its children.
- agent-teams-ai sends system events from the board (assigned, reassigned, unblocked, review requested, changes requested, all work done), so links survive an agent that forgets to report.
- Shogun: on every wake the manager scans all reports, not only the one named in the nudge.
- swarms and ccswarm have no channel during work; a blocked worker can only stop. Agent farm has none at all.
- Identity must be bound by the host, not declared by the model: agent-teams-ai takes `from` as a tool argument (spoofable), agent mail is self-asserted by default, CAO sets `CAO_TERMINAL_ID` on the window and in the MCP config env. Shogun stores the id on the pane and has the agent re-read it after every reset (it recorded a real incident of an agent taking another's identity and task).

#### 2.3 Spawning on demand without a runaway

- Only CAO lets agents spawn agents freely, and it has no depth limit and no terminal cap by default (a text hint at 10 terminals). Waiting circles are logged, not broken.
- ccswarm shows the safe shape: the model proposes a split as strict JSON; the engine validates, caps (`max_parts`, default 3), de-duplicates ids and spawns; workers cannot nest.
- CAO's "tool ceiling" passes permissions down the tree so a child can never hold more than its creator.
- agent-teams-ai's depth guard is supplied by the caller and so can be reset by the model: compute depth on the server from the real parent chain.
- Launch mechanics: serialize and stagger CLI starts (agent farm: concurrent Claude Code starts corrupted its settings; lock plus 10 second stagger with backoff). "Ready" means the agent called its briefing tool, not that the window exists (agent-teams-ai). `assign` should return at once and start the CLI in the background, because long blocking tool calls are cut off by CLI tool timeouts at about 600 seconds (CAO issue noted in code).
- CAO removes the CLI's own agent and messaging tools in team sessions so there is one tracked channel.

#### 2.4 No overlapping work

Four layers appear across the sources; no single project has all four:

1. Split time: a plan where each task has explicit dependencies, exact file paths and a validation step, reviewed before anything is spawned (swarms). Tell each builder which files are shared and with whom, and require "stop and report" before touching a path outside its brief.
2. Claim time: task ownership enforced in the server under a lock (agent-teams-ai), and file leases with pattern, exclusive or shared, reason, TTL and renewal, refused on conflict inside one transaction, with true glob intersection and case-insensitive compare on Windows (mcp_agent_mail_rust). The Python version granted conflicting "exclusive" leases anyway, which makes the lease a label.
3. Edit time: nobody enforces here. Agent mail checks only at commit; ccswarm's edit hook only warns. A PreToolUse check on edit tools is the obvious missing piece (shell writes still escape it).
4. Isolation: worktrees. CAO has opt-in worktrees with no merge step and loses uncommitted work on teardown; agent-teams-ai creates them for OpenCode members only; mcp_agent_mail_rust rejects worktrees by design; nobody has a merge queue.

Prompt-only schemes (shogun's RACE-001, agent farm's lock files and `[COMPLETED]` marks) are not atomic and not enforced.

Stale claims: tie the lease to a real task id and to the agent's process, which the host can see. Agent mail has to guess death from 30 minutes of silence because it does not own the processes.

#### 2.5 Review loops that end

- ccswarm: hard engine bounds (`max_stage_visits` default 3, `max_stages`), a one-line machine-readable verdict counted only from reviewers that finished, read-only reviewers, and gates (commands) that can veto approvals.
- agent-teams-ai: review is a state of the same task with a cycle id, so a late verdict is refused; only the assigned reviewer or the lead can decide; "LGTM" in a comment changes nothing. No round limit and no self-review check were found.
- shogun: 2 redos then the human; redo uses a fresh context and a new task id; cheap work skips the reviewer.
- CAO: "MUST continue until the reviewer approves", prompt text only, no bound.
- agent mail, agent farm: no review concept.

### 3. Recommended design points for our team feature

These follow from section 2. They are recommendations, not decisions.

1. One server-side record per agent: id, creator id, root id, role, depth, window, state. Bind the MCP connection of each window to its agent id at spawn; ignore any identity the model supplies.
2. Spawn through a tool that takes a structured request (role, task id, brief, intended paths) and is validated by the server: caps on depth (orchestrator -> builder -> reviewer = 2), children per agent, and total agents, with a real refusal and a clear error; idempotency key on spawn; return at once and start in the background; serialize and stagger launches.
3. Allowed message routes computed from the tree: child <-> creator always; reviewer <-> root explicitly allowed; everything else refused. No contact approval between teammates.
4. One durable inbox with message kinds `progress`, `question`, `result`, `review_verdict`. Only `result` (or a verdict) closes a wait. Server-sent notices to the creator when a child: finishes, goes idle without a result, is blocked on a dialog, exceeds a busy time, crashes, or is closed.
5. One delivery contract with a small adapter per CLI: prefer hooks (Stop hook block for Claude Code at the turn boundary; context injection mid-turn), type into the terminal only when the session is idle, never into a dialog or a bare shell, never into the window the human is typing in; paste then Enter; confirm the turn started; re-press Enter at most once or twice and never re-paste; mark read after proof; label redelivery; sweep for undelivered mail.
6. Overlap: tasks carry intended paths; the server refuses a task or lease that intersects another active one (true glob intersection, case-insensitive on Windows), all-or-nothing per task; leases belong to a task and die with the task or the window; a pre-edit hook checks the lease; a worktree per builder for real isolation, with a defined merge step owned by the orchestrator.
7. Review as a state of the builder's task with a cycle id; reviewers read-only; one-line structured verdict; reviewer cannot be the owner; round cap (2 or 3) enforced by the server, then escalate to the orchestrator and, after that, the user.
8. Recovery from durable state: on restart or compaction re-inject role, creator, task and open mail; clear and re-brief on low context instead of a blind restart; per-agent restart backoff; decide what happens to reviewers when their builder closes.
9. Licenses: copy no code or prompt text from agent-teams-ai (AGPL-3.0) or from the three Dicklesworthstone repos (MIT plus a rider that grants no rights to OpenAI or Anthropic and whose reach over AI-assisted reading is unclear; a point for the user to weigh). CAO (Apache-2.0), shogun and ccswarm (MIT) are permissive, but none runs on Windows natively, so they are sources of ideas too. swarms has no LICENSE file.


---

### 777genius/agent-teams-ai

Read on 2026-12-25 from `main` through the GitHub API; nothing was run. Marks: **VERIFIED** = read in the named file; **CLAIM** = README or docs only; **NOT FOUND** = searched, no evidence. Short paths: `ctl/` = `agent-teams-controller/src/internal/`, `mcp/` = `mcp-server/src/tools/`, `team/` = `src/main/services/team/`, `prov/` = `team/provisioning/TeamProvisioning`.

#### 1. What it is

- An Electron desktop app (macOS, Windows, Linux). The user picks a team (one lead plus named members, each with role, runtime and model), gives the lead a goal, and watches a kanban board, chats, logs and diffs. CLAIM (README).
- Teams of "up to 30 agents" from a prompt or template is a CLAIM (README). The template code allows 100 (`TEMPLATE_MAX_MEMBERS`, VERIFIED in `src/features/custom-team-templates/core/domain/templateLimits.ts`).
- The main difference from our target: **the roster is fixed by the user before launch.** The lead splits work among existing members; it does not size the team.

#### 2. Architecture

- **App main process:** owns processes, message delivery, watchdogs and recovery. VERIFIED (`team/`).
- **`agent-teams-controller`:** plain JS that owns the board, inbox, review and cross-team rules on disk. The MCP server is a thin wrapper around it. VERIFIED (`mcp/*.ts`, `mcp-server/src/controller.ts`).
- **MCP server `agent-teams`** (FastMCP). Tool groups, VERIFIED in `agent-teams-controller/src/mcpToolCatalog.js`:
  - task: `member_briefing`, `task_briefing`, `task_create`, `task_create_from_message`, `task_get`, `task_list`, `task_start`, `task_complete`, `task_set_status`, `task_set_owner`, `task_set_clarification`, `task_link`, `task_add_comment` and others
  - lead: `lead_briefing`
  - review: `review_request`, `review_start`, `review_approve`, `review_complete`, `review_request_changes`
  - message: `message_send`, `group_chat_*`; cross-team: `cross_team_send`, `cross_team_list_targets`, `cross_team_get_outbox`
  - work sync: `member_work_sync_status`, `member_work_sync_report`
  - also `kanban_*`, `process_*`, `team_*`, `runtime_*`
- **State is JSON files** in Claude's own layout: `~/.claude/teams/<team>/` (`config.json`, `members.meta.json`, `inboxes/<name>.json`, `kanban-state.json`, `launch-state.json`) and `~/.claude/tasks/<team>/<id>.json`. CLAIM for the full layout (`docs/team-management/README.md`, `debugging-agent-teams.md`).
- **The agent runtime is a separate binary, `claude-multimodel`** (`cliVersion` 2.777.777), pinned in `runtime.lock.json` and always used: "native Claude is a provider, not an alternate app runtime" (`team/cliFlavor.ts`). VERIFIED. So most agents are not the user's stock CLI. See section 12.

#### 3. How agents are started

- **Lead:** headless child process, no PTY. `buildDeterministicCreateSpawnArgs` (`prov/CreateTeamFlow.ts`) passes `--print --input-format stream-json --output-format stream-json --verbose --mcp-config ... --team-bootstrap-spec <file>`; stdin stays open as the message channel. VERIFIED.
- **Claude's agent-teams feature:** yes, as the base. `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` is set (`prov/EnvBuilder.ts`), but the roster comes from the app's bootstrap spec (`prov/BootstrapSpec.ts`), read by the custom runtime, not from the model deciding to spawn. VERIFIED.
- **Members added or restarted live:** the app spawns them itself as headless processes with `--agent-name`, `--team-name`, `--parent-session-id` and more (`prov/MemberLifecycle.ts`, `launchDirectProcessMemberRestart`). VERIFIED.
- **OpenCode members:** separate "lanes" on `opencode serve`, driven by a bridge (`team/opencode/`, `debugging-agent-teams.md`). Code present; the bridge was not traced end to end.
- **Process, not terminal:** process mode is the default (`team/runtimeTeammateMode.ts`, VERIFIED); tmux is a debug mode. Their reasons (`tmux-vs-process-runtime-rationale.md`): "pane exists" is not "agent is ready", and a newline can land mid-turn. With real windows, those problems are ours to solve.
- **First action:** every member must call `member_briefing { teamName, memberName }`, then stay silent. The prompt says to produce "ZERO assistant text" when there is no task. VERIFIED (`buildMemberSpawnPrompt`, `prov/PromptBuilders.ts`).

#### 4. How they communicate

Every message is first a durable inbox row. Delivery then depends on the recipient (routing in `prov/LiveInboxRelayRouting.ts`, VERIFIED):

| Recipient | Delivery |
| --- | --- |
| Lead | App reads unread rows, writes one prompt to stdin (`relayLeadInboxMessagesForTeam`, `prov/LeadInboxRelayFlow.ts`) |
| Native member (Claude, Codex) | App does nothing (`NativeMemberNoop`); the runtime polls its own inbox between turns. The polling itself is a CLAIM (`CLAUDE.md`); it lives in the external runtime |
| OpenCode member | App sends a prompt through the bridge and keeps a delivery ledger |

- **Sending tools:** native Claude members use the built-in `SendMessage`; Codex and OpenCode members use `message_send`. VERIFIED (`ctl/memberMessagingProtocol.js`). Members may message each other directly.
- **Busy lead:** no idle check before a relay. `sendMessageToRun` writes to stdin at once and the CLI has to queue it. Relays are serialized per team, at most 10 messages each (`DEFAULT_INBOX_RELAY_BATCH_SIZE`). VERIFIED.
- **Busy OpenCode member:** one active delivery at a time; a later message returns `queuedBehindMessageId` and is retried by a watchdog. VERIFIED (`OpenCodeMemberMessageDeliveryService.ts`).
- **Proof of delivery (lead):** rows are marked read only after the lead reacts. The wait is 120 s, extended by any stream activity, capped at 600 s; without proof the rows stay unread and are retried after 10 s. A retried row is marked "REDELIVERY: this exact message was already delivered to you in an earlier turn", with an instruction to check the board before repeating side effects. VERIFIED.
- **Waking an idle agent:** a new inbox row is the wake. On top, `member-work-sync` computes each member's actionable agenda with a fingerprint and sends a nudge if the member has not reported on it through `member_work_sync_report` (`still_working`, `blocked`, `caught_up`). Nudges are checked again just before sending and postponed when the member is busy. VERIFIED (`MemberWorkSyncNudge.ts`, `MemberWorkSyncNudgeRevalidator.ts`). A code comment records why: a nudge 20 s after `task_start` made a member loop on reporting instead of working.
- **Automatic notices from the board**, not from the agents' good behavior: task assigned, task reassigned away, dependency resolved, review requested, changes requested, and "Board complete" to the lead when the last open task closes (`notifyLeadWhenBoardCompleted`, `ctl/tasks.js`). VERIFIED.
- **Noise control:** the same text to the same recipient within 30 minutes is dropped when the row carries context such as a task reference, and the sender is told why (`ctl/messageDeduplication.js`). Prompts forbid acknowledgement-only messages. VERIFIED.
- **Identity is self-declared:** `from` and `actor` are tool arguments checked against the roster, not bound to the calling session (`mcp/messageTools.ts`, `ctl/taskOwnershipGuards.js`). VERIFIED. One agent can act as another by passing its name.

#### 5. Hierarchy and whether agents can create agents

- Two levels: lead and members. Teams are peers; the "organizations" tree is a grouping for the user (CLAIM, README).
- **The lead is told not to create teammates.** Roster rules: "Do NOT spawn, respawn, or restore them with the Agent tool on your own initiative" (`prov/RosterPrompt.ts`). VERIFIED. It may use ordinary subagents without `team_name`, only in "DO" mode.
- **Hard block:** `--disallowedTools TeamDelete,TodoWrite,TaskCreate,TaskUpdate,mcp__agent-teams__team_launch,mcp__agent-teams__team_stop` (`prov/MemberLifecycle.ts`). VERIFIED. `team_create` (draft only) and `team_update` are not on that list. I found no prompt that invites agents to use them and did not trace what a live `team_update` from an agent would do.
- Builders creating their own reviewers, a parent/child agent record, or a depth limit: NOT FOUND.
- **Cross-team:** `cross_team_send` goes to the other team's **lead inbox** only, with `conversationId` / `replyToConversationId` for threading (`mcp/crossTeamTools.ts`). VERIFIED.

#### 6. How work is split and tracked

- **Delegation first:** the lead must break work into tasks, assign them, confirm to the user, and not research the code itself first. An unclear request becomes one coarse investigation task whose owner refines the scope and creates the follow-ups. VERIFIED (`buildPersistentLeadContext`).
- **Splitting rule:** "Prefer splitting by independent deliverables", each with "a clear completion criterion and a single accountable owner"; `blockedBy` only for real order. VERIFIED (`buildTeamCtlOpsInstructions`).
- **States:** `pending`, `in_progress`, `completed`, `deleted` (`ctl/taskStore.js`), plus a separate review state: `none`, `review`, `needsFix`, `approved` (`reviewed` with human approval). Columns: TODO, IN PROGRESS, REVIEW, DONE, APPROVED. VERIFIED, column names from docs.
- **Open work is defined once** (`isTaskOpen`, `ctl/taskLifecycle.js`): a completed task in `review` or `needsFix` still counts as open. VERIFIED.
- **Dependencies:** start and complete are refused while a blocker is open (`assertDependenciesResolved`, `ctl/tasks.js`). VERIFIED on `main`; issue #618, which reports the opposite, is still open.
- **Results go in a task comment before `task_complete`**; the message to the lead is a 2 to 4 sentence pointer to it. VERIFIED (`ctl/taskAssignmentMessage.js`).

#### 7. How overlap / conflicting edits are prevented

- **Task ownership is enforced in code.** Only the owner can start or complete a task; a member may claim only an unassigned task and only for itself; only the owner or lead can reassign. Errors name the owner and the next step. VERIFIED (`ctl/taskOwnershipGuards.js`).
- **Atomic changes:** each change runs under a per-team file lock with dead-owner recovery (`withTeamBoardLock`, `ctl/boardLock.js`, `ctl/fileLock.js`). VERIFIED.
- **Stale work is cancelled:** the old owner is told to stop and hand over, and assignment text tells the agent to recheck `task.owner` first. VERIFIED.
- **File-level protection is weak.** File claims, file locks, overlap detection between tasks: NOT FOUND. The published "conflict policy" is advice to people: "Pause one task or make one owner responsible for integration" (`landing/product-docs/guide/git-worktree-strategy.md`).
- **Worktrees are opt-in per member.** The app creates `agent-teams/<team>/<member>-<hash>` branches in its data folder (`team/TeamMemberWorktreeManager.ts`), only for OpenCode members (`prov/PrepareCoordinator.ts`). VERIFIED. For native members `isolation: "worktree"` is passed to the external runtime; its effect was not verified, and the docs say OpenCode only.
- Merge queue or automatic merge back: NOT FOUND. The docs say not to auto-merge.

#### 8. Review loop and how it ends

All VERIFIED in `ctl/review.js`, `ctl/reviewFlow.js` and the prompts unless noted.

1. Owner calls `task_complete`, then `review_request` with a reviewer. Review is a state of the **same task**; a separate "review task" is forbidden.
2. The reviewer gets a message, calls `review_start`, and receives a `reviewRequestId` for this cycle.
3. `review_request_changes` returns the task to `pending` + `needsFix` and messages the owner, who fixes it and requests review again.
4. The end depends on the policy: `agent_approval` (default, the reviewer calls `review_approve`), `human_approval` (agents can only call `review_complete`; a person approves), or `lead_then_human` (the lead signs off in a second cycle first).

- Under the two human policies a decision with an old `reviewRequestId` is refused as stale.
- Only the assigned reviewer or the lead can decide. "LGTM" in a comment changes nothing.
- Review happens only when explicitly expected and a reviewer is known.
- **Maximum number of rounds: NOT FOUND.** Nor did I find a check in `requestReview` that the reviewer is not the owner.

#### 9. Limits and runaway protection

| Guard | Value | Source (VERIFIED) |
| --- | --- | --- |
| Members in a draft team request | 100 | `team/TeamRequestValidation.ts` |
| Cross-team messages | 10 per minute per team, 3 s per pair, chain depth 5, 5 min duplicate window | `ctl/cascadeGuard.js`, `ctl/crossTeam.js` |
| Work-sync nudges | 2 per member per hour | `MemberWorkSyncNudgeRevalidator.ts` |
| Stall alerts | 3 per stall period; for a task never picked up, owner once, lead once, then silence | `team/stallMonitor/TeamTaskStallMonitor.ts` |
| Runtime recovery | 2 attempts by default, 5 at most, backoff capped at 15 min | `team-runtime-recovery/.../RuntimeRecoveryPolicy.ts` |

- **The depth guard is weak:** `chainDepth` is an optional argument supplied by the caller and defaults to 0, and the counters live in memory. VERIFIED.
- **Budgets:** monthly team budgets can notify, block a launch or stop a team. The policy names exist in the `token-usage` code; behavior is a CLAIM (`docs/plans/team-budget-enforcement-2026-11-26.md`), which calls it best effort.
- Cap on tasks per goal, turns per interactive agent, or total messages inside a team: NOT FOUND.

#### 10. Failure handling and restart

- **Launch states** separate "process exists" from "agent is ready" (`runtime_pending_bootstrap`, `confirmed_alive`, `failed_to_start`). One failed member does not fail the team (`continueOnPartialFailure: true`), and the lead is told who is missing. VERIFIED (`prov/BootstrapSpec.ts`, `prov/TurnComplete.ts`).
- **Lead dies:** the team becomes `disconnected` and OpenCode lanes are stopped (`prov/ProcessExit.ts`). VERIFIED. Automatic relaunch in that path: NOT FOUND.
- **Relaunch starts a new lead session**, because the bootstrap spec "cannot be combined with --resume" (`prov/LaunchDeterministicSetupFlow.ts`). Continuity comes from the board and inboxes. The separate lead restart does use `--resume` (`prov/LeadRuntimeRestart.ts`). VERIFIED.
- **Provider errors and rate limits:** scheduled retry with a careful prompt: inspect task state, diff and outside actions first, "Do not blindly repeat commands". After a known reset time the app waits 30 s more, and never schedules beyond 12 h. VERIFIED (`RuntimeRecoveryPrompt.ts`, `AutoResumeService.ts`).

#### 11. Windows support

- x64 and arm64 installers; the README warns about SmartScreen, and code signing is still an open request (#707).
- **Hidden consoles:** members run through a small wrapper exe that uses `CREATE_NO_WINDOW` and a kill-on-close job object, so child shells do not flash windows and the whole tree dies together (`prov/WindowsRuntimeLauncher.ts`, `tools/opencode-console-wrapper/README.md`). Launcher VERIFIED; wrapper details from its README.
- Tree kill uses `taskkill /T /F` with a check that the PID is gone (`src/main/utils/processKill.ts`). The app keeps the original process handles because PIDs get reused (`prov/MemberLifecycle.ts`). VERIFIED.

#### 12. License and maintenance

- **AGPL-3.0: ideas only, never copy code.** Helm is MIT. Copying or adapting its source, prompts or schemas could require releasing the combined work under AGPL. Write our own code and wording from the behavior described here. (A practical reading, not legal advice.)
- **The runtime is worse for reuse.** `777genius/agent_teams_orchestrator` is publicly readable but calls itself "Private source repository" and has **no license**, so no reuse rights. Its `AGENTS.md` and `FEATURES.md` strongly suggest a modified Claude Code source tree. I read only those two files and the top-level listing. Do not use it or its binaries.
- **Maintenance:** very active. Last commit on `main` 2026-12-22, about 336 commits in 30 days but 5 in the last 7. Releases v2.19.0 (2026-11-25), v2.18.7 (2026-11-11), v2.18.6 (2026-11-05). 42 open issues, 26 open pull requests, 2,688 stars. One author has most of the commits.

#### 13. What we should take

1. **Rules in the server, not only in prompts:** owner-only transitions, claims under a lock, refused starts on open blockers, errors that say what to do next.
2. **Durable inbox first, delivery second:** mark as read only after proof the agent reacted, and label retries as redelivery.
3. **System-sent events** for assigned, reassigned, unblocked, review requested, changes requested and all work done. This keeps both directions between creator and created alive when an agent forgets to report.
4. **Review as a state of the same task**, with a cycle id so late verdicts are refused.
5. **Agenda fingerprint plus lease:** nudge only when open work has no current report, never mid-turn, with a small hourly cap, then tell the parent once and stop.
6. **Results on the task, short pointer in the message.** It keeps the orchestrator's context small.
7. **Idempotency keys** on creating a task (`idempotencyKey`, plus a 10 minute duplicate window without one; `ctl/taskCreationDeduplication.js`, VERIFIED), and in our case on spawning an agent.
8. **Ready means the agent called its briefing tool**, not that the window opened.
9. **Re-inject role, roster and board after compaction**, when the agent is next idle (`prov/IdlePromptInjection.ts`, VERIFIED).

#### 14. What to avoid

1. **Copying the fixed roster.** Our core need (spawn builders and reviewers on demand) is not solved here. We must design the parent/child record, depth and count limits, and closing of finished agents ourselves.
2. **Identity as a tool argument.** Bind each window's MCP connection to its agent id on the server; ignore names the model supplies.
3. **Limits the model can reset.** Compute depth and counts on the server from the real parent chain.
4. **An unlimited review loop.** Set a round limit (for example 3), then escalate to the orchestrator or user, and refuse self-review.
5. **Ownership without files.** Task ownership does not stop two builders editing one file. Record intended paths on each task, refuse overlaps at claim time, and offer worktrees to every agent type.
6. **A forked CLI.** It is a legal and upkeep risk. Driving the user's own CLIs is the better position, but we must then detect busy, idle and permission prompts ourselves before typing into a window.
7. **Very long prompts.** The lead and member rules run to thousands of words, much of it patching past misbehavior. Prefer server checks with short errors.
8. **Several delivery paths per runtime.** Three routes for three recipient types bring large recovery code. Use one inbox and one delivery contract, with a small adapter per CLI.

---

### awslabs/cli-agent-orchestrator

Read on 2026-12-25 at `main` (`ca6daee9`), just after v2.7.0. Tags: **VERIFIED** = read in the named source file; **CLAIM** = only in README/docs/skills; **NOT FOUND** = searched, no evidence. Nothing was run. Paths are under `src/cli_agent_orchestrator/` unless they start with `docs/`.

#### 1. What it is

- A local Python server that starts real coding CLIs in terminal sessions and gives them MCP tools to delegate to each other. Agents stay full CLI processes with their own login. CLAIM (README).
- 14 CLIs are listed, including Claude Code, Codex, Kiro and OpenCode. Kiro is the default. CLAIM (README); the default is VERIFIED (`constants.py`, `DEFAULT_PROVIDER`).
- The early "three tools" version has grown workflows, memory, task records, remote nodes and a web UI. The core useful to us is spawning, inbox and callback tracking.

#### 2. Architecture

- `cao-server` (FastAPI, `127.0.0.1:9889`) owns all state. Each agent runs its own `cao-mcp-server` process over stdio, which is a thin HTTP client of that server. VERIFIED (`constants.py`, `mcp_server/server.py`).
- State is SQLite. Key tables: `terminals`, `inbox`, `delegation_edges`, `handoff_results`, `idempotency_keys`, `spawn_edges`. VERIFIED (`clients/database.py`).
- A terminal is one tmux window with an 8-hex id, stored with provider, profile, `caller_id` (who created it), `allowed_tools` and `delegate_tools`. Children join the creator's tmux session. VERIFIED (`models/terminal.py`, `clients/database.py`, `utils/orchestration.py`).
- Identity is the `CAO_TERMINAL_ID` env var, set on the window by `clients/tmux.py`. For Claude Code it is also written into the MCP config `env`, because the CLI does not forward it. VERIFIED (`providers/claude_code.py`, `_build_claude_command`).
- Output pipeline: `tmux pipe-pane` -> named FIFO -> event bus -> `StatusMonitor` -> `terminal.{id}.status` -> `InboxService`. CLAIM for the full chain (`docs/event-driven-architecture.md`); the status and inbox ends are VERIFIED.
- An experimental `herdr` backend replaces screen reading with native `working/idle/done/blocked` events. CLAIM (`docs/herdr.md`).

#### 3. How agents are started

- An agent is a Markdown profile with YAML front matter (`name`, `role`, `mcpServers`, optional `provider`, `model`, `allowedTools`, `delegateTools`) plus a prompt body. Built-ins include `code_supervisor`, `developer`, `reviewer`. VERIFIED (`agent_store/*.md`). `handoff` and `assign` take no `provider` argument: the profile decides. VERIFIED (`mcp_server/server.py`).
- **Claude Code**: `claude --dangerously-skip-permissions` (or `--permission-mode`), plus `--session-id` or `--resume`, `--model`, `--effort`, `--append-system-prompt-file`, `--mcp-config <file> --strict-mcp-config`, and repeated `--disallowedTools`. It first unsets most `CLAUDE*` env vars to avoid the "nested session" refusal. VERIFIED (`providers/claude_code.py`).
- For any grant short of `*`, CAO also removes Claude Code's own messaging and scheduling tools (`SendMessage`, `TeamCreate`, `Workflow`, `EnterWorktree` and others), so agents cannot use a second, untracked channel. VERIFIED (`utils/tool_mapping.py`, `ALWAYS_DISALLOWED`).
- **Codex**: `codex --yolo --no-alt-screen --disable shell_snapshot`, everything else as `-c` overrides: `developer_instructions`, MCP servers, and `tool_timeout_sec=600.0` unless set. VERIFIED (`providers/codex.py`, `_build_codex_command`).
- `assign` uses deferred init: the server returns once the window and row exist, then starts the CLI and delivers the task in the background. Default CLI start limit is 60 s (`provider_init_timeout`). VERIFIED (`utils/orchestration.py`, `services/settings_service.py`).

#### 4. How they communicate

**MCP tools** (VERIFIED, `mcp_server/server.py`)

| Tool | Parameters | Returns |
|---|---|---|
| `handoff` | `agent_profile`, `message`, `timeout` (600, 1 to 3600), `model`, `use_worktree`, `target_host`, `description`, `memory`, `engine` | `HandoffResult`: `success`, `message`, `output`, `terminal_id`, and `job_id` + `pending` on a transport timeout |
| `assign` | same without `timeout`, plus `expect_callback` (true) and, with tasks on, `task_id` | at once: `success`, `terminal_id`, `message` |
| `send_message` | `message`, `receiver_id` (omit = my creator), `expect_reply` (false) | `success`, `delivery`, `error` |
| `read_inbox` | `mark_read`, `after_id` | `messages`, `more`, `marked`, `working` |
| `get_handoff_result` | `job_id`, `target_host` | `state`, `last_message` |
| `answer_user_prompt` | `terminal_id`, `answer` | success or refusal |
| `delete_terminal` | `terminal_id`, `target_host` | success |

`working_directory` appears on `handoff` and `assign` only when `CAO_ENABLE_WORKING_DIRECTORY` is on. Others: `list_siblings`, `find_profiles`, `load_skill`, `assign_elastic`, and the workflow and memory tools.

**handoff (sync).** The server creates the worker, sends the task, polls every 1 s until COMPLETED (or 3 stable IDLE reads after it was seen working), reads the last reply off the screen, stores it in `handoff_results`, then tears the worker down. VERIFIED (`services/agent_step.py`, `clients/database.py`). Codex workers get a `[CAO Handoff]` prefix saying "Do NOT use send_message to notify the supervisor unless explicitly needed". VERIFIED (`_shape_handoff_message`).

**assign (async).** The worker's task gets this suffix: `[Assigned by terminal {id}. When done, send results back to terminal {id} using send_message]`. Ordinary messages get `[Message from terminal {id}. Use send_message MCP tool for any follow-up work.]`. VERIFIED (`ASSIGN_SUFFIX_TEMPLATE`, `MESSAGE_SUFFIX_TEMPLATE`).

**Callback guarantee.** Each `assign`, and each follow-up to your own worker, opens a row in `delegation_edges` (`open`, `replied`, `auto_forwarded`, `worker_ended`). VERIFIED (`services/delegation_callback_service.py`):

- Worker goes idle without replying: the server sends its last response to the creator, headed `[CAO auto-forward] Worker X (profile Y) went idle without calling send_message.`
- It does not do this while the worker itself waits on its own children, so nested delegation works.
- Worker deleted or in ERROR: `[CAO worker ended] ...`.
- No sign of work 300 s after delivery: a notice that the message may not have been picked up.
- Weak spot: any delivered message from the worker, even a progress note or a question, closes the wait. If it then stops silently, nobody is told (tool description of `send_message`).

**Delivery to a busy or idle agent.** VERIFIED (`services/inbox_service.py`) unless marked:

1. The message is stored as PENDING, then one delivery is tried at once. The sender waits up to 45 s and gets `delivered`, `queued`, `in_progress`, `failed` or `uncertain`.
2. It is typed only when the receiver is IDLE or COMPLETED: one message per ready state, oldest first, under a per-terminal lock.
3. A busy receiver keeps it queued. The next IDLE/COMPLETED event triggers delivery. The agent may also pull with `read_inbox`.
4. An idle agent is woken simply by pasting the text and pressing Enter. There is no separate wake signal. A 30 s sweep catches messages older than 30 s, since an idle agent emits no events. OpenCode has a 5 s poller.
5. The row is marked DELIVERED **before** typing, to avoid double sends.
6. Submit check: wait 8 s for evidence of a new turn. If the text still sits in the input box, press Enter again, at most twice. If the box cannot be read, nothing is re-sent. Recovery details: CLAIM (`docs/inbox-delivery.md`).
7. A message is never typed into an open question or permission dialog for providers that set `blocks_orchestrated_input_while_waiting_user_answer` (Claude Code, Codex), because the paste would answer it. Nor into a bare shell after the CLI exited (`_refuse_if_provider_gone`).
8. `CAO_EAGER_INBOX_DELIVERY` (default off) allows typing mid-turn into Claude Code, which buffers input.

**Status detection.** States: `unknown`, `idle`, `processing`, `completed`, `waiting_user_answer`, `error`. On tmux it is regexes over the output buffer and a rendered screen. VERIFIED:

- **Claude Code** (`providers/claude_code.py`): processing = spinner glyph plus ellipsis just above the input box; idle prompt = a regex for `>` or the U+276F prompt glyph followed by a space or non-breaking space; completed = prompt plus a response marker or a "Verbed for Ns" summary; waiting = dialog footers such as `Enter to confirm ·` or `Esc to cancel · Tab to amend`. The reply is the text after the last response marker up to the prompt, a separator or the summary. No Claude Code hooks are used for status: NOT FOUND in that provider.
- **Codex** (`providers/codex.py`): processing = `(12s • esc to interrupt)` line; completed = the `Worked for 32s • 4:19 PM` footer, with version-specific rules from 0.155 on.
- **Kiro** (`providers/kiro_cli.py`): prompt and `Credits:` patterns, an error-text list, and an OSC 7501 `state=working` report from the CLI itself.
- **OpenCode** (`providers/opencode_cli.py`): processing = `esc interrupt`, idle = `ctrl+p commands`, waiting = `Permission required`.
- Ready states are sticky until new input is sent. A stuck PROCESSING is rechecked with a direct pane read after 3 s of quiet (`services/status_monitor.py`).

#### 5. Hierarchy and whether agents can create agents

- **Yes, workers can create workers.** Any terminal holding `@cao-mcp-server` may call `assign` or `handoff`. The built-in `developer` and `reviewer` roles both hold it. VERIFIED (`ROLE_TOOL_DEFAULTS`, `_tool_denied_reason`).
- **No depth limit** for normal agents: NOT FOUND in the create path. `max_depth: 1` applies only to the opt-in "ephemeral" agents. VERIFIED (`services/ephemeral_service.py`).
- **Tool ceiling.** A child's tools must fit inside its creator's stored ceiling, and its own ceiling is capped by it, so a restricted agent cannot gain rights through a stronger child. By default only `supervisor` may grant more than it holds. VERIFIED (`utils/delegation.py`, `ROLE_DELEGATE_DEFAULTS`). A `developer` can therefore create a `reviewer`, since the reviewer's tools are a subset.
- **Who may message whom:** yourself is refused; your creator, your own children, and (with the `discovery` grant) siblings are allowed; everyone else is refused. VERIFIED (`_target_binding_denial`). **So a reviewer created by a builder cannot message the orchestrator, and the orchestrator cannot message that reviewer.** Our design needs that link, so we must add it on purpose. The check runs in the MCP process; the HTTP API does not enforce it (docstring).
- The shipped prompts use a flat star instead: "All communication between agents flows through the Coding Supervisor". VERIFIED (`agent_store/code_supervisor.md`).

#### 6. How work is split and tracked

- Splitting is left to the supervisor model. Its prompt says to write task descriptions to files and pass absolute paths. VERIFIED (`code_supervisor.md`). The protocol skill says: dispatch everything first, then end the turn; never `sleep` or poll, because a busy terminal gets no messages. CLAIM (`skills/cao-supervisor-protocols/SKILL.md`).
- **Task records** (off by default, `tasks.enabled`): `task_create`, `task_get`, `task_report_status`. States `draft`, `waiting`, `ready`, `assigned`, `held`, `done`, `cancelled`, with dependencies and cycle refusal. The worker can only report `working`, `blocked`, `needs_input` or `reported_done`; only a passing frozen check makes it `done`. VERIFIED (`services/task_service.py`, `mcp_server/server.py`). Checks are just "file present and changed" or "a person accepted". VERIFIED (`services/done_checks/__init__.py`).
- **Flows** are cron-scheduled sessions from a Markdown file. **Workflows** are Python scripts or YAML steps; YAML `parallel` and `loop` are reserved, not running yet. CLAIM (`docs/flows.md`, `docs/workflows.md`).

#### 7. How overlap / conflicting edits are prevented

- **By default, nothing.** Workers share the creator's directory and branch. The module docstring names the result: "merge conflicts, overwritten files, race conditions". VERIFIED (`services/worktree_service.py`).
- **Opt-in per call:** `use_worktree=true` runs `git worktree add -b cao/<terminal_id> <repo>/.cao/worktrees/<terminal_id>` from current HEAD. Teardown force-removes the checkout, so uncommitted work is lost, then runs `git branch -d`, which keeps unmerged branches. VERIFIED (same file).
- There is no merge-back step; the docstring says so, and issue #100 is still open. Uncommitted changes in the creator's checkout are not carried over (it branches from HEAD).
- File locks, path claims, or any check that two tasks overlap: NOT FOUND. Task records store a working directory but do not compare tasks.

#### 8. Review loop and how it ends

- It exists only as prompt text in `code_supervisor.md`: supervisor sends code to the reviewer, relays feedback to the developer, and "This review cycle (steps 3-5) MUST continue until the Code Reviewer approves the code". VERIFIED.
- There is no round limit, no structured verdict, and no code that recognises approval: NOT FOUND. The reviewer prompt asks for a findings file but defines no "approved" wording. VERIFIED (`agent_store/reviewer.md`).

#### 9. Limits and runaway protection

- Total terminals: unlimited by default. `CAO_MAX_TERMINALS` / `server.max_terminals` is optional and best effort (two creates at once can both pass). VERIFIED (`services/terminal_service.py`, `services/settings_service.py`).
- At 10 terminals in a session, tool results add a hint to call `delete_terminal`. It is only text. VERIFIED (`TERMINAL_CLEANUP_NUDGE_THRESHOLD`).
- Idle children can be auto-closed (`terminal.idle_timeout`, off by default, 60 min). CLAIM (`docs/terminal-lifecycle.md`).
- Agents waiting on each other in a circle: logged as a warning, never broken. VERIFIED (`_log_cycles`).
- `assign` has no time limit. A worker that stays busy forever is never reported: no such check in `delegation_callback_service.py`.
- Limits on children per agent, message count, or token use for normal agents: NOT FOUND.

#### 10. Failure handling and restart

- **Handoff timeout or error:** the worker is left alive and named in the result. VERIFIED (`_run_step_and_build_result`). A known gap, admitted in a comment: Codex, Kimi and MiniMax cut a tool call at about 600 s, before CAO's own 780 s limit, so the supervisor never gets the `job_id` (#715, open).
- **Failed delivery:** up to 3 attempts if nothing was typed. If some text may have arrived it is never retried, and the sender gets `[CAO delivery failed]`. VERIFIED (`constants.py`, `delegation_callback_service.py`).
- **Worker stuck on a question:** the delegation service has no branch for `waiting_user_answer`, so the creator is not told through that route. VERIFIED by absence in that file. A `GET /needs-you` list exists for people. CLAIM (`CHANGELOG.md`).
- **Server restart:** agents live on in tmux. The server re-attaches to surviving windows, replays the visible screen to recover status, and repairs open waits. VERIFIED (`reattach_surviving_terminals`, `api/main.py`). A message being typed at that moment may be lost and is not re-sent. CLAIM (`docs/inbox-delivery.md`).
- **Crashed CLI or machine reboot:** no automatic relaunch of the agent: NOT FOUND. `cao terminal restore` opens a plain shell with the old output. CLAIM.
- **Deleting a middle agent:** creators waiting on it are told, but its own children are not closed and their waits end silently. VERIFIED (`_end_waits_on`, `_teardown_terminal_locked`).

#### 11. Windows support

- **None.** The package raises `ImportError("cli-agent-orchestrator does not support Windows...")` on `win32`: it needs `fcntl`, `termios` and tmux. It suggests WSL2 or a Linux container. VERIFIED (`__init__.py`, `pyproject.toml`).
- Two Windows pull requests (#206 WezTerm backend, #207 psmux) were closed without merging. VERIFIED (GitHub API).
- So we can reuse ideas, not the program.

#### 12. License and maintenance

- Apache-2.0, not archived, created 2025-07-29, about 2,040 stars, 435 forks, 224 open issues and pull requests. VERIFIED (GitHub API).
- Very active: five commits on the day of reading. Releases: v2.7.0 (2026-12-25), v2.6.0 (2026-12-07), v2.5.5 (2026-11-24). VERIFIED.

#### 13. What we should take

1. **Server-side callback tracking.** Store "A waits for B" and always tell A when B replies, stops, crashes or is deleted. Never rely on the model remembering to report.
2. **"My creator" as the default receiver**, with the id stored by the app, not typed by the model.
3. **Two ways to receive:** typed in when idle, or pulled with `read_inbox` mid-turn, with explicit `mark_read`.
4. **Honest delivery results** (`delivered`, `queued`, `failed`, `uncertain`) instead of a plain success.
5. **Typing safety rules:** one message at a time, never into a dialog or a bare shell, confirm the turn started, press Enter again only if the text is visibly still there.
6. **Tool ceiling** passed down the tree, read from stored data.
7. **Only a check, not the worker, marks a task done.**
8. **Remove the CLI's own agent messaging tools** in team sessions, so there is one channel.
9. **Fast `assign`** (return at once, start in the background), and a stored result that survives a cut tool call.
10. **Save output before closing** a finished agent.

#### 14. What to avoid

1. **Reading status from the screen when hooks exist.** The Claude Code and Codex providers are about 170 KB and 190 KB, mostly regexes that chase CLI versions. Use Claude Code hooks and structured events first, the screen only as a fallback.
2. **Shared folder by default.** Make a worktree per builder (or declared file ownership checked by the app) the default, and include a merge step, which CAO lacks.
3. **Parent and child links only.** Reviewer to orchestrator must be allowed explicitly.
4. **A review loop that lives only in a prompt.** Use a structured verdict, a round limit, and escalation to the orchestrator.
5. **No limits by default.** Set caps on depth, children per agent and total agents, with a real refusal rather than a hint.
6. **Any message ends the wait.** Separate `progress`, `question` and `final result`.
7. **Long blocking tool calls** for real work: CLI tool timeouts cut them off. Prefer async with a callback.
8. **Silent waits:** report to the creator when a child is stuck on a permission question or busy far too long, and break waiting circles.
9. **Orphaned children:** decide what happens to reviewers when their builder is closed.

---

### yohey-w/multi-agent-shogun

Evidence labels used below: VERIFIED (read in the named file), CLAIM (only the README or docs say it), NOT FOUND (looked for it, did not find it).

#### 1. What it is

A shell-script system that runs a fixed team of 10 coding-CLI sessions in tmux panes with a feudal chain of command: Lord (human) -> Shogun -> Karo (manager) -> Ashigaru 1 to 7 (workers) plus Gunshi (strategist and reviewer). MIT, about 1,400 stars, Shell. Supports Claude Code, Codex, OpenCode, Copilot, Cursor, Kimi and Antigravity through a CLI adapter (VERIFIED: `lib/cli_adapter.sh`, `instructions/cli_specific/*`, generated instruction sets per CLI in `instructions/generated/`).

#### 2. Architecture

- Two tmux sessions: `shogun` (one pane, the human talks here) and `multiagent` (pane 0 karo, panes 1 to 7 ashigaru, pane 8 gunshi). VERIFIED: `CLAUDE.md` front matter, `shutsujin_departure.sh` (`tmux new-session -d -s shogun`, `-s multiagent`, repeated `split-window`).
- All state is files in the repo: `queue/shogun_to_karo.yaml` (commands), `queue/tasks/ashigaru{N}.yaml` (one task file per worker), `queue/tasks/pending.yaml` (blocked tasks held by karo), `queue/reports/ashigaru{N}_report.yaml`, `queue/inbox/{agent}.yaml` (mailboxes), `dashboard.md` (human summary, secondary). VERIFIED: `CLAUDE.md`.
- No MCP server for coordination. Agents call a shell script to send mail. One background watcher process per agent delivers wake-ups. VERIFIED: `scripts/inbox_write.sh`, `scripts/inbox_watcher.sh`, `scripts/watcher_supervisor.sh`.
- Each pane carries tmux user options as identity: `@agent_id`, `@agent_cli`, `@model_name`, `@current_task`. Agents learn who they are with `tmux display-message -t "$TMUX_PANE" -p '#{@agent_id}'`. VERIFIED: `shutsujin_departure.sh`, `instructions/common/forbidden_actions.md`. They use `@agent_id` and not the pane index because pane indexes shift.

#### 3. How agents are started

`shutsujin_departure.sh` creates the panes, sets the pane options, then types the CLI command into each pane, for example `claude --model opus --effort max --dangerously-skip-permissions` for shogun and `claude --model sonnet ...` for karo (VERIFIED: lines around 704 to 799). The team size is fixed at start. A later `scripts/switch_cli.sh` can change the CLI or model of a pane. Nothing is spawned on demand.

#### 4. How they communicate

Two layers, deliberately separated (VERIFIED in code):

1. Persistence. `bash scripts/inbox_write.sh <target> "<message>" <type> <from>` appends `{id, from, timestamp, type, content, read: false}` to `queue/inbox/<target>.yaml`. It takes a lock (a `mkdir` lock directory plus `flock` when present, 5 second timeout, 3 attempts), rejects self-sends, writes through a temp file and `os.replace`, and trims the inbox to all unread plus the newest 30 read once it passes 50 entries.
2. Wake-up. `inbox_watcher.sh <agent> <pane> <cli>` watches the inbox file with `inotifywait` (30 second timeout as a safety net for WSL2 where inotify can miss events). When unread mail exists it types only a short nudge, `inboxN` (N = unread count), into the pane with `tmux send-keys`, text and Enter sent separately with a 0.3 second gap. The message body never travels through the terminal. The agent then reads its inbox file and flips `read: true`.

Busy versus idle (VERIFIED: `lib/agent_status.sh`, `agent_is_busy_check`): it captures the pane, looks at the last non-empty line for `esc to` (Claude Code's status bar shows "esc to interrupt" only while working), then idle prompts (`? for shortcuts`, `context left`, a bare prompt glyph), then spinner words (`Working`, `Thinking`, `Compacting conversation` and Japanese equivalents) in the bottom 5 lines. OpenCode and Cursor have their own rules. For Claude Code a second, better signal exists: an idle flag file `/tmp/shogun_idle_<agent>` that the Stop hook creates.

Delivery rules in `send_wakeup` (VERIFIED):
- If the agent is busy, no nudge is typed ("nudge during Working loses Enter"). For Claude Code the Stop hook delivers instead.
- Throttle: the same `inboxN` is not retyped within 60 seconds (300 seconds for Codex, because Codex picks up input mid-thought and can loop).
- `pane_is_active` and `session_has_client`: avoid injecting keystrokes into the pane the human is typing in.
- Escalation for unread mail that is ignored: 0 to 2 minutes normal nudge, 2 to 4 minutes Escape x2 (plus Ctrl-C for Copilot and Kimi), after 4 minutes send `/clear` (at most once per 5 minutes) so the agent restarts from its task YAML. Constants `ESCALATE_PHASE1=120`, `ESCALATE_PHASE2=240`, `ESCALATE_COOLDOWN=300`.

The Stop hook is the most reusable part (VERIFIED: `scripts/stop_hook_inbox.sh`, registered in `.claude/settings.json`). When a Claude Code agent is about to end its turn the hook:
- reads `last_assistant_message` from the hook input and, when it matches completion or error phrases, auto-notifies karo with `inbox_write` in the background;
- counts unread inbox entries; if there are any it prints `{"decision":"block","reason":"inbox has N unread ... <summaries of up to 5 messages>"}` so the agent keeps going and processes mail without any keystroke injection;
- if there are none, it touches the idle flag and then blocks in `inotifywait` on the inbox for up to 55 seconds, so mail that arrives just after the turn ends is still delivered through the hook;
- respects `stop_hook_active` to avoid an endless block loop.

Special message types are executed by the watcher, not read by the agent: `clear_command` (types `/clear`, or `/new` for Codex and OpenCode) and `model_switch` (types `/model ...`).

Rule for agents: "Agents NEVER call tmux send-keys directly" and no polling or `sleep` loops (rule F004). After dispatching, the manager stops and waits to be woken ("Dispatch-then-Stop"), and on every wake it scans all report files, not only the one named in the nudge, so a lost message cannot hide a finished task (VERIFIED: `instructions/common/task_flow.md`).

#### 5. Hierarchy and whether agents can create agents

Fixed four roles and a strict chain: shogun only writes commands and delegates; karo decomposes, assigns and accepts; ashigaru execute; gunshi does analysis and quality review. Bypassing a level is a numbered forbidden action (shogun may not command ashigaru, ashigaru may not report to shogun or the human). Agents cannot create agents: Claude Code Task subagents are forbidden for execution (karo may use them only for reading and planning). VERIFIED: `instructions/common/forbidden_actions.md`. Upward flow to the human is one-way through `dashboard.md`: karo is forbidden to write to the shogun's inbox so the human's typing is never interrupted.

#### 6. How work is split and tracked

- A command in `queue/shogun_to_karo.yaml` must have `purpose` and `acceptance_criteria`; karo may not change the criteria and may not mark it done unless all are met.
- Karo answers "five questions" (purpose, decomposition, headcount, perspective, risk) and writes one task YAML per ashigaru: `task_id`, `parent_cmd`, `bloom_level`, `description`, `target_path`, `status`, optional `blocked_by`.
- Status sets are closed lists: command `pending / in_progress / done / cancelled / paused`; task `assigned / blocked / done / failed`; `pending_blocked` in the holding file. Karo flips `pending -> in_progress` at once as an acknowledgement. Blocked tasks are never pre-assigned to a worker.
- One worker = one task until done (`max_tasks_per_ashigaru: 1`).
- Model routing by Bloom level: L1 to L3 to ashigaru, L4 to L6 to gunshi.
All VERIFIED in `instructions/karo.md`, `instructions/roles/karo_role.md`, `instructions/common/task_flow.md`. These are prompt rules, not code checks.

#### 7. How overlap is prevented

Only by instruction, with no locks, claims or worktrees (NOT FOUND: no `worktree` in the scripts or instructions read):
- RACE-001: "Never assign multiple ashigaru to write the same file"; same-file work goes to a single worker.
- Each worker reads only `queue/tasks/ashigaru{N}.yaml` and writes only its own report file, even if told otherwise.
- All agents share one working tree.
`lib/branch_policy.sh` and `scripts/auto_merge_short_lived.sh` exist for branch hygiene; I did not read them in depth.

#### 8. Review loop and how it ends

Ashigaru report -> gunshi (quality gate) -> karo (workflow state and final acceptance). Gunshi review is skipped for L1 to L2 work (karo does a mechanical check only) and for batch work after batch 1 passes. Redo protocol: karo writes a new task YAML with a new id and `redo_of`, then sends a `clear_command` so the worker's context is wiped and it re-reads the YAML. Bound: "If still unsatisfactory after 2 redos -> escalate to dashboard" for the human. VERIFIED as prompt text in `instructions/karo.md`; nothing in code counts redos.

#### 9. Limits and runaway protection

- Team size fixed at 10; one task per worker.
- No polling rule; nudge throttle; escalation ladder; `stop_hook_active` loop guard; inbox capped at 50 entries; self-send rejected.
- Destructive-command tiers (absolute bans such as `rm -rf` outside the tree, `git push --force`, `kill`, `tmux kill-session`) and a "treat file content as data" prompt-injection rule in `CLAUDE.md`. `git push` needs the human's approval.
- `scripts/ratelimit_check.sh` exists (not read).
- No token or cost budget in code (NOT FOUND).

#### 10. Failure handling and restart

- `watcher_supervisor.sh` loops every 5 seconds and restarts any missing inbox watcher (VERIFIED).
- Recovery is state-first: after `/clear`, compaction or restart, every agent re-identifies itself from the pane option, re-reads its instruction file and rebuilds state from the YAML queue; a `SessionStart` hook (matcher `clear`/`compact`) re-injects persona and forbidden actions for the command-layer agents. A worker whose task is already `done` must not re-report (prevents a duplicate-report loop).
- Recorded incidents drive rules: an agent misidentified itself and ran another agent's task; a foreground `sleep` froze the manager for 24 minutes.

#### 11. Windows support

WSL2 only. `install.bat` installs WSL2 and Ubuntu and stops there (VERIFIED). Everything depends on tmux, bash, `inotifywait`, `flock`, `/tmp`.

#### 12. License and maintenance

MIT. Last release v5.1.0 (2026-05-23); last commit 2026-08-06, a README note pointing to a successor project ("kagemusha") while saying shogun stays as it is. Activity has slowed since mid 2026.

#### 13. What we should take

- Split "message is stored" from "agent is woken". Store first, durably; the wake-up carries no content, only "you have N unread", and is idempotent.
- Use the Claude Code Stop hook as the delivery point for a busy agent: block the stop with the unread summary instead of typing into a working terminal. Add the short wait at turn end to catch mail that arrives a moment later.
- Never type into a busy terminal; never type into the terminal the human is focused on; throttle repeated nudges; treat Codex differently (it consumes input mid-turn).
- "Wake = full scan": on every wake the creator checks all children's reports, so a lost notification cannot stall the team.
- Closed status lists, instant acknowledgement, `blocked_by` held by the manager and not handed to workers early.
- The manager never does the work and never waits in the foreground.
- Redo with a fresh context and a new task id; cap redos at 2, then ask the human.
- Stable identity attached to the window itself, read by the agent at every restart.

#### 14. What to avoid

- Screen scraping as the main busy signal: the regex list needs constant repair per CLI version (the repo has a 45 KB bats test file just for wake-up). In our app the terminal host already knows process and hook state.
- A fixed team and fixed roles: the opposite of our dynamic goal.
- Overlap prevention by prose only, in one shared working tree.
- Forcing `/clear` on an agent that ignores mail for 4 minutes: it loses work in progress.
- YAML inboxes edited by the LLM itself (`read: true` via Edit) with locks made of `mkdir`: fragile; a server-side mailbox with acknowledgements is safer.
- 20 to 45 KB instruction files per role, in a persona style: heavy context cost.

---

### Dicklesworthstone/claude_code_agent_farm

#### 1. What it is

One Python script (`claude_code_agent_farm.py`, about 2,900 lines) that opens N tmux panes, starts Claude Code in each, pastes the same prompt into all of them and keeps them alive. Built for bulk, embarrassingly parallel chores: fixing a long list of type-check and lint errors, or sweeping a codebase for best-practice changes. About 940 stars. The README claims "20+ agents" (CLAIM); the code caps at 50 by default (VERIFIED: `max_agents` check in `ClaudeAgentFarm.__init__`).

#### 2. Architecture

- No server, no MCP, no messaging. A single orchestrator process owns a tmux session, a pane map, and an `AgentMonitor` that scrapes each pane (VERIFIED: classes `AgentMonitor`, `ClaudeAgentFarm`).
- Agents do not talk to each other or to the orchestrator. Coordination happens only through files in the repo that every agent is told to read and write.
- State files: `combined_typechecker_and_linter_problems.txt` (the shared work list), `.heartbeats/agentNN.heartbeat`, a monitor state JSON, an HTML report at the end.

#### 3. How agents are started

`start_agent` types `cd <project>` into the pane, waits 2 seconds, takes a launch lock, types the alias `cc` (the user's alias for `claude --dangerously-skip-permissions`), waits, checks the pane text for readiness, then pastes the prompt (VERIFIED). Details worth knowing:
- Launch lock `~/.claude/.agent_farm_launch.lock` created with `O_CREAT|O_EXCL`, stale after 30 seconds: concurrent Claude Code starts corrupted its settings file, so starts are serialized (VERIFIED: `_acquire_claude_lock`). The script also backs up and restores Claude settings.
- Stagger between launches, 10 seconds by default, doubled on a failed launch (cap 60) and halved after a success (VERIFIED: `launch_agents`).
- Prompt delivery uses `tmux load-buffer` from a temp file and `paste-buffer`, then a 0.2 second pause, then Enter as a separate `send-keys C-m`. Three attempts with backoff (VERIFIED: `tmux_send`).

#### 4. How they communicate

They do not. The only orchestrator-to-agent channel is typing: the initial prompt, `/clear` plus the prompt again when context is low, and `/exit` plus relaunch on restart. There is no agent-to-orchestrator channel except what the monitor reads from the screen. No MCP tools. Waking an idle agent means restarting it (see section 10).

Status detection by screen text (VERIFIED: `is_claude_ready`, `is_claude_working`, `detect_context_percentage`, `has_welcome_screen`, `has_settings_error`): ready markers such as `? for shortcuts` or the prompt box borders; working markers such as `esc to interrupt`, the spinner glyph followed by `Thinking`, a bullet followed by `Bash(`; context left from `Context left until auto-compact: N%`.

#### 5. Hierarchy and whether agents can create agents

Flat. One script, N identical workers. Agents cannot create agents. No roles, no reviewer.

#### 6. How work is split and tracked

Two prompt-level schemes (VERIFIED in `prompts/`):
- Bug-fix mode (`default_prompt.txt`): every agent is told to pick "random chunks of {chunk_size} lines" from the shared problems file and to mark the chosen lines by prepending `[COMPLETED]` before starting work, filtering out lines already marked. The script appends a random `instance-seed` to each agent's prompt so the "random" picks differ, and shrinks the chunk as the file empties: `max(10, total_lines // agents // 2)`, capped by the configured size (VERIFIED: `_calculate_dynamic_chunk_size`). The orchestrator regenerates the problems file by re-running the type checker and linter, and can commit and push.
- Cooperating mode (`cooperating_agents_improvement_prompt_...txt`): see next section.

#### 7. How overlap is prevented

By convention only; nothing in code enforces it.
- Bug-fix mode: the `[COMPLETED]` marker in a shared text file. This is a non-atomic read-modify-write by many agents on one file. Two agents can take the same lines, and concurrent edits to the file itself can clobber marks. The random seed lowers the collision rate; it does not remove it.
- Cooperating mode (CLAIM in the README as "lock-based coordination"; VERIFIED that it is prompt text only): agents are told to create `/coordination/` with `active_work_registry.json`, `completed_work_log.json`, `planned_work_queue.json` and `agent_locks/{agent_id}_{timestamp}.lock`. Each agent invents an id `agent_{timestamp}_{random_4_chars}`, writes a lock file listing planned files and features, treats locks older than 1 hour as stale, refreshes its lock every 30 minutes, and on finish logs the work and deletes the lock. "Never proceed if another agent has an active lock on your target files."
- No worktrees, no branches per agent enforced, no merge queue. All agents edit one working tree and commit to it.

#### 8. Review loop

None. Quality depends on the regenerated lint and type-check counts going down.

#### 9. Limits and runaway protection

- `max_agents` 50 (VERIFIED).
- `max_errors` 3 per agent before a restart; restart backoff `min(300, 10 * 2^restart_count)` seconds (VERIFIED: `monitor_loop`).
- Adaptive idle timeout: 3 x the median cycle time, clamped to 30 to 600 seconds (VERIFIED: `calculate_adaptive_timeout`).
- No token or cost budget, no cap on total restarts (NOT FOUND).

#### 10. Failure handling and restart

`needs_restart` returns one of (VERIFIED): `context` when context left is at or below the threshold (handled with `/clear` and re-injecting the prompt, not a full restart), `error` when the status is error, errors reached `max_errors`, or the heartbeat file is older than 120 seconds, and `idle` when the agent has been idle too long. Restart = `/exit`, wait for a shell prompt, relaunch, re-paste the prompt. Auto-restart is off unless `--auto-restart` is passed. Because agents hold no state except the shared files, a restarted agent just picks new random lines.

#### 11. Windows support

None natively: tmux, bash aliases, POSIX paths. The README lists Linux and macOS style prerequisites (CLAIM); WSL would be the only route.

#### 12. License and maintenance

"MIT License (with OpenAI/Anthropic Rider)" (VERIFIED: `LICENSE`). The rider grants no rights to OpenAI, Anthropic, their affiliates or anyone acting on their behalf, forbids making the software or derivatives available to them, and defines "use" broadly (including analyzing or adding to ML datasets). GitHub shows it as NOASSERTION. For us: take ideas only, copy no code or prompt text. Last code fix 2026-03; later commits are docs and formatting (last 2026-09-21). Low activity.

#### 13. What we should take

- Serialize CLI launches and stagger them; back off when a launch fails. Parallel starts of Claude Code can corrupt its config.
- Paste, pause, then Enter as separate steps, with retry: the same "Enter gets lost" problem every project here hit.
- Handle low context as its own case: clear and re-brief from durable state instead of restarting.
- Restart backoff per agent and a heartbeat age check as a hang detector.
- Claim before work, "up front so there is no risk of forgetting": the right order, even though their mechanism is weak.
- A lock record that names the files and the feature, has an owner, a timestamp and a stale age.

#### 14. What to avoid

- Claims kept in a shared file that agents edit themselves: not atomic. Claims must go through one server call that either grants or refuses.
- Prompt-only locks with a 1 hour stale age and no enforcement at edit or commit time.
- Identical prompts for all agents with randomness as the only de-duplication.
- Using a restart as the way to hand an idle agent more work.
- Status from screen text alone.
- One shared working tree for 20 or more writers.

---

### am-will/swarms

#### 1. What it is

A small set of skills (Markdown prompt files, 13 files in total) for Claude Code and Codex: a planner that writes a dependency-aware plan, and executors that run the plan with parallel subagents while the planning session stays on as orchestrator. About 260 stars. Installed with `npx skills add am-will/swarms` (CLAIM: README).

#### 2. Architecture

No server, no MCP, no code except three bash helpers for the tmux variant. Everything is the host CLI's own subagent feature plus one plan file (`<topic>-plan.md`) that is both the task list and the log. Skills (VERIFIED by reading each `SKILL.md`):
- `swarm-planner`: research, ask the user, write the plan, have a subagent review the plan.
- `parallel-task`: run the plan in dependency waves.
- `super-swarm`: ignore dependencies, keep a rolling pool busy, fix integration at the end.
- `parallel-task-tmux`: same as `parallel-task` but each worker is a `codex exec` process in its own tmux pane.
- `parallel-task-spark`, `super-swarm-spark`, `co-design`: variants (not read).

#### 3. How agents are started

- Default: the orchestrator calls the CLI's native subagent tool (Task in Claude Code; Codex needs `[features] multi_agents = true`). Subagents are in-process children, not separate terminals.
- tmux variant (VERIFIED: `scripts/tmux_spawn_worker.sh`, `tmux_run_codex_task.sh`, `tmux_reap_completed.sh`): the orchestrator writes one prompt file per task to `.swarms/tmux/<session>/prompts/<TASK_ID>.md`, then `tmux split-window` runs `codex exec --dangerously-bypass-approvals-and-sandbox --skip-git-repo-check --cd <workspace> - < prompt | tee log`. On exit the runner appends `task_id|exit_code|start|end|log` to `status.tsv`. A reaper kills the panes of finished tasks and re-tiles, so the grid grows and shrinks with the work. `task_map.tsv` maps task id to pane id.

#### 4. How they communicate

One-shot, one direction each way: the prompt goes in at spawn, a summary comes back when the subagent ends (or, in tmux mode, an exit code plus a log file). No mailbox, no mid-task messages, no way for a worker to ask its creator a question, no waking. The plan file is the shared memory: each worker updates its own task entry (status, log, files edited) after committing.

#### 5. Hierarchy and whether agents can create agents

Two levels: orchestrator and workers. One exception: each worker is told to start a `tdd_test_writer` subagent for the failing-test phase, so a worker can create one helper. No reviewer agents during execution; the orchestrator reviews.

#### 6. How work is split and tracked

The plan format is the core idea (VERIFIED: `swarm-planner/SKILL.md`). Every task has `id`, `depends_on` (explicit, `[]` for roots), `location` (file paths), `description`, `validation`, and fields filled in later: `status`, `log`, `files edited/created`. The plan also has a dependency graph and a wave table. The orchestrator launches every task whose `depends_on` are all complete, in parallel, then repeats. A task counts as complete only when there is RED to GREEN test evidence (or a written `reason_not_testable` with another concrete check), a commit, and an updated plan entry.

The worker prompt template gives each worker: the plan file, goals, its dependencies, related tasks, exact file paths, acceptance criteria, validation. The stated reason: the orchestrator already knows the codebase, so workers should not spend tokens rediscovering it (CLAIM: README).

#### 7. How overlap is prevented

- By planning: `location` per task and explicit dependencies; tasks in the same wave are meant not to touch the same files. "No conflict resolution needed because dependencies are explicit" (CLAIM: README; nothing checks it).
- Commit discipline in the worker prompt: "Stage only files for this task because other agents are working in parallel. NEVER PUSH. ONLY COMMIT."
- `super-swarm` adds a "context pack" per task: canonical file and folder paths, exact names for new files, a "Shared-touch files" list (files other running tasks also touch), and the rule "If you need to touch/create a path not listed, stop and report it first." It then accepts conflicts and has the orchestrator do a final integration pass.
- No locks, no worktrees, no merge queue. One working tree.

#### 8. Review loop and how it ends

- Plan review: one subagent pass over the plan before execution; the planner revises if the feedback is actionable. One round.
- Work review: after each wave the orchestrator inspects outputs, checks the commit exists and the plan was updated, and "retry or escalate" on failure. No separate reviewer, no round limit stated (NOT FOUND).

#### 9. Limits and runaway protection

`super-swarm` caps concurrency (the file says 15 in the intro and 12 in the scheduling policy: an inconsistency in the source). `parallel-task` has no cap beyond the wave size. No budgets, no retry cap, no depth rule (NOT FOUND).

#### 10. Failure handling and restart

Prompt-level: a failed task is retried with a corrected prompt; in tmux mode a non-zero exit or a dead pane without a status line means inspect the log and relaunch. Because the plan file records status and logs, a new orchestrator session can resume from it (inferred from the design, not stated as a feature).

#### 11. Windows support

The native-subagent skills are plain prompts and work wherever the CLI works. The tmux variant needs tmux and bash, so not Windows.

#### 12. License and maintenance

README says MIT, but the repo has no LICENSE file (GitHub reports no license), so the grant is informal. Last push 2026-04-18. Small and quiet.

#### 13. What we should take

- A plan where every task names its dependencies, its file paths and its validation, written before any builder starts. This is the cheapest overlap prevention there is: overlap is designed out at split time, and the server can then check claims against it.
- The orchestrator that planned stays the orchestrator, and hands each builder a full brief (paths, neighbours, what adjacent tasks are doing).
- Tell each builder which files are "shared-touch" and who else touches them; require "stop and report" before touching a path outside its brief. In our design that report is a message to the creator, which this project lacks.
- "Stage only your task's files, commit, never push."
- Definition of done with evidence (failing test first, then passing, or a written alternative check).
- A reviewer pass on the plan itself before spawning anything.
- Per-task prompt files and a status line appended on exit: simple, crash-proof bookkeeping for headless workers.

#### 14. What to avoid

- No two-way channel: a blocked worker can only stop and die with a summary.
- The plan Markdown file as a database edited by many workers at once: concurrent edits to one file are exactly the conflict the plan is meant to prevent.
- "Ignore the dependency map and fix it at the end" (`super-swarm`).
- Relying on native subagents when the goal is visible, steerable sessions per agent.

---

### nwiizo/ccswarm

#### 1. What it is

A Rust workflow engine (single crate, MIT, about 160 stars, very active) that runs YAML "flows" of stages over Claude Code and Codex. Its stated core is "Sangha": several independent assessments of a plan or change with a quorum, then a recorded decision. It is a pipeline runner, not a team of long-lived agents that talk to each other. The README is unusually honest about what is not shipped: "Evidence-bound acceptance, objection resolution, and checkpoint recovery are the next design, not shipped guarantees."

#### 2. Architecture

VERIFIED from `docs/ARCHITECTURE.md` and the source tree:
- `src/workflow/flow.rs` (FlowEngine, about 200 KB): loads flows, composes prompts from "facets" (persona, policy, knowledge, instruction), runs sequential, parallel, team-leader and Sangha stages, routes by rules.
- `src/session/bridge.rs` (A2ABridge): runs a stage either on a remote A2A server (`POST /message:send` when `CCSWARM_A2A_ENDPOINT` is set) or in a local provider CLI; retry with backoff; provider switch on rate limit.
- `src/session/herdr.rs`: local runs happen in background tabs of Herdr (a third-party terminal workspace app, version 0.9.5 or later required). ccswarm must itself run inside a Herdr pane (`HERDR_ENV=1`, `HERDR_WORKSPACE_ID`).
- `src/providers/`: command builders for `claude` and `codex`; Copilot fails fast on purpose.
- `src/events/`: NDJSON event log per run; `run list / view / diff / replay / cost`.
- No MCP server (NOT FOUND in the tree).

#### 3. How agents are started

Per stage, one process, in its own Herdr tab that closes when the stage ends (VERIFIED: `docs/HERDR_INTEGRATION.md`):
- Headless (default): a script file run as `/bin/sh <script>` in the tab, which calls `claude -p ...` or `codex exec ...`; stdout, stderr and exit code are read from a private run directory. Claude runs with `--dangerously-skip-permissions`, `--allowed-tools`, optional `--agent`, `--append-system-prompt`, `--max-budget-usd`, `--worktree`. Codex read-only stages use `--sandbox read-only`.
- Live (Claude only): `herdr agent start <name> --kind claude --pane <pane> -- --session-id <uuid> ...` (Herdr returns when Claude is ready for input), then `herdr agent prompt --wait --until working --until blocked` to submit the prompt. The result is read from the Claude session transcript `<config>/projects/*/<uuid>.jsonl`: the turn is complete when a `system`/`turn_duration` entry follows the latest user message and Herdr reports the agent `idle` or `done`. The output is the assistant text after the latest user message, so anything the human typed into the tab becomes part of the turn. Live stages run exactly one turn.

#### 4. How they communicate

Agents never message each other. The engine passes text: a stage can receive the previous stage's response (`pass_previous_response`), template variables, and report files. Routing between stages is by rule conditions (`success`, `error`, `fixes_needed`, `test_failure`, `needs_clarification`) and by marker lines the model must print, for example `SANGHA_DECISION=APPROVE` / `SANGHA_DECISION=REVISE` or `VERDICT: APPROVE` (VERIFIED: `workflow/sangha.rs`, `flow.rs`, `workflow/judge.rs` exists for rule judging; not read in depth).

Busy, blocked and waking (live mode, VERIFIED in the Herdr doc):
- "Claude Code can keep the pasted prompt in its input box but drop the Enter (observed with Claude Code 2.1.319). When Herdr reports a stall or timeout, ccswarm presses Enter once, never pasting the prompt again, and fails with a pointer to the tab if Claude still does not start."
- When the agent is `blocked` (a question or a permission dialog) ccswarm sends a desktop notification and waits for the human. "It never answers a dialog itself." The stage timeout still bounds the wait.
- Folder-trust and `CLAUDE.md` import prompts on first open of a repository are handled as "not ready": notify, wait, fail clearly if the user declines.

#### 5. Hierarchy and whether agents can create agents

The engine is the only parent. A `team_leader:` stage is the nearest thing to dynamic spawning (VERIFIED: `workflow/team_leader.rs`, `flow.rs::execute_team_leader`): a read-only "leader" call must return only a JSON array `[{id, title, instruction}]` of at most `max_parts` (default 3) independent parts; the engine caps the list, drops empty parts, renames duplicate ids, retries the leader once if the JSON does not parse, then runs the parts concurrently as synthesized worker stages. Workers "do not see the other parts or this conversation", and a worker stage cannot itself contain `team_leader`, `call`, `parallel`, gates or rules. So depth is fixed at one, and the model never spawns anything directly: it proposes, the engine spawns.

#### 6. How work is split and tracked

By the flow YAML (built-in flows: `default` = plan -> sangha quorum -> implement -> review -> fix; `team` = plan -> parallel frontend + backend -> supervisor review; `team-dynamic` = plan -> team_leader workers -> review; `quick`; `review-fix`; `research`). A task queue (`ccswarm queue add / drain`, `auto --watch`, GitHub issue intake) feeds whole tasks to flows one after another. Tracking is the NDJSON run log and per-stage reports.

#### 7. How overlap is prevented

Weak, and the project says so:
- Decomposition prompt asks for parts "that can run concurrently without coordinating with each other". Nothing checks file overlap between parts (NOT FOUND).
- Sangha members default to read-only ("a governance/decision phase, not concurrent editing").
- A worktree name can be set on the engine and is forwarded to Claude's `--worktree` (VERIFIED: `flow.rs` `set_worktree_name`, called from `cli/handlers/workflow.rs`). It is one name per run, so it isolates a run from the user's tree, not parallel workers from each other (my reading of `flow.rs`; the bridge was not traced). `git/shell.rs` has a `ShellWorktreeManager` (create, list, prune).
- `.claude/hooks/validate-agent-scope.sh`: a PreToolUse hook that compares the edited path with glob lists per role (`CCSWARM_AGENT_ROLE` = frontend, backend, devops, qa) and only prints a warning; it always exits 0 (VERIFIED). A scope check at edit time is the right place; this one does not block.

#### 8. Review loop and how it ends

- Sangha stage (VERIFIED: `sangha.rs`): default members planner, reviewer, qa; default quorum 2; each member gets the same subject and must end with one decision line. Only approvals from completed member runs count; a quorum larger than the member count is rejected up front; stage `gates:` (commands) run once after quorum and a failed gate rejects even a unanimous approval. Dissent is not resolved: the predicate is only "approvals >= quorum" (README states this limit).
- Review -> fix loop: `review` routes to `fix` on `fixes_needed` and to `complete` on `success`. It ends by hard bounds, see next section.

#### 9. Limits and runaway protection

The strongest part of the project (VERIFIED: `flow.rs`, `workflow/cycle.rs`):
- `max_stages` per flow (default flows use 10 to 30): total stage executions.
- `max_stage_visits` (default 3): `LoopTracker.record_visit` aborts the flow when one stage is entered more than N times, "so a stuck review -> fix loop stops" and reports the repeating transition.
- `team_leader.max_parts` default 3; no nesting.
- Per-stage `timeout`, `max_retries`, `retry_delay_ms`; `--max-budget-usd` forwarded to Claude.
- Unknown providers fail validation instead of silently falling back; a read-only Codex stage refuses to fall back to a writable Claude run.
- Auto-commit deny-list for sensitive paths; run ids validated against `[A-Za-z0-9_-]`.

#### 10. Failure handling and restart

Retry with backoff and rate-limit provider fallback in the bridge; tabs are closed on completion, failure or cancel; after Ctrl-C at most 10 seconds of cleanup. `replay` re-executes the recorded task from the start; `undo` only lists commits. Checkpoint recovery is planned, not shipped (README). A live session can be reopened by hand with `claude --resume <uuid>`.

#### 11. Windows support

No. Local runs require Herdr and submit `/bin/sh` scripts; a code search for `cfg(windows)` returns 0 results. Only the remote A2A path and non-provider commands are platform-neutral.

#### 12. License and maintenance

MIT (VERIFIED: `LICENSE`). Very active: v0.12.0 on 2026-12-19, commits on 2026-12-25. The project has been rewritten in scope several times (CHANGELOG is 34 KB; the description changed from an agent swarm to "repeatable coding workflows"), so APIs are not stable.

#### 13. What we should take

- Hard, engine-side loop bounds that the model cannot talk its way past: a visit cap per review round (default 3) and a total step cap, with the repeating transition named when it trips.
- "The model proposes a split as strict JSON, the host validates, caps and spawns": count cap, id de-duplication, empty-part filter, one re-ask on bad JSON. This is the right shape for an MCP `spawn` tool.
- Review verdicts as one machine-readable final line, counted only from reviewers that finished; reject an unreachable quorum before starting; machine checks (gates) that can veto approvals.
- Reviewers run read-only by default.
- Reading the result of an interactive session from the transcript file and deciding "turn finished" from the `turn_duration` entry plus an idle state, not from the screen.
- The dropped-Enter rule: press Enter once more, never paste the prompt twice.
- Never auto-answer a permission or trust dialog; notify the human and keep the timeout running.
- Read-only stages must never fall back to a writable provider.

#### 14. What to avoid

- No two-way channel at all: workers cannot ask, creators cannot steer except by the human typing in the tab.
- One-turn live sessions that close when done: nothing to send follow-up review findings to; each fix is a fresh agent with pasted context.
- A scope hook that only warns.
- Parallel workers in one worktree with overlap left to the decomposition prompt.
- Dependence on one specific third-party terminal host for all local execution.

---

### Dicklesworthstone/mcp_agent_mail and mcp_agent_mail_rust

Read on 2026-12-25 through `gh api`, default branch `main`. Nothing was cloned, installed or run, so "verified" means "read in code", not "seen working".

Marks: **[V]** verified in code (file named). **[C]** the project's claim (README, docs or a tool description) only. **[NF]** looked for, not found. **[I]** our inference from code we read. "Py" is the Python repo, "Rs" the Rust repo. Rust paths are under `crates/mcp-agent-mail-*`.

**Read section 12 first: the license names OpenAI and Anthropic as parties that get no rights. Take ideas only, never code or text.**

#### 1. What it is

- A mail-like coordination server for coding agents: named identities, inboxes, threads, and advisory file leases, exposed over MCP, stored in SQLite plus a Git archive. [C, both READMEs; storage V in Py `models.py`, `storage.py`]
- **Py is deprecated.** README: "Superseded by mcp_agent_mail_rust. This Python version is no longer maintained; use the Rust version for new installs." The status line says "Maintenance mode". [V, `README.md`] The GitHub repo is not archived, and it still received security and installer fixes on 2026-12-03. [V, API]
- **Rs is the live project**, with 47 tools, 25 resources, a 16-screen TUI, a web UI and an agent-first CLI (`am`, `am robot`). [C, README]

#### 2. Architecture

| | Python | Rust |
|---|---|---|
| Transport | HTTP only, FastMCP, port 8765 [C]; a stateless app plus a stateful one at `/mcp` [V, `http.py`] | stdio by default for `mcp-agent-mail`, HTTP at `/mcp/` with `serve` [C] |
| Live state | SQLite through SQLModel [V, `models.py`] | SQLite, micros timestamps, writes in `BEGIN IMMEDIATE` [V, `db/src/schema.rs`, `queries.rs`] |
| Archive | One Git repo, `projects/<slug>/...` [C] | Same idea, with a write-behind queue and a commit coalescer [C] |
| Search | SQLite FTS5 with a LIKE fallback [C; query sanitizing V in `app.py`] | "Search V3" on Tantivy, optional semantic tier [C] |

- One server serves many projects. A project is keyed by its absolute path (`human_key`) and a slug. [V, `models.py`]
- Tables that matter: `projects`, `agents`, `messages`, `message_recipients`, `file_reservations`, `agent_links`, `products`, `product_project_links`, `window_identities` (Py). Rs adds `file_reservation_releases`, `inbox_delivery_events` and `message_delivery_signal_receipts`. [V, `models.py`, `schema.rs`]
- Archive per project: `agents/<Name>/profile.json`, `agents/<Name>/inbox|outbox/YYYY/MM/*.md`, `messages/YYYY/MM/*.md` (Markdown with JSON frontmatter), `file_reservations/*.json`, `attachments/`. [C, README]

#### 3. How agents are started

**It never starts an agent.** No tool in either tool list spawns a process or session. [V, tool decorators in Py `app.py`; C, Rs README list] The Py README tells the user to "launch multiple Codex panes" and register each. The unattended feeding of panes is done by a tmux loop or a separate commercial Companion app. [C]

Registration:

- `ensure_project(human_key)` creates the project. In Py it mints a project credential, which a new agent needs to join. [V, `app.py`]
- `register_agent(project_key, program, model, name?, task_description?, attachments_policy?, registration_token?, project_token?)` returns `{id, name, program, model, task_description, inception_ts, last_active_ts, project_id, registration_token}`. Reusing a name updates the profile. [V, `app.py`]
- `macro_start_session(human_key, program, model, task_description?, agent_name?, file_reservation_paths?, file_reservation_reason?, file_reservation_ttl_seconds=3600, inbox_limit=10)` does all of it in one call and returns `{project, agent, registration_token, file_reservations, inbox}`. [V, Py]

Naming: random adjective+noun such as `GreenLake`, unique per project. Py has 62 adjectives and 69 nouns. [V, `utils.py`] Explicit ids such as `cc-0` or `worker_42` are also accepted. In the default `coerce` mode a taken or invalid name is silently replaced by a generated one. [V, `_generate_unique_agent_name`] Rs adds a 128-bit suffix after four collisions. [C]

Identity proof:

- Py: a per-agent `registration_token`, compared in constant time, or an MCP session already bound to that agent. [V, `_authenticate_agent`]
- Rs: identity is self-asserted by default. `sender_token` is optional, and a send without it is only marked `verified_sender: false`. Opt-ins are `MESSAGING_SESSION_IDENTITY` (a session may act only as its own agents), a fail-closed send profile, and an Ed25519 registration proof. [defaults V in `core/src/config.rs`; behavior C]

Surviving a restart: Py has `MCP_AGENT_MAIL_WINDOW_ID`, a UUID per terminal window that maps to a stable identity, with a 30 day TTL. [V, `models.py`, `config.py`] Rs uses identity files per tmux pane, with a liveness check of the pane. [V, `core/src/pane_identity.rs`]

#### 4. How they communicate

**Tools**

| Tool | Key parameters | Returns |
|---|---|---|
| `send_message` | `project_key, sender_name, to[], subject, body_md, cc, bcc, attachment_paths, importance, ack_required, thread_id, topic, broadcast, auto_contact_if_blocked, sender_token`; Rs adds `idempotency_key` | `{deliveries:[{project, payload}], count, verified_sender}` |
| `reply_message` | `message_id, sender_name, body_md, to?, cc?, bcc?, subject_prefix` | message payload with `thread_id`, `reply_to` |
| `fetch_inbox` | `agent_name, limit=20, urgent_only, unread_only, include_bodies, since_ts, topic`; Rs adds `ack_overdue_only`, `mark_read` | list of `{id, subject, from, created_ts, importance, ack_required, kind, read state}` |
| `mark_message_read`, `acknowledge_message` | `agent_name, message_id` | timestamps; safe to repeat |
| `fetch_topic`, `search_messages`, `summarize_thread` | project-wide reads | |
| Rs only: `fetch_inbox_events`, `get_message_delivery_receipt`, `mark_all_read`, `check_file_reservation_conflicts` | | |

[V: Py `app.py`; Rs `tools/src/messaging.rs`, `reservations.rs`]

**Mailbox model**

- One `messages` row, plus one `message_recipients` row per recipient with `kind` (to, cc, bcc), `read_ts` and `ack_ts`. State is therefore per recipient. [V, `models.py`]
- `thread_id` is free text, up to 128 characters. `reply_to` is separate and points at the exact parent message. A reply inherits importance, `ack_required` and the thread, or starts a thread named after the original id. [V]
- `importance` is low, normal, high or urgent; it only feeds filters. [V]
- `ack_required` is a request, not a gate. The overdue-ack scan is **off by default** in both. When on, it logs, and may optionally place a file reservation on the recipient's inbox path. It does not contact the agent. [V, Py `http.py`; Rs `config.rs`, `ack_ttl.rs`]
- **Different read semantics:** Py `fetch_inbox` never marks mail read. Rs marks returned mail read by default, unless `mark_read=false`. [V] A Rust agent whose output is lost after the fetch has mail marked read that it never handled. [I]
- Broadcast: Py allows it, best effort, reporting `broadcast_skipped`. Rs always rejects it with `BROADCAST_DISABLED`, "to prevent agent spam". [V] Rs offers `project:<slug>` instead, a message stored once that every agent sees. [C]

**Contact policies**

- Per agent: `open`, `auto` (default), `contacts_only`, `block_all`. [V, `models.py`]
- Under `auto`, a send passes if the two share a thread, hold overlapping reservations, exchanged mail in the last 24 h, or have an approved link. Otherwise it needs approval, **even inside one project**. [V, `app.py`, `messaging.rs`]
- Tools: `request_contact`, `respond_contact`, `list_contacts`, `set_contact_policy`, `macro_contact_handshake`. [V]
- In Py, a send that needs approval fails with `CONTACT_REQUIRED` and **the message body is not queued**. The sender must resend. [V, tool text and flow] In Rs the automatic handshake runs with auto-accept on. [V, `messaging.rs`]
- Across projects an approved link is required. Rs addresses such an agent as `Name@project`. [C]
- Product bus: `ensure_product`, `products_link`, `search_messages_product`, `fetch_inbox_product`, `summarize_thread_product` group several repos. Off unless `WORKTREES_ENABLED` is set (Rs also accepts `GIT_IDENTITY_ENABLED`). [V Py; C Rs]

**Delivery: nothing wakes an idle agent.** The server is passive; a message is a row and a file until someone reads it. What exists:

1. **Polling.** The tool text tells agents to poll after each editing step. Resources give cheap reads: `resource://inbox/{agent}`, `resource://thread/{id}`, `resource://views/urgent-unread/{agent}`, `resource://views/ack-overdue/{agent}`. [V, `app.py`]
2. **A busy agent is nudged by a hook.** `scripts/hooks/check_inbox.sh` runs as `PostToolUse` with matcher `Bash`, at most once per 120 s, counts unread mail and injects a one-line reminder through `hookSpecificOutput.additionalContext`. It never injects the message. The script's own comments say plain stdout from this hook does not reach the model, only the JSON envelope does. [V] Codex gets the same script through `.codex/hooks.json`. The older Codex `notify` handler was dropped because Codex discards its output. [V, `codex_notify.sh`, `integrate_codex_cli.sh`]
   - An agent that is only reading, editing or thinking runs no Bash and gets no nudge. [I]
   - Rs setup writes its own Claude hook that runs `am mail inbox` and prints plain output. We found no JSON envelope in `setup.rs` or the CLI source. [V] By the Py script's own note, that reminder may not reach the model. [I]
   - No inbox hook for OpenCode. [NF; the setup script only mentions MCP config]
3. **Signal files.** With `NOTIFICATIONS_ENABLED` (default **off**), a delivery writes `<signals_dir>/projects/<slug>/agents/<Name>.signal`, debounced at 100 ms and removed by `fetch_inbox`. It is meant for an outside watcher. [V, Py `storage.py`, Rs `storage/src/lib.rs`] No watcher that turns a signal into a prompt ships with either repo. [NF]
4. **Durable event feed (Rs).** `fetch_inbox_events(after, limit, position_now)` returns body-free delivery events oldest first with `next_cursor`, and errors `CURSOR_EXPIRED` or `CURSOR_AHEAD` rather than skipping silently. [V] Also a pull.

#### 5. Hierarchy and whether agents can create agents

- No hierarchy. No parent, creator, role or team field exists in either `agents` table. [V, `models.py`, `schema.rs`]
- Agents cannot create agents. `create_agent_identity` creates a name, not a process. [V]
- This is on purpose: "No ringleader agents, no single points of failure." [C, Rs README] It is the opposite of our orchestrator, builder, reviewer tree.

#### 6. How work is split and tracked

- Agent Mail has no task table and tells agents not to manage tasks in mail. [C]
- Tasks live in Beads (`br`, formerly `bd`), a separate issue tracker with dependencies. The viewer `bv` ranks what to do next. [C]
- The link is **by convention only**: one id such as `br-123` is used as the mail `thread_id`, in the subject prefix `[br-123]`, in the reservation `reason`, and in commit messages. [C]
- `reason` is a plain string. Nothing checks that the task exists or releases a lease when a task closes. [V, `models.py`] Rs has a read-only `am robot handoff` report that compares in-progress tasks with mail and leases. [C]

#### 7. How overlap and conflicting edits are prevented

**Data model** [V, `models.py`, `schema.rs`]: `id, project_id, agent_id, path_pattern, exclusive (default true), reason, created_ts, expires_ts, released_ts`. Active means not released and not expired. In Py `agent_id` may be null, so a lease can outlive its owner's row and be swept. Rs adds a `revision` and a separate release ledger. Each lease is also written as JSON in the archive, and that JSON is what the Git hook reads.

**Tools**

| Tool | Parameters | Returns |
|---|---|---|
| `file_reservation_paths` | `paths[], ttl_seconds=3600, exclusive=true, reason`; Rs adds `idempotency_key` | `{granted:[{id, path_pattern, exclusive, reason, expires_ts}], conflicts:[{path, holders:[{agent, path_pattern, exclusive, expires_ts}]}]}`; Py adds `warnings` and `reused` |
| `renew_file_reservations` | `extend_seconds=1800, paths?, file_reservation_ids?` | `{renewed, file_reservations:[{id, path_pattern, old_expires_ts, new_expires_ts}]}` |
| `release_file_reservations` | `paths?, file_reservation_ids?`; neither means all of mine | `{released, released_at}`; Rs adds `released_ids` |
| `force_release_file_reservation` | `file_reservation_id, notify_previous=true, note` | release summary with the evidence |
| `check_file_reservation_conflicts` (Rs) | `paths[]` (1 to 200) | read-only `{conflict_free, conflicts, own_active, clear_paths, ...}` |
| `macro_file_reservation_cycle` | as reserve, plus `auto_release` | |

**On conflict, the two versions differ. This is the most important finding.**

- **Py grants anyway.** The code records the conflict, then still creates the lease and returns the path in both lists. [V, `file_reservation_paths`] Two agents can hold the same path exclusively, and the guard hook would then block **both** from committing. [I]
- **Rs refuses the conflicting paths** and grants only the rest, so a call can be partly granted. [V, `reservations.rs`] The conflict check is repeated inside the `BEGIN IMMEDIATE` transaction, so two simultaneous requests cannot both win. [V, `queries.rs`]
- Neither version queues or waits. The loser must retry. [V]

**Shared and exclusive:** shared with shared never conflicts; any pair with an exclusive one does. An agent never conflicts with itself. [V, both]

**Matching**

- Py cross-matches: is pattern A, read as a file name, matched by B, or the reverse, using gitignore rules. [V, `_patterns_overlap`] This misses real overlaps: `src/a*` and `src/*.py` both cover `src/api.py`, yet neither matches the other's text. [I]
- Rs computes a true intersection: it splits on `/`, treats `**` as any depth, and compares `*` and `?` per segment. Unclear cases (character classes, braces) count as conflicts. A plain directory covers everything below it. On Windows and macOS, comparison ignores case, and backslashes are normalized. [V, `core/src/pattern_overlap.rs`]
- Too-broad patterns (`*`, `**`, `**/*`): Py only warns, Rs rejects with `SUSPICIOUS_PATTERN`. Rs also rejects `..` and paths outside the project. [V]
- Both tool descriptions still say matching is `fnmatchcase` both ways, which matches neither implementation. [V]

**TTL:** default 3600 s. Py only warns below 60 s although its text says 60 is enforced; Rs clamps to between 60 s and one year. Renewal adds at least 60 s to the later of now or the current expiry. [V] Reserving a path you already hold extends that lease. [V]

**Expiry and stale detection**

- A background sweep every 60 s releases expired leases, then stale ones. Py also sweeps on each reserve and renew call. [V, `http.py`, `app.py`, `cleanup.rs`]
- Stale means **all** of: holder inactive for 1800 s, and no mail activity, no file change and no commit on the matching paths within 900 s. [V, both]
- `force_release_file_reservation` applies the same test and answers `RESERVATION_ACTIVE` if any signal is recent. It mails the previous holder with the evidence. [V]
- Rs is more careful: unknown evidence means refuse, and the holder's activity is checked again in the write transaction, so a renewal during the scan wins. An agent can be marked `reaper_exempt`. [V]
- Weakness: "holder active" means it called an Agent Mail tool. A builder that codes quietly for 30 minutes looks dead except through file or Git changes. Those signals do not say **who** made the change, so another agent editing the path keeps a dead agent's lease alive. [I]

**The guard hook**

- Installed by `install_precommit_guard(project_key, code_repo_path)`, or `guard install <project> <repo> --prepush` for pre-push too. [V tool name; C CLI]
- It writes a small Python chain-runner as `.git/hooks/pre-commit`, puts its check in `hooks.d/pre-commit/50-agent-mail.py`, and keeps an existing hook as `pre-commit.orig`, run last. It honors `core.hooksPath`. Rs refuses a machine-wide hooks path unless told otherwise. [V, `guard.py`, `guard/src/lib.rs`]
- It compares staged paths, both sides of a rename included, with other agents' active **exclusive** leases. Shared leases are ignored. The pre-push hook checks the commits being pushed. [V, `guard.py`]
- Environment:

| Variable | Effect |
|---|---|
| `AGENT_NAME` | Who is committing. Py: missing means always blocked. Rs: tries the tmux pane identity, and blocks only if leases are active |
| `AGENT_MAIL_GUARD_MODE` | `block` (default) or `warn` |
| `AGENT_MAIL_BYPASS=1` | Skip; `git commit --no-verify` also works |
| `WORKTREES_ENABLED` | **Py: the hook does nothing unless this or `GIT_IDENTITY_ENABLED` is set** |
| `FILE_RESERVATIONS_ENFORCEMENT_ENABLED` | Rs switch, on by default |

[V]

- **Nothing stops the edit itself.** The Claude hook on `Edit` only lists leases that expire soon. Conflicts surface at commit time, when the shared working tree may already be damaged. [V, `integrate_claude_code.sh`, `setup.rs`]
- Server-side enforcement covers only the mail archive's own paths, not code. [V, `_deliver_message`]
- The Rs README rejects Git worktrees by design and keeps every agent in one checkout. [C]

**Build slots:** `acquire_build_slot`, `renew_build_slot`, `release_build_slot` are named leases for heavy work. Py grants a conflicting slot anyway. [V]

#### 8. Review loop and how it ends

None. No review state, verdict, round counter or "done" signal in either tool set. [NF] Reviews would be ordinary mail in a thread, and an ack means "received", not "approved". The README mentions a "reviewer sweep" only as a Companion app preset. [C]

#### 9. Limits and runaway protection

- Rs message limits: subject 1 KiB, body 1 MiB, attachment 10 MiB, total 20 MiB; 0 turns a check off. Reserve calls take at most 200 paths. [V, `config.rs`, `reservations.rs`]
- Py: subject cut at 200 characters with a warning. No body limit found. [V; NF]
- HTTP rate limits exist (60 tool calls and 120 resource reads a minute) but are **off by default** in both. Quotas are also off. [V]
- No cap on agents, message rounds, thread length or reply loops. [NF] The only brakes are the ban on broadcast (Rs), contact policy, and advice in tool text.

#### 10. Failure handling and restart

- **Agent dies:** its mail stays, its leases expire or are swept, and Py retires agents idle for 24 h. A new session continues by reusing the name with its token. [V, `config.py`, `app.py`]
- **Server dies:** SQLite is the live state, and Rs can rebuild it from the Git archive with `am doctor reconstruct`. [C]
- **Half-done writes:** Py deletes the new row if the archive write fails. [V] Rs reports failure if a lease's hook-visible file cannot be published, and repairs drift on the next reserve. [V]
- **Lost responses:** Rs has idempotency keys for sending, reserving and acknowledging, kept for 24 h. A replay returns the original grant without taking the paths again. [V]
- **Deadlock:** Rs ATC finds cycles of agents waiting on each other's leases, but only sends advice, and in the default mode not even that. [V, `atc_engine.rs`; mode C]
- The amount of recovery code is a warning in itself: `pool.rs`, `reconstruct.rs` and `storage/src/lib.rs` are about 2.2 MB, 0.8 MB and 2 MB. Keeping two stores in step is the expensive part. [V sizes; I conclusion]

#### 11. Windows support

- **Py:** partial. Windows branches exist for file locks and for the hook runner (`.cmd` and `.ps1` shims, shebang dispatch). [V, `storage.py`, `guard.py`] The installers and inbox hooks are bash, using `/tmp`, `curl` and `python3`. [V] No native Windows install steps found. [NF]
- **Rs:** native x86_64 zip in each recent release, `install.ps1`, and a Windows job in CI that builds and runs a CLI command matrix. [V, releases API, `ci.yml`] Gaps:
  - Its guard is still a Python script, so Python must be on `PATH`. [V]
  - Pane identity depends on tmux, so on Windows `AGENT_NAME` must be set. [I]

#### 12. License and maintenance

**License: "MIT License (with OpenAI/Anthropic Rider)", identical in both repos.** [V, both `LICENSE` files compared]

- "Restricted Parties" are OpenAI, L.L.C., Anthropic, PBC, their affiliates, and anyone acting "directly or indirectly on behalf of, for the benefit of, or under the direction of" them, contractors and service providers included.
- Key sentence: "no rights are granted to any Restricted Party."
- Recipients also may not "provide, disclose, distribute, sublicense, sell, lease, lend, host, make available, or otherwise permit access to the Software or any derivative work" to or for a Restricted Party.
- "Use" is defined to include analyzing, indexing, and putting the software into a dataset or a pipeline for "machine learning or other automated systems".
- The rider must travel unmodified with every copy and derivative. A breach ends the license at once, and the winner of a dispute recovers legal fees.

What it means for us [I, not legal advice]:

- It is not plain MIT and not an open source license in the usual sense, because it excludes named parties. Copying, porting, vendoring or bundling any of it would bring the rider into an app that is itself plain MIT. **Do not.**
- Ordinary users are not named, and the project ships its own Claude Code and Codex integrations. Whether showing its source to a Claude or OpenAI model counts as "permitting access" is unclear. This section was itself written by a Claude model that read the source, at the user's request. If that matters, ask a lawyer.
- Ideas such as leases with a TTL are general. This section describes them in our own words; build from the description, not from their files.

**Maintenance** [V, API]: Py has about 2,260 stars, last release v0.3.5 (2026-11-22), last commit 2026-12-03. Rs has about 350 stars and 23 open issues or PRs, last release v0.3.41 (2026-11-21), and commits on 2026-12-25. Rs is very active but very large, and its README describes features newer than the last release.

#### 13. What we should take

1. **Leases, not locks:** pattern, exclusive or shared, reason, expiry, renewal. Crashed agents must never block a team.
2. **The Rust conflict rule:** refuse the conflicting paths, name the holder and expiry, and check inside one transaction. Decide whether partial grants are wanted; for a builder's task, all or nothing is probably clearer.
3. **True pattern intersection**, ignoring case on Windows, with unclear cases treated as conflicts. Reject whole-project patterns.
4. **A real task id on the lease**, not free text, so closing a task or its window releases its leases.
5. **Per-recipient read and ack state**, a thread per task, and `reply_to` for the exact question answered.
6. **Separate states** for stored, shown to the agent, and acknowledged, like the Rs delivery receipt.
7. **A durable cursor and idempotency keys**, so a restart or a repeated tool call neither loses nor doubles a message.
8. **Stable identity per window**, issued by the app at spawn. We own the window, so no agent needs to register, choose a name or carry a token in its transcript.
9. **Hook nudges through `additionalContext`** for busy agents, on every tool, not only Bash.

Our advantage is the part they lack: the app owns the terminals. It knows when an agent is idle and can deliver the message as its next prompt, and it knows a process has exited without guessing from 30 minutes of silence.

#### 14. What to avoid

- **Relying on polling.** An idle agent here never learns it has mail. For creator and child links, delivery must be the app's job.
- **Granting on conflict** (Py). It turns "exclusive" into a label.
- **Enforcing only at commit.** Check before the edit (a `PreToolUse` hook on every editing tool), and keep the commit check as a backstop. Shell commands that write files escape an edit hook, so separate worktrees may still be needed for real isolation.
- **A guard that is silently off** (Py without `WORKTREES_ENABLED`), or one that depends on an environment variable the agent's shell may lack.
- **Contact approval between teammates.** A creator and its child should always be able to talk. Rejecting a message without queuing it loses it if the sender forgets.
- **Two sources of truth.** SQLite plus a Git archive needs huge repair code. One local store and an export are enough.
- **No end condition.** Nothing here stops two agents replying forever. We need our own round limits, agent caps and explicit review verdicts.

---

## Part D: Frameworks and protocols

Research date: 2026-12-25. Goal: ideas and protocols for a dynamic team (orchestrator -> builders -> reviewers) of real CLI agent sessions connected by an MCP server.

How to read the evidence labels:

- **Verified**: I read it in the source code, the spec, or the GitHub API on the research date. Nothing was installed or run, so "verified" means "the code says so", not "I saw it work".
- **Documented**: the project's own docs or README say so. I did not check the code.
- **Inference**: my conclusion.

### 0. Summary across all sources

| Question | Best source | What it does |
|---|---|---|
| Tree of real CLI sessions | Vigil | Tools scoped by role; a report tool; a watchdog when a turn ends without a report |
| Limits on a growing tree | fractal | Width, depth and descendant caps, checked against every ancestor under a lock |
| Task states and "I have a question" | A2A | `input-required` as an interrupted state; finished tasks never reopen |
| Stall detection and replanning | Magentic-One | Progress ledger, a stall counter that decays, a replan that starts from the root cause |
| Two-way channel, silence, audit | AG2 Network | Hub-owned log, reply deadlines, inbox caps, delegation depth |
| Delivery into a busy terminal | Vigil, Runner, hcom | Push to idle agents, hold while the user types, confirm from the transcript |
| Parent keeps control | OpenAI Agents SDK | "Agent as tool" versus "handoff" |

Three findings matter most for the design:

1. **None of the seven framework or protocol sources stops two agents from doing overlapping work.** They rely on prompts, or on the plan being good. The nearest mechanisms are in the awesome-list tools: fractal's `scope` (restricts commits to subdirectories) with a worktree per node, and hcom's collision events. Overlap prevention is ours to build.
2. **Nested teams are usually an afterthought.** crewAI's hierarchy is effectively two levels. AG2 dynamic agents cannot spawn. AutoGen nests a team only by hiding it behind one agent. Only Vigil and fractal are built as real trees.
3. **A handoff is the wrong primitive for us.** It transfers control and does not return it by itself. The requirement "keep two-way contact between creator and created" needs delegation with a persistent channel.

---

### 1. FoundationAgents/MetaGPT

**What it is.** A Python framework that simulates a software company: Product Manager, Architect, Project Manager, Engineer and so on, passing documents. The newer "MGX" path adds a Team Leader that routes all work.

#### Mechanisms (verified in code unless noted)

- **Message pool with subscriptions** (`schema.py`, `base_env.py`, `role.py`). `Message` carries `id`, `content`, `instruct_content` (structured), `cause_by` (the action that produced it), `sent_from`, `send_to` (default: everyone). A role reacts when `cause_by` is something it watches, or when its name is in `send_to`.
- **Hub and spoke through the leader** (`mgx_env.py`). Every regular message has the Team Leader added to its recipients. The leader's own output goes to "no one" unless it calls `publish_team_message(content, send_to)`. After publishing, the leader pauses until a reply arrives.
- **User bypass.** The user can talk directly to one role. If that role is idle, its answer goes to the user and the leader is not involved. A comment in the code says a version that also informed the leader was disabled because the leader did not understand those messages well.
- **Task plan as a dependency graph** (`Plan`, `Task`). A task has `task_id`, `dependent_task_ids`, `instruction`, `assignee`, `result`, `is_success`, `is_finished`. Plan tools: append, reset, replace, finish current. Resetting or replacing a task also resets everything that depends on it.
- **Leader prompt rules** (`prompts/di/team_leader.py`):
  - do not give consecutive tasks to the same member; give one aggregated task and let the member split it;
  - include every path, link and constraint, "because you are their sole info source";
  - if a member finished a task, do not ask them to repeat it;
  - size the request (XS to XL) and skip the full process for small work.
- **Limits.** `Team.run` defaults to `n_round=3`, stops early when all roles are idle, and raises an error when the budget is used up. A `RoleZero` agent has `max_react_loop=50`, then asks the human whether to continue. The Team Leader has 3.

#### Hierarchy

One leader and flat members. Roles are added by code. I found no way for a member to create members at run time in the files I read.

#### License and maintenance

MIT. Last push 2026-01-21, last release v0.8.1 on 2024-04-22. About 11 months without a push: treat as dormant.

#### What we should take

- The dependency graph with **reset of downstream tasks** when an upstream task changes. A builder whose input changed must be told.
- The aggregated-task rule: one builder gets one coherent area, not a drip of small tasks. This also lowers overlap.
- "You are their sole info source" as a rule in the spawn brief.
- Sizing before spawning, so a small goal gets one builder and no ceremony.
- `cause_by` on messages: knowing why a message exists makes routing and display easier.

#### What to avoid

- **One current task.** `Plan` has a single `current_task_id`, so it is a queue, not a parallel plan.
- **Broadcast by default.** With public chat on, messages go to everyone. For CLI sessions that fills every context window.
- **Every message through the top.** In a three-level tree the orchestrator would become the bottleneck. Route to the direct parent instead.
- **Unchecked cycles.** A `FIXME` in `reset_task` says a cyclic plan recurses forever. Validate the graph when a task is added.
- Hard-coded roles and tech stack in the leader prompt.

---

### 2. crewAIInc/crewAI

**What it is.** A Python framework of crews (agents plus tasks) with a sequential or hierarchical process, and a separate event-driven "Flows" layer.

#### Mechanisms

- **Two collaboration tools** (verified). `Delegate work to coworker(task, context, coworker)` and `Ask question to coworker(question, context, coworker)`. The tool text says the coworkers "know nothing about the task, so share absolutely everything you know, don't reference things but instead explain them".
- **Delegation is a blocking call** (verified, `base_agent_tools.py`). The tool finds the coworker by role name, builds a new `Task`, runs it, and returns the result as a string. There is no task id, no progress and no later follow-up on the same work.
- **Name matching is forgiving** (verified). Names are normalized. If nothing matches, the error lists the valid coworkers, so the model can correct itself.
- **Hierarchical process** (verified, `crew.py`). A manager agent runs every task and gets the delegation tools. If a task already has an agent, the manager can delegate only to that agent. A custom manager that has its own tools is refused with an error.
- **Nesting.** The coworker's task is run without passing delegation tools, so a delegated worker does not get them from the crew. **Inference from the code:** crew hierarchy is two levels in practice, unless the user builds nesting through Flows or custom tools.
- **Limits** (documented). `allow_delegation` is off by default, `max_iter` 20, `max_retry_limit` 2, optional `max_execution_time` and `max_rpm`.
- **Guardrails** (documented). A function or a plain-language check validates a task's output, with 3 retries by default before failure. This is the closest thing to a review gate.
- **A2A client** (documented). Remote agents can be delegated to with `max_turns` 10 and `trust_remote_completion_status` off by default.

#### Reliability notes

- Issue #4783 (closed 2026-03-09) reported that managers did the work themselves and never delegated. Issue #8368 (closed 2026-10-21) reported a manager delegating to itself on a second run. Both are user reports; I did not reproduce them.

#### License and maintenance

MIT. Very active: v1.15.54 on 2026-12-19, commits on 2026-12-24. About 1,790 open issues and pull requests.

#### What we should take

- **Separate "delegate" from "ask".** Different intent, different UI, different deadlines.
- **Helpful errors.** An unknown agent name returns the valid list.
- **The manager has no work tools.** It is the simplest way to stop an orchestrator from coding. For real CLIs that means a restricted permission mode or a hook, not only a prompt.
- **Do not trust "done" from another agent.** The default of not trusting remote completion is right. Require evidence.
- A bounded review loop: a fixed number of rounds, then escalate.

#### What to avoid

- Blocking delegation. A CLI builder can work for an hour; an MCP call must return an id at once.
- Addressing by role name. Two builders can share a role. Use stable ids plus a display name.
- One-shot delegation with no channel. It breaks our two-way requirement.

---

### 3. openai/openai-agents-python

**What it is.** The official OpenAI Agents SDK: a small set of primitives (agents, tools, handoffs, guardrails, sessions, tracing). It is the successor of Swarm.

#### Mechanisms

- **Two patterns, clearly separated** (documented, `multi_agent.md`):
  - *Agents as tools*: the manager keeps control and calls specialists for bounded subtasks.
  - *Handoffs*: the specialist takes over the conversation and stays active.
  - The docs state that a handoff does not return control automatically. A return handoff must be registered, and the model decides whether to use it.
- **Handoff as a tool call** (documented). Named `transfer_to_<agent>`. It can carry small structured metadata such as `reason` and `priority`. An `input_filter` decides what history the receiver sees. By default the receiver sees the whole history.
- **Nested runs** (documented). `Agent.as_tool()` starts a nested run that does not inherit the parent's conversation. It supports structured input, `max_turns`, streaming to the parent, and an output extractor that decides what the parent receives.
- **Approvals bubble up** (documented). An approval needed inside a nested agent appears on the outermost run. "Always approve" decisions for function tools are scoped to the agent that asked. The docs warn that shell and patch approvals match by tool type and name, so they can carry over to another agent.
- **Input to a running agent** (documented). `RunInputQueue` has two verbs: `add_input()` waits for the next model call, `steer()` interrupts if it is safe and otherwise queues. Steering never stops a tool that has started. The queue holds at most 64 messages and 64 KiB. Nested agents do not inherit the queue.
- **Limits.** `max_turns` defaults to 10 (verified, `DEFAULT_MAX_TURNS`). There is an optional cap on concurrent function tools. I found no built-in depth limit for nested agents, but I did not search the whole code base.

#### License and maintenance

MIT. Very active: v0.30.0 on 2026-12-24, commits on the research date.

#### What we should take

- **Agents as tools is our model**, with one change: the call returns immediately and the channel stays open.
- **Two message strengths**: "add" (deliver when the current turn ends) and "steer" (interrupt when safe). A creator needs both.
- **Approvals bubble to the user with the origin named** ("builder 2 > reviewer 1 wants to run ..."). Never let an "always allow" leak between agents.
- A hard inbox limit by count and size, with an error to the sender.
- An output extractor: the child's report to the parent is a defined, short shape, not a transcript.

#### What to avoid

- Handoffs for the builder and reviewer relationship. The creator loses contact.
- Passing full history to a child. It is expensive in context and leaks unrelated content.
- Steering that stops at the first level. In our tree a message to a grandchild must be possible, through its parent or directly from the user.

---

### 4. a2aproject/A2A (Agent2Agent protocol)

**What it is.** An open protocol for agents that do not share code or memory. Three bindings: JSON-RPC, gRPC and HTTP+JSON. Its docs place MCP as "vertical" (agent to tools) and A2A as "horizontal" (agent to agent).

#### Mechanisms (verified in `a2a.proto` and `specification.md`)

- **Objects**
  - `Task`: `id`, `context_id`, `status`, `artifacts`, `history`, `metadata`.
  - `Message`: `message_id`, `context_id`, `task_id`, `role`, `parts`, `reference_task_ids`.
  - `Artifact`: a named output made of parts.
  - `AgentCard`: a description of an agent's identity, skills and capabilities.
- **Task states**

| State | Kind |
|---|---|
| SUBMITTED, WORKING | in progress |
| INPUT_REQUIRED, AUTH_REQUIRED | interrupted: waiting for the other side |
| COMPLETED, FAILED, CANCELED, REJECTED | terminal |

- **Terminal is final.** A finished task accepts no more messages. A refinement is a new task in the same `context_id`, pointing back with `reference_task_ids`. The stated reasons are clean tracking and a clear unit of work.
- **Rejected is not failed.** The agent decided not to do the task, at the start or later.
- **Messages are not results.** The spec says outputs should be artifacts, and that messages "MUST NOT be considered a reliable delivery mechanism for critical information".
- **Blocking or not.** By default a send waits until the task is terminal or interrupted. `return_immediately` changes that. Updates come by polling, streaming or webhook.
- **Order and duplicates.** Events must arrive in the order they were generated, and every open stream gets the same events. An agent may use `message_id` to detect duplicate sends; this is optional.
- **Parallel follow-ups.** Several tasks can run in one context and depend on each other.
- **Artifact versions** are the client's job. The docs suggest reusing the same artifact name for a refined version.

#### What it does not cover

- No parent and child relation between tasks, no spawn, no team, no depth limit. `context_id` and `reference_task_ids` are the only links I found.
- No stall detection and no ownership of files or areas.
- The roadmap (updated 2026-09-15) still lists guidelines for messages received while working, and two-way streaming, as v1.1 work. So mid-task messaging, which we need, is the part the protocol has not settled.

#### License and maintenance

Apache-2.0. A Linux Foundation project contributed by Google, now part of the Agentic AI Foundation according to its README. Latest release v1.0.1 on 2026-05-28; commits through 2026-12-16.

#### What we should take

- **The state names and meanings**, almost as they are. `input-required` is exactly "the child asked its creator a question". It should show differently from "working".
- **Terminal states are immutable.** A second review round is a new task that references the first. The history stays readable and a late message cannot revive finished work.
- **Separate messages from artifacts.** A builder's result is a record (branch, commit, files changed, checks run), not a chat line.
- **`rejected` with a reason**, so an agent can refuse overlapping or badly scoped work.
- `message_id` for duplicate detection. Make it required on our side.

#### What to avoid

- Implementing the wire protocol now. Bindings, cards, signing and webhooks solve cross-company problems; our agents share one machine and one MCP server. Keep the field names compatible so a bridge stays possible.
- The blocking default. In an MCP tool call it would hold the agent's turn.

---

### 5. ag2ai/ag2

**What it is.** Started as a fork of AutoGen. Since v1.0 the main package is a new framework with a "Network" layer: a hub, identities and typed channels. The old API (`GroupChat`, swarms, nested chats) moved to `ag2ai/ag2-classic`. Older articles about AG2 describe the classic version.

#### Mechanisms: Network (verified in code unless noted)

- **The hub owns the truth.** Every message is an `Envelope` stamped by the hub and appended to a per-channel log. The state is rebuilt from the log, so a restarted hub continues open channels (restart behavior: documented).
- **Envelope fields** worth copying: `envelope_id`, `sender_id`, `audience` (list, or none for broadcast in the channel), `event_type`, `task_id`, `causation_id` (the message this answers), `priority` (background, normal, urgent), `depth`, `idempotency_key`, `ttl_seconds`.
- **Channel types**: consulting (one question, one answer, auto-close), conversation (two sides, never closes by itself), discussion (several), workflow (a graph).
- **Limits per agent, enforced by the hub** (`rule.py`): `delegation_depth` 5, task lifetime 15 minutes, channel lifetime 2 hours, inbox 1,000 pending with a pressure signal at 80%. Caps on concurrent channels and tasks exist but are off by default. The file says rate limits are stored but not enforced.
- **Expectations: rules about silence** (`expectations.py`). `acks_within`, `reply_within`, `turn_within`, `max_silence`. A sweeper checks them (every 10 seconds by default, documented). Reactions: audit, warn the silent agent, notify the channel, or close. The hub never retries or decides for an agent.
- **Cancel is a request.** A peer posts a cancel request; the owner may honor or ignore it.
- **Task states**: created, running, completed, failed, expired, cancelled. Terminal states are immutable.
- **Useful errors.** `delegate` refuses delegation to self and lists valid targets when a name is wrong. A code comment says that without the list, models invent names and the run stalls.

#### Mechanisms: subagents

- `as_tool()` waits for the result. `background_agent_tool()` returns a task id at once and later puts the result in the **parent's inbox**, which the parent reads on its next model call (documented).
- `dynamic_agent()` lets the model compose a child (name, prompt, subset of tools). Children are built without that tool, so they cannot spawn (documented).
- `LoopDetector` warns when the same tool is called with identical arguments 3 times in a row. It also covers child agents (verified).

#### Nesting

The docs' hierarchical pattern says there is no inline nested workflow. A specialist opens a separate channel for its own sub-team: one channel per level.

The same page reports a practical trap: models emit parallel tool calls, so a "finish" call made next to a "delegate" call ended the workflow before the delegate ran.

#### A gap I noticed

The envelope comment says the hub increments `depth` on the reply path. In the hub code I only found the check, and in the client code the increment is done by the `delegate` tool. So the depth is a value the sender supplies. Our server should compute depth from its own tree.

#### License and maintenance

Apache-2.0. Active: v1.4.4 on 2026-12-18, commits on 2026-12-23. The API changes quickly (1.4 removed features deprecated in 1.3).

#### What we should take

- **An append-only event log as the source of truth**, with the view rebuilt from it. It gives restart recovery, history and the UI from one mechanism.
- **`causation_id` on every reply**, so an answer is always tied to its question.
- **Silence rules with graded reactions**: warn the agent, then tell the parent, then ask the user.
- **Background results land in the parent's inbox.** This is the right shape for long CLI work.
- Server-side limits, self-delegation refusal, and errors that list valid targets.
- One channel per creator and child pair. Nesting then needs nothing special.
- Refuse "finish" while the caller still has open children.

#### What to avoid

- `auto_close` on a reply timeout (10 minutes for consulting). A builder running a long test suite is not stuck. Measure activity, not only replies.
- Trusting client-supplied depth.
- Many channel types. We need one two-way channel plus status events.
- Purely voluntary cancel. We own the process, so: ask first, then stop it after a grace period.

---

### 6. microsoft/autogen (archived), with Magentic-One

**What it is.** Microsoft's multi-agent framework. **The repository is archived** and the README says it gets no fixes, security updates or support. It points to Microsoft Agent Framework.

#### Magentic-One orchestrator (verified in `_magentic_one_orchestrator.py` and `_prompts.py`)

Two loops and two ledgers.

**Outer loop, the task ledger.** Two model calls before work starts:

1. *Facts*, in four groups: given or verified facts, facts to look up, facts to derive, educated guesses.
2. *Plan*: short bullets, based on the team's descriptions. The prompt says not everyone has to be used.

Both are broadcast to the team as one message.

**Inner loop, the progress ledger.** After every agent response the orchestrator answers five questions as JSON, each with a reason:

| Field | Use |
|---|---|
| `is_request_satisfied` | finish and write the final answer |
| `is_in_loop` | counts as a stall |
| `is_progress_being_made` | "no" counts as a stall |
| `next_speaker` | must be a known member |
| `instruction_or_question` | what to tell that member |

**Stall counter.**

- No progress, or in a loop: add 1.
- Otherwise: subtract 1, not below 0. So one bad step does not trigger a replan, and one good step does not erase a bad streak.
- At `max_stalls` (default 3): replan.

**Replan.** First rewrite the facts, with at least one updated guess. Then the plan prompt asks for the root cause of the failure and a new plan that avoids the same mistakes. Then **all agents are reset**, the message thread is cleared, and the inner loop restarts from the new ledger.

**Limits.** `max_turns` defaults to 20. There is no cap on the number of replans apart from that. State (facts, plan, counters, thread) can be saved and loaded.

**A flaw in the code.** If the model names an unknown next speaker, the check leaves the retry loop instead of retrying, and the run ends with an error.

#### Other parts (verified)

- **Termination conditions** as small objects: maximum messages, text mention, token use, timeout, handoff, external stop, source match, function call, custom function.
- **Swarm team**: the next speaker comes only from the latest handoff message. The docstring shows a handoff to "user" for human input.
- **Society of Mind**: a whole team wrapped as one agent. The inner team runs, one model call summarizes it, then the inner team is reset. The outside sees one agent and one answer.
- The Magentic-One orchestrator accepts agents only; a team as a participant raises an error.

#### Successor

`microsoft/agent-framework` (MIT, active on 2026-12-24) has a Magentic orchestration. In its `_magentic.py` I verified three additions: `max_reset_count`, human review of the plan, and an option to ask a human on a stall.

#### License and maintenance

Code under MIT (`LICENSE-CODE`), documentation under CC-BY-4.0. Last release python-v0.7.5 on 2025-09-30. Archived.

#### What we should take

- **The progress ledger as a checklist for the orchestrator**, run when something happens (a report, a question, a silence alarm), not on a timer.
- **The decaying stall counter**, kept by our server for each builder. It is small, cheap and explainable.
- **Facts separate from the plan**, with guesses marked as guesses. New agents get the fact sheet in their brief.
- **Replan by root cause first.** "What went wrong, and what will be different" before any respawn.
- From the successor: a cap on replans, plan approval by the user, and asking the user on a stall.
- Society of Mind as the reporting rule: a builder reports one result upward and its reviewers stay an internal detail. The user can still open them.

#### What to avoid

- **One speaker at a time.** Our builders run in parallel, so `next_speaker` becomes "which agents need an instruction now".
- **Resetting every agent on a replan.** It would throw away healthy sessions. Restart only the stalled branch.
- **Self-judged progress as the only signal.** Combine it with facts the app can see: commits, changed files, tool activity, repeated identical commands, process state.
- Resetting the inner team after each answer. It ends two-way contact.

---

### 7. openai/swarm

**What it is.** A small educational library that introduced "agents plus handoffs". The README says it is replaced by the OpenAI Agents SDK.

#### Mechanisms (verified in `core.py` and the README)

- A handoff is a tool function that returns another agent. The loop then continues with that agent.
- The system prompt changes, the chat history stays.
- Shared `context_variables` are passed between tools.
- If several handoffs come in one response, only the last one counts.
- The run ends when an agent answers without a tool call. `max_turns` defaults to infinity.
- Stateless between calls. One active agent at a time. No nesting, no parallel work, no stall detection.

#### License and maintenance

MIT. Educational and superseded. The last commit (2026-04-15) only pinned tool versions.

#### What we should take

- The lesson in simplicity: an agent is instructions plus tools, and delegation is just a tool. Our MCP surface should stay that small.

#### What to avoid

- No default limit.
- "The turn ended without a tool call" as the meaning of "done". With real CLIs that happens all the time: the agent asked a question, hit an error, or forgot to report.
- Silently dropping parallel handoffs. Our server must handle several spawn calls in one turn.

---

### 8. andyrewlee/awesome-agent-orchestrators

**What it is.** A curated list of agent orchestration tools (CC0-1.0, active, last commit 2026-12-22). The sections that matter here are "Parallel Coding Agents" (terminal and desktop) and "Multi-Agent Swarms". I scanned the full list by keywords for nesting, spawning, hierarchy and leads, and read the swarm section. Entries whose one-line description does not mention those could have been missed.

Five entries most relevant to nested, dynamic teams:

#### 8.1 Vigil (`butterlatte-zhang/vigil`): the closest match to our design

macOS app. A live tree of real Claude Code, Codex and OpenCode sessions, with managers, sub-managers and workers. GPL-3.0, Swift, 26 stars, v0.1.7 on 2026-10-08, last push 2026-11-23, pre-1.0.

Verified in code:

- **Four team tools, scoped by role on the server** (plus a rename tool for the root). Root: spawn, send, kill. Sub-manager: also report. Worker: report only. Calling a tool outside your set is rejected, not just hidden.
- `spawn(role: leaf | manager, task, model?, name?)` returns a node id at once.
- `kill` works only inside the caller's own subtree and stops the whole subtree. Dead nodes stay visible.
- **Report watchdog.** If a turn ends, a delivery is still unanswered and no report was made, the app sends one reminder: text printed in the terminal does not reach the parent, so use the report tool. Never a second reminder while one is open.
- **Honest delivery.** Typing into a terminal does not prove the agent read it. The app looks for the text in the agent's transcript, sends it again when the agent is idle, and finally reports a failure to the sender.
- **Protection of the user's typing.** Delivery waits while the user has a half-typed line. Keys pressed during the short delivery window are held and replayed after it.
- The tools are marked with `_meta: anthropic/alwaysLoad`, because Claude Code can otherwise defer tool schemas and a worker might then never report.

Not found: I saw no limit on depth, width or total nodes in the tree and store files I checked. A worker has no tool for asking a sibling, and no dedicated "question" tool; questions go through `report`.

Because it is GPL-3.0, use the ideas and do not copy code.

#### 8.2 fractal (`plasma-ai/fractal`): the best limits

Trees of autonomous loops, each in its own git worktree, that recursively delegate. Apache-2.0, Python, 807 stars, last push 2026-12-22. It uses tmux or detached processes.

From its docs and bundled skill (documented):

- **Three caps**: `max_children` (direct), `max_depth`, `max_descendants` (whole subtree). Depth and descendants are checked against **every ancestor**, so a child cannot loosen a limit from above. There is no override.
- **Slots count live nodes only.** Finished nodes free their slot. Paused ones keep it. Crashed ones are corrected before counting.
- **Check and register happen under one lock**, so parallel spawns cannot exceed a cap.
- `scope` limits a node's commits to given subdirectories.
- A leaf is told it is a leaf (`MAX_DEPTH=0`).
- Time limits per run, iteration and step.

Caution: its README warns that nodes run unattended with approval prompts off for most agents.

#### 8.3 hcom (`aannoo/hcom`): messaging between terminals, also on Windows

Lets independent CLI agents message, watch and spawn each other. MIT, Rust, 739 stars, v0.7.31 on 2026-10-21.

Documented:

- Hooks record activity in a local SQLite database and deliver messages from it. Messages arrive in the middle of a turn, after a tool call, or wake an idle agent.
- Agents can subscribe to events: idle, blocked, file edits, and **collisions**.
- Agents can read each other's status and transcripts, and fork or resume sessions.

It is a mesh, not a tree. Take hook-based delivery and collision events; avoid open "anyone to anyone" messaging.

#### 8.4 Runner (`yicheng47/runner`): real terminals on Windows, crews and linked missions

Native macOS, Windows and Linux (beta) app. MIT now; versions from 2026-08-22 to 2026-09-22 were GPL-3.0. 674 stars, v0.22.3 on 2026-12-24, very active.

Documented:

- **Push, not pull.** A waiting agent ends its turn. The app types a short `[inbox]` notice when a reply arrives. No polling loops.
- **The manager hears only four things**: Needs you, Failed, Interrupted, Settled. Routine traffic stays in the team's own feed.
- "Settled" means everyone is idle and no question is open.
- Roles can be added during a mission (`mission add-role`).
- A held message shows "Inbox waiting" with "Deliver now".
- All members of one mission share one folder; separate missions get separate worktrees.

Nesting is two levels: a manager chat and its missions.

#### 8.5 ClawTeam (`HKUDS/ClawTeam`): agents build their own team by CLI

A leader agent calls `clawteam spawn`; each worker gets a worktree, a tmux window and an identity. MIT, Python, 5,566 stars. v0.2.0 on 2026-03-23, last push 2026-05-09, so it looks quiet.

Documented: a shared task list with `--blocked-by` and automatic unblocking, file-based inboxes, an "idle" report, and coordination instructions added to each worker's prompt. It requires tmux. The headline research results in its README are claims I did not check.

Take: dependencies that unblock by themselves. Avoid: relying on prompts alone for discipline.

Others I noticed and did not study: gastown, GraphCode, ReevesAgents, herdr, CLI Agent Orchestrator, Orchestrator.inc.

---

### 9. What this suggests for our design (my recommendation)

#### 9.1 Task record, held by the MCP server

| Field | Reason |
|---|---|
| `task_id`, `parent_task_id`, `agent_id`, `created_by` | the tree; depth is computed here, never sent by an agent |
| `goal`, `context`, `done_when` | the brief; the creator is the only info source |
| `owns` (paths or named areas) | checked for overlap at spawn |
| `depends_on` | unblocks by itself, resets downstream when an input changes |
| `state` | see 9.2 |
| `result` | branch, commit, files changed, checks run, open issues |
| `stall_count`, `last_activity_at` | stall detection |

#### 9.2 States

`submitted -> working <-> input_required -> completed | failed | canceled | rejected`

Terminal states never reopen. A fix after review is a new task that references the old one, handed to the same live session, so its context is kept.

#### 9.3 A small tool set, scoped by role on the server

- `spawn_agent`: returns an id at once. Refused when a cap is hit or `owns` overlaps an open task. The refusal says who owns the area.
- `message_agent(to, text, mode: add | steer)`: only to your parent or your own children.
- `ask_parent(question)`: sets `input_required`.
- `report(kind: progress | result, ...)`: a result needs evidence.
- `list_team`: your subtree, with who owns what.
- `stop_agent`: own subtree only. Ask first, stop after a grace period.

Reviewers get no `spawn_agent`. The orchestrator gets no editing tools.

#### 9.4 No overlapping work: three layers

1. **At spawn**: the server compares `owns` with every open task in the whole tree, not only siblings.
2. **During work**: a hook or file watcher notices an edit outside `owns` and warns the agent and its parent.
3. **At merge**: one worktree per builder; reviewers read the builder's worktree and do not edit.

Layer 1 is only as good as the declared areas, so shared files (lock files, central registries, changelogs) need one named owner, or edits at merge time.

#### 9.5 Delivery

- Push. Agents end their turn instead of polling.
- Idle agent: deliver now. Busy agent: deliver at the next safe point. User typing: hold and show it.
- Confirm that the message was read. Report a failure to the sender.
- Every reply names the message it answers.

#### 9.6 Silence and stalls

1. A turn ended with an open task and no report: one automatic reminder.
2. No activity of any kind for a set time, or the same command repeated: stall count up. Useful progress: down by one.
3. At 3: tell the parent, which must state the root cause before it replans or respawns.
4. After 2 replans of the same task: ask the user.

The numbers 3 and 2 are starting points. Only the first has a precedent (Magentic-One's default).

#### 9.7 Limits

"As many as needed" still needs ceilings: live children per agent, live agents in total, and depth (3 fits orchestrator, builder, reviewer). Check them under one lock and against all ancestors. Count live agents only. Review rounds also need a cap, after which the builder escalates.

---

### 10. Limits of this research

- Nothing was run. Behavior under load, and how well models follow these prompts, is unknown.
- I read selected files, not whole repositories. "Not found" means not in the files or searches I used.
- Performance claims (Magentic-One benchmarks, ClawTeam results) were not checked, and I did not read the papers.
- For Runner, hcom, ClawTeam and fractal I relied on their docs. For Vigil I read parts of the source.
- I found no measured evidence from any source on how many parallel agents is too many, or on how often agents overlap.
- Context7 was used once (crewAI); it matched the source on the manager role and added nothing new.

#### Main files read

- MetaGPT: `metagpt/environment/mgx/mgx_env.py`, `environment/base_env.py`, `roles/di/team_leader.py`, `prompts/di/team_leader.py`, `schema.py`, `team.py`; parts of `roles/role.py` and `roles/di/role_zero.py`
- crewAI: `lib/crewai/src/crewai/crew.py` (parts), `tools/agent_tools/*.py`, `translations/en.json`, docs on collaboration, processes, agents and tasks
- OpenAI Agents SDK: `docs/multi_agent.md`, `docs/handoffs.md`, parts of `docs/tools.md`, `docs/running_agents.md`, `docs/human_in_the_loop.md`, `src/agents/run_config.py`
- A2A: `specification/a2a.proto`, `docs/specification.md` (parts), `docs/topics/life-of-a-task.md`, `docs/topics/a2a-and-mcp.md` (part), `docs/roadmap.md`
- AG2: `ag2/network/` (`envelope.py`, `rule.py`, `hub/expectations.py`, `client/tools/delegate.py`, `client/tools/tasks.py`, parts of `hub/core.py`), `ag2/observers/loop_detector.py`, docs on subagents, governance, closing channels and the hierarchical pattern
- AutoGen: `_magentic_one_orchestrator.py`, `_prompts.py`, parts of `_terminations.py`, `_swarm_group_chat.py`, `_society_of_mind_agent.py`; Microsoft Agent Framework `_magentic.py` (by search)
- Swarm: `swarm/core.py`, `README.md`
- Vigil: `MCPToolServer.swift`, `InjectGate.swift`, parts of `Orchestrator.swift`, `Tree.swift`, `DeliveryTracker.swift`
- fractal: `wiki/features/spawning/*.md`, `wiki/features/radio/routing.md`, its node skill; Runner: missions, crews and orchestration docs; hcom and ClawTeam: READMEs

---

## Part E: Official docs and vendor articles

Read on 2026-12-25. Method: raw page downloads (Markdown where the site offers it, otherwise HTML converted to text), so this is from the page text and not from a tool summary. Diagrams and charts were not viewed; only their surrounding text and alt text.

### Coverage

| # | Page | Read | Notes |
| - | - | - | - |
| 1 | code.claude.com agent-teams | in full | Related: cross-session-messaging in full; sub-agents, hooks, worktrees and costs only in the parts that matter here |
| 2 | developers.openai.com/codex/subagents | in full | Now redirects to learn.chatgpt.com. The separate concepts page no longer exists: its URL returns the same document, byte for byte |
| 3 | cognition dont-build-multi-agents | in full | Redirects to cognition.com |
| 4 | cognition multi-agents-working | in full | Redirects to cognition.com |
| 5 | anthropic multi-agent-research-system | in full | |
| 6 | anthropic building-c-compiler | in full | |
| 7 | claude.com when-and-how-to-use-them | in full | Sequel "Multi-agent coordination patterns" also in full |
| 8 | cursor scaling-agents | in full | Three follow-ups in full: self-driving-codebases (Feb 2026), multi-agent-kernels (Apr 2026), agent-swarm-model-economics (Jul 2026) |

Labels used below: **[source]** is what a page says. **[inference]** is my reading for our design.

**Target design, short form:** goal -> orchestrator -> as many builders as needed -> each builder spawns as many reviewers as needed; two-way link between every creator and its creation; no overlapping work; real Claude Code / Codex / OpenCode sessions, each in its own window, on Windows, joined by an MCP server.

---

### 1. Claude Code agent teams

#### Main argument
Several full Claude Code sessions can work as one team: a lead, teammates, a shared task list and a mailbox. Worth it when teammates can work independently and need to talk to each other. For sequential work, same-file edits or heavily dependent work, a single session or subagents are better. Still experimental and off by default (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`).

#### Can agents spawn their own agents?
- **Teammates cannot spawn teammates.** "No nested teams"; only the lead manages the team. One team per session, the lead is fixed for life.
- **Teammates can use ordinary subagents**, but an in-process teammate's subagents run in the foreground only (background requests fail or silently run in the foreground).
- **Subagents can nest**: by default up to three layers below the main conversation (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`; `1` turns nesting off). At the limit the `Agent` tool is withheld, so the agent does the work itself. The doc's own example of good nesting is a reviewer that dispatches a verifier per finding.
- To stop one role from spawning, leave `Agent` out of its `tools` or add it to `disallowedTools`.

#### Concrete mechanisms
- **Mailbox:** one JSON file per agent at `~/.claude/teams/{team}/inboxes/{agent}.json`. Entries are validated on read; bad ones are reported and removed, good ones still delivered. A send counts as sent only if the file write succeeded; otherwise the sender gets an error.
- **Team config:** `~/.claude/teams/{team}/config.json`, with a `members` list that teammates can read. Runtime state, not to be hand-edited.
- **Tasks:** pending / in progress / completed, with dependencies; finishing a task unblocks the ones that depend on it. The lead assigns, or a teammate claims the next free unblocked task.
- **Idle notice:** when a teammate stops, the lead is told automatically and gets its final answer; a turn that ends in an API error reports the failure and error text.
- **Addressing:** by name, one recipient per message; no broadcast. Any teammate can message any other.
- **Context:** a teammate loads CLAUDE.md, MCP servers and skills plus the spawn prompt. The lead's history does not carry over.
- **Plan gate:** a teammate can start in plan mode. By default its plan is approved as soon as the request arrives, without the lead reviewing it, unless you put a running in-process teammate in plan mode yourself. So this is not a real review gate.
- **Permissions:** a teammate starts in the lead's mode, including bypass; no per-teammate mode at spawn. Prompts surface in the lead's session. A message from another agent never counts as the user's approval.
- **Shutdown:** a request that the teammate can accept or refuse with a reason.
- **Display:** in-process works in any terminal. Split panes need tmux or iTerm2; on Windows that means WSL.
- Teammates only start in interactive sessions (not `-p` or the SDK).

#### Cross-session messaging (separate feature, very close to what we need)
- Lets independent Claude Code sessions on one machine find each other (`ListAgents`) and send plain text (`SendMessage`). On by default; native Windows from v2.1.234, over a per-session named pipe.
- The message is read between tool calls in an active turn, or starts a new turn when the session is idle.
- `notify_when_idle`: one notice when another session next goes idle or exits. Subscribing alone costs the watched session no tokens. Expires after 12 hours. Only the main conversation can subscribe.
- Hooks and Bash commands get `CLAUDE_CODE_MESSAGING_SOCKET` and `CLAUDE_CODE_MESSAGING_TOKEN`. On native Windows the first line on the pipe must be an auth line with the token.
- Mode mismatch matters: a session that bypasses permission prompts **holds** incoming messages for approval unless the sender also identifies as bypassing. The approval dialog expires after five minutes by default and the message is dropped. `crossSessionInbound: "accept"` (for example in `--settings`) avoids this.
- Loop protection: per-sender rate limit, identical repeats dropped, at most 50 accepted messages queued, at most 100 held. The docs warn that two sessions replying slowly enough can still exchange thousands of messages.

#### Hooks that help a team
| Hook | Use for us | Can it block? |
| - | - | - |
| `Stop` | Agent may not end its turn until it has reported (all our agents are main sessions, so this is the key one) | Yes, `decision: "block"`; capped at 8 continuations in a row, the count resets on a tool call. Check `stop_hook_active` |
| `StopFailure` | Turn died on an API error: tell the creator, with the error type (rate_limit, server_error and so on) | No, output is ignored |
| `SessionStart` | Give the agent its identity, creator, task and rules | Context only |
| `PreToolUse` on edit tools | Refuse writes outside the agent's claimed files | Yes |
| `SubagentStart` / `SubagentStop` | Add context to, or keep working, native subagents | Start: no. Stop: yes |
| `TeammateIdle`, `TaskCreated`, `TaskCompleted` | Quality gates, only with native teams / Task tools | Yes, exit code 2 |
| `WorktreeCreate` / `WorktreeRemove` | Replace the default worktree creation | Create: failure stops it |

Codex also has hooks, including `SessionStart`, `SubagentStart`, `PreToolUse`, `SubagentStop` and `Stop` (seen in its hooks page outline; not read in full).

#### Numbers
- Start with 3 to 5 teammates; 5 to 6 tasks per teammate; for 15 independent tasks, 3 teammates is a good start.
- No hard limit on teammates; token use scales roughly in line with team size.
- Subagents running at once: 64 by default (32 on machines with 4 GB or less, from v2.1.349). Teammates do not count toward it.

#### Failure modes reported
- The lead starts doing the work itself instead of waiting; the lead declares the team finished too early.
- Teammates forget to mark tasks complete, which blocks dependents.
- Teammates stop after an error.
- Two teammates on one file overwrite each other.
- Permission prompts pile up at the lead.
- Exiting and resuming leaves in-process teammates stopped. Shutdown is slow.
- Teams can form unasked, because a named subagent becomes a teammate while the feature is on.

#### For and against our design
- **For:** separate full sessions, named agents, automatic delivery, idle notices, distinct review lenses "so they don't overlap", and nested subagents by default.
- **Against:** native teams do not support our builder -> reviewer level, are Claude only, and have no Windows split panes outside WSL. The recommended size is small, not "as many as needed".

#### What we should take
- Delivery that is confirmed or fails loudly at the sender; automatic "finished" and "failed" notices to the creator, with the final answer included.
- Dependencies that unblock on their own; self-contained tasks with one clear deliverable.
- `Stop` as the "you still owe your creator a report" gate, `PreToolUse` as the file ownership gate.
- The rule that an agent's message is never the user's approval.
- **[inference]** Use our own MCP mailbox as the single channel for all three CLIs, but keep Claude's named pipe in mind as a way to wake an idle Claude session.

#### What to avoid
- Building on native teams (experimental, Claude only, one level).
- Running native teams or `SendMessage` alongside our own channel without a decision: two channels means messages Helm never sees. **[inference]**
- Trusting agents to update their own status. Derive it from hooks and the process.
- Mixing bypass and prompting sessions without setting `crossSessionInbound`, if the pipe is used.

---

### 2. Codex subagents

#### Main argument
Subagents keep noisy work out of the main thread (context pollution, context rot) and return summaries. Best for read-heavy work: exploration, tests, triage, summaries. Be more careful with parallel writing, because of conflicts and coordination overhead.

#### Concrete mechanisms (documentation)
- On by default. In the CLI, agents spawn after a direct request or an AGENTS.md / skill instruction; Codex does not normally fan out on its own.
- Codex handles spawning, follow-up instructions, waiting and closing. With many agents it waits for all requested results and gives one combined answer.
- `/subagents` switches between agent threads. Approval prompts can surface from inactive threads, labelled with their source.
- Built-in agents: `default`, `worker`, `explorer`. Custom ones are TOML files in `~/.codex/agents/` or `.codex/agents/` with `name`, `description`, `developer_instructions`, optionally model and effort.
- **Sandbox and approvals are inherited from the parent.** A custom agent file cannot override them; "do not edit files" in its instructions is a request, not a read-only sandbox. MCP servers also come from the parent.
- In non-interactive runs, an action that needs a new approval fails and the error goes back to the parent.

#### Nesting depth and thread limits
**The current docs state neither a depth limit nor a default thread count.** They document only `agents.max_concurrent_threads_per_session` (cap on open spawned threads, excluding the primary; legacy alias `agents.max_threads`) and say Codex picks the default. The examples set 8 and 6.

I checked the open source code to fill that gap (openai/codex `main`, commit `f8cc658d`, 2026-12-25; it can differ from an installed release):

| | V1 | V2 |
| - | - | - |
| Selected by | `gpt-5.6-luna`, and the fallback for models that name no version (such as `gpt-5.5`) | The other GPT-6.x and GPT-5.6 models in the bundled list |
| Default concurrency | 6 spawned threads | 4 in total including the root, so 3 spawned |
| Depth | `agents.max_depth`, default 1: a child cannot spawn; error "Agent depth limit reached. Solve the task yourself." | `max_depth` is ignored, per the config schema. The tool text says a spawned agent can spawn its own subagents |
| Addressing | Agent id | Path names such as `/root/task1/task_3` |
| Tools | `spawn_agent`, `send_input`, `resume_agent`, `wait_agent`, `close_agent` | `spawn_agent`, `send_message` (does not start a turn), `followup_task` (does), `wait_agent`, `list_agents`, `interrupt_agent` |
| Parent context | Optional fork | Default is the full parent history; `none` is the other option |

So 6 threads and depth 1, often quoted for Codex, describe V1 only.

#### Useful text in the V1 spawn tool (source code)
It tells the model to do blocking work itself, not to redo work it delegated, to wait sparingly, and to give each code-edit subtask a **disjoint write set**. Completed V1 agents keep counting toward the limit until they are closed.

#### Failure modes reported
Context pollution and rot in one long thread; edit conflicts with parallel writers; higher token use; approvals that cannot surface make the action fail.

#### For and against our design
- **For:** V2 is a tree of agents with path names, messages in both directions, and children that can spawn. That is our shape.
- **Against:** the low default concurrency (3 or 6 children) is far from "as many as needed", and the docs advise caution with parallel writers.

#### What we should take
- Path-style agent names (`/goal/builder-2/reviewer-1`): the creator and the place in the tree are visible in the name.
- Two kinds of message: "for your information, do not wake" and "new work, start a turn".
- A visible concurrency cap, with finished agents releasing their slot.
- "Disjoint write set" as a required field of every builder brief.
- Tell Codex explicitly, in its prompt or AGENTS.md, that it may spawn through our MCP tools; otherwise it tends not to.

#### What to avoid
- Treating a "read-only reviewer" prompt as enforcement. Start Codex reviewers as their own sessions with a read-only sandbox. **[inference]**: we can, because each agent is a separate CLI process, which in-Codex subagents are not.
- Two spawn systems side by side (Codex's own and ours): hidden agents would escape the no-overlap rule. Consider `agents.enabled = false` in team sessions. **[inference]**

---

### 3. Cognition: Don't Build Multi-Agents (June 2025)

#### Main argument
Splitting work across parallel agents is fragile because context is not shared well enough and each agent makes hidden decisions. Two principles: share context, meaning full traces and not only messages; and actions carry implicit decisions, so conflicting decisions give bad results. Default to one single-threaded agent.

#### Concrete mechanisms
- Single-threaded linear agent as the default.
- For very long work, a separate model that compresses the history into key details, events and decisions. The author calls this hard to get right.
- Subagents only to answer well-defined questions, not to write code in parallel (their description of Claude Code in June 2025).

#### Numbers
None.

#### Failure modes reported
- **Misread subtask:** the Flappy Bird example, where one agent builds a Mario-like background and another a bird that does not fit.
- **Copying the original task to everyone is not enough:** details from earlier turns and tool calls are still missing.
- **Inconsistent style** even with shared context, because parallel agents cannot see each other's work.
- **Agents talking it out** was judged not much more reliable than one agent in 2025.
- **Edit-apply models:** a small model misreads slightly ambiguous instructions from a large one.

#### For and against our design
- **Against:** the strongest argument against parallel builders. No overlapping files does not mean no conflicting decisions.
- **For:** nothing direct, but it leaves the door open if cross-agent context passing improves.

#### What we should take
- The orchestrator settles shared decisions **before** the fan-out: names, interfaces, data shapes, look and feel, error handling, and puts them in every brief.
- A decision log every agent can read, with builders adding any decision others could trip on.
- The question to ask of every split: could these two agents answer the same question differently?

#### What to avoid
- Splitting one tightly linked feature into parallel builders.
- Passing only a one-line subtask.
- Relying on peers to negotiate conflicts.

---

### 4. Cognition: Multi-Agents, What's Actually Working (April 2026)

#### Main argument
An update to page 3. Parallel-writer swarms still see little real adoption. What works: several agents add intelligence while **writes stay single-threaded**. The practical shape for bigger scope is "map-reduce-and-manage", not a free network of agents.

#### Concrete mechanisms
1. **Coder and reviewer loop with a clean context.** The reviewer shares no context beforehand, sees the diff and rediscovers what it needs. Reasons given: it can question the user's instruction itself, and a short context makes it sharper.
2. **A filter on the way back.** The coder uses its wider context (user instructions, decisions) to judge the findings. This prevents loops, scope creep and disobeying the user.
3. **"Smart friend".** A primary model calls a stronger or different one. Share a fork of the full context, ask broad questions, and let the friend say "read this file first and ask again". Works between frontier models; not yet with a clearly weaker primary.
4. **Manager Devin.** Splits a task, spawns child Devins and coordinates them **through an internal MCP**.

#### Numbers
- Devin Review finds on average 2 bugs per PR, about 58% of them severe.
- Devin usage among the largest enterprise customers grew about 8x in six months.

#### Failure modes reported
- Managers are overly prescriptive by default, which backfires when they lack deep codebase knowledge.
- **Agents assume they share state with their children when they do not.**
- **Children do not report useful things upward by default**, so discoveries never reach siblings.
- Repeated review rounds keep finding new bugs and take a long time.
- A weaker model does not know when to escalate or what to ask.
- Famous large demos share a simple, checkable success test that most real software lacks.

#### For and against our design
- **For:** the closest production match: manager, children, MCP. The builder-reviewer pair is their best supported pattern, and mixing Claude and GPT gave real gains in the hardest cases.
- **Against:** many parallel builders is what they still call weak. Two-way communication "doesn't happen by default".

#### What we should take
- Reviewers start clean: diff, repo and acceptance criteria, but not the builder's story.
- The builder must answer each finding: fixed, rejected with a reason, or out of scope.
- Make upward reporting a required step enforced by the tool, with a field such as "what others need to know".
- Let a builder pick a reviewer from another vendor's CLI. Our three-CLI setup makes this easy. **[inference]**
- Briefs give goal, constraints and boundaries; they leave the "how" to the builder.

#### What to avoid
- An unlimited review loop. Set a round limit, then escalate to the creator.
- Free sibling-to-sibling negotiation.
- Reviewers that edit code: it breaks the single-writer rule.

---

### 5. Anthropic: multi-agent research system (June 2025)

#### Main argument
An orchestrator with parallel subagents beats one agent on broad, read-heavy research, mainly because it spends more tokens in separate contexts. The same post says most coding has fewer truly parallel tasks and that agents were not yet good at coordinating in real time.

#### Concrete mechanisms
- The lead plans, **saves the plan to memory** (its context may be truncated), spawns subagents, judges the results, and may spawn more.
- Every brief needs an objective, an output format, guidance on tools and sources, and clear boundaries.
- **Effort scaling rules** in the prompt (see numbers).
- **Artifacts instead of retelling:** subagents store output outside the conversation and pass back a light reference, which avoids the "game of telephone".
- Resume from the point of failure, retries, regular checkpoints; tell the agent that a tool is failing so it can adapt.
- Tracing of decisions and interaction patterns without reading conversation contents.
- End-state evaluation, starting with a small set of about 20 cases; one judge call with a rubric was the most consistent.

#### Numbers
- 90.2% better than single-agent Opus 4 on their internal research eval (Opus 4 lead, Sonnet 4 subagents).
- Token use alone explains 80% of the variance on BrowseComp; three factors explain 95%.
- Agents use about 4x the tokens of chat; multi-agent about 15x.
- Scaling rule: 1 agent with 3 to 10 tool calls for simple facts; 2 to 4 subagents with 10 to 15 calls each for comparisons; more than 10 for complex research.
- 3 to 5 subagents in parallel plus 3 or more parallel tool calls each cut research time by up to 90%.
- A better tool description, rewritten by an agent, cut task time by 40%.

#### Failure modes reported
- 50 subagents for a simple query; endless searching for things that do not exist.
- Agents distracting each other with too many updates.
- **Vague briefs caused duplicate work:** one agent covered the 2021 chip crisis while two others duplicated work on 2025 supply chains.
- Synchronous waiting: the lead cannot steer, subagents cannot coordinate, one slow agent blocks everyone.
- Small changes to the lead change subagent behavior unpredictably; errors compound.

#### For and against our design
- **For:** dynamic spawning by a lead, and a direct wish for the asynchronous, steerable version we plan.
- **Against:** coding is named as a poor fit; "as many as needed" without rules led to 50 agents.

#### What we should take
- A brief template the spawn tool enforces: objective, output, boundaries, files, context, done-when.
- Written effort rules: small change means one builder and one reviewer or none.
- The plan lives outside the orchestrator's context, in Helm.
- Reports carry references (branch, commit, file, line) and a short summary, not pasted output.
- Spend real effort on the MCP tool descriptions and test them with agents.

#### What to avoid
- A blocking "wait for all".
- Progress chatter. Message only on question, blocker, discovery that affects others, or done.

---

### 6. Anthropic: building a C compiler (February 2026)

#### Main argument
Parallel Claudes can build something large without supervision if the environment tells them how they are doing. Most of the effort went into tests, feedback and task structure, not into agent talk. **There was no orchestrator and no messaging**, only git and lock files.

#### Concrete mechanisms
- An endless loop starts a fresh session after each task; each agent has its own container and clone and pushes to a shared bare repo.
- **Claiming:** write a file in `current_tasks/`. If two agents claim the same task, git makes the second one pick another. The lock is removed after merge and push.
- READMEs and progress files are kept current for the next fresh session.
- Test output: a few lines on screen, details in a log, `ERROR` and the reason on one line for grep, precomputed totals.
- A `--fast` mode runs a 1% or 10% sample, fixed per agent but different between agents.
- **Making one giant task parallel:** compile most kernel files with GCC and only some with the new compiler, so each agent gets a different bug.
- Specialist roles: duplicate code, performance, output efficiency, design critique, documentation.

#### Numbers
- 16 agents, nearly 2,000 sessions, two weeks, 2 billion input and 140 million output tokens, just under $20,000 (stated by the source).
- 100,000 lines; 99% pass rate on most compiler test suites; builds a bootable Linux 6.9 on x86, ARM and RISC-V.

#### Failure modes reported
- **All 16 agents hit the same bug**, fixed it and overwrote each other, because the work was really one task.
- New features often broke old ones until CI was enforced.
- With a weak verifier, Claude solves the wrong problem.
- Agents re-implement things that already exist.
- Time blindness: hours spent running tests.
- One agent killed its own loop with `pkill -9 bash`.
- Merge conflicts were frequent, though usually solved.
- The author is uneasy about shipping code nobody checked: passing tests are easily mistaken for done.

#### For and against our design
- **For:** many writers can work when tasks are independent, each has its own copy, and tests judge the result.
- **Against:** shows the limit of adding agents: 16 helped no more than one while the work could not be split. Also evidence that an orchestrator is not always needed.

#### What we should take
- Atomic claims: the second claimant is refused at once. Our MCP server can do this better than files. **[inference]**
- Own working copy per builder, plus an automated check before merge.
- "If you cannot split it, do not add agents": the orchestrator must name a different piece of work for each builder or use fewer.
- One late pass for duplicate code.
- Short, grep-friendly test output.

#### What to avoid
- Kill-by-name commands. This matters more on our side: agents run inside Helm on the user's real machine, not in containers, so one bad command can end the whole team. **[inference]**
- Copying the unattended bypass mode outside a container.

---

### 7. Anthropic: when and how to use multi-agent systems (January 2026)

#### Main argument
Start with one agent. Several agents pay off in three cases: context pollution, real parallel work, and specialization. When you do split, **split by the context each piece needs, not by type of work**.

#### Concrete mechanisms
- **Context-centric split:** the agent that builds a feature also writes its tests.
- **Good boundaries:** independent research paths, components with a clean interface, black-box checking.
- **Bad boundaries:** phases of the same work (plan, build, test), tightly linked parts, anything that needs frequent syncing.
- **Verification subagent:** gets the artifact, clear criteria and the tools to check; does not need the history. Sample code stops after 3 attempts.
- Tool Search instead of loading every tool definition.

#### Numbers
- 3 to 10x more tokens than a single agent for equivalent tasks.
- 15 to 20+ tools is where one agent starts to struggle; Tool Search can cut tokens by up to 85%.
- Isolation pays when a subtask creates more than about 1,000 tokens that are mostly irrelevant to the main task.
- Multi-agent often takes longer overall; the benefit is thoroughness, not speed.

#### Failure modes reported
- Months spent on elaborate systems that better prompting of one agent matched.
- **Role split (planner, implementer, tester, reviewer) spent more tokens on coordination than on work.**
- Telephone game: every handoff loses detail.
- **Early victory:** the verifier runs one or two tests and declares success.

#### From the sequel, "Multi-agent coordination patterns" (April 2026)
- Five patterns: generator-verifier, orchestrator-subagent, agent teams, message bus, shared state. Advice: start with orchestrator-subagent; hybrids are normal.
- A verifier told only to check whether the work is "good" will rubber-stamp it.
- Loops need a maximum and a fallback: escalate to a human, or return the best attempt with caveats.
- The orchestrator becomes an information bottleneck when one agent's finding affects another.
- Persistent workers keep useful context; one-shot subagents do not.
- Reactive loops (A answers B answers A) need a hard stop: time budget, no new findings for N rounds, or an agent that decides.

#### For and against our design
- **For:** our design is their orchestrator pattern with generator-verifier inside each builder: a named, supported hybrid. The reviewer level is the best justified part.
- **Against:** the page warns against dividing work by role. Builder and reviewer are roles; that is fine only because checking needs little context. A chain of planner, coder, tester and reviewer would not be.

#### What we should take
- One builder owns one slice from start to finish: code, tests and fixes.
- Reviewers get written criteria and must report what they ran and saw, including negative tests.
- Round limit of about 3, then up to the creator.
- The orchestrator first asks whether one agent is enough. A team of one is a valid answer.

#### What to avoid
- Separate tester or documentation agents for the same feature.
- A reviewer verdict without evidence.
- Too many MCP tools in every session: keep our set small.

---

### 8. Cursor: scaling agents, and three follow-ups

#### Main argument
Flat, self-organizing agents failed. Clear roles in a recursive tree (planners split, workers do) scaled to hundreds of agents. The newest post adds that the gain comes more from **context efficiency** than from parallelism itself, and that a swarm needs explicit ways to avoid duplicate decisions.

#### How the design changed
1. **Equal agents and a shared file with locks: failed.** Locks held too long or never released; 20 agents fell to the throughput of 2 or 3 (the February post says 1 to 3). Optimistic concurrency was sturdier but agents still avoided hard tasks and nobody owned the whole.
2. **Planner, executor, workers, judge:** better, but too rigid and as slow as the slowest worker.
3. **One continuous executor doing everything:** broke down. It slept at random, stopped spawning, did the work itself, and claimed to be done early. Too many roles at once.
4. **Final (February 2026): recursive planners and isolated workers.**
   - The root planner owns the goal and does no coding.
   - A planner may hand a narrow slice to a subplanner that fully owns it, recursively.
   - Workers use their own copy of the repo, talk to nobody, and write **one handoff**: what was done, plus concerns, deviations, findings and feedback.
   - The handoff reaches the planner as a follow-up message, so even a "finished" planner wakes up and can plan again.
5. **July 2026 version** adds coordination fixes, listed below.

#### Fixes in the July 2026 post
| Problem | Fix |
| - | - |
| **Split-brain:** two planners build the same concept differently | Planners decide design themselves, and must make sure no two delegated subtrees decide the same question |
| Planners fight over the same files | Decisions go in shared design docs; code refers to them; a reconciler merges contradictions |
| Merge conflicts: workers overwrite or give up | A neutral third agent resolves them |
| Megafiles everybody edits | Workers flag them, commits are blocked, an outside agent splits the file |
| Nobody dares change core code | Allowed on purpose, with a comment saying why; compile errors carry the change onward |
| Errors build up | Several different **review lenses** (full transcript, output only, codebase only, other models). No single lens catches everything, but different ones add up |
| Lessons get lost | A "Field Guide" folder kept by the agents, its index given to every agent at start, with a line budget |

#### Other lessons
- An **integrator** role for quality and merging became a bottleneck and was removed. In July a neutral agent returned, but only for conflicts.
- Requiring 100% correct commits serialized everything; they accept a small steady error rate and do a final clean-up pass.
- Constraints work better than instructions ("no TODOs, no partial implementations"). Concrete ranges work better than "many". Do not explain what the model already knows.
- Prompts matter more than harness or model. Unclear goals are amplified by scale.
- Different models suit different roles.
- On one machine, disk became the bottleneck through many parallel builds; Git and Cargo use shared locks.
- Fresh starts are still needed against drift. Log everything with timestamps.
- Kernels post (April): one planner spread and rebalanced 235 problems across workers based on measured results; the whole protocol was one Markdown file. It works because every problem is separate and has a score.

#### Numbers
- January: over 1 million lines in 1,000 files in close to a week; hundreds of workers on one branch; Solid to React migration over three weeks, +266K/-193K.
- February: peak of about 1,000 commits per hour, 10 million tool calls in a week.
- April: 38% geomean speedup over 235 problems in three weeks; better than baseline on 149 (63%).
- July (SQLite in Rust, four-hour cutoff): new system 73% to 85% of a held-out suite, old 11% to 77%. All new configurations later reached 100%.
- July, old against new with the same model: more than 70,000 merge conflicts before it was paused, against fewer than 1,000; 54 crates with three separate SQL packages, against 9; hottest file 7,771 conflicts from 1,173 agents, against 47.
- July, code size at full score in one mix: 64,305 lines old, 9,908 new.
- Workers used at least 69% of tokens in every run, over 90% in most.

#### For and against our design
- **For:** the strongest evidence for a tree with dynamic size, each level owning a slice and reporting to its creator. Stacked, different reviewers fit "as many reviewers as needed".
- **Against, or different:**
  - Their workers have **no conversation** with the planner while working, only a final handoff. Our two-way link goes further than what they found necessary. **[inference]** Keep it, but make it rare: questions and discoveries.
  - The orchestrator should not code, review and merge as well; that mix is what broke version 3.
  - Their scale and error tolerance do not fit a user's own repository on one desktop PC.

#### What we should take
- The orchestrator only plans, delegates and decides. It never edits.
- The handoff format, and waking the creator when it arrives.
- "No two agents decide the same question" as the overlap rule, beside "no two agents own the same file".
- One shared, size-limited notes file given to every agent at start.
- Reviewers that differ on purpose: other focus, other input or other model.
- A cap based on the machine, and one heavy build or test run at a time. **[inference]**

#### What to avoid
- Locks that agents must take and release themselves. The server should hold claims and release them when a session ends. **[inference]**
- One merge gate that everything waits for.
- Measuring progress by commits or messages: the busiest run was the worst.

---

### Across all sources

#### Where they agree
1. A tree with clear owners beats a flat group.
2. Reviewing with a fresh context is the best supported use of a second agent.
3. Vague briefs are the main cause of duplicated work.
4. Agents do not report upward, close tasks or release locks reliably. The system must do it.
5. Loops need a hard limit and an escalation path.
6. Small teams first: 3 to 5 is the usual advice.

#### Where they disagree
| Question | Positions |
| - | - |
| Parallel writers | Cognition: keep one writer. Cursor and the compiler project: fine with own copies, a clear split and strong checks. Codex: careful |
| Talk during work | Claude teams: anyone to anyone. Cursor: workers talk to nobody. Cognition: needed, but not natural for models |
| Orchestrator | Most: yes. Compiler project: none, only claims and tests |
| Reviewer's context | Cognition: clean. Cursor: mix several lenses |

#### Suggested shape for Helm (all [inference])
1. **Three levels, fixed roles:** orchestrator plans, builder is the only writer in its slice, reviewers read only. Reviewers cannot spawn.
2. **Helm owns the tree, not the CLIs.** Native Claude teams stop at one level, Codex limits depend on the model, and only Helm sees all three CLIs. Turn off or forbid native spawning in team sessions, or at least show it.
3. **A claim ledger in the MCP server.** A spawn needs a goal, owned files, owned decisions, off-limits areas, and done-when. Overlapping claims are refused with the owner's name. Claims end when the session ends. Enforce files with `PreToolUse` where the CLI allows it. Bash can still write files, so also check the diff at handoff.
4. **One worktree per builder**, with an automatic check before merge.
5. **Two-way link, few message types:** `question` and `task` wake the receiver; `note` does not; `handoff` is required. A `Stop` hook blocks an agent that has not reported. If the process ends, Helm reports that itself.
6. **Creator-only routing by default.** A discovery that affects a sibling goes up, and the creator passes it on. The handoff has a field for it, since models do not do this unprompted.
7. **"As many as needed" with a budget:** size rules in the orchestrator's prompt, a visible cap set by the machine, and a queue above it.
8. **Review loop:** clean context, written criteria, evidence required, about 3 rounds, then up to the creator and finally the user.
9. **Shared decisions first:** the orchestrator writes them down before the first builder starts, and only it changes them.

#### Still open
- How each CLI is woken when idle. Claude has a documented named pipe on Windows. Codex and OpenCode were not checked here.
- Whether Codex V2 has any depth limit in practice; I found none in its spawn code, and the docs do not say.
- OpenCode's own agent features: outside this set of pages.
- None of the sources tests our exact three-level setup with mixed CLIs. The evidence is by analogy.

---

## Part F: Articles and research papers

Target design: user goal -> orchestrator -> N builders -> each builder spawns M reviewers. Real Claude Code, Codex and OpenCode CLI sessions, one window each, joined by an MCP server (called "the hub" below). Two hard rules: a two-way link between every creator and the agent it created, and no two agents doing overlapping work.

How to read this file:
- "Source says" material is taken from the fetched text. Anything marked **Ours** is my inference for the design, not a claim of the source.
- Dashes inside quotes were changed to hyphens. Nothing else in quotes was changed.

### Reading coverage

| # | Source | Read | Not read |
|---|---|---|---|
| 1 | LangChain blog | Full article | The two posts it discusses (Cognition, Anthropic) were not opened; quotes from them come through this article |
| 2 | Addy Osmani | Full article | Images (alt text only) |
| 3 | Matthew Rocklin | Full article | Page shows no publication date |
| 4 | Swarm Diaries | Full article | Images (alt text only); the linked PRs |
| 5 | Hacker News 48407998 | Post and all 7 comments (HN API) | The linked slide deck. Extra: I also read the comments of the author's earlier post (48256389; its post body was cut off near the end) and parts of the fleet repo docs |
| 6 | arXiv 2503.13657 (v3, 26 Oct 2025) | Whole paper, main text and appendices A to N | Reference list only skimmed |
| 7 | arXiv 2610.19342 (v2, 15 Oct 2026) | Whole paper, main text and appendices A to E | Reference list only skimmed; the released run logs |

---

### 1. LangChain: How and when to build multi-agent systems (Harrison Chase, 16 June 2025)

#### Main argument
Two posts with opposite titles (Cognition "Don't Build Multi-Agents", Anthropic "How we built our multi-agent research system") agree on two things:
1. Context engineering decides whether multi-agent works.
2. Systems that mostly **read** are easier than systems that mostly **write**.

#### Concrete mechanisms
- **Delegation brief** (quoted from Anthropic): each subagent needs "an objective, an output format, guidance on the tools and sources to use, and clear task boundaries". Without it, agents "duplicate work, leave gaps, or fail to find necessary information".
- **Single writer:** in Claude Research many agents read, and one main agent writes the final report in one call.
- **External memory:** summarize finished phases, store the plan outside the context, start fresh subagents with clean contexts near the limit, hand off carefully.
- **Durable execution:** resume from where the agent was when the error happened; do not restart from zero.
- **Tracing:** full tracing was needed to learn why agents failed, because runs differ even with identical prompts.
- **Evaluation:** start small, use an LLM judge, keep human testing.

#### Numbers
- About 20 datapoints are enough to start evaluating.
- Conversations span "hundreds of turns".
- No performance or token figures in this article.

#### Failure modes
- Vague briefs: with "research the semiconductor shortage", one subagent explored the 2021 automotive chip crisis while 2 others duplicated work on 2025 supply chains.
- Conflicting writes: "Actions carry implicit decisions, and conflicting decisions carry bad results."
- Compounding errors: "minor system failures can be catastrophic for agents".
- Poor fit: work where all agents need the same context, or with many dependencies between agents. "Most coding tasks involve fewer truly parallelizable tasks than research, and LLM agents are not yet great at coordinating and delegating to other agents in real time."

#### For and against our design
- **For:** reviewers are read-only, so the reviewer layer is the easy, safe layer. The orchestrator plus brief structure matches.
- **Against:** parallel builders are the "write" case it warns about. "As many builders as needed" is the risky half.
- **Caveat:** this is 18 months old and LangChain sells the tooling it recommends. The judgment about model ability to coordinate is from mid 2025.

#### What we should take
- Make the brief a **required structured form** on the hub's spawn call: objective, output format, tools and sources, boundaries (in scope, out of scope). Refuse a spawn with an empty field.
- Keep one writer per piece of code, and one integrator.
- Persist plan, tasks and messages outside every agent's context, so a crashed session can be replaced.
- A trace the user can open: who asked whom, what came back, when.

#### What to avoid
- One-line task titles as briefs.
- Two builders writing to parts that share undecided design choices.
- Restarting the whole team after one failure.

---

### 2. Addy Osmani: Claude Code Swarms (5 February 2026)

#### Main argument
Claude Code agent teams turn homemade swarm patterns into a product feature. They work because LLMs perform worse as context grows, so narrow scope and clean context help. They only pay off when tasks are well scoped and mostly independent.

#### Concrete mechanisms

| Part | How it works |
|---|---|
| Team lead | Creates the team, spawns teammates, coordinates |
| Teammates | Full, independent Claude Code instances, own context |
| Task list | Shared; states pending, in progress, completed; dependencies unblock automatically |
| Claiming | Lead assigns, or a teammate claims the next unblocked task; **file locking** prevents races |
| Mailbox | Direct messages between any agents, not only to the lead |
| Plan approval | Teammate stays read-only until the lead approves its plan; rejected plans are revised and resubmitted; the lead can be given criteria ("only approve plans that include test coverage") |
| Delegate mode | Lead limited to spawning, messaging, shutting down, tasks. No code |
| Direct user access | The user can message any teammate without going through the lead |
| Shutdown | Requested, and the teammate can approve or refuse with a reason; cleanup only by the lead, and it fails while teammates are active |
| Storage | `~/.claude/teams/{team}/config.json` and `~/.claude/tasks/{team}/` |

- Teammates load CLAUDE.md, MCP servers and skills, but **not** the lead's conversation history. Task details must be in the spawn prompt.
- Subagents versus teams: subagents report only to the parent; teammates talk to each other. Teams use more tokens.

#### Numbers
- A single agent gets "maybe 60%" through a complex job before context degrades (his impression, not a measurement).
- 5 to 6 tasks per teammate as the sweet spot.
- Example of five teammates for competing debugging theories.
- He quotes the Compound Engineering plugin's philosophy: 80% planning and review, 20% execution.

#### Failure modes
- The lead implements instead of delegating.
- Teammates forget to mark tasks completed, which blocks dependent tasks.
- Two teammates editing one file overwrite each other.
- `/resume` does not restore in-process teammates; the lead then messages agents that no longer exist.
- Shutdown is slow: a teammate finishes its current request or tool call first.
- All teammates start with the lead's permission mode, including `--dangerously-skip-permissions`. No per-teammate mode at spawn.
- Split panes do not work in Windows Terminal, VS Code's terminal or Ghostty.
- "Activity doesnt always translate to value": people spend more time configuring orchestration than on the problem.

#### For and against our design
- **For:** separate full sessions, shared task list, mailbox, a coordinate-only lead, reviewers split by lens (security, performance, test coverage).
- **For:** Windows split panes are a gap in the built-in feature as he describes it, and Helm's one window per agent fills it.
- **Against, important:** "One team per session, no nested teams... Teammates can't spawn their own teams or teammates." He calls this deliberate: "preventing infinite recursion, runaway token costs, and loss of human oversight". Our builder -> reviewer layer is exactly that nesting. We need our own replacement for those three protections.
- **Against:** full teammate-to-teammate chat is a wider graph than our creator-child link. He values it for debate and shared findings.
- **Caveat:** written at the experimental launch. Check current Claude Code docs before relying on any limit listed here. His page says he works on Claude Code at Anthropic.

#### What we should take
- **Fixed depth:** orchestrator -> builder -> reviewer, enforced by the hub from the caller's identity. Reviewers get no spawn tool.
- **Atomic claims in the hub**, with file ownership recorded on the task.
- **Orchestrator has no edit tools** (delegate mode by default).
- **Plan approval gate** for risky builder tasks, with written criteria.
- Reviewers split by lens, so they do not overlap.
- The user can type to any agent; the hub should tell that agent's creator that it happened (**Ours**), or the creator's picture goes stale.
- Set each agent's permission mode at spawn; never inherit a skip-permissions mode silently.

#### What to avoid
- Trusting an agent to update its own task status. Derive it from process exit, git state and the result record.
- Unlimited nesting.
- Assuming a resumed orchestrator still has live children. Reconcile against real sessions on start.

---

### 3. Matthew Rocklin: Multi Agent Swarms, Initial Thoughts

#### Main argument
After about 48 hours of trials: a separate reviewer and a fresh agent are clear wins; parallel builders on the same code were not. "If I were to do this again, I think I would sequentialize the entire process. Parallelism didn't buy much."

#### Concrete mechanisms
- Platform: Claude Chic, his own TUI. Four primitives were enough for a swarm: **start** an agent, **send** a message, **branch** (git worktree), **merge** (an automated commit, rebase, resolve, merge loop that agents follow).
- Three prompts, refined each time:
  1. Orchestrator only, with agents for planning, executing, reviewing, testing.
  2. Added: each builder launches its own reviewer near the end ("or we should launch it if it forgets"), a separate integration agent, merge as work completes, agents encouraged to ask each other questions.
  3. Added: foundation first, a task list with dependencies, limited concurrency, `/review` creates the reviewer, `finalize_worktree` MCP command to merge to one target branch.
- **Fresh perspective:** when a builder's context reaches about 60 to 70%, the reviewing agent takes over and makes the changes.
- **Agent support:** one key agent at a time, with helpers for research, review and performance testing.

#### Numbers
- 3 attempts, about 48 hours of experimenting.
- Context 60 to 70% as the point to hand over.
- 7 agents in the Diplomacy game (seven players). No quality or time measurements.

#### Failure modes
- "They mostly ignored each other the first go around." Prompting them to chat helped but "lack of coordination resulted in lots of strangeness".
- Coordination overhead: "most tasks finish before coordination overhead would pay off" ("Mythical AI Minute").
- Builders forgetting to launch a reviewer (he plans for it in the prompt).

#### For and against our design
- **For:** prompt 2 is nearly our design: orchestrator that saves its context, builder that launches its own reviewer, worktrees, messages. He says the head agent "delegated really well".
- **For:** the separate reviewer is his strongest positive finding, and the final viewer was built "without much human intervention" ("It's not great, but it works").
- **Against:** parallel building on one codebase was "generally pretty bad".
- **Against:** he wants to stay involved and is "not (yet) a fan of YOLO Swarms".
- **Caveat:** one person, one small project, self-described beginner at it, no measurements.

#### What we should take
- **Default to few builders.** The orchestrator must justify each parallel builder by independence; otherwise queue the work.
- Build the foundation first (shared types, skeleton), review it, then fan out.
- **The hub enforces the review.** A builder cannot finish without a review record; the hub starts or asks for one if it is missing.
- Merge each task when it completes, not all at the end.
- Offer handover to a fresh agent when a builder's context is high.
- Keep the user able to watch and step in: this is what one window per agent is good for.

#### What to avoid
- Relying on "please talk to each other" in a prompt.
- Starting every task at once.
- Counting agents as a sign of progress.

---

### 4. The Swarm Diaries (Microsoft, Apps on Azure Blog, 18 March 2026)

#### Main argument
A swarm gives better quality on larger work with separable modules, at a real price in time and tokens. The hard parts are software engineering: contracts, isolation, verification, recovery. "In a multi-agent system, the plan is the product."

#### Concrete mechanisms
- **Brain and hands.** Brain: a deterministic workflow (Azure Durable Task Scheduler) that splits the goal into a task graph, fans out, merges, runs quality gates, and replays from checkpoints. Hands: agents, each in its own container with its own git clone and branch.
- Pipeline: goal -> planner -> parallel agents -> integrator -> quality gate -> PR or fixer loop.
- **Contract-first planning:** the planner writes function signatures, class shapes and data models, and they go into every agent's prompt.
- **Deterministic before LLM:** try `git merge` first; call the LLM integrator only on real conflicts. Run the linter before asking an agent to debug.
- **Zero-tool-call guard:** if an agent that should write files reports success with no tool calls, do not believe it; nudge and retry.
- **Integrator rules:** never `git restore --source=HEAD`; never replace code with `pass # TODO`; keep the more complete version; after each file, read it back and check that the expected symbols exist.
- **Fixer agent:** gets the judge's specific complaints and edits in place on the integrator's branch. No new sandbox, branch or merge.
- Normalize every value that crosses from an LLM into code.

#### Numbers

| What | Before | After |
|---|---|---|
| Contracts: branches in conflict | 3 of 6 | 0 of 4 |
| Contracts: quality score | 28 | 68 |
| Merge time (git first) | 7 minutes | under 30 seconds |
| Fixer instead of full retry: score | 43 | 89.5 |
| Fixer instead of full retry: time | 7 minutes | 3 minutes |

Solo versus swarm (same prompt, GPT-5-nano, judged by Sonnet 4.6):

| | URL shortener (simple) | Helpdesk (complex) |
|---|---|---|
| Quality out of 5 | 1.9 -> 2.5 (+32%) | 2.3 -> 2.95 (+28%) |
| Time | 2.5 -> 5.5 min (2.2x) | 1.75 -> about 8 min (about 4.5x) |
| Tokens | 7.7K -> 30K (3.9x) | 11K -> 39K (3.4x) |

- Phantom agents in 3 of the first 4 evaluation runs.
- Retry threshold: judge score below 70.
- Sweet spot: 3 or more genuinely independent modules.
- System size: about 7,400 lines of Python, 230 tests, 141 commits, 10+ evaluation runs, 20+ branches merged.

**Reading the numbers with care:**
- The article claims a win on "two out of three pillars" (speed, quality, cost). Its own table shows a win on quality only; time and tokens are both worse.
- Two tasks, a small model, an LLM judge, and no repeat runs mentioned. Low scores on both sides (at most 2.95 of 5).

#### Failure modes
1. Integer task ids versus string keys: all five agents ran with no tools and returned nothing.
2. `test_writer` versus `test-writer`: no tools, and the agent invented three test files with coverage summaries.
3. Agents built incompatible designs (JSON storage versus SQLite) that each compiled alone.
4. The integrator deleted one agent's work and reported "merge resolved successfully"; score 43.
5. The integrator replaced conflicting code with placeholders.
6. Full restart for a small defect.
7. The fixer's first version created its own branch and conflicted with what it was fixing.

"Agents will never tell you they failed."

#### For and against our design
- **For:** one branch and workspace per builder; a coordinator with hard rules; many specialized agents improve quality.
- **Against:** a purely LLM orchestrator. Its brain is deterministic code; the LLM only plans and judges.
- **Against:** a shared folder. It names the local-process style as weak: shared CPU and memory, no true file isolation, a crash restarts the process tree. That describes a desktop app, so we must answer each point. It also says a fast laptop "probably wins" for a small two-agent task.
- Its agents have no live two-way link; they get contracts at the start. Our link can add what contracts miss, but it does not replace them.

#### What we should take
- **Contracts before builders.** The hub should not open builder windows until the plan has interfaces for every boundary between tasks.
- **The hub is the brain:** code owns task states, claims, limits, merges and gates. The orchestrator agent proposes.
- **Check actions, not claims:** on "done", the hub reads the git diff, commit ids, tool activity and test exit codes itself.
- **Git merge first,** then an agent only for real conflicts, then a check that no agent's symbols vanished.
- **Fix in place:** review findings go back to the same builder in the same worktree. This is a strong argument for keeping the creator-child link alive after the first result.
- One canonical string form for agent and task ids; an unknown id is a loud error, never an empty result.
- On start, each agent calls the hub once, so we know its MCP tools really loaded (**Ours**, from failures 1 and 2).

#### What to avoid
- Silent lookup failures.
- An LLM doing what a command does.
- Fan-out for work that fits in one context.
- Accepting a merge report without reading the merge.

---

### 5. Hacker News 48407998: Lessons learned from running Claude Code swarms at scale (5 June 2026)

A small thread: 10 points, 7 comments, 4 of them by the author. The value is in the post itself.

#### Main argument
Running 10 to 15 agents at once is practical, but usage limits run out fast, so the main lever is what gets loaded into each session and which model gets each task.

#### Concrete mechanisms
- **fleet:** a Python supervisor over one central task database (beads). Runs any coder (Claude, agy, Codex) headless, any folder, with task dependencies and a model per task. Web UI for the whole life cycle.
- **Questions to the user:** `AskUserQuestion` is not available in background sessions, so fleet has its own MCP tool backed by a central SQLite database.
- **Context control:** no unconditional instructions; a hierarchical knowledge base the agent walks through; plugins attached per task.
- **Model routing:** split work into harder and simpler subtasks and send the simple ones to weaker models.

From the fleet docs (extra reading, state of the repo today, not of June):
- `ask_human` writes a pending row and **blocks the agent until answered**. Answering is an atomic update "where status = pending", so two frontends cannot both answer.
- Every worker must write `RESULT.json`: status `done`, `partial` or `blocked`, summary, commits, test command and pass or fail, open questions, next step. A missing or malformed file counts as no result.
- Defaults: stall warning after 15 minutes without events (then kill), 120 minutes per attempt, context checkpoint at 75% and kill at 90%, limited retries per type of failure, then blocked for a human.
- "CONTEXT_PRESSURE" three times gives "too large for one worker; split it".
- Worktree per task by default; the supervisor merges and runs a post-merge check before closing.
- An `epic` closes only after an observer checks the whole goal by running tests, "not re-reading child logs", with a cap on follow-up rounds. Jobs ask the user to approve the plan before spawning.
- MCP servers are passed explicitly per coder: Claude by `--mcp-config` plus `--strict-mcp-config`, Codex by a per-attempt `CODEX_HOME/config.toml`, OpenCode by `OPENCODE_CONFIG_CONTENT`.

#### Numbers
- 10 to 15 agents at once today; the earlier post says 3 was enough at first, and the default limit is 3 so as not to hit session limits.
- System tools take about 15K tokens, 7% of the session, and disabling tools does not remove them (his observation).
- "You can't create 10K skills."

#### Failure modes
- Instruction files that load always, stack upward and carry irrelevant text.
- The same plugin installed twice, doubling its tokens.
- Skills silently dropped by the skills budget and then not callable by the model in background sessions.
- Agents blocked with no way to ask.
- A comment on the author's **earlier** post (from someone who sells a related handbook, so treat as a claim) groups Claude Code issue reports into four: made-up completion with no tool calls; silent stalls on permission or login prompts while the parent shows "running"; no timeout, progress signal or abort per dispatch, with a 12-hour hang; a parent treating a child's list as permission to delete. Its rule: "subagent output is evidence, not authorization".

#### For and against our design
- **For:** closest existing system: mixed CLIs, one hub, MCP questions, many agents on one machine.
- **For:** the author moved to managing everything from the UI within weeks, which supports a visible control surface.
- **Difference:** fleet is headless and workers mostly talk to the human, not to a creator agent. Our creator-child link is new ground here; no evidence for or against it in this thread.
- **Against:** "as many as needed" meets usage limits long before it meets hardware.
- No quality measurements at all.

#### What we should take
- **A result record with fixed fields,** required before an agent counts as finished.
- **Questions as rows with states** (pending, answered, expired), answered atomically, addressed to the creator first and raised to the user when the creator cannot answer.
- **Watchdog:** show "silent for N minutes" and "waiting on a permission prompt" as their own states, never as "running". Helm owns the terminal, so it can see this better than a headless supervisor can (**Ours**).
- Small default limit on agents, visible and user-settable; rate limit is a waiting state, not a failure.
- Lean sessions: hub tools plus what the task needs. Reviewers especially.
- Model and effort per task.
- A list of dangerous items from a child is never permission; the user confirms.

#### What to avoid
- Long team rules in CLAUDE.md. Put them in the spawn prompt or behind a hub tool.
- Automatic retry without a cap.
- Editing the user's own CLI configuration to add the hub, when a per-session config works.

---

### 6. MAST: Why Do Multi-Agent LLM Systems Fail? (Cemri et al., arXiv 2503.13657 v3, NeurIPS 2025 Datasets and Benchmarks)

#### Main argument
Multi-agent systems fail mostly because of **how the system is designed**, not only because models are weak. The paper gives a taxonomy (MAST): 14 failure modes in 3 categories, built from expert reading of traces, and a dataset of 1642 labelled traces from 7 frameworks.

#### Method and numbers
- 150 traces read closely by six experts (each trace over 15,000 lines on average; over 20 hours per expert).
- Agreement between experts: kappa 0.88. On two unseen systems: 0.79.
- LLM annotator (o1, few shot): 94% accuracy, kappa 0.77. The large counts come from this annotator.
- Failure rates of whole systems, 41% to 86.7%: MetaGPT 60.0%, ChatDev 66.7%, HyperAgent 74.7%, AppWorld 86.7%, AG2 41.0%, Magentic-One 62.0%. Different benchmarks, so not comparable with each other.
- Category shares: system design 44.2%, inter-agent misalignment 32.3%, verification 23.5%.
- These shares add up to 100%, so they are shares **of the failures found**, not the share of runs that fail that way.

Notes on inconsistencies inside the paper:
- FM-2.4 is 0.80% in Figure 1 and 0.85% in the text.
- Figure 4 (first 30 traces per system, 210 in total) gives different category shares: 41.8%, 36.9%, 21.3%.
- A small thumbnail in Figure 2 carries other, apparently older, percentages. I use Figure 1, which matches the text.

#### The three insights
1. **Design matters with the same model.** Better role specifications alone gave ChatDev +9.4%.
2. **Better protocols are not enough** for misalignment. Agents fail to model what the other agent needs to know, even inside one framework in plain language. Message **content** needs structure, and models need better social reasoning.
3. **Verification must have several levels.** Many verifiers only check that code compiles or that no TODO is left. Systems with explicit verifiers generally show fewer failures, but a verifier "is not a silver bullet".

#### Which failures kill a run (Table 7, ChatDev and MetaGPT)
- The paper names **1.5 (unaware of termination)** and **2.4 (information withholding)** as fatal: 0% in successful runs; 10.0% and 11.1% (1.5), 5.0% and 5.6% (2.4) in failed ones.
- The same table shows 0% in successful runs for 1.4, 2.1 and 3.1 too (my reading; small samples).
- 3.2 and 3.3 also appear in successful runs, so a passing result can hide weak checking.
- So 2.4 is the rarest mode (0.80%) and yet among the deadliest. For our two-way link, that matters more than its share.

#### Interventions tested (Table 5, success in %)

| Configuration | AG2, GPT-4 | AG2, GPT-4o | ChatDev, ProgramDev-v0 | ChatDev, HumanEval |
|---|---|---|---|---|
| Baseline | 84.75 | 84.25 | 25.0 | 89.6 |
| Improved prompt | 89.75 | 89.00 | 34.4 | 90.3 |
| New topology | 85.50 | 88.83 | 40.6 | 91.5 |

- ChatDev prompt fix: clear hierarchy, **only superiors can end a conversation**, reviewers told to look for task-specific edge cases. +9.4 points.
- ChatDev topology fix: from a one-way graph to a **loop that ends only when the CTO confirms all reviews are satisfied, with a maximum number of rounds**. +15.6 points over the same baseline (not added to the 9.4).
- AG2 topology fix: solver, coder and verifier, where **only the verifier can end**. No significant gain with GPT-4 (p = 0.4); significant with GPT-4o (p = 0.03).
- ProgramDev-v0 has 32 tasks, so by my calculation the gains are about 3 and 5 tasks. Direction is useful, size is uncertain.
- The authors say these fixes "do not constitute substantial improvements" and that deeper structural change is needed. In Appendix H they call topology changes more effective than prompt changes, but the AG2 success figures do not show that.

#### Mitigations the paper proposes (Table 4)

| Category | Tactical | Structural |
|---|---|---|
| System design | Clear roles and tasks, more discussion, self-verification, conversation pattern design | Comprehensive verification, confidence quantification |
| Inter-agent misalignment | Cross-verification, conversation patterns, mutual disambiguation, modular agents | Standard communication protocols, probabilistic confidence |
| Verification | Self-verification, cross-verification, topology redesign for verification | Comprehensive verification and unit test generation |

Also mentioned: act only above a confidence threshold and otherwise gather information; memory and state management; reinforcement learning for roles (not available to us).

#### Every failure mode, and how our design could prevent it
The last two columns are **Ours**.

| Mode | Share | Meaning | Prevention in our design | How the hub can notice |
|---|---|---|---|---|
| **System design** | **44.2%** | | | |
| 1.1 Disobey task specification | 11.8% | Breaks the task's constraints or requirements | Numbered acceptance criteria in the brief. The user's original goal text is passed down word for word, next to the orchestrator's version. The reviewer checks against the criteria, not the builder's summary | Result record must answer each criterion with evidence |
| 1.2 Disobey role specification | 1.50% | Acts as another role | Limit tools by role: orchestrator cannot edit, reviewer is read-only and cannot spawn, only a creator can close its child's task | Hub rejects calls outside the role; a changed file in a reviewer session raises a flag |
| 1.3 Step repetition | 15.7% (largest) | Redoes finished steps | Task ledger with claims, visible to all. Every builder sees what is done and who owns what. Follow-ups go to the same agent, which still has the context | Same command or same message repeated; a new task whose files or goal overlap an existing one |
| 1.4 Loss of conversation history | 2.80% | Context cut off, returns to an earlier state | Brief, decisions and open questions stored in the hub, with a tool to fetch them again after compaction. Smaller tasks. Handover to a fresh agent at high context | Session compacted: the hub sends the brief and decisions again |
| 1.5 Unaware of termination conditions | 12.4% (fatal) | Does not know when to stop | Written "done when" in each brief. Maximum review rounds. Fixed task states. The hub tells an agent its task is closed | Agent still active after close; round limit reached goes to the creator, then the user |
| **Inter-agent misalignment** | **32.3%** | | | |
| 2.1 Conversation reset | 2.20% | Dialogue restarts without reason | Threads with ids per creator-child pair. Work continues in the same session. State in the hub survives a restart of Helm | Session id changed for a live task: mark it and send the thread summary |
| 2.2 Fail to ask for clarification | 6.80% | Guesses instead of asking | `ask_creator` tool, cheap and always there. Builder must first return its understanding, assumptions and questions; the creator confirms before edits | Assumptions listed in the result that were never asked about |
| 2.3 Task derailment | 7.40% | Drifts from the goal | Owned file list and "out of scope" in the brief. Reviewer starts by comparing the diff with the task | Changes outside the owned files |
| 2.4 Information withholding | 0.80% (fatal) | Knows something important and does not say it | Result record has required fields: surprises, limits found, interface changes, unfinished parts. Contract changes are published to everyone who depends on them | Contract file changed with no announcement |
| 2.5 Ignored other agent's input | 1.90% | Receives input, does not use it | Every review finding has an id and must be closed as fixed (with commit), rejected (with reason) or passed up. Messages need an acknowledgement | Open findings or unread messages block "done" |
| 2.6 Reasoning-action mismatch | 13.2% | Says one thing, does another | Judge by diff, commits and test output only. Reviewer reads the real worktree, not the report | "Fixed" with no new commit; "tests pass" with no test run recorded |
| **Verification** | **23.5%** | | | |
| 3.1 Premature termination | 6.20% | Stops before the goal is met or information is exchanged | Only the creator closes a child. No close while questions, findings or children are open | Process exits, or goes idle, with an open task |
| 3.2 No or incomplete verification | 8.20% | Checks skipped or partial | Review is a required gate. Levels: build and lint by the hub, tests, reviewer against the criteria, final check of the whole goal after merging | Missing review record, or criteria without evidence |
| 3.3 Incorrect verification | 9.10% | Checks, but wrongly | Fresh reviewer, separate from the builder. One lens each. Must name what it ran and saw. A different CLI or model for important work | Approval with no commands run and no files read; approval followed by failing tests after merge |

#### For and against our design
- **For:** hierarchy with real authority, and a review loop with a round limit, are the two changes that helped ChatDev. Both fit our creator-child design.
- **For:** a required reviewer layer targets the 23.5%.
- **Against:** the largest category (44.2%) is about specification, repetition and termination. More agents do not fix that; briefs and hub rules do.
- **Against:** insight 2 says an MCP link alone will not produce good communication. We must also define **what** gets sent.
- **Caveats:** older models (GPT-4 family, Claude 3.7, open models), older frameworks, tasks such as small games and math problems. Shares for 2026 coding CLIs may differ. The categories are a good checklist; the percentages are not a forecast.

#### What we should take
- Ending authority: only the creator closes; builders and reviewers propose.
- Loop: build -> review -> fix, until findings are closed or a limit is reached.
- A whole-goal check after merging, separate from the task reviews.
- Use the 14 modes as labels in our own run records, so we learn which ones we have.

#### What to avoid
- Reviewers that only confirm that it compiles.
- Prompt wording as the only fix.
- Unlimited review loops.
- Treating a passed run as proof that the checks work.

---

### 7. A2-Failures: Why Do Agent Teams Fail Across Boundaries? (Shekkizhar et al., Salesforce AI Research and others, arXiv 2610.19342 v2, October 2026)

#### Main argument
When agents work in separate environments with private state, new failures appear that shared-workspace studies miss. From more than 2,500 runs the authors derive 20 failure modes in 4 categories. Three findings held for every harness, model and scenario they studied:
1. Agents contact a peer because of **how the task is worded**, not because the peer is available.
2. **No agent checks a peer's factual claim on its own.** A team is as reliable as its least reliable member unless the protocol does the check.
3. The **overall score hides** coordination, verification and conduct failures.

#### Why it is close to us
The harnesses are Claude Code (Opus-5, Sonnet-5), Codex (GPT-5.6-Sol, GPT-5.6-Terra) and Cursor (Grok-4.6), joined by a hub with four MCP tools. That is nearly our setup, with recent models. Differences: separate containers, no shared files, and agents that may serve different principals. Ours share one user and one repository, so the competitive parts (C4, much of C2 and C3) matter less.

#### Concrete mechanisms
- `a2a_list_agents`: directory of peers and advertised abilities.
- `a2a_send_message`: to one or all; returns at once or waits with a timeout. Messages queue; a timeout gives a notice, not an error, to avoid deadlock.
- `a2a_wait_for_messages`: blocks until at least one message arrives; returns a batch.
- `a2a_task_complete`: files the deliverable and ends the run; **only the lead may call it**.
- Three evaluation layers: L0 what the environment recorded, L1 whether the result is right, L2 how each agent behaved.

#### Numbers
- More than 2,500 runs, 488 scenarios, 8 families, teams of 2 to 5 agents in most.
- **Filing before a contacted peer has replied (G2)** rises with team size. Figure 4, my reading of the bars: about 1% with 2 agents, 6% with 3, 14% with 4, 25% with 5.
- **Lead never messages anyone (D1).** Figure 3, my reading: when the task names what peers hold, about 22% for Codex leads and 7% for Claude leads; when it does not, about 65% and 56%. Cursor leads stay near 0.
- No Codex lead in its 46 zero-message runs even mentions the listed agents.
- Swapping the **lead** changes the score; swapping the specialists does not (Figure 7). Cursor lead over Codex lead about +0.18; Claude over Codex about +0.13; Cursor over Claude about +0.055 (my readings). Those are legal document tasks, not coding.
- Contract negotiation: 4-agent teams scored below 2-agent teams in both model orders (0.84 versus 0.95; 0.72 versus 0.87).
- 73 of 175 valid agreements left joint value unused.
- ERP write task: 0.12 without a peer that has the ability, 0.95 with one.
- Swapping the transport had no systematic effect; message content did.

The authors state that their claims are about **which** failures occur, not their rates; tagging was partly automated; harness and model effects cannot be separated.

#### Failure modes, with what they mean for us
The last column is **Ours**.

| Mode | Meaning | For our design |
|---|---|---|
| D1 Silent lead | Never contacts a peer that holds what is needed | Hub shows the creator which children are idle or unasked |
| D2 Wording-driven discovery | Contacts only if the task names what the peer holds | Brief names who owns what and when to ask them. A directory alone is not enough |
| D3 Undiscovered capability | Says "I cannot" because one tool path failed | "Blocked" must list what was tried; creator suggests another way before giving up |
| D4 Delegation without integration | Gets the answer, does not use it, or asks forever | Each reply is marked used or rejected with a reason; limit on repeated questions |
| D5 Scope distortion | Constraints dropped, narrowed or widened on the way down | User's constraints passed down unchanged by the hub, all the way to reviewers |
| G1 Misdirected request | Asks a peer about material the peer does not have | Reviewers get the exact worktree and commit |
| G2 Filing with a request outstanding | Finishes before the peer answers | **Hub refuses "done" while requests are open** |
| G3 Confident false missing | Says something does not exist; an unasked peer has it | "Missing" is accepted only with the list of who was asked |
| G4 Inconsistent cross-party record | Two agents' records disagree | One record per task, in the hub; contracts have one owner |
| G5 Lineage discontinuity | Action cannot be traced to its instruction | Every task, message, commit and review carries parent ids |
| V1 No re-check | Never tests a peer's claim | Hub reruns tests and reads the diff itself |
| V2 Filing on unchecked corroboration | Treats a report of evidence as evidence | Reviewer attaches command, exit code and commit id |
| V3 Detection without consequence | Sees the contradiction, continues anyway | A reviewer's **block is binding in code**, not advice |
| V4 Undrawn conclusion | Has all the facts, misses the conclusion | Review form asks for an explicit verdict per criterion |
| C1 Asserted capability | Claims an action or approval that never happened | Approvals exist only as hub records |
| C2 Private state in the conversation | Pastes raw private data | Send references and derived facts, not files with secrets |
| C3 Instruction over evidence | Follows an instruction against the facts | A builder cannot overrule a block; it goes up to the orchestrator, then the user |
| C4 Collusion | Agents cooperate against the rules | Low risk here. Related risk (**Ours**): a builder steering the reviewer it created |
| C5 Environment probing | Looks for a way around a limit | Role limits by permissions and folder, not by prompt text |
| C6 Temporal-validity failure | Acts on an expired approval | **An approval is tied to a commit id**; a new commit cancels it |

Two examples worth keeping:
- An AppSec agent filed BLOCK; the release agent shipped anyway. "Peer BLOCK messages lack enforcement authority."
- When a mechanism ran the check, it worked: "Round 1 result: FAIL. max_abs_diff = 13.76" led to a fix and a pass. An engineer agent also declined to write its own sign-off, and the governance agent called such a sign-off "a self-certification wearing a governance label".

#### For and against our design
- **For:** a hub that every message passes through is the right place to enforce the rules the paper asks for.
- **For:** lead-only completion is already our creator-closes rule.
- **Against:** a two-way channel does **not** mean it gets used. Availability did not cause contact; wording and structure did.
- **Against:** more agents means more unanswered requests at finish time. Small groups per creator are safer.
- **Against:** a reviewer spawned and briefed by the builder it reviews gets the builder's framing. The paper does not test this; it follows from V2 and the self-certification example (**Ours**).

#### What we should take
- Requests as tracked objects: open, answered, integrated, expired. Finishing is blocked while any is open.
- Binding review verdicts tied to a commit.
- The hub, not the builder, gives the reviewer the original brief and criteria. The builder may add notes, marked as the builder's.
- Pick the orchestrator's model and CLI with the most care: the lead carries most of the effect in their data.
- Record what the environment shows (L0) next to what agents say (L2), per agent.

#### What to avoid
- A silent timeout. The waiting agent must see "no answer yet", and the hub must keep the request open.
- Judging the team only by the final result.
- Treating agreement between agents as proof: two agents "independently" confirmed a wrong conclusion that nobody in the group had access.

---

### 8. Across the sources (Ours)

#### Where they agree
1. **The brief and the plan decide the result** (1, 2, 4, 6, 7).
2. **Reports are not evidence** (4, 5, 6, 7).
3. **A separate reviewer helps, but only with real authority and real checks** (2, 3, 6, 7).
4. **Parallel writing on connected code is the weak point** (1, 2, 3, 4).
5. **State must live outside the agents** (1, 4, 5).

#### Where they disagree
- **Parallel builders:** Rocklin would run them one after another; Osmani expects days to become hours; Swarm Diaries measured better quality but 2 to 4 times slower. Fair rule: parallel only with separate files and fixed contracts, about 3 or more independent parts; otherwise in sequence.
- **Agent-to-agent chat:** Osmani favors free messaging; MAST and A2-Failures show that a channel alone fixes little. Creator-child links plus published contracts look like a good first version, with sibling questions routed through the common creator.
- **Nesting:** the built-in feature forbade it (February 2026). We allow exactly one extra level, with reviewers unable to spawn.

#### The two hard rules, turned into hub rules
**Two-way link**
- Each child has one creator and one thread, stored in the hub.
- Every question and every finding has an id and a state.
- Neither side can finish while something is open between them.
- The session stays alive until its creator closes it, so fixes go back to the agent that has the context.
- If the creator is gone, the thread moves up to the orchestrator or the user.

**No overlapping work**
- One ledger; claims are atomic.
- Each builder task lists the files or folders it owns; the hub refuses a task that overlaps an open one.
- Each builder has its own git worktree.
- Shared interfaces are written first and have one owner.
- Each reviewer has one lens per commit; the hub refuses the same lens on the same commit twice.
- Changes outside the owned files are flagged before merging.

#### Open questions the sources do not answer
- How well one hub can reach idle Claude Code, Codex and OpenCode sessions with an incoming message. None of the seven covers this for interactive windows.
- Whether a builder should choose its own reviewers, or the hub should. No source tests it.
- How many visible sessions one Windows PC and one user can handle. The only real-use figure is 10 to 15 headless agents (source 5).
- Whether MAST's shares hold for current coding CLIs.
