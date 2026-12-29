# A team with several builders: the plan as a map, and work without asking

> **Note, 2026-12-29:** this is a dated record, kept as it was written. See [part 3244](../../../page/script/3244-a-team-as-a-map.js) for the map and [part 3246](../../../page/script/3246-picking-a-mockup.js) for picking a mockup. The one switch for the user's own agent windows is now a switch for each agent, in [part 135](../../../page/script/135-ai-agents.js). The window lights and "Stay" were changed the next day by [Status, Stay and the lights](2026-12-29-team-status-design.md), which is not in a published version yet. Steps: [the plan](../plans/2026-12-28-team-map.md).

Round 103 C. Mockup: `mockups/round103/c-plan-as-a-map.html` (not committed; A one list, B the list and the agents live below it, C
the plan as a map). This replaces the view of round 95 A (the Team tree) and moves the popup of round 96 B. The engine, the rules of
who opens whom, the merges and the team of three stay as they are.

## Why

The user ran a real team (a new website with a film) and did not want what he saw: "I don't want to see the agents running. The
user doesn't need to see it, doesn't want to see it. He wants to give a goal to the orchestrator. And that's it." He wants the plan,
how far it is, and one clear call when somebody needs him. Three faults of that run go in with it: mockups that kept coming back,
Codex agents that kept asking for permission, and "waits for you" that stayed after the answer.

## The user's decisions (2026-12-28)

1. **The view is the plan as a map (C).** Not A or B.
2. **After it gave out the tasks the orchestrator's window hides.** No agent window shows by itself.
3. **A task is not a way into its agent.** "I don't want to click on them to open the agent."
4. **What needs the user is one popup under the plan.** A click opens that agent with what it asks. After the answer it closes
   and the plan is back.
5. **A button in the bar opens the orchestrator**, to write to it while the team works.
6. **"Work without asking me for permission" covers every agent**, and is on at first for every new team.
7. **Codex reviewers may run programs** (Playwright, FFmpeg) to check the work. The user was told that they then run outside
   Codex's sandbox, so only their instructions keep them from changing files.
8. **When a team needs a browser, it uses Nova's inner browser.**
9. **The three faults are fixed together with the new view.**

10. **His own Claude, Codex and OpenCode windows outside a team also start without asking,** as a saved setting that is on at
    first ("for my personal settings that should be saved, I want permission-free work by default as well"; asked again, and
    answered yes).
11. **With the switch on, a team's agents open any website in Nova's browser without the question.** The user was told that the
    browser has his sign-ins, so an agent could act on a site as him, and that this cannot always be undone.
12. **The design is approved** (this document, 2026-12-28).

## Goals, and what it must not become

- The user sees the plan and how far each task is, and nothing of the agents' windows unless he asks.
- He is called once per thing that needs him, and one click later he is back at the plan.
- A team with the switch on never stops for a permission.
- Not a second view beside the tree: the tree goes.
- Not a loss of control: Pause, Stop, Fold, the push question, the end with "What is next?", and every rule about whose click
  counts stay.
- It must not make the windows cost more: a hidden agent window is a minimized one, as today.

## Approaches

1. **Replace the tree view in place** (picked). Part `3244` and `2031-team-tree.css` are written again for the map, `TMR` gets
   the map as plain data, the engine changes only where the faults are. One view to keep right, and the frame, the modes
   (fold, fill, minimize), the restart and the popup's rules are reused.
2. Keep the tree and add the map as a second view with a switch. Two views to test and keep in step, for a view the user
   said he does not want.
3. A new window kind outside the team's group. It would lose the group's frame and modes, and the restart and Close code
   would need a second path.

## D1: the view

**The group's bar:** Team, the goal, the line (`TMR.line`), then `Orchestrator`, `Pause` or `Resume`, `Stop`, `Fold`. At the
end `See changes` as today. `Orchestrator` shows while the orchestrator has a window and the plan is on screen.

**While it plans** (no task yet, `ttAlone`): the orchestrator's window fills the group, as today. When the first plan comes, the
window shrinks into the `Orchestrator` button and the map shows. With reduced motion it is simply gone.

