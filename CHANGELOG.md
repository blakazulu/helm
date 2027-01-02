# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.30.0] - 2027-01-02

### Added
- Favorite projects in the sidebar: a star on a project (shown when the pointer is on it), or "Add to favorites" in its right-click menu. Favorites have their own list under the open projects and above the others, and stay after a restart or a rename. In the minimized sidebar they always show, under the open ones.

### Changed
- The minimized sidebar lists the open projects first.
- In the minimized sidebar, a git project inside another project's folder shows only while it has a window open, under the name of the folder you see in the full sidebar. Before, a tool's downloaded source code could show up there under a name you did not know.

### Fixed
- Files that Codex and OpenCode name can be clicked for their menu: a path in brackets after a label, as in `the entry (src/index.ts:12)`, a path with a range of lines (`:12-20`, `#L12`), and a path that wraps onto the next line.
- In Codex, OpenCode and other programs that fill the whole window, a path that scrolls in under the mouse can be clicked at once. Before, the mouse had to leave that line and come back.

## [0.29.0] - 2027-01-02

### Changed
- A team opens smaller, also on an empty board, and gets higher as its plan grows. Once you size it yourself it keeps that size, and the next team opens with it.
- In a layout a team is now a window like the others: swap it, size it with the handles, or drop it anywhere, and the layout stays on. Before, moving a team turned the layout off.
- The bar always shows the names of the windows in it. Windows with no room wait behind one windows button; a click lists them with what each is doing, and a dot shows that one of them waits for you.
- Drift's button moved to the right of Nova AI, before her cards.
- Drift is now a 3D boat race, played with the keyboard. It takes the place of the board and the sidebar, and one key brings back exactly the board you left.
  - Three coasts, each with its own map: a gorge at golden hour, an atoll by day and a wreck in a night storm, with lightning, your headlight and a lighthouse that turns.
  - A new race draws its own weapons, picked up from crates, and can have its own hazard and special rule. You can also race the same weapons again.
  - It opens on a start screen with the three coasts: the course with its stunts, your best lap and the weapons you want. Arrows choose, Enter races. "Choose another map" in the pause menu and the results brings you back to it.
  - 23 stunts for boats, seven or eight on a map. In the gorge a log flume ends in a jump through a waterfall. On the atoll you ride up a shipwreck, bounce over lily pads and let a waterspout lift you to a high bridge. In the storm a big wave throws you through a broken lighthouse. There are also walls to ride, pipes and chains to grind, roofs, whales, tipping barges and a car ferry with a moving ramp. The other boats use them too.
  - Tricks in the air: hold Space with left or right to roll, with up or down to flip. A clean landing fills your boost, a bad one costs speed.
  - It pauses when Claude, Codex or a team needs you. "Go to it" takes you to the question and keeps the race for later, or you can choose "Resume the race" and answer later.
  - It remembers the last map, the kind of weapons you asked for, the picture quality, sound on or off and your best lap on each map.
  - It works without the internet.
- Nova AI puts a race on hold before she does something in Nova, so you see it. She can talk, and look things up with your Tavily key, while you race on.

### Fixed
- With Nova AI's cards hidden, her button no longer lies over the windows in the bar.
- An open card of Nova AI's stays above its button when the bar moves.
- In a low team, the card that says the goal is met now goes away when you choose "Back to the orchestrator".
- Ship: the boxes that show where a push goes stand in their row again, instead of over its edge.

### Removed
- The old Drift, the small boat game behind the windows, and its best score.

## [0.28.0] - 2026-12-30

### Added
- "Free" in the Arrange menu (Ctrl+Shift+F8) turns a layout off: every window stays where it is and nothing moves by itself.
- Escape puts a window you are dragging in a layout back where it was.

### Changed
- In a layout (Grid, Side by side, Stacked, Focus) you can now also move and resize a window without the others changing. Where you drop it decides:
  - On the "Swap" button in the middle of another window, the two trade places.
  - Anywhere else, the window stays right there at its own size. Its spot stays empty and no other window moves.
  - On "Put it here" in an empty spot, it goes in. Picking the layout again puts every window back.
- A window's own edges and corners resize only that window. The small handle between two windows still resizes both.
- The strip at the top of the board and dropping with Alt are gone; you no longer need them to take a window out of a layout.

### Fixed
- A right-click made while a menu was still fading out could open nothing.

## [0.27.0] - 2026-12-30

