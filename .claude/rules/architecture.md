---
paths:
  - "helm.html"
  - "src-tauri/**"
---

# Architecture rules (helm.html and the Rust side)

All page code is the one inline script in `helm.html`. The full walkthrough, the shim table (page call to Rust command) and the Rust module list are in `docs/ARCHITECTURE.md`; the hard rules for all code (logging, frames, both worlds, animations) are in `CLAUDE.md`.

## Two worlds behind one interface

- `FS` and `makeSession` / `makeAgent` start as demo implementations (`demoFS`, `demoSession`, `demoAgent` over the in-memory `FILES` / `ORIG` maps) and are swapped for real ones in `startReal()` (Tauri only).
- UI code only talks to `FS.list/load/orig/write/parent/norm` and session objects with `onData/onState/onExit/onError/write/resize/kill`.
- `IN_TAURI` (`window.__TAURI__`, `<html class="tauri">`) picks the real world; `desktop` is `tauriDesktop()`, each call an `invoke` of a Rust command. Anywhere else `boot()` starts the demo with its banner.
- On Windows the real `FS.norm` trims trailing separators: compare against `FS.sep`, never `FS.norm(FS.sep)` (that is `""`).
- New Rust commands are thin wrappers in `commands`: blocking work on a worker thread through `logging::timed_with`. Every child process joins the kill-on-close job (`job`), so it dies with Helm.

## Window and closing (Tauri app)

- No Windows title bar: the page draws the Glass strip (`buildTopbar`, `.tauri .topbar`).
- Every close request (strip close, Alt+F4, taskbar) goes through `guardClose()`, which acknowledges it to Rust (`close_ack`) and asks `confirmUnsavedAll()` first.
- Helm can always close: `closing.rs` closes it when the page does not answer a request within 3 s, and a third request within 5 s while a prompt is up closes it too.

## Windows on the board

- `makeWindow()` builds every window (title bar, traffic lights, drag with rubber-banding and momentum springs, resize, fold/fill/minimize). `createTerm()` adds an xterm terminal (kind `term` or `agent`), `openFileTile()` a file window (kind `file`). All live in `tiles[]`; `drawLinks()` draws the flowing SVG links; `arrange()` lays them out (grid, side by side, stacked, cascade, focus).
- Resize: eight `.wrz` zones on the frame (`RZ_DIRS`; mostly outside it, at most 3 px inside, 1 px at the top, 8 px in the corners) plus the corner `.grip`, one handler: clamps as the grip always did (at least 300 x 170), left and top edges move the window so the opposite edges stay put, one refit per frame, `rzLabel()` shows "W × H" by the pointer. Watch windows and folded ones have no zones.
- Minimize (orange light): `minimize(t)` / `restore(t)`, `t.mz`, class `mz` = `display:none`. A WAAPI scale-and-fade into the window's bar button (Files for a file window), 280 ms strong ease-in-out, reversible half way; keys instant, reduced motion fades only. While minimized the WebGL addon is disposed (`gpuMz`) and `onFit` does nothing; pty, buffer and output go on. `jump(t, instant)` restores.
- Links, `arrange`, `pullIn` / `clampAll`, `dockPins` and `boardScroll` skip minimized windows; "out of sight" checks use `away(t)` (folded or minimized).
- Fold is `fold(t)` (Ctrl+Shift+H and the bar menu). Watch windows have no bar button, so their orange light still folds. Double-click on a title bar fills.
- A Claude session's place (`plc*`, `canvas-terminal-session-places`): reopened (`openAgent` with `--resume <id>`), it comes back where it was. New code by which the user moves or resizes a window calls `plcNote` with where it ends; code that stops its springs calls `plcStop`; clamping to the board never calls either. Use `t.sid` for a window's session (`CK.sess` forgets it when Claude ends).

## File view and previews

