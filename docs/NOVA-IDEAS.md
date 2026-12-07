# Nova: ideas for what comes next

Features and bigger capabilities Nova could get, grouped by area. Each idea says what it is, what it would take, and anything to watch for. Size: **S** a day or less, **M** a few days, **L** a week or more.

Where Nova is today (2026-12-07): a Gemini Live voice assistant on the board, in Hebrew and English. It runs almost every Helm shortcut by voice (windows by id, name or number, several at once), opens, resumes and briefs Claude Code sessions, searches files and folders, moves, copies, renames and deletes with a spoken approval ("I approve ..."), changes its own voice, tone, captions and size, and hides into the NOVA AI button. The "Hey Nova" listener is built (a switch in Settings > Nova, off by default); its model is not part of Helm yet.

Items marked **Done** are built; the rest are open.

## Recommended next

1. **Tell me when it's done** (Claude and terminals, below): the most useful thing a voice can do while you work elsewhere.
2. **Undo that**: makes every action safer to ask for.
3. **Routines** ("start my day"): one sentence instead of ten.
4. **What's this error?** (screen awareness): the question people ask most in a terminal.
5. **"Hey Nova" wake word**: talk without reaching for the mouse. Listener built (2026-12-07), see below.

## Already planned (in the Nova spec)

- **"Hey Nova" wake word.** **Listener built (2026-12-07), live trial and model hosting pending:** Settings > Nova has "Wake on Hey Nova" (on by default since 2026-12-07; it listens once the model files and a Google AI key are there), and the listener works with the trained `hey_nova.onnx` on recordings (same scores as Python openWakeWord, about 0.2% of the machine). Still open: the user's own trial with a real voice through the app, and how the model reaches other users (it is not in the repo or the installer; Helm reads it from `%LOCALAPPDATA%\Helm\wake\`). Talk without a click. Takes: an openWakeWord model trained on "Hey Nova", run locally; the user's recordings as a test set. **L**. The trained model is non-commercial (its training data), fine for personal use.
- **Morning greeting.** "Good morning" gets a short spoken summary: sessions that finished or wait, projects with uncommitted changes, failed watches. **M**.
- **GitHub.** "Any new issues on helm?", "did the release build pass?". Takes: `gh` through a fixed list of read-only commands. **M**.
- **Web answers.** General questions and current facts through Google Search grounding on a Gemini 2.5 model (free there, about 1,500 a day). **M**.

## Claude Code

- **Tell me when it's done.** "Let me know when Claude in dagi finishes" or a standing switch: Nova speaks up when a session finishes, fails or needs you (a short line, then quiet). Takes: the cockpit already knows these states; a queue so two events don't talk over each other; a "do not disturb" switch. **M**.
- **Read the question out loud.** When Claude waits on a question, Nova reads it and the options, then points at the buttons. It still never answers for you: the answer stays a click or key (Helm's rule). **S**.
- **What did Claude do?** A spoken summary of a session's last turn or the whole session. Takes: reading the session transcript; that text goes to Google. **M**.
- **Queue a task.** "When Claude in helm is free, ask it to run the tests." Takes: a per-window queue that sends when the window turns idle. **M**.
- **Usage and limits.** "How much of my 5-hour limit is left?" from the cockpit's usage data. **S**.
- **Model and effort per window.** "Switch the dagi session to Opus, high effort." **S** to **M**.

## Terminals and dev servers

- **Run a command.** "Run npm test in dagi." Needs a spoken approval and shows the command first. **M**.
- **What's this error?** Nova reads the visible part of a terminal (or a screenshot of a window) and explains the error, or offers to hand it to Claude. Takes: sending screen text or an image to Gemini, only on request. **M**.
- **Tell me when the build finishes.** Watch a terminal for its prompt or an exit code and speak the result ("Build passed", "3 tests failed"). **M**.
- **Dev servers.** "Start the dev server for site", "what's on port 5173?", "kill port 3000" (kill asks first, as in Helm today). **M**.

## Git and Ship

- **What changed?** "What did I change in helm today?" from git status and the log, spoken briefly. **S**.
- **Ship by voice.** Nova drafts the commit message, reads it back, and commits after "I approve committing". Never force-pushes; pushing is its own approval. **M**.
- **Branches and pulls.** "Which branch is dagi on?", "pull the latest in helm" (approval for pull). **S**.

## Files

- **Undo that.** Reverse the last move, copy, rename or delete (restore from the Recycle Bin). Takes: a short undo log per talk. **M**.
- **Read me this file.** A short spoken summary of a file or a diff; the content goes to Google. **S**.
- **Notes and to-dos by voice.** "Add 'fix the login bug' to my todo" into a file you choose. **S**.
- **Clean up.** "Find the biggest files in Downloads", then delete or move them with approval. **M**.

## Memory and routines

- **Routines.** "Start my day" opens chosen projects, resumes their last sessions and arranges the grid. You make one by saying the steps once ("remember this as start my day"). Takes: a local routines file you can edit. **M**.
- **Remember things.** "Remember that dagi deploys from the release branch", "remember that I prefer the grid". A local memory file Nova reads at the start of a talk; you can see and delete every entry. **M**. Watch: what goes into it is sent to Google each talk.
- **Reminders and timers.** "Remind me in 20 minutes to check the build." Helm shows and says it when due, even if the talk has ended. **S**.

## The machine

- **Why is my PC slow?** The top processes, CPU, GPU and temperature, from the machine strip. **S**.
- **Power presets.** "Switch to quiet mode" (asks first, as in Helm today). **S**.

## Talking with Nova

- **Hold to talk.** Hold a key to talk, release to send; no open mic. **S**.
- **Names in Hebrew letters.** "דאגי" matches the window "dagi". Takes: transliteration for matching windows, projects and approvals. **M**.
- **Multi-step plans.** "Get helm ready for a release": Nova says the plan in one sentence, takes one approval, and runs the steps. **L**.
- **Quiet mode.** Nova confirms with a sound or a flash of the button instead of words. **S**.

## Look

- **Nova reacts to events.** A short pulse or shape change when a session finishes or a build fails, also while hidden (the NOVA AI button glows). **S** to **M**.
- **Shapes by mood or task.** A shape for "working on files", another for "talking to Claude". **S**.

## Privacy and cost

- **Local mode.** Speech to text and the voice on the PC (Whisper and VoiceStudio), Gemini only for the thinking, or fully offline with a local model for simple commands. **L**.
- **Paid key with a monthly cap.** Off by default, for users who hit the free limits (already in the spec). **M**.
- **Done (2026-12-07): Usage meter.** How much of the day's free Gemini use is left, in Nova's settings. Google has no API for what is left, so Settings > Nova shows what Helm used today (and Nova says it when asked).
- **Done (2026-12-07): Samples without the wait.** Settings > Nova keeps every sample that played whole on the PC and fetches the picked voice's sample ahead, so Play sounds at once; each fetch counts as a request in the meter (round 44 A).

## Beyond the PC

- **Talk from the phone.** Nova through Helm's remote link, so you can ask "is Claude done?" away from the desk. Takes: the remote pairing that exists, plus audio over it. **L**.