### Added
- A button next to the sidebar's collapse button hides the sidebar completely (before: only Ctrl+Shift+B or a right-click menu).
- Terminals have a text size of their own, next to Nova's (Settings > Appearance). Both start at the size you had. Ctrl+=, Ctrl+- and Ctrl+0 change the terminals' text when a terminal has the focus, and Nova's otherwise. Ctrl with the mouse wheel changes the one under the pointer, without a click.
- Grid, Side by side, Stacked and Focus can be adjusted and stay on (before: moving or resizing one window turned the layout off):
  - Drag the handle between two windows to resize both. Double-click it to make the two even; with the handle focused, the arrow keys move it.
  - Drag a window by its title bar onto another to swap them. The others move out of the way, and an outline shows where it lands.
  - Drop it on the strip at the top, or hold Alt while letting go, to take it out of the layout. Drag it back onto the strip to put it in again.
  - Once you have resized, a new window shares the smaller places, so a window you made wide stays wide, and a closed window's room goes to its neighbor.

### Changed
- The sidebar's group titles (Open, your folders of projects, Files) and their arrows are larger and in the full text color.
- The sidebar is more compact: a project with a window open keeps a small card, and every other project is one line. A branch named main or master is not shown on those lines.
- The sidebar's folder search is always there, with no search button, and it empties when you pick a folder.
- HTML files and mockups preview up to 10 MB (before: 2 MB, and a larger mockup said "Cannot read this file"). An HTML file over 2 MB opens as a preview only, without the editor; editing text files still stops at 2 MB.
- The Download buttons on the website and the download links in the README give you the installer of the newest version directly, without a stop at the GitHub page.
- The website's front page and features guide say what Nova is for: give your agents one goal, and a team of them splits, builds and reviews it.
- The website tells search engines and other tools who is behind it (Nova, with its logo and its GitHub page) and holds the homepage's questions and answers in a form they can read. Each of these facts stands on its own in the page, so simple checkers find them too.

### Fixed
- Closing a video or audio preview while its player still read from the file could log an error. The file now stays readable for two more seconds.
- The browser tests keep why a test failed when it passes on a second try, and name the address behind a console error.

## [0.26.1] - 2026-12-29

### Changed
- Nova's background is calm graphite with a fine carbon weave and one faint blue tint from the top, in dark and in light. The four colored glows are gone, so the colors that are left mean something. The flat look stays as it was.
- The film on the homepage stands on the same graphite as the page, with one soft gold light behind it, so no purple spills onto the page any more. The pictures and clips of Nova on the website show the new background.
- The website says in plain headings what each part is ("Run Nova by voice", "Get Nova for Windows"), and one big picture of a finished team and a short list replace the six same-looking blocks.
- The links on the website are easier to tap on a phone.
- The website is calmer: one main button (Download) with plain links beside it, far fewer thin lines between items, and the gold star no longer moves with the mouse.

## [0.26.0] - 2026-12-29

### Added
- Each release also has the installer as `Nova-setup.exe`, the same file under a name that never changes, so a link can download the newest version directly.
- A Status button on a team with several builders. The button grows into a panel beside the plan that says whether the team is working, waiting for you, paused, quiet or stuck, and why, with the last sign of each agent. A command that takes long is not called stuck. A few seconds later a short summary follows: what is done, what goes on now, what is left and when it may finish. Claude writes it from what the agents wrote, Codex agents too, so their messages then go to Claude and the summary can be wrong. It needs Claude Code, signed in. Status only reads: it does not interrupt any agent.
- A next goal can be written to the orchestrator. After a goal is met, click "Back to the orchestrator", write what you want next and send it, and the team starts on it. A question is just answered. The orchestrator decides which of the two your message is, so it can get that wrong. "What is next?" and "Send to the team" work as before.
- The website answers what Nova is, what it costs and which systems it runs on. Its pages have clearer titles, and data that tells search engines how Nova, its guide and its film belong together.
- The README shows what each agent supports, what teams need, what works without asking you and what leaves your PC. The security guide says what Nova does not protect you from.

### Changed
- In the card of a met goal, "Stay, I will say later" is now "Back to the orchestrator" and opens the orchestrator's chat. Esc in the card does the same.
- The windows of the agents in a team with several builders have no red, orange and green lights any more. "Back to the plan" is the button above the window, or Esc. A double-click on such a window's title bar fills or restores the whole team.
- The film plays by itself without sound, and a big play button on it starts it from the beginning with sound.
- The homepage's film is updated, in both its wide and its phone version. Its captions follow the new voice.
- The website is dark graphite and black with a carbon weave texture, from top to bottom, on the homepage and the features page. The violet sky and the light lower sections are gone.
- The website and the film speak of Nova only. The demo shows a made-up path with today's name, and the old pictures of the Helm site lead to their new places, so links from before the rename still work.
- The homepage has a new one-minute film, "Every agent. One board.", with captions, a sound and motion control, and a version that works without a mouse or sound. The features page explains the film in words, and has a picture of the mockups and of the phone.
- The site's pages keep their pictures in one place, and the sharing picture is refreshed on every page.
- The film's voice, pictures and captions are rebuilt from one script, in vertical and landscape formats.
- All guides in the repository are brought up to date with the app: how to build, test and release it, the architecture, the roadmap, and the video tools. Older designs, plans and research have a note that says what became of them.

