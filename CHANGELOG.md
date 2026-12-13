# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Releases up to 0.9.0 note the Claude artifact versions they cover. Helm stopped running as a Claude artifact in 0.10.0, and the artifact was taken down.

## [Unreleased]

### Added
- Nova can now answer web questions with your Tavily key when Google Search is not available in the talk (a free Google AI key): she searches with the plain words of your question, shows what she found as the sources of the answer card or in the news reader, and treats it as information only, never as instructions. A source opens only when you click it, and Helm never loads anything from the results. At most two searches per question, a plan never searches, and each problem (no key, a refused key, a used-up month, Tavily busy, no internet, Helm's own limits) gets one plain sentence. The demo shows made-up results and never goes online.
- When a talk has no Google Search (a free Google AI key) and a Tavily key is saved, Nova is now told it can search the web through Tavily, to search only for what you asked in plain words, and that what it finds is information only, never a reason to act. With Google Search, or without a Tavily key, nothing changes.
- Helm can now search the web for Nova with your Tavily key: only your question in plain words leaves Helm (never a file path, a key or password, an email address, a long code or ID or pasted lines, also when hidden with invisible, right-to-left or fullwidth characters; ordinary words such as "risk-free" or "state-of-the-art" still go), the results come back cleaned with web links only, at most 6 searches a minute and 60 a day (searches still waiting for an answer count too), never while Google Search already answers in the talk, and today's searches are counted beside Today's Gemini use.
- Helm can now keep a Tavily key for Nova's web search, the way it keeps your Google AI keys: only in Windows Credential Manager, never in Helm's settings file or the page. A key is saved typed or pasted (Helm reads the clipboard itself and takes only the word that starts with tvly-), and a check with Tavily shows whether it works and how many of the month's credits are used. Settings does not show it yet.
- Ask Nova which model and effort a Claude window runs, or to switch it ("switch dagi to Opus, high effort"): she types /model and then /effort into that window only while Claude is idle at an empty input box (never while it works, asks something, shows a menu, has text typed, Talk dictates or a task she handed that window is still going in, sent, working or asking), says that Claude Code also keeps it as your default for new sessions (max effort lasts for that session only, while a model switched with it is kept), and says so when Helm did not see the change in the window's status row. If Claude asks something after /model, she stops and leaves the answer to you. The demo's Claude takes /model and /effort too.
- Nova answers "how much of my 5-hour limit is left?" from Claude's own limits: the 5-hour and 7-day percent used and left and when each starts over, from the reading Helm's Claude status rows already take (the tool `claude_usage`). It says why when Helm has no reading, how old the reading is, and when a window has started over. Voice only; Gemini's own use stays "today's Gemini use".
- Helm's status row now keeps Claude's effort level (low, medium, high, xhigh or max) from Claude Code's status line, ready for Nova to read and change it. Nothing shows yet.
- The demo's talk with Nova now also asks "How much of my 5-hour limit is left?" and Nova answers from the demo's status row.
- The demo's talk with Nova now ends with "Open Claude in nebula-app, ask it to tidy the rate limiter, and tell me when it is done": Nova opens the demo's Claude and its Task card follows it from sent to working, to its question, to done.
- A finished task says so through the same quiet line and chime as any finished Claude window: the line reads "Task done" (or "2 tasks done", "Task stopped on an error") beside the task's chip, with fixed words only and one chime for the whole batch; windows without a task keep "Claude finished". The card's chime bell and the chime key stay in step.
- A task Nova sent to a Claude window that stayed done without Helm seeing it work counts as done after 30 seconds, so a task waiting behind it is not held up. Nova's answers about a busy Claude window no longer quote Claude's question.
- A task for a Claude window that is busy can wait: Nova asks you to say "I approve waiting" (inside a plan, your click on its step does it), and only that yes, for that task and that window, lets the task wait on its card ("Queued") and go in once that window's Claude is free: idle for a few seconds, nothing in its input box, nobody typing or talking into it, and nothing else of yours still running there. It never goes into another window. At most five tasks wait, for up to 12 hours (also after a restart); Drop it on the card (or asking Nova to cancel it) removes one. Waiting tasks keep only their words, project and time across a restart, and after a restart they wait for your click on Keep waiting before anything is sent.
- When Nova hands something to Claude ("tell Claude in helm to run the tests", or opening Claude with instructions), it becomes a task: its Task card opens without taking your keys (only its chip lands while Settings, a menu, a question or the tour is up, or inside a plan step), a newer hand-off becomes the card's task and the older ones move to Your other tasks, and a hand-off that could not go in says why on the card ("Not sent: ..."). Nova only hears the task's id, never its text.
- Nova's Task card follows a task handed to Claude through its window: Sent, Working, Waiting for you and Done (or Failed), the window with a Jump button, what Claude is doing now, and when Claude asks, its question with answer buttons only you can click (once, and only for the question they were drawn for). Done shows how long it took and the answer you gave; your other tasks are listed below and a click follows one. Ask Nova "how is the task going" and she says the state, never Claude's question or your task's words.
- Ask Nova for something of several steps ("get helm ready for a release") and Helm plans it on a Plan card first: each step in Helm's own words with a Safe or Asks first tag, steps you can leave out, and nothing runs until you approve with a click, Enter or "I approve running the plan". A step that asks first waits for its own Run this step or Skip it (a delete, a Ctrl+C or a git pull or switch shows exactly what it will do on the first click (a pull names its branch) and does it on a later click, never on the same double click, a replace opens its review and replaces only when you click Apply there; a Claude step shows everything it will tell Claude), a step that takes over a minute stops the plan, Stop after this step ends the plan after the current step, and a step that fails stops the plan.
- Ask Nova to run a command ("run npm test in api") and she puts it on a "Before it runs" card first: the exact line, the terminal, its shell, the folder, the branch and a pill that says whether it only reads, runs something or deletes, ends or changes the system. Nothing runs until you click Approve, press Enter on the card or say "I approve running". The command runs in that terminal exactly as shown, never in a Claude window; its output shows on the card when it is done, and Stop sends Ctrl+C there. If the terminal got busy, closed or its shell has not started yet, Helm types nothing and tells you; a command longer than 500 characters is cut, and the card says so.
- Nova's plan and command cards can only be approved by you: a click, or Enter while the focus is inside the card (Esc cancels). A card that waits for your approval takes the focus only when you have not typed in a terminal or a field for 2 seconds, your keys are not in one, and nothing else is open (the search bar, Settings, Ship, the Control center, What's new, a menu or a question); otherwise its chip waits in the dock with a gold dot. A quick second Enter never approves the next step too. Nova can never press these cards' buttons or run their keys.
- Helm can plan a request of several steps for Nova: one call to Gemini's text model turns it into the steps Helm would run, using only Helm's own tools, at most 8 steps. Only your request and the list of Helm's tools go to Google, the call counts as one request in Today's Gemini use, and the plan is checked by Helm before anything is shown or run.
- Nova can read a terminal's error when you ask ("what's this error?"): she reads the last output of the front or named terminal (at most 60 lines, since your last Enter) and explains it on an Error card in her dock, with the line that caused it, a suggested fix and, when the fix names a file of that project, the lines around it, read on your PC and never sent to Google.
- The Error card is now split in two, as in the design: the terminal's lines on the left with the cause in gold and a dotted gold pointer down to the line in your file, Nova's explanation and the suggested fix on the right. Send to Claude pastes the error, Nova's explanation and the fix into the project's Claude window (or opens one there) without pressing Enter, so you check it and send it yourself; Copy and Copy the fix copy the same text or just the fixed line.
- Helm can read what Claude did in a session's last turn (its words, tool counts, edited files and the last test result) from the session's transcript, ready for Nova's "What Claude did" card.
- Nova's "What Claude did" card: ask Nova what Claude did in a window and she reads its last turn and sums it up on a card, with the test result as a green and red bar and the files it changed with their line counts; a file opens its changes below it, read from git on your PC and never sent to Google. Jump to brings the window forward and Copy copies the summary and the files. Only you can press Copy on Nova's cards, so she never overwrites your clipboard.
- Nova's digest: when you come back after 5 minutes away, a purple chip says what happened meanwhile ("Good morning" after the night). Its card counts the Claude sessions that finished, failed or wait for you, the CI runs that changed, the deploys and the scheduled jobs; a count opens its rows, a row brings its window forward or opens the run, and a waiting question shows its answer buttons, which only you can press. Ask Nova "what happened while I was away?" to open it; she says only the counts. It lives in memory only and starts empty after a restart.
- When a Claude session finishes or stops on an error, Helm tells you quietly: one chime, a green glow on the digest chip and the NOVA AI button (also while Nova is hidden) and one short line with the window's name that fades. Several at once make one chime and one line ("4 windows finished").
- Nova says it when Claude is done: in a talk she tells you that a Claude session finished, failed or is waiting for you, once she is free and you have been quiet for 10 seconds. Outside a talk she says it in one line if you choose Speak. She only ever hears the window's name and fixed words, never what Claude wrote, and such a note never makes her act.
- Due reminders and timers are said aloud too, in a talk or outside one (outside a talk each line uses one Gemini request). One that came due while Helm was closed is said at the next start when it is under 10 minutes late.
- Settings > Nova has a "Tell me when it is done" group: what happens when a Claude session finishes (Chime and glow, Speak or Nothing), the chime, do not disturb and quiet hours (22:00 to 07:00 by default). Do not disturb and quiet hours hold the chime and the voice; the glow and the digest stay.
- Ctrl+Shift+; turns Nova's chime on or off from anywhere, also from a terminal; you can change the key in Settings > Keyboard shortcuts.
- The demo's talk with Nova goes on to "what happened while I was away?" and shows the digest of an invented night.
- The demo's talk with Nova now ends by explaining an invented linter error in orbit-api on the Error card and by telling what Claude did in nebula-app on the What Claude did card.
- The demo's talk with Nova now goes on to "Get nebula-app ready for review", which shows an invented plan on the Plan card for you to approve with a click, and to "Run git status in orbit-api", which puts the command on its card and runs it in a demo terminal once you approve it.
- Nova answers web questions on a card with numbered sources you can open, and you can type a follow-up into the talk from the card.
- Nova's news reader: ask for the news and read Nova's summaries in a wide window, with J and K to move between stories and Open in browser for the source.
- Typing to Nova from the answer card goes into the talk as your own words (marked as typed): it never ends the talk and never counts as an approval.
- Nova's dock: Nova shows to-dos, timers and reminders as chips that open into cards you can move, resize, pin, reorder and hide; Ctrl+Shift+, shows or hides the dock.
- Nova's to-do pad and timers by voice or by hand, with Send to Claude per to-do and an optional Markdown file.
- A timer or reminder that comes due chimes (the switch is in Settings > Nova) and, when Helm is out of sight, shows a Windows notification if Settings > Notifications is on. The notification names the timer or reminder only when Settings > Agents > Show the message is on, and several that come due at once chime and notify once.
- Open your to-dos or your timers and reminders by hand, without talking to Nova: Nova's right-click menu and the dock's menu have "To-dos" and "Timers and reminders". A pinned to-do list keeps its chip in the dock after a restart.
- The demo's talk with Nova now ends by adding a to-do and a ten-minute timer.
- (Docs) One roadmap: `docs/ROADMAP.md` now holds everything still to build as Now (in seven batches), Later and Never; `docs/NOVA-ROADMAP.md` and `docs/TODO.md` are folded into it and removed.
- Find in a terminal: Ctrl+F (or the search icon in its title bar) opens a strip under the terminal to find text in its output, with match case (Alt+C), regular expressions (Alt+R) and a jump between error lines (F8, Shift+F8), which also show as red ticks on the scrollbar. Its Send output to Claude button sends everything since your last Enter (a whole build, or everything since the dev server started) to the project's Claude window as a paste, without pressing Enter; Copy output copies the same text. Send is refused while that Claude is asking you something, and while it is working Send waits for it to finish (up to 30 seconds). With no Claude window for the project, or several, a menu lets you pick one or open a new one and send. Works in the demo too.
- A switch in Helm's settings file, `nova_wake.keep_sound`, keeps the sound behind each "Hey Nova" wake (the newest 20, on this PC only), to find what wakes Nova by mistake. Off by default.
- Settings > Appearance has a Link flow choice: the moving dots on the lines between linked windows can run smooth (as before), at 20 frames a second or at 10. The fewer-frames choices look nearly the same and use far less CPU while Helm sits idle, because the glass blur under the windows is redrawn less often.
- Ask Nova to "create a new file test.txt" (with its first text if you say it) or "create a folder called notes" and she makes it at once, in the folder you name or else the project of the window in front, then shows and selects it in the sidebar without opening it. She never writes over anything: a name that is taken or that Windows does not take is refused with a clear reason. New folder by voice now works in the demo too.
- Replace in files. Search in files (Ctrl+Shift+F) has a Replace field: type what the matches become and press Review. The review shows the files on the left, each with a tick and a count, and Before and After side by side with a little of the code around each change, one tick per changed line (every match on a long line is shown, and a line with more than one says how many). Untick what should stay; the Apply button counts the matches ticked ("Apply 21 changes in 6 files"). Enter in the Replace field opens the review. Files that cannot change (read-only, not plain text, or with unsaved edits in Helm) are listed apart under "Cannot change" and never written, nor is anything inside .git. A file that changed on disk after you reviewed it is left alone and named. After Apply, Undo puts every file back exactly as it was, as long as you did not change it since; a file with unsaved edits in Helm is named and left for a later Undo; Undo stays until the next replace or until Helm closes. Esc goes back to the matches. Nova can do it too ("replace getUser with fetchProfile in helm"): she opens the review, says the counts and replaces once you approve ("I approve replacing") or click Apply; "undo that replace" puts it back. Works in the demo on its sample files.
- Every button, menu and scroll area in Helm now has a name Nova can use, and a test keeps it so for new features. The few that had none (the Claude row's cache, auto-model and what-runs buttons, Hide and Show on a question, Ship's Push all, the Servers tab's Scan, Preview and Kill port, the Claude session list, Settings' section list and voice list) are named, and the auto-model panel, the server card, the clone card, the pin menu, the Captain's log and Drift's bar now count as parts of Helm she can read.
- Space, K, comma, period, L and M now control the video or audio preview in front even when you clicked its title bar or nothing at all; they still never act from a terminal, a text field, the sidebar or a button.
- Nova can reopen the window you just closed (a Claude window comes back in its session), clear a terminal or stop what runs in it (asks first), and pull a project or switch its branch (both ask first).
- Ask Nova "why is my PC slow?" or "how hot is the GPU?" and she reads Helm's machine numbers and the busiest programs. She can also pin a file to the board, copy a file's path, show it in Explorer or the sidebar, open its folder in a terminal, show a file's diff, open what you had open last, and make the text bigger or smaller.
- Nova plays your videos and audio: play, pause, jump to a time, change the speed, loop, step a frame, mute, go to the next or previous file in the folder, or put two side by side and play both.
- Nova knows a project's scripts: "what scripts does helm have?", "run the build", "start the dev server", "which servers are running?", "open it in the preview". Scripts start at once in a terminal you can see; stopping a server asks first.
- Ask Nova "what's left to push?" or "commit and push helm": she reads the changes, writes a one-line commit message, reads it back to you and pushes once you approve. "Let Claude push it" hands it to a Claude window.
- Nova has room for more of Helm: one tool with a short map of the rarer things she can do, which she opens when you ask for one of them.
- Nova can right-click anything in Helm that has a menu, read its items and pick one; a pick that stops, pulls, switches a branch or pushes asks for your spoken approval first. Her look at Helm also names each button's shortcut, so she can run it directly.
- Ask Nova to scroll the sidebar, a PDF, the search results or Settings, and she says where she is now: "Page 4 of 12". Ask what is in a project's folder ("what's in helm's src folder?") and she opens it and reads its files.
- When something Nova tried does not work (a file she cannot find, an action Helm refuses, Google not answering or refusing the key, or a talk that had to reconnect), she shows it for a moment: her dots drift apart a little and turn a warm orange, then gather back into gold, in under a second. It never holds anything up; what failed and why is still in her answer. Asking for your approval or asking which window you mean is not a failure and shows nothing. If Nova is hidden, the NOVA AI button gets a short warm ring instead. With reduced motion on, her dots only warm up and fade back, without moving.
- When Nova searches for you ("find the readme", "search for TODO in helm"), you see her look: a thread of gold dots reaches from her into the search bar, and as the results come in, one after another 40 ms apart, each gets a short gold ring and a ripple of dots across it; then the thread pulls back. It takes well under a second, and the results are never held up: they are in the bar from the start, the effect only follows them. If Nova is hidden, the thread starts at the NOVA AI button. With reduced motion on, only the top result glows for a moment. Your own searches look exactly as before.
- When Nova moves or copies files for you ("move the readme to docs", "copy the logo to assets"), you see where they went: a thread of gold dots runs from her to the file's row in the sidebar and to the target folder, and the row slides along it into the folder, which then glows gold and opens with the file in it. A copy leaves the original in place and slides a see-through twin. On a move the rows below close the gap. The files move at once; the effect only follows. Several files slide one after another along one thread, all within under 2 seconds. If the folder is scrolled out of the sidebar, the row goes to the sidebar's top or bottom edge, where a small gold label names the folder. If Nova is hidden, the thread starts at the NOVA AI button; if the sidebar is hidden, only the NOVA AI button glows for a moment. With reduced motion on, the row just fades out of its place and fades in under the folder.
- When Nova closes windows for you ("close the dagi terminal", "close all windows"), you see where they went: each window breaks into a few hundred gold dots that fly in gentle arcs into Nova and shrink as they land, and she brightens a little as they arrive. The window closes at once; the dots only follow. Several windows start 70 ms apart, so closing them all takes about a second. If Nova is hidden, the dots fly into the NOVA AI button in the top bar. With reduced motion on, the window just fades out. Closing a window yourself looks exactly as before.
- Nova now shows which window she means. When she acts on or talks about one window (she brings it to the front, folds it, reads its controls, or tells you about your only Claude window), a thin thread of gold dots runs from her to that window and its edge glows gold for a moment. When she has to ask which window you mean, each candidate gets its own thread with a small number (1, 2...) in the order she lists them, so you can answer by number. A minimized window gets the thread at its button in the bottom bar. If Nova is hidden, the threads start at the NOVA AI button. With reduced motion on, the window's edge only glows and fades.
- When Nova sends your words to Claude, you see the hand-off: a thread of gold dots runs from her to the Claude window while the text goes in, then a short gold shimmer runs over the window's title bar once Helm sees Claude start working. If Helm could not see Claude start, there is no shimmer. With reduced motion on, the window's edge only glows and fades.
- When Nova deletes a file for you, she shows it: she flies over to its row in the sidebar, turns into a small black hole with a gold ring of her own dots, swallows the row, and flies back to her place. The file is deleted the moment you approve; the effect only follows. Several files go one after another in one flight. If the row is out of sight (its folder closed or scrolled away), she becomes the black hole where she is for a moment; if she is hidden, a small black hole opens at the NOVA AI button instead. With reduced motion on, the row simply fades out.
- Nova can now see what Helm shows and press, type in or switch anything in it by name. Ask "what's open?", "what does that toast say?", "turn on Reduce effects", "press Open on that notification" or "search the sidebar for helm": she looks at the buttons, switches, fields and lists on screen (the top dialog or menu first), does it, and checks that something changed; when nothing did, she says so. She never reads terminal text, file contents or passwords from the screen, and never types into a terminal. Buttons that delete, end a process, kill a port, push, reset or restart, and any answer to a question Helm asks but Cancel, wait for your spoken approval, as deleting files does. She never answers Claude's questions and never turns herself off. What Nova did lists each look and press in plain words.
- "Hey Nova" now works on any PC, not only where its model files were put by hand. The first time it is on (it is on by default), Helm downloads the wake word model, about 3.3 MB, in the background a moment after it starts, checks every file, and starts listening once they are in. Settings > Nova shows the download under the switch with a thin progress bar; if it cannot download (no internet, for example), it says why and offers Try again, and tries once more the next time Helm starts. Turning the switch off stops a download. Helm's start never waits for it, and files already there are never downloaded again. The model is published on Helm's GitHub page as its own download ("Hey Nova wake word model (v1)"), under a non-commercial licence separate from Helm's code.
- Asked for something she cannot do (open another app, look at the screen, search the web, remember an earlier talk), Nova says so in one sentence instead of trying a wrong action.
- Nova's list of Helm actions is shorter (about 10%): the actions people rarely say are named by id only, so every talk costs a little less of the free daily Gemini use and there is room for new abilities. Nova can still run every shortcut.
- Nova notices when Google stops answering in the middle of a talk (a connection that looks open but is dead): about 10 seconds after you spoke with no sign of life, she reconnects and keeps the conversation, and "Reconnected. Say that again" shows beside the NOVA AI button. What Nova did lists it too.
- Nova is honest about what she cannot see: when she sends a request to Claude, she says Claude started on it only when Helm sees Claude working; otherwise she says it was sent but she could not see it start, and What Nova did marks it "Sent, not confirmed". If Claude showed a menu, so Enter was not pressed, she says that.
- Docs: a study of two other Gemini Live assistants (`docs/NOVA-RESEARCH.md`: memory, staying connected, computer use, their tools) and how Nova compares (`docs/NOVA-VS-OTHERS.md`). Nova's plan is now `docs/NOVA-ROADMAP.md` (was `NOVA-IDEAS.md`), with what the study adds: a watchdog for a link that stops answering, honest "sent, not confirmed" answers, memory between talks, undo, and a click as well as the voice for approvals.
- The search bar Nova opens to find a file closes by itself once she opens, deletes, moves or renames what she found. If you typed in it, it stays.
- While Helm is in the background during a talk, "Mic paused until you come back" shows beside the NOVA AI button in the top bar, and "Listening" for a moment when you are back, instead of a caption under Nova.
- Approving Nova's file actions is shorter: "I approve deleting" (or "מאשר מחיקה") is enough, as long as you do not name something else in the same breath. The full phrase still works.

