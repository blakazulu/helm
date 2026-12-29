# Auto-model: a live model list and a highest effort for each model

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Nova's side is [automodel.rs](../../../src-tauri/src/automodel.rs) with [auto-models.spec.ts](../../../e2e/tests/auto-models.spec.ts). The mods this text places in the user's own folder now also ship with Nova, in [src-tauri/mods](../../../src-tauri/mods), and are installed only when the user asks ([mods.rs](../../../src-tauri/src/mods.rs)). Model names and versions below are examples of that day: the list itself is live. Steps: [the plan](../plans/2026-12-22-auto-model-live-list.md). Codex has its own version in [Auto-model for Codex](2026-12-24-codex-auto-model-design.md).

Status: design agreed in chat on 2026-12-22 (round 83, variant C: `mockups/round83/c-per-model.html`).

## Why

The auto-model mod knows four fixed names. It cannot see which versions exist or what they can do, part of its rules is out of date (Haiku avoided past 150k tokens, although Haiku 5.5 holds 1M), it never picks above High, and there is no limit the user can set.

## Goals

- The mod always knows the current models: version, context size, effort levels.
- The picker chooses model and effort from that list.
- Each model has a highest allowed effort, set with a slider in Settings > Agents (every session) and in the gear panel (one session).

Not goals: choosing between versions of one model, showing prices, changing what `/model` or `/effort` do.

## Approaches

- **Where the list comes from.** Picked: Anthropic's Models API with the session's own sign-in (`$.session.authorize()`), tested on 2026-12-22: status 200, 16 models, each with `line`, `created_at`, `max_input_tokens` and `capabilities.effort`. Not picked: a list in the mod (goes stale, today's problem) and reading the docs page (its layout can change).
- **Versions.** Picked by the user: the newest of each line. Not picked: a switch for every version.
- **The limit.** Picked by the user: C, a slider for each model. Not picked: A, one slider; B, one control drawn as steps.

## The list

- `~/.claude/auto-model/models.json`: `{at, models: [{line, id, version, window, efforts}]}`, the newest active model of each line. Shared by all sessions, refreshed when older than 24 h (checked at session start and hourly), never holding up a session.
- A failed fetch changes nothing: the last good file is used. With no file: the four known names, Claude Code's own aliases, a 200k window and all five levels.
- With a list, requests name the exact id (`claude-opus-5-6`), so the version shown is the version used.
- A line the mod does not know appears after the known ones, off until turned on, described as "New, no guidance yet". When on, the picker uses it only if the request names it.

## Choosing

- The picker is shown, for each allowed model: version, what it is for, context size, and the effort levels up to its limit.
- Extra high is only for long, hard work that High would likely not finish. Max is only for rare work where nothing less will do and time does not matter.
- Order: risky work (Opus or better, High), then an unsure cheap pick (Opus, Medium), then a model that is on, then that model's limit, then the highest level that model supports at or under the limit.
- A model takes over a conversation only if the conversation fills at most 80% of its window. Otherwise the next stronger allowed model that fits takes it; if none does, the model stays.
- Lowering a limit lowers the current pick at once. Raising it waits for the next task.
- `!opus:max` ignores the switch and the limit, as `!fable` ignores the switch today.
- **Subagents never go above High**, whatever the sliders say. A limit under High also applies to picked subagents.

## The choice

- `settings.json` becomes `{models, efforts, at}`; `efforts` maps a model to its highest level. A missing one means High, today's behavior, so old files keep working.
- Models and limits are one choice: the newer of Settings' and the session's own counts, as today.
- `/auto-model models haiku:medium opus:xhigh` sets limits along with the models; a model named without one keeps the limit in force.

## In Helm

- Each model's row gets its version after the name and, below, a slider in the model's color with the level at its right: Low, Medium, High, Extra high, Max. A model that is off has a dimmed, disabled slider.
- Dragging only moves the slider. It is saved 400 ms after the last change, then behaves like a switch: a ring until it is saved or answered.
- The note says "Subagents never go above High."
- Without a list: names without versions. With an older mod that sends no limits: no sliders.
- The demo has the same controls with sample versions.

## My calls, open to correction

- The picker itself uses the newest Haiku from the list.
- Usual efforts: Haiku Low, Sonnet and Opus Medium, Fable High (the user, 2026-12-22; it was Medium before).
- A simple job with several steps is Medium. A bug in existing code, a flaky test or a schema change is High.
- When a message says the last try fell short, the running pick goes up a step: more effort when work was skipped, the next stronger allowed model when it tried and was wrong, and the other of the two when one has nothing left. Never above the limits, and never for a model the user named.
- 80% as the one context rule, replacing 150k and 180k.
