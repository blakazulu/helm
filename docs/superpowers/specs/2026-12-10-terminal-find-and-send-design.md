# Terminal find and Send to Claude (round 63 B)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. See [part 275](../../../page/script/275-terminal-find-and-send.js) and [terminal-find.spec.ts](../../../e2e/tests/terminal-find.spec.ts). Find uses xterm's search addon, one of the files kept in the repo ([lib/README.md](../../../lib/README.md)). The picks are under "Terminal find and Send to Claude" in [DECISIONS.md](../../DECISIONS.md). Steps: [the plan](../plans/2026-12-10-terminal-find-and-send.md).

## Why

When a build or a dev server fails, the user copies the whole output of the terminal and pastes it into Claude. This makes that one click, and adds find in a terminal's output (which the roadmap needed anyway for "Send last error to Claude"). Roadmap: "What a developer would add next" 6 and "Logs into agents".

## What the user decided

- **The look is round 63 B** (`mockups/round63/b-bottom-strip.html`): a strip docked at the bottom of the terminal window. Left: find (field, "3 of 12", previous, next, match case, regular expression, jump to the next error line). Right: "Send output to Claude" and "Copy output", then close. Error lines show as small red ticks in the terminal's scrollbar.
- **What gets sent is the output since the user's last Enter in that terminal** (approach A). No shell hooks and no guessing at error lines: everything from the command line the user ran to the bottom, so a whole `npm run build` run or everything since `npm run dev` started.
- **Ctrl+F in a terminal opens find** (it no longer reaches the shell as "cursor right"). Search in files stays Ctrl+Shift+F everywhere.

## Goals

- One click sends a build's or a dev server's output to the right Claude window, with nothing to select or copy.
- Find in a terminal's output, with previous and next and every match marked, and a jump between error-looking lines.
- Works in the app and the demo, with every shell.

## Non-goals

- No shell integration (prompt marks, exit codes). No error parsing beyond marking lines that look like errors.
- No find inside Claude windows' own screens in this round (they are agent windows, not plain terminals). Terminals only (`kind` `term`).
- No new animation style; the strip opens and closes like Helm's other small panels.

## Anti-goals

- Never per-output-chunk DOM work or per-chunk scanning: error lines are found when the strip opens and when find runs, not as output arrives.
- Never log the find text, the output, the command or anything sent; counts and times only.
- Never press Enter in the Claude window for the user.

## Behavior