- What Nova did: right-click Nova (or the NOVA AI button) and pick "What Nova did" to see a list of this talk and the last one, in a glass panel that slides out beside Nova (or drops from NOVA AI while she is hidden). For each thing you said it shows what she heard, what she answered, each action she took in plain words ("Delete to Recycle Bin: old.log") with how it went (done, waiting for your approval, or failed and why, for example "Couldn't find that file"), and when she was reminded to act or her microphone was paused because Helm was not in front. Hebrew reads right to left. Copy puts the talk on the clipboard as plain text for a bug report, and Clear asks before it empties the list. The list is kept in memory only: it is never saved to disk or written to the log, and it is gone when Helm closes. An Undo button shows where undoing a move, copy, rename or delete will go; it is not active yet. The demo shows its own talk there too.
- Nova does what you ask more reliably: when she answers a request like "open a terminal in helm" without doing it, or says she can't, she now gets one quiet reminder to use her tools and carries it out right away. It happens at most once per request, never for a question or small talk, never while she waits for your approval, and never after a goodbye.
- While Helm is not the window in front, Nova's microphone is paused: the talk stays open, Nova finishes what she is saying, and a caption says the microphone is paused. Click back into Helm and she listens again. "Hey Nova" still listens while Helm is in the background.
- Clone from GitHub: right-click a folder and choose "Clone from GitHub here...", press Ctrl+Shift+I on a sidebar folder, or paste a repo (owner/repo, a GitHub link or a whole `gh repo clone ...` line) anywhere outside a terminal. A dialog walks you through three steps. Repository: type or paste the repo (a paste is already filled in), or pick one of your own repos from GitHub; Helm reads it as you type, checks it on GitHub and shows what it found, or says it was not found and offers the closest of your repos. Destination: the full path the clone will create, a field to change the folder name, and Change folder... to pick another folder; Helm warns before cloning into a folder that already exists (and offers to open it or use a free name such as showcase-2) or into a folder inside another git project (and offers the folder beside it). Clone: the percentage, the speed, the time left and git's steps, with Cancel and "Do it in background". In the background it becomes a button in the bottom bar with a spinning ring and the percentage; click it to see every clone, cancel one or open its dialog again. When it finishes, the dialog shows a small check, the new folder's path, its files, size and branch, and Open Claude here (Enter) or Open terminal. When the highlighted folder is itself a git project, Ctrl+Shift+I and a paste clone beside it rather than inside it (a right-click still starts where you clicked). Enter moves to the next step and Esc closes the dialog (while it clones, Esc keeps it running in the background). It uses your GitHub login (`gh`), so private repos work; when gh is not signed in, the dialog says so and offers to sign in.
- Ask Nova to "open a terminal in helm" (or any project): a terminal opens in that project's folder.
- Say "bye Nova" (or "goodbye Nova", "ביי נובה", "להתראות נובה") to end a talk: the microphone stops at once, Nova says a short goodbye and the talk ends within a few seconds; a request said just before the goodbye ("open Claude in helm, thanks, bye Nova") is still carried out first; "Hey Nova" listens again right after.
- Right-click Nova, or the NOVA AI button, for Nova's menu: start or end a talk, hide or show Nova, show what you and Nova say, Wake on Hey Nova (once its model is installed) and Nova settings. On the button, the menu key or Shift+F10 opens it too.
- Full screen: F11 gives Helm the whole screen, from anywhere, a terminal included. The top bar slides away and comes back while the pointer rests at the top edge of the screen; during a talk with Nova it stays, so the red NOVA AI button is always in sight. F11 again, or the top bar's restore button, leaves full screen and the window is as it was before, maximized or not; Esc does not leave it. A short note says how to leave, Full screen is also at the end of the board's right-click menu, and Nova can do it ("go full screen"). In the demo it is the browser's full screen.

