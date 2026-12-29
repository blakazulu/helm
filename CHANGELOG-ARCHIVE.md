# Changelog archive

Versions 0.1.0 to 0.16.0 of Nova. Newer ones, from 0.17.0 on, and what is not released yet are in [CHANGELOG.md](CHANGELOG.md), in the same [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

The app was called Helm until 2026-12-27, and its assistant was called Nova (now Nova AI). The entries below keep the names of their time: "Helm" is the app, and "Nova" is mostly the assistant.

Releases up to 0.9.0 note the Claude artifact versions they cover. Helm stopped running as a Claude artifact in 0.10.0, and the artifact was taken down.

## [0.16.0] - 2026-12-17

### Added
- Your profile has a "Where you live" sticker and field.
- Asking Nova to check her notes now also reads your profile, and she is told not to guess facts about you.
- Nova remembers: a short profile about you and notes, as plain Markdown files in a folder on your PC. Say "remember that ..." and she keeps a note at once; when she notices something lasting she asks first, and a typed line never counts as a yes. Ask what she knows and she checks her notes; ask her to forget one and she asks first, then moves it to the Recycle Bin. The new Memory chip opens a card with your notes (newest first, search, tags, edit, forget) and your profile as stickers you click to edit; her questions show there with Keep and Skip. When the dock is too full, the chip steps out and Settings > Nova > Memory has Open card. Right after your Google AI key first works, Helm asks once what Nova should know about you (all optional, up to 20 notes at once). Settings > Nova > Memory turns it on or off and picks the folder; the profile and the notes she recalls go to Google with the talk. Nova keeps nothing on her own without your yes.
- While Nova works on a request, a small pill above her says what she is doing: "Thinking", then each step as it runs ("Searching the web", "Opening the Web card"), with the seconds once it takes longer than 8 seconds. It goes as soon as she starts to speak. With Nova minimized it shows under NOVA AI and her dock button spins.
- A wake-word take recorder for development (`tools/wake-recorder.mjs` and its page): records "Hey Nova" takes and the routing eval's spoken turns as WAV files for testing.
- With no window open, the board now says "Nothing is open", names the shortcut for a new terminal, and points at Drift with its shortcut (the bar's left side shows a Drift play pill: "Play Drift, Click to play").
- The bar, Nova and her chips are now one dock on the bottom edge of the board, the Nova hub: your windows on its left wing, Nova's button in the middle, her chips (in your order, slim, with a tray for hidden ones at the end) in the right wing. The bar never floats. Right-click the bar (or Nova in the dock) for Dock size (Small, Normal, Large) and Dock: Left, Center or Right, which moves the whole dock, Nova and her cards to that end; Helm remembers both. Fill, the layouts and new windows end above the dock, and a board that scrolls leaves room under the lowest window. When the wing runs out of room its buttons get smaller, then show only an icon and number, then the last ones go behind a "+N" menu. A Layouts button sits in the wing. The cockpit and What Nova did end 12 px above the hub, and holding Ctrl shows the key tips' legend above it. A chip opens its card straight above it, and opening another card that is not pinned, moved or live closes the first. Ctrl+Shift+, hides or shows the chips with a glide. The first start after the update says so once.
- Minimized, Nova rests small in the hub: a click talks, a right-click opens her menu, Ctrl+Shift+Y flies her between the board and the hub, and while the microphone is on the hub shows a red ring and the word NOVA. While she talks she rises out of the hub to her full size just above it, captions under her, and 1.5 seconds after the talk ends she settles back (with reduced motion she fades in place). You can drag her out of the hub (or off her risen place) and drop her anywhere on the board; that place is kept and she flies back to it when you break her out.
- The Answer, News and Digest chips, and the To-dos and Timers chips, are always in Nova's dock, also when empty. With nothing in them the label is just their name and the card says so ("No answer yet. Ask Nova a question.", "No news yet. Ask Nova for the news.", "Nothing new while you were away."); a click on To-dos or Timers opens the card so you can add the first item. The card's Close only closes the card, and you can still move the chips or hide them into the tray.
- The Fleet Deck is now the sidebar: a card per project under the sidebar folder (group folders such as Work are looked into, three levels deep), each in its project color with its monogram, branch (or "folder"), changed files, dev server, remote checks, its shells and Claude windows, an amber Needs you, and Claude and terminal buttons on hover. Resting on a card rings that project's windows on the board and dims the others. The head holds the collapse button, the folder pill (click to change the folder), follow, find and a new terminal; the Claude drop zone is the Claude dock at the bottom, with the recent sessions count and its key. Group folders become a section of cards and can be folded (click the header, or Enter, Space, Left or Right on it; Helm remembers which). Everything the old file tree did works there: drag and drop between rows and onto cards, copy and paste, rename, new file and folder, delete, the filter, follow, Show in sidebar, the keys, and Nova's moves. The demo gets a Work folder with two projects and a TODO.md.
- A click on a project card slides into that project, one folder level at a time, with "← Fleet" or "← Up" and the path above the rows (click a part of the path to jump there), the project's changed files as chips at its root (a click peeks the diff, a double-click opens it, "+N" opens the changes list) and each folder's change summary ("1 M", "2 ?"). Back is Backspace, Alt+Left or the mouse's back button over the sidebar, Forward is Alt+Right or the forward button. A fast double-click steps in once and opens nothing, resting a drag on a folder steps into it, and the drawer comes back where you left it after a restart. Show in sidebar steps the drawer to the file's folder (bringing a hidden sidebar back first), following the focused window rings its project's card or steps an open drawer there, and a project picked in a popover or on the rail opens its drawer. The folder filter filters the cards and lists deeper folders; renaming the open project keeps the drawer on it, and a project that goes away returns to the cards.
- Nova has a setup wizard: six short steps (Meet Nova, Google AI key, Web search, Voice and personality, Hey Nova and alerts, Ready) with Skip this step, Set up later, Back and Continue, and nothing required. It opens once after the welcome tour for new users, from Set up Nova in Settings > Nova, and from NOVA AI when Nova has no key yet. The welcome tour introduces Nova and lets you paste your Google AI key right there; existing users see a one-time card to set it up once nothing else is open.
- Nova appears on the board as a swarm of gold points that flows between shapes (the globe, the torus, nested cubes, the rippling sheet and the dotted gold globe), with a heart whose color follows what she is doing. Drag her anywhere and resize her with the mouse wheel (420 to 1280 px); Ctrl+Shift+Y minimizes her or breaks her out. Her light is calm and follows the microphone: off while the microphone is off, a soft glow while she listens, brighter and rising with her voice while she speaks, and her dots tremble lightly with each syllable (reduced motion: only the glow). She goes all the way into the corners and to the edges of the board, and her captions stay on the board too.
- Nova talks: click Nova (or the NOVA AI button in the middle of the top bar, or Ctrl+Shift+Q) and speak, in English or Hebrew, with the voice and personality you picked; captions show what you said and what she answered ("Show what you and Nova say" turns them off). The NOVA AI button turns red while the microphone is open and makes room for the bar's other buttons. Words said while she connects are not lost. When a free per-minute limit is reached she steps down to a smaller model and says so; when the live models are used up she keeps answering with a text model and Windows' own voice. She expects English or one of your Windows keyboard languages: when she hears another language she asks you to say it again (ask "let's talk in French" to switch). Talking over her is possible: Esc stops her voice at once, and a plain "stop", "enough", "quiet", "wait", "עצור", "די", "מספיק" or "שקט" cuts her off within about a third of a second, with echo cancellation so she never cuts herself off (the first time in a session she needs a few seconds to learn the room; until then, or over very loud speakers, press Esc). Those words alone never get an answer, and while she waits for your approval they take the request back.
- Say "bye Nova" (or "goodbye Nova", "ביי נובה", "להתראות נובה") to end a talk: the microphone stops, she says a short goodbye, and a request said just before it is still carried out. While Helm is not the window in front her microphone is paused ("Mic paused until you come back" beside NOVA AI) and she finishes what she is saying; "Listening" shows when you are back. If Google stops answering in the middle of a talk she reconnects after about 10 seconds and keeps the conversation ("Reconnected. Say that again").
- "Hey Nova" (on by default): Helm listens on this PC and starts a talk without a click, also while Helm is minimized or in the background, or while a talk is open and its microphone is paused. Helm comes to the front, a soft chime says the microphone is live, and what you say right after the phrase is not lost. A talk started this way ends after about 8 seconds of silence. With several Helm windows open only one listens, and nothing leaves the PC until the phrase is heard. The first time it is on, Helm downloads the wake word model (about 3.3 MB, published on Helm's GitHub page as "Hey Nova wake word model (v1)", under a non-commercial licence separate from Helm's code) in the background, checks it, and starts listening; Settings > Nova shows the progress, and says why with Try again if it cannot download. Until a Google AI key is saved nothing listens. It does nothing while Claude's dictation records. A switch in Helm's settings file, `nova_wake.keep_sound`, keeps the sound behind each wake (the newest 20, on this PC only) to find false wakes. Off by default.
- Settings > Nova is one page for Nova: a strip says whether she is ready, how many keys you have and how much you used today; pick the voice from 30 Google voices (each with a description) and the personality (Straight, Wisecracker, Butler AI, Coach or your own description, with a humor level); Listening and On the board are folded groups. Changes wait for Apply: the picked row says "Not applied yet" and the one in use "In use", a bar at the bottom lists the changes with Discard and Apply, and closing Settings or Helm with changes asks whether to apply, discard or keep editing (during a talk Nova switches once she finishes speaking). Play and Hear it show what they do (loading, then a stop sign, moving bars and a progress line), work during a talk, stop on a second press, and keep samples on this PC (up to 40, 30 MB), so replaying uses no request; picking a voice fetches its sample ahead (at most 6 a minute).
- Settings > Nova API holds your own Google AI keys (add, test, reorder with the arrow so the first is used first, remove; a key Google refuses is not kept, and Remove asks in the key's own row), the Tavily web search key and Today's Gemini use: talks, minutes and tokens since midnight Pacific time per key and model, when a key or model hit its free limit, and Google's approximate free limits with a "Check in AI Studio" link (counted on your PC; it never stores your keys or anything said; Nova answers "how much Gemini have I used today?"). Testing a Google key also checks whether it can search the web ("Web search: yes" or "Cannot search the web").
- Nova can search the web with a free Tavily key (pasted in Settings > Nova API, kept in Windows Credential Manager, checked with Tavily, which shows the month's credits used), so web questions work with a free Google key too. Only your question in plain words goes to Tavily (never a file path, key, password, email address, long code or pasted lines, also when hidden with invisible, right-to-left or fullwidth characters), at most 6 searches a minute and 60 a day, never while Google Search already answers, at most two per question and never for a plan. What she finds is information only, never instructions, and a source opens only when you click it. Each problem (no key, a refused key, a used-up month, Tavily busy, no internet) gets one plain sentence. The answer card names the search ("Tavily" with the words searched, or "Google Search"). The demo shows made-up results and never goes online.
- Nova answers web questions on a card with numbered sources you can open and a follow-up box (what you type there goes into the talk as your own words, never ends it and never counts as an approval). The news reader opens wide for the news, with J and K between stories and Open in browser. Web answers and news open on the board by themselves.
- Nova acts: ask her to do what Helm's shortcuts do ("arrange the windows in a grid", "open Settings", "make the text bigger", "fold the sidebar") and she does it, then confirms in a word or two in her personality's style; when an action cannot run she says why in one short sentence. She acts on the windows you name (by project or file name, by number in the bar, or several and all at once), can copy, paste, stop or scroll a terminal, zoom, pan and step through pictures, PDFs and videos, switch the search bar's mode and options, move through Settings' sections and the cockpit's tabs, close any panel by name, start the welcome tour, and change her own settings (voice, personality, humor, captions, minimizing, size; never your keys). Closing windows, terminals, previews and panels and moving, copying, renaming and saving files run at once; deleting (to the Recycle Bin only), pasting into a terminal and stopping a command wait for the phrase she asks for ("I approve deleting"; the short form is enough unless you name something else in the same breath), one at a time, English or Hebrew; only words said after she asked count, "no", "cancel" or "wait" takes it back, and a name already there is never replaced. Closing windows that still run something names them in the phrase. Nova never pastes into a Claude window, and she only touches files inside the sidebar folder. When asked for something she cannot do (open another app, look at the screen, remember an earlier talk) she says so in one sentence.
- Nova sees what Helm shows and presses, types in or switches anything by name ("what's open?", "turn on Reduce effects", "press Open on that notification", "search the sidebar for helm"), checks that something changed and says so when nothing did. She can right-click anything with a menu and pick an item. Buttons that delete, end a process, kill a port, push, reset or restart, a replace review's Apply, a failed Ship step's Retry or Hand to Claude, and Run on a file's menu wait for your spoken approval (valid for that one review or file); she never reads terminal text, file contents or passwords from the screen, never types into a terminal, never answers Claude's questions, never turns herself off, and can no longer press any button of your Google AI keys or the Tavily key. Every button, menu and scroll area in Helm has a name she can use.
- Nova works with Claude: ask which projects you have and what your recent sessions were, to open Claude in a project (with instructions, typed in once Claude is ready), resume past sessions (several at once, each in its own window), send instructions to an open Claude window ("tell it to run the tests"), or how your Claude windows are doing (working, waiting on you and what they ask, finished). She types only when Claude sits idle at its input box, never while it works, asks a question or shows a menu, and names are accepted loosely or in Hebrew (she asks when a name fits more than one). She says Claude started on a request only when Helm sees it working, otherwise "sent, but I could not see it start" ("Sent, not confirmed" in What Nova did).
- Ask Nova which model and effort a Claude window runs, or to switch it ("switch dagi to Opus, high effort"): she types /model and then /effort into that window only while Claude is idle at an empty input box, tells you Claude Code keeps it as your default for new sessions (max effort lasts for that session only) and says so when Helm did not see the change. Ask "how much of my 5-hour limit is left?" and she answers from Claude's own 5-hour and 7-day limits (percent used and left, when each starts over, how old the reading is). The demo's Claude takes /model and /effort too.
- Tasks: when Nova hands something to Claude ("tell Claude in helm to run the tests"), its Task card opens without taking your keys and follows it through Sent, Working, Waiting for you (with Claude's question and answer buttons only you can click, once, for the question they were drawn for) and Done or Failed, with a Jump button, what Claude is doing now, and how long it took. A newer hand-off becomes the card's task and older ones sit under Your other tasks; a hand-off that could not go in says why ("Not sent: ..."). A task for a busy window can wait if you say "I approve waiting" (or click its step): it shows "Queued" and goes in only once that window's Claude is free, never into another window; at most five wait, up to 12 hours (also after a restart, when they wait for your click on Keep waiting), and Drop it removes one. A task that stayed done without Helm seeing it work counts as done after 30 seconds. A finished task says "Task done" (or "2 tasks done", "Task stopped on an error") quietly with one chime. Nova hears only the task's id, never its text.
- Plans: ask Nova for something of several steps ("get helm ready for a release") and Helm plans it on a Plan card (at most 8 steps, in Helm's own words, each Safe or Asks first, steps you can leave out; only your request and the list of Helm's tools go to Google, as one request). Nothing runs until you approve with a click, Enter or "I approve running the plan"; a step that asks first waits for its own Run this step or Skip it (a delete, a Ctrl+C or a git pull or switch shows exactly what it will do on the first click and does it on a later one; a replace opens its review; a Claude step shows everything it will tell Claude), Stop after this step ends the plan, and a step that fails or takes over a minute stops it.
- Ask Nova to run a command ("run npm test in api") and it waits on a "Before it runs" card: the exact line, the terminal, its shell, the folder, the branch and a pill saying whether it only reads, runs something, or deletes, ends or changes the system. It runs in that terminal as shown, never in a Claude window, only after you click Approve, press Enter on the card or say "I approve running"; its output shows on the card and Stop sends Ctrl+C. If the terminal got busy or closed, Helm types nothing and says so; a command over 500 characters is cut and the card says so. A script she starts ("run the build") shows on the card as it runs, with Stop, and starts at once. Ship by voice ("ship helm") shows the drafted commit message (editable) and changed files on such a card: Commit commits and pushes nothing, then Push... opens its own card, and each needs its own approval; if the changes changed meanwhile, the card shows what is there now. Nova's plan and command cards can only be approved by you (a click, or Enter inside the card; Esc cancels); a card waiting for approval takes the focus only when you have not typed for 2 seconds and nothing else is open, otherwise its chip waits in the dock with a gold dot.
- Nova reads a terminal's error when you ask ("what's this error?"): the Error card shows the last output (at most 60 lines since your last Enter) on the left with the cause in gold and a dotted pointer to the line in your file, her explanation and suggested fix on the right. Send to Claude pastes the error, explanation and fix into the project's Claude window (or opens one) without pressing Enter; Copy and Copy the fix copy the text or just the fixed line. File lines are read on your PC and never sent to Google.
- "What Claude did" card: ask Nova what Claude did in a window and she sums up its last turn with the test result as a green and red bar and the files it changed with line counts; a file opens its changes below it (read from git on your PC, never sent to Google). Jump to brings the window forward and Copy copies the summary. Only you can press Copy on Nova's cards.
- Nova's digest: when you come back after 5 minutes away, a purple chip says what happened meanwhile ("Good morning" after the night): Claude sessions that finished, failed or wait for you, CI runs that changed, deploys and scheduled jobs. A count opens its rows, a row brings its window forward or opens the run, and a waiting question shows answer buttons only you can press. Ask "what happened while I was away?" to open it; she says only the counts. It lives in memory and starts empty after a restart.
- When a Claude session finishes or stops on an error, Helm tells you quietly: one chime, a green glow on the digest chip and the NOVA AI button, and a short line with the window's name (several at once make one chime and one line, "4 windows finished"). Nova says it in a talk once she is free and you have been quiet for 10 seconds, or in one line outside a talk if you choose Speak; she only hears the window's name and fixed words, never what Claude wrote. Due reminders and timers are said aloud too (one that came due while Helm was closed is said at the next start if under 10 minutes late); a timer or reminder also chimes and, when Helm is out of sight, shows a Windows notification if Settings > Notifications is on. Settings > Nova has "Tell me when it is done" with its own Nothing / Chime / Speak choice for Claude finished, Claude failed, Claude needs you, CI and deploys, and Timers and reminders (Nova can tell you when a project's check or deploy ends), plus the chime, do not disturb and quiet hours (22:00 to 07:00 by default), which hold the chime and voice but not the glow and digest. Ctrl+Shift+; turns the chime on or off from anywhere (changeable in Settings > Keyboard shortcuts).
- Nova's to-do pad and timers, by voice or by hand: to-dos with Send to Claude per item and an optional Markdown file, timers and reminders; open them without talking from Nova's menu or the dock's menu ("To-dos", "Timers and reminders"). The dock shows them as chips that open into cards you can move, resize, pin, reorder and hide; a pinned to-do list keeps its chip after a restart.
- Nova works with your files and projects: find files or folders by name, find text in files (both also show in the search bar), open a file in Preview, Edit or Diff, create a file ("create a new file test.txt") or folder (made in the folder you name or else the project of the front window, then shown and selected in the sidebar; she never writes over anything), move, copy, rename or delete, open a terminal or Claude in a project ("open a terminal in helm"), reopen the window you just closed, clear a terminal or stop what runs in it, pull a project or switch its branch (both ask first), pin a file, copy its path, show it in Explorer, show its diff, open what you had open last, play your videos and audio (pause, jump, speed, loop, frame step, mute, next or previous, two side by side), scroll the sidebar, a PDF, the search results or Settings and say where she is ("Page 4 of 12"), and list a folder's files. She knows a project's scripts ("run the build", "start the dev server", "which servers are running?", "open it in the preview"; scripts start at once in a terminal you can see, stopping a server asks first), reads git ("what's left to push?"; "commit and push helm" reads you a one-line message and pushes once you approve, or "let Claude push it") and Helm's machine numbers ("why is my PC slow?"). Her tool list is about 11% shorter than before, so a talk costs a little less of the free daily Gemini use.
- When Nova acts, you see it: a thread of gold dots runs from her to the window she means (its edge glows; with several candidates each gets a numbered thread so you can answer by number), to the Claude window while your words go in (then a shimmer once Claude starts working), to the search bar as results arrive (each gets a gold ring), to a file's row and the target folder when she moves or copies files (the row slides into the folder; a copy slides a see-through twin), and to the Recycle Bin when she deletes (she becomes a small black hole that swallows the row). Closing windows breaks each into gold dots that fly into her. When something she tried does not work her dots drift apart, turn warm orange and gather back into gold. All of it follows the action (nothing is held up), starts at the NOVA AI button when she is hidden, and with reduced motion becomes a short glow or fade.
- What Nova did: right-click Nova (or the NOVA AI button) and pick it to see this talk and the last one in a glass panel on the right side of the screen, beside the cockpit: what she heard, what she answered, each action in plain words with how it went (done, waiting for your approval, or failed and why), and when her microphone was paused. Hebrew reads right to left; Copy puts the talk on the clipboard as plain text, Clear asks first. It is kept in memory only, never saved or logged. Nova's right-click menu (also on the button, the menu key or Shift+F10): start or end a talk, Minimize or Break NOVA out, show what you and Nova say, Wake on Hey Nova and Nova settings.
- Nova does what you ask more reliably: when she answers without doing it, she gets one quiet reminder to use her tools (never for a question or small talk, while she waits for approval or after a goodbye); "copy" keeps the original, "continue my last Claude conversation in helm" resumes it, and "how do I open a terminal?" gets words, not a terminal. She finds a Claude window by the id from the window list, uses the front one when none is named, and answers within Helm's 30 seconds even for long actions (they go on in the background).
- Replace in files: Search in files (Ctrl+Shift+F) has a Replace field; press Review (or Enter) to see the files on the left, each with a tick and a count, and Before and After side by side with the code around each change, one tick per changed line. Untick what should stay; Apply counts what is ticked ("Apply 21 changes in 6 files"). Files that cannot change (read-only, not plain text, with unsaved edits in Helm, or inside .git) are listed under "Cannot change" and never written; a file that changed on disk after the review is left alone and named. Undo puts every file back exactly as it was (as long as you did not change it since) until the next replace or until Helm closes. Esc goes back to the matches. Nova can do it ("replace getUser with fetchProfile in helm"): she opens the review and replaces once you approve for exactly the lines ticked ("I approve replacing") or click Apply; "undo that replace" puts it back. Works in the demo on its sample files.
- Clone from GitHub: right-click a folder and choose "Clone from GitHub here...", press Ctrl+Shift+I on a sidebar folder, or paste a repo (owner/repo, a GitHub link or a `gh repo clone ...` line) outside a terminal. Three steps: Repository (type, paste or pick one of your repos; Helm checks it on GitHub as you type and offers the closest of your repos), Destination (the full path, the folder name, Change folder...; Helm warns before cloning into a folder that exists or inside another git project and offers a free name or the folder beside it) and Clone (percentage, speed, time left, with Cancel and "Do it in background", which becomes a button in the bottom bar with a spinning ring). When done: the new folder's path, files, size and branch, and Open Claude here (Enter) or Open terminal. When the highlighted folder is itself a git project, Ctrl+Shift+I and a paste clone beside it. Enter moves to the next step and Esc closes the dialog (while cloning it keeps running in the background). It uses your GitHub login (`gh`), so private repos work; when gh is not signed in, the dialog offers to sign in.
- Find in a terminal: Ctrl+F (or the search icon in its title bar) opens a strip to find text in its output, with match case (Alt+C), regular expressions (Alt+R) and a jump between error lines (F8, Shift+F8), which also show as red ticks on the scrollbar. Send output to Claude sends everything since your last Enter to the project's Claude window as a paste, without pressing Enter (it waits up to 30 seconds while Claude works and is refused while Claude asks you something; with no or several Claude windows a menu lets you pick one or open a new one); Copy output copies the same text. Works in the demo too.
- Settings > Appearance has a Link flow choice: the moving dots on the lines between linked windows run smooth (as before), at 20 frames a second or at 10. The fewer-frames choices look nearly the same and use far less CPU while Helm sits idle.
- Full screen: F11 gives Helm the whole screen, from anywhere, a terminal included. The top bar slides away and comes back while the pointer rests at the top edge (during a talk with Nova it stays). F11 again or the top bar's restore button leaves it and the window is as before; Esc does not leave it. It is also at the end of the board's right-click menu, Nova can do it ("go full screen"), and in the demo it is the browser's full screen.
- The sidebar can be hidden completely: Ctrl+Shift+B (changeable), or Hide sidebar in the right-click menu of the sidebar and the rail, takes the sidebar and the rail away. Rest the pointer at the middle of the window's left edge and a small arrow appears; a click on it, Ctrl+Shift+B or Ctrl+B brings the sidebar back the way it was. Helm remembers it across restarts, Nova can do it, and Show in sidebar and a Ctrl+click on a folder link in a terminal bring a hidden sidebar back first.
- The shell menus list what is installed: besides PowerShell 7, Windows PowerShell, Command Prompt and Git Bash, Helm now finds Nushell, MSYS2, Cygwin, every WSL distro as its own entry, and Visual Studio's Developer PowerShell and Developer Command Prompt. It looks at every start and when Settings > Shells opens (a Detect again button covers a shell you just installed). If your default shell was uninstalled, new terminals use the first one found and Settings > Shells says so.
- Word wrap in file windows: long lines in a text or code file wrap to the window's width and every line keeps its number beside its first row. The Word wrap button at the top of the file (or Alt+Z) turns it off and on for all open files, and Helm remembers it.
- Right-click a folder in the sidebar (or empty sidebar space) and pick New file: an empty "New file" appears with its name ready to type.
- Nine new shortcuts, changeable in Settings > Keyboard shortcuts and working from inside a terminal: Ctrl+Shift+F6 folds all windows (again unfolds them), Ctrl+Shift+L opens the recent Claude sessions, Ctrl+Shift+K the front window's git menu, Ctrl+Shift+O this project's mockups, Ctrl+Shift+S Ship, Ctrl+Shift+P the dev servers, Ctrl+Shift+E moves the keys into the sidebar file list, Ctrl+Shift+U talks to Claude in the front window (the app), Ctrl+Shift+Q talks to Nova. Fixed keys that act in one place: in a peek or file window Alt+1, Alt+2 and Alt+3 pick Preview, Edit or Diff, Ctrl+Enter pins a peek and Ctrl+O opens the file in its app; in the preview window F5 reloads and Alt+Left and Alt+Right go back and forward; Up and Down move through Settings' and the Control center's sections; Left and Right move through the cockpit's tabs. Space, K, comma, period, L and M control the video or audio preview in front even when you clicked its title bar or nothing at all, but never from a terminal, text field, the sidebar or a button.
- Hold Ctrl for half a second to see every button's shortcut on a small keycap (blue for Ctrl+Shift, green for Ctrl), with a legend of the colors; let go, press another key or click and they disappear. Settings > Appearance can turn it off.
- Pinning a peek with unsaved edits carries the edits into the window (an already open window of that file takes them too) instead of asking whether to save.
- (Docs) One roadmap: `docs/ROADMAP.md` holds everything still to build as Now, Later and Never; `docs/NOVA-ROADMAP.md` and `docs/TODO.md` are folded into it. `docs/NOVA-RESEARCH.md` and `docs/NOVA-VS-OTHERS.md` study two other Gemini Live assistants and compare Nova with them.
- The demo's talk with Nova goes on to show an invented to-do and ten-minute timer, a linter error explained on the Error card, What Claude did in nebula-app, a plan ("Get nebula-app ready for review"), a command ("Run git status in orbit-api") you approve, the 5-hour limit, a task sent to the demo's Claude, and the digest of an invented night.

### Changed
- The profile stickers on the Memory card are bigger, two to a row.
- The dock at the bottom (Dock: Center) now sits in the middle of Helm's window instead of the middle of the board, so it no longer shifts when the sidebar opens, widens or folds. When the sidebar is wide or the window narrow, it stays inside the board instead of running under the sidebar. Hiding or showing Nova's chips then glides the dock to its new place instead of making Nova's button jump.
- Resting on a project card in the sidebar dims the other windows only when that project has windows open. A project or folder with nothing open no longer fades the board.
- A click on one of Helm's questions (a dialog such as "Forget this note?") no longer folds Nova's open cards.
- Development builds of Helm keep a record of each Nova talk (what was heard, what she said, her tool calls and answers) in `Helm-dev\logs\nova-talk-<date>.log`, to investigate talks that go wrong. The installed app never writes it.
- In the dock's windows bar, the summary ("All idle", "2 working") and the window buttons now sit at the left of their space (Files, Layouts and Drift stay at the right), and the window in focus is always the leftmost button. The shortcut numbers do not move: each button's tip still names its own.
- Each project group in the Claude list folds on its header (click, or Enter or Space), and Helm remembers which. A search still counts the matches inside a folded group.
- Nova's Answer and News cards are now one Web card: a feed of her web answers and news stories, newest first, with All, Answers and News filters, the story or answer on the right, and a dot on the Web chip while anything is unread. It opens by itself when you asked for something (a news request opens only the Web card) and keeps earlier results in the list until Helm restarts. After a web search Nova says the short version in a sentence or two and never reads the results out.
- The project status card (rest the pointer on a project card) is redesigned to lead with status: tiles for CI (failed ones show the step, the first error, Open logs and Ask Claude why), the live Netlify site, each PR and the release, then the changed files with Ship. Click a tile to open its page.
- The Claude list (Drop a folder for Claude) groups recent sessions by project: the project used last comes first and the newest session first inside each. A project with a few sessions shows its name and a count; a search hides groups with no match.
- A project's drawer shows its changes in two boxes: Changed files (edited, added or deleted) and, in green, New files (files git has never stored). Each box shows only when it has files.
- Starting Drift hides the sidebar completely instead of folding it to the rail, and stopping brings it back (unless you showed it yourself meanwhile). With the bar docked, the boat stays on the water above the Nova hub.
- Nova's hide and show are now called Minimize and Break NOVA out: her right-click menu says Minimize while she is on the board and Break NOVA out while she rests in the dock, and the Ctrl+Shift+Y shortcut reads "Minimize Nova or break her out". She understands "minimize yourself" and "break out". Minimizing no longer ends a talk (the captions show under the NOVA AI button), and Ctrl+Shift+Q no longer shows a minimized Nova. Her dots stream into the NOVA AI button and back out (reduced motion: a fade).
- Every button, light, card and row shows Helm's own dark tooltip when you rest the pointer on it (the one the NOVA AI button already had), instead of the plain white one. A control with a shortcut shows its keys as key caps, and a shortcut you change shows its new keys at once. The tooltip sits below the control (above it near the bottom of the window), never under the pointer, shows after half a second and then at once as you move to the next control, and goes away when you click, scroll or press a key.
- The Fleet Deck lists the sidebar folder in the old tree's order: a group folder sits among the projects by its name and loose files stay at the bottom. Projects with a window open move up under Open, by name, and go back when their last window closes; a group whose projects are all open shows no header.
- The cockpit's button in the bar says "Cockpit" next to its icon, in the look of Needs you, Running and Ship.
- "What Nova did" opens on the right side of the screen, in the cockpit's place and size, wherever Nova is; with the cockpit open too it stands just left of it.
- New defaults for what Nova tells you: nothing when Claude finishes, a chime when Claude stops on an error, Nova says it when Claude needs you, nothing for CI and deploys, and Nova says it when a timer or reminder is due. Each can be changed in Settings > Nova, where the chime switch now lives (it left Nova's right-click menu).
- Settings > Nova API: your Google AI keys, the web search key and today's Gemini use moved there from Settings > Nova (opening it at a group puts the focus on that group's title); the Google AI keys section is gone, and the Settings search finds the keys under Nova.
- Ship now pulls, commits all and pushes in one go. Run here commits all your changes (with your message), pulls what is new with `git pull --rebase` (a new Pull step, skipped when origin lacks the branch), then pushes. If the pull stops (a conflict, for example), Ship runs `git rebase --abort` so nothing is left half done (your commit stays, nothing is pushed), shows what happened, and the failed step offers Hand to Claude next to Retry. Hand to Claude asks Claude to "pull the latest changes, commit all changes, then push"; nothing is ever force-pushed.
- The preview window's Mockups strip shows one round at a time: a button at the top right ("Round 58, latest") opens a menu of rounds, newest first, with time and count. A new round switches the strip to it and says so ("Round 59 just came in. Showing it."); a mockup you picked in another round stays picked (Send to Claude names its round, and an orange dot marks it in the menu). Send to Claude stays at the bottom, in view.
- Terminals use much less memory when a lot of output pours in (output reaches the page as raw bytes): in a 10-minute test with four terminals at full speed, Helm peaked at about 1.2 GB instead of 2 GB.
- A click on Talk in a Claude window while Nova is talking ends her talk and starts your dictation right after.
- Ctrl+Shift+S now opens Ship everywhere, the editor included; Ctrl+S still saves.
- Double-clicking empty space on the board opens a Claude window there (in the sidebar folder) instead of a terminal, and right-clicking empty space lists "Claude here" first, above the shells.
- Every control and menu item with a shortcut shows its current keys (the bar's right-click menu, window lights, the bar's window buttons, the sidebar, rail, top bar and cockpit buttons, Drift, Nova, the board's "Claude here", the sidebar's Paste), and Settings > Keyboard shortcuts lists every key Helm has (picture, video and audio keys, the tour's arrows, terminal keys, holding Ctrl). A shortcut you changed whose keys now belong to a newer Helm key (for example Alt+1 to 9) goes back to its default, and Helm says so once.
- The log no longer records file and folder names or paths for the sidebar's file actions: each line keeps the action, the count and the time, and a failed action says it failed without its reason. Helm's log notes which of Nova's settings changed, never the voice, personality or devices picked.

### Removed
- The bar can no longer float: Float the bar, Dock to the edge, Reset bar position, the bar's grip and resize corners, and Nova's floating dock edges, tab and snap outline are gone. A bar you had floating comes back docked at the bottom.
- Double-clicking a folder in the sidebar no longer opens Claude there. Use the folder's right-click menu or drop it on Drop a folder for Claude.

### Fixed
- Clicking inside a mockup, an HTML preview or a dev page now brings its window to the front; before, only its title bar or edges did.
- Ctrl+Tab and Ctrl+Shift+Tab (or your own keys for Next and Previous window) now work while the keys are inside a mockup, or an HTML preview with scripts running. A dev server's page, and a preview with scripts off, still keep their keys: click the title bar first there.
- Nova no longer answers twice when a web search goes wrong. She often cut a search request off halfway (and said the rest aloud, like ",tool:web_search}"), or asked for the search by a name Helm did not know; each of those failed, she answered the failure, then answered again after trying once more. Cut-off requests are now completed and run, and the search by its own name runs too.
- Saying "stop" over Nova now cuts her off within the first seconds of a reply too. Helm used to wait until its echo canceller's own estimate counted as ready, which took up to 7 seconds, though it was already taking her voice out of the microphone; now it also trusts the canceller once it sees it working (after 1.5 seconds of her voice), and stays strict in a room where her voice still leaks through.
- After you tell Nova "stop", nothing more of that reply runs: a card she was about to open stays closed.
- Nova no longer repeats her answer after a card call that failed on its form: Helm now accepts the common slips (the card's fields wrapped in its name, the news list under "news" instead of "stories", a call that names no card but whose fields are named after one, a code fence, a trailing comma, text encoded twice), the search result now spells out the news card's fields,, and when a call does fail on its arguments she is told to fix it and send it again before saying anything.
- Nova no longer does the same thing twice. When she acted before Helm had the words of your request, Helm thought she had done nothing and told her to try again, so she did it a second time. A call that repeats the one she just made, in the same request, now gets the first answer instead of running again (steps you may want twice, like next, previous or scrolling, still run). Each finished action now also tells her it is done, so she does not call it again.
- Nova now opens a card first and says the short version once afterwards, instead of speaking, being cut off by the card and then saying it again.
- Nova's Web chip always says "Web"; a notification dot shows while something in it is unread and goes away once all is read (the News chip used to say "1 new").
- The key caps in a long tooltip (Nova's hover tip) no longer break in the middle ("Ct rl", "Shi ft").
- Asking Nova for the news no longer opens an answer card besides the news reader, even when her first news call fails and is sent again.
- The dock size Large no longer ends up smaller than Normal when the bar is crowded.
- A development build of Helm now keeps its own settings, logs and browser data (in `Helm-dev`), so running one next to the installed Helm can no longer affect it. Its first start copies the installed Helm's settings and projects.
- Resting the pointer on a project card in the sidebar shows its status card again (branch, changed files, CI, the live Netlify site, PRs, changelog, with Ship and Ask Claude why).
- Right-clicking Nova while she rests in the dock now says Break NOVA out instead of Hide Nova. Minimizing her during a talk no longer leaves the dock's circle empty: she rests there inside its red ring.
- A folder inside a group folder that holds a git project of its own (like Tools\qwen) is now that folder's card in the Fleet Deck, so a window in it shows under Open and the sidebar follows it, also from a subfolder. A project made or cloned outside Helm gets its card without a restart, and a project that went away no longer stays as a card.
- Fleet Deck: a fast double-click on a card no longer opens a changed file from the drawer's strip that slid under the pointer; a card with a running dev server shows its port once and the server card stays open while you rest on the port; following the focused window steps an open drawer back to the project's own level when the window is at the project's root.
- Nova hub: the first terminal of a run ends above the docked hub instead of under it, and the window buttons show their full names again when the summary gets shorter instead of staying cut down to the glyph and number.
- With no Google AI key, a click on Nova herself on the board opens Settings > Nova API's keys; NOVA AI still opens the setup wizard at its key step.
- Nova no longer tells you about a Claude window you are already looking at: its "finished", "failed" or "waiting for you" gets no chime, glow, line or spoken words (it still shows in While you were away). A Claude window that has worked for over a minute shows as working again, one waiting for its background agents shows as working rather than finished, and a Claude question counts as waiting for you only while the window still shows it. Clicking into an HTML or dev preview no longer counts as being away from Helm.
- Nova's web search: what she found always opens (if she does not show it herself by the end of her reply, Helm opens the answer card with the results as sources, and an answer shown a few turns later keeps them); it runs even when she leaves the tool's name out; and the news reader's Open in browser works (and has white text on a darker background). With a free Google AI key she no longer drops to an older Gemini model when Google refuses web search on the two newest: she stays on the newer one without web search and Helm remembers it for the run.
- "What's left to push?" right after Helm starts, or while it is checking that project, waits for a fresh check instead of answering "nothing to push" from the old state.
- Nova's cards: a finished plan, command or task card closes with its X and its chip goes at the end of a talk; deleting a to-do that is not ticked reports nothing removed and deletes the one you named; a repeated call no longer makes a second identical timer; a card opened with the keyboard from its chip's menu gets the keys and the tab's gold dot goes once the last new chip is opened or closed; the dock no longer shows a gold dot at start for a chip that came back by itself.
- Nova's to-do pad says how to go on when its Markdown file is gone, Nova hears that nothing changed when the file could not be written, and Esc in the Send menu goes back to its row.
- Nova's answer card: only you can send a follow-up (she can no longer type into "Ask a follow-up" or press her suggested follow-ups), and a suggested follow-up you click stays off until Nova got it, so a second click cannot send it twice.
- A line Nova says aloud outside a talk waits while you dictate to Claude with Talk, so the microphone no longer writes it into Claude's prompt.
- The preview window that opens by itself when Claude saves a mockup is now the same window the mockup button in a Claude window's title bar opens (the whole mockups folder with the round chooser and Send to Claude, covering the board), not a new window for each round.
- A dev server you stop (from its card, the Servers tab, the right-click menu or by asking Nova) no longer stays listed as running with its port: Helm checks the ports again right after.
- Opening a file again right after closing its window now opens it. A terminal opened in the first second after Helm starts now starts a real shell in your folder instead of a demo shell that ran nothing.
- An answer you are typing or dictating (Windows voice typing, Win+H) in a Claude window's answer tray is no longer lost when a background agent finishes: the tray stays open while you are in its answer box, and if you clicked away your text is back when the question returns.
- In the demo, a Claude window whose task file was moved or deleted says the file is gone instead of failing with an error.
- A click on Talk in a Claude window no longer sometimes does nothing: a click it cannot take says why, the button no longer stays on "Writing" while Claude itself is processing, and a click released at the button's edge counts.
- Talking over Nova can no longer leave her silent for the rest of the talk, and a double click on NOVA AI (or Nova) no longer starts a talk and ends it half a second later. Nova refers to herself as a man with a man's voice and as a woman with a woman's voice (in Hebrew too), and not at all with a neutral voice.
- A voice or personality picked during a talk is really used (she switches after she finishes speaking; your own words for her personality switch her when you leave the box, press Ctrl+Enter or close Settings), not only after a restart.
- A click on a path in a terminal no longer opens that path's menu over the search bar when the bar was opened right after the click. A path with spaces in terminal output (like `C:\Work\Hotjar recordings Oct-Nov 2026 - by area.xlsx`) is now one link, also when it wraps or has dashes, instead of only the part up to the first space.
- A project whose folder was deleted, moved or renamed outside Helm no longer stays on the collapsed sidebar's rail with its old changes, branch and CI line; its chip goes within a few seconds (a project on a briefly unavailable network or removable drive stays).
- When Helm cannot read its settings file, changing a setting no longer replaces the file with the defaults: the change is refused and the file stays as it was.
- Alt+1, Alt+2, Alt+3 and Ctrl+O (and Ctrl+Enter in a peek) work in a file window reached with the window keys, the front file window when nothing has the keys, a peek opened from the Changes popover or a picture in a Claude window, and a window just pinned from a peek. The keys of a peek, file window or preview window no longer act on it while the Control center, Settings or a question covers it. Esc on the "Two sets of unsaved edits" question while pinning cancels the pin and keeps the peek with its edits. Fold all (Ctrl+Shift+F6) leaves minimized windows as they are.
- Key tips no longer appear when you press Ctrl while holding a mouse button, stay on their buttons when the bar changes size, and move once per frame while you resize.
- Nova finds git projects in folders the sidebar never opened, for opening Claude, project status and her other project tools. Opening "Claude in helm" (or a terminal in any project you name) opens it in that project more reliably.
- Nova's answers about her actions are clearer: she tells you where a toggle left things ("The sidebar is folded"), why an action did nothing, and why she cannot run a key that only works where you type or point. A cancelled delete is acknowledged and a note from something else is never taken for the answer. Approvals are stricter and friendlier: for two windows or files the approval must name one back ("2 windows" or "the items" counts from three on), "approval" and "I approved" count, the Hebrew "אל" alone (it also means "to") no longer cancels one, and "I approve run" or "I approve stop" count like "running" and "stopping". After Nova moved files out of a folder that was left empty, Helm no longer holds on to the rows.
- Nova presses Enter in Claude only if no menu came up after she typed, and when you call off "open Claude with instructions" while Claude is still starting, a note says the window is open and nothing was typed. Pressing Esc twice in a Claude window counts as clearing what you typed.
- Smaller fixes: a folder search by Nova shows that folder's files in the search bar; if Helm's list of Nova's actions is refused she still starts and can talk; clicking a heading near the end of a Word document's outline keeps it marked; Nova's shapes are ready before her first change of shape; the preview window's Back, Forward and Reload buttons tell screen readers their keys; Nova can bring a watch window to the front by its id, and "window 9" with fewer windows says so.

### Security
- A folder's name can no longer run a command when a terminal opens in it. Command Prompt, Windows PowerShell and the Developer shells used to get the folder inside their start command, so a folder named like `a&calc` ran what the name said. Every shell now simply starts in the folder.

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

## [0.8.0] - 2026-11-29

Artifact version 26 (the artifact is not republished with this release).

### Added

- Project rows and rail chips show the remote side of each project: small dots for CI (GitHub checks), the live Netlify site, your PRs (from the repos in `~/.claude/watch/repos.json`, such as winget) and an amber one when the changelog has not kept up. A dot spins while something runs. The changes popover gets a Remote section with the details: the failing job, step and first error, Open logs, Ask Claude why (types the question into the project's Claude window, opening one if needed) and a refresh. It uses `gh` and netlify-cli as you are already signed in, checks only active projects and only while Helm has the focus (every 3 minutes, every 45 seconds for 20 minutes after a push), and logs counts only.
- Mockups open themselves: when Claude (or any working terminal) writes an HTML file into a project's `mockups` folder, Helm opens the preview window on it and lists it in the Mockups strip. A window already showing that folder is reused and switches to the new file. Files that change while nothing in the project is working (a git pull, an editor) are left alone.
- A mockup button (four squares) on each Claude window's title bar, next to the bell. One click types a request into that Claude: three different HTML mockups of what you are working on, saved as new `roundN-<topic>.html` files in the project's `mockups` folder, with no app code changed. Helm then opens them by itself.
- The sidebar follows the window you focus: a terminal or Claude window selects its folder in the tree (opening the folders above it), and a file window selects its file. Only inside the sidebar's folder, and it never clicks, focuses or peeks anything. A target button next to + in the sidebar header switches it off and on; the choice is remembered (on by default).
- Paths in terminal output are links: point at one that exists (a Windows path, `~/...` or one relative to the terminal's folder, with or without `:line`) and Ctrl+click opens it (a folder is shown in the sidebar). Right-click gives Open, Pin to board, Show in sidebar (inside the sidebar's folder), Show in Explorer, Copy path and Open its folder in a new terminal. Programs and scripts (`.exe`, `.msi`, `.bat`, `.ps1` ...) ask before Open runs them. Only the line under the pointer is read, and paths are never logged.
- Paste a picture into a Claude window: with a screenshot or copied image on the clipboard, Ctrl+V saves it as a PNG in Helm's temp folder (`helm-paste`, cleared after a day) and types the file's path, which is how Claude Code takes an image. Only Claude windows do this, and text on the clipboard always wins (a spreadsheet or web page copy pastes its text).

### Fixed

- The Mockups strip listed only the first 12 files of a folder, so the newest mockups of a long-running project (round 13 and later) were missing. It now lists up to 80.
- The end-to-end tests launch the app again: the installed WebView2 (158) ignores the `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` variable they relied on, so the test window now carries its DevTools port and keep-drawing switches in its own config (`e2e/tauri.e2e.json`, test builds only; the shipped app is unchanged).
- Remote marks: PRs are found for project names with dashes (sh-overwolf), a CLI notice before its JSON no longer hides the answer, a GitHub remote through an ssh host alias (`github.com-work:owner/repo`) is read right, a signed-out netlify-cli is noticed once instead of being asked every poll, and the popover's refresh tries a tool again after you sign in. A refresh while a check runs says "checking" and runs once that check ends. A push is only counted on the same branch, and only polls while Helm has the focus. The Netlify row and mark say what is live ("build skipped", an older commit), and rows without a page to open are no longer links.
- Two end-to-end tests no longer fail when the machine's keyboard layout is Hebrew during the run (injected Ctrl+R and Ctrl+V reach the console as the letter on that key; real key presses work, checked by hand): they say so and skip. A Rust test that needs a deny rule to hold skips when Helm's tests run elevated.

### Changed

- The promo video is re-cut: 11 short scenes (about 2:55) with on-screen text, shown in a maximized 1920 x 1080 Helm. It now shows the shell menu (right-click the board), dragging a folder onto Claude, and the connecting lines when windows open. The script is in `video/script.json`; the recorder and the narration (`video/narrate.mjs`) read it.

## [0.7.0] - 2026-11-29

Artifact versions 15 to 26 (the artifact is not republished with this release).

### Changed
- Helm desktop app: an HTML file's preview now loads the files in its own folder and below: its CSS files, images, fonts, audio and video, and its script files while Run scripts is on. So a page with a separate `style.css` or an `img` folder shows as designed. Nothing loads from the internet (web fonts and CDN styles still do not), nothing outside the page's folder, and no other kind of file.
- Window links follow folders: a file or terminal is linked to the terminal whose folder holds it (the deepest one), and opening a terminal in a folder links the files and terminals already inside it. A window whose folder has no terminal is not linked, instead of linking to whichever window was in front.

### Added
- A search icon next to "Files" in the sidebar: click it to find a project folder by name. The list narrows to matching top-level folders as you type; Escape closes it and shows everything again.
- Hidden files and folders (names starting with a dot) always show in the sidebar; the "hidden" checkbox is gone.
- The machine strip (CPU, GPU, VRAM, GPU temperature) moved from the top bar to the bottom left of the sidebar, above the Claude section, in the app as before outside it.
- The collapsed sidebar (the rail) now shows only projects in use: one with a window open, an unsaved edit, uncommitted changes or commits not pushed. Other folders no longer get a chip.
- Resizing a terminal window no longer flashes: the terminal refits in the same frame as the drag, so its text is repainted before the frame is shown.
- Video plan (`docs/VIDEO.md`): why Helm exists, how it differs from VS Code, WebStorm and Antigravity, the features to show, and a 3-minute script with narration and shots. `video/record.mjs` records the whole video from the demo page (demo data only) and adds the narration.
- An end-to-end test that Ctrl+C, D, R, V, L and Z in a terminal send their control characters when the keyboard is on the Hebrew layout (in the app and the demo). Checked by hand too with real key presses on the Hebrew layout: reverse search (Ctrl+R) and paste (Ctrl+V) work in PowerShell.
- Resize a window from any of its four edges or four corners, not only the bottom-right one, with the matching cursor. The left and top edges move the window so the opposite side stays where it was. While you resize, a small label next to the pointer shows the size, for example "840 × 520".
- The orange button now minimizes a window all the way into its button in the bottom bar (a file window goes into Files), with a quick shrink into the button. The window is not drawn at all while it is down there, but its shell keeps running and keeps its output. Its button looks dimmed with a small mark under it; click it to bring the window back to the same place and size. Ctrl+Shift+D does the same from the keyboard (change it in Settings > Keyboard shortcuts), and the bar's right-click menu has Minimize. A Claude window that needs you while minimized still shows on its button and in Needs you, and Ctrl+Shift+J brings it back. Arrange leaves minimized windows alone and their links hide.
- Dev servers (round 11, the three designs you picked, combined). Every project's chip on the rail and its row in the sidebar show a live green dot with the port while its dev server runs (orange while it starts). Rest on the dot for the server's card: what it is (Vite 6.0.3, Next.js, Astro, http.server), its address and uptime, the last lines of its log, Open preview, open in your browser, Restart, Stop, a QR code for your phone, and Kill port with the process that holds it.
- Servers, a fourth tab in the cockpit (Ctrl+.): every dev server across your projects with its live log, local and network addresses, QR code and actions, plus Other ports: servers that run outside Helm (a node left over on 8080, say) with their program, command, folder and Kill. Kill always asks first and names the process; it never ends Windows' own processes, services, other users' programs or Helm.
- Starting a dev server: right-click a project for Start npm run dev (and its start, preview or serve scripts, with the project's package manager), or python -m http.server for a folder with an index.html. It runs in a terminal window in the project, so its log is a real terminal. Servers you start yourself in any Helm terminal are found too, from what they print (Local: http://localhost:5173/, Serving HTTP on ...). Restart presses Ctrl+C and runs the command again (answering "Terminate batch job" for you); Stop presses Ctrl+C and, if it is still running a few seconds later, ends what holds the port.
- The preview window: a page from localhost on the board, at phone (375), tablet (768) or desktop size, rotated if you like, with back, forward, reload, an address bar (pages on this PC only), reload on save (a file in the project changes, the page reloads), open in your browser, and a server picker. When its server stops, the window says so and offers Start; it loads the page again once the server is back. A button shows or hides its side strip, and Helm remembers your choice: Mockups (thumbnails of the HTML files in the project's mockups folder or any folder you choose; click one to see it full size, click again to pick it, then Send to Claude types your pick into the Claude window that made them, or another one you choose), Phone (a QR code of the network address; a Vite or Astro server that only listens on this PC offers Restart with --host instead) and Server (its log and actions).
- Safety of the preview: the page runs in its own origin (localhost, never Helm's), inside a script-free wrapper, sandboxed without top navigation or pop-up dialogs, and it cannot reach any of Helm's commands or read a terminal's output (Helm's tests have pages try). HTML file previews can no longer reach a dev server either. Mockups and their thumbnails show with scripts off in the thumbnails and no network.
- Ports are only looked up while the Servers tab, a server card or a preview window is open, and only while Helm is in front (every 3 s in the app, every 10 s in the Claude app); the dots on the rail come from the terminals and cost nothing. The log gets ports, counts and times, and an address as host and port only.
- End-to-end tests for dev servers in the app (a real server in the test folder, a server left running outside Helm, a page that tries to reach Helm's commands) and the demo, and Rust tests for the port table, matching a process to its project and terminal, and the addresses Helm opens.
- Window and layout shortcuts, from the board and from inside a terminal: Ctrl+Shift+A opens a Claude window, Ctrl+Shift+X closes the front window, Ctrl+Shift+H folds it and Ctrl+Shift+Enter fills the board with it (again to undo), Ctrl+Shift+] and Ctrl+Shift+[ go to the next and previous window, Ctrl+Shift+1 to 9 jump to a window in the bar's order, Ctrl+Shift+F1 to F5 arrange the windows (grid, side by side, stacked, cascade, focus) and Ctrl+Shift+. goes to the cockpit's Needs you list. They go by the key's position, so they work on the Hebrew layout too, and the keys a terminal needs (Ctrl+C, Ctrl+R, Ctrl+A, Alt+B and the like) still reach the shell.
- Changing shortcuts: in Settings > Keyboard shortcuts, click the keys of a window, layout or Needs you shortcut and press new ones. Escape cancels, Backspace goes back to the default and Reset all restores every default. Keys another Helm shortcut uses are refused with its name; keys a terminal needs are kept with a warning and stay the shell's inside a terminal. Your keys are kept after a restart.
- Closing asks first when something is still running: Ctrl+Shift+X on a Claude window or a terminal running a command, and the close button on a Claude window that is working ("Close <name>? It is still running.", Close or Cancel).
- The editor's own keys (Ctrl+Z, Ctrl+Y, Ctrl+X, Ctrl+C, Ctrl+V, Ctrl+A) and Windows' Ctrl+Esc keys cannot be taken by a shortcut, text fields keep their Ctrl and Alt keys, and saved shortcuts that are broken or clash are dropped when Helm starts. In a browser some Ctrl+Shift keys may belong to the browser; the Helm app gets them all.
- The machine strip (round 10, all three designs you picked, combined): four live sparklines in the top bar for CPU, GPU load, VRAM and GPU temperature (CPU and memory on a PC without an NVIDIA card). Click it for the Machine dashboard: six graphs (CPU, memory, GPU, VRAM, power, temperatures), the top processes by VRAM or memory with an End button (it asks first and never ends Windows' own processes, services or Helm), and GPU power limit presets (60%, 90% and the card's default, for long training or generation runs; it asks first, needs Helm to run as administrator and says so when it does not). CPU temperature is not shown, because Windows has no reliable source for it without an extra driver; the dashboard says so.
- The Control center (Ctrl+Shift+M, or the gauge button next to Settings): one sheet with Machine, Android, Scheduled jobs and Watches. Every section has a Window button that puts it on the board as a small window you can pin to a corner; closing the window puts it back in the Control center.
- Android: your connected devices (USB and Wi-Fi, with battery), wireless pairing (Helm keeps the name, address and port, never the pairing code) and one-click Connect for saved pairings, Build and install (runs gradlew installDebug in a terminal window), Install latest (the newest APK of the project, then starts the app), Logcat in a terminal window, and pulling files from the phone into the project's device-pulls folder. adb comes from PATH or the Android SDK; without it the section says how to get it.
- Scheduled jobs: one list of your own Windows scheduled tasks (not Windows' or other vendors' ones), project bots among them (tasks that run something inside one of your projects, like the job-hunter scans) and Claude Code's durable cron tasks, with the next run, the last result, Run now, Pause and Resume (asks first) and the log of the last run when the task writes one. Claude /loop tasks live inside their session, so Helm cannot list them and says so.
- Watches: run a command every few minutes (a PR's review state, a store review, a deploy) and get a ping, a badge and, while Helm is in the background, a notification when its output changes; see what changed, pause, check now, or keep one as a tiny tile on the board. Watches keep running while Helm is in the background; their output never goes into the log.
- End only ever ends what you picked: it refuses Helm, its window, terminal shells, anything Helm runs inside (such as Explorer), Windows' own processes, services and other users' processes, and it refuses a program whose child processes include one of those. Each process is checked again (its start time and name) on the handle that ends it, so a process id Windows has handed to a new process is never hit. Scheduled jobs only run, pause, resume or show the log of your own tasks, a stopped run no longer counts as failed, files pulled from a phone only go into a project's device-pulls folder and never over an existing file, the log never names a device address or a path for adb, and the CPU readings start fresh after Helm was in the background. If no NVIDIA GPU was found, Helm looks again a minute later (after a driver install).
- Machine, jobs and watches, smaller things: the process list updates its rows in place (no flicker, and a row you are about to click stays put); End and the power presets have Cancel selected, so Enter never ends a process or changes the GPU by accident; Run now asks first and names the command; a stopped run shows as Stopped; a slow watch never runs twice at once; the watch form says commands are kept in plain text, so no passwords or tokens there; Build and install and Logcat quote the device name in every shell; clicking the strip while the Control center is open closes the sheet and opens the dashboard. In the Claude app the machine view now runs PowerShell at most every 10 s and nvidia-smi only while the dashboard or the Machine section is open.
- The machine strip costs next to nothing: one light sample a second while Helm is in front (about 0.05 ms in the app), nothing at all while it is in the background or minimized, and the process list only while the dashboard is open.
- End-to-end tests for the strip, the dashboard, End, the power presets, the Control center, Android, scheduled jobs, dock windows, watches and sampling while Helm is in the background, in the app and the demo, with a fake GPU, a fake adb and a fake Task Scheduler so the tests never change your GPU or your tasks.
- Image previews (the "Quiet" design you picked): PNG, JPEG, GIF, WebP, SVG, ICO, BMP and AVIF open in a view that zooms at the pointer (wheel, pinch, + and -), pans with a drag that keeps its momentum and stretches at the edges, and switches between Fit and Actual size (double-click, F, A, or the floating capsule). The capsule also changes the backdrop (checkerboard, dark, light). The Inspector shows a navigator to move around the picture, its dimensions, file size, color and transparency, GIF frames, and every size inside an ICO (the largest shows first). SVG files show only as a picture, so nothing inside them ever runs, and their markup stays one tab away (Edit).
- Video and audio previews: mp4, webm and mov video, and mp3, wav, ogg, m4a and flac audio play right in the file view. A floating capsule has play, frame steps (comma and period) or 1-second steps, a timeline to scrub, speed (0.5x to 2x), loop, mute and volume; it fades away while a video plays. Audio shows a card with its time and a waveform you can click or drag to seek. The Inspector shows frame size, duration, measured frame rate and current frame, or sample rate, channels, peak and loudness.
- Large videos stream (desktop app): Helm plays them straight from disk in small pieces, so a file of several GB opens instantly and seeks anywhere without being loaded into memory. Each preview gets a private link that works for that one file only.
- Scrollbars: one quiet look everywhere (sidebar, file views, previews, menus, Settings, the cockpit panel, search results, dialogs, the board). They stay out of sight until you scroll or move the pointer to the edge, grow wider there so they are easy to grab, and fade when you stop. They no longer take room from the content.
- A slim minimap (38 px at the default text size) beside long code, Markdown, diffs, PDFs, Word documents and sheets: it shows the whole file small with the visible part outlined; click or drag it to move through the file.
- Project colors: every project in the sidebar gets its own color, the same one its rail chip has, and keeps it. Its row shows a small dot in that color and the folders inside it take the color too. Terminals and Claude windows working inside a project wear it on their border and their scrollbars, and a terminal's title, link lines and highlights take it too, so you can tell at a glance which project a window belongs to. The project chips in the Claude popover, the git popover, the cockpit and Ship use the same color. Border colors are adjusted where needed so each stands out clearly from the glass. Windows outside any project look as before.
- The Claude popover's "Recent sessions" and "Recent folders" fold and unfold with a click on their headers (or Enter and Space), and Helm remembers which are folded. While you search, a folded list shows how many of its entries match.
- Scrolling past the top or bottom of a list, a file or a panel pulls it a little with resistance (never more than a small step, however long a trackpad keeps going), and it springs back when you let go or scroll the other way (not with reduced motion). A list inside another one hands the scroll on to the outer one first, as before.
- With Windows' "Always show scrollbars" turned on (Settings > Accessibility > Visual effects), Helm keeps thin scrollbars on screen everywhere instead of hiding them.
- The demo has a sample of every new type in `docs` (an SVG badge, an animated GIF, an icon, a WebP, a voice recording and a short video).
- End-to-end tests for image, video and audio previews and for the scrollbars and minimap, in the app and the demo, including a 200 MB file that streams without the app's memory growing.

- Search, in one centered glass bar (the "Spotlight" design you picked). Press Shift twice to find a file by name anywhere under the sidebar folder: before you type it lists your recently opened files; as you type it matches loosely (letters may skip, as in "plcard" for PlayerCard.tsx, and "/" works for folders), with the matched letters highlighted, the file's icon and its project. Press Ctrl+Shift+F, or Tab, or start with "/" or "#", to search inside files instead: match case, whole word and regular expression (Alt+C, Alt+W, Alt+R), include and exclude patterns (such as `src/**, *.ts` and `*.test.*`), and where to search (everything, one project, or a folder: right-click it in the sidebar and choose Search in this folder). Results group by file with the matching lines and a count, a preview on the right shows each match in its file, and the bar says how many matches in how many files and how long it took. Enter peeks the file (a match opens at its line with every match marked, and Enter and Shift+Enter step through the matching lines), Ctrl+Enter pins it as a window, arrows move, Esc closes. Shift twice leaves a terminal or the editor alone unless you turn that on in the new Settings > Search; Ctrl+Shift+F works from a terminal too. The new shortcuts are listed in Keyboard shortcuts.
- Search is fast on large folders (desktop app): Helm keeps every file name under the sidebar folder in memory (about 23 MB for 300,000 files), built in the background when it starts, skipping `.git`, `node_modules`, build folders and files your `.gitignore` excludes, and kept up to date as files are created, renamed or deleted, without a restart. Each keystroke answers in a few milliseconds. The index is built a few seconds after Helm starts (or at once when you first open search) at background priority on half the processor cores, so it never slows your terminals; it also skips virtual environments, package caches, coverage and other generated folders, hidden system folders and, when the sidebar shows your home folder, AppData. Files that appear there later, or in Helm's own folders, stay out of it too, and a folder renamed only in letter case is followed. On a very large folder it stops at 2 million files or 128 MB and Settings > Search says so. Searching inside files uses ripgrep's own engine on every processor core, skips binary and very large files, shows results as they are found, and stops the old search as soon as you type on. Long result lists stay smooth: only the rows on screen are drawn. Installed through the Claude desktop app, Helm uses ripgrep when it is on the computer (otherwise a slower search with limits); the demo searches its sample files. Marking matches in the preview and the editor uses only what the search found, so a pattern that would be slow in the browser can never freeze Helm. What you type into search is never written to the log.
- Search: pressing both Shift keys together (left and right at once) no longer counts as Shift twice; a search in files that runs out of time says "Search timed out" instead of looking complete; and a search still running when Helm's page reloads or closes is stopped.
- End-to-end tests for search, in the app and the demo: Shift twice (and not from a terminal unless allowed), Ctrl+Shift+F, Tab and the prefixes, recent files, highlighted letters and projects, results and counts, peek at the line, pin, every filter, Search in this folder, typing fast, thousands of results, and files made, renamed or deleted outside Helm. Unit tests for the index (ignored folders, changes from the watcher, ranking, 300,000 files under 20 ms) and for search in files (case, word, regex, patterns, binary files, cancelling).
- The agent cockpit (round 7, all three designs you picked, combined): Helm now knows what every Claude window is doing. Each Claude window shows a status strip under its title bar (Working, Needs you, Finished, Failed), with the current task or todo item, the todo progress, the last tool line, the elapsed time and the context used when Claude Code shows it. When Claude asks something (a permission prompt, a menu, a question with numbered or lettered options, a yes or no, several questions at once), the window turns amber with a NEEDS YOU tag and an answer tray slides up inside it with the options as buttons and quick answers ("yes", "continue", "do it", "yes to all" for several questions, or your own pick for each); one click types that answer into that Claude (menus get the arrow keys and Enter, questions get the text and Enter). Helm never answers on its own.
- The bar: a waiting Claude's button turns amber; hovering any Claude button shows its status card (state, task, todo progress, last line, elapsed time, context); a click brings the window forward with a ping. The bar's summary says how many are working and how many need you. It never shows answer buttons itself.
- The top bar (in the browser version, a small capsule at the board's top right): a "Needs you" pill with the count (a click, or Ctrl+J, jumps to the next waiting window and shows "1 of 3"), Running, Ship, and the cockpit panel button. Ctrl+J stays the terminal's while a terminal has the focus (a new line in Claude Code, Enter in shells); Ctrl+Shift+J works there too in the desktop app.
- The cockpit panel (Ctrl+., which also works inside terminals, or the panel button): a glass panel on the right with three tabs. Needs you lists every waiting Claude with its answers; Running lists every Claude window, subagents Helm can read from the screen, terminals busy for over 10 seconds and dev servers (a terminal showing a localhost address), with elapsed time and Stop (Ctrl+C first; if it keeps running, Helm asks before ending it); Ship lists every project with changes.
- Ship: one action per project that follows its push convention. A sheet like Settings shows the branches (main, then merge into staging, and so on), every changed file that will be committed, a commit message field (a commit only happens with a message you typed), and a checklist that runs step by step with its output: changelog has an [Unreleased] entry (a warning, never a stop), fetch, the right branch, the command before the push where one is set (such as `npm run bump-version`), commit, push (twice where the pre-push hook stops the first push by design), merge into the second branch and push it, and a final `git rev-list` check showing "main 0 0" and "staging 0 0" in green. A failed step stops with its output and Retry. Push all ships every project with changes whose Claude windows are idle, one after another. Hand to Claude instead opens a Claude window in the project with "push". Ship never force-pushes and never discards changes. It opens from the cockpit's Ship tab, the Ship pill, and the Ship button in a project's git popover on the rail.
- Settings > Ship: the push conventions as a small table you can edit (project folder, branches, a command before the push, push twice), filled in from your rules: songhunt (master, then staging, with `npm run bump-version`), poc (main, then staging), aiemd_platform and home (main, then dev), ScalpelPDF (main, push twice), sh-overwolf, showcase and Rainmeter (main only). Other projects push their current branch.
- Notifications: when a Claude finishes, fails or starts waiting while Helm is in the background or its window is out of sight, Windows shows a notification (the desktop app; elsewhere a card in Helm), and its bar button pings. The bell on each Claude window's title bar mutes that window; Settings > Agents turns notifications off for all.
- Settings > Agents > Claude Code hooks (desktop app): optional, more reliable states. Install shows exactly what it adds to Claude Code's settings.json, backs the file up, and adds three hook entries without removing anything; Uninstall removes only those, again after a backup. The hooks write a tiny file per Claude window (its state and the time, never your prompts) that Helm watches. Nothing changes in Claude Code's settings until you click.
- The demo's Claude now behaves like Claude Code on screen: it works with a todo list, asks permission before editing, then asks a question, so the cockpit can be tried in the browser.
- Cockpit answers are safer: each answer button belongs to the question it was drawn for. Helm reads the screen again on the click and, if Claude is asking something else by then, types nothing and says "The question changed". Menu options are picked with their number key (as Claude Code does), never with arrow keys counted from an earlier highlight. Ctrl+J now moves the focus to the waiting window's tray, not to an answer, so Enter right after it answers nothing. A window known to be waiting only from the hooks (nothing to answer on screen) shows only Show.
- Notifications say only the project and what happened ("alpha needs you") unless you turn on Settings > Agents > Show the message in notifications.
- Ship starts over once a shipped project has new changes or commits (it shows "Shipped" until then), and Push all ships projects shipped earlier too. Push all checks each project's Claude windows again just before its turn, skips a busy one, keeps going after a failure, and sums up at the end; a Claude window that never started stops holding a project back after a minute.
- Ship's version bump (songhunt's `npm run bump-version`, or any "before the push" command with "version" in it) runs only when the version still matches origin's, and moves `## [Unreleased]` in CHANGELOG.md into a new `## [x.y.z] - YYYY-MM-DD` section (compare links too) in the same commit; without a Keep a Changelog file it warns.
- Ship's merge step refuses to switch branches over uncommitted changes, and says exactly what happened when undoing a failed merge or going back to the first branch does not work. Pushes may take up to 10 minutes, and the first branch is pushed with its upstream set, so Helm can tell when it has commits to push. The conventions table takes a full project path as well as a folder name (a path wins). Ship's git refuses more: pushes only with plain branch names (no deletes, prunes, all, mirror or force), `branch` and `remote` only to read, no git settings but one.
- Claude Code hooks: hooks left by a Helm in another place are reported ("installed for another Helm program") and Install points them at this one. A settings.json with a byte order mark is read; a symlinked one is written through to its target. Helm keeps at most 3 backups, with its own data (`%LOCALAPPDATA%\Helm\backups`), not next to Claude Code's settings. Uninstall leaves anything the user had (an empty `hooks`, empty groups) as it was. A `claude -p` started by a Claude in a window no longer takes over that window's state.
- A cockpit answer is bound to the exact command it was shown for: two permission prompts in a row with the same question about different commands (`rm -rf dist`, then `rm -rf node_modules`) are different questions, so the first tray cannot approve the second. A double-click sends one answer (the buttons turn off after the first click). No digit is ever typed into a shell after Claude Code has ended. After `/clear` the new Claude session takes the window's hooks over (a `claude -p` run inside a working Claude still cannot).
- Ship sets a branch's upstream only when it has none (a branch tracking another remote keeps it). The version bump's changelog step keeps the project's tag style in compare links (`v1.2.3` or `1.2.3`), adds no empty release section when `[Unreleased]` is empty (it warns instead), and still adds the section when the version was already bumped; the commit message field shows whenever a "before the push" command may create changes. Ship's git also refuses `commit --amend` and other commit options, fetch options such as prune, force, `--upload-pack` and `--refmap`, a checkout of anything but one branch, and writing `--output` files.
- Claude Code hooks: Install points every Helm entry in each event at this Helm (duplicates go), and Uninstall removes only the event lists Install created, so a user's own empty `"Stop": []` stays.
- Keep-alive Claude windows (every prompt typed there was just "hi") stay out of the counts and notifications.
- The cockpit costs less in the background: windows repaint only when something they show changes, the clocks stop while Helm is not focused, and the screen is read up to the cursor.
- Fixed (desktop app): Ctrl+C in a terminal now always stops the program running there. When Helm itself was started by a program that ignores Ctrl+C (a test runner, another tool's shell), every shell it opened inherited that, and Ctrl+C did nothing.
- End-to-end tests for the cockpit, in the app (with a fake Claude Code that logs every key it receives) and the demo: states, the amber bar button, the hover card, focus and ping, the exact keys each answer types, the Needs you count and Ctrl+J, the panel and its tabs, Stop, notifications and mute, installing and removing the hooks in the test sandbox's own Claude settings, and Ship on test repos with a local remote (both branches pushed, a failed step and Retry, the final 0 0 checks, Hand to Claude). Unit tests for the screen reader run on screens captured from Claude Code itself.
- Settings is now one sheet over the board, like System Settings (the "System Settings sheet" design you picked): sections on the left (Appearance, Terminal, Shells, Administrator in the desktop app, Logs, About and Keyboard shortcuts), the section on the right, and a search that finds the section with a setting. Every setting lives there: interface font, text size (a slider), Reduce effects, code font, terminal history, the default shell (Set default on the list of shells found), Start as administrator with Restart now (desktop app) or Run as administrator (browser version), Detailed logs, Open logs folder or Copy log, and Reset to defaults. About shows the version and the link to Helm on claude.ai. While the sheet is open the board behind it takes no clicks or keys (the window buttons still work), and a sheet that is closing can be opened again at once. Changes apply at once and are kept as before. Escape or a click on the dimmed board closes it.
- Keyboard shortcuts, the last section of Settings: every shortcut Helm has, grouped by App, Windows, Terminal, Files, Sidebar and Claude list, with key caps and a search (by words or keys, such as "ctrl+s"). Shortcuts that only work in the desktop app show only there. The list comes from the same table the keys are documented in, so it stays true.
- Ctrl+, opens Settings from anywhere, terminals included, and Ctrl+/ opens Keyboard shortcuts from anywhere but a terminal: in a terminal (Claude windows too) Ctrl+/ stays the shell's: it now reaches the shell as Ctrl+_, undo in bash (before, the terminal sent nothing for it). Neither does anything while Helm asks a question, or inside an HTML preview. Opened from the keyboard, the sheet shows at once; from a button it springs in. They work on the Hebrew keyboard layout too, and Ctrl+- still makes the text smaller on layouts such as German and Spanish, where that key sits where / is on a US keyboard.
- Helm desktop app: the top bar now shows the Fleet icon (sharp at any screen scaling and text size) before "Helm" and the ADMIN badge, then a Settings button and a Keyboard shortcuts button, each with a tooltip naming its key (also on keyboard focus). A double-click on these buttons never maximizes the window; the rest of the bar still does.
- End-to-end tests for the top bar and the Settings sheet, in the app and the demo: the bar's order, the ADMIN badge, the icon's sharpness, the buttons left out of the drag region and their tooltips, opening by button, Ctrl+, and Ctrl+/ (also from a terminal and on the Hebrew layout, not while a question is open), every section, Escape and the dimmed board, each setting applied at once and kept after a reload, the + menu without Set default, the shortcuts search, and a check that every listed shortcut has its key handler.
- File previews for PDF, Word, HTML, CSV, TSV and Excel files, in the peek and in pinned file windows, each with an Inspector panel on the right (the "Inspector" design you picked). PDF: the real pages, page x of y, zoom (fit width or actual size), page thumbnails in the panel (click one to jump), and search with every match highlighted on the page, Enter and Shift+Enter for next and previous, a count, and the matches listed with their context by page (Ctrl+F opens it). Word (`.docx`): the document read-only, with its headings as an outline you can click, plus words, author and date. HTML: the page itself in a locked-down frame with network, cookies, storage, forms and pop-ups blocked; scripts stay off until you turn on Run scripts (in the Helm app; in the Claude desktop app the switch stays off), and even then the page cannot reach Helm or load anything from the web. Pick a phone, tablet, laptop or full width. Files next to it (CSS, images) do not load there. In the desktop app the page is served from its own locked-down address, so Helm's own protections stay as strict as before. CSV, TSV and Excel (`.xlsx`): a table with a sticky header row and first column, column widths you drag (double-click fits), sort by clicking a header, "Showing 1,000 of N rows" with Load more, and, in the panel, the sheets, the columns with their types, numbers for the selected column (sum, average, min, max, or the most common values) and a filter. With the panel hidden, an Excel file's sheets show as tabs under the table. A CSV too large to edit shows its first 16 MB, and very wide sheets show their first 500 columns. Word and Excel files that would unpack to far more than their size are not opened (Open in its app instead), so one odd file cannot freeze Helm. Ctrl+I (or the panel button) shows or hides the Inspector, only while you are in a file window, never in a terminal, and Helm remembers it. Files over the preview limit (PDF 64 MB, Word 32 MB, Excel 24 MB) keep Open in its app, now on a card with the file's size. HTML and CSV files open on Preview, with Edit one click away; Markdown and images work as before. New file icons for Word (blue W), Excel (green XL), CSV (teal CV) and TSV. The demo has a sample of each in `nebula-app/docs`. The viewers (pdf.js, mammoth, read-excel-file) load only when such a file is first opened.
- End-to-end tests for the previews, in the app and the demo: PDF pages, thumbnails, zoom and search, the Word outline, the HTML sandbox (scripts blocked by default, and no access to Helm even with scripts on), CSV quotes, sort, column resize, Load more and filter, Excel sheets, Ctrl+I, the size limit, and no console errors or blocked loads.
- Sidebar: select many files and folders, as in Explorer. Ctrl+click adds or removes a row, Shift+click selects every visible row from the last one you clicked (across folders too), Shift+Up and Shift+Down extend the selection, the arrow keys, Home and End move through the rows, and Ctrl+A selects everything in the focused row's folder. A plain click still selects one row. Drag any selected row to move them all (hold Ctrl to copy), and in the desktop app Copy, Cut, Delete and Shift+Delete act on all of them; Paste still goes into one folder. Right-click a selected row to get a menu for the whole selection ("3 items"); right-clicking a row that is not selected selects just that row. If you select a folder and something inside it, only the folder is moved or deleted (what is inside goes with it). Dragging several rows onto a terminal types all their paths, and dropping them on the board opens each one (up to 8). The keys (Delete, Shift+Delete, Ctrl+C, Ctrl+X) act only on the selected rows, never on a row that only has the focus, and do nothing when nothing is selected; Ctrl+V and Ctrl+Shift+N go into the selected folder (or a selected file's folder), else the sidebar's own folder, never a row that only has the focus. Enter or Space on a row that only has the focus selects it, then opens it. Selecting and dragging several works in the demo too.
- Roadmap (`docs/ROADMAP.md`): what to add next, based on how Helm's user works across all their projects.
- Helm desktop app: a Windows app, built with Tauri, that runs Helm in its own window.
- Helm desktop app: it can now list, read and write files, run commands without a console window, and open files in their default app. Commands that run too long are stopped, and anything Helm starts closes when Helm closes.
- Helm desktop app: it can now run real shells (PowerShell, cmd, Git Bash and others) in terminals, sending heavy output in small batches so the board stays smooth. Hebrew and other non-English text comes through intact, and closing a terminal also ends everything started in it. Terminals open in folders with non-English names or very long paths; a folder that no longer exists shows an error instead of quietly opening your home folder.
- Logging for errors and performance. The desktop app keeps a readable log, one file per day in `%LOCALAPPDATA%\Helm\logs`, named by your local date (14 days kept, a new part after 20 MB, at most 10 parts a day). The same message repeating within 2 seconds is written once, followed by a count, so a burst of errors cannot flood the log. It records every failed action and why it failed, crashes with where they happened, page errors, slow actions (over half a second), long page freezes, startup times, terminal throughput, and Helm's own CPU and memory every 5 minutes. It never records terminal output, file contents, clipboard contents or anything you type.
- Settings: Detailed logs, which adds step-by-step lines to the log (off by default). The desktop app adds Open logs folder; in the browser and the demo, Copy log copies the last 500 log lines.
- End-to-end tests: one command (`npm run e2e` in `e2e/`) builds the desktop app and the demo page and tests both, the real app through its own window. The app runs in a sandbox mode for this, on a throwaway folder with its own settings, logs and browser data, so tests never touch your folders or settings. A failed test keeps a screenshot and the app's log.
- Helm desktop app: Helm now runs for real in the app. The sidebar opens your Code folder (or the folder you last picked), terminals run real shells, files open, edit and save, git changes and side-by-side diffs show, package.json scripts run, and Claude windows start Claude Code. The app goes straight to your board, without the demo banner or the access prompt.
- End-to-end tests for the app's real mode, on a throwaway folder: the sidebar, a PowerShell terminal, opening, editing and saving a file, git badges and diffs, running a package.json script, and the error for a folder that no longer exists.
- Helm desktop app: git changes show within about a second when you edit, commit or check out outside Helm (in an editor, Explorer or the git command line), without waiting for the next check, and the branch name follows a checkout made outside Helm. Helm watches the projects you are using and ignores busy folders such as `node_modules`, `target` and `dist`, so the background check drops to once a minute and Helm stays idle when nothing changes. A burst of changes such as an `npm install` adds at most one extra check every 5 seconds, Helm's own log and browser data never count as changes, and a project that cannot be watched keeps the faster check. File names in Hebrew and other non-English text show their git status correctly.
- End-to-end tests for the app's file watcher: an edit, a commit and a branch checkout made outside Helm, a file with a Hebrew name, a project that cannot be watched, and a page reload.
- Helm desktop app: Start as administrator, on by default. Helm asks Windows for admin approval once when it opens; then Helm and everything it starts (shells, Claude windows, scripts) runs as administrator, and the taskbar reads "Helm (admin)". The switch sits at the bottom of the + and right-click shell menus. A change applies the next time Helm starts: a Restart now button appears whenever Helm is not running the way the switch says, and it first asks about any unsaved files. If you decline the approval prompt, Helm opens without admin and says "Running without admin", and Restart now lets you try again. If a restart meant to drop admin cannot do so, the new Helm says it is still running as admin. With the switch off there is no prompt and shells run as your normal user. The app no longer uses Sudo for Windows or warns that it is not running as admin; the browser version keeps its per-window Run as administrator switch. The setting is kept in `%LOCALAPPDATA%\Helm\settings.json`.
- End-to-end tests for Start as administrator: the admin state the app reports, the setting read from and written to its file, the switch and Restart now (including the unsaved-file prompt and Cancel), the note after a declined prompt, and the browser version's own switch. The approval prompt itself stays a manual check.
- Helm desktop app: Helm's own window frame. The Windows title bar is gone; a slim glass strip runs across the top with "Helm", an ADMIN badge when Helm runs as administrator, and Helm-styled minimize, maximize (restore when maximized) and close buttons (close turns red on hover). Drag the strip to move the window and double-click it to maximize or restore. Behind the board, Windows 11's Mica backdrop shows your desktop's colors softly through Helm's background, and the window keeps Windows 11's rounded corners. Reduce effects now also turns Mica off for a solid backdrop. The browser version and the demo look exactly as before.
- End-to-end tests for the window frame: the strip and its buttons, the ADMIN badge, the drag region (never on buttons), double-click and the maximize button, Mica and rounded corners as Windows reports them, Reduce effects turning Mica off and on, minimize and close, and no strip in the demo.
- Helm desktop app: copy, cut and paste files with Explorer. Files you copy or cut in Explorer paste into a sidebar folder: select the folder (or a file in it) and press Ctrl+V, or right-click the folder and choose Paste. Copied files are copied and cut files are moved; a move never deletes the original until its copy is complete, and works across drives too. If a name is already there, Helm asks Replace, Keep both (the pasted one becomes `name (2).ext`) or Skip, with Apply to all when several clash; for a folder, Replace is called Merge: files with the same name are replaced and the others are kept. A replaced file is only swapped in once the new copy is whole, read-only files included. A folder cannot be pasted into itself or over a folder that contains it, and a move only removes what it copied, so a file added to the original during a long move stays where it is. Big pastes show their progress and Helm stays responsive, and an item that cannot be pasted (no access, a file in use) is reported without stopping the others. The other way round, right-click a sidebar file or folder and choose Copy or Cut (the folder menu opens at once; its Paste turns on when the clipboard has files) (or press Ctrl+C / Ctrl+X with it selected), then paste in Explorer. Ctrl+V in a terminal while files are on the clipboard types their quoted paths; text pastes as before. The sidebar shows pasted files right away. This works while Helm runs as administrator, and only in the app, not in the browser version or the demo.
- End-to-end tests for the Explorer clipboard: pasting copied and cut files, Copy and Cut for Explorer, all three answers to a name clash and Apply to all, a folder pasted into itself, paths pasted into a terminal, a destination without write access, and a 2,000-file folder with progress. While the tests run, a helper keeps everything on your clipboard that is plain data (text, images, HTML, rich text, files and the like) and puts it back when they finish; anything it cannot keep is named in the test output instead of being wiped silently, and if your clipboard cannot be saved at all it is left alone. What the tests put on the clipboard stays out of Windows clipboard history.
- Helm desktop app: the sidebar works like Explorer. Drag a file or folder onto another sidebar folder to move it there, or hold Ctrl when you drop to copy it; the folder you are over lights up, and dropping onto the empty space under the rows uses the sidebar's own folder. A folder cannot be dropped into itself or one of its own folders, and name clashes ask as with Paste. The demo moves its sample files the same way.
- Helm desktop app: Delete, Rename and New folder in the sidebar. Delete (the key or the right-click menu) sends the item to the Recycle Bin with no question, as in Windows 11; Shift+Delete deletes it for good after asking. A file open in a window or the peek closes with it, and unsaved changes there are asked about first. F2 (or Rename) edits the name in place: Enter renames, Escape keeps the old name, and a bad or taken name says why. Windows showing a renamed or moved file follow it. New folder (right-click a folder or the empty space, or Ctrl+Shift+N) makes "New folder" ("New folder (2)" and so on when taken) with its name ready to type.
- Helm desktop app: when a delete, rename, move or paste fails because a program holds the file open, the message says which: "report.docx is in use by: WINWORD.EXE (1234)".
- Helm desktop app: the sidebar shows files added, removed or renamed outside Helm (in Explorer, a terminal or another program): open folders are read again when you come back to Helm, when the file watcher sees a change, and every 5 seconds.
- End-to-end tests for the sidebar file actions: drag to move, Ctrl-drag to copy, drops refused into a folder itself, a moved file's window following it, Delete to the Recycle Bin (checked there, then removed), Shift+Delete with its question, a delete over unsaved edits, rename with Escape and refused names, New folder in a folder and the root, the program named for a file in use, changes made outside Helm, and a drag in the demo. The Explorer clipboard tests now also use Explorer's own Copy, Cut and Paste (the shell's real clipboard object), in both directions.
- Helm desktop app: closing Helm asks about unsaved files first, the same Save, Don't save or Cancel prompt as closing a file window, whether you use the close button on the strip, Alt+F4 or the taskbar. Cancel keeps Helm open; a minimized Helm comes back to ask. When Helm closes, every shell and program it started closes with it.
- Helm desktop app: an installer. `cargo tauri build` makes `Helm_<version>_x64-setup.exe`, which installs Helm for your user only (no admin rights needed) with a Start menu shortcut, and Helm shows the Fleet icon in the Start menu, the taskbar and its window.
- End-to-end tests for closing: the prompt from the strip's close button and from a Windows close request (as Alt+F4 and the taskbar send it), Cancel keeping Helm open, no second prompt over another dialog, Don't save closing Helm with none of its shells or their programs left running, and Helm still closing when its page is stuck or a save never finishes.
- Performance measurements (`npm run e2e:perf` in `e2e/`): idle CPU with 3 terminals and 5 projects, memory, and a 50,000-line burst in a terminal. The numbers are in `docs/TODO.md`.
- Project folder with documentation: README, CLAUDE.md, architecture, decisions, open work, and a local preview script.
- Settings: Terminal history, how many lines each terminal keeps (2,000 by default, was 5,000).
- Settings: Reduce effects, which turns off the glass blur for a lighter, faster board. Animations stay the same.
- Sidebar: drag its edge to make it wider or narrower (220 to 420 px at the default text size, scaling with it). It stretches a little past either limit and springs back, a double-click on the edge brings back the default 250 px, and Helm remembers the width. Windows on the board glide along to the new edge.
- Sidebar: fold it into a slim rail of projects with the new sidebar button next to Settings, or Ctrl+B (when a terminal or an editor has the keys, Ctrl+B stays theirs). Each git project gets a colored, lettered chip, with a dot while it has changes and a mark on the current project. Rest the pointer on the empty part of the rail to see the whole sidebar over the board without moving anything; click a chip to see it opened at that project. Helm remembers whether the sidebar is folded.
- Git changes at a glance: rest the pointer on a project chip, or on a project row in the sidebar, for a popover with the branch, how far it is ahead of or behind its remote branch, and the changed files (up to 8, then "+N more"); a project with no changes shows its last commit instead. Click a file to open its side-by-side diff. Moving to another project slides the popover there.
- Claude: click "Drop a folder for Claude" (or the rail's Claude button) for your recent Claude Code sessions and folders, with each session's first prompt and its number of messages (your prompts and Claude's replies). Search them, move with the arrow keys and press Enter, or click: a session opens again in a new Claude window in its folder (`claude --resume`), a folder starts Claude there. Dropping a folder still starts Claude as before. Prompts show only in this list and are never written to the log. Only Claude Code's own session files are listed, big ones are read without slowing Helm down, and in the Helm desktop app a Claude folder moved with `CLAUDE_CONFIG_DIR` is found too. The demo shows sample sessions.
- End-to-end tests for the rail and its popovers in the app and the demo: resizing with its limits, reset and the remembered width, Ctrl+B (and not from a terminal), the chips and their change dots, the peek, the changes popover against the test projects' real git state and its diff, and the Claude popover reading sessions from a test folder, its search, Escape and resuming a session.
- Developers: `npm run e2e:affected` in `e2e/` runs only the end-to-end tests a change touches (every test now has an area tag, mapped from source files and helm.html regions in `e2e/areas.json`), with `e2e:area`, `e2e:full`, `check:tags` and an opt-in pre-push hook (`hooks:install`).

### Security
- A page in a preview frame could have taken a terminal's output: Tauri hands every frame its IPC, and its channel data command skipped the permission check for every origin. Helm now ships Tauri with that command limited to Helm's own page, and the dev preview sits in a wrapper so Helm's own content policy never allows localhost.

### Fixed
- A problem while a terminal runs (Helm could not read, write or resize it) now shows as an amber Problem badge in the window's title bar, in the design you picked. Click it for what happened, the raw error, Copy and Dismiss; it stays until you dismiss it. Before, Helm wrote a dim line into the terminal, and the shell's next redraw (any resize of the window) wiped it out or wrote over half of it.
- A Claude window too short for Claude Code's screen could show "Working" for good after Claude had finished or asked something: an older frame left in the window's history still had the spinner line. The cockpit now only counts a spinner with nothing but its todo list between it and the input box.
- The whole app, top bar included, no longer jumps up by a few pixels when a button near the bottom gets the focus (an answer in a Claude window's tray, a dialog, Spotlight). The page and its sidebar and board frame can no longer scroll at all, menus, dialogs and Spotlight focus without scrolling, and if anything ever moves the page anyway it snaps back and the log says what had the focus.
- No more black boxes behind Claude Code's prompt placeholder ("Try ..."), its status rows and its /rc link. The terminal's GPU drawing painted any dim, italic, linked or curly-underlined text on the default background as a solid black box; that text now sits on the window's see-through background like the rest. Colors a program sets itself (black included), inverse text and the selection look as before.
- The installer no longer makes a desktop shortcut unless you ask: "Create desktop shortcut" on its last page now starts unticked. Tick it for a Helm shortcut on your desktop; uninstalling removes it.
- Questions with a very long name, path or command (Run now for a scheduled job, End process, ending what holds a port, Delete and the rest) no longer break: the text wraps or scrolls inside the dialog and its buttons always stay inside it. Long text in toasts, notes and Settings rows wraps too.
- A window's resize corner could not be grabbed while its terminal's scrollbar showed (the pointer at the right edge, or output scrolling): the scrollbar covered it. The corner now stays on top.
- The whole app could shift up by a few pixels when focus moved: hidden hover cards parked below the window made the page scrollable. The page never scrolls now.
- An HTML preview lost Run scripts and its device width when the file's git status changed (a new file, a commit) without its text changing. The preview now stays as it is; only the tabs and the diff follow.
- A folder's right-click menu could flip Paste back to off when the dev server items joined it; they are added without redrawing the menu.
- Closing the Machine dropdown while a sample was on its way still listed the processes once more.
- Ship could fail with an error when its result was cleared while it read the status after finishing.
- Dev servers: reload on save waits 1.5 s after a page finished loading (not after it started), and the live dot keeps its pulse but holds still under reduced motion.
- Ship could wipe its finished result (the "main 0 0" check) when a git status asked for before the commit came back after it: only a status asked for after Ship finished counts now, and what is ahead of the remote is read from that status too.
- Dev servers: Stop no longer ends a process that only shares the port without asking; reload on save no longer loops on a server's own log and starts off for servers with hot reload; Python's http.server starts on this PC only and the phone action restarts it with --bind 0.0.0.0 (never --host); Send to Claude drops control and bidi characters from file names; Restart reruns the command Helm started and says so; a server Claude started in its window no longer shows as an Other port; a server that stopped listening shows as stopped; the phone QR prefers this PC's network address; port scans read a process's folder only for dev runtimes and terminal children; the folder menu opens at once; Kill port is left out of the Claude app, where Helm cannot check what it ends.

### Changed
- New windows open bigger, at 800 x 600: terminals, Claude windows and text file windows (the first terminal at start too). On a smaller board they take the board's size. Previews of images, PDFs, sheets, HTML and media keep their wider 860 x 540, and windows that come back from your saved layout keep their own size.
- Fold (the window down to its title bar) moved off the orange button: it stays on Ctrl+Shift+H and in the bar's right-click menu. Double-click on a title bar still fills the board.
- Helm desktop app: the machine strip (CPU, GPU, VRAM, temperature) now sits at the top right, right next to the minimize, maximize and close buttons.
- The cockpit panel has four tabs: Needs you, Running, Ship and Servers.
- The terminal scrollbar has the same quiet look as the others: it shows when you scroll the terminal yourself (the wheel, or Shift with Page Up, Page Down, Home or End) or point at its right edge, and fades when idle. New output scrolling by no longer shows it.
- Scrolling a window to its end no longer moves the board behind it.
- Very long audio files show a plain timeline with a note instead of a waveform, so opening them never takes a lot of memory.
- Images larger than 100 megapixels show "Open in its app" instead of being decoded.
- A video or audio preview whose stream was dropped picks up where it was by itself.
- The gear left the sidebar in the desktop app (it is in the top bar). The browser version and the demo keep Settings and Keyboard shortcuts in the sidebar header, and Settings on the rail.
- The + and right-click menus keep their list of shells for opening terminals and mark the default one; Set default and the administrator switch moved to Settings.
- Ctrl+Shift+C (copy in a terminal), Ctrl+Shift+T (new terminal) and Ctrl+S (save) also work on the Hebrew keyboard layout, by the key's position. AltGr letters (such as Polish Ć or ś) are left alone.
- Sidebar: Delete now asks before it moves anything to the Recycle Bin: "Move <name> to the Recycle Bin?" (or "Move 3 items to the Recycle Bin?"), with Delete (Enter) and Cancel (Escape). Unsaved files in what you delete are asked about after that, as before. Helm's questions ignore a held-down Enter or Space and any key in their first moment, so a key held from one question never answers the next one unread. Shift+Delete keeps its own question, now worded for several items too.
- Collapsed sidebar: resting the pointer on the rail no longer opens the files overlay. Click a project chip to see the files at that project; hovering a chip still shows its git changes, and the Claude button and Ctrl+B work as before.
- Terminals now use xterm 6, the newest version of the terminal engine. They look and work as before, including the thin scrollbar, which stays visible whenever there is history to scroll.
- Terminals draw on the GPU, so heavy output stays smooth; Helm falls back to the normal renderer if the GPU is not available.
- Git is checked only for projects you are using: every 4 seconds while a terminal there is working, every 15 seconds otherwise, and only while Helm is in front. It also checks right after a terminal finishes, when you come back to Helm, and when you save. In the desktop app each check is a single call, and finding the projects in a folder is too.
- The flowing lines between windows keep flowing while you drag a window.
- The spacing in the app's top strip now grows and shrinks with the text size setting, like the rest of Helm.
- `npm run e2e` runs the app and demo tests only; the performance run is separate.
- Uninstalling with Delete the application data ticked now also removes Helm's logs and settings file; unticked, everything stays as before.
- End-to-end tests open their windows on a second screen when there is one (the largest screen other than the main one, at least 1280x800; small screens are never used), so the main screen stays free while they run. `HELM_E2E_SCREEN` picks another screen.

### Fixed
- A terminal printing faster than it can be drawn (a build log, `cat` of a huge file, millions of lines) no longer piles its output up inside Helm: the program printing is slowed to the pace the terminal draws at, as in any other terminal. Before, a flood could take gigabytes of memory, typing into other terminals could stall for half a second, and output was dropped ("write data discarded"). Output also reaches the window in bigger pieces during a flood, which halves the CPU Helm uses for it and keeps the window's memory lower.
- If the part of Helm that draws its window stops (a crash, running out of memory, a graphics driver reset, or something ending that process), Helm reloads it within a second or two and says so, instead of leaving an empty window that could not even be closed from its own buttons. Its terminals start again; anything unsaved in that moment is lost. If it keeps stopping right away, Helm stops reloading after three tries in a minute.
- A project folder deleted or moved outside Helm while a window was still open in it is no longer checked for git changes every minute (each check failed and wrote an error to the log for as long as the window stayed open); its stale change badges go away, and the project comes back on its own if the folder does.
- Sidebar: a message about a folder that is in use names every terminal working there the way the bar does (by their folder, or "Claude · folder"), not "Terminal 2".
- Sidebar: after a paste or drop that merges a folder into one that is already open in the sidebar, the open folder shows its new files right away.
- Sidebar: a drag cancelled with Escape, after its row had been refreshed away, no longer pauses the sidebar's updates from outside changes.
- Sidebar: opening a folder again while a rename or a sidebar drag is in progress no longer refreshes its listing under it.
- Editor: renaming a file to another extension recolors its code at once instead of after the next keystroke.
- Helm froze as soon as a project had changed files when running for real on Windows (counting changes per folder never finished).
- Reloading the desktop app's page ends the shells it had started instead of leaving them running unseen.
- In the desktop app, a problem while a terminal is running (for example a failed resize) is noted in the terminal and the log instead of marking the window as ended, and if Helm cannot start at all it says why instead of showing an empty board.
- End-to-end tests stop at once when the app quits during startup instead of waiting 30 seconds, keep working while other windows cover the app, and build their test projects without your own git settings.
- The bottom bar was rebuilt on every chunk of terminal output; now only the window whose state changed is updated.
- The lines between windows were deleted and recreated on every mouse move during a drag; they are now updated in place.
- Large files no longer recolor on every keystroke, and line numbers no longer rebuild while typing.
- A window filled with the green light now keeps filling the board when Helm's window gets smaller or bigger, and the green light still brings it back to its own size. A window too big for a smaller board can now be scrolled into view: the board shows thin scrollbars only while a window reaches past its edge.
- Dragging or resizing a filled window now makes it a normal window again (as in Windows), so it stays where you put it when Helm's window changes size.
- Helm can always be closed: if its page stops answering, a second close after 3 seconds closes it anyway, and three separate closes about a second or more apart close it even while a save is stuck (the log names any unsaved files); a held Alt+F4 or a quick double or triple click on close only keeps the save prompt up. Closing while another question is on screen no longer stacks a second prompt; Helm just comes to the front.
- The ADMIN badge in the app's top strip now scales with the text size setting.
- Helm desktop app: drag and drop works again: a sidebar folder dragged onto the board opens a terminal there, a sidebar file or folder dropped on a terminal types its path (to paste a file from Explorer into a terminal, copy it and press Ctrl+V), text dragged between windows offers Paste, and "Drop a folder for Claude" opens a Claude window. A file dragged in from Explorer onto a spot that does not take it no longer replaces Helm's page.
- Helm desktop app: F5, Ctrl+R, Ctrl+Shift+R and Ctrl+F5 no longer reload Helm (which ended every shell and lost unsaved edits), and the browser's own right-click menu (Back, Reload, Print) no longer shows; text fields keep their Cut, Copy and Paste menu. Ctrl+R still reaches a terminal, for PowerShell's reverse search.
- A text file that is not UTF-8 (an older Windows-1252 file, for example) now opens read-only with the note "Not UTF-8: open it in its app to edit", instead of letting a save replace its accented letters and symbols for good.
- Helm desktop app: saving a file writes it to a temporary file first and swaps it into place, so a save that fails or is cut off never leaves a half-written file. The file keeps its attributes (hidden, for example); a read-only file is still refused.
- In Explorer clipboard pastes, Apply to all now only answers clashes of the same kind: picking Merge for a folder no longer replaces clashing files, and the other way round. When both kinds clash it reads Apply to all folders or Apply to all files.
- In Explorer clipboard pastes, two items with the same name (from different folders) no longer overwrite each other: the second is kept beside the first with a number added, so a cut file is never lost.
- Helm desktop app: closing Helm while a paste is running now asks first: "A paste is in progress", with Wait or Close anyway.
- Helm desktop app: a test build started without the test runner now shows its window instead of staying invisible.
- End-to-end runs are reliable: test sandboxes are deleted only after every process that used them has exited, at most a quarter of the processors run app tests at once, the clipboard is tried again while another program has it open, text is typed the same on any keyboard layout, and shell and close tests wait for the app instead of fixed pauses.
- Helm desktop app: files copied or cut in Explorer can be pasted into the sidebar's own folder: press Ctrl+V after clicking the empty space under the rows (or with nothing selected), or right-click that space and choose Paste. Before, a paste there did nothing.
- Helm desktop app: after you Cut a sidebar file and paste it in Explorer, the file now leaves Helm's sidebar too; before, it stayed listed in its old folder, so the move looked like it had not happened.
- Helm desktop app: a sidebar drag that was cut short (its row was listed again mid-drag) can no longer move that file later when something else, such as files from Explorer, is dragged over the sidebar. A drop always moves what its own drag carries.
- Helm desktop app: the sidebar picks up outside changes without redrawing: new and removed items are put in or taken out in place, so the scroll position, the selected row, the focus and open folders stay. The 5-second check runs only while Helm has the focus.
- Helm desktop app: holding Delete (or F2, Ctrl+X) acts once, and an item that is being moved, pasted, deleted or renamed cannot be deleted, renamed or dragged again until that ends (a short note says so). A peek that a click opens just as its file is deleted no longer stays open.
- Helm desktop app: renaming a file such as Ä.txt to ä.txt (a change of case only, in any language) works. Renaming or moving a project folder keeps its git changes and branch, subfolders that were open stay open, and a file window inside keeps its cursor, edits and undo.
- Helm desktop app: a drop or a right-click on a subfolder's indent or its Empty folder note now means that subfolder, not the sidebar's own folder, and a click there or on the scrollbar keeps the selection.
- Helm desktop app: when a folder cannot be deleted, renamed or moved because one of Helm's terminals works in it, the message says so ("Terminal 2 (pwsh) is in this folder"). Helm never deletes a whole drive, and a Windows prompt about the Recycle Bin appears in front of Helm.
- Helm desktop app: the log now records every clipboard read (number of files and whether they were cut, never the names) and every paste: where to, how many, and how it ended.

### Security
- The terminal scripts Helm loads from the CDN are pinned with integrity hashes, so a changed or tampered copy is refused instead of run.
- A file name can no longer run as a command when its path is typed into a terminal (dropped from the sidebar, pasted with Ctrl+V, or a file's Run command): paths are quoted the way each shell reads them (PowerShell, Command Prompt, Git Bash, WSL and others), so characters such as `;`, `$`, a backtick, `'`, `%` and `&` stay part of the name. A package.json script name is quoted the same way. A name with a line break is refused with a note.
- Helm desktop app: Open in its app no longer starts the app as administrator when Helm runs as administrator; it opens as your normal user.

## [0.6.0] - 2026-11-26

Artifact versions 13 and 14.

### Changed
- The app is now called Helm (title, sidebar, install banner, access prompts).
- New app icon, "Fleet": six colored terminal windows circling a hub with a prompt, on a dark tile.

## [0.5.0] - 2026-11-26

Artifact versions 9 to 12.

### Added
- File icons ("chips"): tinted tiles with a short code for each file type, in the sidebar and the preview header.
- Right-click on package.json lists its scripts and runs them with npm, pnpm, yarn or bun; single files (.ps1, .py, .js, .ts, .sh, .bat, .go) get a Run item.
- The bottom bar can be moved and resized in width and height; its buttons refit to the size, and it remembers where you put it.
- Right-click on the bar: Show, Fold and Close for a window, layouts for all windows (Grid, Side by side, Stacked, Cascade, Focus front window), Fold all, Unfold all, Close ended windows, Reset bar position.
- A Files dropdown at the end of the bar lists pinned files; right-click a file there for Show, Fold and Close without closing the list.
- Closing a file with unsaved changes asks Save, Don't save or Cancel.
- Dropping selected text on another window opens a popup inside that window with Cancel and Paste.

### Changed
- Right-click on a file no longer shows the shell list.
- Double-click on a file pins it to the board instead of peeking.

### Fixed
- A failed pointer capture could stop a window or bar drag partway.

## [0.4.0] - 2026-11-26

Artifact versions 6 to 8.

### Added
- Settings (gear next to +): interface font, code font and text size, with Ctrl+=, Ctrl+- and Ctrl+0.
- Side-by-side diff for changed files.
- The sidebar starts on C:\Code and tracks git changes for every project in it, with a branch pill and change count on each project.

### Changed
- Text is 16px by default everywhere, and controls scale with it.
- "Drop a folder for Claude" moved to the bottom of the sidebar, replacing the help text there.
- Files open on Edit by default.
- The demo now shows a Code folder with several projects.

## [0.3.0] - 2026-11-26

Artifact versions 4 and 5.

### Added
- Shell picker on the + button: PowerShell 7 (default), Windows PowerShell, Command Prompt, Git Bash and WSL when installed, with Set default.
- Run as administrator (on by default) through Sudo for Windows in Inline mode, with an ADMIN tag on elevated windows.
- Right-click menus on the board, folders and files.

## [0.2.0] - 2026-11-26

Artifact version 3.

### Added
- Peek, then pin: click a file for a preview overlay with Preview, Edit and Diff; pin it to keep it on the board; Ctrl+S saves.
- Claude agent windows: drop a folder on the Claude target to start Claude Code there.
- Mission control bar listing every terminal and agent with a working or idle dot.
- Changed-file badges from git status, with a glow when a file changes.

## [0.1.0] - 2026-11-25

Artifact versions 1 and 2.

### Added
- First version, then called Canvas Terminal: a free board of floating glass terminal windows with a file sidebar, drag and drop, flowing links between windows, spring motion, and a demo mode until the app is installed.
- Design mockups for the first concepts and for the file views.

[0.16.0]: https://github.com/blakazulu/nova/compare/v0.15.2...v0.16.0
[0.15.2]: https://github.com/blakazulu/nova/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/blakazulu/nova/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/blakazulu/nova/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/blakazulu/nova/compare/v0.13.2...v0.14.0
[0.13.2]: https://github.com/blakazulu/nova/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/blakazulu/nova/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/blakazulu/nova/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/blakazulu/nova/compare/v0.11.7...v0.12.0
[0.11.7]: https://github.com/blakazulu/nova/compare/v0.11.6...v0.11.7
[0.11.6]: https://github.com/blakazulu/nova/compare/v0.11.5...v0.11.6
[0.11.5]: https://github.com/blakazulu/nova/compare/v0.11.4...v0.11.5
[0.11.4]: https://github.com/blakazulu/nova/compare/v0.11.3...v0.11.4
[0.11.3]: https://github.com/blakazulu/nova/compare/v0.11.2...v0.11.3
[0.11.2]: https://github.com/blakazulu/nova/releases/tag/v0.11.2
