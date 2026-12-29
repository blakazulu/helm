# A team with several builders: Pause, the end, more work, and a start by Nova

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Pause and Nova AI's start after a spoken approval work as described ([part 3241](../../../page/script/3241-a-team-with-several-builders.js), [part 757](../../../page/script/757-nova-s-team.js)). The end of a goal changed twice: the popup is now a card under the plan ([part 3245](../../../page/script/3245-the-goal-is-met.js)), and in the unreleased changes "Stay" is "Back to the orchestrator", where a next goal can also be written ([2026-12-29](2026-12-29-team-status-design.md)). So "only the popup gives a met team new work" no longer holds. Steps: [the plan](../plans/2026-12-26-team-pause-stay-nova.md).

Date: 2026-12-26. Four additions to `2026-12-25-dynamic-team-design.md`, which stays the base. What is not named here stays
as it is. Mockups: `mockups/round95/a-team-tree.html` (the bar), `mockups/round96/b-result-and-next.html` (the popup),
`mockups/round96/d-after-stay.html` (after Stay).

## The user's decisions (2026-12-26)

- **D1** The bar gets Pause. A paused team is held, not over. Resume is the user's own click.
- **D2** When the goal is met, a popup over the team's group says so and asks what is next (round 96 B).
- **D3** Stay keeps the orchestrator's window, the tree and the result. The orchestrator is "Waiting for your next goal".
- **D4** "Send to the team" in that popup is the only way a met team takes new work. It replaces "New work after the goal is
  met needs a new team".
- **D5** Nova may start such a team after the user's spoken approval, as she may delete a file.
- **D6** Claude builders keep the user's own MCP servers, also with "Builders do not ask for permission" on. Nothing to build.

"My call" below marks what the decisions leave open, with what it costs if it is wrong.

## D1: Pause and Resume

A flag on the team (`T.paused`), not a new state: merges and checks at work give up as soon as the state is not `run`, and
the step they are in must be able to end.

**What waits.** A gate, which opens on Resume, Stop, Close and the goal, stands before a window opens, before each check or
install command, and before each write into the project. While it is shut no task is handed out, no merge begins and no agent
is told anything. The once-a-second look only finds new questions, so nobody is reminded, called stuck or reopened.

**What an agent sees.** It works until it next calls Helm. That call is held with what it says, and runs on Resume as if it
came then. Only `ask_user` goes through, since questions to the user still show.

**Answers while paused.**

- An agent's own question: Helm takes the answer at once and gives it to the agent on Resume.
- A question of an agent's program, such as a permission: the answer goes to its window at once. **My call:** it is the
  user's own key, and without it the step can never end. If wrong: a program does one step more while the team is held.

**The view.** Bar: `Resume, Stop, Fold`, and "Paused, 2 of 5 tasks merged". Strip: "Team: paused". An agent whose call is
held says "Paused"; one that still finishes its step keeps its own word.

**My calls**

- A question to another agent, a hand-in and a note are held too: they end a step. If wrong: an agent waits for an answer it
  could have had.
- A check, an install or a merge that already runs is not stopped (up to 10 and 20 minutes). After a merge its check waits
  for Resume. If wrong: the PC is busy a little longer after Pause.
- A window whose program ends while paused is opened again on Resume, and that is not counted as one of its two tries.
- After a restart of Helm the offer says that the team was paused, and "Go on" also ends the pause: it is the same kind of
  click. If wrong: the user has to click Pause once more.
- Pause and Resume share a place in the bar. Neither takes the second half of a double click, and Resume takes nothing in
  the first 600 ms after Pause.

Nova may pause (`team` with `pause`, or the button) and never resumes.

## D2 and D3: the popup and Stay

It is an element of its own on the board, above the group's windows, because those lie over the group's frame. Scrim and card
cover the group only. It shows for a goal that is really met (not for a team that was stopped and then had its work put in),
when the group is open on the board and Helm is visible. It brings nothing to the front.

| Part | What it says |
|---|---|
| Title | The goal is met |
| Text | the orchestrator's summary, as text only |
| In your project | the first 8 files, "and 4 more", "Not committed." Or "Nothing in your project had to change." |
| Checked | `"npm test" passed on all the work together.` Only with a check and merged work |
| Time | "7 min 20 s, 2 builders". Without the time the team was paused |
| Not done | "Nothing is pushed.", "Pushing now.", or "The push did not go through.", and tasks accepted with problems. After a push the head is "Pushed" with "Committed and pushed (main)." |
| What is next? | a field of two lines, and `Close the team`, `Stay, I will say later`, `Send to the team` |

- An open push question shows under "Not done", drawn by the same code and answered by the same handler as in the result.
- Buttons need a trusted click, not the second half of a double click, and not within 600 ms after the popup came, moved or
  changed. The field and what is typed in it are never drawn again.