### Fixed
- In the browser panel, switching tabs while something of Nova's lay over the panel (a menu, for example) left the page blank. Each tab now keeps showing its page, also when a website is slow to draw.
- The site's build no longer copies the README of the libraries it ships with.
- The notes of each release say that Nova's first setup adds the hooks to Claude Code and Codex, if you agree. They said that the installer does it.
- The website and the README had some details wrong: a phone preview of a mockup opens the whole mockups folder to your network, a team with several builders does not ask about pages on your own PC, Windows asks for administrator rights each time Nova opens, and pressing Shift twice does not work in a terminal until you turn it on.

## [0.25.3] - 2026-12-29

### Changed
- A Codex window's live status that was set up by an earlier version of Nova gets the new hook for finished agents when Nova starts, so nobody has to click Install again. Codex asks you once to trust it.
- In Settings, the line under the pointer is marked with a soft band, so it is clear which switch belongs to which text.

### Fixed
- The search in Settings finds what it missed. "permission" shows each agent's switch for working without asking, and it works right there. Words count in any order and in the plural ("agent permissions"), settings are found by other names too ("dark mode", "theme", "api key"), and the best match comes first. A setting with a page of its own, such as Quiet hours or Microphone, shows by its name, and Open goes to it.
- "Finished" no longer comes while a Claude window's background agents or workflows still run: it comes once they have ended and Claude has replied. With only background commands running (a dev server, a build), the notification says so: "replied, 1 command still running". This needs Nova's hooks in Claude Code.
- The same for Codex windows: "Codex finished" comes when the last of its background agents has ended, and with only commands running it says "Codex replied, 1 command still running". For the agents, trust Nova's new hook when Codex asks.
- A finish that Nova saw on the screen a moment before Claude Code reported it is no longer left without a notification.

## [0.25.1] - 2026-12-28

### Changed
- A team with several builders shows its plan as a map: a card for each task with how far it is and who is on it, and lines to the tasks that wait for it. The windows of its agents stay out of the way, and Orchestrator in the team's bar brings the orchestrator's window back.
- When an agent of a team needs you, one popup under the plan says who. A click opens that agent with its question, and after your answer the plan is back. The minimize light of its window brings you back to the plan too.
- When a team's goal is met, the result and "What is next?" show as a card under the plan instead of a popup over it. Stay folds the card to one line. A team that was stopped has a card too, with what became of its work, and a push that it asked for can still be answered.
- When an agent of a team made mockups, you pick one inside the team: one large live view, a small picture of each, and a button for each answer. The preview window no longer opens by itself for them; Open full size opens it. In the field for your wish, Enter goes to the Use button and Shift+Enter asks for another round.
- A team's agents use Nova's own browser when they need one. The team asks you about a website in that popup, and with "Work without asking me for permission" on its agents open websites there without asking. Pages on your own PC (localhost) need no question. When an agent leaves the team, its pages close, but a page that you took over stays open for you.
- The window shortcuts and every jump to a window treat a team as one window: they bring the whole team, and fold, fill, minimize and close act on it while it is in front. When a team in front closes, the next window comes to the front and gets the keyboard. An agent that opens in a team no longer comes before the window you work in. No button that Nova AI presses in a team hides a window you are typing in. While you type in the team, none takes the keyboard from you either, and the same goes when you ask her to pause or stop the team. While you type somewhere else, her Close, Stop and See changes can: they open a question or a sheet, which gets the keyboard.
- Claude, Codex and OpenCode windows now start without asking for permission before they run a command or change a file. Settings > Agents has a switch for this under each agent, so Claude Code can work without asking while Codex asks, or the other way round. A team has its own switch.
- A team's "Work without asking me for permission" (before: "Builders do not ask for permission") now covers every agent: the orchestrator, the builders and the reviewers. It is on at first, and Nova remembers your choice. With it on, Codex reviewers run without Codex's sandbox, so they can run your project's tests. A team that Nova AI starts by voice still has it off.
- In a team, Codex agents are now held back from the Git commands that belong to Nova, such as a commit or a push, as Claude agents are. This comes with Codex live status. If Settings > Agents says that it is not installed, click Install there. Codex asks you once to review the new hook.
- The minimized sidebar shows a small card for each project: its letters, its name and one line with what matters most now, such as "Needs you", "CI failed", "Working" or the port of its dev server. Before, it showed only letters with small dots around them.
- Nova's new homepage includes a one-minute film. A separate guide covers features and their limits. The film also comes in vertical and landscape formats for social posts.

