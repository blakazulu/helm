# Team flow: one member at a time

> **Note, 2026-12-29:** this is a dated record, kept as it was written. This is about the team of three, one member at a time, which is still what starts without several builders ([part 324](../../../page/script/324-teams.js), [agents-together.spec.ts](../../../e2e/tests/agents-together.spec.ts)). Read "manager" as orchestrator. It builds on [Agents working together](2026-12-24-agents-together-design.md) and continues in [Teams that hold up on their own](2026-12-24-team-reliability-design.md). For several builders at once see [the later design](2026-12-25-dynamic-team-design.md).

Date: 2026-12-24. Mockup: `mockups/round93/c-tasks-in-middle.html` (the user's pick, C). Builds on
`2026-12-24-agents-together-design.md`; what is not named here stays as it is.

## Why

All three windows opened at once and two of them sat and waited. The user wants to see the work move: the manager
plans, the builder pops up when it is called and goes away when it is done, then the reviewer, and the manager stays.

## What the user decided

- Only the manager opens first. It gets the goal from Helm and splits it into tasks.
- The builder opens when the manager calls it, the reviewer when the builder is done. Each goes away when it is done.
- The manager is always open.
- "Goes away" means hidden and still running (A), so a member remembers its earlier tasks.
- The tasks sit in the middle, between the manager and the member at work (C).

## The flow

| Step | Shows | What moves it on |
|---|---|---|
| Planning | the manager, over the whole group | `set_plan`, or a first `give_task` |
| Building | manager, tasks, builder | the builder's `finish_work` |
| Reviewing | manager, tasks, reviewer | the reviewer's `finish_work` |
| Deciding | manager, tasks, the review as text | `give_task` or `goal_met` |
| Goal met | manager, tasks, the summary and See changes | the user asks the manager for more |

- The manager shrinks once, when the plan comes, and keeps that size, so its text does not jump each round.
- A member's window is started the first time it is needed. After that it is hidden and shown, never started again.
- Builder and Reviewer at the top bring a hidden window back to read; a second click goes back. A member that has not
  started yet is dim and does nothing. The next handover ends the look back, unless the user has the keys in that window:
  then it stays until they leave it.
- A member that asks the user something shows, whoever's window was up, and stays until it is answered.
- Pause, Stop, Continue, rounds, the three-times rule, fold, fill, minimize, move and resize stay as they are.

## The tasks

- New tool for the manager, `set_plan(tasks)`: 1 to 30 short titles in order. It returns at once. It can be called
  again when the plan changes.
- `give_task` takes `number` (the task's place in the plan) in place of `tasks_done` and `tasks_total`.
- Helm marks a task: next, now (with who has it), 1 problem found, done and checked. A task is done when the manager
  goes on to another one after a review, or says the goal is met. A lower number again means the task is open again.
- A manager that never sends a plan: each new title is added to the list, so the list is never empty or wrong.
- Titles are shown as text and never logged.

## Commit and push (the user, 2026-12-24)

- The builder never commits or pushes. It hands its work to the reviewer, the reviewer hands its findings to the
  manager, and only the manager can commit and push.
- Today the builder is only told so in its first text, and the manager cannot do it either: it has no commands.
- The builder's and the reviewer's windows: Helm blocks `git commit` and `git push` there, for every agent, and not only
  in the text. How is to be proven with each agent before it is built on. It guards against mistakes; it is no wall
  against a program that sets out to get around it.
- The manager stays unable to change files or run commands. It gets one new tool, `ship(message)`: Helm itself commits
  and pushes, by the project's own way in Settings > Pushing. Never a force push. Refused while a task is open or the
  last review found a problem.
- A push that fails goes back to the manager as an answer, and it can give the builder a task to fix it.
- Helm asks the user first (the user's pick, A): the group waits and shows the branch, the files and the message, with
  Push and Not now. Push acts only on the user's own click (`e.isTrusted`, `NOVA_PRESS_NEVER`). Not now goes back to the
  manager as an answer, and nothing is committed.

## Builder's calls

- The builder starts without the user approving the plan.
- Start checks that all three agents are on this PC before it opens the first window. If a member cannot be started
  later, the team waits and says so, with Continue to try again; the work it was to get is kept.
- The lines and message cards between the windows go: the windows they joined are no longer up together. The line on
  the group's bar says who hands what to whom.
- Narrow group: the tasks become a slim column of numbered dots with their titles as tips. The smallest group fits both
  windows at Helm's smallest window size.
- Hidden members draw nothing (as minimized windows do); their programs go on.
- Under reduced motion a window appears and goes without moving.
- Nova's `team` answer names the task at work and how many are done.

## Checks

- The page: only the manager at the start; each handover shows the right window and hides the other; the same window
  comes back for a fix; a look back and its end; a question from a hidden member; a member that cannot start, then
  Continue; the plan changed in the middle; no plan; goal met and more work; fold, fill, minimize and resize in every step.
- Rust: `set_plan` is only the manager's, and the new `give_task` shape.
- By hand, with real agents: the first start of each agent (its trust question shows in the group), and a real goal.
