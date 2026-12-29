# Team with Several Builders: Pause, Stay, More Work, Nova Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The view file `3244-a-team-as-a-tree.js` is now [3244-a-team-as-a-map.js](../../../page/script/3244-a-team-as-a-map.js), and the popup of Task 4 is a card inside the group ([part 3245](../../../page/script/3245-the-goal-is-met.js)). The rule that only the click on Send gives a met team new work was widened in the unreleased changes: [the plan of 2026-12-29](2026-12-29-team-status.md), Task 7. The gate, held calls and next goal are checked without a browser in [team-engine.test.mjs](../../../e2e/team-engine.test.mjs). Design: [pause, the end and more work](../specs/2026-12-26-team-pause-stay-nova-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A team with several builders can be paused, says when its goal is met, stays for a next goal, and can be started by Nova after the user's spoken approval.

**Architecture:** Pause is a flag on the running team plus one gate before windows, commands and writes. A next goal makes a new team state around the same orchestrator window, after the old one is closed out as Close does. The popup is its own element on the board and uses the existing push and close handlers. Nova's start goes through `novaApprove` and then the same `teamStart` as the Start click.

**Tech Stack:** Plain JavaScript page parts (`page/`), Node 24 tests with stand-ins, Playwright specs, one Rust test.

**Spec:** `docs/superpowers/specs/2026-12-26-team-pause-stay-nova-design.md` (base: `2026-12-25-dynamic-team-design.md`)

## Global Constraints

- Never create a branch or worktree of this repo, never push, amend or rebase. Commit only your own files, by name. Leave `docs/research/`, the spec and this plan untracked and unedited.
- Commit messages: plain, "Teams: ...". No Co-Authored-By, no AI attribution, no session link.
- Never start claude, codex or opencode sessions. Never stop Helm by name. Never touch `~/.claude` or `~/.codex`. No subagents.
- One heavy command at a time. No Tauri build, no stress. Playwright only at the end of a task, once, only `team-tree.spec.ts`, `team-start.spec.ts` and `team-view.spec.ts`, at most 6 workers. Rust: `CARGO_BUILD_JOBS=12`, only `team_git::` and `nova_eval::`.
- Texts for the user: no em-dash or en-dash, no emojis. Words of a team live once, in `TMR` (`323`).
- Logs hold counts, states and times. Never a goal, a summary, an answer, a file name, a path or a command.
- A call into `team_git` goes through `T.git`, a check or install command through `T.heavy`.
- Every place that types into a window or closes one is in `TYPES`, `THROUGH` or `ENDS`; a field that two parts write is in `FIELDS` (`e2e/team-engine.test.mjs`). A new page part goes into `page/order.txt` and into `html.parts` of `e2e/areas.json`.
- A new engine function that a test calls goes into the `return{...}` list of `w.E` (`e2e/team-engine.test.mjs`).
- Each task adds its lines under `## [Unreleased]` in `CHANGELOG.md`.
- "Run the team checks" means: `node --test e2e/team-rules.test.mjs e2e/team-messages.test.mjs e2e/team-engine.test.mjs e2e/team-memory.test.mjs`, then `npm run check:tags` in `e2e`.

## Review Focus

1. Stop, Close or a crash while the team is paused: everything behind the gate is let go, no undo waits for ever, no window opens afterwards (Task 1).
2. The user's answer, or a call that is held, is lost or given twice when the program gives up on its call during the pause (Task 1).
3. The new round begins before the old one's folders are gone, or closes the orchestrator's window with the old one (Task 3).
4. Something of the start changed between Nova's question and the approval, and the team starts with what the user never heard (Task 2).
5. A click or Enter meant for something else pushes, closes or sends in the popup, or typed text is lost when a push question comes in (Task 4).

---

## Files

| File | Job here |
|---|---|
| `page/script/323-team-rules.js` | All new words; `paused` and `earlier` in the kept form |
| `page/script/3241-a-team-with-several-builders.js` | The gate, held calls, `ttNew`, `ttAble`, `ttOut` |
| `page/script/3242-a-team-after-a-restart.js` | `ttNextGoal`; the paused team in the offer |
| `page/script/3244-a-team-as-a-tree.js` | Pause and Resume in the bar, the hand-over of the group, "What is next?" |
| `page/script/3245-the-goal-is-met.js`, `page/style/2032-the-goal-is-met.css` (new) | The popup |
| `page/script/324-teams.js` | `tmLater`, `teamRuns`, `teamPushOf`, `teamRaise` |
| `page/script/757-nova-s-team.js`, `660-nova-acts-tools.js`, `690-nova-sees-and-uses-helm.js` | Nova |
| `e2e/team-rules.test.mjs`, `e2e/team-engine.test.mjs`, `e2e/tests/team-tree.spec.ts`, `team-start.spec.ts`, `team-view.spec.ts` | Tests |

---

### Task 1: Pause and Resume

**Files:**
- Modify: `323` (`step`, `KEPT`, `keep`, `offer`, `line`, `brief`, `calls`), `3241` (lines 15, 22, 40, 101, 136, 144, 215, 278, 318, 352, 408, 609, 736, 754), `3242` (`ttFrom`), `3244` (`ttClick`, `ttNow`, `ttDemo`), `324` (`tmLater`), `757` (`ttDoes`, the `team` description), `CHANGELOG.md`
- Test: `e2e/team-rules.test.mjs`, `e2e/team-engine.test.mjs`, `e2e/tests/team-tree.spec.ts`