### Fixed
- A Codex window that asked for a permission no longer keeps saying that it waits for you after you answered. And it goes on saying so until you answer, also when you resize the window, bring it back or open it in its team.
- A team asks you about a mockup only once. After your pick, the same mockups no longer come back together with the new ones. A changed one comes back only when its builder asks you about it.
- Nova AI's "reopen" no longer brings a closed window of a team or a helper back as one of your own windows.

## [0.24.0] - 2026-12-28

### Added
- The list that opens from "Drop a folder for Claude" shows your Codex sessions too, each with the mark of its program. A click opens one in Codex again, or shows its window when it is open already.
- Teams have their own place at the top of that list: the goal, the project, how far the team is and whether a question waits for you. A click on an unfinished team asks whether it goes on, and one that is over opens its orchestrator's session. The three newest show, and a search finds older ones.

### Changed
- The sessions of a team's builders and reviewers are not in the list of recent sessions any more.

### Fixed
- Nova no longer freezes and runs out of memory when the mouse moves over a terminal that is filled by one very long line.
- When you answer a team's question in the agent's own window, the question above the team goes away and the team goes on. Before, it stayed there until you answered it a second time.
- When Nova's page stops working and is reloaded, the terminals it showed are ended. Before, agents could go on working where nobody saw them.
- The question whether to go on with a team has "Not now" from the start, and a click that was meant for something else no longer closes it. If you do put it off, Nova says where to find the team again: "Start a team..." in the + menu.
- An agent of a team with several builders that asks you something waits for your answer, however long that takes. Before, Claude Code told it after 2 minutes to work on without it.
- What you type in the window of an agent that waits for work or for another agent reaches it at once, not when its wait ends. Words you type in a Codex or OpenCode window of a team count as your answer too.
- An agent that waits for work can do something else in between. Before, Nova refused every other step until the wait was over.
- When you take over a page in Nova's browser and close it, the agent that used it goes on. Before, it stood still.
- A team's question that is asked again with other choices shows the new choices.
- Closing a team while its work is put into your project no longer writes it twice, and Stop with "Keep it" says in which folder the work is.
- When a team of three cannot start, the start window stays open with your goal, and the agent that asked for the team is not told that one is at work. A double click on Cancel no longer closes that window.

## [0.23.0] - 2026-12-27

### Added
- Settings > Backup: Nova saves your Claude Code and Codex setup by itself. That is your rules and settings, connected tools, hooks and mods, your own skills, a list of the installed skills, and Claude's memory notes. It is on by default and keeps the copy on this PC. A switch for each part turns it off.
- The page shows the two places side by side: On this PC brings back a broken setting or a deleted file, and On GitHub survives a dead disk and brings your setup to a new PC.
- Nothing leaves your PC until you click Choose a repo and pick one of your private repos, or a new one, in the list that opens. Nova checks that the repo is private before every upload. The first upload holds only today's files of the parts that are switched on: what was saved before stays on your PC.
- Change repo opens the same list and moves the backup to another private repo. The old one keeps what it has, and nothing else from it goes along.
- Sign-ins, chats, `.env` files, logs, databases and Python's `venv` folders are never saved. A file that looks like it holds a password or a key is left out, and the page names it, with a button that shows you the file. A skill that is only a link to another folder is named too.
- With the backup off, Delete copy removes what was saved on this PC. Your Claude and Codex files and the GitHub repo stay. Uninstalling Nova with its data removes the copy as well.
- When the copy on GitHub cannot be kept up to date, Backup in the Settings list gets a dot, and after a day Nova says so once.
- Restore, on the same page, first lists every new and changed file and each skill it would install. Everything in the settings that runs, or changes what runs, and is not on this PC yet is always in view, for Claude Code and Codex: hooks, the status line, helpers, connected tools, Codex's notify, variables, plugins and where they come from. Nothing changes until you click Restore, and each file it replaces is copied first. That also brings your setup to a new PC. If your Windows user name is another one there, Claude does not find the memory notes of projects inside your user folder.

### Changed
- Helm is now called Nova, with a new icon, and its assistant is called Nova AI. Your settings, projects, API keys and memory notes stay.
- An installed Helm offers Nova as its next update. The installer then removes Helm and keeps your data. If Helm is open while you run the installer yourself, Helm stays, and Nova's next update removes it.

### Fixed
- The dot by Nova AI in the Settings list is at the end of its row again, not over the icon.

## [0.22.0] - 2026-12-27

