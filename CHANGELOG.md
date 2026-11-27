# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release notes the artifact versions it covers (the version numbers claude.ai shows for https://claude.ai/artifact/DLfcCBCoSNzAxmDz84cafK).

## [Unreleased]

### Added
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

### Changed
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
