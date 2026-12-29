# Auto-model live list and effort limits: Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. `MODS` was the user's own folder when this was written. Copies of both mods now ship with the app: [auto-model](../../../src-tauri/mods/auto-model) and [watch](../../../src-tauri/mods/watch), installed by [mods.rs](../../../src-tauri/src/mods.rs). Nova and the mods share file formats, so change both sides together ([CLAUDE.md](../../../CLAUDE.md)). The sliders are in [part 080](../../../page/script/080-settings-sheet.js), the reading and writing in [automodel.rs](../../../src-tauri/src/automodel.rs). Design: [the live list](../specs/2026-12-22-auto-model-live-list-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-model picks from the current Claude models, and each model has a highest allowed effort set with a slider.

**Architecture:** The auto-model mod fetches and caches the model list, owns every rule, and writes the state. The watch mod relays state and clicks. Helm reads the same two files (`models.json`, `settings.json`), draws the sliders and sends choices.

**Tech Stack:** Claude Code mods (TypeScript, `claude plugin test`), Rust (Tauri 2), the page's plain JS and CSS, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-auto-model-live-list-design.md`

## Global Constraints

- `MODS` is `~/.claude/mods`. It is not a git repo: copy `auto-model` and `watch` to the scratchpad before the first edit.
- No commits, no pushes, no branches unless the user asks.
- Effort levels, in order: `low`, `medium`, `high`, `xhigh`, `max`. Shown as Low, Medium, High, Extra high, Max. A missing limit is `high`.
- A model name (line) matches `/^[a-z][a-z0-9-]{0,23}$/` and is not `all` or `reset`. Every layer checks it: it ends up in a command line.
- No em or en dashes and no emojis in text users see. Never log model ids with URLs, prompts or credentials.
- Do not run e2e tests while building. They run once, before a rebuild, after telling the user (Task 5).
- Live sessions load the mods: a mod must pass its tests before its files are left in place.

## Review Focus

- Models API unreachable, or a 401: the session starts normally and uses the last list. (Task 1)
- `models.json` or `settings.json` is damaged or half written: treated as missing. (Tasks 1, 3)
- A limit is lowered below the current pick's effort: the next request already runs lower. (Task 2)
- A slider is dragged through several levels: one save, and an incoming state update does not move it under the pointer. (Task 4)
- An older mod with a newer Helm, or the reverse: switches still work, no sliders, no errors. (Tasks 3, 4)

---

### Task 1: The model list (auto-model mod)

**Files:**
- Create: `MODS/auto-model/hooks/list.ts` (pure), `MODS/auto-model/tests/list.test.ts`
- Modify: `MODS/auto-model/types/index.d.ts`, `MODS/auto-model/hooks/register.ts`

**Interfaces, produced:**
- `type Effort = 'low'|'medium'|'high'|'xhigh'|'max'`; `Tier` becomes `string`
- `type Model = { line: string; id: string; version: string; window: number; efforts: Effort[] }`; `type ModelList = { at: number; models: Model[] }`
- `KNOWN: readonly Tier[]` (the four, weakest first), `EFFORTS: readonly Effort[]`, `isLine(v: unknown): v is string`
- `fromApi(text: string, at: number): ModelList | null`, `listOf(text: string): ModelList | null` (the cache file), `FALLBACK: ModelList` (`at: 0`, id = alias, version `''`, window 200000, all efforts)
- `isStale(list: ModelList | null, now: number): boolean` (24 h)
- in `register.ts`: `listNow($): Promise<ModelList>` and `refreshList($): Promise<void>`

- [ ] **Step 1: Write the failing tests** in `list.test.ts`, on an API body with Opus 5.5 and 5.6, Haiku 5.5, a retired Sonnet 9 beside an active Sonnet 5.6, a made-up line `lyra` 1, and one entry with `line: null`:
  - `fromApi` gives lines `haiku, sonnet, opus, lyra`; opus is `{id:'claude-opus-5-6', version:'5.6', window:1000000}`; sonnet is 5.6; the null line is gone
  - a model whose `capabilities.effort.xhigh.supported` is false has no `xhigh`; one with effort unsupported has `[]`
  - `fromApi('nope', 1)`, `fromApi('{"data":[]}', 1)` and `listOf('{"at":1')` are `null`
  - lines named `all`, `reset` or `a b` are dropped
  - `isStale` is true for null and at 24 h, false one minute before
  - session wiring (mock `session.authorize`, `http.fetch`, `fs`): a stale list writes `models.json` once; status 401, a rejected fetch and a null authorization write nothing and `session.start` still resolves; `session.start` resolves while the fetch is still pending