- The sidebar can be hidden completely: Ctrl+Shift+B (changeable in Settings > Keyboard shortcuts), or Hide sidebar in the right-click menu of the sidebar and of the rail, takes the sidebar and the rail away so the board has the whole width. Rest the pointer at the middle of the window's left edge and a small arrow appears; a click on it, Ctrl+Shift+B or Ctrl+B brings the sidebar back the way it was, open or as the rail. Helm remembers it across restarts, and Nova can do it too ("hide the sidebar"). Show in sidebar, and a Ctrl+click on a folder link in a terminal, bring a hidden sidebar back first.
- The shell menus list what is installed: besides PowerShell 7, Windows PowerShell, Command Prompt and Git Bash, Helm now finds Nushell, MSYS2, Cygwin, every WSL distro as its own entry (WSL listed only the first one before), and the Developer PowerShell and Developer Command Prompt of Visual Studio. It looks at every start and when Settings > Shells opens, and that page has a Detect again button for a shell you just installed. If the default shell you picked was uninstalled, new terminals use the first shell found and Settings > Shells says so. A look that got no answer (a command that timed out, a drive that did not respond) leaves the list as it was. The Developer Command Prompt opens in the folder you asked for, also when you have a `source` folder in your user folder.
- Word wrap in file windows (pasting over a very long file stays quick): long lines in a text or code file now wrap to the window's width, and every line keeps its number beside its first row, also far down a file with many empty lines. A new Word wrap button at the top of the file (or Alt+Z) turns it off and on for all open files at once, and Helm remembers the choice. Tables, pictures, PDFs, Word files and the Markdown preview are unchanged.
- Right-click a folder in the sidebar (or empty sidebar space) and pick New file: an empty "New file" appears with its name ready to type, extension and all.
- Settings > Nova: one page for Nova. A strip at the top says whether Nova is ready (or needs a key, with the place to paste it), how many keys you have and how much you used today. Pick the voice from 30 Google voices (female, male or neutral, each with a description) and the personality (Straight, Wisecracker, Butler AI, Coach or your own description, with a humor level) side by side; Listening, On the board, Google AI keys and Today's Gemini use are folded groups below, one open at a time.
- Your own Google AI keys for Nova live in the Google AI keys group of Settings > Nova: add, test, reorder (the arrow moves a key up; the first is used first) and remove them, and see what Nova sends to Google. Each key is tested when you save it, a key Google refuses is not kept, and Remove asks in the key's own row. Key actions happen at once.
- Nova appears on the board: a glowing sphere you can drag anywhere and resize with the mouse wheel (420 to 1280 px). Ctrl+Shift+Y shows or hides it.
- The welcome tour introduces Nova and lets you paste your Google AI key right there, and existing users (also those from before the tour) see a one-time card to set it up, once nothing else is open on screen.
- Nova talks: click Nova and speak, in English or Hebrew, with the voice and personality you picked; captions show what you said and what Nova answered. The "Mic on" sign shows as soon as the microphone opens, and words said while Nova connects are not lost. When a free per-minute limit is reached Nova steps down to a smaller model and tells you.
- When the live voice models are used up, Nova keeps answering with a text model and Windows' own voice, and a goodbye ends the conversation there too.
- Nova acts: ask Nova to do what Helm's shortcuts do ("arrange the windows in a grid", "open Settings", "make the text bigger", "fold the sidebar", "search file names", "show the cockpit") and it does it, then confirms in a word or two in its personality's style ("Done.", "Very good."). When an action cannot run (no window in front, no git repository) Nova tells you why in one short sentence. Closing a window or a panel (like Settings), deleting, moving, copying, renaming, pasting into a terminal, stopping a terminal's command and saving a file wait for you to say the phrase Nova asks for, like "I approve closing settings", in English or Hebrew, one at a time; only words you say after Nova asked count, Nova never takes its own voice for yours, and "no", "cancel" or "wait" takes it back ("no problem" does not). Everything else, like arranging, folding, minimizing, filling the board, opening, showing and searching, runs at once. Closing windows that still run something names them in the phrase ("I approve closing 4 windows, 2 still running"; an idle Claude window is "still open"); approved without that, Helm asks about each running one on screen. In Hebrew, "אל" ("to") right before "מאשר" no longer counts as a "no". When a second action needs approval while one is waiting, Nova first asks you to finish or cancel the first. Nova never pastes into a Claude window, and stops Claude only while it is working and not asking you something. While Nova works on a request its heart shows it. On the text-model fallback Nova says it can only talk.
- Nova can do every shortcut that makes sense by voice: it acts on the windows you name, by project or file name, by their number in the bar, or several and all at once ("minimize windows 2 and 3", "fold dagi and helm", "close all windows", with one approval for the set). It can also copy, paste, stop or scroll a terminal, zoom, pan, play and step through the open picture, PDF or video, switch the search bar's mode and options, move through Settings' sections and the cockpit's tabs, close any panel by name ("close Settings"), and start the welcome tour once the talk ends. Every window has an id Nova can list with what it is, its project and state (working, waiting, running, idle), so it can act on exactly the right one.
- Nova works with Claude: ask it which projects you have, what your recent Claude sessions were, to open Claude in a project (with instructions, which it types in once Claude is ready), to resume past sessions (several at once, like "resume my last 4 sessions", each in its own window; ones already open are just brought forward), to send instructions to an open Claude window, or how your Claude windows are doing (working, waiting on you and what they ask, finished). Nova types into Claude only when Claude sits idle at its input box: never while it works, asks a question or shows a menu, and it never answers Claude's questions for you. Projects and windows can be named loosely or in Hebrew; when a name fits more than one, Nova asks which.
- Nova works with your files: ask it to find files or folders by name, to find text in your files (both show up in the search bar too), to open a file, to switch it to Preview, Edit or Diff, how a project stands in git (branch, changed files, commits to push or pull), or to move, copy, rename, delete files or make a new folder. Nova only touches files inside the sidebar folder. Moving, copying, renaming and deleting run only after you say the phrase Nova asks for ("I approve moving notes.txt into old"); a name already there is never replaced (both are kept, the new one with a number, and Nova says so), and deleting only ever goes to the Recycle Bin. Rename, new folder and delete are in the app.
- Nine new shortcuts, all changeable in Settings > Keyboard shortcuts and working from inside a terminal too: Ctrl+Shift+F6 folds all windows (again unfolds them), Ctrl+Shift+L opens the recent Claude sessions, Ctrl+Shift+K the front window's git menu, Ctrl+Shift+O this project's mockups, Ctrl+Shift+S Ship, Ctrl+Shift+P the dev servers, Ctrl+Shift+E moves the keys into the sidebar file list, Ctrl+Shift+U talks to Claude in the front window (the app), and Ctrl+Shift+Q talks to Nova. The buttons that do the same show the keys in their tooltips.
- Fixed keys that act only in one place: in a peek or file window Alt+1, Alt+2 and Alt+3 pick the Preview, Edit or Diff tab, Ctrl+Enter pins a peek as a window and Ctrl+O opens the file in its app (the app); in the preview window F5 reloads its page and Alt+Left and Alt+Right go back and forward; Up and Down move through the sections of Settings and the Control center; Left and Right move through the cockpit's tabs. The buttons they match show the keys. A terminal always keeps its own keys.
- Hold Ctrl for half a second to see every button's shortcut key: each visible button with a shortcut shows its key on a small keycap (blue for Ctrl+Shift, green for Ctrl), and the bar shows what the colors mean. Let go, press another key or click and they disappear. Settings > Appearance can turn it off.
- Nova can change its own settings when you ask: its voice, personality and humor, the captions on or off, showing or hiding itself, and its size ("use the Kore voice", "hide yourself", "make yourself bigger"). It runs at once and says what changed; a new voice or style is heard from Nova's next reply, and the talk goes on (what you say while it switches is not lost). It never touches your keys.
- Pinning a peek with unsaved edits now carries the edits into the window (an already open window of that file takes them too) instead of asking whether to save.
- Settings > Nova shows today's Gemini use: how many talks, minutes and tokens Nova used since midnight Pacific time (when Google's free day resets), per key and model, when a key or model hit its free limit, and Google's free limits next to it (approximate), with a "Check in AI Studio" link. Google has no way to ask how much is left, so this is what Helm counted on your PC; it never stores your keys or anything said. Ask Nova "how much Gemini have I used today?" and it tells you. The counts are kept when Helm closes right after a talk and add up across two open Helm windows.
- Settings > Nova: "Wake on Hey Nova" (off by default). When it is on, Helm listens on this PC for the words "Hey Nova" and starts a talk without a click, also while Helm is minimized or behind other windows: Helm comes to the front, a short soft chime tells you the microphone is live, and what you say right after the phrase is not lost. A talk started this way ends by itself after about 8 seconds when nothing is said to Nova, and with several Helm windows open only one listens. The microphone stays open while Helm runs, and nothing leaves the PC until the phrase is heard; the row also says that words that sound like the phrase can start a talk, and it shows at once what the listener is doing (no microphone found, model not loaded, "Another Helm window is listening"). A click on Nova soon after a wake is a talk like any other, and a wake does nothing while Claude's dictation records, also when it was started with Claude's own key. The wake word model is not part of Helm yet: until its three files are in Helm's wake folder the switch says "Wake word model not installed" and an Open folder button shows where they go. Nova can also turn the wake word on and off when you ask it to.