- `fileView()` serves the peek overlay (`openPeek`) and pinned file windows: Preview (Markdown, images), Edit (textarea over a highlighted `<pre>`, `hl()`), side-by-side Diff (`diffLines` + `sideRows`) against the last commit. Saves go through `FS.write`; closing an unsaved file goes through `askSave` / `askChoice`.
- PDF, Word, HTML, CSV, TSV and Excel get a preview with the Inspector side panel (`pvKind`, `pvMount`, `makePreview`, `inspPanel`; round 5 variant 2). Binary ones load through `FS.bytes(path, cap, head)` (Tauri `helm_read_bytes`, raw bytes; demo `DEMO_BIN`, built on first open) as kind `doc` (Preview only); HTML, CSV and TSV stay text with Preview first.
- Preview libraries (`PV_LIBS`: pdf.js, mammoth, read-excel-file) load from jsdelivr with SRI only on first use (`pvLib`); never add one to startup.
- Word HTML goes through `cleanDocHtml` (allowlist).
- HTML renders in a `sandbox` frame (never `allow-same-origin`) with a CSP meta that blocks the network, scripts stripped until Run scripts. In the app the frame loads `helmpreview://<id>/<file name>` (`src-tauri/src/preview.rs`, its own CSP header), because a `srcdoc` frame inherits the app CSP's script hashes. Relative links get files of the page's own folder and below (`file_in`, `file_type`): CSS, images, fonts, media, `.js` only with Run scripts; never HTML, never outside the folder, never the network.
- WebView2 puts Tauri's globals in every frame: the `helm-frames` plugin deletes `__TAURI__` there.
- `INSP` (`canvas-terminal-inspector`) is the panel state; Ctrl+I (`pvKey`) acts only when a file view has the focus. The preview log gets types, sizes and times only.
- Images, video and audio (`imageViewer`, `mediaViewer`; round 8 variant 1): images load through `FS.bytes` into an `<img>` from a data URL (SVG too, never inline SVG markup). Video and audio go through `FS.media(path)`: in the app a token from `media_open` and `http://helmmedia.localhost/<token>` (`src-tauri/src/media.rs`: one file per random token, HTTP ranges of at most 4 MB read on a worker thread, `media-src` in the app CSP); in the demo a data URL up to `PV_B64`. The view closes its token (`v.media.close()`). Viewers with their own panel set `v.inspector()`.

## Look

- Project colors: `projColor(top)` (`canvas-terminal-project-colors`) colors a project's rail chip, row dot and folder icons (`--fc`), and the border and scrollbar thumbs of its terminals and Claude windows (`tileProj`, class `proj`, `--pc`).
- Scrollbars: native bars hidden everywhere (`*{scrollbar-width:none}`). `QSB` draws one quiet overlay per scroll area in its nearest positioned ancestor, only for an area that scrolls or has the pointer at its edge; scroll and pointer events only note the area, measuring and the thumb transform happen once per frame.
  - Long content (editor, Markdown, diff, PDF, Word, sheets) gets `minimap({box,sc,draw})`, 31px x `--k` wide (`--mmw`, 38 px at the default size), replacing the vertical bar.
  - `overscroll-behavior:contain` only on window-level containers (`.fv-body`, `.side`, ...): inside a scroll area an `overflow:hidden` child would stop the wheel.
  - xterm keeps its own scrollbar, shown only while it scrolls or at its edge (`qs-on`, `qs-nv`), styled to match; it shows only for the user's own scrolling or the edge zone.
  - The pull at the ends is a transform on the area's content, only when already at that end with nothing around it able to scroll that way, capped at 9% of the height, never under reduced motion.
  - Windows' Always show scrollbars (`os_scrollbars_always`) or forced colors switch to thin native bars (`QSB.off`).
- Sizing: all CSS font sizes and control heights are `calc(Npx*var(--k))`; `--k` = chosen size / 13 (16px default). `applySettings()` sets `--k`, `--ui`, `--mono` and updates open terminals.
- Performance: terminals use the xterm WebGL renderer (`useGpu`, max 12, falls back on context loss). State changes update one bar button (`stripState`), never rebuild the bar. `drawLinks()` is coalesced per frame and updates existing paths. Settings has Terminal history (default 2000 lines) and Reduce effects (`html.lite`, no backdrop blur).

