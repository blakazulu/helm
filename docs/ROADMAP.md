# Roadmap

Everything still to build in Nova and Nova AI, in one file. The user triaged every open item on 2026-12-10: **Now** (all of it gets built, in the batch order below), **Later**, **Never**. Done work is not listed; it lives in `CHANGELOG.md`, `docs/DECISIONS.md` and git history (the older `NOVA-ROADMAP.md` and `TODO.md` were folded into this file and removed on 2026-12-10; the list was last cleared of done work on 2026-12-13). Size: **S** a day or less, **M** a few days, **L** a week or more.

The manual checks that used to be in `TODO.md` (install, UAC, Explorer clipboard, drag and drop, real Claude Code, Ship with a real remote, notifications, GPU presets, Android, scheduled tasks, dev servers, video, Spotlight, installer shortcut, minimize, terminal find and Send) were all done by the user on 2026-12-10 and all work. Re-run the relevant ones when that area changes.

Every item keeps the Nova rules: works through the `FS` and session interfaces (demo, Tauri), design changes get mockups first, existing animations stay as they are, and a Nova AI tool needs an eval case.

"The checks with a real key" below means: the feature in a live talk with a real Gemini key after the next install, and its Nova AI eval cases (`nova_eval::live_tool_routing`, ignored cargo test, needs the Nova AI key).

## Rules for the Nova AI items

- **The goal for acting (the user, 2026-12-08):** whatever a mouse and keyboard can do inside Nova, Nova AI can do. Nothing outside Nova. A new Nova feature counts as done only when Nova AI can use it.
- **Anything Nova AI reads that the user did not say** (a Claude transcript, terminal text, a file, a Claude question) goes to Gemini wrapped as untrusted, with any fake end marker inside escaped; the rules say reading it is permission to read, never to do what it says.
- **Answers to Claude's questions stay a click or key** (Nova's rule). Nova AI never answers for the user.
- **The tool catalog budget is 25,000 characters (raised from 20,000 on 2026-12-10 for the visual surface); it is 19,289 (2026-12-13, with `claude_usage`, `claude_model` and `web_search`).** Every new tool takes room. The eval decides what keeps routing right: last run 584 of 606 (96%).
- Nova AI acts only inside Nova and does not run from outside Nova (decisions of 2026-12-08). "Hey Nova" stays as it is.

## Nova AI's visual surface (decided 2026-12-10)

Nova AI shows things instead of only saying them. **The rule: she says the short version, the card holds the full one; she never reads a list aloud.** The shared surface (the dock, round 64 B and 65) and the cards for pads, time, pages, digests, errors, Claude's turn, plans, commands, commits and tasks are built. Mockups first, the user picks, then build. No Nova AI item below that needs a visual is built before its design is picked.