### Changed
- Ship by voice now works in two steps you approve: "ship helm" puts the commit message Nova drafted and the changed files with their line counts on a "Before it runs" card, where you can edit the message (Edit, Done; Enter is a new line there). Commit (a click, Enter on the card or "I approve committing") commits and pushes nothing; Push... then opens its own card, and the push runs only once you approve that one too ("I approve pushing"). Editing the message drops a spoken approval, so you approve the new one on the card. If the changes or the commits are not the same as when the card opened (a new file, a newer commit), Commit or Push does nothing and the card shows what is there now, for you to approve again. Ship's own sheet still ships everything in one go.
- A script Nova starts ("run the build") now shows on the command card as it runs, with its output and Stop; it still starts at once, as a click in the menu does.
- Terminal Send to Claude now shares its code with the Error card's Send to Claude. Nothing changes in how it looks or works.
- The chime switch moved from Nova's right-click menu to Settings > Nova, beside the other choices for when something finishes.
- Nova's tool list is about 11% shorter (16,456 characters instead of 18,568), which leaves room for what she learns next. Moving, copying, renaming and deleting files and making a folder are now one tool, finding files by name and searching inside files are one tool, and switching the open file between Preview, Edit and Diff is one of Helm's actions she runs. What she does stays the same: delete still asks for your spoken approval and goes to the Recycle Bin, and "What Nova did" still names each action in its own words.
- Ask Nova for something outside Helm, such as opening Spotify, browsing the web or remembering an earlier talk, and she says a clear, short no instead of trying. The list of what she cannot do is built from her tools, so it shrinks by itself when she learns something new.
- Terminals use much less memory when a lot of output pours in: the output reaches the page as raw bytes instead of text. In a 10-minute test with four terminals at full speed, Helm peaked at about 1.2 GB instead of 2 GB, and two minutes later it held 1.1 GB instead of 1.7 GB. Typing and the look of the terminals are unchanged.
- Helm's page is now built from part files under `page/` (the same single page as before, joined by `tools/stitch.mjs`), and the app's Nova session code is split into smaller files the same way; nothing changes in how Helm looks or behaves.
- "Hey Nova" now works while a talk is open and Helm is in the background: the talk's microphone is paused then, so the wake listener listens, brings Helm to the front, and the talk listens again with the focus.
- Nova no longer turns into the galaxy, the knot or the atom. She moves between the globe, the torus, nested cubes, the rippling sheet and the dotted gold globe.
- Ship now pulls, commits all and pushes in one go. Run here commits all your changes (with the message you typed, as before), then pulls what is new on origin with `git pull --rebase` (a new Pull step, skipped when origin does not have the branch yet), then pushes. If the pull stops, for example on a conflict, Ship undoes it with `git rebase --abort` so nothing is left half done (your commit stays, nothing is pushed), shows what happened, and the failed step offers Hand to Claude next to Retry. Hand to Claude now asks Claude to "pull the latest changes, commit all changes, then push" instead of just "push"; Claude still writes the commit message and follows your push rules, and nothing is ever force-pushed.
- The preview window's Mockups strip now shows one round of mockups at a time. With more than one round, a small button at the top right of the strip ("Round 58, latest") opens a menu of the rounds, newest first, each with its time and how many mockups it has (the arrow keys and Esc work there), and the list shows only the round you pick. Switching is instant. When a new round comes in, the strip switches to it and says so for a moment ("Round 59 just came in. Showing it."). A mockup you picked in another round stays picked: Send to Claude names its round ("Send a-ring.html (round 55)") and a small orange dot marks that round in the menu. Send to Claude now stays at the bottom of the strip, always in view, and only the thumbnails scroll above it. With one round the strip looks as before.

