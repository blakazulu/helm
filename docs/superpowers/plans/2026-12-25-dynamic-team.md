# A team with several builders: implementation plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. File names moved: the engine is [part 3241](../../../page/script/3241-a-team-with-several-builders.js), the view planned as `3242` is [part 3244](../../../page/script/3244-a-team-as-a-map.js) and draws a map, not a tree, and `3242` is now [what happens after a restart](../../../page/script/3242-a-team-after-a-restart.js). "Off at first" for working without asking was reversed on 2026-12-28. The Git rules of Tasks 3 and 4 are in [team_git.rs](../../../src-tauri/src/team_git.rs); the rules that hold now are in [architecture.md](../../../.claude/rules/architecture.md). Design: [several builders](../specs/2026-12-25-dynamic-team-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With "Allow multiple builders" on, an orchestrator opens up to N builders in their own git worktrees, each builder opens its reviewers, and Helm merges the work and puts it into the project.

**Architecture:** The team of today (`324-teams.js`) stays the engine when the switch is off. With it on, a second engine runs: pure rules (`323`, no DOM, tested in Node), the engine (`3241`) and its view (`3242`, the Team tree). Rust does the git work (`team_git.rs`) and the memory numbers (`team_mem.rs`). Agents talk through the files of `team.rs`, as today, with new roles and tools.