## Changes and git

- `REPOS` tracks every git project in the sidebar (root repo plus any folder with `.git`, via `findRepos`). `refreshRepo` gets `git status --porcelain` per project; `CHG` is the union of all changes and drives sidebar badges (`updateBadges`), glows and diffs.
- Only active projects are checked (`activeRepos`: the root's repo, visible project rows, projects with a window or peek): every 4 s while a terminal in them is working, every 15 s otherwise and only while Helm has focus, plus at once when a terminal goes quiet (`refreshSoon`), on focus, and on save (`refreshFor`).
- In the app: one Rust call per project (`git_status`, running `git --no-optional-locks -c core.quotepath=false status`, so it never rewrites `.git/index` and non-ASCII names come through; the `-b` header gives the branch, so the pill follows outside checkouts). `findRepos` uses `find_repos`. A watcher (`watch_set`, `watch.rs`) on the tops of `activeRepos()` calls `refreshFor` per change (`syncWatch` / `watchHit`, at most once a second per project); the timer then runs every 60 s (`pollMs()`), or 4 s if the watcher cannot start or some project could not be watched (`watchFailed`: those keep the 4 s / 15 s rule, watched ones need only 50 s).
- Window git chip (`wg*`, `.bar .wg`; round 25): painted from `updateBadges`, never polled; its menu uses `renderMenu`'s `fn.keep` items for the Switch branch and Merge into sub-menus; git only through `shipGit` / `git_run` (Ship's refusals), one action per project at a time (`wgDo`).
- Rust: overflow rescans are throttled (one per 5 s plus one trailing); Helm's own folders (`e2e::own_dirs`: data, logs, WebView2 profile) are never reported.

## Nova on the board (round 34 C)

