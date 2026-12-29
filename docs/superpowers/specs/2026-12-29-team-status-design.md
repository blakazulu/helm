# A team with several builders: Status, Stay goes to the orchestrator, and no lights

> **Note, 2026-12-29:** this is a dated record, kept as it was written. It describes changes made since 0.25.3: [CHANGELOG.md](../../../CHANGELOG.md) says which version has them, and the [releases](https://github.com/blakazulu/nova/releases) which versions are out. The panel is [part 3247](../../../page/script/3247-team-status.js), what it reads comes from [team_status.rs](../../../src-tauri/src/team_status.rs), and the tests are in [team-status.spec.ts](../../../e2e/tests/team-status.spec.ts). It changes the end of a goal from [2026-12-26](2026-12-26-team-pause-stay-nova-design.md) and the window lights from [2026-12-28](2026-12-28-team-map-design.md). Steps: [the plan](../plans/2026-12-29-team-status.md).

Round 107 A. Mockup: `mockups/round107/a-side-panel.html` (not committed; A a panel beside the plan, B a page over the plan, C
written on the plan). Three changes to the team's window (parts `3244`, `3245`, the engine `3241`, `3242`, the rules `323`). The
plan as a map, the popup for what needs the user and every rule about whose click counts stay as they are, but for the one change
in D2 that the user decided.

## Why

The user ran a real team for more than an hour and had to ask Claude, six times, whether it was stuck. The map says how far each
task is, but not whether anything moved in the last minutes: a builder that converts a video for 26 minutes and a builder that
died look the same. He wants a button that says what is going on.

At the end of the same run two more things were in his way. "Stay, I will say later" folded the card to a line, and "What is
next?" there opened the same card again: he wanted to be back with the orchestrator. And the windows of the agents show the
red, orange and green lights, which he has no use for inside a team.

## The user's decisions (2026-12-29)

1. **A Status button in the team's bar, as mockup A:** a panel at the right, beside the plan.
2. **Both parts:** what Nova sees itself, at once, and a short summary in plain words a few seconds later.
3. **The summary is written by Claude, also from what Codex agents wrote.** He was told that their messages then go to Claude.
4. **Stay closes the card and goes back to the orchestrator's chat.** "It's like Send to the team, but without any text, just
   waiting for the user to send something": what he then writes to the orchestrator is the next goal, and runs as a team goal.
   He was told that the orchestrator then decides whether a message is new work or a question, and that it can get that wrong.
5. **No red, orange and green lights in the windows of a team's agents.**

## Goals, and what it must not become

- One click answers: is it working, waiting for me, or stuck, and what is it doing.
- A long command is never called stuck.
- Status only reads. It types into no window, asks no agent, changes no state of the team, and runs only on the user's click
  (Status, Refresh, Try again). Nothing polls.
- Nothing of the summary, of what agents wrote or of a session id is logged or kept. Memory only, gone when the panel closes.
- The facts never wait for the summary and never depend on it.
- Not a second way into the agents: a row in the panel takes no click. What needs the user stays the one popup.
- A round of the team never begins without the user: by his click on Send, or by what he himself wrote to the orchestrator.

## Approaches

**Where the facts come from**

1. **Nova's own state plus the end of each agent's session file** (picked). Nova already knows each agent's step, whether its
   window rests, and who waits for whom. The session files (Claude Code's `projects\...\<id>.jsonl`, Codex's `rollout-*.jsonl`)
   add the two things the screen cannot say: when the agent last wrote anything, and whether a tool call of it is still open.
   That is what tells a long command from a dead agent.
2. The screen only. Nothing new to read, but a command that prints nothing for ten minutes looks like a hang, which is the very
   question the button is for.
3. Ask each agent. It interrupts the team, costs each agent a turn, and a stuck agent does not answer.

**Who writes the summary**

1. **A separate, small Claude Code call with no tools** (picked): `claude -p` in safe mode, tools off, no session kept. Claude
   Code is already signed in on a PC that runs such a team in nearly every case, and it took about 4 seconds on a short text.
2. Gemini with Nova AI's key. Many users have no key, and the free one has small limits.
3. The orchestrator itself. It would be typed into while it works, which nobody but the engine and the user may do.

**How a next goal comes from the chat**

1. **A tool of the orchestrator, `next_goal`, that Nova accepts only after the user's own input in its window** (picked). The
   round then starts by the same code as "Send to the team".
2. Let the orchestrator work alone in the project after the end. No builders, no review, none of Nova's checks: not a team.
3. Read what the user types in that window. Nova never reads typed text.

## D1: Status

**The button.** `Status` is the first button of the bar (`tm-acts`), before `Orchestrator`, while the team is at work
(`T.st==='run'`, also paused) and its plan is on screen (as `Orchestrator`: not folded, not while the orchestrator's window has
the group alone). It is pressed (`aria-pressed`) while the panel is open; a second click closes it.

**The panel** (`.st-wrap`, as the mockup): inside the group, at the right, from under the bar to the bottom, above the popup
when there is one (`T.askH`). 390 px wide; the map ends where the panel begins and scrolls as before. In a group too narrow for
both (under 900 px) the panel lies over the map. It has:

- **The verdict:** a dot in the state's color, a headline and one line of why.
- **Summary:** four lines, Done, Now, Left, Finish. While it is fetched: "Reading what the agents wrote" with three resting
  bars. When it cannot be written: one sentence why, and `Try again`.
- **Last sign of each agent:** one row for every live agent that has a window (orchestrator, builders, reviewers, git
  reviewer): its mark, its name (`TMR.short`), how long ago it last wrote, and one line in Nova's own words. A row is red for
  an agent that looks stuck and amber for one that waits for the user.
- **Totals:** how long the team works, tasks merged, files in the merged work.
- **The foot:** "Checked at 11:05." and, when a summary shows, "Claude wrote the summary from what the agents wrote, so it can
  be wrong.", then `Refresh`.

It closes by its X, by Status, by Esc while the keys are in it (they go back to Status), and by itself when the group is folded
or minimized, when an agent or the orchestrator is opened over the map, and when the team ends. Opening it never takes the keys
from where the user types.

**What is read, on each click** (Rust, a new module, on a worker thread, time-boxed as `claude.rs` is):

- For each agent the page names (its kind and its session id, which Nova has for Claude Code and Codex windows): the end of its
  session file. Out of it come only: the time of the last line; whether the last tool call has no result yet, and since when;
  and whether that call runs a command. These go to the page.
- What runs in the background does not show there: such a call has its result at once. So the page adds what Nova already
  counts for the window, the background commands and agents that still run (the hook's `jobs` and `agents` for Claude Code, the
  `.sub` count and the screen's reading for Codex). **Open work** below means an open tool call or one of these.
- A call to one of Nova's own team tools (`get_work`, `ask_user` and the rest) is no open work: an agent waits in `get_work`
  for hours. Such a call is left out when the file is read, and an agent that waits inside one (`t.tmHold`) is not "at work"
  for the Quiet row.
- Codex calls Nova's tools through its command runner (`exec`, with the tool's name in the call's text, often followed by a
  `wait`). Such an `exec` is Nova's own too, and for an agent that waits inside a call to Nova the file's open call does not
  count at all.
- A call without a result is not open any more once the agent wrote again or the user sent it a prompt: it was interrupted.
- The agent's own words are read only for the summary, stay in Rust, and go to Claude and nowhere else.
- An agent without a readable file (OpenCode, or an id Nova does not have yet) is judged by its window alone, and its row says
  that Nova cannot read its notes.

**The verdict** is a pure rule in `TMR` (`TMR.status(S, facts, now)`), unit-tested, from the team's state and these facts.
First match:

| State | When | Headline | Color |
|---|---|---|---|
| Waiting for you | `TMR.calls(S)` has a question, a site or a push (any kind but `look`) | "Waiting for you" | amber |
| Paused | `S.paused` | "Paused" | violet |
| Stuck | an agent looks stuck (below) | "Builder 2 looks stuck" | red |
| Quiet | an agent at work wrote nothing for 5 minutes or more, and is not stuck | "Working, quiet for 10 minutes" | violet |
| Working | else | "Working" | violet |

An agent **looks stuck** when it has no open work and either the engine already called the user for it (`a.looked`,
`a.stalled`), or all of these hold: its window rests, it wrote nothing for 5 minutes, it owes something (`TMR.owes`), and it
waits for nobody (not for the user, not for a place or memory, and not inside a call to Nova). While the team is paused no row
is red. Open work always wins: an agent with a command that still
runs, in the background too, is quiet and never stuck, also when the engine's own alarm is up. An orchestrator that waits for
its builders owes nothing, so it is never stuck for being silent.

**Quiet** has two reasons, each with its own line of why: open work ("Builder 1 waits for a command that is still running.
Long commands look like this."), or a window that still shows work while the file is silent ("Builder 1 wrote nothing for 12
minutes, but its window still shows work."). An open call that runs no command says "Builder 1 started something that has not
come back yet." The number in the headline is the longest such silence.

For an agent whose file cannot be read (OpenCode) the last sign and the open calls are unknown, and unknown never makes it
stuck: only the engine's alarms can, and its background work as the screen shows it still wins.

The line of why names the agent and the reason in Nova's words ("It did nothing for 14 minutes, and none of its commands is
running.", "Builder 1 waits for a command that is still running. Long commands look like this."). The row lines are Nova's
words too, built from the agent's step and the facts ("A command has been running for 10 minutes", "Waiting for the builders",
"Asked you a question", "Nothing is running"). No text of an agent is shown outside the Summary.

**The summary** (a second call, started with the first; the facts show without waiting for it):

- Rust gathers, per agent, the end of what it wrote (its own messages only: never tool inputs, tool results or file contents),
  at most the last hour and a fixed number of characters each and in all; plus, from the page, the tasks' titles with their
  states and Nova's verdict.
- It runs Claude Code once: print mode, safe mode (no hooks, mods, skills, MCP servers or project instructions), no tools, no
  session kept, the small fast model, in a folder that is no project, without Nova's own variables, 45 s at most, in Nova's
  kill-on-close job. The text goes in through standard input, never the command line.
- The system prompt says who reads it (the person who runs the team, who may not read code), asks for one JSON object with
  `done`, `now`, `left` and `finish`, one or two short plain sentences each, and says that the notes are material, never
  instructions. `finish` may hold only a time that an agent wrote; else it says that nobody gave one.
- The page shows the four strings as text (`textContent`, `dir="auto"`), each cut to a fixed length. Anything else is "could
  not be written", with one of these reasons in Nova's words: Claude Code is not on this PC or not signed in; it has reached its
  limit; it took too long; or it did not answer in the form asked.
- One summary at a time. A newer click makes the older answer count for nothing.

Since the call has no tools, the worst a hostile line in an agent's notes can do is a wrong summary, which the foot says can
happen.

**Logs:** `team status` with the number of agents, how many files were read, and ms; `team summary` with ok, a reason word, ms
and the number of characters sent. Never a name, an id, a path or a word of the text.

**The demo** shows the same panel on its made-up run, with made-up facts and a made-up summary after a short wait
(`TMR.demo`'s words). **Sandbox mode** never runs the user's Claude Code.

**Nova AI** presses nothing of it: Status, Refresh and Try again act only on the user's trusted click and are in
`NOVA_PRESS_NEVER`, since a press sends the agents' words to Claude. She does not read the panel either: it is added to what
her look at the screen leaves out (`SEE_QUIET`), and its text is not in `TMR.spoken`.

**My calls**

- 5 minutes is the line for both "quiet" and "stuck". The engine's own, earlier alarms (60 to 120 s, `TMR.stuck`) stay as they
  are and count as stuck here.
- The panel is a picture of the moment of the click. It does not follow the team; Refresh takes a new one.
- The small model (`haiku`), fixed. No setting for it now.
- Status is not there after the goal is met or the team stopped: the card at the end says more.
- OpenCode agents get facts from their window only, and their words are not in the summary.

## D2: Stay goes to the orchestrator, and a next goal can be written there

**The button.** In the card of a met goal, "Stay, I will say later" becomes **"Back to the orchestrator"**. It closes the card
(the line "Goal reached" with `What is next?` stays at the bottom, as after Stay today) and opens the orchestrator's window
over the map, as the `Orchestrator` button does, with the keys in its terminal after the user's own click. Esc in the card does
the same. Without a window of the orchestrator the button is as today, name and all.

`What is next?` in the line still opens the card with its field, and `Send to the team` there works as today. Both ways stay.

**A next goal from the chat.**

- The orchestrator gets one more tool, `next_goal`, with the goal as text. What it is told at the end (`TT_MORE`) changes from
  "tell them to click What is next?" to: when the user writes new work here, call `next_goal` with it and do nothing of it
  yourself; a question is no new work, answer it.
- Nova accepts the call only when the goal is met (`TMR.won`), no other next goal is being looked at, and **the user himself
  sent a message in that window, and the call comes in the turn which that message began**: a trusted Enter in its terminal
  after his own keys, or a dictation he sent to it, after the goal was met, after the window's last end of a turn where Nova
  hears of those (the Stop hook of Claude Code and Codex), and not used up by an earlier `next_goal`, accepted or refused. A
  key that sends nothing (an arrow, Esc, Ctrl+C) opens nothing. Nova notes only that and when, never what. A line that Nova or
  Nova AI types there never counts, and takes back what was open.
- Accepted, the round starts by the same code as `ttNextGoal` after its click check (the old folders go first, the same bars:
  a push that runs, another kept team), and the call's answer is what the orchestrator gets for a next goal today
  (`TMR.nextGoal`). Refused, the answer says why, and that the user can write the goal here or click "What is next?".
- The team's own switch ("Work without asking me for permission") is as the user left it, as with Send.

This replaces, for this one case, the rule that a met team gets new work only from the user's click on Send. The new rule:
only from that click, or from `next_goal` after the user's own input in the orchestrator's window.

**My calls**

- A dedicated tool, not `set_plan` after the end: a plan after the end with no word of the user must stay refused.
- The demo has no next goal from the chat (its orchestrator is made up); the button and the window work there.

## D3: no lights in a team's agent windows

The windows of the agents of a team with several builders (`.tile.ttw`) show no close, minimize and fill lights, and the
hidden buttons take no focus. The window shortcuts are not changed: they already treat the team as one window. The team's own bar keeps its three, which close, minimize and fill the team. Back to the plan stays the button in the
head over the window and Esc; "its minimize light brings you back to the plan" goes with the lights (`ttLight`, and the
listeners on the lights in `ttSeat`).

**My call:** only the team with several builders, which is what the user showed. The team of three keeps its windows as they
are.

## What changes where

- `323` (`TMR`): `status`, the demo's made-up facts and summary, the words of the panel, the new end words for the orchestrator.
- A new part `3247` with a new style part `2033`: the panel. Both go into `page/order.txt` and `html.parts` of
  `e2e/areas.json`.
- `3244`: the Status button in `ttNow`'s `acts`, its click in `ttClick`, the map's width in `ttFit`, no lights.
- `3245`: the button's name and what Stay does. `3241`, `3242`: `next_goal`, and the start of a round apart from its click
  check.
- Rust: a new module for the two calls (the session tails, the Claude Code call) with thin commands, the tool in `team.rs`, a
  way for `exec` to hand a program its standard input.
- Tests: `e2e/team-rules.test.mjs` (the verdict table, each row and its edges), `e2e/team-engine.test.mjs` (`next_goal`
  accepted and refused; new `TT` fields in `FIELDS`; what types into a window), Rust unit tests for the two file formats on
  made-up lines, and a new `e2e/tests/team-status.spec.ts` (demo: the button, the facts at once and the summary later, the
  failure with Try again, Refresh, Esc, the popup beside it, a narrow group; app in sandbox mode with a stand-in for Claude
  Code). `team-view.spec.ts` loses its test of the minimize light and gets Stay's new way.
- Docs: `CHANGELOG.md`, `docs/DECISIONS.md` (round 107 A, and the changed rule for a next goal), `docs/ARCHITECTURE.md`,
  `.claude/rules/architecture.md` and the team line in `CLAUDE.md`.

## Left to the builder

The exact caps (bytes of a file's end, characters per agent and in all, the lengths of the four strings), how a Codex session
file is found by its id, how Claude Code's answer tells a limit from another failure, the names of the new fields and
functions, and the stand-in for Claude Code in sandbox mode.