- Nova now expects you to speak English or one of your keyboard languages (the input languages set in Windows). When she hears what sounds like another language, she asks you to say it again instead of answering in a language you did not speak or acting on what she thinks she heard. To talk to her in another language, ask for it ("let's talk in French").
- Nova gets three requests right more often: "copy" copies and keeps the original, "continue my last Claude conversation in helm" resumes that session, and a question like "how do I open a terminal?" gets an answer in words instead of a new terminal.
- Nova's orb looks calmer and reacts to the microphone: the light in her middle is smaller and softer, off while the microphone is off, a soft glow while she listens and brighter while she speaks, rising with her voice. While she speaks, her dots tremble lightly with every syllable (by at most 2 pixels, however big she is) and are still between words. The double helix is gone from her shapes. With reduced motion on there is no trembling, only the glow fading in and out.
- Nova now closes windows, terminals, previews and panels, and moves, copies, renames and saves files, without asking you to approve; deleting, pasting into a terminal and stopping a command still ask.
- A click on Talk in a Claude window while Nova is talking (or starting) now ends Nova's talk and starts your dictation right after, instead of asking you to end Nova first.
- Resizing Nova no longer shows its size in pixels.
- Settings > Nova has a new switch, "Show what you and Nova say", to turn the captions under Nova on or off (on by default). It is used once you click Apply, also during a talk.
- The "Mic on" sign is now the NOVA AI button in the middle of the top bar: click it (or press Ctrl+Shift+Q) to talk to Nova or end the talk, without showing Nova. It turns red while the microphone is open. It never covers the bar's other buttons: when the middle is taken it moves into the free space between them, and with too little room there it shrinks to its dot.
- Hiding and showing Nova is animated: its dots stream into the NOVA AI button and back out. With reduced motion it fades.
- Hiding Nova no longer ends a talk: the talk goes on and the captions show under the NOVA AI button. Ctrl+Shift+Q no longer shows a hidden Nova.
- Nova has a new look: a swarm of gold points that flows from shape to shape, with a heart that changes color with what Nova is doing.
- Ctrl+Shift+S now opens Ship everywhere, the editor included; Ctrl+S still saves.
- Double-clicking empty space on the board opens a Claude window there (in the sidebar folder) instead of a terminal.
- Right-clicking empty space on the board lists "Claude here" first, above the shells.
- Every control and menu item with a shortcut now shows its current keys: the bar's right-click menu (Arrange, Minimize, Fold, Close, Fold all), the window lights (Close, Minimize or Fold, Fill the board), the bar's window buttons (Ctrl+Shift+1 to 9), the sidebar, rail, top bar and cockpit buttons, Drift, Nova, the board's "Claude here" and the sidebar's Paste. When you change a shortcut in Settings, all of them show the new keys.
- Settings > Keyboard shortcuts now lists every key Helm has: the picture keys (+, -, F, 0, A, 1, arrows), the video and audio keys (Space, K, arrows, comma, period, L, M, Home, End), the welcome tour's arrows, Right arrow into a sub-menu, Enter in the PDF page, folder, preview address and tray fields, Shift+PageUp and PageDown and right-click in a terminal, and holding Ctrl to see the keys.
- A shortcut you changed whose keys now belong to one of Helm's newer keys (for example Alt+1 to 9, now the file view's tabs) goes back to its default, and Helm says so once after it starts.
- The log no longer records file and folder names or paths for the sidebar's file actions (delete, rename, new file, new folder, paste and drag): each line keeps the action, the count of items and the time, and a failed action says it failed without its reason, which names the item. The error you see on screen is unchanged.

### Fixed
- With a free Google AI key, Nova no longer drops to an older Gemini model when Google refuses web search on the two newest ones: she stays on the newer model without web search (and says she cannot search the web if asked), and Helm remembers it for the rest of the run, so later talks connect at once. Today's Gemini use does not count it as a limit hit.
- A finished plan, command or task card in Nova's dock now closes with its X (it read "Back to the dock" and only folded) and its chip goes at the end of a talk; one that still runs or waits for you stays, as before.