- Close is the group's own Close. Stay hides the popup. Esc is Stay when the keys are in the popup or nowhere, so an Esc in
  a terminal stays there.
- The result gets the button "What is next?", which opens the popup again with what was typed before.
- The entrance is that of Helm's questions (`.dlg`), with the ring and the check drawn. Reduced motion: both are there at once.
- The demo shows it at the end of its made-up run.

**My calls**

- "Waiting for your next goal" is the orchestrator's word from the moment the goal is met, not only after Stay: one word for
  one state. If wrong: one condition more.
- The number of tests that passed is only in the orchestrator's summary, since Helm does not know it.
- "Time" is left out for a team that went on after a restart: Helm does not know how long it was closed.
- The field sends only by its button. Enter makes a new line. If wrong: a shortcut to add.
- When the group is folded or minimized before the user answered, the popup is there again when it opens.
- A team that stays is not kept when Helm closes: its work is in the project, and there is nothing to lose. If wrong: the
  kept form has to learn a met team.

Nova may press "What is next?", which only opens. She presses nothing in the popup and types nothing there.

## D4: more work for a met team

Three ways were weighed.

- **A. The same team goes on** in its merge folder. The least closing, but the user may have edited or committed the first
  goal's work: each next goal would have to take in the project first, counts of two goals mix, and it makes two merges of
  the user's changes in a row (the known gap in `team_git.rs`) common.
- **B. Close out the finished round and begin a new one around the same orchestrator.** Chosen. The new round is what Start
  makes: new id, new merge folder from the project as it is then. The first goal's work is in the project, uncommitted or
  not, and the snapshot takes both. Only one thing is new: the orchestrator's window moves to the new team.
- **C. Close the team and open the start window filled in.** No new machinery, but the orchestrator loses its conversation,
  which is the point of staying.

**What happens on Send**

1. Refused, with a toast and the text kept: a push runs, another Helm window keeps a team, or a check of Start fails
   (program missing, project cannot have copies, Codex's sandbox is off).
2. An open push question counts as "Not now".
3. The new team takes the settings of the old one: programs, sizes, commands and "Builders do not ask for permission".
4. The old team's folders go as at Close, and Helm names what stays. The new team's first git call waits for that.
5. The orchestrator gets the new goal as Helm's message. A call that waits gets it at once. Else Helm types its usual line
   when the window rests and the user is not typing there; if not, the usual reminder does it later.

If the orchestrator's program has ended, its session is opened again, as after any crash. From here on the team is a running
one: it is kept for a restart, counts memory, and starts its numbers at zero.

**Other ways in stay shut.** The user may write to the orchestrator. If it then calls `set_plan`, Helm refuses and tells it
to send the user to "What is next?".

**The gap in `team_git.rs`:** two merges of the user's own changes in a row, where the second fails early, leave a goal that
cannot end by itself. With a new merge folder for each goal this path reaches it no more often than a first goal does, so the
fix stays deferred and is not part of this plan.

**My calls**

- "Builders do not ask" stays on for the next goal when it was on. The decision says "the settings the team was started
  with", and the click is the user's own. If wrong: a risk the user did not mean to take twice.
- The earlier result leaves the board when the next goal begins. The orchestrator gets the earlier goals and summaries again
  if its session is lost. If wrong: the user misses the old summary.
- If the user typed in the orchestrator's window in the last minute, the start waits until they stop: Helm's line would join
  what is half typed there.

## D5: Nova starts a team with several builders

1. She calls `team` with the goal. Helm looks at the project as the start window does and answers `needs_approval`, with
   `read`: the goal, the project, the program of each role, the numbers, the commands Helm will run, that builders ask for
   permission, and a line when memory is short.
2. She reads it out. The user says the phrase ("I approve starting").
3. She makes the same call. Helm works everything out again. Is it the same, the team starts through `teamStart`, with every
   check of the Start click. Is anything different, the approval is gone and she has to ask again.

Free memory is in what she reads and not in what is compared: it changes every second.

**Never by voice:** "Builders do not ask for permission" is always off. The commands are the ones kept for the project, or
the window's own suggestion; no argument sets one. With a kept team Helm asks on screen first, as now.

**My calls**

- `show_window` opens the start window filled in, as now, for a user who wants to look or change something. It opens as well
  when the read-back is longer than 1,500 characters, and when the start is a step of a plan card, since that card does not
  show what was read. If wrong: one more click in rare cases.
- Such a start changes none of the choices the start window remembers.

Answers, Push, Go on, Resume, Send to the team, Put it in and Throw it away stay the user's own click.

## Out of scope

Several goals in a queue. Keeping a met team across a restart. Pause for one agent. Stopping a check that runs. Changing
settings between two goals. The gap in `team_git.rs`. The team of three.