- [ ] **Step 2:** `claude plugin test MODS/auto-model`. Expected: the new file fails, the old 24 pass.
- [ ] **Step 3: Implement.** Version comes from `display_name` (the trailing number); newest is the latest `created_at` among `lifecycle === 'active'`, or among all when none is active. Request: `GET https://api.anthropic.com/v1/models?limit=100`, `anthropic-version: 2023-06-01`, plus `anthropic-beta: oauth-2025-04-20` for a `bearer` kind, `auth: handle`, 15 s timeout. `session.start` calls `refreshList` without awaiting it; `$.clock.every(3600000)` calls it again.
- [ ] **Step 4:** Same command. Expected: all pass.

### Task 2: Choosing with the list and the limits (auto-model mod)

**Files:**
- Modify: `MODS/auto-model/hooks/models.ts`, `hooks/pick.ts`, `hooks/register.ts`, `types/index.d.ts`, `tests/auto.test.ts`, `.claude-plugin/plugin.json` (version 0.4.0)

**Interfaces:**
- Consumes: everything from Task 1
- Produces:
  - `type Efforts = Partial<Record<Tier, Effort>>`; `Choice = { models: Tier[]; efforts: Efforts; at: number }`
  - `inForce(saved, own): { models: readonly Tier[]; efforts: Efforts; own: boolean }`
  - `parseModels(text: string, lines: readonly Tier[]): { models: Tier[]; efforts: Efforts } | null`
  - `fit(model, allowed, lines?: readonly Tier[])` (as now, on the list's order)
  - `capEffort(effort: Effort, limit: Effort | undefined, supported: readonly Effort[]): Effort | undefined` (undefined when the model takes no effort)
  - `systemFor(list: ModelList, allowed: readonly Tier[], efforts: Efforts): string`, replacing `SYSTEM`
  - `settle(v, allowed, efforts, list): Verdict`, `guard(pick, contextTokens, current, allowed, list): Pick | null`
  - session file and Helm state: `{enabled, label, reason, models, efforts, own, list}`; `efforts` holds a level for every line, `list` is `[{line, version}]`

- [ ] **Step 1: Write the failing tests:**
  - `capEffort('max','high',all)` is `high`; `('low','high',all)` is `low`; `('xhigh','max',['low','medium','high','max'])` is `high`; `('high',undefined,all)` is `high`; `('high','high',[])` is `undefined`
  - `choiceOf('{"models":["opus"],"at":5}')` has `efforts: {}`; a wrong level in a file is dropped and the rest is kept
  - `parseModels('haiku:medium opus', lines)` gives both models and `{haiku:'medium'}`; `opus:huge` and `gpt` give null
  - `/auto-model models opus:xhigh` keeps Haiku's saved limit; `models reset` drops the session's models and limits
  - a verdict of opus/max with limit `xhigh` sends `claude-opus-5-6/xhigh`; with no limit it sends `/high`
  - a risky task with Opus limited to `medium` sends `/medium`
  - lowering Opus to `low` while a pick is running makes the next request `/low`; raising it back leaves `/low` until a new task
  - `!opus:max` and `!opus:xhigh fix it` send that level whatever the limit; `!lyra` works when the list has `lyra`
  - a picked subagent with limit `max` and verdict `max` runs at `high`; with limit `low` at `low`; an agent whose call named its model is only held to `high`
  - auto on with no pick yet: a session at `max` with limit `high` sends `high`
  - `guard`: 300k tokens may move to a 1M Haiku; at 170k a 200k Haiku gives way to the next allowed model that fits; null when none fits
  - `systemFor` names only allowed models, has `Opus 5.6`, leaves out levels over a model's limit, and says of `lyra` to use it only when the request names it
  - without a list, requests still name aliases (`opus/medium`), so the existing tests keep their expectations
- [ ] **Step 2:** `claude plugin test MODS/auto-model`. Expected: the new tests fail.
- [ ] **Step 3: Implement** as the spec's "Choosing" and "The choice" say. Labels: `xhigh` is `xhigh`, `max` is `max`. `noticeModels` also notices a changed list. `Pick.model` stays the line; the id is looked up when a request or spawn goes out.
- [ ] **Step 4:** Same command. Expected: all pass.
- [ ] **Step 5: Live check** with `claude -p --plugin-dir MODS/auto-model` in the scratchpad: `models.json` appears with four lines, and the reply's model is the id of the pick. Then check that a request by id keeps the 1M window that the alias gives (compare the context window Claude Code reports for each). If it does not, send the alias whenever the alias resolves to the same id.

### Task 3: Carrying limits through (watch mod and Rust)

**Files:**
- Modify: `MODS/watch/hooks/helm.ts`, `hooks/register.tsx`, `types/index.d.ts`, `tests/helm.test.ts`
- Modify: `src-tauri/src/automodel.rs`, `src-tauri/src/work.rs`, `src-tauri/src/commands.rs`

**Interfaces, produced:**
- Click: `{n, act:'models', models: string[], efforts?: Record<string, Effort>}`, passed on as `models haiku:medium opus:high`
- `AutoCell` gains `efforts?: Record<string,string>` and `list?: {line,version}[]`
- Rust: `pub struct Choice { models: Vec<String>, efforts: BTreeMap<String,String>, list: Vec<Line> }`, `pub struct Line { line: String, version: String }`; `read(dir) -> Choice`; `write(dir, models, efforts) -> Result<Choice, String>`
- Commands: `auto_models() -> Option<Choice>`; `set_auto_models(models, efforts) -> Choice`

- [ ] **Step 1: Write the failing tests.** Watch: `efforts:{opus:'xhigh'}` becomes the args `models opus:xhigh`; `{opus:'max; rm'}` and the model `off; rm` are refused; a click without `efforts` works as today. Rust (in the modules' own `tests`): the choice round-trips with efforts; an old file without `efforts` reads as `high` for every line; a damaged `models.json` gives the four names with an empty version; a line in `models.json` can be saved and one that is in neither is refused; a wrong level is refused and nothing is written; `Click::Models` without `efforts` still deserializes.
- [ ] **Step 2:** `claude plugin test MODS/watch` and `cargo test --manifest-path src-tauri/Cargo.toml --lib -- automodel:: work::`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** `read` fills `efforts` for every line, so the page never has to guess.
- [ ] **Step 4:** Same commands, then `cargo clippy`. Expected: all pass, no new warnings.

### Task 4: The sliders (Helm's page)

**Files:**
- Modify: `page/script/080-settings-sheet.js` (`AM`, `amRows`, `amPaint`, `amRead`, `amSetAll`), `page/script/440-agent-cockpit.js` (state reading, `wkCells`, `amOpen`, `amPanel`, `amSet`), `page/script/450-the-drawer-and-its-cards.js` (demo), `page/script/560-function-tauridesktop.js`, `page/style/150-agent-cockpit-round-7.css`
- Test: `e2e/tests/auto-models.spec.ts`

**Interfaces:**
- Consumes: Task 3's commands, click and state
- Produces: a choice object `{models, efforts, list}` used by `AM.all`, `t.wk.auto` and `wkPend.models`; `amRows(c)`, `amPaint(box, c, wait, off)`; sliders are `input[type=range][data-am-e="<line>"]`, 0 to 4

- [ ] **Step 1: Write the tests** (they run in Task 5):
  - demo: four sliders at High, `Opus 5.6` in its row; moving Opus to Extra high in the gear changes that session only and shows "This session has its own choice"; in Settings it changes both windows
  - demo: three quick changes make one save, with the last level; a state update during a drag leaves the slider where it is
  - demo: Fable off has a disabled slider; turning it on enables it
  - demo: arrow keys work, `aria-valuetext` is the level's name, and the slider has the focus again after saving
  - a state without `efforts` shows switches and no sliders
  - app: a slider in Settings writes `efforts` to `settings.json`; one in the gear writes a click with `efforts`; a sandbox `models.json` with `lyra` shows its row, off, with "New, no guidance yet"
- [ ] **Step 2: Implement** the look of `mockups/round83/c-per-model.html`, sizes through `--k`. A line the page does not know is drawn in `#98989D` with its name capitalized. The save waits 400 ms after the last `input`, and goes out at once when the panel or Settings closes. While one is pending every control is disabled, as the switches are today. A change is answered when both models and efforts match.
- [ ] **Step 3: Check the demo** with `tools/preview.ps1` and `agent-browser`: compare both places with the mockup, at the smallest and largest text size, and check the gear panel in a short window. Expected: nothing cut off, no console errors.
- [ ] **Step 4:** `npm run check:tags` in `e2e`. Expected: pass.

### Task 5: Docs and the final checks

**Files:**
- Modify: `CHANGELOG.md` (under `## [Unreleased]`), `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` (the round 18 paragraph and `automodel`), `.claude/rules/architecture.md:127`

- [ ] **Step 1:** DECISIONS: round 83, C picked by the user on 2026-12-22, newest of each line, subagents stay at High. ARCHITECTURE: both files' formats and which mod owns which rule. CHANGELOG, Added: a highest effort for each model, and model versions, in Settings and the gear.
- [ ] **Step 2:** Both mods' tests, the Rust tests and `cargo clippy` once more. Expected: all pass.
- [ ] **Step 3:** Tell the user what the e2e run covers and why, then `npm run e2e:affected` in `e2e`. Expected: all pass.
- [ ] **Step 4:** Report. Offer to run `capture.ps1` in `claude-config`. The installer build, commit and push wait for the user.
