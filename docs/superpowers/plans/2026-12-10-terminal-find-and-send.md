# Terminal find and Send to Claude Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Everything is in [part 275](../../../page/script/275-terminal-find-and-send.js); the tests are in [terminal-find.spec.ts](../../../e2e/tests/terminal-find.spec.ts). The search addon it adds is a file of the repo, never loaded from the network ([lib/README.md](../../../lib/README.md)). Design: [find and send](../specs/2026-12-10-terminal-find-and-send-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bottom find strip in every terminal window (Ctrl+F) with Send output to Claude and Copy output for the output since the user's last Enter.

**Architecture:** One new page part, `page/script/275-terminal-find-and-send.js`, owns everything (`tf*` functions, state on the tile as `t.tf`), hooked into `createTerm` at three points (Enter, keys, title bar icon). Find uses xterm's search add-on, vendored into `lib/xterm` and loaded on first use. Send reuses the cockpit's screen reading and a no-Enter variant of Nova's typing.

**Tech Stack:** Plain JS in the stitched page, xterm 6.0.0, `@xterm/addon-search` 0.16.0, Playwright e2e (app and demo projects).

**Spec:** `docs/superpowers/specs/2026-12-10-terminal-find-and-send-design.md` (read it, including "Calls made after the builder check"). The look: `mockups/round63/b-bottom-strip.html`.

## Global Constraints