- **Opening:** Ctrl+F while a terminal has the focus, or the search icon in the terminal's title bar (as in the mockup). The strip docks under the terminal inside its window; the terminal fits again to the smaller height (one refit, as a resize does). Esc in the strip, or its close button, closes it and gives the terminal the focus back. A KEYS row `term.find` (fixed key; `/* keys: term.find */` on its handler).
- **Keys inside the strip** (only while the find field or a strip button has the focus, so the shell never sees them): Enter next, Shift+Enter previous, Alt+C match case, Alt+R regular expression, F8 next error line, Shift+F8 previous error line, Esc close. Each is a KEYS row with its handler comment.
- **Find:** xterm's search add-on (`@xterm/addon-search`, latest stable), vendored into `lib/xterm` byte for byte like the other add-ons (`lib/README.md`, license file), loaded from Helm's own files on the first Ctrl+F, never at start and never from the network. All matches marked, the current one stronger; the count reads "3 of 12" or "No results". A bad regular expression shows as the field's error state, not a toast.
- **Error lines:** a fixed table of patterns (`error`, `ERR!`, `failed`, `Exception`, `Traceback`, `panicked`, `fatal`, TypeScript's `TS1234:` and the like) marks lines as error lines; they get the red ticks in the scrollbar and F8 moves between them. Scanned when the strip opens and again only when the user asks to move (or at most once a second while the strip is open and new output came), never per chunk.
- **The last Enter:** when the user types Enter (`\r`) into a terminal, Helm registers an xterm marker at the cursor's line (`term.registerMarker`), replacing the previous one. The output is the buffer from that line (the command line itself included) to the last line with text, wrapped lines joined. If the marker was trimmed by the scrollback cap, the output starts at the top of the buffer and says so. Over 400 lines: the last 400, with a first line saying how many were left out.
- **Send output to Claude:** the target is the Claude window of the same project (`tileProj`). One: send. Several: a small menu to pick (newest first). None: a menu with "Open Claude in <project> and send" and the other projects' Claude windows. The text goes in through the same safe path Nova uses (`novaClaudeReady` and `novaType`: Claude idle or done at its input box, no menu, no question); if Claude is busy or asking something, a toast says so and nothing is typed. What is typed: one line naming the command and project ("Output of `npm run build` in shop:"), then the output in a fenced block. Enter is never pressed; the Claude window comes to the front with the focus in its input. A toast confirms: "Sent 27 lines to Claude in shop".
- **Copy output:** the same text to the clipboard; toast "Copied 27 lines".
- **Disabled state:** Send and Copy are disabled (with a tooltip) until the terminal has had an Enter.
- **Nova:** `term.find` needs a `NOVA_RUN`, `NOVA_SAME`, `NOVA_BY_TOOL` entry or a `NOVA_SKIP` reason (the rule for every new KEYS id); Send to Claude gets a `helm_action` entry so "send the build output to Claude" works by voice.
- **Demo:** the demo's fake shells get the same strip and actions; Send goes to the demo's Claude window.

## Constraints

- Hard rules in `CLAUDE.md`: both worlds, no per-chunk or per-scroll DOM work, logging counts only, KEYS as the one table, xterm add-ons vendored and offline.
- The WebGL renderer stays on (the search add-on's decorations work with it; check on a real build).
- New part file(s) under `page/script/` go into `page/order.txt` and `e2e/areas.json` `html.parts` with the `@terminal` tag.
- Tests: `e2e/tests/terminal-find.spec.ts` (app and demo): find, count, next and previous, case and regex, error jumps, the last-Enter range, the 400-line cap, Send to one, several and no Claude windows, Copy, Esc, Ctrl+F not reaching the shell, no logging of text.

## Calls made after the builder check (Claude's, for the user to check)

- **No Enter, as a paste.** Send uses a new variant of Nova's typing path that pastes the text as one bracketed paste (newlines kept) and never presses Enter. Nova's own `novaType` keeps pressing Enter as before.
- **Text already in Claude's input box:** Send pastes anyway, where the cursor is, as a manual paste would. It refuses (toast, nothing typed) only while Claude shows a question or a menu, so an answer is never typed by accident (the cockpit rule). While Claude is working, Send waits until it is idle or done (at most 30 s), reads the screen again and pastes then, so a permission menu that Helm has not read yet is never answered by the paste (changed after the final review: the cockpit rule comes first).
- **Which Enter moves the mark:** an Enter typed or pasted into the terminal while it is quiet (Helm's idle state for that terminal, at a prompt). An Enter given to a running program (a prompt inside a build, "press Enter to restart" in a dev server) does not move it, so the dev server's output stays the one sent. A multi-line paste moves it once, to its first line. Nova's typing into a terminal counts like the user's.
- **Full-screen programs and clear:** while the terminal is on the alternate screen (vim, less, htop), Ctrl+F goes to the program and Send and Copy are disabled; the strip's icon still opens find on the normal buffer. After `clear` or Ctrl+L the mark may be gone (a disposed marker): the output then starts at the top of the buffer.
- **No project:** a terminal outside any project (or at the root) offers a menu of every open Claude window plus "Open Claude here" in the terminal's folder.

## Left to the builder

- Exact CSS of the strip, copied from the mockup into Helm's tokens (`--k` sizing).
- How the red ticks are drawn (the search add-on's overview ruler or Helm's own scrollbar overlay), as long as nothing runs per chunk.
- The exact error pattern table and the fenced-block format details.