**The map** (`TMR.map(S)`, plain data; the view only draws it):

- One card for each task. Its column is the length of the longest chain of `needs` before it, so tasks that can run together
  stand above each other, and the plan reads from left to right. Inside a column the plan's order.
- A line from each task to every task that needs it: grey while the first is not done, green once it is, and flowing (the
  existing dashes of a flowing link, in the line's own color) from a done task to one that is at work.
- A card shows: a mark for its state (waits, at work, needs you, done), the task's title, a status word, a bar of four parts
  (build, check, review, merge, from `AT`), one line of who is on it and what it does, and what the user last answered there
  ("You picked ...", "You said ...") until the task is done.
- Status word: what `TMR.tree` gives a task's row today (`step(a)`, `taskWait`, "Merged"), so the words stay TMR's.
- The line of who is on it: the builder's step, or its reviewers ("2 reviewers look at it", or one reviewer's `look`), or the
  git reviewer ("The git reviewer brings it together"). For a Claude agent the cockpit's own word for what it does is added
  when there is one. Nothing is read from a window for this that Nova does not read already.
- A git reviewer that merges the user's own changes has no task: it is a line under the map.
- A card takes no click and no keys. It has a tip (`data-tip`) with the task's text. For a screen reader the map is a list in
  the plan's order, each item with its state in words.
- The map scrolls both ways inside the group when it does not fit. Cards are made once and then only changed (by a signature,
  as the rows are today). The lines are one SVG behind the cards, drawn again at most once a frame, and only when a card's place
  or state changed. No scroll handler.
- A group narrower than 1010 px has no special form any more: the map scrolls.

**What needs the user** (in place of the list of questions above the tree): one popup at the bottom of the group, for the
oldest call of `TMR.calls`. It names the agent ("The design builder needs you" is the mockup's wording; the real name is
`TMR.short(a)`, such as "Builder 2"), the first line of what it asks, "1 more waits after this" when there are more, and one
button: `Answer`, `Look at them` (mockups), `Look at it` (a push, or an agent that does nothing). A click anywhere on the popup
opens it. It takes no click in the first `TT_TWICE` ms after it came or changed, as a question today.

**An opened agent** lies over the map, inside the group:

- A head with the agent's mark and name, its task, and `Back to the plan`.
- The agent's real window, restored into the place under the head. All other windows of the team stay minimized.
- Under the window, for a question of the agent (`ask_user`): its text, the choices, and the field for the user's own words,
  as the list draws them today (`ttAnswer`, with all its rules: the user's trusted click, not the second half of a double
  click, not in the first `TT_TWICE` ms).
- For what the agent's own program asks (kind `program`): the question shows once. Where the window has the cockpit's card,
  that is it; where it has none (Codex), the card under the window says that it asks in its window.