- Work on `master`; no branch. Commit after each task with a plain message: no `Co-Authored-By`, no AI attribution. Never push.
- **E2e runs only in Task 6** (the user's rule: e2e only before a rebuild). Tasks 1 to 5 write their tests but do not run Playwright; they check with `node tools/stitch.mjs > /dev/null` (the page stitches) and `cd e2e && npx playwright test --list tests/terminal-find.spec.ts` (the spec compiles).
- Terminals only (`t.kind==='term'`), not Claude windows.
- Never per-output-chunk or per-scroll DOM work; error lines are scanned when the strip opens, on a find move, and at most once a second while it is open and new output came.
- Logging: counts and times only (`log.info('term','find',{matches,ms})`, `{lines,dropped}` for send/copy). Never the query, output, command, project or path.
- Every key is a `KEYS` row and its handler carries `/* keys: <ids> */`; every new KEYS id gets a `NOVA_RUN`, `NOVA_SAME`, `NOVA_BY_TOOL` entry or a `NOVA_SKIP` reason (`page/script/660-nova-acts-tools.js`).
- Sizes in CSS are `calc(Npx*var(--k))`. Motion under 200 ms, ease-out, transform/opacity, none under reduced motion.
- User-facing text: no em or en dashes, no emojis.
- Exact copy: toasts "Sent N lines to Claude in <project>", "Copied N lines"; count "3 of 12" / "No results"; header line "Output of `<command>` in <project>:" then the output in a ``` fenced block; over 400 lines the block starts with "(N earlier lines left out)"; cap 400 (`TF_CAP`).
- A new part goes into `page/order.txt` (right after `script/270-function-createterm.js`) and into `e2e/areas.json` `html.parts` with `["@terminal"]`, in the same task that creates it.

## Review Focus

1. A dev server where the user pressed Enter at a "press Enter to restart" prompt: Send must still send everything since `npm run dev` (the mark moves only while the terminal is idle). Test in Task 2.
2. Output with CJK, emoji or a Windows path with spaces, and wrapped long lines: sent text equals what the screen shows, wrapped lines joined into one. Test in Task 2.
3. Claude's input box already has text, or Claude is working: Send still pastes; with a question or menu up it refuses and types nothing. Test in Task 4.
4. Ctrl+F while `less`/`vim` is up (alternate screen) reaches the program and the strip does not open. Test in Task 3.
5. A terminal outside any project with two Claude windows open: the menu lists both plus "Open Claude here". Test in Task 4.

---

### Task 1: Vendor the search add-on

**Files:**
- Create: `lib/xterm/addon-search.js`, `lib/xterm/LICENSE-addon-search`
- Modify: `lib/README.md` (table row), `e2e/tests/offline.spec.ts` (hash list)
- Create: `page/script/275-terminal-find-and-send.js` (only `tfLib()` for now); modify `page/order.txt`, `e2e/areas.json`

**Interfaces:**
- Produces: `tfLib(): Promise<void>` resolves once `window.SearchAddon` exists; loads `lib/xterm/addon-search.js` by a `<script>` tag on the first call only (one shared promise), never at start, never from the network.

- [ ] **Step 1:** `npm pack @xterm/addon-search@0.16.0` in the scratchpad; copy `package/lib/addon-search.js` and `package/LICENSE` byte for byte (check its peer range accepts `@xterm/xterm` 6.0.0; if not, stop and report).
- [ ] **Step 2:** Add the README row `xterm/addon-search.js` | `@xterm/addon-search` 0.16.0 (`lib/addon-search.js`) | MIT, `xterm/LICENSE-addon-search`, and add its sha384 to the list in `offline.spec.ts`. Add a test there: after `tfLib()` in the demo, `typeof SearchAddon.SearchAddon === 'function'` and no network request was made.
- [ ] **Step 3:** Write `tfLib()`; check `tools/build-web.ps1` copies all of `lib/xterm` (it copies the folder; confirm, do not change it otherwise).
- [ ] **Step 4:** `node tools/stitch.mjs > /dev/null` and `cd e2e && npm run check:tags` pass.
- [ ] **Step 5:** Commit.

### Task 2: The last-Enter mark and the output text

**Files:**
- Modify: `page/script/275-terminal-find-and-send.js`, `page/script/270-function-createterm.js` (the `term.onData` handler, one call)
- Test: `e2e/tests/terminal-find.spec.ts` (create; `describe` blocks tagged `@terminal` plus `@app` / `@demo`)

**Interfaces:**
- Produces:
  - `tfMark(t, d: string): void` called from `term.onData` for kind `term` with what the user typed; when `d` contains `\r` and `t.state!=='busy'` (idle at a prompt), it disposes the old `t.tf.mark` and sets `t.tf.mark = t.term.registerMarker(0)` (a multi-line paste counts once).
  - `tfOutput(t): {text: string, lines: number, dropped: number, fromTop: boolean, cmd: string} | null` - `null` while `t.term.buffer.active.type==='alternate'` or before any mark; from the mark's line (or line 0 when the mark is disposed: `fromTop: true`) to the last non-empty line, `translateToString(true)` with `isWrapped` lines joined; at most `TF_CAP` = 400 lines (the last ones), `dropped` the rest; `cmd` is the mark's line with the prompt removed (text after the last `> ` or `$ `, trimmed).
  - `tfMessage(out, project: string): string` - the exact header and fenced block from Global Constraints.
- [ ] **Step 1: Write the tests** (demo and app): after typing `echo one` Enter and some output, `tfOutput(t).text` starts with the command line and ends with the last output line; an Enter typed while `t.state==='busy'` does not move the mark; 450 printed lines give `lines===400`, `dropped===50` and the message starts with "(50 earlier lines left out)"; a wrapped 300-character line comes back as one line; a line with `日本語`, an emoji and `C:\Program Files\x y` comes back exactly; `null` on the alternate screen (`printf '\x1b[?1049h'` or the demo's equivalent write).
- [ ] **Step 2:** Implement `tfMark`, `tfOutput`, `tfMessage`; call `tfMark(t,d)` from the existing `term.onData` handler for non-agent terminals.
- [ ] **Step 3:** Stitch check and `--list` check (Global Constraints).
- [ ] **Step 4:** Commit.

### Task 3: The strip and find

**Files:**
- Modify: `page/script/275-terminal-find-and-send.js`, `page/script/270-function-createterm.js` (key handler, title bar icon), `page/script/060-keyboard-shortcuts-one-table.js` (KEYS rows), `page/script/660-nova-acts-tools.js` (Nova entries), a style part for the strip CSS (add the rules to the part that holds terminal window styles; find it with `grep -n "\.tile .bar" page/style`)
- Test: `e2e/tests/terminal-find.spec.ts`

**Interfaces:**
- Consumes: `tfLib()` (Task 1), `tfOutput` (Task 2).
- Produces: `tfOpen(t): Promise<void>`, `tfClose(t, refocus = true): void`, `tfFind(t, dir: 1 | -1): void`, `tfErr(t, dir: 1 | -1): void`, `TF_ERR: RegExp[]` (the error-line table: `/\berror\b/i`, `/ERR!/`, `/\bfailed\b/i`, `/Exception\b/`, `/^Traceback/`, `/panicked/`, `/\bfatal\b/i`, `/\bTS\d{3,5}:/`); state `t.tf = {mark, el, addon, q, cs, re, errs: number[]}`.
- KEYS rows (fixed keys): `term.find` Ctrl+F "Find in the terminal's output"; `tf.next` Enter, `tf.prev` Shift+Enter, `tf.case` Alt+C, `tf.regex` Alt+R, `tf.err-next` F8, `tf.err-prev` Shift+F8, `tf.close` Esc (each "in the find strip"). Nova: `term.find` in `NOVA_RUN` (opens the strip on the named terminal); the `tf.*` ids in `NOVA_SKIP` ("keys of the find field").
- [ ] **Step 1: Write the tests:** Ctrl+F in a terminal opens `.tf-strip` with the field focused and the terminal's rows fewer than before; typing `error` shows "N of M" and marks matches; Enter and Shift+Enter move the current match; Alt+C and Alt+R toggle (`aria-pressed`); a bad regex sets the field's error state and no toast; F8 / Shift+F8 scroll to the next and previous error line; red ticks exist for each error line (count equals the error lines); Esc closes, rows come back, the terminal has the focus; Ctrl+F does not reach the shell (no `\x06` written: spy on `t.sess.write`); on the alternate screen Ctrl+F reaches the program (`\x06` written) and no strip opens; the title bar icon opens it too; nothing logged contains the query (read the log lines of the run).
- [ ] **Step 2:** Implement the strip from the mockup's markup and CSS (Helm tokens, `--k` sizes); open and close refit once through `t.onFit()`; load the add-on via `tfLib()` and `term.loadAddon` once per terminal; decorations on, the current match stronger; error ticks drawn once per scan (Global Constraints timing).
- [ ] **Step 3:** In `attachCustomKeyEventHandler`, for kind `term`: Ctrl+F (no Shift, no Alt, `e.code==='KeyF'`) on the normal buffer calls `tfOpen(t)` and returns false, with `/* keys: term.find */`. The strip's own keydown handler carries `/* keys: tf.next tf.prev tf.case tf.regex tf.err-next tf.err-prev tf.close */`.
- [ ] **Step 4:** Stitch check, `--list` check, and `node --test e2e/affected.test.mjs`.
- [ ] **Step 5:** Commit.

### Task 4: Send output to Claude and Copy output

**Files:**
- Modify: `page/script/275-terminal-find-and-send.js`, `page/script/670-nova-acts-the-claude-tools.js` (the no-Enter paste)
- Test: `e2e/tests/terminal-find.spec.ts`

**Interfaces:**
- Consumes: `tfOutput`, `tfMessage` (Task 2); `novaClaudeReady`, `picText`, `ckApply`, `AGP.screen`, `ckLines`, `projOf`, `openAgent`, `toast`.
- Produces:
  - `novaPasteNoEnter(t, text): {ok: true} | {why: string}` in the 670 part: reads the screen like `novaClaudeReady` but refuses only for a closed or ended window, a question or a menu (`a.st==='waiting'||p.ask?.menu||a.ask`), or one still starting; otherwise writes `picText(t, text.replace(/\n/g,'\r'), text)` (one bracketed paste) and never `\r`. Text already in the box and a working Claude are fine.
  - `tfTargets(t): {proj: string | null, wins: Tile[]}` - Claude windows (`kind==='agent'`, not dead) of `projOf(t.cwd)`, newest first; with no project, every Claude window.
  - `tfSend(t): Promise<void>` - none or several targets: a menu (`openMenu`) listing them by `ckName`, plus "Open Claude in <project> and send" (or "Open Claude here and send" with no project) which opens one with `openAgent(t.cwd)` and pastes once `novaClaudeReady`-style readiness says idle (at most 30 s, then a toast and nothing typed); one target: paste at once. On success: the Claude window to the front with the focus, toast "Sent N lines to Claude in <project>". On refusal: toast the reason, nothing typed.
  - `tfCopy(t): Promise<void>` - `navigator.clipboard.writeText(tfMessage(...))`, toast "Copied N lines".
  - Both buttons disabled with a tooltip while `tfOutput(t)` is `null`.
- [ ] **Step 1: Write the tests** (demo and app; the demo's Claude window): one Claude window in the project receives one bracketed paste with the header and fence and no `\r` after it; the toast text is exact; text already typed in Claude's box: still pasted; a Claude window showing a question: refused, toast, nothing written; two Claude windows: the menu lists both, the pick receives it; no Claude window: the menu's "Open Claude in <project> and send" opens one and it receives the paste; a terminal outside any project with two Claude windows: the menu lists both plus "Open Claude here and send"; Copy puts the same text on the clipboard; before any Enter both buttons are disabled; no log line carries the output or the command.
- [ ] **Step 2:** Implement; add `term.send` and `term.copy-output` as `helm_action` entries in `NOVA_RUN` (with KEYS rows of no key, `k:[]`, if the table requires a row for every Nova action; follow how other button-only actions are listed) so "send the build output to Claude" works by voice.
- [ ] **Step 3:** Stitch check and `--list` check.
- [ ] **Step 4:** Commit.

### Task 5: Docs and changelog

**Files:**
- Modify: `CHANGELOG.md` (`## [Unreleased]` > `### Added`), `docs/ARCHITECTURE.md` (a "Terminal find and Send to Claude" paragraph in the terminals section), `.claude/rules/architecture.md` (one bullet under "Windows on the board": `tf*`, `t.tf`, the mark rule, the cap, the no-Enter paste, the logging rule), `docs/ROADMAP.md` (item 6 of "What a developer would add next" and "Send last error to Claude" in "Logs into agents" marked done, with the date 2026-12-10).
- [ ] **Step 1:** CHANGELOG entry, for users: "Find in a terminal: Ctrl+F (or the search icon) opens a strip under the terminal to find text in its output, with match case, regular expressions and a jump between error lines (F8). Its Send output to Claude button sends everything since your last Enter (a whole build, or everything since the dev server started) to the project's Claude window as a paste, without pressing Enter; Copy output copies the same text. Works in the demo too."
- [ ] **Step 2:** The doc paragraphs; then commit.

### Task 6: Run the affected e2e tests (before the rebuild)

- [ ] **Step 1:** Tell the user first what will run and why (Global Constraints and the project's testing routine). Then `cd e2e && npm run e2e:area -- terminal boot hotkeys nova` (the areas these parts and `offline.spec.ts` map to; check with `--dry` first and say the count). Untracked files outside the change make `e2e:affected` pick the full suite: say so instead of running it.
- [ ] **Step 2:** Fix failures in the owning task's files; rerun only the failing specs (whole spec files, since some tests depend on the one before).
- [ ] **Step 3:** Commit the fixes. Report the counts.
