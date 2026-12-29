# Auto-model for Codex

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Follow the code in [codexauto.rs](../../../src-tauri/src/codexauto.rs) (the pick), [codexhelper.rs](../../../src-tauri/src/codexhelper.rs) and [codexmodels.rs](../../../src-tauri/src/codexmodels.rs), and in the page [part 081](../../../page/script/081-codex-models.js), with [codex-models.spec.ts](../../../e2e/tests/codex-models.spec.ts). What Codex can and cannot do was found on 2026-12-24 with the version of that day, so test it again before building on it. Claude's version is [the live model list](2026-12-22-auto-model-live-list-design.md).

Date: 2026-12-24. The user said yes after the research; this records what was found and what is built.

## What Codex allows (0.180.0, tried with its real terminal and a fake model)

- Hooks cannot change the model: `UserPromptSubmit` may only add context or stop.
- The app server can: `turn/start` takes `model` and `effort`, for that turn and the ones after it.
- `codex --remote ws://...` runs the normal terminal against an app server. Resume, a new chat, `/model`, hooks and the
  question to trust them work. `--remote-auth-token-env` sends a key.
- OpenAI calls the app server experimental.

## How it works

- `codexauto.rs` listens on one port of 127.0.0.1. A connection needs its window's own key and must have no `Origin`.
- Each connection gets its own `codex app-server` over stdio, in the window's folder and with its variables, so hooks
  and Helm's tool work as before. Helm's `-c` for its tool goes to the server, because the terminal does not pass it on.
- Everything is forwarded as it is, except a `turn/start` of a normal conversation. One more app server, for all windows,
  asks the newest Luna at low effort which model fits (its answer has a fixed form), then the message goes on with it.
- The answer is checked: a risky task goes to the strongest model at high effort, an unsure cheap pick to Sol, no level is
  over the user's limit, and a long conversation does not move to a model it does not fit.
- The same task keeps its model and Codex its cache, unless the user says the last try fell short: then one step up.

## When it does not pick

- Off, a short "yes" or "go on", a model chosen with `/model` in this conversation, Codex's own side chats.
- No answer in 7 s or an error: the message goes on as it was, and the next minute has no wait.
- Codex refuses the changed message: it is sent again as it was.
- The app server does not start: the window opens as usual, and Helm says so.

## Codex's own helper agents

- Codex encrypts a helper's task (`spawn_agent`), so Helm sees only its short name and cannot judge it. Codex can: it wrote
  the task. Its own rules say to choose a model only when the user asks for it.
- So `helm.exe --codex-helper` tells it to, at the start of a session and of a helper, with the user's models and limits. A
  `PreToolUse` hook on `spawn_agent` then holds the choice to them; nothing chosen stays nothing.
- Nine real tasks with such a note: every helper got a fitting model (Luna 4, Sol 2, Astra 3, one of them named by the
  user). Without it both helpers kept the main model.
- The hooks are passed to the window's app server with `-c`, so the user's `hooks.json` does not change. Codex runs them only
  after the user trusts them once.
- The helper starts without the conversation (`fork_turns: "none"`), as Codex asks for another model; the note says to write
  it all in the task.

## Not in it

- Team windows (their tasks come through Helm's tool, not as messages).
- Codex outside Helm.