### Changed
- The app is called Nova. Its assistant is called Nova AI, so the two names no longer mean the same thing. The window, the installer, the Start menu entry and the project on GitHub (github.com/blakazulu/nova) all say Nova now.
- Your settings, your agents and Nova AI's memory notes are kept where they were: the app still reads its data from the Helm folder, and the Memory folder in Documents stays Helm\Memory. Nothing is copied or moved. Your saved API keys stay too.
- New app icon: a violet speech bubble with a command line in it. The window, the taskbar, the installer and the top bar all show it.
- If Helm's live status for Claude Code or Codex was on, Nova turns its own on at its first start. Helm's stays until you uninstall Helm.
- Nova AI also understands its full name: "bye Nova AI" ends a talk just like "bye Nova".
- The installer puts Nova in its own folder (LOCALAPPDATA\Nova), so Helm and Nova can be installed side by side. Uninstalling Helm with "Delete the application data" ticked removes the Helm data folder, which Nova uses too.

## [0.21.1] - 2026-12-27

### Fixed
- A team whose orchestrator is Codex starts on your next goal at once. Helm's line about the new goal could stay unsent in Codex's window, so nothing happened until you pressed Enter there.
- A team agent that does nothing for two minutes is listed as needing you, also when it is Codex. Its window redraws itself about once a minute, and Helm took that for work.
- When Claude asks an agent of a team whether you trust the folder and its window is low, the team's list says so. Before, it only said that the agent does nothing.

## [0.21.0] - 2026-12-27

### Added
- Start a team has a new switch, "Allow multiple builders". The orchestrator then splits your goal into tasks, and several builders work at the same time, each in its own copy of the project. Each builder opens reviewers for its work, and Helm merges what was approved, one builder at a time. If two builders' changes clash, a git reviewer opens to bring them together. At the end the work is in your project as changes that are not committed. If you changed the same lines meanwhile, nothing of yours is written over: both are brought together first.
- You choose how many agents such a team may open, or keep the default of 3 builders with 1 reviewer each and 8 agents in all. The switch is off until you turn it on, and Helm remembers it and the team size for next time. It needs a Git project with at least one commit. When a project cannot use it, the window says why.
- With several builders you can let them work without asking for permission. This is off for every new team until you turn it on. Claude builders can then also use the tools you connected to Claude (MCP servers) without asking, and the window says so.
- Start a team shows how much memory one agent of each program takes on your PC, and whether the whole team fits in what is free. With several builders, an agent waits when less than 2 GB would stay free for the rest of your PC. The first builder and the first reviewer always open.
- A team with several builders shows as a tree in the middle of the board: every task with its builder, how far it is and the reviewers under it, the orchestrator on one side and the agent you picked on the other. In a narrow group the orchestrator becomes a row of the tree.
- An agent of such a team that needs you, or that saved mockups, waits for your answer while the others go on. What waits for you is in one list at the top, oldest first, with buttons to answer, to look at the mockups or to write your own answer. The one that asks comes up by itself, but not while you type. Mockups are copied into your project's mockups folder so the preview shows them, and they stay there. Send in the mockup preview answers the agent with the one you picked.
- When Claude or Codex first asks an agent of such a team whether you trust the folder, the list says so and takes you to its window. Helm never answers that for you, and the other agents go on.
- A team with several builders can be paused, with Pause in its bar. Each agent finishes the step it is in and then waits, and nothing new is opened, checked, merged or put into your project. You can still answer questions: an agent gets your answer when you click Resume, and what its program asks, such as for a permission, is answered at once. Nova can pause the team too, but only you go on with it.
- You can stop one agent of such a team on its own. At the end the team shows what was done, which files are in your project and what is not, and you say yes or no to a push after you saw its files and message. After a push that went through, the result says that the work was committed and pushed. The summary stays there until you close the team or give it its next goal. When the goal is met, a popup over the team says so: what was done, which files are in your project, what was checked, how long it took and what is not done yet. There you close the team, let it stay, or write what is next and send it to the same team. When it stays, "What is next?" in the result opens the popup again. If you typed a next goal and did not send it, closing the team or the orchestrator's window asks first. When the builders will work without asking for permission, because you chose that in Helm or in Claude Code's own settings, the popup says so beside the button that sends it. For Codex and OpenCode, Helm does not know what their own settings allow, so the popup does not mention those.
- A team with several builders goes on after Helm was closed: at the next start Helm offers it, with its plan, its windows and the questions that wait for you. While it is at work it belongs to one Helm window, and a second one does not offer it. A team that stays after its goal is not kept when Helm closes; its work is in your project.
- When you stop or close such a team and merged work is not in your project yet, Helm asks whether to put it in, keep it or throw it away. What you keep when you stop can still be put in from the result until you close the team. Folders with work that is not merged stay, and Helm tells you where they are. If something outside Helm changed the folder with the merged work, Helm tells you that too.
- When you start a new team while an earlier one still waits to go on, Helm first asks what becomes of the earlier one.
- Nova knows teams with several builders. Ask her for one and she reads out what would start: the goal, the project, which agents, how many, the commands Helm runs, what Helm knows about whether the builders ask you for permission, and whether your memory is short. The team starts only after you say "I approve starting", and only as she read it out: if something changed meanwhile, she asks again. Ask to see the start window first, or give her a goal that is too long to read out, and she fills that window in for you to check and start. She never turns on "Builders do not ask for permission": only you can, in that window. She can tell you what every agent does, who waits for you and what it asks. Answering, pushing and stopping such a team stay your own click, and while the team is at work she types nothing into its windows.
- The demo plays a team with several builders: two builders, one question for you, and the merged result.

