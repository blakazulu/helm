# Nova roadmap

What Nova needs to become the assistant you reach for first, ordered by what must happen now. Each item says what it is, what it would take, and anything to watch for. Size: **S** a day or less, **M** a few days, **L** a week or more.

Ideas marked *(from the study)* come from two other Gemini Live assistants, Mark LVIII and ULTRON: how they work is in `docs/NOVA-RESEARCH.md`, and how Nova compares in `docs/NOVA-VS-OTHERS.md`. Their license is non-commercial, so we rebuild ideas, never copy code.

## Where Nova is today (2026-12-10)

A Gemini Live voice assistant on the board, in Hebrew and English, with an echo canceller so it works on speakers and can be interrupted by voice. It runs almost every Helm shortcut by voice (windows by id, name or number, several at once), opens terminals and Claude Code sessions, types a request into an open Claude window and sends it, searches files and folders, and moves, copies, renames and saves at once. Only deleting, pasting into a terminal and Ctrl+C wait for a spoken approval ("I approve deleting" is enough), which Helm checks against what the user said. It changes its own voice, tone, captions and size, hides into the NOVA AI button, ends on "Bye Nova", pauses the microphone while Helm is not in front, and shows "What Nova did" from its right-click menu. Settings > Nova is one page with Apply, the Google AI keys (with failover) and today's Gemini use. "Hey Nova" is on by default and works on any PC: Helm downloads the model files on first use, and it also wakes Helm when a talk is open and Helm is in the background.

Nova remembers nothing between talks.

## The direction

Nova should not try to be a second coding agent. Claude Code already does the work. What nobody does yet is **run the agents by voice**: hand Claude a task, keep track of it while you do something else, hear when it is done or stuck, and get the result in two sentences. Every priority below either makes Nova trustworthy enough for that or builds that loop.

**The goal for acting (the user, 2026-12-08): whatever can be done with a mouse and a keyboard inside Helm can be done by Nova.** Nothing outside Helm. Every keyboard shortcut already runs through `helm_action`; the mouse half (any button, menu item, toggle, field and drag in Helm's window, and whole flows like picking a mockup and sending it to Claude or starting a project's dev server) comes from **Nova can do anything the mouse and keyboard do in Helm** (Next, below): an outline of what Helm shows and a press by name, checked after. A new feature in Helm counts as done only when Nova can use it too.

The study confirmed it: the other assistants spend most of their code on their own research and coding agents and on controlling the whole PC, and those are their weakest, riskiest parts. Their best parts are the plain ones: memory, staying connected, and saying honestly whether something worked. Those are what we take.

## Now: trust and foundations

Do these before any new feature. Each new feature adds tools and rules, and on today's base every one makes the problems below worse.

### 1. Nova does what she says, every time **M**

Some talks end with Nova saying she can't, or with no action at all, and the same request works a minute later. A user who has been let down twice stops asking.

Built 2026-12-08:

- **The standing eval set** (`nova_eval`, test only): 112 requests in English and Hebrew pairs over every tool family, the approval flow, chained turns and negatives that must call nothing, each with the tool and arguments it must produce, with the user's saved personality. It runs as text or as speech (WAV clips from VoiceStudio, two voices per language, streamed like the microphone; Google's transcript printed in the test output only). Run it with a real key before every installer that changes `NOVA_TOOLS`, `ACT_RULES`, `WAKE_RULE`, the persona text or the ladder; a miss is a bug with a test case.
- **The missed-action guard:** a turn that sounds like a request (or where Nova says she can't) and ends with no tool call gets one quiet nudge; the talk counts record `nudged` and `rescued`. In the eval it never fired on a question or small talk.
- **Two fixes to `ACT_RULES` the eval found:** Nova asked for approval before calling the tool, with words she made up that Helm then did not take (approval cases 56/64 to 95/96); and "open Claude in helm" sometimes went to the sidebar folder's new-window action (7 of 53 such opens to 1 of 56).
- **Numbers on Gemini 4 Live** (with the user's personality): text 209/220 before, 220/224 after (98%); with the wake rule 218/222. Gemini 3.8 Live, text: 107/112. Speech (each case in both voices): English 50/56 before, 51/56 and 51/56 after; Hebrew 32/56 before, 34/56 and 38/56 after.
- **Approval in short:** the verb alone ("I approve deleting") approves the one pending action; only delete, terminal paste and Ctrl+C ask.

To do now:

- **The stall watchdog** *(from the study)* **S**, built 2026-12-08 (10 s, not 30: Nova ends a quiet talk at 20 s). A half-dead link takes what we send and never answers, and nothing fails. Today `nova turn without reply` (8 s) only writes a log line. Add: no frame from Google about 30 s after the user's turn means reconnect with the resumption handle, and a quiet "Reconnected, conversation kept" beside NOVA AI (where the mic pause shows). 30 s per turn, never per idle time (an idle link can be silent for minutes). Also check the same after a tool answer, which they forgot.
- **Honest answers** *(from the study)* **S**, built 2026-12-08 for `send_to_claude` (it waits up to 4 s to see Claude working; else "sent, not confirmed"). Today a tool answers `ok`, `error` or `needs_approval`, and `ok` means "the page ran it", not "it worked". Add `unverified` for actions Helm cannot read back (a paste into a terminal, keys sent to Claude), with the order "say you sent it, not that it worked", and `started` for slow work (a clone, a long search) with one line when it ends. Add to the rules: one specific sentence before anything slow, never a silence.
- **Two setup fields tried in the eval** *(from the study)*, 2026-12-08, speech on Gemini 4 Live. *Proactive audio:* no help (English 50/56 against 51, Hebrew 36 against 36), dropped. *Voice detection* (start sensitivity high, 300 ms lead-in), over both voice sets: English 108/112 against 103, Hebrew 76/112 against 77, "how do I open a terminal" right once in two. Not turned on: a small English gain, none in Hebrew, and the risk (more false starts from room noise or the speakers) is one the eval cannot measure. To try again on the user's real Hebrew recordings. What was planned: *Proactive audio* (Google stays silent when the speech is not addressed to her) might fix "a question taken as a request" and side talk in the room. *Voice-activity tuning* (a longer lead-in) might help short Hebrew commands. Keep each only if the eval says so. Both are preview fields, so a setup Google refuses reconnects without the newest field instead of failing (they call this shedding).

Still open:

- **Hebrew by voice is the weak spot.** Google often hears short Hebrew commands as Dutch, German, Arabic or Portuguese and Nova answers in that language. A line in the rules telling her the user speaks only English or Hebrew did not help (it changes what she says, not what Google hears). The clips are synthetic Hebrew, so the next step is about 20 real recordings of the user (the wake recorder can make them) run through the same eval. Once memory lands (Next), the user's language is kept the way the study does it: as an observation ("has spoken to you in Hebrew"), with "answer in the language of the current message".
- **Built 2026-12-09: English or the keyboard languages** (the user's rule). On the user's own voice the eval had 87 of 110 Hebrew turns right; about half the misses were Hebrew that Google heard as another language (Spanish, Portuguese, French, Polish, Japanese), and Nova answered in it and acted on it. Nova's instructions now name English and the Windows keyboard languages, and a turn in any other language is a mishearing she asks to hear again; another language only when the user asks for it. The eval sends the same rule (`NOVA_ROUTE_LANGS`, default Hebrew). Three more rule clauses from the same run: copy is `copy_items`, never `move_items`; continuing Claude's last conversation is `resume_claude`; a how-to question is answered in words. Measured on the same recordings (2026-12-09): about 84% of the Hebrew cases right with the guard (48 of 57). Not directly comparable with the 87 of 110 turns above; a fair before and after needs the same run with the rule off. Google still hears some Hebrew as other languages.
- "How do I open a terminal?" makes her open one (a question taken as a request). Proactive audio above is one thing to try; a rule with eval cases is the other (the rule is in, 2026-12-09).
- **Read the counts the log already has** (`nova talk counts` now with `nudged`, `rescued`; `nova turn without reply`) after the next real "she can't".

### 2. What Nova did: an activity list **S** to **M** (built 2026-12-08)

"What Nova did" in Nova's right-click menu (round 47 A, the user's pick) opens a glass panel beside Nova (under NOVA AI while she is hidden) with this talk and the last: what she heard, her reply, each tool in plain words with done, needs your approval or failed and why, and the marks "Nudged to act" and "Mic paused". Copy as plain text for a bug report; Clear asks first; a dashed "Undo later" where **Undo that** will go. Memory only, never written to disk or the log, gone when Helm closes. See `docs/DECISIONS.md`.

Next for it: show `unverified` and `started` (1) in their own words, and the reconnects.

### 3. Room for more tools **M**

The tool catalog is 18,273 characters of its 20,000 budget (2026-12-09), with the rarer tools behind the map (`helm_tool`, below). Every item below needs tools, so watch the number.

- Merge narrow tools into fewer tools with an `action` field (the way `helm_action` already covers the shortcuts), and shorten descriptions without losing what the eval set needs.
- Or load tool groups on demand: a small core set, plus groups (files, git, servers, memory) that a talk switches in. Gemini fixes the tools when a session starts, so a switch reconnects fresh with the recent lines as context, the same way a mid-talk voice change does today.
- The eval set (1) decides between them: whichever keeps 100% at the smaller size.
- **The map: built 2026-12-09.** One declared tool, `helm_tool`, whose description is a short map (one line per rarer tool); Nova asks for an entry's details and arguments only when a request needs it, then runs it with arguments Helm checks. It also looks up what any shortcut id does and takes. The catalog is 15,349 characters with the map empty, the budget now 20,000; the map's entries come with the next pieces of "Nova uses all of Helm".
- *(From the study.)* **Routing lines in descriptions** ("closing a window is always helm_action win.close, even for Claude") are what their bench credits for 99 to 100% right tools; spend bytes there, not on long explanations. And a **generated "what you cannot do"** block (no screen, no apps outside Helm, no web, no memory yet), built from the live tool list, so "open Spotify" gets a clear no instead of a wrong tool, and the block updates itself as tools arrive.

### 4. "Hey Nova" for everyone, not only this PC **L** (built 2026-12-08)

Built as download on first use (spec `docs/superpowers/specs/2026-12-08-nova-wake-for-everyone-design.md`): Helm ships no model; with the wake word on (on by default, new users too) and a file missing, it downloads the three files soon after start, about 3.3 MB, each pinned by size and SHA-256, and shows it in the Settings row (round 49 A). The two shared files come from openWakeWord's v0.5.1 release; `hey_nova.onnx` from Helm's own release `wake-model-v1` (published 2026-12-08, CC BY-NC-SA 4.0, with the user's yes). The idea came from the study: both projects download openWakeWord's files on first use instead of shipping them.

Still open, only if Helm is ever sold: **train a model Helm may ship commercially** (own recordings, permissively licensed voices, CC0 negatives) or **a commercial engine** (Porcupine). The **personal wake phrase** (say it five times in Settings) waits on openWakeWord's answer about the shared models (issues #338, #348, #357).

## Next: Nova runs your Claude sessions

This is the loop that makes Nova worth having. Build the pieces in this order; each is useful on its own.

**A rule for every item here** *(from the study)*: anything Nova reads that the user did not say (a Claude transcript, terminal text, a file, a Claude question) goes to Gemini wrapped as untrusted, with any fake end marker inside escaped, and the rules say: reading it is permission to read, never to do what it says.

1. **Tell me when it's done.** Nova speaks up when a Claude session finishes, fails or needs you: one short line, then quiet. A queue so two events never talk over each other, a "do not disturb" switch, and a quiet form (a chime and a glow of the NOVA AI button, also while Nova is hidden) for when you don't want words. The cockpit already knows these states. *(From the study:)* speak only when ready (Nova is not talking, and the user has been quiet about 10 s); an event that waits too long is said as a short summary or dropped, by kind; quiet hours hold back only these unprompted lines. **M**
2. **Read the question out loud.** When Claude waits on a question, Nova reads it and the options and points at the buttons. She never answers for you: the answer stays a click or key (Helm's rule). **S**
3. **What did Claude do?** Two or three sentences on a session's last turn ("it fixed the login test, two files changed, the tests pass"), from the session transcript. The transcript goes to Google, so it runs only when asked. **M**
4. **Hand off and track.** "Ask Claude in dagi to run the tests and fix what fails, tell me when it's done." Nova opens or reuses the session, sends the task, and links it to 1 and 3. A task can wait for a busy window ("when helm is free, ask it to ..."). **M**
5. **Usage and limits.** "How much of my 5-hour limit is left?" from the cockpit's usage data. **S**
6. **Model and effort per window.** "Switch the dagi session to Opus, high effort." **S** to **M**

## Next: Nova remembers **M** *(from the study)*

Every talk starts blank today. Memory is what makes the loop above feel like one assistant rather than a new one each time.

- **What is kept:** facts the user stated about themselves and their work ("dagi deploys from the release branch", "call the helm repo 'the app'"), in a few groups, in one local file. No embeddings.
- **What goes to Gemini each talk, in three layers:** the user's name and language in full; the most recent other facts up to a small cap (and a cap per group, so one group cannot crowd out the rest); then only the **names** of the other facts, with a `recall` tool that searches the file locally. The names are what make Nova look things up: she cannot ask for what she does not know exists.
- **How facts are written:** by Nova with a quiet tool, only from what the user said in their own words, never from a tool result, a file, a terminal or a Claude transcript (a page could otherwise plant an instruction that rides in every talk). "Remember that ..." always works; "forget that ..." too.
- **Seen and editable:** every save shows in "What Nova did"; Settings > Nova lists every fact with a delete per row and a "Forget everything".
- **The recap of the last talk:** a sentence or two written when a talk ends, said once at the start of the next ("last time you were waiting on the dagi build") and then deleted.
- **Safe on disk:** write then rename, and a file that fails to read is kept aside, never replaced by an empty one (their way can wipe all of it). Never in the log; counts only.
- Watch: everything in the first two layers goes to Google every talk, so keep it short and visible.

## Next: Nova can do anything the mouse and keyboard do in Helm **L**

The user (2026-12-08): the study's computer use is the model, but Nova acts only inside Helm, and everything a mouse and keyboard can do there she can do. The same ideas, pointed at Helm's own window:

Eval checkpoint 1 (2026-12-09, before the moves): catalog 14,418 characters, 24 tools; text turns on Gemini 4 Live, 124 cases, 3 times each: 362 of 372 (97%), the same with the guard. Every family full except h 27/30, s 11/12, x 62/66. Failed: h-see-he 0/3, x-open-en 1/3, x-move-en 1/3, s-no-target-en 2/3.

Eval checkpoint 2 (2026-12-09, the moves and the map): catalog 15,349 characters, 25 tools, 136 cases, 3 times each. The old cases 360 of 372 (checkpoint 1: 362); the four that dropped one try (s-no-target-en, x-open-he, x-move-he, x-approve-he) were run 5 more times on both catalogs: 15 of 20 on the old one, 19 of 20 on the new, so the drop was noise; none went to use_helm or helm_tool. The new v cases (scroll, files in a project, right-click menus) 30 of 30. m-shortcut-lookup 1 of 6: Nova answers from the catalog's own label without calling helm_tool; the cases move to an id listed by id only.

Eval checkpoint 3 (2026-12-09, all map entries and full tools): catalog 18,070 characters, 198 cases, 3 times each: 553 of 594 (93%). Full families: a to g, k, n, o, t, w, z. Misses: x-diff (Nova now answers with the map's diff entry, so the cases accept helm_tool too), x-open and m-copy-path (the eval project has no README, so she searches in circles), m-pull-en (she calls Ship, which asks first; m-pull-he passes), u-scripts-preview (she opens a file preview instead of the scripts tool), m-shortcut-lookup (still answers from the label). New v, k, n cases all full.

Eval after terminal find and Send to Claude (2026-12-10): catalog 18,568 characters, 202 cases (4 new: t-send-output and t-find, English and Hebrew), 3 times each: 584 of 606 (96%), the same with the guard. The new cases 12 of 12. Full families: a to g, k, n, o, t, w, z. Misses: s-no-target-en and -he, x-open-he, x-move-en, q-resume-he, q-end-he, h-see-he, v-files-in-project-he, v-menu-folder-en and -he, v-menu-open-terminal-en and -he, m-shortcut-lookup-en and -he, m-copy-path-en and -he, u-scripts-preview-en and -he.

- **Whole flows, not only shortcuts** (the user, 2026-12-08). The things people do with the mouse across several clicks become one spoken request, each with its own tool where it is common, and the outline and press by name for the rest. Examples the user named and their kin:
  - "Send the second mockup to Claude" / "send option B": pick a mockup in the preview (Helm's mockup picker) and Send to Claude, the same line the button types.
  - "Run npm serve in helm" / "start the dev server": the project's dev, start, preview or serve script from its right-click menu, then "open it" in the preview window, "stop it", "which servers are running?".
  - Ship: "commit this with the message ...", "push" (push asks first), "open a pull request".
  - The sidebar's right-click items on a file or folder (open with, copy path, reveal, open terminal here), the cockpit's rows, a toast's buttons, the preview's back, reload and device size.
- **See Helm, not guess it** *(from the study: the accessibility tree before pixels)*. **Built 2026-12-08** (`see_helm`). A tool that answers with a short outline of what Helm shows right now: the windows and what is in each, open panels, dialogs and toasts, and the buttons in them by name. Nova acts on what is really there and can answer "what's open?" or "what does that toast say?". **M**
- **Press any Helm button by its name.** **Built 2026-12-08** (`use_helm` press and toggle; approvals: `NOVA_PRESS_ASK`, `NOVA_PRESS_NEVER`). "Press Commit in Ship", "click Retry on that toast": the outline names each button, the tool presses it, and Helm reads the outline again to say whether it changed (else "unverified", as `send_to_claude` does). The approval rules stay: a button that deletes, ends a process or pushes asks first, and Nova never presses an answer to Claude's question. **M**
- **Look at Helm** *(from the study: a picture when text is not enough)*. A picture of Helm's own window only, on request, for "what's wrong with this layout" or a preview: the tool answers "image coming", the frame follows, so she answers once. Never the desktop or other apps. **M**
- **Fill any field and pick any option.** **Built 2026-12-08** (`use_helm` type and pick; reading the value back is the outline after the action). Settings fields and menus, the search box, a commit message in Ship, a rename box: the outline names each field with its current value, the tool types into it (Unicode, so Hebrew works) or picks an option, and reads it back. **M**
- **Drag what the mouse drags**: move and resize a window, reorder tabs, drag files in the sidebar, as named moves ("make the Claude window wider", "move dagi to the right half"), never raw coordinates. **M**
- **A coverage check.** An e2e test walks Helm's controls (buttons, menu items, switches, fields) and fails when one has no name Nova can reach, so new features cannot leave her behind. **S** **Built 2026-12-09** (`e2e/tests/nova-coverage.spec.ts`: also a control in no region, a scroll area with no name and a right-click target whose menu she cannot read; it runs at the next installer build).
- **Why is my PC slow?** Top processes, CPU, GPU and temperature from Helm's machine strip; power presets ask first, as in Helm today. **S** **Built 2026-12-09** (the map's `machine` entry: summary, processes, slow with what stands out; it never ends a program). The same round added the map entries `pin`, `file_menu`, `diff`, `recent` and `zoom` (catalog 17,868 characters).
- **Replace in files.** **Built 2026-12-09** (round 60 C, side by side; the map's `replace_in_files`: the first call opens the review and asks "I approve replacing", the approved call replaces what is ticked there and answers counts, `undo:true` puts it back; catalog 18,156 characters). **M**
- **Web answers.** General questions and current facts through Google Search grounding: an answer, not control. Check the current free allowance before building. **M**

## Next: safety and understanding

- **Undo that.** Reverse the last move, copy, rename or delete (restore from the Recycle Bin), from the activity list (Now, 2) or by voice in either language. *(From the study:)* a stack of about 10; an entry is taken off before it runs, so a failing undo is never retried; and an undo is recorded only when the old state could be read. The principle Helm already follows: undo what can be undone, ask only for what cannot. **M**
  The look is picked: round 58 B, a gold spiral unwinds from Nova to the row's place and the row forms out of the dots (`docs/DECISIONS.md`, "Undo brings the row back out of a gold spiral", with the proposal for undoing a move, copy or rename). Creating a file or folder is not in the list yet: Helm has no undo for sidebar file actions today, so a new file's undo needs its own choice.
- **A click as well as the voice** for the three approvals: the approval toast takes a click too, for a noisy room or a misheard word. The click comes from the user, so Nova still cannot approve for them. **S**
- **What's this error?** Nova reads the visible part of a terminal and explains the error, or offers to hand it to Claude (hand off, above). Screen text goes to Google, so only on request, only the window named or in front. *(From the study, for a look at more than text:)* the tool answers "image coming, don't answer yet", the frame is sent right after it, labelled, so she answers once. **M**
- **Type to Nova.** A text box in Nova's menu for when you can't talk; the same tools and rules, the same talk. It also makes every acting bug reproducible without a microphone. **S**
- **Names in Hebrew letters.** "דאגי" matches the window "dagi", for windows, projects and approvals. Spoken Hebrew is the main way the user talks to Nova, so a miss here reads as "she doesn't understand me". **M**
- **Think before acting on hard requests.** A request with several steps ("get helm ready for a release") goes from the voice model to a text model that plans; Nova says the plan in one sentence, takes one approval and runs the steps. The voice model stays fast for everything else. **L**

## Later

### Routines and reminders

- **Routines.** "Start my day" opens chosen projects, resumes their last sessions and arranges the grid. Made by saying the steps once ("remember this as start my day"), kept in a local file you can edit. **M**
- **Morning greeting.** "Good morning" gets a short summary: sessions that finished or wait, projects with uncommitted changes, failed watches, and the recap of the last talk. *(From the study:)* say the hello at once and fetch the rest in the background. **S** once routines and memory exist.
- **Reminders and timers.** "Remind me in 20 minutes to check the build." Shown and said when due, even after the talk ended; one that falls due while Helm was closed is said once at the next start if it is still fresh, otherwise listed. **S**

### Terminals and dev servers

- **Tell me when the build finishes.** Watch a terminal for its prompt or an exit code and say the result ("Build passed", "3 tests failed"). **M**
- **Run a command.** "Run npm test in dagi." Shows the command and needs a spoken approval. **M**
- **Dev servers.** "Start the dev server for site", "what's on port 5173?", "kill port 3000" (kill asks first, as in Helm today). **M**

### Git and GitHub

- **What changed?** "What did I change in helm today?" from git status and the log. **S**
- **Branches and pulls.** "Which branch is dagi on?", "pull the latest in helm" (pull needs approval). **S** **Built 2026-12-09** (the map's `git` entry, app only: branches, pull and switch, both asked first). The same round added `reopen` (the window closed last; a Claude window in its session) and `terminal` (clear, nothing typed; stop, asked first); catalog 18,070 characters.
- **Ship by voice.** Nova drafts the commit message, reads it back and commits after "I approve committing". Never force-pushes; pushing is its own approval. **M**
- **GitHub.** "Any new issues on helm?", "did the release build pass?" through a fixed list of read-only `gh` commands. **M**

### Files

- **Read me this file.** A short summary of a file or a diff; the content goes to Google, wrapped as untrusted. **S**
- **Notes and to-dos by voice.** "Add 'fix the login bug' to my todo" into a file you choose. **S**
- **Clean up.** "Find the biggest files in Downloads", then delete or move them with approval. **M**

### Privacy, cost and reach

- **Local mode.** Speech to text and the voice on the PC (Whisper and VoiceStudio), Gemini only for the thinking, or fully offline with a local model for simple commands. *(From the study:)* a local engine that offers the same interface as the Live session, so the rest of Nova cannot tell which runs; a small model gets fewer tools, with short descriptions. **L**
- **Paid key with a monthly cap.** Off by default, for users who hit the free limits (already in the Nova spec). **M**
- **Talk from the phone.** Nova through Helm's remote link: "is Claude done?" away from the desk. Takes the remote pairing that exists, plus audio over it. Not the way the study's assistants do it (open on the network, every tool reachable): paired, encrypted, and a short list of tools. **L**

## Dropped

- **Shapes by mood or task.** Decoration that tells the user nothing the captions and states don't. The useful part (reacting to events) is in **Tell me when it's done**.
- **Quiet mode** as its own feature: folded into the notification queue's quiet form.
- **Multi-step plans** as its own feature: now **Think before acting on hard requests**.
- **Queue a task** as its own feature: now part of **Hand off and track**.
- **Nova's own research or coding agents** (the study's assistants have both): Claude Code is the agent; Nova hands off.
- **Control outside Helm** (open and close other apps, click and type in them; the study's assistants do both): the user wants Nova to act only inside Helm (2026-12-08). The ideas behind it (read before acting, check it changed) are in **Nova can do anything the mouse and keyboard do in Helm**.
- **Talk from anywhere** (a global key while another app has the focus, and hold to talk): the user does not want Nova working from outside Helm (2026-12-08). "Hey Nova" stays as it is: it listens in the background and brings Helm to the front, which the user likes.
- **Idle check-ins** ("you've been quiet, here's a thought"): Nova speaks up for events, not to fill silence.

## Done

- **Nova's session code in smaller files** (2026-12-10): `nova_session.rs` is the folder `nova_session/` (session loop, rules text, word lists, the handle, the talk setup, tests). Internal only, nothing changes for the user.
- **"Hey Nova" with a talk open and Helm in the background** (2026-12-09): the paused talk no longer holds the wake listener, so the wake brings Helm to the front and the talk listens again.
- **Fewer shapes** (2026-12-09): the galaxy, the knot and the atom are gone (round 62).

- **Wake word listener** (2026-12-07): "Wake on Hey Nova", on by default, listens only with the model files and a key, never during a talk or dictation. Getting it to other PCs is open (Now, 4).
- **Usage meter** (2026-12-07): what Helm used of today's free Gemini use, in Settings > Nova (Google has no API for what is left), and Nova says it when asked.
- **Samples without the wait** (2026-12-07): Settings > Nova keeps every sample that played whole and fetches the picked voice's sample ahead, so Play sounds at once (round 44 A).
- **Voice and style changes mid-talk** (2026-12-07): apply at once through a fresh reconnect that keeps the recent lines.
- **Bye Nova** (2026-12-08): ends the talk and closes the microphone; a request said before it still runs.
- **Typing into an open Claude window and opening a terminal in a project** (2026-12-08).
- **Settings > Nova on one page with Apply** (2026-12-08, round 44 A).
- **The eval set and the missed-action guard** (2026-12-08, Now 1).
- **Mic pause while Helm is not in front** (2026-12-08), shown beside NOVA AI ("Mic paused until you come back", then "Listening").
- **What Nova did** (2026-12-08, Now 2, round 47 A).
- **Shorter approvals** (2026-12-08): "I approve deleting" is enough; only delete, terminal paste and Ctrl+C ask. The search bar Nova opened closes once she acts.
- **Create a file or folder by voice** (2026-12-09): the map's `new_file` (a named file, optionally with its first text; never over anything) and `new_folder`, both in the app and the demo. The new row is shown in the sidebar; a taken or bad name is refused. Nova's own file tools log only the kind, size and time. Not yet run on Gemini: the two eval cases are in the set, waiting for a key and a go-ahead.