**Tech Stack:** the page's plain JavaScript, Rust (Tauri 2), git 2.38 or newer, Node's test runner, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-dynamic-team-design.md` (approved 2026-12-25). Mockups: `mockups/round95/a-team-tree.html`, `start-window.html`, `start-window-low-memory.html`.

## Global constraints

- Defaults: 3 builders, 1 reviewer for each, 8 agents in all with the orchestrator. Custom: builders 2 to 5, reviewers 1 to 3, all 6, 8 or 12, never lower than builders + 2.
- Switch and "Builders do not ask for permission": both off at first.
- Off means the team of today, only with the new name.
- The visible name is Orchestrator, never Manager.
- Helm never makes a branch, never commits on the user's branch and never pushes without the user's own click. No agent can commit or push.
- Work that is not in the project is never deleted without asking.
- Never logged: tasks, answers, questions, paths, commands, file names. Counts, roles, states and times only.
- Start, Continue, Push and answers act only on `e.isTrusted` clicks (`NOVA_PRESS_NEVER`).
- UI text: no long dashes, no emojis. New colors work in light and dark. No DOM work per output chunk.
- `page/order.txt` and `e2e/areas.json` know every new part and module; every task adds its `CHANGELOG.md` line under Unreleased.
- **No commits: the user asks for them.** No e2e run while building: specs are written with their task, and run once before an installer, after telling the user. Rust and Node tests run in every task.

## Review focus

1. A project with uncommitted, untracked, CRLF, Hebrew-named and deleted files: the snapshot and the result keep each byte, and the user's index, stash and history are untouched (Task 3).
2. The user edits a file while the team works: the result never overwrites it (Task 4).
3. Helm is closed, or an agent crashes, in the middle of a merge: the next start finds a merge worktree it can use, and no work is lost (Tasks 4 and 9).
4. Two agents call at the same moment, or one gives up on its call: no answer goes to the wrong agent or gets lost (Task 5).
5. Every place is taken while a builder needs a reviewer: the team does not wait forever (Task 2).

## Files

| File | Job |
|---|---|
| `page/script/323-team-rules.js` (new) | Pure: plan check, file ownership, places, memory sums, steps. Between `/* @tmr-start` and `/* @tmr-end`, as `AGP` |
| `page/script/3241-team-tree-engine.js` (new) | State `TT`, agents, messages, tasks, merge, waiting for the user, restart |
| `page/script/3242-team-tree-view.js` (new) | The group on the board, option A |
| `page/script/324-teams.js` | The start window, the old engine, and one entry for both |
| `page/style/2031-team-tree.css` (new) | The tree's look |
| `src-tauri/src/team_git.rs` (new) | Snapshot, worktrees, merge, result |
| `src-tauri/src/team_mem.rs` (new) | Memory per agent, free memory |
| `src-tauri/src/team.rs`, `team_guard.rs` | New roles and tools |
| `e2e/team-rules.test.mjs`, `e2e/tests/team-tree.spec.ts` (new) | Tests |

---

### Task 1: Orchestrator in place of Manager

**Files:** modify `136`, `324`, `757`, `team.rs`, `team_guard.rs`, `e2e/tests/agents-together.spec.ts`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and `site/` text about teams if there is any.

**Interfaces:** the inner key stays `manager` in the old engine (`TM_ROLE.manager`, saved teams, `HELM_TEAM_ROLE`), so a team kept by 0.20.1 goes on. The builder's tool `ask_manager` becomes `ask_orchestrator`; Nova's `team` takes `orchestrator`, and still `manager`.

- [ ] Change the Rust test of the tool lists to expect `ask_orchestrator` for a builder. Run `cargo test --lib -- team::`. Expected: FAIL.
- [ ] Change the texts and the tool name. `ask_manager` from an older open window is still taken in `tmMember`.
- [ ] Run it again. Expected: PASS. `rg -i "manager" page/script/{136,324,757}* src-tauri/src/team*.rs` shows only the inner key and the old names above.

### Task 2: The rules, pure

**Files:** create `page/script/323-team-rules.js`, `e2e/team-rules.test.mjs`; modify `page/order.txt`, `e2e/areas.json`.

**Interfaces, produces:**
- `TMR.path(p)`: forward slashes, lower case, no leading `./` or trailing `/`; `null` when absolute or with `..`
- `TMR.overlap(a:string[], b:string[]): string[]`: the entries that are equal or inside one another
- `TMR.plan(tasks): {ok:true,tasks} | {ok:false,why}`, a task being `{id,title,task,files:string[],needs:id[]}`
- `TMR.ready(tasks): id[]`: the tasks that can start now, in the plan's order
- `TMR.outside(changed:string[], owned:string[]): string[]`: everything not owned, `mockups/` and `mocks/` left out
- `TMR.place(agents, lim:{builders,reviewers,all}, role, opener): 'ok'|'wait'`
- `TMR.memory(who, lim, gb, freeGb): {use,free,fits}`, which keeps 2 GB
- `TMR.step(agent): string`: the words of the spec's "Steps" table

- [ ] Write the tests:

```js
test('overlap is by folder, without case', () => {
  assert.deepEqual(TMR.overlap(['Src\\Login'], ['src/login/a.ts']), ['src/login/a.ts']);
  assert.deepEqual(TMR.overlap(['src/log'], ['src/login']), []);
});
test('a plan is refused for shared files unless one waits for the other', () => {
  const a = { id: '1', title: 'A', task: 'a', files: ['src/a'], needs: [] };
  assert.equal(TMR.plan([a, { ...a, id: '2' }]).ok, false);
  assert.equal(TMR.plan([a, { ...a, id: '2', needs: ['1'] }]).ok, true);
});
test('a circle, an unknown task and a path outside are refused', () => { /* needs 1<->2; needs ['9']; files ['../x'], ['C:/x'] */ });
test('the last place is kept for a reviewer', () => {
  const lim = { builders: 4, reviewers: 1, all: 6 };
  const four = [{ role: 'orchestrator' }, ...['b1', 'b2', 'b3', 'b4'].map((id) => ({ id, role: 'builder' }))];
  assert.equal(TMR.place(four, lim, 'builder', 'o'), 'wait');
  assert.equal(TMR.place(four, lim, 'reviewer', 'b1'), 'ok');
});
test('memory of the default team', () => {
  const m = TMR.memory({ orchestrator: 'claude', builder: 'claude', reviewer: 'codex' }, { builders: 3, reviewers: 1, all: 8 }, { claude: .9, codex: .35, open: 1 }, 21);
  assert.equal(m.use.toFixed(1), '5.0'); assert.equal(m.fits, true);
});
```

- [ ] Run `node --test e2e/team-rules.test.mjs`. Expected: FAIL, the part does not exist.
- [ ] Write the part. The git reviewer counts as a reviewer in `memory` when there is a place left for it.
- [ ] Run it again, then `npm run check:tags` in `e2e`. Expected: PASS, both.

### Task 3: Snapshot and worktrees (Rust)

**Files:** create `src-tauri/src/team_git.rs`; modify `lib.rs`, `commands.rs`, `560-function-tauridesktop.js`, `e2e/areas.json`.

**Interfaces, produces** (each also a command `team_...` and `desktop.helm.team...`):
- `can(top) -> Result<(), String>`: no when there is no git, no commit yet, git older than 2.38, a merge or rebase going on, or `.gitmodules`; the text is what the start window shows
- `snapshot(top) -> Result<String, String>`: a commit id
- `add(top, team, name, commit) -> Result<PathBuf, String>` in `<app data>\worktrees\<team>\<name>`; `team` and `name` match `[a-z0-9]{1,8}`
- `ready(top, dir) -> Result<usize, String>`: copies `.env` and `.env.*` that Git ignores, returns how many
- `changed(dir, base) -> Result<Vec<String>, String>`: with deleted and new files
- `remove(top, team, name, force) -> Result<bool, String>`: `false`, and nothing deleted, when it holds changes that are in no merge and `force` is off

How: every git call goes through one `git(cwd, args, env)` with `core.hooksPath` set to an empty folder of Helm's, `commit.gpgsign=false`, and Helm's own name as author through the environment. This runner is only for this module; `ship_refusal` is not loosened. A snapshot copies the index to a temporary file, then `GIT_INDEX_FILE=<it> add -A`, `write-tree`, `commit-tree -p HEAD`. A worktree is `worktree add --detach`.

- [ ] Write the tests, each on a real repository in a temp folder: `snapshot_keeps_the_user_state` (index bytes, `status`, `stash list`, `reflog` and all branches equal before and after), `worktree_has_uncommitted_untracked_deleted_and_hebrew_files`, `crlf_bytes_survive`, `hooks_do_not_run` (a `post-checkout` hook that writes a file), `env_is_copied_and_other_ignored_files_are_not`, `remove_refuses_unmerged_work`, `no_commit_and_submodules_are_refused`.
- [ ] Run `cargo test --lib -- team_git::`. Expected: FAIL.
- [ ] Write the module and the commands (`timed_with`, counts only). Run again. Expected: PASS. `cargo clippy` clean.

### Task 4: Merge and result (Rust)

**Files:** modify `team_git.rs`, `commands.rs`, `560`.

**Interfaces, produces:**
- `merge(top, team, name) -> Result<Merge, String>`, `Merge = Done{head, files} | Clash{files}`: a snapshot of builder `name`, merged in worktree `m`. On a clash the markers stay in `m`
- `settle(top, team) -> Result<Settled, String>`, `Settled{head, left_markers, missing}`: after the git reviewer. `missing` lists files a side changed that are now as they were before
- `undo(top, team)`: `m` back to the last good head
- `next(top, team, name)`: the builder's worktree at the merged head for its next task: `reset --hard` and `clean -fd`, never `-x`, and only when its work is merged
- `result(top, team) -> Result<Outcome, String>`, `Outcome = Put{files} | Clash{files}`

How: `result` takes a new snapshot of the project and merges it with the team's head. If that is clean, it checks that the project has not changed since that snapshot, then writes only the files that differ (`restore --source=<tree> --worktree --pathspec-from-file`, and removal of the deleted ones). The index is not touched.

- [ ] Write the tests: `two_builders_merge`, `clash_leaves_project_alone`, `settle_finds_markers_and_dropped_work`, `undo_after_a_stopped_merge`, `next_keeps_ignored_files`, `result_keeps_a_file_the_user_edited_meanwhile`, `result_clash_changes_nothing`, `result_deletes_and_adds`, `result_leaves_the_index`.
- [ ] Run. Expected: FAIL. Write it. Run `cargo test --lib -- team_git::`. Expected: PASS.

### Task 5: Roles, tools and messages

**Files:** modify `team.rs`, `team_guard.rs`, `136`; create `3241` (messages only).

**Interfaces, produces:**
- Roles in `HELM_TEAM_ROLE`: `lead`, `maker`, `checker`, `joiner`. The guard refuses commit and push for the last three; for `lead` as for today's manager, which has no shell.
- Tools: all have `get_work` (this is the spec's `next`: it waits for whatever comes next) and `ask_user(question, choices)`.
  - lead: `set_plan(goal_facts, tasks)`, `answer(id, text)`, `tell(agent, text)`, `give_file(task, files)`, `change_task(task, text)`, `accept(task, reason)`, `ship(message)`, `goal_met(summary)`
  - maker: `open_reviewers(looks_at[])`, `finish_work(result)`, `ask_opener(question)`, `answer`, `tell`
  - checker: `finish_work(result, problems, still)`, `ask_opener`, `tell` (to the orchestrator)
  - joiner: `finish_work(result, left_out)`, `ask_opener`
- `ttSend(to, {kind, from, id?, text})` puts a message into `to.box`; `ttTake(agent)` hands over all waiting ones as one answer when its `get_work` waits; `ttOpen(agent)`: what is still open for it.

Rules: Helm knows the caller from `t.tmKey`, never from an argument. Each question has an id and one waiting call. An answer to a call that was given up goes into the box. `finish_work` and `goal_met` are refused, with the list, while `ttOpen` is not empty.

- [ ] Rust tests: the tool list of each role; `a_checker_cannot_open_agents`; the guard for the new roles. Run `cargo test --lib -- team`. Expected: FAIL, then PASS after the change.
- [ ] Put the box logic into `TMR` as pure functions and test in Node: two questions at once get their own answers; a call given up keeps the message; delivered twice never; a reviewer cannot tell another reviewer; finishing with an open question is refused.
- [ ] Write the four first texts in `TM_FIRST` (no double quote, dollar sign or backtick). Each says its steps in order, what it owns, whom to ask, and "after you saved mockups call ask_user".
- [ ] `tmArgs` for the new roles: Claude `--disallowedTools "Agent,Task"`, Codex `-c features.multi_agent=false`, OpenCode `permission.task=deny`. With the permission switch on, makers get Claude `--dangerously-skip-permissions`, Codex `-a never -s workspace-write`, OpenCode `--auto`. Look each one up in the program's current docs first, and check that the program starts with it.

### Task 6: The engine

**Files:** `3241`; modify `324` (`teamStart` hands over to `ttStart` when the switch is on; both share `teamOver`, `teamKept` and the one-team rule).

**Interfaces, produces:** `TT = {cwd, goal, who, lim, free, setup, check, tasks, agents, asks, st, head}`, an agent being `{id, role, opener, t, task, dir, step, box, waits, round}`; `ttStart(opts)`, `ttTick()`, `ttStop(agent?)`, `ttClose()`.

- [ ] Order of work, one function each: `ttPlan` (`TMR.plan`, refusal goes back to the orchestrator), `ttFill` (opens what `ready`, `place` and memory allow, one window at a time, and a worktree with its setup before the builder starts), `ttFinish` (outside files go back, then the check, then "open your reviewers"), `ttReview` (3 rounds, then the orchestrator decides), `ttMerge` (one at a time, the check after it), `ttDone` (`result`, then the summary).
- [ ] Checks and setups run one at a time for the whole team, so several builders do not take the whole PC.
- [ ] A changed file nobody owns goes back to its builder with the name of the owner, if there is one.
- [ ] Reviewers get the original task, the owned files, the folder of that builder and the exact version. While they read, the builder's calls wait, so the version does not change under them.
- [ ] A free place goes first to a reviewer, then to the next builder. A builder whose task is merged takes the next ready task in the same window with a fresh task text.
- [ ] A clash, or a check that fails only after the merge, opens a `joiner` in `m`; `settle` must find no markers and nothing missing without a reason. Two failed tries: `undo`, and the orchestrator decides.
- [ ] Stuck (spec, "When it gets stuck"): one reminder (`teamNudge`'s conditions), then reopened twice at most, then the orchestrator.
- [ ] Specs in `team-tree.spec.ts` (app; the request files written by the test, as `agents-together.spec.ts` does, on a real repository): two builders to `goal_met`; an overlapping plan refused; a file outside sent back; a clash with the git reviewer; an eighth agent that waits; a stopped builder whose reviewers stop.

### Task 7: Waiting for the user

**Files:** `3241`, `team_git.rs` (`mockups_since(dir, ms) -> Vec<String>`, HTML in `mockups/` or `mocks/`, ignored by Git or not), `commands.rs`.

- [ ] `ask_user` holds the call, sets the step "Waits for you", and sends the opener (and for a reviewer's or git reviewer's question also the orchestrator) a notice. The answer goes to the agent, and a second notice to the same ones.
- [ ] At every Helm call of a builder `mockups_since` is asked. New ones that no `ask_user` covered: Helm holds the call and asks the user itself, with one choice for each file and "Something else".
- [ ] Mockups are copied into the project's own `mockups/<task>/`, never over another file, so Helm's preview shows them.
- [ ] A question of the program itself (`tmAsking`) counts the same, answered with `ckTryAnswer`.
- [ ] A held agent is never reminded, reopened or counted as stuck, and the others go on.
- [ ] Specs: an agent held while another merges; both notices; a mockup without a question; an answer only from a trusted click.

### Task 8: The start window and memory

**Files:** `324` (`teamSheet`), `team_mem.rs`, `commands.rs`, `560`, `203-agents-together.css`.

**Interfaces, produces:** `team_mem::free() -> u64`; `team_mem::of(pid) -> u64` (private bytes of the program and all it started, through `machine::descendants`); store key `canvas-terminal-team-mem`: `{claude, codex, open}` in GB.

- [ ] Rust tests: `of` counts a child, and a process that ended gives 0. Run `cargo test --lib -- team_mem::`. Expected: FAIL, then PASS.
- [ ] Measure an agent once it has been open for a minute, for ordinary agent windows too; keep the highest of the last five. Before that: 0.9, 0.35 and 1.
- [ ] Build the window as the mockups show, with OpenCode where it is on. The switch is off, with the reason from `can` under it when the project cannot use it. Rounds shows only with the switch off.
- [ ] When Claude's own settings already start it without asking, the line under the permission switch says so. Only the mode is read from `~/.claude/settings.json`, nothing is written.
- [ ] The engine looks at the free memory before each window: under 2 GB left after it, the agent waits with "Waiting for memory". The orchestrator, one builder and one reviewer always open.
- [ ] Specs: Default and Custom, the sums, the amber line, the old window with the switch off, the choices kept for next time.

### Task 9: After a restart, stop and close

**Files:** `3241`, `324` (`teamOffer`, `teamKept` for `v:2`).

- [ ] Keep the plan, agents, openers, sessions, open questions, boxes, worktrees and merged head. On "Go on": `undo` a merge that was not finished, open the orchestrator, then the others one after another with their sessions.
- [ ] Stop and Close ask once when there is merged work that is not in the project: put it in, keep it, or throw it away. Worktrees that hold other work stay, with their folder named.
- [ ] At a start Helm removes worktree folders of no kept team only when `remove` without `force` allows it.
- [ ] Specs: restart in the middle of a merge and with an open question; stop with merged work.

### Task 10: The Team tree on the board

**Files:** `3242`, `2031-team-tree.css`; modify `324` (frame, drag, fold, fill and the bar button are shared).

- [ ] First load `design-router`. Build option A: orchestrator left, the tree in the middle (each agent's mark, name, step, task; reviewers under their builder; waiting ones greyed), the chosen agent's window right. The one that waits for the user is chosen by itself unless the user is typing.
- [ ] Questions to the user: one list, oldest first, with who asks and the choices as buttons; the group is amber while there is one.
- [ ] Rows are patched in place by a signature, painted from `ttPaint` at most once a frame. Hidden windows go through `tmSwap`, as today.
- [ ] Reached by keyboard, readable in light, dark and flat, and at 640 px wide. Checked in the browser pane against the mockup.
- [ ] The demo plays a made-up run with two builders, one question and one merge.

### Task 11: Nova

**Files:** `757`, `src-tauri/tests/fixtures/nova/eval-cases.json`.

- [ ] `team` takes `multiple_builders`, `builders`, `reviewers` and `agents`; without them the switch is off. `status` says every agent's step and who waits for the user, and reads the question. Answers, Push and the permission switch stay the user's click.
- [ ] Two eval cases, and Nova's part of `team-tree.spec.ts`.

### Task 12: Documents and the last checks

- [ ] `ARCHITECTURE.md`, `DECISIONS.md` (the user's picks of 2026-12-25, and which earlier ones they change), `ROADMAP.md` line on worktrees, `.claude/rules/architecture.md`, `CHANGELOG.md`.
- [ ] All Node tests, `cargo test` for the changed modules, `cargo clippy`, `npm run check:tags`.
- [ ] Ask the user before a run with real agents: one small goal, 2 builders, Claude and Codex, in a throwaway project. Then, before an installer and after telling the user, `npm run e2e:affected`.