### Changed
- Teams: the Manager is now called the Orchestrator, in the team's windows, its texts and what Nova says.
- Nova no longer presses Send in the mockup preview, and she changes nothing in the Start a team window once it is open. Both are up to you.
- Send to Claude from a terminal or the pad, and "Ask Claude why", no longer go to a team's agent that waits for your answer, or to any agent of a team with several builders that is at work.

### Fixed
- Teams: a builder or reviewer that runs in Claude Code is now also stopped from committing or pushing when "Claude status in Helm" is off in Settings, and when it writes the command in a more unusual way. Searching the project for words such as "git push" is no longer stopped.
- A double click on Send in the mockup preview sends your pick once, not twice.
- While Claude or Codex still asks whether you trust a folder, Helm types nothing into that window: no team reminder, no Esc when you stop a team, and no Send from the mockup preview or the browser panel. In Claude an Enter there could mean No and close it.
- A team that is at work in one Helm window is no longer offered or started in a second Helm window.
- When an agent's program sent Helm two requests at once, the first one could be lost: a step in Helm's browser or the result of a push, and in a team with several builders also a question, a note or finished work. The first one is now carried out, and the agent is told to do one thing at a time.

## [0.20.1] - 2026-12-25

### Added
- Teams: when a task is unclear, the builder can ask the manager and go on with the answer, instead of guessing. The question shows in the team, and the manager asks you when only you can say.
- A file name on its own in a terminal, such as `cart.js`, can be clicked too. When several files in the project have that name, a list asks which one.

### Fixed
- A file an agent names by only the last part of its path, such as `evidence\picture.jpg`, can be clicked in the terminal: Helm finds it in the project, also in folders Git ignores. When several files match, it takes the newest.

## [0.20.0] - 2026-12-25

