# A team that grows: several builders, each with its own reviewers

> **Note, 2026-12-29:** this is a dated record, kept as it was written. This is still the base for a team with several builders, but not for its look or its defaults. The Team tree became a map, and working without asking covers every agent and is on at first ([2026-12-28](2026-12-28-team-map-design.md)). Pause and a next goal came with [2026-12-26](2026-12-26-team-pause-stay-nova-design.md). The rules are in [part 323](../../../page/script/323-team-rules.js), the engine in [part 3241](../../../page/script/3241-a-team-with-several-builders.js), the Git work in [team_git.rs](../../../src-tauri/src/team_git.rs). Steps: [the plan](../plans/2026-12-25-dynamic-team.md).

Date: 2026-12-25. Approved by the user the same day. Mockups: `mockups/round95/` (A, the Team tree, and `start-window.html`). Findings behind it:
`docs/research/2026-12-25-agent-teams-findings.md`. Builds on `2026-12-24-team-flow-design.md` and
`2026-12-24-team-reliability-design.md`; what is not named here stays as it is.

## Why

The user gives a goal and wants it reached with as little of their time as possible, and wants to see at any moment what
each agent does. Today one builder does the tasks one after another.

## What the user decided

- The orchestrator opens as many builders as the goal needs. A builder opens the reviewers its work needs.
- Whoever opens an agent and that agent can always talk both ways. A reviewer can also reach the orchestrator.
- No two agents do the same work.
- Builders work in git worktrees. A switch when starting a team, "Allow multiple builders", turns this on. Off: the
  team of today.
- A git reviewer does the merge, and opens only when changes clash.
- By default at most 3 builders, 1 reviewer for each and 8 agents in all, with the orchestrator. More wait for a place.
  With the switch on, the start window has "Team size": Default (these numbers, as one line) or Custom, which opens the
  three numbers. When they do not fit the whole number, it says that some will wait.
- The view is A, the Team tree: the orchestrator left, the tree with every agent's step in the middle, the window of the
  chosen agent right.
- "Builders do not ask for permission" is offered, off at first. A worktree is a separate folder, not a wall: a command
  could still reach outside it, and the start window says so.
- The name is Orchestrator, in place of Manager, everywhere in Helm.
- The switch is also the user's yes for the team to open its own agents, up to those numbers. A push still needs a click.
- Reaching the goal comes first, with as little asking as possible, and every agent's step is clear.
- An agent that made a mockup or needs the user stops until the user answers. Only that agent stops. The one that opened
  it is told.

## The agents

| | Opened by | Opens | Changes files | Talks to |
|---|---|---|---|---|
| Orchestrator | the user | builders | no | the user, its builders, every reviewer |
| Builder | orchestrator | its reviewers | in its own worktree | orchestrator, its reviewers |
| Reviewer | its builder | nobody | no | its builder, orchestrator |
| Git reviewer | Helm, on a clash | nobody | in the merge worktree | orchestrator, the builders whose changes clash |

Helm keeps who opened whom, and checks every call against it. An agent never says itself who it is or what it may do.

## Steps

Each agent always has exactly one step, and Helm sets it from what really happened, never from what the agent says.

| Agent | Steps |
|---|---|
| Orchestrator | Reading the project, Planning, Watching, Deciding, Finishing |
| Builder | Waiting for a place, Getting ready, Building, Checking, In review (round 1 of 3), Fixing, Merging, Merged |
| Reviewer | Waiting for a place, Reading, Reported |
| Git reviewer | Solving a clash, Checking the result, Done |
| Any | Waits for you, Waits for an answer, Stopped |

## From goal to done

1. **Plan.** The orchestrator reads the project and calls `set_plan`: the tasks, for each the files or folders it owns,
   what it needs first and when it is done, and the decisions all builders share (names, formats, how parts connect). It
   uses several builders only for parts that do not depend on each other. A small goal gets one builder.
2. **Open builders.** Helm checks the plan and opens a builder for each task that can start, in the plan's order. The
   others wait for a place, or for the task they need.
