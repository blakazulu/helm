# Markdown Viewer and Sticky Layouts Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The checkboxes are as they were left that day. Task 1 is [part 032](../../../page/script/032-markdown-preview.js) with [markdown.test.mjs](../../../tools/markdown.test.mjs); Task 2 is [part 322](../../../page/script/322-sticky-layouts.js) with [sticky-layout.spec.ts](../../../e2e/tests/sticky-layout.spec.ts). For which markdown-it is in the app now, see [lib/README.md](../../../lib/README.md). Design: [Markdown and sticky layouts](../specs/2026-12-23-markdown-and-sticky-layouts-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Markdown preview shows real Markdown, and an arranged board stays arranged until the user moves or resizes a window.

**Architecture:** markdown-it ships in `lib/` and loads on the first Markdown preview; a new part file renders with it and handles links and images. `arrange` remembers its mode in `LAY`, and one coalesced `layRefit` runs it again when the board or the set of windows changes.

**Tech Stack:** Vanilla JS page parts, markdown-it 15.2.1 (UMD build, `window.markdownit`), Playwright, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-23-markdown-and-sticky-layouts-design.md`

## Global Constraints

- No commits, pushes or branches: the user asks for those.
- E2e specs are written with each task but run only before a rebuild, affected areas only, after telling the user (`CLAUDE.md`). While building, check with `node --test` and `agent-browser` on `_preview.html`.
- The CSP stays as it is. Nothing loads from the network. `<script>` tags at start stay the three xterm files.
- Existing springs and animations keep their look. No work per scroll event or output chunk.
- Never log file names, paths, URLs or content.
- Both worlds: app and demo.
- New part files go into `page/order.txt` and `html.parts` in `e2e/areas.json`.
- No em-dashes, en-dashes or emojis in user-facing text.

## Review Focus

- An image or link that points at a network share (`\\host\x.png`, `//host/x.png`, `file://host/x`): never touched, since Windows would send the user's login to that host. (Task 1)
- A link to a script (`setup.ps1`): shows the file, never runs it. (Task 1)
- A preview closed or switched while the library or an image still loads: nothing is drawn into the old view, no error. (Task 1)
- A window filled with the green light while a layout is on: stays filled over refits; its green button puts it back in its slot. (Task 2)
- Many windows opening at once (restore of 12): one refit, not twelve. (Task 2)

---

### Task 1: Markdown viewer

**Files:**
- Create: `lib/markdown-it/markdown-it.min.js`, `lib/markdown-it/LICENSE` (from `npm pack markdown-it@15.2.1`, byte for byte)
- Create: `page/script/032-markdown-preview.js` (after `030-...` in `page/order.txt`; tags `@files`, `@previews`)
- Modify: `page/script/030-syntax-colors-markdown-diff.js` (remove `mdHtml`), `page/script/160-file-view-preview-edit-diff.js:91`, `page/style/060-file-view-preview-editor-diff.css:42-49`
- Modify: `.gitattributes` (`lib/markdown-it/** -text`), `lib/README.md`, `e2e/tests/offline.spec.ts` (sha384), `docs/ARCHITECTURE.md`, `CHANGELOG.md`
- Test: `tools/markdown.test.mjs`, `e2e/tests/markdown.spec.ts` (`@files @previews`, `@app` and `@demo`)

**Interfaces:**
- Produces: `mdLib(): Promise<void>` (same shape as `tfLib`), `mdRender(src: string): string`, `mdTarget(href: string, dir: string): {kind:'web'|'file'|'hash'|'none', to: string}`, `mdMount(box: HTMLElement, src: string, path: string, alive: () => boolean): Promise<void>`

- [x] **Step 1: Write the failing unit tests** in `tools/markdown.test.mjs`. Load the library and the part file in a `node:vm` context, as plain scripts.

`mdRender`:
  - `| A | B |\n|---|:-:|\n| 1 | 2 |` gives a `<table>` with 2 `<th>`, and a centered second column
  - `1. one\n2. two` gives `<ol>` with 2 `<li>`; `3. x` keeps `start="3"`
  - `- a\n  - b\n    - c` gives 3 nested `<ul>`
  - `- [ ] todo\n- [x] done` gives 2 disabled checkboxes, the second checked, with no `[ ]` text left
  - `- first\n  goes on` gives 1 `<li>` and no `<p>` after the list
  - `> q`, `---`, `#### h`, `*i*`, `~~s~~`, `Title\n===` give `blockquote`, `hr`, `h4`, `em`, `s`, `h1`
  - `line one\nline two` gives 1 `<p>`
  - `<img src=x onerror=alert(1)>` and `<script>1</script>` come out escaped
  - `[x](javascript:alert(1))` has no `href`
  - `![alt](pic.png)` gives an `<img>` with `data-src="pic.png"`, the alt text and no `src`; `![alt](https://a.b/c.png)` gives a link to it with the text `alt`

`mdTarget(href, 'C:\\p\\docs')`:
  - `https://a.b` is `web`; `#part` is `hash`; `../a%20b.md#x` is `file`, `C:\p\a b.md`
  - `\\host\x.png`, `//host/x.png`, `file://host/x`, `mailto:a@b.c`, `ftp://a` are `none`