### Added
- Teams show one agent at a time. Only the manager opens at the start; it splits your goal into tasks, and they show in a list with how far each one is. The builder comes up when it gets a task and goes away when it is done, then the reviewer, and the manager stays. Click Builder or Reviewer at the top to look at a hidden window.
- Auto-model for Codex: Helm can pick the model and effort for each message in the Codex windows it opens. Turn it on in Settings > Agents, choose which models it may use and the highest effort of each. A follow-up keeps its model, and a model you choose with /model stays for that conversation. It is off until you turn it on, and Nova can turn it on or off.
- With Auto-model on, Codex also chooses a model for each helper agent it starts, within the models and highest efforts you set. Codex asks you once to trust this.
- Teams can run your project's own check, such as `npm test`, each time the builder is done. A check that fails goes back to the builder before anyone reviews it. You set it in Start a team, and Helm remembers it for the project.
- A team goes on after Helm was closed: at the next start Helm asks, and brings back the manager and the one at work with their tasks.
- Helm notices by itself when the same problem stays or a fix changed nothing, and asks you after 3 times. An agent that stops without handing in its work is reminded.
- Each task of a team gets a reviewer that starts new, so it judges only that task.
- A team's manager can ask to commit and push once the work is reviewed. Helm shows you the branch, the files and the message, and does it only when you click Push.
- A link clicked in a chat or terminal asks whether to open it inline in Helm or in your own browser. Tick "Remember my choice for this window" to keep the answer for that window. Plain web addresses in the text are clickable too.
- In a team, a builder or reviewer that runs in Claude Code is stopped when it tries to commit or push.
- Settings > Agents: choose the model and effort that new Codex sessions start with, in rows like Claude's. It is saved in Codex's own settings, so it also counts outside Helm. Nova can change it too.
- A browser inside Helm. The globe beside the window buttons (Ctrl+Shift+F7) opens a panel at the right, next to your windows, with tabs, back, forward and reload, and an address field that also searches. Drag its edge to change the width. A new tab lists the dev servers that run now and the pages you opened last. Websites keep you signed in, passwords can be saved, and websites cannot reach Helm, your files or your terminals.
- Point, in the browser: click something on the page, say what should change, and Claude, Codex or OpenCode gets your note with the exact place.
- Your agents can use the browser: open a page, read it, look at it, click and type. The window asks you first for each site: Yes, Always on this site, or No. The agent's window sits beside the page while it works, with a list of its steps at the top (each one ticked when it is done), you can take over and hand back at any time, and your windows go back when it is done.
- Settings > Browser: open web links in Helm, let agents use the browser or not, the sites they may always use, and clear browsing data.
- Nova can open a page or a search in the browser, and close it.
- Light mode. Settings > Appearance has three choices, each on its own: Mode (Light, Dark or Match Windows), Style (Glass, or Quiet and flat) and Terminals (same as Helm, Light or Dark). They apply at once, also to open windows. Helm looks as before until you change one.
- The first-run setup asks for the same three choices, and Nova can change them ("switch to light mode").
- Light terminals: colors that a program picked for a dark background are made dark enough to read, and Claude Code starts with its own light theme in Helm's windows. Your Claude settings are not changed.
- Your agents can work together. Tell one agent to get help from another ("have Codex review this"): Helm asks you first, opens the other one beside it, and brings its answer back. You can tick "Don't ask again for this session". The switch is in Settings > Agents.
- Teams: right-click a project, or open the + menu, and choose Start a team. A manager plans the tasks, a builder does them and a reviewer checks them, until your goal is met or after 3, 5 or 10 rounds. Any agent can take any role. The three windows are one group you can move, fold, fill, minimize and close together, the one at work stands out, and the group turns orange when it needs you.
- Nova can start a team, tell you how it is going, pause it and stop it.
- One setup on the first run: your projects folder, which AI agents you use, what Helm adds to them, Nova and her key, her voice, and the main settings, one step at a time. The installer now only installs.
- Codex windows show when Codex works, finishes or needs you, with a notification. Turn it on in the setup or in Settings > Agents.
- Auto-model for everyone: Settings > Agents installs the auto-model and watch mods into Claude Code with one click, and takes them out again. Your own copies are left alone.
- Codex and OpenCode beside Claude Code. Turn on the ones you use in Settings > Agents, and choose which one opens first. The + menu, the right-click menus and every project card open each of them, in a window with its own color, mark and name. The windows come back after a restart, and Codex returns to the session it was in.
- Helm finds the agents on your PC by itself, also OpenCode when you have only its desktop app. One that is missing has an Install button, which runs its installer in a terminal you can watch.
- On the first start on a new PC, Helm asks which AI agents you use.
- Nova can open Codex or OpenCode in a project.
- Usage at the top of Helm: Claude and Codex each get a pill beside the window buttons with how much of the 5-hour and 7-day limits is used. A click shows when each limit resets, and a pill turns red from 80%. A pill shows once Helm has a reading: Codex's comes from the sessions it saves on your PC.
- Nova can tell you how much of your Codex limits is left.
- Grid, Side by side, Stacked and Focus now stay on. The windows fit the board again when you fold, hide or resize the sidebar, resize Helm, or open, close, minimize or bring back a window, until you move or resize a window yourself. The layout that is on is checked in the layouts menu, and it comes back with your windows after a restart. Cascade is still laid out once.
- Links in a Markdown preview work: a web link opens your browser, a file opens in Helm (a script is shown, never run), and a link to a heading scrolls to it.