3. **Build.** Each builder gets its task, its files, the shared decisions, and who owns what else.
4. **Check.** On `finish_work` Helm runs the project's check in that worktree. A failed check goes back to the builder.
5. **Review.** The builder calls `open_reviewers` with what to look at: one reviewer by default, up to the number the
   user chose, each with a different thing. Helm gives
   each reviewer the original task and the exact version. Findings go to the builder, and as a line to the orchestrator.
   The builder must open at least one. A fix is a new version, and the same reviewers look at it again.
6. **Merge.** Approved work goes into the merge worktree, one builder at a time, by plain git. Then Helm runs the check
   there. A clash, or a check that fails only after the merge, opens the git reviewer.
7. **Done.** When every task is merged and the check passes, the orchestrator calls `goal_met`. Helm puts the result into
   the project folder as changes that are not committed, as a team leaves them today. `ship` works as today.

## No overlapping work

- A task owns files or folders. Helm refuses a plan or a task that overlaps an open one, and says which. Names are
  compared as Windows does (no case, either slash).
- Lock files, the changelog and other shared files get one owner, or a last task of their own.
- A builder that needs a file it does not own asks the orchestrator, which gives it the file or passes the work on.
- At every `finish_work` Helm compares the changed files with the owned ones. Anything outside goes back to the builder.
- A task is free again when its builder dies or is stopped.

## Messages

| Tool | Who | What it does |
|---|---|---|
| `ask_opener(question)` | builder, reviewer, git reviewer | Waits for the answer of the agent that opened it. For the git reviewer that is the orchestrator |
| `answer(id, text)` | orchestrator, builder | Answers a question |
| `tell(agent, text)` | opener to its agent, reviewer to orchestrator | A note. Read at the agent's next call to Helm, wakes nobody |
| `get_work()` | all | Waits for the next thing: work, a question, a result, a review, a notice from Helm |
| `ask_user(question, choices)` | all | See below |

- As today, an agent waits inside a call to Helm, so an answer reaches it without typing into its window. Typing one line
  is the backup, only when its turn has ended, no question is open and nothing is half typed.
- Helm keeps a message until the agent has taken it. It shows as waiting, delivered or read.
- Nobody can finish while a question, a finding or an agent it opened is open. Helm refuses, and says what is open.
- Helm itself tells the opener when its agent finished, stopped without a result, crashed, was closed, or waits for the
  user.

## Waiting for the user

**When:** the agent calls `ask_user`, saves a mockup, or its own program asks something (a permission, a sign-in).

- Mockups are copied into the project's own `mockups` folder, so Helm's preview shows them.
- That agent stops. Helm holds its call until the user answers. After a mockup, every Helm tool of that agent waits for
  the answer too, so it cannot hand in work that builds on a mockup nobody chose.
- The others go on. Only what needs this agent's work waits.
- Its opener gets a notice at once ("Builder 2 waits for the user: 3 mockups to choose from"), and a second one with the
  answer. If the opener is a builder, the orchestrator is told too.
- The user sees it in one place: the group turns amber, with who asks, what, and the answers as buttons. Several wait in
  a list, the oldest first. Nova says it, as today.
- The user can take as long as they want. It never counts as stuck, and nothing is chosen for them.
- When every agent waits for the user, the team says so.

**Fewer questions to the user:** a question goes to the opener first. Only the orchestrator, or a matter that is the
user's alone (taste, money, accounts, deleting, anything outside the project), goes to the user. The orchestrator collects
what it must ask while it plans and asks it at once, before the first builder starts.

## When it gets stuck

Every step is tried before the user is asked.

1. An agent's turn ended without a result: one reminder, as today.
2. A third review round that is not approved: the orchestrator decides. It can change the task, split it, give it to a new
   builder, or accept what is left with a reason the user sees. Out of rounds is never an approval.
3. An agent that crashed is opened again, twice at most, with its task and its worktree as they were.
4. The orchestrator planned the same task twice and it still fails: the user is asked.