- [x] **Step 2: Run** `node --test tools/markdown.test.mjs`. Expected: FAIL, the part file does not exist.
- [x] **Step 3: Implement the part file.** `markdownit({html:false, linkify:true})` with `fuzzyLink` off. Headings get GitHub-style ids (lowercase, spaces to `-`, repeats get `-1`), prefixed `md-` so they cannot clash with Helm's own ids. Task lists are a small core rule here, not a plugin. Code fences are colored with `hl(text, lang)`.
- [x] **Step 4: Run the unit tests.** Expected: PASS.
- [x] **Step 5: Mount it.** `show()` calls `mdMount` for the Preview tab. One click listener on the box, always `preventDefault`: `web` uses `openLink`, `hash` scrolls inside the box, `file` uses `pathKind` then `openPeek` for a file, `sideShow` for a folder, and the toast `File not found` otherwise. Images resolve through `mdTarget`, only kind `file`, load with `FS.bytes(path, IMG_MAX)` into a `data:` URL, and show their alt text if that fails. `alive()` is checked after every await. If the library fails to load, the raw text shows in a `<pre>`.
- [x] **Step 6: Style it** with the existing `.md` colors and `--k` sizes: `ol`, nested lists, `table` (hairline borders, own sideways scroll), `blockquote`, `hr`, `h4` to `h6`, `a`, `img` (`max-width:100%`), checkboxes.
- [x] **Step 7: Write `e2e/tests/markdown.spec.ts`:** a table, nested list and local image (`naturalWidth > 0`) show; a click on `other.md` opens it; a click on `setup.ps1` opens the file view and no dialog; `\\host\x.png` makes no `FS.bytes` call; closing the view while an image loads gives no page error; an edit in the Edit tab shows in Preview.
- [x] **Step 8: Look at it** in the demo with `agent-browser` (this repo's `README.md` and `CHANGELOG.md` as samples), then write the docs and changelog entries.

### Task 2: Sticky layouts

**Files:**
- Create: `page/script/322-sticky-layouts.js` (after `320-...`; tag `@board`)
- Modify: `page/script/320-function-arrange.js`, `240-the-board.js` (`clampAll`, `minimize`, `restore`), `260-function-makewindow.js` (open, drag, resize, green light, `closeTile`), `400-sidebar-resize-rail-of-projects.js` (`sideAim`), `570-start-of-the-app-asks-whether-to-bring-b.js`, `310-mission-control-strip.js` (`layoutItems`)
- Modify: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `CHANGELOG.md`
- Test: `e2e/tests/sticky-layout.spec.ts` (`@board`, `@app` and `@demo`)

**Interfaces:**
- Produces: `LAY = {mode: null|'grid'|'cols'|'rows'|'focus', order: tile[]}`, `laySet(mode, ts)`, `layEnd()`, `layRefit(width?: number)`, `layRefitSoon()` (one call per frame)
- Changes: `arrange(mode, only, {refit = false, width} = {})`

- [x] **Step 1: Write `e2e/tests/sticky-layout.spec.ts`:**
  - after Grid with 4 windows, folding the sidebar leaves them in 2 columns that fill the wider board, 10 px apart, with no overlap; unfolding gives the first rects back within 1 px
  - the same for a smaller Helm window
  - minimizing one of 4 gives 3 fitted windows; restoring it gives 4 in the first order
  - opening a fifth window puts it last; closing it gives 4 again
  - dragging a window 40 px ends it: the next sidebar fold changes no window's size; the same for a resize
  - a click on a window, or bringing it to front, does not end it
  - a filled window stays filled over a sidebar fold; its green button puts it in its slot
  - Cascade never refits
  - a refit leaves `t.home` as the user's own Arrange set it
  - opening 12 windows in one tick calls `arrange` once
- [x] **Step 2: Change `arrange`.** A user's call without `only`: `laySet(mode, ts)`, or `layEnd()` for cascade. A call with `only` ends the layout. A refit takes its windows from `LAY.order` (new ones at the end, gone ones dropped), uses `width` for the board when given, skips `plcNote`, keeps each window's z-index and the front window, and leaves a window alone when its rect is the same. For a filled window it updates only `t.saved`.
- [x] **Step 3: Call the refit.** `clampAll` calls `layRefit()` in place of `pullIn` while a layout is on. `sideAim(to)` calls `layRefit` with the width the board will have, in place of `pullTiles`, so windows and sidebar move together. `makeWindow`, `closeTile`, `minimize` and `restore` call `layRefitSoon()`. Watch cards and corner windows are skipped, as in `arrange`.
- [x] **Step 4: End it.** `layEnd()` from the title bar drag once it passes 3 px, and from the first resize move.
- [x] **Step 5: Keep it over a restart.** Store the mode as `canvas-terminal-sticky`. `offerRestore` applies it after the windows are made; Start empty clears it.
- [x] **Step 6: Show it.** The layout menu marks the mode that is on, the way that menu marks other chosen items.
- [x] **Step 7: Check it** in the demo with `agent-browser` through JS state: grid, fold, minimize, restore, drag. Then write the docs, with the decision entry narrowing "A smaller board, the sidebar, minimizing and folding do not", and the changelog entry.

### Task 3: Check the other viewers

- [x] **Step 1:** Make one sample each of `.docx`, `.xlsx`, `.csv`, `.pdf` and `.html` in the scratchpad, with headings, nested lists, tables, merged cells, dates, quoted commas and Hebrew text.
- [x] **Step 2:** Open each in Helm's viewer, compare a screenshot with the source, and report the differences to the user. Fix nothing here.

### Before the rebuild

- [ ] `npm run check:tags`, `node --test tools/markdown.test.mjs tools/build-site.test.mjs`
- [ ] Tell the user what will run and why, then `npm run e2e:affected`