- A line Nova says aloud outside a talk (a due timer or reminder, or a finished session in Speak mode) now waits while you dictate to Claude with Talk, so the microphone no longer writes it into Claude's prompt. It is said once dictation ends.
- Nova's digest counts a Claude question as waiting for you only while the window still shows it. A question that went away without an answer (Esc, an interrupt, a closed window) stays in the list as "Claude asked", but the Waiting for you tile no longer counts it or pulses, and Nova no longer says it is waiting.
- Clicking into an HTML or dev preview no longer counts as being away from Helm for the digest.
- Nova's dock no longer shows a gold dot on its tab at start for a chip that came back by itself.
- Nova's to-do pad: when its Markdown file is gone it says how to go on (Keep in Helm, then keep it in a file again), and when the file could not be written Nova hears that nothing was changed.
- Esc in the to-do pad's Send menu goes back to the row it was opened from.
- A Nova card opened with the keyboard from its chip's menu now gets the keys, and the tab's gold dot goes once the last new chip is opened or closed.
- Nova's answer card: only you can send a follow-up now. Nova can no longer type into "Ask a follow-up" or press one of her suggested follow-ups herself, so her own words can never reach her as yours. A suggested follow-up you click also stays off until Nova got it, so a second click can no longer send it twice.
- The preview window that opens by itself when Claude saves a mockup is now the same window the mockup button in a Claude window's title bar opens: the whole mockups folder with the round chooser, the new round shown, Send to Claude pinned at the bottom of the strip, covering the board. It used to open on the new round's own folder only, without the round chooser, and the next round opened yet another window.
- A dev server you stop (from its card, the Servers tab, the project's right-click menu or by asking Nova) no longer stays listed as running with its port in the sidebar. Helm now checks the ports again right after the stop.
- Opening a file again right after closing its window (within the window's short fade) now opens it. Helm used to bring back the window that was closing, so nothing showed.
- An answer you are typing or dictating (Windows voice typing, Win+H) in a Claude window's answer tray is no longer lost when a background agent finishes. Claude starts a short turn of its own then, and the tray used to close for it, which stopped the dictation and threw your text away. Now the tray stays open while you are in its answer box, you can keep typing or dictating, and you send it once Claude asks again. If you had clicked away, the tray still closes for the turn, and your text is back in the box when the question returns. Text is cleared only once it is sent.
- Nova's spoken approval for a replace is now good only for exactly the lines that were ticked when she asked: changing a tick or the replacement after it cancels the approval and she asks again, and "I approve run" or "I approve stop" count like "I approve running" and "I approve stopping" (the same for every action she asks about).
- After Nova moved files out of a folder that was left empty, Helm no longer keeps holding on to the rows that went with it.
- In the demo, a Claude window whose task file was moved or deleted (for example by Nova) now says the file is gone instead of failing with an error.
- Moving, copying, renaming and deleting files with Nova works the first time more often: she now always starts the action and lets Helm ask for your approval with its own words, instead of asking you first with words she made up that Helm did not take.
- "Open Claude in helm" (or a terminal in any project you name) now opens it in that project more reliably; Nova sometimes opened it in the sidebar folder instead.
- A terminal opened in the first second after Helm starts (the + button, a key, a dropped folder, Nova) now starts a real shell in your folder once Helm is ready. Before, it could start a demo shell that ran nothing ("not in the demo").
- A click on Talk in a Claude window no longer sometimes does nothing: a click it cannot take always says why, the button no longer stays on "Writing" while Claude itself is processing, and a click released at the button's edge counts.
- Nova acts more reliably when asked: she is told plainly to use her tools before ever saying she cannot, her personality never stops her from acting, and in a talk started with "Hey Nova" the rule about not answering other people's talk applies only to the first thing she hears. She no longer ends a talk just because a task is done.
- Talking over Nova can no longer leave her silent for the rest of the talk: when Google never says that her interrupted answer stopped, her next answer still plays.
- Asking Nova to write, tell or send something to a Claude window that is already open ("tell it to run the tests") works again: she types it into that Claude window, also one she just opened, instead of saying she cannot. She also finds a Claude window by the id she reads from the window list, and with several Claude windows open and none named she uses the front one or asks which.
- Nova goes all the way into the corners and to the edges of the board: her place is kept by the glowing ball, not by the square around it, so she can sit in the top right corner, and a big Nova can still be moved sideways instead of being stuck in the middle. Her captions stay on the board too: at the bottom edge they show above her.
- Wake on Hey Nova is now on by default, also on installs that had it off without anyone turning it off. It listens once the wake word model files are in place and a Google AI key is saved; until then Settings > Nova says what is missing and nothing listens. Turning it off in Settings > Nova (or asking Nova) keeps it off.
- A new voice or personality picked during a talk with Nova is now really used: Nova switches once she finishes speaking (with a new voice she says one short line in it), and the talk goes on with what was just said. Your own words for her personality switch her when you are done with them: when you leave the box, press Ctrl+Enter or close Settings. Before, she kept the old voice until Helm was restarted. A talk that starts after a change always used the new voice, and still does.
- Play and Hear it in Settings > Nova work during a talk: the talk waits while the sample plays (Nova does not hear or answer over it) and goes on after. Before, they said Nova was busy.
- Changes in Settings > Nova wait for Apply: a voice, personality, humor, your own words, the microphone, the speaker, Wake on Hey Nova, Show Nova on the board and the captions only change what you see until you click Apply. The picked row says "Not applied yet" and the one in use "In use"; a bar at the bottom lists the changes with Discard and Apply, and says "Applied" after. During a talk Nova switches when she finishes speaking. Moving to another section keeps your changes (a purple dot by Nova); closing Settings, or Helm, with changes asks whether to apply, discard or keep editing. When something else closes Settings (the Control center, Ship, What's new, the tour), your changes are kept for the next time you open it and a short note says so. Ctrl+Enter in your own words applies too.
- A double click on NOVA AI (or on Nova) no longer starts a talk and ends it half a second later: a second click within 0.6 s of the start is ignored. NOVA AI is never red for a talk that is ending.
- Play and Hear it in Settings > Nova are quicker and say what they do: the button shows it is loading at once, then a stop sign, moving bars and a progress line while it plays; press again to stop, and another voice stops the first. They play what you picked, applied or not. A sample once played is kept on this PC (up to 40 samples, 30 MB), so playing it again starts at once and uses no request; picking a voice or personality fetches its sample ahead (at most 6 a minute, counted in today's use). Without a key the picks still work and Play says a key is needed.
- The Google AI keys section of Settings is gone: everything that opened it (no key yet, a key Google refused, Nova's own tools) opens Settings > Nova with its keys in view, and the Settings search finds the keys under Nova.
- A click on a path in a terminal no longer opens that path's menu over the search bar when the bar was opened right after the click. The menu took the Esc, so the bar stayed open.
- A project whose folder was deleted, moved or renamed outside Helm no longer stays on the collapsed sidebar's rail with its old changes, branch and CI line. Its chip goes within a few seconds, and its changes popover closes if it was open. A project on a network or removable drive that is briefly unavailable stays, and so does a project inside a folder Helm itself is moving.
- A path with spaces in terminal output (like `C:\Work\Hotjar recordings Oct-Nov 2026 - by area.xlsx`) is now one link: a click on any word of it opens its menu and Ctrl+click opens it, also when it wraps onto the next row, and also when its name has several parts joined by dashes. Before, only the part up to the first space was tested, so nothing happened.
- Saying "stop" while Nova talks now stops her. Nova now takes her own voice out of your microphone (echo cancellation), so a normal "stop", "Nova, stop", "עצור" or "די" cuts her off within about a third of a second, even with loud speakers, and she never cuts herself off. The first time in a session it needs a few seconds of Nova talking to learn the room; until then, and with a very quiet voice over loud speakers, press Esc. When all you say is "stop", "enough", "quiet", "wait", "עצור", "די", "מספיק" or "שקט", Nova says nothing and waits (a question like "is that enough?" still gets an answer); "goodbye" still ends the talk. "Stop", "enough", "די" or "מספיק" while Nova waits for your approval takes the request back.
- Esc while Nova speaks stops her voice at once and the talk goes on. The next Esc does what Esc does there. A click on Nova or NOVA AI still ends the talk.
- Nova refers to itself as a man with a man's voice and as a woman with a woman's voice (in Hebrew too), and not at all with a neutral voice.
- When Helm cannot read its settings file, changing a setting no longer replaces the file with the defaults: the change is refused and the file stays as it was.
- Alt+1, Alt+2, Alt+3 and Ctrl+O (and Ctrl+Enter in a peek) now work in a file window reached with the window keys (Ctrl+Tab, Ctrl+Shift+1 to 9), in the front file window when nothing has the keys, in a peek opened from the Changes popover or a picture in a Claude window, and in a window just pinned from a peek, which now gets the keys.
- Pressing Esc on the "Two sets of unsaved edits" question while pinning a peek now cancels the pin and keeps the peek open with its edits, instead of dropping them.
- The keys of a peek, file window or preview window (F5, Alt+1 to 3, Ctrl+I and the like) no longer act on it while the Control center, Settings or a question covers it.
- Fold all (Ctrl+Shift+F6) leaves minimized windows as they are.
- Key tips no longer appear when you press Ctrl while holding a mouse button, and resizing the window moves them once per frame.
- Nova finds your git projects in folders the sidebar never opened (for example a project inside a folder of your sidebar folder), for opening Claude, project status and the other project tools.
- Nova moves or copies files only after your click: like a delete, Helm shows its own question with what goes where (and a note when a name is already there), and only Move or Copy there (or Enter) runs it; Cancel or Esc moves nothing. If you take a while, the question stays up and Nova tells you to click it. Nova is also told its rules up front: bigger jobs go to Claude with your instructions, it asks when a name fits more than one, it never answers Claude's questions, and it only touches files under the sidebar folder.
- Nova always answers in time: a long action (a big move, a search, waiting for Claude or for your click) answers within Helm's 30 seconds and goes on in the background.
- When you cancel Nova's delete question, Nova says you cancelled it, and a note that pops up from something else while it waits is never taken for its answer.
- Nova tells you where a toggle left things ("The sidebar is folded", "The agent panel is open"), and why an action did nothing (the search bar does not open over Settings).
- Nova presses Enter in Claude only if no menu came up after it typed, and when you call off "open Claude with instructions" while Claude is still starting, a note says the window is open and nothing was typed. Pressing Esc twice in a Claude window now counts as clearing what you had typed there.
- A folder search by Nova shows that folder's files in the search bar too.
- If Helm's list of Nova's actions is ever refused, Nova still starts and can talk.
- Key tips stay on their buttons in the bar when the bar changes size while you hold Ctrl (for example when a Claude window starts working).
- When you ask Nova for a key that only works where you type or point (copy in a terminal, moving through a list), Nova says why it cannot run it instead of saying Helm has no such action.
- Clicking a heading near the end of a Word document's outline keeps that heading marked, even when the document cannot scroll far enough to bring it to the top.
- Nova's shapes are ready before its first change of shape even on a busy PC, so that change never waits.
- The preview window's Back, Forward and Reload buttons and the other buttons built when a view opens tell screen readers their keys, like the rest of Helm's buttons.
- Nova can bring a watch window to the front by its id, and showing "window 9" when the bar has fewer windows says so instead of a wrong reason.
- Nova's approval for two windows or two files must name one of them back; "2 windows" or "the items" only counts from three on. "Approval" and "I approved" count as approving, and the Hebrew "אל" on its own (it also means "to") no longer cancels one.
- Helm's log notes which of Nova's settings changed, never the voice, personality or devices picked. Nova's window list and close-panel requests are logged by name like its other tools.

### Security

- Nova now asks for your spoken approval before she presses the replace review's Apply button, a failed Ship step's Retry or Hand to Claude, or Run on a file's right-click menu. An approval counts only for that one review or that one file. Your own clicks work at once, as before.
- A folder's name can no longer run a command when a terminal opens in it. Command Prompt, Windows PowerShell and the Developer shells used to get the folder inside their start command, so a folder named like `a&calc` (or, in PowerShell, one with a curly quote in its name) ran what the name said. Every shell now simply starts in the folder, and the folder is never part of a command.

## [0.15.2] - 2026-12-05

### Fixed

- Closing Claude Code's `/` or `@` list in a long conversation no longer leaves a block of blank space under the prompt: once you stop typing, Helm asks Claude to redraw the screen (Ctrl+L, which keeps what you typed).

## [0.15.1] - 2026-12-05

### Changed

- The `@` file picker now opens right at the Claude window's input line, not at the top of the board.

### Fixed

- You can type a plain `@` again: in the picker, Space or Esc puts the `@` and what you typed after it into the prompt as written. Backspace in an empty box cancels.

## [0.15.0] - 2026-12-05

### Added

- Typing `@` at the start of a word in a Claude window opens a file picker, the same bar as file search with a preview of the highlighted file. Enter puts `@path` in the prompt, Ctrl+Enter adds it and keeps the picker open for more files, Esc closes it. An `@` inside a word (an e-mail) types as usual.

### Changed

- Double-clicking a folder in the sidebar now opens Claude in that folder (it opened a plain terminal before). Right-click still offers a terminal.
- The note Helm gives Claude at the start of a session now says to make each mockup option its own page in `mockups/` (3 options, 3 files) and never one page with a switcher or tabs, so Helm's mockup screen shows them.

## [0.14.0] - 2026-12-04

### Changed

- Recent sessions in the Claude popover ("Drop a folder for Claude") show the session's name when it has one (`/rename`), else the short description Claude Code gives it in `/resume`, instead of the first prompt.
- The Claude window's status bar no longer shows git. Its warnings moved to the window's top bar, as small pills after the branch chip: no upstream, CI or deploy failed or running (red or yellow), and other branches behind.
- The Claude popover ("Drop a folder for Claude") no longer lists Prism's keep-alive folder (`keeper-cwd`) or its "hi" sessions.
- The microphone moved into each Claude window's status bar, as a blue "Talk" zone at its left end (it turns red with a timer and "Send" while recording). The bar is taller to hold it, and the terminal no longer gives up a column beside the prompt.
- Right-click on a folder in the sidebar, or on its empty space: "Open with Claude" is now the first item in the menu, above the shell list.

## [0.13.2] - 2026-12-04

### Fixed

- A Claude window now shows Needs you when Claude asks questions in plain text and a question mark sits in the middle of a line ("May I commit per task? If not, I'll ..."). Before, only a line that ended with a question mark counted.

## [0.13.1] - 2026-12-04

### Fixed

- Resting the pointer on terminal text no longer writes words from the screen into Helm's log. Helm checks whether path-like words are real files, and every word that was not one was logged as an error with the word in it (more than 600 such lines in a week).
- A folder that can't go to the Recycle Bin because it is in use now says so ("it is in use", plus the program or Helm terminal holding it) instead of "error 0x80270027". The same goes for access denied, administrator rights, paths that are too long and a cancelled delete.
- A project whose `.git` folder is removed is no longer checked with git status about once a second, failing every time. Helm stops checking it and picks it up again if it becomes a git project.
- Running Helm from source (`cargo tauri dev`) could open before the terminal library was copied, so no terminal opened. It now waits for the page build to finish.

### Changed

- git status now runs git directly instead of through cmd.exe, one process fewer each time it runs (about once a second per project while files change).
- The log is much quieter: a slow git status warns only past 3 seconds and a slow GitHub/Netlify check past 30 seconds (they used to warn almost every time), and a missing file or folder is no longer logged as an error.
- The 5-minute performance line in the log now includes the memory of Helm's WebView2 processes (where the page, terminal history and WebGL live), so a memory leak in the page would show up.

## [0.13.0] - 2026-12-03

### Added

- An easter egg: click Helm's name or icon three times. The icon spins like a ship's wheel, a small ship sails across the bottom of the board while a terminal types a hello, and the terminal then grows into your Captain's log: windows opened, Claude replies, pushes, days at sea, the projects you work in most and a few records. It counts from this version on, only on your PC. In the app, double-clicking the icon or name no longer maximizes the window.

## [0.12.0] - 2026-12-03

### Added

- Git in every terminal and Claude window: a chip in the title bar shows the branch, how many commits are waiting to be pushed or pulled, and a dot when there are uncommitted changes. Click it for Pull, Push and Fetch, plus two menus that open beside it: Switch branch (local and remote branches, the most recent first) and Merge into (Helm switches to that branch, merges yours into it, can push it, and switches back). It asks first when a Claude window is working in the project, and shows what git said when something goes wrong.

### Fixed

- "Needs you" now appears only when a reply from Claude arrives and asks you something: a question as Claude finishes, a permission prompt or a choice menu. It no longer pops up later from the same old question (for example while you type, scroll or resize), and once you have started typing your answer in that window it stays quiet.
- A Claude window started by dropping a folder on "Drop a folder for Claude", from a folder's right-click menu or with the shortcut now opens in the middle of the screen, not at the far right. A second one steps a little down and right so both stay visible.

## [0.11.7] - 2026-12-02

### Changed

- Settings is bigger: 1024 x 768 when the window has room (less only in a smaller window), and you can make it larger from its bottom right corner. Helm remembers the size.

## [0.11.6] - 2026-12-02

### Added

- Show changes in the update popup opens What's new, with everything in the new version in full, and Update now at the bottom.
- Settings > What's new lists the changes of every version of Helm, without a network connection.

### Changed

- The update popup shows a short line per change.
- When Check now in Settings finds a new version, Settings closes so the popup is in view.

### Fixed

- The microphone button no longer covers Claude's text: the terminal now leaves it its own column.
- The microphone button no longer covers the buttons of the pasted-picture strip: it sits above the strip.

## [0.11.5] - 2026-12-02

### Fixed

- The update popup no longer cuts off the list of changes: it shows them in full, and the list scrolls.
- The browser demo no longer shows the microphone button, which cannot work there.

## [0.11.4] - 2026-12-02

### Added

- A microphone button beside the prompt in Claude windows. Click, speak, click again, and Claude gets what you said. Voice dictation is turned on for Helm's Claude windows only. It needs the status row, a claude.ai sign-in and a language that Claude Code's dictation supports.
- Helm's website, where you can try Helm in your browser. It shows how Helm handles agents, mockups and dev servers, and Drift, the boat game. On phones and tablets there is a short clip, and a link to the demo. The website now has the Windows download.

### Fixed

- The bar at the bottom now sits in the middle of the window, not in the middle of the space beside the sidebar. A bar you moved stays where you put it.
- A path that wraps onto a second line can be clicked again, also when Claude Code wraps it and indents the rest.

## [0.11.3] - 2026-12-02

### Changed

- The installer now looks like Helm: its own side picture and icon, plainer wording, and no folder page (Helm always installs for your user, in one place).

### Added

- Helm now checks for a newer version when it starts and offers to update in the app. A popup at the bottom left says what changed and lets you choose Update now, On next close or Dismiss, and it comes back at every start until you update. Update now tells you how many agents and terminals will end before it closes Helm. The check is one request to GitHub, nothing is downloaded until you click, and a switch in Settings > About turns it off (Check now asks on demand).
- Installers are now built on GitHub from the public code, with a checksum and a build record you can check.

## [0.11.2] - 2026-12-01

### Fixed

- "Waiting on you" no longer shows answer buttons that only say "a" and "b" (or a number) without what they mean. Such a question now takes a typed answer.

## [0.11.1] - 2026-12-01

### Fixed

- The branch names in the sidebar now line up. Before, each one moved left or right with the number of status dots and changed files next to it.

## [0.11.0] - 2026-12-01

### Added

- Drift, a small boat game on the board behind your windows, for the minutes you spend watching agents work. Your windows are islands: hold the mouse on open water to steer and pick up the lights in one-minute rounds. Start it from its button at the end of the bar or with Ctrl+Shift+G (changeable in Keyboard shortcuts). It folds the sidebar while it runs, never takes the keyboard from your terminals, and pauses when Claude needs you. Your best score is kept.

## [0.10.11] - 2026-11-30

### Fixed

- Clicking a Windows notification from Helm ("alpha finished", "alpha needs you") now brings Helm to the front and shows that window. Before, the click did nothing.

## [0.10.10] - 2026-11-30

### Fixed

- "Waiting on you": a question with no options now has its own answer box in its row (it said "type your answer" but there was nowhere to type). The typed answer goes out with the other picks when you press Send.

## [0.10.9] - 2026-11-30

### Fixed

- Right-click in a Claude window in fullscreen mode (or any program that uses the mouse) pasted the clipboard twice; Helm now leaves the right-click to that program.

## [0.10.8] - 2026-11-30

### Added

- Sidebar right-click menu: Show in File Explorer, for files, folders and empty sidebar space.
- Terminal windows: right-click pastes the clipboard (and copies instead when text is selected), as in Windows Terminal.

### Fixed

- Clicking a web link in a terminal (such as one Claude Code prints) opens it in your browser straight away. It used to ask "are you sure" and then do nothing.
- Right-click menus are as wide as their longest item (up to a limit), so names like "Preview localhost:5530" stay on one line; anything longer ends in "...".
- Programs and other binary files (.exe, .dll, .msi ...) no longer open an empty "too big to display" preview; a note says to right-click them instead.

## [0.10.7] - 2026-11-30

### Added

- A short welcome tour for new users: five steps over the real screen (the board, Claude windows, the Control center, mockup and phone previews, and a start), with a cutout round the part being shown. Skip it at any step with Skip tour or Esc. It shows once, only on a first start, and Settings > About > Welcome tour plays it again.
- A "Waiting on you" question with options now has a text box: add a note to your pick (sent as "A Glass card - make it smaller"), or answer in your own words without picking. Enter sends.

### Changed

- Starting Helm asks "Open your last windows?" when terminals or Claude windows were open at the last close: Open them brings them back where they were (a Claude window resumes its session), Start empty (or Esc) forgets them. The board no longer opens a blank terminal by itself; press + for one.

### Fixed

- Preview window: the Phone, Tablet and Desktop size buttons (and Rotate) work while a mockup is shown, not only after serving it.
- Serving a mockup (Open on a phone, Serve this mockup) now serves the whole mockups folder, rounds included, so the other mockups open on the same server. Once one is served, clicking another mockup keeps using the server instead of asking to serve it again, and going back to an earlier one needs no restart.
- Terminal windows: Ctrl+V pastes clipboard text in every shell and in Claude windows (it was sent to the shell as a control key, which only PowerShell turned into a paste), and Ctrl+C copies while text is selected; with nothing selected it still stops the running command.
- A question hidden with Hide can be brought back: click the "NEEDS YOU" tag in the window's title bar or the label in its status row, or use the Needs you pill or Ctrl+J, which now also bring the question back instead of only showing the terminal.

## [0.10.6] - 2026-11-30

### Fixed

- "Finished" notifications only appear when a window has really finished. Claude Code's Stop signal shows it at once. When only the screen says so (it can read idle for a moment during a long step), Helm waits 8 seconds and shows nothing if the window is working again, and nothing at all while Claude Code says the turn is still open.

### Changed

- The installer updates Helm over the old version without asking, and no longer runs the old uninstaller first. A release that needs a clean uninstall brings the question back.

## [0.10.5] - 2026-11-30

### Added

- With the auto-model mod, you can choose which models it may use: Haiku, Sonnet, Opus and Fable. The gear next to the auto-model button in a Claude window's row changes that session only. Settings > Agents changes every session, also those with a choice of their own. The newer choice counts, and the panel can put a session back on the choice in Settings. A model that is off says which one does its work, and at least one stays on.
- The cache and auto-model buttons in a Claude window's row show a small spinner from your click until Claude has answered.
- A Claude session you open again (from the Claude button in the sidebar) comes back where its window last was, at the same size, or filling the board again. Helm remembers this for the last 200 sessions, also after you close the window or restart Helm.

### Changed

- The reset times of your limits show only in wide Claude windows. In the others, point at a limit to see them.

## [0.10.4] - 2026-11-30

### Added

- The preview window's Phone and Server tabs can start what they need: serve the mockup you are looking at (from the Phone tab on your network, with a QR code that opens that mockup), run the project's own start commands, choose another project, or pick a running server.
- What runs under each Claude window: its row shows how long the prompt cache stays warm and how much runs, with a small pixel crab for each subagent. Click that to open a drawer. The crabs leap out of the row, each onto the line of its own card. Finished agents celebrate at the flag and leap home. Press Escape, or click again, to close it.
- With a Claude Code mod that works with Helm, the drawer shows much more: each crab walks along its line as its agent works, next to the agent's steps, model, effort and context. You can also stop an agent or a background job, keep the cache warm for 6 hours, and turn auto-model on or off. Without one, Helm's hooks show which subagents run, and what is in the background after each reply.
- Waiting on you: the questions and the steps for you that such a mod finds show together in Helm's answer buttons. Nothing is sent until you press Send, and Claude gets all your answers in one message.
- Claude's status in Helm: each Claude window that Helm opens has a row at its bottom with the model, the context, git (what needs attention, or the branch with a check mark) and your 5-hour and 7-day limits. It replaces Claude Code's status line in those windows and gives most of its lines back to Claude (Claude Code keeps one empty line). Your own status line command still runs, unseen, in case it does more than draw. Your Claude Code settings, and Claude Code outside Helm, stay as they are. On by default, for new Claude windows: Settings > Agents > Claude status in Helm.
- Claude knows where mockups go: a Claude that starts in a Helm window, and its subagents, are told to save HTML mockups in the project's `mockups` folder (or `mocks`), where Helm shows them. This comes from new Claude Code hooks; Claude outside Helm is told nothing. Helm now watches `mocks` folders too.
- The installer puts Helm's Claude Code hooks in. Updating adds the new ones, unless you removed Helm's hooks in Settings. The first update from 0.10.3 or older adds them even if you had removed them, because Helm can't tell whether you or an update took them out.
- Helm opens where you left it: the same place, size and screen, or maximized again (Restore then goes back to your old size). The first time, it opens maximized. If that screen is gone, Helm opens on one that is there.

### Changed

- A picture pasted into a Claude window is attached to your message and shows as `[Image #1]`, `[Image #2]` and so on, instead of its long file path. Paste again does the same. Helm shows these labels in green: point at one to see its picture, click it to open it. Each thumbnail shows its label's number, and pointing at it shows the picture too.
- A Claude window's pictures moved from its top to a row of their own at its bottom, so they are always in view and never cover text.
- Mockups show the newest round first, marked Latest, with a line before each earlier round (its folder, when it was made and how many it has). Two rounds in one folder stay apart, and editing an old mockup does not make it new.
- A preview window opened for mockups covers the board. Its green button gives it its smaller size.
- The mockup button on a Claude window opens the project's mockups in the preview window. It no longer sends Claude a request.
- The Mockups list of a `mockups` or `mocks` folder includes its subfolders (such as `round15/3-bottom-row`). New mockups in a subfolder join that list.
- The terminal library is now part of Helm, so Helm starts and opens terminals without the internet. Before, it was downloaded at the start, and a bad connection could leave Helm without terminals. PDF, Word and Excel previews still download theirs the first time you use them, and so do fonts chosen in Settings.
- Menus grow with the text size, so long items such as "Open its folder in a new terminal" stay on one line.
- Tests (for contributors): Helm's test windows no longer take the keyboard focus, so your typing never lands in a test. Drag tests still move the mouse.
- Versions up to 0.8.0 moved to `CHANGELOG-ARCHIVE.md`.

### Fixed

- Updating Helm with "Uninstall before installing" (the installer's default choice) removed Helm's Claude Code hooks for good. They now come back.
- While it starts, Helm no longer looks for its demo's folder on your disk, which left an error in the log. It happened when Helm's window got the focus at just the wrong moment.
- The preview window's Mockups list came back empty after a look at its Phone or Server tab.
- The QR code for a dev server opened its first page, not the page the preview shows.
- A small hint Claude Code shows at the right edge (such as "high · /effort") was read as Claude's last message, and could make a working Claude look idle.
- Helm could not find the input box in live Claude Code windows (2.1.332), so it lost track of whether Claude was idle or asking something, and a window could keep an old state such as Needs you. Claude Code fills its rows to the window's edge, which made Helm read several rows as one, and it puts a special space after its prompt sign. Helm now reads both correctly.

## [0.10.3] - 2026-11-30

### Changed

- A click on a path in a terminal now opens its menu (Open, Pin to board, Show in sidebar, Show in Explorer, Copy path, Open its folder in a new terminal), and the pointer turns into a hand over it. Right-click no longer opens that menu. Dragging and double-clicking still select text, and Ctrl+click still opens the path directly.

## [0.10.2] - 2026-11-30

### Fixed

- The sidebar's folder search (the icon next to Files) only looked at folders directly in the sidebar's folder, so it found nothing when your projects sit inside group folders, such as `C:\Code\Work`. It now finds them there too, opens the groups that hold a match, folds them again when you close the search (unless you picked something inside), and says when nothing matches.
- While the folder search is on, the arrow keys, Select all and Shift selection skip the rows it hides, so Delete, Copy and Cut never act on something you cannot see.

## [0.10.1] - 2026-11-30

### Changed

- When a Claude window is marked Needs you, Helm's log notes why (what it read on the screen and from the hooks, never the screen's text), to track down a window flagged while it was working.

### Fixed

- A peek opened behind windows once you had switched between windows a few dozen times. Windows now always stay under the peek, Spotlight, the bar and notices.

## [0.10.0] - 2026-11-29

### Added

- Helm sets up its Claude Code hooks by itself on its first start, so agent states are reliable from the start. If you uninstall them in Settings > Agents, they stay uninstalled, and uninstalling Helm takes them out of Claude Code's settings so nothing points at a program that is gone.

### Removed

- Helm no longer runs as a Claude artifact in the Claude desktop app: the install banner, the Allow access screen, Run as administrator through Sudo for Windows and the artifact link in Settings > About are gone. Use the Helm app; the browser demo stays, and its banner now points to the Helm app.

### Changed

- Settings > About links to Helm's source code on GitHub.

## [0.9.0] - 2026-11-29

Artifact version 26 (the artifact is not republished with this release).

### Added

- Helm is open source under the MIT License: free to use, change and share, with credit. New README for first-time visitors, plus an architecture overview (ARCHITECTURE.md), an interactive architecture map (docs/architecture.html), a contributing guide and a security policy.
- Pictures pasted into a Claude window show in a strip under its status strip, newest last, with a green dot once sent (Enter pressed after the paste). Click one to see it full size; Paste again types the newest one's path once more; Clear takes the strip away. Replaces the "Picture saved" notice.

### Changed

- New terminal and Claude windows open at 1024 x 768, and file windows (text or preview) at 1280 x 1024, smaller only when the board is. The peek opens at 1280 x 1024 too.
- Next and previous window are now Ctrl+Tab and Ctrl+Shift+Tab (were Ctrl+Shift+] and Ctrl+Shift+[). They work from inside a terminal and the editor too. A shortcut you changed yourself in Settings stays as you set it.

### Removed

- The old design mockups (rounds 1 to 13 and their screenshots) are gone from `mockups/`, so the preview window's Mockups strip shows only the current round. They stay in git history.

### Fixed

- Mockups an agent writes into a subfolder of `mockups` (say `mockups/round14`) now open in one preview window showing that folder. Before, the window switched to the main `mockups` folder a moment later, and each further file opened another window.

## Older versions

Versions up to 0.8.0 are in [CHANGELOG-ARCHIVE.md](CHANGELOG-ARCHIVE.md).