## Worktrees

- Made by Helm without a branch. They start from a snapshot of the project as it is, with changes that are not committed.
  The snapshot does not touch the user's files, stash or history.
- Each is made ready once: files such as `.env` that Git ignores are copied, and the project's install command runs. The
  start window shows both. A worktree is used again for the next task, so this happens at most once for each builder.
- If the user changed the same lines meanwhile, the result is not put over them: that is a clash like any other.
- Builders, reviewers and the git reviewer cannot commit or push (as today). Helm makes its own snapshots.
- They are removed when the team closes and its work is in the project. Work that is not in it is never deleted without
  asking.
- A project without Git, without a commit, or with submodules cannot use the switch. It says why.

## The git reviewer

- Gets the two changes, both tasks and the shared decisions. Solves the clash in the merge worktree, and asks the builders
  when the meaning is unclear.
- Helm then compares: every change that went in must be there or be named as left out, with the reason. Then the check.
- One at a time. It closes when the clash is solved.

## Places

- The whole number is never lower than builders + 2, so a reviewer can always open and nobody waits forever.
- A reviewer's place is free when the work is approved, a builder's when it is merged.
- Agents are started one after another, not at once.
- The programs' own helper agents are off in a team's windows, so Helm sees every agent.
- Stopping a builder stops its reviewers. Stop on the group stops all.

## Memory

The user's wish of 2026-12-25; mockups `start-window.html` and `start-window-low-memory.html`.

- Each choice in the start window (Claude, Codex, OpenCode) shows how much memory one such agent takes. It goes by the
  program and the user's own tools, not by the model, which runs online.
- The number is what Helm last measured on this PC for that program, with everything it starts. Before the first
  measurement it is a typical one: 0.9, 0.4 and 1 GB.
- One line tells what the whole team can use at most and what is free, for every size and choice at once. It counts the
  agents only: what builders run (a build, a test suite) comes on top.
- Too little is a warning, never a block. Helm keeps 2 GB for the rest of the PC: it looks again before it opens each
  agent, and one that does not fit waits for a place, with "Waiting for memory" as its step. The orchestrator, one builder
  and one reviewer always open.

## After a restart

As today: Helm asks before the team goes on. The plan, who opened whom, open questions and the worktrees are kept.

## Nova

`team` tells every agent's step and who waits for the user. Nova can start a team with several builders, and read out a
question. Answers and Push stay the user's own click.

## To prove before building

1. Eight agents waiting inside a call for an hour, in Claude Code, Codex and OpenCode.
2. What each program asks in a new worktree: does it want the folder trusted again? If so, where can worktrees live so it
   does not ask?
3. An agent that is held after saving a mockup, in each program.
4. Memory and speed with 8 agent windows.

If 1 or 3 fails for one program, that program is not offered for several builders until it works.

### Results, 2026-12-25

Real programs in real terminal windows, on the user's PC and with the user's own settings: Claude Code 2.1.358, Codex
0.180.0, OpenCode 2.6.7.

- **1, a short wait: works in all three.** One of each, held 45 seconds, answered right 2 to 3 seconds after the reply. Eight
  at once for an hour (3 Claude Code, 3 Codex, 2 OpenCode): none gave up, and all answered right 3 to 6 seconds after.
- **2, trust: a worktree of a trusted project is not asked about again,** also when it lies outside the project (here the temp
  folder). In a new project that is not trusted, Claude Code and Codex ask and OpenCode does not. So the user must have
  trusted the project itself before a team starts; Helm should notice when an agent never makes its first call.
- **3, held after a mockup: works in all three,** one run each with a stand-in for `ask_user`. Each saved two options, called
  `ask_user` by itself, changed no file while held (45 seconds), and went on with the option the user picked.
- **4, memory:** about 900 MB for each Claude Code, 350 MB for Codex and 1,000 MB for OpenCode (private memory, with the
  programs they start). It depends on the user's own tools and plugins.
