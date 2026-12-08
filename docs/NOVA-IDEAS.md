# Nova: ideas for what comes next

What Nova needs to become the assistant you reach for first, ordered by what must happen now. Each idea says what it is, what it would take, and anything to watch for. Size: **S** a day or less, **M** a few days, **L** a week or more.

## Where Nova is today (2026-12-08)

A Gemini Live voice assistant on the board, in Hebrew and English, with an echo canceller so it works on speakers. It runs almost every Helm shortcut by voice (windows by id, name or number, several at once), opens terminals and Claude Code sessions, types a request into an open Claude window and sends it, searches files and folders, and moves, copies, renames and deletes after a spoken approval ("I approve ..."). It changes its own voice, tone, captions and size, hides into the NOVA AI button, ends on "Bye Nova", and has a right-click menu. Settings > Nova is one page with Apply, the Google AI keys and today's Gemini use. "Hey Nova" is on by default, but it only listens where the trained model files are on the PC (today: only the developer's PC).

## The direction

Nova should not try to be a second coding agent. Claude Code already does the work. What nobody does yet is **run the agents by voice**: hand Claude a task, keep track of it while you do something else, hear when it is done or stuck, and get the result in two sentences. Every priority below either makes Nova trustworthy enough for that or builds that loop.

## Now: trust and foundations

Do these before any new feature. Each new feature adds tools and rules, and on today's base every one makes the problems below worse.

### 1. Nova does what she says, every time **M**

Some talks end with Nova saying she can't, or with no action at all, and the same request works a minute later. A user who has been let down twice stops asking.

Built 2026-12-08:

- **The standing eval set** (`nova_eval`, test only): 112 requests in English and Hebrew pairs over every tool family, the approval flow, chained turns and negatives that must call nothing, each with the tool and arguments it must produce, with the user's saved personality. It runs as text or as speech (WAV clips from VoiceStudio, two voices per language, streamed like the microphone; Google's transcript printed in the test output only). Run it with a real key before every installer that changes `NOVA_TOOLS`, `ACT_RULES`, `WAKE_RULE`, the persona text or the ladder; a miss is a bug with a test case.
- **The missed-action guard:** a turn that sounds like a request (or where Nova says she can't) and ends with no tool call gets one quiet nudge; the talk counts record `nudged` and `rescued`. In the eval it never fired on a question or small talk.
- **Two fixes to `ACT_RULES` the eval found:** Nova asked for approval before calling the tool, with words she made up that Helm then did not take (approval cases 56/64 to 95/96); and "open Claude in helm" sometimes went to the sidebar folder's new-window action (7 of 53 such opens to 1 of 56).
- **Numbers on Gemini 4 Live** (with the user's personality): text 209/220 before, 220/224 after (98%); with the wake rule 218/222. Gemini 3.8 Live, text: 107/112. Speech (each case in both voices): English 50/56 before, 51/56 and 51/56 after; Hebrew 32/56 before, 34/56 and 38/56 after.

Still open:

- **Hebrew by voice is the weak spot.** Google often hears short Hebrew commands as Dutch, German, Arabic or Portuguese and Nova answers in that language. A line in the rules telling her the user speaks only English or Hebrew did not help (it changes what she says, not what Google hears). The clips are synthetic Hebrew, so the next step is a few real recordings of the user (the wake recorder can make them) run through the same eval.
- "How do I open a terminal?" makes her open one (a question taken as a request).
- **Read the counts the log already has** (`nova talk counts` now with `nudged`, `rescued`; `nova turn without reply`) after the next real "she can't".

### 2. What Nova did: an activity list **S** to **M** (built 2026-12-08)

**Built (round 47 A, the user's pick):** "What Nova did" in Nova's right-click menu opens a glass panel beside Nova (under NOVA AI while she is hidden) with this talk and the last: what she heard, her reply, each tool in plain words with done, needs your approval or failed and why, and the marks "Nudged to act" and "Mic paused". Copy as plain text for a bug report, Clear asks first, a dashed "Undo later" where **Undo that** will go. Memory only. See `docs/DECISIONS.md`.

Today, when something goes wrong, neither the user nor the developer can see why: the log holds counts only, on purpose. Add a list in Nova's right-click menu for the current and last talk: what she heard (her transcript), each tool she called, and whether it worked. It lives in memory only, is never written to disk or the log, and is gone when Helm closes. This turns "it didn't work" into "she heard 'open cloud in help'", and it is the base for **Undo that**.

### 3. Room for more tools **M**

The tool catalog is about 14.7 KB of a 16 KB budget. Every idea below needs tools, so this blocks almost everything.

- Merge narrow tools into fewer tools with an `action` field (the way `helm_action` already covers the shortcuts), and shorten descriptions without losing what the eval set needs.
- Or load tool groups on demand: a small core set, plus groups (files, git, servers) that a talk switches in. Gemini fixes the tools when a session starts, so a switch reconnects fresh with the recent lines as context, the same way a mid-talk voice change does today.
- The eval set (1) decides between them: whichever keeps 100% at the smaller size.

### 4. "Hey Nova" for everyone, not only this PC **L**

The wake word is on by default, but the trained model is non-commercial and is not in the repo or the installer, so on any other PC "Hey Nova" does nothing. Options, to be checked in this order:

- **Personal wake phrase:** the user says "Hey Nova" five times in Settings and Helm matches against those recordings with openWakeWord's shared speech-embedding model. Check that the embedding model's license allows shipping it (the non-commercial part is the training data of the trained phrase model, not necessarily the shared one).
- **Train a model Helm may ship:** the same openWakeWord training on data that allows commercial use only (own recordings, permissively licensed voices, CC0 negatives).
- **A commercial engine** (for example Porcupine), with its key and terms.

Until one lands, Settings should say plainly that "Hey Nova" needs files this PC lacks, rather than a switch that looks on and does nothing.

### 5. Talk from anywhere **S**

Nova only helps while Helm is the front window or one click away. Add a global key (works while another app has the focus) that starts and ends a talk, and a hold-to-talk version (hold, speak, release; no open mic). This is the fallback wherever "Hey Nova" is not available, and the quiet option in shared rooms.

## Next: Nova runs your Claude sessions

This is the loop that makes Nova worth having. Build the pieces in this order; each is useful on its own.

1. **Tell me when it's done.** Nova speaks up when a Claude session finishes, fails or needs you: one short line, then quiet. A queue so two events never talk over each other, a "do not disturb" switch, and a quiet form (a chime and a glow of the NOVA AI button, also while Nova is hidden) for when you don't want words. The cockpit already knows these states. **M**
2. **Read the question out loud.** When Claude waits on a question, Nova reads it and the options and points at the buttons. She never answers for you: the answer stays a click or key (Helm's rule). **S**
3. **What did Claude do?** Two or three sentences on a session's last turn ("it fixed the login test, two files changed, the tests pass"), from the session transcript. The transcript goes to Google, so it runs only when asked. **M**
4. **Hand off and track.** "Ask Claude in dagi to run the tests and fix what fails, tell me when it's done." Nova opens or reuses the session, sends the task, and links it to 1 and 3. A task can wait for a busy window ("when helm is free, ask it to ..."). **M**
5. **Usage and limits.** "How much of my 5-hour limit is left?" from the cockpit's usage data. **S**
6. **Model and effort per window.** "Switch the dagi session to Opus, high effort." **S** to **M**

## Next: safety and understanding

- **Undo that.** Reverse the last move, copy, rename or delete (restore from the Recycle Bin), from the activity list (Now, 2). Makes every action safer to ask for. **M**
- **What's this error?** Nova reads the visible part of a terminal and explains the error, or offers to hand it to Claude (hand off, above). Screen text goes to Google, so only on request, only the window named or in front. **M**
- **Type to Nova.** A text box in Nova's menu for when you can't talk; the same tools and rules. It also makes every acting bug reproducible without a microphone. **S**
- **Names in Hebrew letters.** "דאגי" matches the window "dagi", for windows, projects and approvals. Spoken Hebrew is the main way the user talks to Nova, so a miss here reads as "she doesn't understand me". **M**
- **Think before acting on hard requests.** A request with several steps ("get helm ready for a release") goes from the voice model to a text model that plans; Nova says the plan in one sentence, takes one approval and runs the steps. The voice model stays fast for everything else. **L**

## Later

### Memory and routines

- **Routines.** "Start my day" opens chosen projects, resumes their last sessions and arranges the grid. Made by saying the steps once ("remember this as start my day"), kept in a local file you can edit. **M**
- **Morning greeting.** "Good morning" gets a short summary: sessions that finished or wait, projects with uncommitted changes, failed watches. Built from routines and the notification queue. **S** once those exist.
- **Remember things.** "Remember that dagi deploys from the release branch." A local memory file Nova reads at the start of a talk; you can see and delete every entry. Watch: it is sent to Google every talk, so keep it short and visible. **M**
- **Reminders and timers.** "Remind me in 20 minutes to check the build." Shown and said when due, even after the talk ended. **S**

### Terminals and dev servers

- **Tell me when the build finishes.** Watch a terminal for its prompt or an exit code and say the result ("Build passed", "3 tests failed"). **M**
- **Run a command.** "Run npm test in dagi." Shows the command and needs a spoken approval. **M**
- **Dev servers.** "Start the dev server for site", "what's on port 5173?", "kill port 3000" (kill asks first, as in Helm today). **M**

### Git and GitHub

- **What changed?** "What did I change in helm today?" from git status and the log. **S**
- **Branches and pulls.** "Which branch is dagi on?", "pull the latest in helm" (pull needs approval). **S**
- **Ship by voice.** Nova drafts the commit message, reads it back and commits after "I approve committing". Never force-pushes; pushing is its own approval. **M**
- **GitHub.** "Any new issues on helm?", "did the release build pass?" through a fixed list of read-only `gh` commands. **M**

### Files

- **Read me this file.** A short summary of a file or a diff; the content goes to Google. **S**
- **Notes and to-dos by voice.** "Add 'fix the login bug' to my todo" into a file you choose. **S**
- **Clean up.** "Find the biggest files in Downloads", then delete or move them with approval. **M**

### The world and the machine

- **Web answers.** General questions and current facts through Google Search grounding. Check the current free allowance before building. **M**
- **Why is my PC slow?** Top processes, CPU, GPU and temperature from the machine strip; power presets ask first, as in Helm today. **S**

### Privacy, cost and reach

- **Local mode.** Speech to text and the voice on the PC (Whisper and VoiceStudio), Gemini only for the thinking, or fully offline with a local model for simple commands. **L**
- **Paid key with a monthly cap.** Off by default, for users who hit the free limits (already in the Nova spec). **M**
- **Talk from the phone.** Nova through Helm's remote link: "is Claude done?" away from the desk. Takes the remote pairing that exists, plus audio over it. **L**

## Dropped

- **Shapes by mood or task.** Decoration that tells the user nothing the captions and states don't. The useful part (reacting to events) is in **Tell me when it's done**.
- **Quiet mode** as its own feature: folded into the notification queue's quiet form and hold-to-talk.
- **Multi-step plans** as its own feature: now **Think before acting on hard requests**.
- **Queue a task** as its own feature: now part of **Hand off and track**.

## Done

- **Wake word listener** (2026-12-07): "Wake on Hey Nova", on by default, listens only with the model files and a key, never during a talk or dictation. Getting it to other PCs is open (Now, 4).
- **Usage meter** (2026-12-07): what Helm used of today's free Gemini use, in Settings > Nova (Google has no API for what is left), and Nova says it when asked.
- **Samples without the wait** (2026-12-07): Settings > Nova keeps every sample that played whole and fetches the picked voice's sample ahead, so Play sounds at once (round 44 A).
- **Voice and style changes mid-talk** (2026-12-07): apply at once through a fresh reconnect that keeps the recent lines.
- **Bye Nova** (2026-12-08): ends the talk and closes the microphone; a request said before it still runs.
- **Typing into an open Claude window and opening a terminal in a project** (2026-12-08).
- **Settings > Nova on one page with Apply** (2026-12-08, round 44 A).