**Interfaces:**
- Produces: `ttPause(): boolean`; `ttGoOn(e): boolean` (e: the user's click); `ttGate(T): Promise<void>`; `T.paused: boolean` (kept), `T.heldAt: ms`, `T.heldMs: ms` (all pauses so far, Task 4 reads it); `a.paused: boolean` (its call waits for Resume, not kept); `t.tmHold.held = {tool, x}`
- `T.st` stays `'run'` while paused: `ttOn` (3241) and every `ok()` give up on any other state.

**What Nova may do:** Pause by tool and by press. Resume never: `.tmg [data-g=go]` is in `NOVA_PRESS_NEVER` already.

- [ ] **Step 1: Failing tests for the words** in `team-rules.test.mjs`

```js
test('a paused team says so, and only the agents whose call is held', () => {
  const S = drawn({ paused: true }); S.agents.find((a) => a.id === 'b3').paused = true;
  assert.equal(TMR.line(S), 'Paused, 0 of 4 tasks merged');
  assert.equal(TMR.line(drawn({ paused: true, tasks: [] })), 'Paused');
  assert.deepEqual([row(S, 't:3').step, row(S, 't:3').busy, row(S, 't:2').step, row(S, 't:1').step.startsWith('In review')], ['Paused', false, 'Waits for you', true]);
  assert.equal(TMR.word(S, S.agents.find((a) => a.id === 'b3')).st, 'idle');
  assert.equal(TMR.brief(S), 'Team: paused'); S.asks.push(ask('q1', 'b2')); assert.equal(TMR.brief(S), 'Team: needs you');
  /* nothing counts as stuck, and nobody "goes on" */
  S.agents.find((a) => a.id === 'b3').stalled = true; S.agents.find((a) => a.id === 'b3').t = {};
  assert.deepEqual(TMR.calls(S).map((c) => c.kind), ['ask']); assert.equal(TMR.calls(S)[0].small, 'The team is paused. It gets your answer when you click Resume.');
});
```

  Extend the test of the offer: a kept team with `paused: true` adds ` It was paused, and "Go on" ends the pause too.`

- [ ] **Step 2: Failing tests for the engine** in `team-engine.test.mjs` (`resume` clicks 1 second later)

```js
const resume = async (w, e = { isTrusted: true, detail: 1 }) => { w.clock += 1000; const r = w.E.ttGoOn(e); await w.rest(); return r; };
test('paused: a call is held with what it says, and runs on Resume as if it came then', async () => {
  const w = await two(); await w.get('b1'); await w.get('b2'); assert.equal(w.E.ttPause(), true); const n = w.calls.length;
  w.ver.b1 = 'v1'; w.changed.b1 = ['a'];
  assert.equal((await w.call('b1', 'finish_work', { result: 'Did it' })).text, ''); await tick(w, 200);
  assert.deepEqual([w.E.TT.st, step(w, 'b1'), step(w, 'b2'), w.calls.length, w.checks, w.typed], ['run', 'Paused', 'Building', n, [], []]);
  assert.equal(await resume(w), true); has(w.a('b1').t.said.at(-1).text, 'Helm looks at it now'); assert.equal(step(w, 'b1'), 'In review, round 1 of 3'); assert.deepEqual(w.checks, ['b1:test']);
});
```

  Further tests, each with these assertions:
  - `'paused: no window, no merge, no check and no write begins; what runs ends'`: pause with an approved builder in the queue, with a task without a builder, during `w.long` (the check in `m`), and with `goal_met` called. No new entry in `w.opened`, `w.checks`, and no `merge` or `result` call until Resume; the check that ran is recorded. After Resume `play(w)` reaches `met`.
  - `'paused: the answer to an agent is taken at once and given on Resume, once'`: `b1` asks; `answer(w, ...)` is `true`; the question is gone from `w.list`; `b1` got nothing; after `resume` its waiting call has the answer; `texts(w, 'b1')` has it nowhere else. The same when the program gave the call up meanwhile (`w.E.ttOff`): the next `get_work` has it.
  - `'paused: the answer to a program goes to its window at once'`: the `ckTryAnswer` stand-in typed it before Resume.
  - `'paused: a held call that the program gave up does nothing on Resume'`, and the same tool called again takes its place.
  - `'paused: an agent whose window ends is opened again on Resume, and that is no try'`: `opened` unchanged while paused, then one more, `a.opens` is `0`; the same for the orchestrator.
  - `'Stop and Close while paused let everything go'`: with a merge behind the gate, `await` of `ttStop` then `T.ending`, and of `ttClose`, both end within `w.rest()`; no window opened after it; held calls got `The user stopped the team. Stop here.`
  - `'a team that was paused is offered as such, and Go on ends the pause'`: `kept(w).paused` is `true`; after `goOn(w)` `T.paused` is `false` and work goes on.
  - `'Pause and Resume in one place take one click each'`: `ttGoOn` gives `false` for `isTrusted: false`, for `detail: 2`, and within `TT_TWICE` after the pause.
  - Drawn (`seen`): `.tm-acts` reads `Pause, Stop, Fold`, then `Resume, Stop, Fold`; with the focus on Pause it is on Resume after it.
  - Nova: `pause` answers `Paused the team. Every agent finishes the step it is in and then waits. Only the user's own click on Resume goes on.`; `continue` answers the error `The team is paused. Only the user goes on with it, with Resume in the team.`; while it starts or comes back, `pause` is an error. Add `pause` to `may` and `go` to `no` in `'Nova presses only the buttons...'`, and change the test that expects `cannot be paused`.
- [ ] **Step 3: Run the team checks.** Expected: FAIL, `w.E.ttPause is not a function` and the word tests.
- [ ] **Step 4: Words** in `323`. `step(a)` gives `'Paused'` when `a.paused` and the agent does not wait for the user. Add `paused` to `KEPT`, and take `a.paused` out in `keep`. `word` gives `idle` for it, and `row` is not `busy`. `calls` leaves out the `look` cards while `S.paused`; the small line of a program's question is then only `The team is paused.`
- [ ] **Step 5: The gate and the held calls** in `3241`:
  - `ttGate(T)` resolves at once when the team is not paused, else when the pause ends. One function opens it and adds to `T.heldMs`; `ttGoOn`, `ttStop` and `ttMet` call it. In `ttStop` after `T.st='stopped'` and before `T.ending` is made, because `ttJobUndo` waits for `T.heavy`.
  - `await ttGate(T)` stands: first in `ttWindow` (and its check of `TT!==T||ttOver()||!TMR.live(a)` follows again), inside the function `ttRun` gives to `T.heavy`, before each `ttWrite` in `ttPutting`, and before the `user` job is made there. After it the usual check of `on()` or `ok()`.
  - Early return while paused: `ttFill`, `ttMerge`, `ttTake`. `ttTick` then only calls `ttProgram` for each agent, and `ttPaint`.
  - `ttCall`: after the check of its program's question, a call other than `ask_user` sets `t.tmHold.held={tool,x}` and `a.paused=true`, paints and returns. `ttAgain` is also true for the same tool as a held call.
  - `ttReply` while paused: `TMR.off(TT,r.to,r.n)` puts it into the box and the waiting call gets `any=true`. `ttAnswer` then says once, in a toast: `The team is paused. The agent gets your answer when you click Resume.` The branch for a program's question stays as it is.
  - `ttLost` while paused: sets `a.lost=true` and returns before it counts `a.opens` or stops a team whose orchestrator is gone.
  - `ttGoOn(e)`: refuses as the test says; then for each live agent `a.paused=false`, `a.quiet=0`, `a.since` stays (`tmStopped` compares with it); calls `ttCall(a,held.tool,held.x)` for a held call, else `ttTake(a)`; then `ttIdle`, `ttMerge`, `ttFill`, `ttSave(true)`, `ttPaint`. Log `team paused` and `team goes on` with `{seconds}`.
  - `tmLater` in `324`: while `TT?.paused` and `ttOf(t)`, the line waits another second.
- [ ] **Step 6: The bar** in `3244`: `acts` begins with `pause` or `go` while `T.st==='run'&&!T.starting`. `ttClick`: `pause` calls `ttPause()` unless `e.detail>1`; `go` calls `ttGoOn(e)`. `ttDemo`'s `step` only sets its next timer while paused. Update the head comments of `3241` and `3244`.
- [ ] **Step 7: Nova** in `757`: `ttDoes`, the head comment and the tool's description (`pause holds it, and only the user goes on`).
- [ ] **Step 8: Run the team checks.** Expected: PASS.
- [ ] **Step 9: App spec** in `team-tree.spec.ts`, `'Pause holds the team, and Resume goes on from there'`: click Pause; `finish_work` of `b1` has no answer file and its row says `Paused`; a question of `b2` shows, is answered, and `b2` has no answer file; a scripted `.click()` on Resume changes nothing; a real click gives both answers and `b1` gets to `In review`. In the Nova test: `say({action:'pause'})` holds it, `say({action:'continue'})` is an error.
- [ ] **Step 10: Changelog, the one Playwright run of the team files, commit** `Teams: a team with several builders can be paused, and goes on where it was with Resume`.

---

### Task 2: Nova starts a team after the user's approval

**Files:**
- Modify: `323` (new `TMR.readBack`, `TMR.startKey`), `324` (new `teamRuns`), `660` (`NOVA_VERBS`, `NOVA_HE_W`, `novaResult`), `757` (`ttWant`, the `team` declaration, head comment), `src-tauri/tests/fixtures/nova/eval-cases.json`, `CLAUDE.md`, `.claude/rules/architecture.md`, `CHANGELOG.md`
- Test: `e2e/team-rules.test.mjs`, `e2e/team-engine.test.mjs`, `e2e/tests/team-tree.spec.ts`

**Interfaces:**
- Consumes: `novaApprove(ctx,{tool,key,act,words,note})`, `novaSettle(p,ms)`, `novaLeft(ctx,ms)`, `NOVA_GOING`, `NAP.apr`, `teamStart(cwd,goal,who,0,check,null,{lim,free,setup})`
- Produces:
  - `teamRuns(cwd): Promise<{check, setup}>`: the kept command of the project, also when it is kept empty, else `teamCheckGuess` / `teamSetupGuess`, as the start window fills its fields
  - `TMR.readBack({project,goal,who,names,lim,setup,check,low}): string`, `names` from a program's id to its name, `low` the memory line or `''`
  - `TMR.startKey({cwd,goal,who,lim,setup,check}): string`, `'team:'` and all six
  - an answer with `needs_approval` may carry `read` (at most 1,500 characters) through `novaResult`

**What Nova may do:** start, after the phrase. In the start window still nothing but Cancel.

- [ ] **Step 1: Failing test of the read-back** in `team-rules.test.mjs`, for the exact text:

```text
The goal: All tests pass
The project: helm
The orchestrator is Claude Code, the builders are Codex, the reviewers are Claude Code, and the git reviewer is Claude Code.
Up to 3 builders, 1 reviewer for each, 8 agents in all.
Helm runs "npm ci" in each copy and "npm test" to check the work.
Builders ask the user for permission.
```

  Without commands the fifth line is `Helm runs no command.`, with one only that one. `low` is a last line. `startKey` differs when any one of its six values does, and not with `low`.

- [ ] **Step 2: Failing tests of the start** in `team-engine.test.mjs`. `world()` gets `NAP:{apr:null}`, `novaApprove:async(ctx,o)=>{w.apr.push(o);return w.yes===o.key?null:{needs_approval:true,phrase:'I approve '+o.act,said:''};}`, `novaSettle:(p)=>p`, `novaLeft:()=>5000`, `NOVA_GOING:{}`, and the real `teamRuns` (cut out of `324` into `around`) over `teamCheckGuess:async()=>(w.runs??{check:'npm test'}).check` and `teamSetupGuess:async()=>w.runs?.setup??''`. Rewrite `'Nova: several builders open the start window filled in, and nothing starts'` as:

```js
test('Nova starts several builders only after the approval of exactly what she read out', async () => {
  const w = world(), run = nova(w), ask = { action: 'start', project: 'q', goal: 'All good', multiple_builders: true, builders: 2 };
  let r = await run(ask); has(r.read, 'All good', 'Up to 2 builders', '"npm test"', 'ask the user for permission');
  assert.deepEqual([r.needs_approval, w.E.TT, w.sheets, w.opened, w.apr[0].act], [true, null, [], [], 'starting a team in q']);
  /* the command of the project changed meanwhile: asked again, and nothing started */
  w.yes = w.apr[0].key; w.runs = { check: 'other', setup: '' }; r = await run(ask); assert.deepEqual([r.needs_approval, w.E.TT], [true, null]); has(r.read, '"other"');
  w.yes = w.apr.at(-1).key; r = await run(ask); await w.rest();
  assert.deepEqual([r.ok, w.E.TT.goal, w.E.TT.check, w.E.TT.free, w.E.TT.lim.builders, w.kept.team], [true, 'All good', 'other', false, 2, undefined]);
});
```

  Further tests:
  - An old approval of this kind is dropped when the key changed: `NAP.apr` with another `team:` key is `null` after the call; one with another prefix stays.
  - Low free memory changes `read`, not the key.
  - The start window opens instead, with `Nothing has started`, for `show_window: true`, for a `ctx` with `plan` or `userOk`, and for a goal of 1,600 characters.
  - `free: true` or `check: 'x'` in the arguments change nothing.
  - A refused start (`w.missing`) is `{error: 'The team did not start. The message on the screen says why.'}` and leaves no team.
  - The kept team, an open team, an open question and a project that cannot have copies answer as today, before any approval.
- [ ] **Step 3: Run the team checks.** Expected: FAIL, `r.read` is undefined.
- [ ] **Step 4: Implement.** `ttWant` works everything out on each call, with the numbers of the call or else those kept (`TMR.lastTime`). It drops an approval whose key begins with `team:` and is another one (as `730` line 89), calls `novaApprove(ctx,{tool:'team',key,act:'starting a team in '+p.label,words:[p.label]})`, and adds `read` to an answer that needs approval. After the approval: `novaSettle(teamStart(...),novaLeft(ctx,5000))`; for `NOVA_GOING` it says `The team is starting.`, else `Started a team in q.` and the numbers. `starting` goes into `NOVA_VERBS`, and into `NOVA_HE_W` with `התחל`, `התחלה`, `הפעל`, `הפעלה`, `פתח`, `פתיחה`. No goal or command in the log.
- [ ] **Step 5: The declaration.** Add `show_window` (boolean: `Only when the user wants to see or change the start window first`). In the description replace the sentence about `multiple_builders` with: `multiple_builders, only when the user wants several builders at once: the first call answers needs_approval with read. Read all of it out, ask for the phrase, then make the same call again.` Add the eval cases `m-team-window-en` and `-he` (`args`: `tool=team`, `goal`, `show_window`), and `show_window=` to `m-team-start-en` and `-he`; add `"show_window":true` to the loop in `nova_eval.rs` line 1001.
- [ ] **Step 6: The rule texts.** `CLAUDE.md`, "Teams with several builders": `Answers, Go on, Resume, Push, Send to the team, Put it in and Throw it away act only on the user's own click, for what the button was drawn for. Start does too, or Nova's call after the user's spoken approval of what she read out (never with builders that do not ask).` The same change in `.claude/rules/architecture.md` line 139.
- [ ] **Step 7: Run the team checks, then** `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_eval::`. Expected: PASS.
- [ ] **Step 8: App spec.** In `team-tree.spec.ts` the last part of the Nova test: the first call answers `needs_approval` with the goal in `read`, `TT` is null and no `.tm-sheet` is there; with `NAP.apr.ok=true` set by the test the same call starts the team with `TT.free===false`. The present part about the window runs with `show_window: true`.
- [ ] **Step 9: Changelog (replace the Unreleased line about Nova and the start window), the one Playwright run, commit** `Teams: Nova can start a team with several builders after you approve what she read out`.

---

### Task 3: More work for a met team

The engine only. No button and no text of Helm names it before Task 4, so the refusal words and the old line in the result change there.

**Files:**
- Modify: `323` (new `TMR.nextGoal`, `TMR.earlier`; `earlier` in `KEPT`), `3241` (`ttStart`, `ttClose`, `ttWhere`), `3242` (`ttNextGoal`), `3244` (`ttPass`, `ttDemo`), `CHANGELOG.md` stays (no change a user sees)
- Test: `e2e/team-rules.test.mjs`, `e2e/team-engine.test.mjs`, `src-tauri/src/team_git.rs` (one test, no code)

**Interfaces:**
- Produces:
  - `ttNew({cwd,goal,who,lim,free,setup,check}): T`, the literal of `ttStart`; it does not set `TT`
  - `ttAble(T,off,git): Promise<string|null>`: every check of `ttStart` from `aiHere` to `teamHold`; `''` it can start, a text why not, `null` when `off()` is true. It sets `T.who.git`
  - `ttOut(T): Promise<{stay,dirs,kept,before}>`: the tail of `ttClose` from `await T.ending`; `ttClose` ends with it
  - `ttNextGoal(e,text): Promise<boolean>`, in `3242`; `T.nexting` is true while it checks
  - `let ttPass=(T,N)=>{}` in `3241`, set in `3244`: the group of T becomes N's
  - `T.earlier: string` (kept), the last goals with their summaries, at most 4,000 characters, the newest last

- [ ] **Step 1: Make each team its own in the stand-in.** `world()` keeps the worktrees and the merge folder of each team id apart: `teamAdd` of `m` for another team begins a new log with no merged work in it, and `teamLeft` gives each folder with its own team. Run the team checks. Expected: PASS, nothing else changed.
- [ ] **Step 2: Failing tests**

```js
const met = async (o) => { const w = await two(o); await w.get('b1'); await play(w); assert.equal(w.E.TT.st, 'met'); return w; };
test('a met team takes the next goal: same orchestrator, new round, and the old folders go first', async () => {
  const w = await met({ setup: 'install', free: true, lim: { builders: 2, reviewers: 2, all: 6 } }), T = w.E.TT, o = w.a('o').t, n = w.calls.length;
  assert.equal(await w.E.ttNextGoal(CLICK, 'Add a search'), true); await w.rest(); const N = w.E.TT;
  assert.ok(N !== T && N.id !== T.id && w.a('o').t === o && w.P.tiles.includes(o) && !w.closed.includes('lead'));
  assert.deepEqual([N.st, N.goal, N.check, N.setup, N.free, w.P.TM.free, N.lim, N.who], ['run', 'Add a search', T.check, 'install', true, true, T.lim, T.who]);
  assert.deepEqual([N.tasks, N.put, N.sum, TMR.line(N)], [[], [], '', '1 of 6 agents']);
  assert.ok(!w.held.has(T.id) && w.held.has(N.id)); assert.equal(kept(w).id, N.id);
  has(await w.get('o'), 'Add a search', 'the project as it is now');
  await w.call('o', 'set_plan', { tasks: [task('1', 'a')] }); const l = w.calls.slice(n);
  assert.ok(l.findIndex((c) => c.startsWith('remove')) < l.findIndex((c) => c.startsWith('add'))); assert.ok(w.a('b1').t);
  await play(w); assert.equal(w.E.TT.st, 'met');
});
```

  Further tests:
  - `'only the user\'s click with a text begins it'`: `false` and nothing changed for a scripted event, `detail: 2`, an empty text, a team that runs, one that was stopped and then put in, and a second call while the first checks.
  - `'a refused next goal changes nothing'`, with a toast, for: a missing program, `opts.cannot`, a push at work (`T.ship.st='run'`), and another team in the settings (`store` has one with another id, which stays). `TT` is still T, the orchestrator's window is open, `w.held` has no new id.
  - `'an open push question is answered with not now'`: `w.pushes` is `[false]`, then the new goal is in the box.
  - `'the orchestrator is told at once, or later when the user types there'`: at rest `typed` gets the `get` line once; with `tmKeys` true nothing is typed, and once it is false the reminder of `ttWatch` does it.
  - `'an orchestrator whose program ended is opened again with its session'`: `ag.st='ended'` before Send; after 5 ticks `w.sids` ends with its session, and `w.get('o')` has the new goal and the earlier summary.
  - `'closed during the checks'`: the user closes the orchestrator's window while `teamCan` waits; `TT` is null and no id is held.
  - `'the next goal survives a restart'`: `goOn(w)`, then `play(w)` to `met`; also when Helm closes while the old folders are being removed: the sweep takes the rest.
  - Drawn: the group keeps its place and mode, there is one `.ttg`, the orchestrator's window has one `.tt-ab`, and the focus is not in that window.
- [ ] **Step 3: Run the team checks.** Expected: FAIL, `w.E.ttNextGoal is not a function`.
- [ ] **Step 4: Pull out** `ttNew`, `ttAble` and `ttOut` with no change in behavior. In `writes()` of the test the search for `T=TT={id` also takes `const T={id`. Run the team checks. Expected: only the new tests fail.
- [ ] **Step 5: `ttNextGoal`.** The order matters:
  1. Refuse as the tests say. Read `store.get(TM_KEPT)` itself: `ttKept` gives null while a team is open. Set `T.nexting`.
  2. `await Promise.all(T.leaving||[])`, then `N=ttNew(...)` and `ttAble(N,()=>TT!==T)`. A refusal: `ttFree(N.id)`, toast `The next goal did not start. ` and why.
  3. Without a pause in between: `ttPush(false)` if the question is open; take the window off the old orchestrator (`a.t=null`), or `ttOut` and Close would shut it; `TT=N`; `ttAgent('orchestrator',...)` with the window, `sid` and the old `since` (`tmStopped` needs a stop after `since`); `ttPass(T,N)`; `TM.free=N.free`; the timer; `ttWork(o,TMR.nextGoal(...))`; `ttSave(true)`.
  4. `TT_CLOSING.add(T.id)` and `N.git(()=>ttOut(T)).catch(()=>{})` before anything else uses `N.git`.
  5. `tmType(t,TT_REMIND.get)` when the box still waits, the window rests, its program has not ended and `!tmKeys(t)`; then `o.told=1`.
  Log `team goes on with a next goal` with `{tasks, files}` of the old one.
- [ ] **Step 6: The words.** `TMR.nextGoal(goal,builders)`:

```text
The user has a next goal for this team:

<goal>

Your last goal is met, and its work is in the user's project. The user may have changed or committed it since. Builders start from the project as it is now. Plan only the new goal with set_plan: the old tasks are done, and Helm does not know them any more.

At most <n> builders work at the same time. Tasks beyond that wait.
```

  `ttWhere` of an orchestrator adds `What the team did before:` and `T.earlier`.
- [ ] **Step 7: `ttPass`** in `3244`: remember rect, mode, `lay` and `down` of T; take T's frame away without what `ttUndraw` does to the windows; `ttFrame(N)`, set the four again; do not call `ttSeat`; then `teamRaise`, and `ttKeys()` if the focus was in the old frame. Never focus the orchestrator's terminal: `tmKeys` would hold Helm's line back. In the demo `ttNextGoal` skips the checks and git, and `ttDemo` runs its steps with the window that is there.
- [ ] **Step 8: Tables.** `THROUGH`: `'3242 ttNextGoal 1': 'user'`. `ENDS` and `FIELDS` as the tests ask.
- [ ] **Step 9: The Rust test** in `team_git.rs`, `a_next_team_starts_from_what_the_first_one_left`: team `t1` puts `a.txt` in the project uncommitted; `t1` is removed; a team `t2` made from `snapshot` has it in `m`; `t2` changes the same line of `a.txt` and puts it in; the user's file has the second version and nothing is kept beside it. The same after the user committed the first work. Expected: PASS without a change in the code. If it fails, stop and report. Run `cargo test --manifest-path src-tauri/Cargo.toml --lib -- team_git::`.
- [ ] **Step 10: Run the team checks.** Expected: PASS. No Playwright run: nothing on the screen calls this yet. **Commit** `Teams: the engine can go on with a next goal after the first one is met, with the same orchestrator`.

---

### Task 4: The popup, Stay and "What is next?"

**Files:**
- Create: `page/script/3245-the-goal-is-met.js` (after `3244` in `page/order.txt`, tags `@agents`, `@board`), `page/style/2032-the-goal-is-met.css` (after `2031`, same tags)
- Modify: `323` (`TMR.goalMet`, `TMR.lasted`, `rests`, `line`, `word`, `about`, `tree`), `324` (`teamPushOf`, `teamRaise`), `3241` (`ttCall`, `ttPutting`'s text, `ttMet`, `began`), `3244` (`ttClick`, `ttNow`, `ttFit`, `ttUndraw`, `ttAside`, `ttKeys`, `ttDemo`), `690`, `012-look.css`, `140-mission-control-strip.css` (its `html.lite` rule), `e2e/areas.json`, `CHANGELOG.md`
- Test: `e2e/team-rules.test.mjs`, `e2e/team-engine.test.mjs` (`drawing` also takes `3245`), `e2e/tests/team-view.spec.ts`, `team-tree.spec.ts`

**Interfaces:**
- Consumes: `ttNextGoal(e,text)`, `T.nexting`, `T.heldMs`, `ttPush`, `ttAskClose`, `teamShipSay(add,S)`, `TT_TWICE`, `teamRect()`
- Produces:
  - `TMR.lasted(ms): string` (`45 s`, `7 min 20 s`, `1 h 5 min`)
  - `TMR.goalMet(S): {text, put:{l,more,small}, rest:[{head,l}]}`; `rest` holds only what is known
  - `ttPopDraw()` (end of `ttNow`), `ttPopFit(r)` (`ttFit`), `ttPopTakes(e): boolean`
  - on T: `began`, `took` (ms, 0: not known), `pushed` (`{ok, to}`, written by `teamPushOf`), and only for the view `pop` (the element), `popAt`, `popOff`
  - `data-g`: `next`, `stay`, `nextsend`; Close, Push and Not now keep `close`, `push`, `nopush`

**What Nova may do:** press `next`. New entry in `NOVA_PRESS_NEVER`: `{sel:'.tt-pop button,.tt-pop textarea',why:'Only you say what the team does next'}`.

- [ ] **Step 1: Failing tests of the words**

```js
test('the end says only what Helm knows', () => {
  const S = drawn({ st: 'met', sum: 'All done', put: ['a', 'b'], work: ['a', 'b'], check: 'npm test', took: 440000, n: { b: 2 } }), g = TMR.goalMet(S);
  assert.deepEqual([g.text, g.put], ['All done', { l: ['a', 'b'], more: '', small: 'Not committed.' }]);
  assert.deepEqual(g.rest, [{ head: 'Checked', l: ['"npm test" passed on all the work together.'] }, { head: 'Time', l: ['7 min 20 s, 2 builders'] }, { head: 'Not done', l: ['Nothing is pushed.'] }]);
  assert.deepEqual(TMR.goalMet({ ...S, check: '', took: 0 }).rest.map((x) => x.head), ['Not done']);
  assert.deepEqual(TMR.goalMet({ ...S, put: [], work: [] }).put, { l: [], more: '', small: 'Nothing in your project had to change.' });
  assert.equal(TMR.goalMet({ ...S, put: [...'abcdefghijkl'] }).put.more, 'and 4 more');
  const last = (x) => TMR.goalMet({ ...S, ...x }).rest.at(-1);
  assert.deepEqual([last({ pushed: { ok: true, to: 'main' } }), last({ pushed: { ok: false } }).l, last({ ship: { st: 'run' } }).l], [{ head: 'Pushed', l: ['Committed and pushed (main).'] }, ['The push did not go through.'], ['Pushing now.']]);
  S.tasks[0].left = { why: 'Fine for now' }; has(last({}).l[1], '1 task was accepted with problems');
});
```

  Change the tests that expect `'Done'` for a met team's orchestrator to `'Waiting for your next goal'`, the bar to `Goal reached, waiting for your next goal`, and in `strip(...)` to `done WAITING FOR YOUR NEXT GOAL`. A git reviewer that is done still says `Done`; a team that was stopped and then put in does not wait.

- [ ] **Step 2: Failing tests of the popup**, drawn (`const pop=w=>w.E.TT.pop`, `press=(w,g)=>{w.clock+=1000;pop(w).querySelector('[data-g='+g+']').fire('click');}`):
  - `'the goal is met: the popup shows once, over the group, and takes no keys'`: there after `play`, `document.activeElement` unchanged, its `zIndex` above every window of the team also after `bringToFront` of one; `nextsend` is off while the field is empty or only spaces.
  - `'Stay leaves the orchestrator, the tree and the result'`: only `lead` has a window; the popup is gone and stays gone after more draws; the result has `[data-g=next]`, which brings it back with the text typed before; Esc in it is Stay, Esc from a terminal is not, nor one while text is composed.
  - `'the buttons take only a real, late, single click'`: for `close`, `stay`, `nextsend`, `push` and `nopush`: nothing for a scripted click, `detail: 2`, and within `TT_TWICE` after it came, after the push question came in, and after Helm was hidden.
  - `'a push question that comes in leaves the field alone'`: the same textarea element, its text and the focus; `[data-g=push]` works through `ttPush`; after it `Not done` or `Pushed` says what happened.
  - `'Send begins the next goal'`: `N.goal` is the text and the popup is gone; refused, the popup stays with the text and Send is on again; while `T.nexting` or a push runs it is off.
  - `'not on the screen, not shown'`: folded or minimized at the end it shows when the group opens; not for a team that was put in after Stop.
  - `'a plan nobody asked for is refused after the goal'`: `set_plan` of a met orchestrator gives an error with `What is next?`; no builder opens; the reply to `goal_met` names it too.
  - Nova: `next` in `may`; `stay` and `nextsend`, tested with the box `tt-pop`, in `no`, also `close`, `push`, `nopush` and the textarea there (press and type). The test reads the buttons of `3245` too.
- [ ] **Step 3: Run the team checks.** Expected: FAIL, `TMR.goalMet is not a function`.
- [ ] **Step 4: Words and facts.** `T.began` is set in `ttStart` and `ttNextGoal` and is not kept; `ttMet` and the end of the demo set `T.took` to the time since then without `T.heldMs`, or 0. Texts for the orchestrator:
  - `ttCall` after the goal, for a tool other than `get_work` and `ship`, as an error: `The goal is met, and nothing was changed. New work starts only when the user clicks "What is next?" in the team and sends it there. Tell the user that, and stop.`
  - the reply to `goal_met` ends: `Then stop. If the user writes you more work here, tell them to click "What is next?" in the team.`
- [ ] **Step 5: The popup.** `.tt-pop` is a `section` on `board` with a scrim and a card, `role="dialog"`, `aria-label="The goal is met"`, not modal. `ttPopFit` gives it the group's place and size; `teamRaise` puts it over the team's windows and counts it in its early return. The card is 600 px or the group's width less 24 px, scrolls inside, keeps its buttons in reach, and has one column under 640 px. The files and the facts are redrawn only when they changed; the field never. Every such redraw, a move, a new size and `visibilitychange` set `popAt`. In `ttClick` every button in `.tt-pop` first needs `ttPopTakes(e)`, and Push then does not look at `T.readAt`. Text from agents is set as text only. Esc: `/* keys: app.escape */`, on `document`, only with the focus in the popup or on `body`. `.tt-say` says `The goal is met.` once.
- [ ] **Step 6: The look.** Colors from the tokens of `010` for light and dark, not the mockup's fixed ones. Scrim: `.peek-scrim`'s 220 ms. Card: the entrance of `.dlg` (opacity 160 ms, scale from .96 on its spring). The ring: 44 px, circle `r=23` dash 145 in .5 s after .14 s, check dash 32 in .3 s after .5 s, `cubic-bezier(.23,1,.32,1)`. `prefers-reduced-motion`: both drawn at once, no scale. The flat and lite looks get the card as they get `.dlg`.
- [ ] **Step 7: The result.** In `ttAside` the button `What is next?` (`mini pri`, `data-g="next"`) takes the place of the line about a new team. `ttKeys` goes to the popup's first button while it shows.
- [ ] **Step 8: Run the team checks.** Expected: PASS.
- [ ] **Step 9: Specs.** `team-view.spec.ts` (demo): the run ends with the popup, in light and dark; every button is inside the group at the narrow size too; Stay, `What is next?`, Send plays the run again; with `reducedMotion: 'reduce'` the ring has no animation. The demo tests that act after the end press Stay first. `team-tree.spec.ts`: `'after the goal: Stay, then a next goal with the same orchestrator'`: Stay, its window is the same tile, a real Send, `get_work` has the new goal, `set_plan` opens `b1` whose folder has the first goal's uncommitted change, and `goal_met` puts the second one in. The push test answers in the popup, and its `DONE` becomes `WAITING FOR YOUR NEXT GOAL`.
- [ ] **Step 10: Changelog (replace "For more work after that, start a new team"), the one Playwright run, commit** `Teams: when the goal is met a popup says what was done and asks what is next, and the team can stay or go on with more work`.

---

### Task 5: Documents and the last checks

**Files:** Modify: `docs/ARCHITECTURE.md` (its section "A team with several builders"), `docs/DECISIONS.md`, `docs/ROADMAP.md`, `.claude/rules/architecture.md`, `CLAUDE.md`

- [ ] **Step 1: `DECISIONS.md`.** A section `## A team with several builders: pause, the end and more work (round 96 B, the user, 2026-12-26)` with D1 to D6 as the user's decisions, and "The builders' calls, not yet seen by the user" with the spec's My calls. Take out the bullets they replace: `No Pause button`, `Nova does not start such a team by herself` (her not stopping one stays) and `New work after the goal is met needs a new team`. D6 as one line: Claude builders keep the user's own MCP servers also when they do not ask.
- [ ] **Step 2: `ARCHITECTURE.md`.** The gate and held calls, `ttNew`, `ttAble` and `ttOut`, the hand-over to a next goal, part `3245`, Nova's start with `read`. Take out "There is no Pause", "more work needs a new team" and the sentences that say she only opens the window.
- [ ] **Step 3: Rule files.** `architecture.md` names `3245` with `2032`, and: `A pause never changes T.st; what may begin work waits at ttGate.` `CLAUDE.md`: check that its rule says what Tasks 1 to 4 built. `ROADMAP.md`: take out the Pause item; add the kept form of a met team, and note at the two merges of the user's changes in a row that a next goal does not make it more likely.
- [ ] **Step 4: Look for what is left:** `rg -n "cannot be paused|start a new one|needs a new team|only opens the start window|has no pause" page docs CLAUDE.md CHANGELOG.md .claude`. Expected: nothing about this team outside `docs/superpowers/`. `rg -n "[\x{2013}\x{2014}]"` over the lines this plan added. Expected: none.
- [ ] **Step 5: Run** the team checks, then `node --test e2e/smart/smart.test.mjs e2e/affected.test.mjs`, then `node --test tools/build-site.test.mjs`. Expected: PASS. Then `npm run e2e:affected -- --dry` in `e2e`, and report what it selects. It runs nothing.
- [ ] **Step 6: Commit** `Teams: the documents say how a pause, the end of a goal, a next goal and Nova's start work`.
- [ ] **Step 7: Report for the controller** what only a real run shows: a pause with real Claude Code and Codex windows (whether each keeps a held call open for long), Helm's line after Send in a window at rest, and the spoken approval in English and Hebrew.
