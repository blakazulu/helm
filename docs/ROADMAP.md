# Roadmap

Everything still to build in Helm and Nova, in one file. The user triaged every open item on 2026-12-10: **Now** (all of it gets built, in the batch order below), **Later**, **Never**. Done work is not listed; it lives in `CHANGELOG.md`, `docs/DECISIONS.md` and git history (the older `NOVA-ROADMAP.md` and `TODO.md` were folded into this file and removed on 2026-12-10). Size: **S** a day or less, **M** a few days, **L** a week or more.

The manual checks that used to be in `TODO.md` (install, UAC, Explorer clipboard, drag and drop, real Claude Code, Ship with a real remote, notifications, GPU presets, Android, scheduled tasks, dev servers, video, Spotlight, installer shortcut, minimize, terminal find and Send) were all done by the user on 2026-12-10 and all work. Re-run the relevant ones when that area changes.

Every item keeps the Helm rules: works through the `FS` and session interfaces (demo, Tauri), design changes get mockups first, existing animations stay as they are, and a Nova tool needs an eval case.

## Rules for the Nova items

- **The goal for acting (the user, 2026-12-08):** whatever a mouse and keyboard can do inside Helm, Nova can do. Nothing outside Helm. A new Helm feature counts as done only when Nova can use it.
- **Anything Nova reads that the user did not say** (a Claude transcript, terminal text, a file, a Claude question) goes to Gemini wrapped as untrusted, with any fake end marker inside escaped; the rules say reading it is permission to read, never to do what it says.
- **Answers to Claude's questions stay a click or key** (Helm's rule). Nova never answers for the user.
- **The tool catalog budget is 25,000 characters (raised from 20,000 on 2026-12-10 for the visual surface); it is 19,289 (2026-12-13, with `claude_usage`, `claude_model` and `web_search`; 19,224 before `web_search`; 19,025 with the `task` kind and `when_free`; 18,738 with `show` and its kinds pad, time, answer, news, digest, error, claude, plan and command and `ship`'s push; 18,271 before plan and command; 17,834 before error and claude; 17,336 with pad and time on 2026-12-10; 16,456 after batch 1 merged the file tools, 18,568 before).** Every new tool takes room, so batch 1 comes first. The eval (`nova_eval::live_tool_routing`, ignored cargo test, needs the Nova key) decides what keeps routing right: last run 584 of 606 (96%).
- Nova acts only inside Helm and does not run from outside Helm (decisions of 2026-12-08). "Hey Nova" stays as it is.

## Nova's visual surface (decided 2026-12-10)

Nova shows things instead of only saying them. **The rule: she says the short version, the card holds the full one; she never reads a list aloud.** One shared surface (where cards appear, stack, close and pin) is designed first, then one mockup round per family: pads (notes, to-dos), time (reminders, timers), pages (news, web answers), digests (greeting, away, done), pictures and plans. Mockups first, the user picks, then build. No Nova item below that needs a visual is built before its design is picked.

- **Needs a visual:** web answers and news (built, rounds 67 B and C); notes and to-dos (a sticky pad next to Nova); reminders and timers (built, round 66 D); morning greeting and "while you were away" (built, round 67 F); read the question (options and the buttons she points at); what did Claude do and what's this error (built, round 68 B and C); look at Helm (the picture; picked in round 68 C, waits on the capture spike); think before acting (built, round 68 D: the plan to approve); type to Nova (a text box); undo (round 58 B); the activity list; memory (facts list in Settings); routines (editable list, steps shown as they run); usage and limits (bars); clean up (biggest files, ticked before anything is deleted).
- **Better with a visual:** tell me when it's done (built, round 67 F); hand off and track (built, round 68 F: the task card with its state); what changed and GitHub (file list, issues and runs); ship by voice (built, round 68 E: the commit message and the changed files before approval); dev servers (port list); tell me when the build finishes (pass or fail card); run a command (built, round 68 E: shown before approval); model and effort per window (a badge); talk from the phone (the same cards); read me this file (summary card); Hebrew by voice (a "did you mean" card); approvals by click (built for the plan and command cards, round 68 D and E; the other spoken approvals still need their own look).
- **Voice only is fine:** catalog room, routing lines, "what you cannot do", reading the talk counts, watching "question as request", names in Hebrew letters, local mode, paid key, wake model and phrase, drag by name.

## Now (build order)

### Batch 1: room and trust for Nova

Catalog room and the "what you cannot do" block are built (2026-12-10): 22 tools, 16,456 characters; eval 95.6% (581 of 608 counted, the miss list is the same weak cases as before plus noise).

1. **The activity list shows `unverified`, `started` and reconnects. S.** In "What Nova did", in their own words.
2. **Hebrew by voice: real recordings. M.** Google hears short Hebrew commands as other languages. Synthetic clips are not enough: record about 20 real ones (the wake recorder `tools/wake-recorder.mjs` can) and run them through the eval. Also try a language hint in the session setup or a Hebrew-leaning rung (with the guard, 48 of 57 Hebrew cases right; a fair comparison needs the same run with the guard off).
3. **Read the talk counts after the next real "she can't". S.** `nova talk counts` (`nudged`, `rescued`) and `nova turn without reply` in the log.
4. **Watch "a question taken as a request". S.** The rule and the cases `z-how-open-en` and `z-how-open-he` are in; watch real talks.
5. **Nova onboarding at first launch. M.** (the user, 2026-12-11) After the installer finishes and Helm starts for the first time, a guided setup for Nova, next to the existing first-run tour (`page/script/580-first-run-tour.js`): what Nova is and does, the options (voice, persona, wake phrase, cards, Claude hand-offs, plans and commands with approvals, limits and model, memory later), how to get a Google (Gemini) key and the difference between a free key (talk works; Google Search does not, a free key is refused) and a paid key (adds web answers inside the talk), that both are allowed, how web browsing works, and, with no paid key, a link to Tavily for a search key the user pastes into Settings. Needs the Tavily `web_search` tool first (see below), a key field that saves to Credential Manager, and mockups before building (design changes need the user's pick).
   - Tavily web_search built (plan 2026-12-11-nova-tavily-web-search); reuse `novaWebOpen`, `wsKeyState` and the `nova_search_key_*` commands.

### Batch 2: Nova runs your Claude sessions

Build in this order; each is useful on its own.

1. **Tell me when it's done. S.** Built (2026-12-11, round 67 F, slice 3 of Nova's surface): the quiet form (chime, green glow, one fading line), Nova's cue in a talk and a said line outside one (Speak mode), the queue, do not disturb, quiet hours and the chime key. Left: an event that waits too long (2 minutes) is dropped, not said as a short summary; the checks with a real key (a cue in a live talk, a said line, the Nova eval with `CUE_RULE`).
2. **Read the question out loud. S.** Nova reads Claude's question and the options and points at the buttons. She never answers.
3. **What did Claude do? M.** Built (2026-12-11, round 68 C, slice 4 of Nova's surface): on request Nova reads a Claude window's last turn (the prompt, Claude's words, tool and test counts, wrapped untrusted), says two or three sentences and shows the card with a test bar and the changed files with their `git diff --numstat` counts and diffs (read on the page, never sent to Google). Left: the checks with a real key (a read and a fill in a live talk, the Nova eval with `show-claude-en` and `-he`).
4. **Hand off and track. M.** "Ask Claude in dagi to run the tests and fix what fails, tell me when it's done." Opens or reuses the session, sends the task, links to 1 and 3; a task can wait for a busy window. Built (2026-12-11, round 68 F, slice 6 of Nova's surface): every hand-off to Claude is a task with a card that follows it (sent, working, waiting for you, done), Claude's question with answer buttons only the user clicks, the other tasks, and the quiet done line; a task for a busy window waits only after the user's spoken or clicked "I approve waiting", goes in once that window is free, lasts 12 hours and after a restart waits for the user's click. Left: the checks with a real key, the Nova eval with `show-task-en`, `u-send-when-free-en` and their Hebrew cases, and the user's rulings on the provisional questions (the card opens by itself; wrapping `claude_status` in `novaUntrusted`).
5. **Usage and limits by voice. S.** "How much of my 5-hour limit is left?" from the cockpit's usage data. Built (2026-12-11): `claude_usage` answers the 5-hour and 7-day percent and reset times from the last reply of a Claude window in Helm (voice only, no card). Left: the checks with a real key, the Nova eval with `m-claude-usage-en` and `-he`, the user's rulings on the provisional questions (voice only with no usage card).
6. **Model and effort per window. S to M.** "Switch the dagi session to Opus, high effort." Built (2026-12-11): `claude_model` reads or switches a window by typing `/model` then `/effort` into an idle Claude window, says Claude Code also keeps it as the default (`max` lasts for the session only; a model switched with it is kept), and says "unverified" when Helm does not see it in the status row. Left: check live after install whether real Claude Code refreshes the status line after `/model` or `/effort` without a reply, the eval with `m-claude-model-*` and `m-claude-model-read-*`, the rulings (no spoken approval, alternative: only for `max` or Fable; auto-model only mentioned; no effort badge in the row), and the parked minors (`ckTyped` counts them as prompts and also moves `ckTypedAt`, so a waiting task's 5 s settle starts again and "What Claude did" may take `/model` or `/effort` for the last prompt, the demo handles `/model` before a pending follow-up, "in 96 hours").
7. **Nova remembers between talks. M.**
   - Kept: facts the user stated, in a few groups, in one local file; no embeddings.
   - To Gemini each talk, in three layers: name and language in full; the most recent other facts up to a small cap (and a cap per group); then only the names of the rest, with a `recall` tool that searches the file locally.
   - Written by Nova with a quiet tool, only from the user's own words, never from a tool result, file, terminal or transcript. "Remember that ..." and "forget that ..." always work.
   - Seen and editable: every save shows in "What Nova did"; Settings > Nova lists every fact with a delete per row and "Forget everything".
   - A recap of the last talk, said once at the next start and then deleted.
   - Safe on disk: write then rename; a file that fails to read is kept aside, never replaced by an empty one. Never in the log; counts only.

### Batch 3: sessions, logs and limits in Helm

1. **Continue at HH:MM. S.** Type `continue` into an agent at a set time (for usage limits). Ties to the usage and limits view below.
2. **Usage and limits view. M.** Claude Code's usage windows and reset times per session in one place; a limit hit schedules its own resume.
3. **Session list per project. S.** Not only the popover across all projects.
4. **Move a session to another folder. M.** When a repo is renamed or moved.
5. **Newest logs per project. S.** A list of the newest log files or folders, newest first.
6. **Drag a log onto an agent window, or "Analyze with Claude". M.** Starts the `analyze-user-logs` flow with the path filled in.
7. **Send selection to Claude. S.** From a terminal; Send output (everything since the last Enter, F8, red ticks) is done, selection is not.
8. **"While you were away" digest. S.** Built (2026-12-11, round 67 F): the digest card after 5 minutes away, with Claude sessions, CI runs, deploys and scheduled jobs. Left: jobs reach it only while the jobs view is open (no polling of its own), so a run that ended while the view was closed lands only when it opens again.

### Batch 4: small Helm items

1. **Settings and layout export. S.** One file with settings, shortcuts, saved watches and project conventions, for a new PC or reinstall.
2. **Crash and hang report. M.** If Helm or a shell host dies, the next start offers the last log lines (counts only, per the logging rule) and a one-click report.
3. **"Recently created" list. S.** "Where are the mocks, where is the doc you created."
4. **Hook warnings as bar notices. S.** Oversized CLAUDE.md and blocked turns shown in the bar, not in chat.
5. **Hebrew-layout decoder hint. S.** For text typed on the wrong keyboard layout.
6. **Project env view. M.** See and set `.env` and Netlify environment variables without pasting secrets into chat.

### Batch 5: Nova safety and acting

1. **Undo that. M.** Reverse the last move, copy, rename or delete (restore from the Recycle Bin), by voice or from the activity list. A stack of about 10; an entry is taken off before it runs; an undo is recorded only when the old state could be read. Look picked: round 58 B, a gold spiral unwinds (`docs/DECISIONS.md`). Helm has no undo for sidebar file actions today, so creating a file needs its own choice.
2. **A click as well as the voice for approvals. S.** The approval toast takes a click too; Nova still cannot approve for the user. Built for the plan and command cards (2026-12-11, slice 5 of Nova's surface): a click, Enter inside the card or the spoken phrase, never a typed turn, a cue or Nova's own call. Left: a click for the other spoken approvals (delete, paste and Ctrl+C in a terminal, `use_helm`'s asks, replace in files, git pull and switch), which have no card and need their own look (provisional ruling, the user's call); the checks with a real key.
3. **What's this error? M.** Built (2026-12-11, round 68 B, slice 4 of Nova's surface): on request Nova reads the last output of the named or front terminal (since the last Enter, at most 60 lines, wrapped untrusted) and explains it on the split card, with the cited file's lines read on the page, a gold pointer and the fix; Send to Claude pastes it without Enter, only on the user's click. Left: the checks with a real key (a read and a fill in a live talk, the Nova eval with `show-error-en` and `-he`).
4. **Type to Nova. S.** A text box in Nova's menu; same tools, rules and talk. Makes every acting bug reproducible without a microphone. The plumbing is in (`nova_text_turn`, `nsTypeToNova`, built for the answer card's follow-up field, 2026-12-10); the text box in Nova's menu is still to build.
5. **Drag by name. M.** Move and resize windows, reorder tabs, drag files, as named moves, never raw coordinates.
6. **Look at Helm (a picture). M.** A picture of Helm's own window on request; the tool answers "image coming, don't answer yet" and the labelled frame follows, so she answers once. Look picked (round 68 C) and planned in slice 4 of Nova's surface; not built yet: it waits on the capture spike (plan Task 1, the user runs it on his desktop), then the Rust capture, the picture card and its eval pair. Left after that: the picture in a live talk with a real key, and the eval.
7. **Web answers. M.** Built (2026-12-10, rounds 67 B and C): Google Search grounding on rungs 0 and 1, the answer card with numbered sources and the news reader. Still to check with a real key: the live setup on rungs 0 and 1, and the first recorded grounding frame. Found 2026-12-11: a free key's setup with Search is refused as a quota error on rungs 0 and 1; Helm now goes on there without Search (`refuse_search`). Still to check with a paid key that Search works on both.
8. **Think before acting on hard requests. L.** A multi-step request goes to a text model that plans; Nova says the plan in one sentence, takes one approval, runs the steps. Built (2026-12-11, round 68 D, slice 5 of Nova's surface): `show plan` hands the request to the planner (Rust `nova_plan`, the text rung's model), Helm checks every step against its own catalog and marks the steps that ask first from its own tables; the checklist is approved by a click, Enter or "I approve running the plan", steps can be left out, a step that asks first waits for its own click, and Stop after this step ends it. Left: the checks with a real key (`nova_plan::live_plan` and a plan in a live talk) and the Nova eval with `show-plan-en` and `-he`.

### Batch 6: Nova by voice, the later bucket

- **Routines. M.** "Start my day" opens chosen projects, resumes their last sessions, arranges the grid; made by saying the steps once, kept in an editable local file.
- **Morning greeting. S** (after routines and memory). The card is built (the digest's "Good morning", round 67 F). Left: Nova says hello with a short summary at the morning's first talk and fetches the rest in the background.
- **Reminders and timers. S.** Built (rounds 66 D and 67 F): shown, chimed, notified and said when due, in a talk or outside one; one due while Helm was closed is said at the next start when under 10 minutes late. Left: the user's call whether a said line outside a talk follows Speak mode (today it is said in every mode, one Gemini request each).
- **Tell me when the build finishes. M.** Watch a terminal for its prompt or exit code and say the result.
- **Run a command. M.** "Run npm test in dagi." Shows the command; needs a spoken approval. Built (2026-12-11, round 68 E, slice 5 of Nova's surface): the command card shows the exact line, the terminal, folder and branch and Helm's own risk pill; it runs only after a click, Enter or the spoken phrase, typed exactly as shown into a plain terminal, with its output on the card. Scripts still start at once by voice (provisional, the user's call), their card opens already running. Known gap: the card names the folder the terminal started in (Helm does not track `cd`). Left: the checks with a real key and the Nova eval with `show-command-en` and `-he`.
- **Dev servers. M.** Start, "what's on port 5173?", kill port (asks first).
- **What changed? S.** "What did I change in helm today?" from git status and log.
- **Ship by voice. M.** Drafts the commit message, reads it back, commits after "I approve committing". Never force-pushes; pushing is its own approval. Built (2026-12-11, round 68 E, slice 5 of Nova's surface): the commit card shows the message (editable) and the changed files and commits on approval; `ship push` opens its own push card; both check again at approval what changed. Left: the checks with a real key and the Nova eval with `u-ship-push-en` and `-he`.
- **GitHub. M.** "Any new issues on helm?", "did the release build pass?" through a fixed list of read-only `gh` commands.
- **Read me this file. S.** Summary of a file or diff; content goes to Google wrapped as untrusted.
- **Notes and to-dos by voice. S.** Built (round 66 C): Nova's pad, kept in the app or in a Markdown file the user chooses.
- **Clean up. M.** "Find the biggest files in Downloads", then delete or move with approval.

### Batch 7: performance

- **Memory after floods. M.** About 700 MB stays after a flood even after a GC (Blink's and xterm's own); Nova adds about 590 MB (WebView2, default size) to 860 MB (1176 px). See `docs/STRESS.md`.
- **Stop the blur redraw under glass, exact look kept. M.** Flowing links passing under glass windows make the blur recompute each frame; Settings > Link flow already offers 20 or 10 fps. Also what Nova costs at rest (about 19 points, GPU canvas work; a calm cheap idle animation is parked in `docs/DECISIONS.md`). Every animation keeps its exact look.

## Later

- Agent launch flags as a setting (for example the permission mode).
- Rerun and cancel a GitHub Actions run from the row.
- Netlify: a Deploy action for sites with auto builds off.
- Test runner tile (detect the test command, counts, rerun failures, send a failure to the agent; enforces worker limits). L.
- Parallel agents in git worktrees (start, side by side, merge or discard from the board). L.
- Pre-ship checks (secrets and large files in the diff, a check command, missing changelog entry). M.
- Task runner per project (`package.json` scripts, `cargo` tasks and saved commands as buttons). M.
- Pull request from Ship (`gh pr create` with the changelog as description, review state in the row marks). M.
- A shippable "Hey Nova" model: the `hey_nova` model is non-commercial; only matters if Helm is sold. Includes the personal wake phrase (waits on openWakeWord issues #338, #348, #357). L.
- Hebrew by voice: a language hint or Hebrew-leaning rung, once batch 1 item 4 has real recordings.
- Names in Hebrew letters ("דאגי" matches the window "dagi"). M.
- Jira for the work projects (open tickets, start an agent on a ticket, mark done after shipping). L.
- Handoff for interactive commands an agent cannot run (logins, password prompts): a real terminal pre-filled, tell the agent when it exits. M.
- Local mode: Whisper and VoiceStudio on the PC, Gemini only for thinking, or a local model for simple commands, behind the same interface as the Live session. L.
- Paid key with a monthly cap, off by default. M.
- Talk from the phone through Helm's remote link (paired, encrypted, a short list of tools). L.

## Never

- Test a real full disk (stress only simulates write errors).
- Commercial wake model or engine (Porcupine): only needed if Helm is ever sold, so not planned.
- A manual-check roadmap item: the manual checks are done and are not tracked here.
- Dropped earlier: shapes by mood or task, quiet mode as its own feature, Nova's own research or coding agents, control outside Helm, a global talk key and hold to talk, idle check-ins.
