# Teams that hold up on their own

> **Note, 2026-12-29:** this is a dated record, kept as it was written. These safeguards are for the team of three, in [part 324](../../../page/script/324-teams.js). A team with several builders has its own rules for reminders, checks and restarts, in [part 3241](../../../page/script/3241-a-team-with-several-builders.js) and [part 3242](../../../page/script/3242-a-team-after-a-restart.js). The later call that a builder may ask the orchestrator about its task is under "Agents working together" in [DECISIONS.md](../../DECISIONS.md).

Date: 2026-12-24. Builds on `2026-12-24-team-flow-design.md`. The user approved these five after a look at how about ten
other projects run teams of agents (AWS's CLI Agent Orchestrator, OpenAI's Codex plugin for Claude Code, ralphex,
zeroshot, Claude Code's agent teams and others). Waiting for a usage limit was listed too, and is not part of this.

## 1. No lost work

- A member can end its turn without handing in. Helm then types one fixed line into its window: call the helm tool again.
- Only when the agent itself reported that its turn is over (Claude's and Codex's hooks: `done`). Never on a guess:
  an unknown screen may be a question, and typing there could answer it. OpenCode and agents without hooks keep today's
  Continue button.
- Not while the user has the keys in that window or typed there in the last minute, nor when the turn was interrupted
  or failed. At most twice for one piece of work, then the team waits for the user as today.

## 2. Tests before the review

- The start window gets an optional field, "Check before each review", with one command, such as `npm test`. Remembered for
  each project. The first time Helm suggests one from the project's files; the user sees it before Start and can clear it.
- When the builder hands in, Helm runs the command in the project. It passes: the reviewer gets the work, and is told the
  check passed. It fails: the end of the output goes back to the builder, and the task shows "The check failed".
- Failed three times in a row: the team asks the user, as for a problem that keeps coming back. No result in 10 minutes
  counts as failed.
- Only the user writes this command, never an agent and never Nova. Nova's start uses the one that is remembered. The
  command and its output are never logged by the team's code.

## 3. Helm sees a loop itself

- The reviewer says with its answer how many problems of its last review of this task are still there (`still`). Helm
  counts the rounds in a row where that is not 0. The manager's own count stays as a second signal.
- Helm compares the changed files (path and time) with the round before. A fix that changed nothing counts as such a round.
- At three the team asks the user, as today.

## 4. A fresh reviewer for each task

- A new task gets a reviewer that starts new. The one before is closed. While a task goes back and forth, the same
  reviewer stays, so it can tell what is fixed (3 needs that).
- The manager and the builder stay the same for the whole goal.

## 5. A team survives a restart

- Helm keeps the goal, the plan, whose turn it is, the work that was handed out, the last review and each member's session,
  in its own local settings. Kept until the team is closed or stopped.
- At the next start Helm asks: go on with the team, or let it go. Nothing starts without that click.
- Go on opens the manager, and the member at work when it has work, each in its earlier session where the agent can resume
  one. Otherwise it starts new and gets the goal, the plan and the last review as text. The work that was going on is
  handed out again.
- A push that waited for a yes is dropped; the manager can ask again.

## Checks

- Page: a reminder after `done` and none after `waiting`, `failed` or typing; two at most; a check that passes, fails, and
  fails three times; `still` three times; a fix without changes; a new reviewer for a new task and the same one for a fix;
  save, restart, go on, and let go.
- By hand with real agents: the reminder, and a resumed session of Claude and of Codex.