- After the answer the overlay closes by itself, the window is minimized again, and the next popup comes. `Back to the plan`
  and Esc close it without an answer; Esc only when the keys are not in the terminal (there Esc is the program's).
- The orchestrator opens the same way from its button, with no question card. The user types to it in its window.
- A push (`T.ship.st==='ask'`): the overlay shows the result and the push question that the tree shows beside it today
  (`teamShipSay`), with the same rule for the click.

**No agent comes to the front by itself any more.** `TMR.choose` and `TMR.click` go. The notification and the strip's
"Team: needs you" stay.

**The end.** The goal is met: the content of round 96 B's popup (what was done, what is in the project, the push, "What is
next?", Close the team, Stay, Send to the team) is a card at the bottom of the group, in the place of the popup for what
needs the user, and no longer lies over a dimmed group. Its rules stay (`ttPopTakes`, `ttPopKeys`, the field is never drawn
again, `ttNextGoal`). `Pause` and `Stop` leave the bar. The card also has the rest of the result that the tree showed beside it
(`TMR.finished`: accepted with problems and why, what the git reviewer left out, good to know), under what was done; that part
of the card scrolls. Stay folds the card to one line at the bottom, "Goal reached", with `What is next?`, which opens it again
with what was typed. Stopped: the map stays, and the card says "Stopped" with what `TMR.finished` says and "Put it in the
project" where it is offered today.

**Kept as they are:** fold, fill, minimize and the grip of the group; what a restart brings back; the strip's button; Nova
AI's words about the team (`TMR.spoken`, which keeps using `TMR.tree`); the Stop of one agent, which stays in the bar of its
window and so is reachable only while that window is open.

**The demo** plays the same made-up run on the map, with its one question through the popup.

**My calls**

- "You said ..." on a card lives in memory only (`a.said`, the view's), cut to 80 characters. It is the user's own answer, shown
  to him; it is never logged and never sent to Nova AI.
- `See changes` (Ship) is the way to look at the files and to commit them oneself. The mockup's "Commit and push" button is
  not built: a push stays the orchestrator's proposal and the user's click.
- The shrink of the orchestrator's window is the existing minimize motion, aimed at the `Orchestrator` button.
- After Stay the card is one line and not gone, so the way to the next goal is always in sight.

## D2: picking a mockup inside the team

For every question that has mockups the overlay is a picker instead of the agent's window. That is Nova's own question (kind
`mockups`) and a builder's `ask_user` that Nova attached mockups to (kind `ask` with `files`).

- A large view of the chosen mockup and, beside it, a small picture of each mockup of this question with its name.
- Nova's own question, whose choices are the mockups and "Something else": below are a field "Add a wish, or say what should
  change", `Ask for another round` (sends the words as "Something else"; it needs words), and `Use <name>` (the answer with
  that mockup, and the words go along).
- A builder's own question: below are the builder's own choices as buttons and the field for the user's own words, as for any
  question. Nova makes no link between a choice and a file: the picker there is for looking, and the builder's choices answer.
- `Open full size` opens Nova's mockup preview as "Open the mockups" does today, and its Send answers the question as today
  (`ttMockOf`).
- Nova's mockup preview no longer opens by itself when such a question comes (`svMockOpen` in `ttAsk` goes). The popup is the
  one call; a second window beside it is what the user did not want.
- The frames are the preview's: the page goes through `pvSrcdoc` and `novapreview://`, never a `srcdoc` under Nova's CSP, never
  `allow-same-origin`, never the network. The small pictures have no scripts; the large view runs scripts as the mockup
  preview does. Each page that was put is dropped again (`previewDrop`) when the picker closes.
- A mockup that could not be copied into the project is named, as today (`miss`).

## D3: a mockup is asked about once

**What happened.** Nova took a mockup for new when its file time was later than a time kept for the agent (`a.mocks`). The
builder made its mockups with a build script that wrote every file again on each run, so every old mockup counted as new each
time: 3, 4, 5, 11, 11, 12, 12 files in a question. Nova also looked for unasked mockups before it handed over an answer that
the builder had not read yet, and so asked its own question beside the builder's. And one changed file sent the whole list
into a new numbered folder of the project (`mockups/<task>/2`, `/3`).

**The fix.**

- The agent keeps the list of mockup paths that were asked about (`a.mocked`; kept across a restart, an older kept team has
  none). When its task starts, Nova lists the mockups that are in its copy already (they came with the project, or with
  merged work) and puts them in that list: they count as asked about. The start time (`a.mocks`) is no longer what decides.
- Nova's own question ("You saved mockups and did not ask about them") names only paths that were never asked about. It does
  not come while an answer of the user waits unread for that agent.
- A builder's own `ask_user` gets the never asked ones, and of the asked ones only those whose file name stands in its question
  or its choices. So an edited mockup comes back only when the builder asks about it.
- The copy into the project takes exactly those pages. A page that is already there unchanged, in the folder or one of its
  numbered ones, is not copied again; its place there is used.
- This overrules the builders' call of 2026-12-26 "an edited mockup is asked about again".

**Known limit:** a builder that changes an answered mockup and does not ask goes unnoticed. The words that tell a builder
about mockups say that it must ask again after a change.

## D4: work without asking for permission, for every agent

**The switch** in Start a team is now "Work without asking me for permission", with "For every agent: orchestrator, builders
and reviewers. You are asked only for decisions, and before a push." and, as today, the plain line about the risk
(`TMR.freeLine`), which now also says that Codex reviewers run without Codex's sandbox. It is on at first, and Nova keeps the
user's last choice for the next team (`TMR.toKeep`). This overrules "offered, off at first, and never remembered"
(2026-12-25). The team keeps it across a restart, as today.

**What an agent is started with when it is on** (off: as today):

| Program | Role | Today | With the switch on |
|---|---|---|---|
| Claude | builder | `--dangerously-skip-permissions` | the same |
| Claude | git reviewer | asks | `--dangerously-skip-permissions` |
| Claude | orchestrator, reviewer | only Read, Grep, Glob and Nova's tools, so nothing to ask | the same |
| Codex | builder | `-a never`, `workspace-write`, no network | the same |
| Codex | git reviewer | `workspace-write`, asks | `-a never` added |
| Codex | orchestrator | `read-only`, asks | `-a never` added |
| Codex | reviewer | `read-only`, asks | `--dangerously-bypass-approvals-and-sandbox` in place of `-s read-only` |
| OpenCode | every role | `--auto` for a builder | `--auto` |

Facts this rests on (Codex 0.180): with `-a never` a command that the sandbox stops fails back to the agent and is never
shown to the user; a tool of another MCP server that needs approval is refused without a question, unless Codex has full
access. Nova's own tools are approved in the start line already.

**The guard for Codex.** Nova's guard against commit, push, stash, branches, tags and worktrees (`team_guard`) reaches only
Claude Code. A Codex reviewer without its sandbox has nothing but its instructions. The builder checks whether Codex's own
`PreToolUse` hook, which Nova already installs for the live status (`codexhooks.rs`), can refuse a command; if it can, the
guard's rules apply to a team's Codex agents through it. If it cannot, this stays a known limit and the start window's line
says so.

**My calls**

- A team that Nova AI starts by voice still runs with the switch off, as the rule of round 96 says. What she reads out does
  not change.
- Claude reviewers stay readers. They cannot run a program; they can use the inner browser (D5).

## D5: the inner browser for a team's agents

**Today.** Builders, reviewers and the git reviewer already get the eight browser tools (`team.rs`) while Settings' "agents
may use the browser" is on. Nothing tells them to use it. The question about a site is drawn in the agent's own window,
which is hidden, so an agent can wait there unseen, and the team's watch skips an agent that holds a call.

**The change.**

- A team's agents are told, in the words they start with (`TMR`), to use Nova's browser tools whenever they need a browser:
  to look at a page, to try what they built, to read something on the web. And to open no other browser for that, by hand
  or through a Playwright tool. This is about looking and reading: a Codex reviewer may still run programs (decision 7), the
  project's own tests included, even when those drive a browser of their own.
- Addresses on this PC (`localhost`, `127.0.0.1`) take no question for a team's agent.
- Any other site: a team with "Work without asking me for permission" on does not ask (decision 11). With the switch off
  the question is one of the calls that need the user: it shows as the popup, with Yes (this session), Always on this site
  and No, and counts only on the user's trusted click, as today. It is never only in a hidden window.
- An agent's tab closes when the agent leaves the team, so a large team does not fill the 20 tabs.
- The orchestrator stays without the browser tools: it only plans.

**Known limits**

- A page needs an address: `file://` stays refused. A builder that wants its page seen starts the project's own server and
  passes the address on.
- A Claude builder keeps the user's own MCP servers, so Playwright stays within its reach. It is told not to use it; nothing
  blocks it.
- All tabs share the profile of Nova's browser, and with it the user's sign-ins there. The start window's line under the
  switch says that the agents may use any website in Nova's browser, signed in as the user is there.
- This changes round 91's "An agent asks in its own window before it uses a site" for a team's agents only. An agent in a
  window of the user's own still asks, also with D7's setting on.
- A browser call is not held by Pause, as today.

## D6: "waits for you" that stays after the answer (Codex)

**What happens.** Codex's `PermissionRequest` hook sets the window to waiting, and the engine raises the question
(`ttProgram`). The state ends only on a new busy edge of the terminal (`aiEdge`), on a new prompt, an interrupt, or the end of
the turn. While Codex waits for an approval its title blinks once a second, so the terminal never goes idle and no new busy
edge follows the approval. A reviewer that then calls `get_work` stays inside that call, so its turn does not end either.

**The fix.** Codex says in its title that it waits ("Action Required"). A Codex window notes whether its title has those
words (`term.onTitleChange`); when they go while the state is waiting, the window is at work again. The title is never
logged or kept. `aiEdge` stays for a user who turned the title off.

**Before the fix is written** the builder confirms the one link that was only reasoned out, with a real Codex window in a
development build: that the blinking title is what keeps the terminal busy, and that the title's words go on approval. If it
turns out differently, the cause is looked for again before anything is changed.

With D4 on, a team's Codex agents stop asking at all. This fix is for a team with the switch off and for the user's own
Codex windows.

## D7: the user's own agent windows

**A saved setting** in Settings > Agents: "Agents work without asking for permission", on at first, with one line about the
risk ("They run commands and change files without asking. A command could reach anything on this PC.") and the rest behind
More. It holds for the Claude, Codex and OpenCode windows that the user or Nova AI opens outside a team, from the next window
on; open windows stay as they started. A resumed session starts with it too.

| Program | Added to its start line when the setting is on |
|---|---|
| Claude | `--dangerously-skip-permissions` |
| Codex | `--dangerously-bypass-approvals-and-sandbox` |
| OpenCode | `--auto` |

- The switch acts only on the user's trusted click and is in `NOVA_PRESS_NEVER`, as "agents may use the browser" is.
- The first time, Claude Code shows its own warning in the window and the user accepts it there; Nova does not answer it.
- A window's start line with the user's own command (`canvas-terminal-agent-cmd`) gets the flag only when that command is the
  program's plain name or begins with it and does not already carry the flag.
- The team's switch (D4) is separate: it is kept on its own, and a team never reads this setting.

**My call:** it is on at first for every user of Nova, since that is what "by default" says. The first run's setup page for
agents names it, so a new user sees it before the first agent window opens. Said to the user with the plan; one word turns the
default around.

## What changes where

- `323` (`TMR`): `map`; the words of the switch and of the popup; the browser words; `toKeep`; the mockup rules; `choose` and
  `click` go.
- `3244` and `2031-team-tree.css`: written again for the map, the popup and the overlay. `3245` and `2032`: the card's place.
- `3241`, `3242`: `a.mocked`, the order of an unread answer and Nova's own look, the browser question as a call, `a.said`.
- `136`: the start lines of every role (`tmArgs`). `324`: the switch. `135`, `270` or `createTerm`: Codex's title.
- `327`: this PC's addresses and the question for a team's agent, the tab that closes. `135`, `440` and where an agent window's
  start line is made, Settings > Agents and the first run's setup (`597`): D7's setting. Rust: `team_git.rs` (`mockups_copy`
  takes a list), perhaps `team_guard.rs` and `codexhooks.rs` (the guard for Codex).
- Tests: `e2e/tests/team-view.spec.ts` and `team-tree.spec.ts` for the new view, `team-start.spec.ts` for the switch,
  `ai-agents.spec.ts` for the title, `browser.spec.ts` for the team's question, the Node tests of `TMR` and the engine
  (the tables `TYPES`, `THROUGH`, `ENDS` and `FIELDS` get what is new), and the Rust tests of the copy.
- Docs: `DECISIONS.md` (round 103 C, and what it changes in rounds 95 A, 96 B, 91 and the calls of 2026-12-26),
  `ARCHITECTURE.md`, `.claude/rules/architecture.md`, `ROADMAP.md`, `CHANGELOG.md`.

## Out of scope

- The team of three and its flow (round 93 C).
- A browser profile of its own for teams.
- Letting Claude reviewers run programs.
- A way for Nova to serve a folder so that a page without a server can be opened.
- The browser's question in the user's own agent windows.

## Left to the builder

- The exact sizes, colors and motion of the map, from the mockup and Nova's look (`012-look.css`: every color in light and dark).
- How the lines are routed when a task needs one that is more than one column away.
- The names of new fields and functions, within the rules for `TT` (`FIELDS`).