- `#nova` (built by `novaMount` on first show, after `#board` in `#surface`, z-index 22) draws round 42 A's swarm (`mockups/round42/a-random.html` + `morph.js`) on two canvases (dots, and a half-resolution bloom under them); keep the look as the user picked it: smooth (eased level, no per-dot high-frequency motion, no random per-frame positions) and sharp at any size (device pixel ratio, shapes built once in `novaShape`). `NOVA.morph` is a demo/sandbox-only test hook. State `NOVA` (shared with Settings > Nova: never reuse its `g`, `lang`, `saveT`, `keys`, `prefs` fields), `nova*` functions; phase 2 uses `novaSetState`, `novaLevel`, `novaCaption`, `novaOnTalk`.
- No frame while hidden (except a hide or show flight until it lands, and the demo's talk stepping while Nova is hidden), `document.hidden`, or at rest while `mxAway()` or reduced motion (`novaRun`); 30 fps at rest, 60 otherwise (a running morph is never rest); geometry only in `novaGeo` at mount and `novaShape` (each shape once, on first use). Only `.nova-hit` takes the mouse; its wheel never reaches what is under it. `clampAll` ends with `novaClampAll`.
- `SET.novaShow` is the switch (`novaShow`, `app.nova`); place in `canvas-terminal-nova`. Under automation Nova starts hidden until shown (`NOVA.auto`), as the tour does. Tests: `e2e/tests/nova.spec.ts`.
- The tour's Nova step and the one-time card (round 36 C; `ONB_NOVA`, `onbNovaSave`, `novaIntroMaybe`) show Nova through `novaHold`, which changes no switch and saves no place. Their key Save and Settings' run one `novaAddTested` (`novaAddKey`, `novaTestKey`; a refused key is removed again); never a second copy of that flow. The card shows only for `ONB_OLD` users and waits (bounded) while anything is open (`novaIntroBusy`); `app.nova` does nothing while `ONB` is open. `novaCaption(text, who)` takes plain text only.
- Voice sessions (phase 2, round 37 A): `novaOnTalk` -> `desktop.helm.novaStart`, events through `novaEvent` (one session at a time, `NOVA.sess`; `NOVA.live` flips false only on `ended`); level events only set `NOVA.lvIn`. Nova and Claude's dictation never share the microphone (`micClick` / `novaOnTalk` refuse); `SET.nova` off and `novaHold(true)` call `novaStop` (turning Nova off also lands a flight at once, `novaFlyEnd`); hiding Nova does not: a hidden Nova talks on, its captions under the NOVA AI button (round 43 A). While she speaks (`novaSpeaking`), Esc (`nova.hush`, first of all Esc handlers) calls `novaHush` (`nova_hush`): her voice stops, the talk goes on, and an Esc Rust had nothing to cut for goes on (`novaEscOn`); a click on Nova or NOVA AI still ends the talk (round 43 A). Rust cleans the microphone with an echo canceller (`nova_audio::Ear` / `Echo`, sonora's AEC3, the speaker's played samples as reference); the barge gate only trusts it once it proved itself. Never log caption text or device names.
- Nova acts (tools): the page owns the catalog (`NOVA_TOOLS`, `novaTools()` sent with `nova_start`) and runs calls (`novaRunTool`, always an answer); Rust answers every call once (the page's answer or the 30 s timeout) and drops a cancelled or dropped-link call. `helm_action` runs `NOVA_RUN` or `HK_RUN` entries on the windows its `window` names (ids from `list_windows`, `t.wid`; names; bar numbers; "all"); a new `KEYS` id needs an `HK_RUN` or `NOVA_RUN` entry, a `NOVA_SAME` or `NOVA_BY_TOOL` entry, or a `NOVA_SKIP` reason (key and mouse mechanics only). Tool logs: the fixed tool name, ok, ms; never arguments or answers. Spoken names go through `novaMatch` (two good matches answer `choices`, never a guess); Nova types into Claude only through `novaClaudeReady` + `novaType` (re-read screen: idle or done at the input box, no menu, no question), never into a waiting window. Waits inside a call go through `novaLeft(ctx, ms)` (the call's 27 s budget); only closing a window or panel, delete, move, copy, rename, paste into a terminal, Ctrl+C in a terminal and saving a file (the `approve` flag in `NOVA_ACTS`; move_items, copy_items, rename_item, delete_items, close_panel but a menu) run only after the user's spoken approval phrase (`novaApprove`: the first call answers `needs_approval`, the same call again runs once `novaHeard` heard the user say it after Nova asked and while she was quiet; one approval at a time); everything else runs at once; delete goes to the Recycle Bin only. Nova never pastes into a Claude window and sends it Ctrl+C only while the cockpit reads it working with no question (`novaClaudeStop`). Never log a phrase or a caption. A success that only reports itself answers `{ok:true}` (Nova confirms it in a word or two).
- Helm's settings file changes only through `settings::update` (one lock; refuses to write over a file it could not read).
- The usage meter (`nova_usage.rs`, Settings > Nova's "Today's Gemini use", the tool `nova_usage`): counts only (talks, minutes, tokens, requests, limit hits per key id and model id) for the Pacific day; `nova-usage.json` is written at a talk's end (at most once a second) and on exit (`usage_flush`), never per audio frame; each write re-reads and merges the file (Helm is not single-instance); a reply's tokens count once, at its `turnComplete`; never a key, caption or anything said; logs counts and rung names. The free limits live in `nova_ladder::FREE` (the demo's copy `NOVA_FREE_DEMO`).
- The wake word (`nova_wake.rs`, Settings > Nova's "Wake on Hey Nova", `NWK`, `novaWake*`): off by default; nothing runs while it is off, and the listener holds the microphone only while it may hear (never during a talk or sample, the 2 s after a wake, a page hold: Nova off, the tour, Claude's dictation). The audio callback only mixes into the ring (no allocation, no lock). A wake only starts a talk (`novaOnTalk(true)`): it never ends one, never shows or hides Nova, never opens Settings. The model files are never committed, bundled or downloaded (`hey_nova.onnx` is non-commercial); Helm reads them from `<app data>\wake`. Sandbox mode never opens a microphone. Logs: counts, rounded scores, timings, states; never audio.

## Captain's log (round 26, the easter egg)

- Three clicks on `#tb-brand` (out of the drag region: `data-tauri-drag-region="false"`) or the sidebar header's name open it (`capBind`, `capOpen`); everything (`.cap-scrim`, `.cap-sea`, `.cap-win`) is built on open and removed by `capClose`, so closed it costs nothing.
- `CAP` (`canvas-terminal-captain`) only counts, real mode only; its hooks are one call each in `createTerm`, `ckTyped`, `ckApply`, `shipGit.run` and `wgSwitch`. Never log its contents (project names); the demo shows `CAP_DEMO`.

## Shells and admin

`detectShells()` finds PowerShell 7, Windows PowerShell, cmd, Git Bash and WSL. Start as administrator elevates Helm itself once at launch (`admin.rs`), so `ADMIN.mode` is `elevated` or `none` (`demo` in the demo, which has no admin switch).

## Sidebar

- File manager (app, `SIDE_FILES()`), like Explorer: multi-select (Ctrl+click, Shift+click, Shift+arrows, Ctrl+A; `SEL`, `selItems`, demo too), copy / cut / paste with the Windows clipboard, drag to move (Ctrl copies), Delete to the Recycle Bin and Shift+Delete for good (`deleteItems`), F2 rename, New folder. Operations act on the selection; Paste goes into one folder; empty sidebar space (focused `#tree`, no selection) stands for the root. Paste and drags share `transferInto`; `followMove` keeps windows on a moved file; `syncListings` shows outside changes; failures name the programs holding a file (`lockers`, Restart Manager). Rust: `clip`, `transfer`, `fileops`, `locks`.
- Width: contents live in `#side-full`; `#rail` is the folded form. One spring (`SW`, `sideTick`) drives `#side`'s width for an edge drag release, a fold and an unfold (`sideAim`). Every window has an offset spring (`t.off` / `t.ov`, added in `place` and `center`) that chases the moving board edge; windows that would end past the new edge are pulled in (`pullTiles`). While the width moves (`sideBusy()`) the board's ResizeObserver skips `clampAll`; `sideSettled` runs it once at rest. Widths are base px at 16px text (`SIDE`: 220 to 420, default 250, rail 44; `sk()` = size / 16), stored in `canvas-terminal-side` with `collapsed`.
- Ctrl+B (`sideKey`) never fires while an xterm, a textarea or an input has the focus.
- Rail: `renderRail()` (from `updateBadges`) patches one chip per `REPOS` project in place (letters `chipCode`, `hashColor`, dot from `repoChanges`); `railCur()` marks the front window's project. The rail peek (`rp`, `#rpeek`) opens only from a chip click (never from resting on the rail) and moves `#side-full` itself into the overlay and back once faded, so rows keep their state.
- Popovers are built when they open; nothing polls. Changes popover (`#gpop`: `showGit` / `hideGit` / `gitHTML`): `REPOS` (`upstream`, `ahead`, `behind` from the status header) and `lastCommit()` (Tauri `git_last_commit`, cached 30 s); a file opens `openPeek(path,{tab:'Diff'})`. Claude popover (`#cpop`: `openCPop` / `cpRender` / `cpChoose`): `claudeRecent()` (Tauri `claude_recent` in `claude.rs`; demo `demoClaude`); a session opens `openAgent(cwd,{cmd:'claude --resume <id>'})`, which reaches `makeAgent`'s fifth argument and `t.agentCmd`.

## Menus, bar, settings, shortcuts

- One menu system: `openMenu()` + `renderMenu()` (shell list with the default marked, groups), stacked sub-menu (`subMenu`, `ctx.sub`). Used by the + button, right-click on board / folders / files / bar, and the Files dropdown.
- Bar ("mission control"): `renderStrip()` lists terminals and agents with live state plus a Files dropdown; movable, resizable both ways (`fitStrip` rescales buttons via `--ss`), remembers its place (`canvas-terminal-strip`).
- Settings: one centered glass sheet over a dimmed board (`.prefs` + `.pf-scrim`), built by `openPrefs()`, removed by `closePrefs()`; sections `PF_SECTIONS` (Appearance, Terminal, Search, Shells, Administrator in the app only, Agents, Ship, Nova, Google AI keys, Logs, About, What's new in the app only, Keyboard shortcuts), rows `PF_ROW`, controls kept in step by `pfSync()` (from `applySettings`). Opens from the app's top bar (`#tb-set`, `#tb-keys`), or in the demo the sidebar header and rail (`#set-btn`, `#keys-btn`, `#rail-set`; hidden in the app), and with Ctrl+, / Ctrl+/ (`prefsKey`, by `e.code`, everywhere except while a dialog is open; Ctrl+/ never from a terminal, where it stays the shell's undo). A click opens it with a spring, a key at once. Default shell and the administrator switches live there, not in the + menu.
- Shortcuts: Settings > Keyboard shortcuts draws `KEYS`. Window, layout and Needs you shortcuts have a `def` and can be changed there (`HKB`, `canvas-terminal-keys`); `hkKey` runs them from the bound combo (`hkGet`), by `e.code`, never with Ctrl+Alt, and leaves a combo a terminal needs (`hkTermNeeds`) to the shell while a terminal has the focus. Defaults are Ctrl+Shift keys (`docs/DECISIONS.md`). Every key Helm handles, fixed ones and viewer, tour and field keys included, is a `KEYS` row, and its handler names the id in a `/* keys: ... */` comment (`e2e/tests/settings-sheet.spec.ts` checks both ways). A stored combo that Helm's own keys now use is dropped at start with one toast (`hkLoad`, `hkResetNote`).
  - Scoped keys (`fvKey`, `pvwKey`, `pvKey`, `tabsKey`) act only where their scope has the keys: never inside a terminal, never while `hkCovered()` (a question, Settings, the Control center, Ship, What's new). `fvTarget` resolves the focus to a file view (inside it; the open peek unless a text field outside it has the keys; a focused file window; the front file window when nothing has the focus), so the window keys (`hkFocus`) hand a file window its keys. Pinning a peek (`peekPin`) asks about two sets of edits before the peek closes (Esc keeps the peek) and focuses the new window.
  - Key tips (hold Ctrl, `KT`, `kt*`): nothing runs until Ctrl is held alone with no pointer button down; `ktBuild` reads every rect first and writes after; a resize while they are up repaints once per frame, and so does a change of the bar's size (`KT.ro`, observing only while they are up).

## Agent cockpit (round 7)

- One state model, `t.ag` per agent window, and one set of actions (`ckAnswer`, `ckFocus`, `ckCycle`, `ckStop`, `ckMute`, Ship's `shipRun` / `shipHand` / `shipAll`). Every view (status strip, answer tray, bar button and hover card, pills, panel, Ship sheet) only reads it, through one coalesced `ckPaint`.
- State comes from the screen: `AGP` (pure, between `@agp-start` and `@agp-end`, unit-tested in `e2e/tests/cockpit-parser.spec.ts` on samples captured from Claude Code) reads the bottom of xterm's buffer only on the session's busy and idle edges, after typed input or an answer, and every 1.5 s for working agents in view while Helm has the focus. Never per output chunk, never a poll while Helm is unfocused.
- Claude Code hooks (app; `helm.exe --agent-hook`, `agents.rs`) write `<app data>\agents\<HELM_AGENT_ID>.json`, watched; they win when newer. Installed by the installer (`helm.exe --install-hooks`) or at Helm's start (`agents::auto_install` with `hooks_auto` and `hooks_set` in Helm's settings file, so an Uninstall in Settings > Agents stays). When `EVENTS` grows, raise `HOOKS_SET` so updates add the new hooks. `MOCKUPS_NOTE` (printed by `SessionStart` and `SubagentStart`) tells Claude to save mockups in `mockups`: keep it in step with `MOCK_RE`. Sandbox mode installs only with `HELM_E2E_HOOKS_AUTO`.
- Status row (`.ck-row`, `slCmd`, `slTake`, `slPaint`; round 16): Claude windows start with `claude --settings <agents dir>\settings\window.json`, whose status line is Helm's.
- What runs under a Claude window (`wk*`, `.wk-*`, `work.rs`; round 17) comes from a Claude Code mod that Helm tells to leave the drawing to it (`HELM_WORK=1`; `.work` and `.do` files, only `stop`, `hold`, `auto` and `models`), else from Helm's hooks. The user's watch mod (`~/.claude/mods/watch`, `hooks/helm.ts`) is the other half of that format; keep the mod working as before outside such a window.
- Models the auto-model mod may use (`AM`, `am*`, `automodel.rs`; round 18): the gear's panel is for one session (a `models` click), Settings > Agents for all (the mod's `settings.json`); the newer one counts, in the mod (`~/.claude/mods/auto-model/hooks/models.ts`; keep `amFor` in step with its `fit`).
- Answers: `ckTryAnswer` reads the screen again and refuses a changed question; menus get the option's digit.
- Ship: conventions are the `SHIPCONV` table (Settings > Ship); its git goes through `git_run` (no shell, `git::ship_refusal`).
- Cockpit logs: states, step names, git subcommands and exit codes only.
- Agent windows start with `CK.agentCmd()` (`canvas-terminal-agent-cmd`, else `claude`).

## Search (Spotlight, round 9 variant 1)

- The @ picker (round 29): `spOpen('names',{mention:t})` shows the same bar for a Claude window (`SP.mention`, `.spot.mention`, preview `.sp-mpv`); `createTerm` holds back an `@` that starts a word (`atPrev`) and Enter writes `@path ` through `t.mnWrite` (`spMention`, `mentionText`). Keep `search.at` in `KEYS`.
- One centered glass bar (`.spot`, state `SP`, built on first use): file names (Shift twice: `SHIFT2`, not from `.xterm` or `.ed` unless `SET.shiftSearch`) and search in files (Ctrl+Shift+F, `spKey`); Tab or a leading "/" or "#" switches modes in place.
- Two backends, one shape (`spBackend()`): the app's Rust (`search.rs`: an arena-string index of every file under the root, built off the main thread by `idxStart` from `setRoot`, kept current by its own watcher, fuzzy matched with nucleo on all cores; `grep.rs`: ripgrep's crates, streamed over a Channel, a new search cancels the old) and the demo (`FILES`).
- Content results are a virtualized list (`spVList`); Enter peeks at the line (`openPeek(path,{line,find})`: `.ed-cur` band, `.ed-find` marks, `peekFind` counter), Ctrl+Enter pins. Logs: counts and times only.

## Machine, Android, jobs and watches (round 10)

- The strip (`#ms`, four sparklines) sits in the app's top bar before the window buttons (outside the app it floats at the board's top right); a click opens the Machine dropdown (`mdOpen`).
- Control center (`ccOpen`, `.prefs.ccs`, Ctrl+Shift+M via `ccKey`; `#tb-cc`, or `#cc-btn` / `#rail-cc` outside the app): Machine, Android, Scheduled jobs, Watches. Each pops out into a `dock` window (`dockOut`, pinnable, closing puts it back), each watch into a tiny `watch` tile (`wtTile`).
- Data: `MC` / `AD` / `JB` / `WT`, one backend per world (Rust `machine.rs`, `android.rs`, `jobs.rs`; the demo).
- Sampling follows `mcLevel()`: nothing while Helm is unfocused or minimized, one light sample a second for the strip, processes only while the dropdown, the Machine section or its window is open. Watches and Windows task timers run regardless.
- End, power presets and pausing a task ask through `askChoice(..., document.body)`.
- Sandbox mode fakes the GPU, adb (`HELM_E2E_ADB`) and Task Scheduler.

## Dev servers and the preview window (round 11)

- `svState()` builds every server from Helm terminals (`t.dev` and what `AGP.term` reads around it on the busy and idle edges: framework, local only, LAN address, command; never per chunk) and the PC's listening ports (`SV.ports`: Rust `servers.rs` via `portsList`, the demo's fakes). Ports are polled only while the Servers tab, a server card or a preview window is open and Helm has the focus (`svNeed`, `svSync`; `SV.polls` counts).
- Rail chip and project row get `.sv-dot` / `.sv-port` / `.sv-pill` (`svPaintRail`); resting on one shows the card `#svcard` (the git popover skips those targets).
- Start runs package.json's dev/start/preview/serve or `python -m http.server` in a terminal (`svRun`); Restart and Stop go through `svCtrlC`. Stop ends a process without asking only when its listener runs under that terminal; anything else goes through Kill's question. Kill port (`svKill`) uses the Machine End checks (`machine::end_tree`).
- Preview window: kind `preview` (`openPreview`, `t.pv`). Its frame is named `helm-dev-preview` and, in the app, loads the dev page inside the dev wrapper (`http://helmdev.localhost/?u=<address>`, Rust `preview::dev_respond`: no script, its own CSP framing only `http://localhost` / `127.0.0.1`). `frames_stay` gives each of Helm's frames a role when created (only the named one may hold the wrapper; HTML previews and thumbnails stay on `helmpreview`). Sandbox `allow-scripts allow-same-origin allow-forms`: no top navigation, no modal dialogs.
- Vendored Tauri 2.12.7 with one fix (`src-tauri/vendor/tauri`, `vendor/HELM-PATCH.md`): channel data (`plugin:__TAURI_CHANNEL__|fetch`) only for the app's own origin, since WebView2 gives every frame `__TAURI_INTERNALS__` and its invoke key. Proof: `pub const HELM_PATCHED` in the vendored crate, asserted at compile time by `src-tauri/src/patch_check.rs`, whose unit test checks `helm_channel_fetch_allowed` (full origin: scheme, host, port); the channel thief in `e2e/tests/devservers.spec.ts` sweeps ids from Helm's live counter during a terminal flood and must find `__TAURI_INTERNALS__` in its frame.
- Reload on save from `svChanged` (watcher and saves): never for logs, databases or other server output (`SV_SKIP`), nothing within 1.5 s of a load (`SV_QUIET`), off by default for servers with hot reload (`SV_HMR`).
- Preview strip (Mockups, Phone, Server) state: `SVP` (`canvas-terminal-preview`). Logs: ports, counts, times and host:port only.

## Remote status (round 13 variant 1, row marks)

`remote.rs` (Rust: `gh` and netlify-cli without a shell, `remote_status`, sandbox fixture `<sandbox>\remote.json`) feeds `REM`; `rmPoll` (active projects, focus only, 180 s, 45 s after a push), `rmMarks` (rows and rail chips), `rmHTML` (the popover's Remote section), `rmAskWhy`.

## Drift (round 19, a game behind the windows)

- State `DR` is a `var` (`applySettings`, `renderStrip`, `ckRender` and the board's right-click read it before its block runs); functions `dr*`.
- `drStart` puts a `canvas.drift` first in `#board` and the HUD (`#dr-hud`) and pause card (`#dr-card`) in `#surface`; `drStop` removes all three, so off costs nothing.
- The loop (`drFrame`) runs only while on, not paused and `!mxAway()`; the round's clock is the capped frame step, so it stands still while away.
- Islands are `drIslands()`: tiles that are not `away(t)`, in visible board coordinates (the canvas is translated by the board's scroll).
- `drNeed()` (from `ckRender`) pauses on `ckWaiting()`; only Resume goes on.
- Mouse only: the canvas's press calls `preventDefault` so the focus never moves; double-click on the water does nothing (the board's `dblclick` checks its target); right-click opens the board menu.
- Starting folds the sidebar (`DR.folded`; a `setCollapsed` from anyone else clears it).
- Toggle: `#drift-btn` at the end of the bar (the bar stays while on) and `app.drift` (Ctrl+Shift+G) in `KEYS`. Best score: `canvas-terminal-drift`. Tests: `e2e/tests/drift.spec.ts` (`@drift`).