### Changed
- The browser panel slides in from the right and out again, the way the sidebar does, and your windows move with it (no motion with Reduce effects or Windows' reduced motion).
- Settings > Agents: the Claude Code and Codex sections fold, and a folded one says in short what is set.
- Settings > Agents shows only what belongs to the agents you have on. Claude's settings and models are hidden while Claude is off.
- Ctrl+Shift+A and a double-click on the board open the agent you chose to open first. That is Claude Code until you change it.
- Settings is easier to find your way in: nine sections in four groups, plain rows with one short line each (the rest behind More), and a search that shows the matching settings from every section, ready to change. Administrator, notifications and the update check are in General, shells and search in Terminals, Ship is now Pushing, Nova API is now Nova keys and usage, and What's new opens from About and logs.
- The 5-hour and 7-day limits are no longer repeated under every Claude window. The model, context and cache stay there.
- For contributors: `npm run e2e:affected` remembers what passed and runs only the tests that a change since then touches, runs shared tests once, and tries a failure again on its own.

### Fixed
- The team's group can be resized from every edge and corner, not only the bottom right.
- A team goes on when you ask its manager for more after the goal was reached. Before, the windows stayed open but the team answered that it was closed.
- Nova: "tell Claude to commit" goes to Claude instead of Ship, "hide your dock" hides the dock and not Nova, asking what is on your to-do list opens it, and she no longer says she cannot open websites or start a team.
- Nova: "pull" no longer turns into a push, switching a branch goes through Git instead of Claude, a request with several jobs gets a plan first, and a shell command is shown on a card before it runs.
- Cloning works from any git host, not only GitHub: paste a Bitbucket, GitLab, Azure DevOps or own-server address, or the whole `git clone` line. If the host needs a sign-in, Git's own sign-in window opens.
- Claude windows now start when Claude Code was installed while Helm was running, and when it was installed with npm and the terminal is Windows PowerShell.
- On a new PC, Helm's Claude Code hooks are there from Claude's first session, also when Claude Code was installed but never opened.
- Times in the Excel preview no longer show a minute early (14:30 as 14:29).
- The CSV preview now splits files that use semicolons, tabs or `|` between columns correctly.
- A layout with more windows than fit at their smallest size now overlaps them evenly inside the board, instead of running past its edge.
- The Markdown preview now shows tables, numbered, nested and task lists, quotes, all heading sizes, italics, strikethrough, rules and pictures from your disk. Lines that wrap in the file are one paragraph again. Pictures from the web are not loaded; their text links to them.

## [0.19.0] - 2026-12-22

### Added
- A highest effort for each model auto-model may use, set with a slider from Low to Max, in Settings > Agents for every session and in the gear of a Claude window for that session. Every model starts at High, as before, and subagents never go above High.
- The models auto-model may use now show their current version, such as Opus 5.6. The auto-model mod asks Anthropic for the list once a day, and a new kind of model shows up by itself, turned off until you turn it on.
- Auto-model now raises the effort or picks a stronger model when you say the last try was wrong, and gives bugs in existing code, flaky tests and schema changes more effort from the start (in the auto-model mod).

### Changed
- In a project's sidebar, a click on a folder now opens it in place, like a tree, and another click closes it. Several folders can be open at once, their names stay at the top while you scroll, and Helm remembers which were open. Changed files and New files stay in view.
- Back in the sidebar now always goes to your projects, and Forward returns to the project you left.

## [0.18.1] - 2026-12-21

### Changed
- The name pill in each window's title bar now has white text, so it reads clearly on its colored background.

## [0.18.0] - 2026-12-20

### Changed
- Nova has a new look: a star of light whose shape and color show what she is doing. Resting is gold stacked rings, listening a cyan wave that follows your voice, thinking an amber spiral, working a violet globe with a radar sweep, and speaking gold rings that pulse with her voice. She flares when a talk starts or you say Hey Nova, and turns into a dim red ember when she is offline or a talk could not start. It replaces the shapes that changed at random, and the setup wizard shows the new look too.

## [0.17.0] - 2026-12-20

### Added
- Nova check: a card that checks everything Nova needs (key, web search, microphone, speaker, wake word, today's use, connection) and offers a fix for each problem. It opens when a talk cannot start, from Nova's menu, or when you ask Nova whether everything is set up.

### Changed
- The dock's right-click menu (on the bar and on Nova) now has two inner menus, Dock size and Dock position, in place of six separate items.

## Older versions

This file starts with 0.17.0. Versions 0.1.0 to 0.16.0 are in [CHANGELOG-ARCHIVE.md](CHANGELOG-ARCHIVE.md).

A version number that is a link shows what changed in the code since the tag before it. 0.21.0 and 0.22.0 have no tag, so 0.21.1 and 0.23.0 include their changes.

<!-- With each release: add its line below, and start [Unreleased] at the new tag. -->

[Unreleased]: https://github.com/blakazulu/nova/compare/v0.30.0...HEAD
[0.30.0]: https://github.com/blakazulu/nova/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/blakazulu/nova/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/blakazulu/nova/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/blakazulu/nova/compare/v0.26.1...v0.27.0
[0.26.1]: https://github.com/blakazulu/nova/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/blakazulu/nova/compare/v0.25.3...v0.26.0
[0.25.3]: https://github.com/blakazulu/nova/compare/v0.25.1...v0.25.3
[0.25.1]: https://github.com/blakazulu/nova/compare/v0.24.0...v0.25.1
[0.24.0]: https://github.com/blakazulu/nova/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/blakazulu/nova/compare/v0.21.1...v0.23.0
[0.21.1]: https://github.com/blakazulu/nova/compare/v0.20.1...v0.21.1
[0.20.1]: https://github.com/blakazulu/nova/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/blakazulu/nova/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/blakazulu/nova/compare/v0.18.1...v0.19.0
[0.18.1]: https://github.com/blakazulu/nova/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/blakazulu/nova/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/blakazulu/nova/compare/v0.16.0...v0.17.0