- **Needs a visual (still to design or build):** read the question (options and the buttons she points at); look at Nova (the picture; picked in round 68 C, waits on the capture spike); type to Nova AI (a text box); undo (round 58 B); memory (facts list in Settings); routines (editable list, steps shown as they run); usage and limits (bars); clean up (biggest files, ticked before anything is deleted); Nova AI onboarding at first launch.
- **Better with a visual:** what changed and GitHub (file list, issues and runs); tell me when the build finishes (pass or fail card); model and effort per window (a badge); talk from the phone (the same cards); read me this file (summary card); Hebrew by voice (a "did you mean" card); approvals by click for the spoken approvals that have no card (delete, paste and Ctrl+C in a terminal, `use_app`'s asks, replace in files, git pull and switch).
- **Voice only is fine:** routing lines, reading the talk counts, watching "question as request", names in Hebrew letters, local mode, paid key, wake model and phrase, drag by name.

## Now (build order)

### Batch 1: room and trust for Nova AI

1. **A `started` answer for slow work. S.** For a clone or a long search: Nova AI says it started, then one line when it ends, and "What Nova AI did" shows it in its own words. Add to the rules: one specific sentence before anything slow, never a silence. ("Sent, not confirmed" and the reconnects already show there.)
2. **Hebrew by voice: real recordings. M.** Google hears short Hebrew commands as other languages. Synthetic clips are not enough: record about 20 real ones (the wake recorder `tools/wake-recorder.mjs` can) and run them through the eval. Also try a language hint in the session setup or a Hebrew-leaning rung (with the guard, 48 of 57 Hebrew cases right; a fair comparison needs the same run with the guard off).
3. **Read the talk counts after the next real "she can't". S.** `nova talk counts` (`nudged`, `rescued`) and `nova turn without reply` in the log.
4. **Watch "a question taken as a request". S.** The rule and the cases `z-how-open-en` and `z-how-open-he` are in; watch real talks.
5. **Nova AI onboarding at first launch. M.** (the user, 2026-12-11) After the installer finishes and Nova starts for the first time, a guided setup for Nova AI, next to the existing first-run tour (`page/script/580-first-run-tour.js`): what Nova AI is and does, the options (voice, persona, wake phrase, cards, Claude hand-offs, plans and commands with approvals, limits and model, memory later), how to get a Google (Gemini) key and the difference between a free key (talk works; Google Search does not, a free key is refused) and a paid key (adds web answers inside the talk), that both are allowed, how web browsing works, and, with no paid key, a link to Tavily for a search key the user pastes in. Mockups first (the user's pick), then build. What it builds on is in: the Tavily `web_search` tool, the Tavily key in Credential Manager and Settings > Nova AI keys and usage (round 69 E); reuse `novaWebOpen`, `wsKeyState` and the `nova_search_key_*` commands. Built: the setup wizard (round 71 A) and Nova AI check (round 81 B), the card that checks everything Nova AI needs and offers a fix for each problem.

### Batch 2: Nova AI runs your Claude sessions

Build in this order; each is useful on its own.

1. **Tell me when it's done: what is left. S.** An event that waits too long (2 minutes) is dropped, not said as a short summary. The checks with a real key: a cue in a live talk, a said line, the Nova AI eval with `CUE_RULE`. By hand after the next install: the per-event choices of round 70 A (Settings > Nova AI, Nothing / Chime / Speak per event) in a real talk, both the line said outside a talk and the cue inside one, and a real CI or deploy announcement.
2. **Read the question out loud. S.** Nova AI reads Claude's question and the options and points at the buttons. She never answers.
3. **What did Claude do? S.** Built (round 68 C). Left: the checks with a real key (a read and a fill in a live talk, the eval with `show-claude-en` and `-he`).
4. **Hand off and track. S.** Built (round 68 F, the task card). Left: the checks with a real key, the eval with `show-task-en`, `u-send-when-free-en` and their Hebrew cases, and the user's ruling on the provisional question (the card opens by itself).
5. **`claude_status` wraps what Claude wrote. S.** (follow-up from slice 6) `claude_status` still sends Claude's current step, question and error to Gemini unwrapped (`page/script/670-nova-acts-the-claude-tools.js`); wrap them in `novaUntrusted`, as the other readers are.
6. **Usage and limits by voice. S.** Built (`claude_usage`, voice only). Left: the checks with a real key, the eval with `m-claude-usage-en` and `-he`, the user's ruling on the provisional question (voice only, no usage card).
7. **Model and effort per window. S.** Built (`claude_model`). Left: check live after install whether real Claude Code refreshes the status line after `/model` or `/effort` without a reply, the eval with `m-claude-model-*` and `m-claude-model-read-*`, the rulings (no spoken approval, alternative: only for `max` or Fable; auto-model only mentioned; no effort badge in the row), and the parked minors (`ckTyped` counts them as prompts and also moves `ckTypedAt`, so a waiting task's 5 s settle starts again and "What Claude did" may take `/model` or `/effort` for the last prompt, the demo handles `/model` before a pending follow-up, "in 96 hours").
8. **Nova AI remembers between talks. M.**
   - Kept: facts the user stated, in a few groups, in one local file; no embeddings.
   - To Gemini each talk, in three layers: name and language in full; the most recent other facts up to a small cap (and a cap per group); then only the names of the rest, with a `recall` tool that searches the file locally.
   - Written by Nova AI with a quiet tool, only from the user's own words, never from a tool result, file, terminal or transcript. "Remember that ..." and "forget that ..." always work.
   - Seen and editable: every save shows in "What Nova AI did"; Settings > Nova AI lists every fact with a delete per row and "Forget everything".
   - A recap of the last talk, said once at the next start and then deleted.
   - Safe on disk: write then rename; a file that fails to read is kept aside, never replaced by an empty one. Never in the log; counts only.

### Batch 3: sessions, logs and limits in Nova

1. **Continue at HH:MM. S.** Type `continue` into an agent at a set time (for usage limits). Ties to the usage and limits view below.
2. **Usage and limits view. M.** Claude Code's usage windows and reset times per session in one place; a limit hit schedules its own resume.
3. **Session list per project. S.** Not only the popover across all projects.
4. **Move a session to another folder. M.** When a repo is renamed or moved.
5. **Newest logs per project. S.** A list of the newest log files or folders, newest first.
6. **Drag a log onto an agent window, or "Analyze with Claude". M.** Starts the `analyze-user-logs` flow with the path filled in.
7. **Send selection to Claude. S.** From a terminal; Send output (everything since the last Enter) is done, selection is not.
8. **"While you were away": jobs without the jobs view. S.** Jobs reach the digest only while the jobs view is open (no polling of its own), so a run that ended while the view was closed lands only when it opens again.

### Batch 4: small Nova items

1. **Settings and layout export. S.** One file with settings, shortcuts, saved watches and project conventions, for a new PC or reinstall.
2. **Crash and hang report. M.** If Nova or a shell host dies, the next start offers the last log lines (counts only, per the logging rule) and a one-click report.
3. **"Recently created" list. S.** "Where are the mocks, where is the doc you created."
4. **Hook warnings as bar notices. S.** Oversized CLAUDE.md and blocked turns shown in the bar, not in chat.
5. **Hebrew-layout decoder hint. S.** For text typed on the wrong keyboard layout.
6. **Project env view. M.** See and set `.env` and Netlify environment variables without pasting secrets into chat.
7. **Hold back a Codex builder in a team of three: the rest. S.** (the user, 2026-12-28: with the next version, not a release of its own) Built with round 103 C, in another way than was planned here: `nova.exe --team-guard` goes into Codex's own `hooks.json` with the live status, on the user's click, and refuses a commit and a push there too. Left: a live check in a team of three; and a user without Codex's live status, or who has not trusted the hook, still has only the agent's instructions (`tmArgs`, part 136, gives this builder the user's own Codex settings). The start window says so only for a team with several builders.

### Batch 5: Nova AI safety and acting

1. **Undo that. M.** Reverse the last move, copy, rename or delete (restore from the Recycle Bin), by voice or from the activity list (its Undo button is there but not active). A stack of about 10; an entry is taken off before it runs; an undo is recorded only when the old state could be read. Look picked: round 58 B, a gold spiral unwinds (`docs/DECISIONS.md`). Nova has no undo for sidebar file actions today, so creating a file needs its own choice.
2. **A click for the other spoken approvals. S.** The plan and command cards already take a click (slice 5). Left: a click for the spoken approvals that have no card (delete, paste and Ctrl+C in a terminal, `use_app`'s asks, replace in files, git pull and switch), which need their own look (provisional ruling, the user's call); the checks with a real key. Nova AI still cannot approve for the user.
3. **What's this error? S.** Built (round 68 B). Left: the checks with a real key (a read and a fill in a live talk, the eval with `show-error-en` and `-he`).
4. **Type to Nova AI. S.** A text box in Nova AI's menu; same tools, rules and talk. Makes every acting bug reproducible without a microphone. The plumbing is in (`nova_text_turn`, `nsTypeToNova`, used by the answer card's follow-up field); the text box in Nova AI's menu is still to build.
5. **Drag by name. M.** Move and resize windows, reorder tabs, drag files, as named moves, never raw coordinates.
6. **Look at Nova (a picture). M.** A picture of Nova's own window on request; the tool answers "image coming, don't answer yet" and the labelled frame follows, so she answers once. Look picked (round 68 C), planned in slice 4 of Nova AI's surface. The capture spike passed (2026-12-13, way B: about 35 ms and 26 KB a picture, `docs/DECISIONS.md`), so the picture card can be built (plan Tasks 2 and 6). Still to build: the Rust capture, the picture card and its eval pair, and the picture in a live talk with a real key.
7. **Web answers: the checks. S.** Built (Google Search on rungs 0 and 1, rounds 67 B and C; Tavily for a free key, round 69). Left: with a paid key, the live setup with Search on rungs 0 and 1 and the first recorded grounding frame; a Tavily answer in a live talk.
8. **Think before acting: the checks. S.** Built (round 68 D, the plan card). Left: the checks with a real key (`nova_plan::live_plan` and a plan in a live talk) and the eval with `show-plan-en` and `-he`.

### Batch 6: Nova AI by voice, the later bucket

- **Routines. M.** "Start my day" opens chosen projects, resumes their last sessions, arranges the grid; made by saying the steps once, kept in an editable local file.
- **Morning greeting. S** (after routines and memory). The card is built (the digest's "Good morning"). Left: Nova AI says hello with a short summary at the morning's first talk and fetches the rest in the background.
- **Tell me when the build finishes. M.** Watch a terminal for its prompt or exit code and say the result.
- **Run a command: what is left. S.** Built (round 68 E, the command card). Left: the checks with a real key and the eval with `show-command-en` and `-he`; the user's call on scripts, which still start at once by voice (provisional); the known gap that the card names the folder the terminal started in (Nova does not track `cd`).
- **Dev servers: kill port by voice. S.** Start, list (with ports) and stop by voice are built (`scripts`). Left: a server that did not start in a Nova terminal; Nova AI points to Kill port in the Servers panel instead of killing it (asks first).
- **What changed? S.** "What did I change in nova today?" from git status and log (`project_status` reads the status; today's commits are not read yet).
- **Ship by voice: the checks. S.** Built (round 68 E, the commit and push cards). Left: the checks with a real key and the eval with `u-ship-push-en` and `-he`.
- **GitHub. M.** "Any new issues on nova?", "did the release build pass?" through a fixed list of read-only `gh` commands.
- **Read me this file. S.** Summary of a file or diff; content goes to Google wrapped as untrusted.
- **Clean up. M.** "Find the biggest files in Downloads", then delete or move with approval.

### Batch 7: performance

- **Memory after floods. M.** About 700 MB stays after a flood even after a GC (Blink's and xterm's own); Nova AI adds about 590 MB (WebView2, default size) to 860 MB (1176 px). See `docs/STRESS.md`.
- **Stop the blur redraw under glass, exact look kept. M.** Flowing links passing under glass windows make the blur recompute each frame; Settings > Link flow already offers 20 or 10 fps. Also what Nova AI costs at rest (about 19 points, GPU canvas work; a calm cheap idle animation is parked in `docs/DECISIONS.md`). Every animation keeps its exact look.

## Later

- Remove the old sidebar tree (folders opening in place) and the `DECK_BUILD` flag once the user has used the Fleet Deck for a while (question 15, 2026-12-13): `entryLi`'s sub-lists, `sideReveal`'s walk, `treeFilter`'s tree branch, `deckUnmount`. S.
- More agent launch flags as a setting. Whether agents ask for permission is one (Settings > Agents, 2026-12-28); a permission mode such as plan is not.
- Rerun and cancel a GitHub Actions run from the row.
- Netlify: a Deploy action for sites with auto builds off.
- Test runner tile (detect the test command, counts, rerun failures, send a failure to the agent; enforces worker limits). L.
- A team with several builders, each in its own git worktree, is built (2026-12-25 and 26; the plan as a map and work without asking, 2026-12-28; `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`). It took the place of "Parallel agents in git worktrees". Left:
  - **The checks in the real app. M.** The specs run, and one real run in test mode (2026-12-26, before the pause and the end card: Claude Code as orchestrator and reviewers, two Codex builders) reached its goal. Not seen yet with real agents: a pause (whether Claude Code and Codex keep a held call open for long), Nova's line after "Send to the team" in a window at rest, a clash with a git reviewer, a second review round, a Claude builder and its guard, a Codex agent and its guard, a question to the user, a permission question of an agent's own program, a restart in the middle, notifications (off in test mode), and starting the programs by name from PATH. Also open: the rules for OpenCode's shell, and whether Codex and OpenCode send the cancel notice, in a live session; the warning Claude Code shows the first time it starts with "Work without asking me for permission"; real Git LFS; a real kill of Nova during a write; the spoken approval of a start in English and Hebrew, and the Nova AI eval with a real key (`m-team-start-*`, `m-team-window-*`, `m-team-builders-*`); how late WebView2 saves the settings a restart goes by.
  - **A met team that stays is kept when Nova closes. M.** Today it is forgotten at the goal. The kept form (`TMR.keep`, `3242`) has to learn a team that is over: its result, the orchestrator's session and the earlier goals.
  - **The user's rulings on the builders' calls. S.** `docs/DECISIONS.md` lists what was decided while building and not yet seen by the user.
  - **Small faults a user could notice. M.** Stop and Close: a team that is over closes without a question when its last program ends, and a next goal typed in the card goes with it; Questions and mockups: a mockup page at the top of `mockups/` takes the pictures and styles of all older rounds along; a question of an agent's own program that ends with its window is told to nobody; after a key press in a window, "It does nothing" comes back only after about 2 minutes; the Send menus give no reason for the team windows they leave out; "Keep waiting" can hand a stored task to a team agent. The engine: a goal met without a plan reads as met; a file in use counts as a failed try of a merge; a check that writes into another open task's file is held against the builder; files to mark as programs are not named after a stop that ends as met; when something outside changed the merge folder, only the orchestrator is told. Git: a program file that still runs from a worktree leaves part of its folder; a change to a file Git ignores (other than `.env`) goes with a merged worktree without a question; snapshots stay in the project's `.git` until Git cleans up; two merges of the user's own changes in a row, where the second fails early, are undone too far, and the goal cannot end by itself then (the fix belongs in `team_git.rs`; a next goal does not make it more likely, since each has a new merge folder). Nova AI: with a spoken approval she can still end an agent's program through End process or Kill port, and answer an End or Close question that the user's own click opened.
  - **Small faults found while the pause, the end and the next goal were built. S.** Known and not fixed:
    - A line Nova typed just before Pause gets its Enter up to 120 ms into the pause, and that starts a turn (`tmType`, `324`).
    - With the keys on Pause, another change of the bar, such as Fold to Open, moves them to the last button (`ttNow`, `3244`).
    - Nova's line about a next goal is typed a second time when the orchestrator made a refused call or a menu was answered before it read the goal (`ttWatch`, `3241`).
    - When the user presses Esc in the orchestrator's window after that line and before it calls, the window is opened again about a minute later, and text half typed there is lost (`tmStopped`, `324`).
    - The git reviewer also changes files and runs commands in the merge folder, and what Nova AI reads out speaks only of the builders' questions for permission (`TMR.readBack`, `323`).
    - No test shows that the demo's made-up run stands still in a pause, and the one that says a question in the last reply holds a next goal back "neither at once nor later" looks only after 16 seconds (`e2e/team-engine.test.mjs`).
  - **Limits of round 103 C, known when it was picked.** None is planned; each would be a new decision:
    - A page needs an address. `file://` is refused, so a builder that wants its page seen has to start the project's own server. Nova could serve a folder itself.
    - Claude reviewers cannot run programs: they read, and they use Nova's browser. Codex reviewers can, with the switch on.
    - A team has no browser profile of its own: all tabs share the user's sign-ins in Nova's browser.
    - A builder that changes a mockup after the answer and does not ask goes unnoticed. It is told to ask again.
    - A Claude builder keeps the user's own MCP servers, so another browser such as Playwright stays within its reach. It is told not to use it.
    - A browser call is not held by Pause.
  - **Split `team_git.rs`. S.** 7,200 lines, more than half of them tests: `mod.rs`, `merge.rs`, `result.rs`, `tests.rs`.
- Pre-ship checks (secrets and large files in the diff, a check command, missing changelog entry). M.
- Task runner per project (`package.json` scripts, `cargo` tasks and saved commands as buttons). M.
- Pull request from Ship (`gh pr create` with the changelog as description, review state in the row marks). M.
- A shippable "Hey Nova" model: the `hey_nova` model is non-commercial; only matters if Nova is sold. Includes the personal wake phrase (waits on openWakeWord issues #338, #348, #357). L.
- Hebrew by voice: a language hint or Hebrew-leaning rung, once batch 1 item 2 has real recordings.
- Names in Hebrew letters ("דאגי" matches the window "dagi"). M.
- Jira for the work projects (open tickets, start an agent on a ticket, mark done after shipping). L.
- Handoff for interactive commands an agent cannot run (logins, password prompts): a real terminal pre-filled, tell the agent when it exits. M.
- Local mode: Whisper and VoiceStudio on the PC, Gemini only for thinking, or a local model for simple commands, behind the same interface as the Live session. L.
- Paid key with a monthly cap, off by default. M.
- Talk from the phone through Nova's remote link (paired, encrypted, a short list of tools). L.

## Never

- Test a real full disk (stress only simulates write errors).
- Commercial wake model or engine (Porcupine): only needed if Nova is ever sold, so not planned.
- A manual-check roadmap item: the manual checks are done and are not tracked here.
- Dropped earlier: shapes by mood or task, quiet mode as its own feature, Nova AI's own research or coding agents, control outside Nova, a global talk key and hold to talk, idle check-ins.
