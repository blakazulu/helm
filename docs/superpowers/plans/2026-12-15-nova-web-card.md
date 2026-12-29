# Nova's Web card (Answer and News in one) Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The card is [part 7690](../../../page/script/7690-nova-s-web-card.js), and `answer` and `news` are aliases of it as planned. One number moved: a news search waits longer than a general one before the card opens by itself (6 s against 1 s, "Answer and News are one Web card" in [DECISIONS.md](../../DECISIONS.md)). Tests: [nova-web.spec.ts](../../../e2e/tests/nova-web.spec.ts). It replaces the two separate cards of [slice 2](2026-12-10-nova-surface-slice-2.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Nova's Answer chip and News chip with one "Web" chip and one card (the user's pick, `mockups/round77/a-one-feed.html`): a single feed of answers and news stories, newest first, with All / Answers / News filters, a reader on the right, and a notification dot while anything is unread.

**Architecture:** A new kind `web` owns the chip and the card. `answer` and `news` stay registered as act-only kinds with `alias:'web'`, so Nova's `show` tool, its schemas, `ansAct`, `newsAct` and the nova_eval cases do not change; the surface functions (`nsLand`, `nsOpen`, `nsChip`, `nsPaintSoon`) resolve an alias to `web`. The data stays in `ANS.list` (answers) and `NEWS.list` (stories); the card merges them for display. The two existing painters become the two panes of the card (the story pane from the news reader, the answer block from the answer card), so their keys, citations, Ask more, Copy and Open in browser keep working.

**Tech Stack:** Helm's page parts (`page/script`, `page/style`, stitched by `tools/stitch.mjs`), Playwright e2e (`e2e/`), one Rust string (`src-tauri/src/nova_session/rules.rs`).

**Spec:** the user's decisions of 2026-12-15 (this conversation: one "Web" card, the news chip had said "1 new" and an answer card opened for a news request; open by itself when asked for; keep history in the list) + the look `mockups/round77/a-one-feed.html` + `docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md` (the surface). Read `docs/DECISIONS.md` first.

## Global Constraints

- No em-dashes or en-dashes and no emojis in user-facing text; normal hyphens.
- Keep every existing animation exactly as it looks (card open and fold springs, the fresh ring, the chip ping); the new card reuses `nsOpen` and `nsFold`, adds no motion of its own, and gates anything new on `prefers-reduced-motion`.
- No per-output-chunk or per-scroll-event DOM work. The list repaints only on a change (`nsPaintSoon('web')`), never per frame.
- Both worlds: the card works in the app and in the demo (`ctx.demo`, `DEMO_NEWS`, `DEMO_ANSWER` keep working).
- Logging: counts and fixed words only: `log.info('nova','web',{op, items})`. Never a question, answer, headline, source, URI, domain or query.
- Everything from Nova or the web is set as text (`textContent`), never HTML; `dir="auto"` stays on text; the card body keeps class `ns-q` so `see_helm` names controls by their labels only.
- `answer` and `news` stay valid `show` kinds with the same args and schemas; `NOVA_TOOLS`, `ACT_RULES` (except the one sentence in Task 6) and the eval cases do not change.
- The chip is always in the dock (`always:true`), memory only for the items (no `store` key for them); the dock layout stays in `NS_KEY`.
- Testing routine of `CLAUDE.md`: e2e specs are written in each task but run once, in Task 7, with `npm run e2e:affected`, only after telling the user what runs and why. Per-task checks use `tools/preview.ps1` + the `agent-browser` CLI and read state through JS. Never run stress tests.
- Every change goes under `## [Unreleased]` in `CHANGELOG.md` in the same commit; commit only when the user asks.

## Review Focus

1. Unread: the dot shows while any answer or story is unread and goes when the last is read, also by J/K, Next/Previous, or a new item arriving while the card is open (the item shown counts as read; the others stay unread).
2. A saved dock layout from before (`order`, `hide`, `pinned`, `geo` naming `answer` or `news`) loads into one `web` entry: no duplicate chip, no lost position; both hidden means `web` hidden.
3. Nova's own `show answer` for a turn replaces the auto item Helm made for the same turn (today's `ansAct` pop), and a news request leaves no auto answer item (`newsAct` and a failed `show news` call disarm `wsAutoOff`).
4. Empty states: no items at all (one quiet line, chip still there), a filter with no items of that kind (a line that names the filter), narrow card under 540 px (one column with a Back button, as the reader had).
5. A long Hebrew or mixed-direction headline, a story with no link (Open in browser disabled), an answer with no sources, and 30 stories plus 7 answers (the caps `NEWS_MAX` and `ANS_KEEP` still hold; the list does not grow without bound).

---

## File Structure

- Create `page/script/7690-nova-s-web-card.js`: `WEB` state, `webItems()`, `webUnread()`, the card frame, list, filters, selection, the `nsReg('web',...)`. (Number 7690 stitches before 7691; `page/order.txt` and `e2e/areas.json` `html.parts` get the new part.)
- Create `page/style/267-nova-s-web-card.css`: the card's grid, list rows, filter pills, type tags.
- Modify `page/script/7691-...answer...js`: answer data and acts stay; its card frame becomes the answer block hosted by the Web card; `nsReg('answer',...)` becomes act-only.
- Modify `page/script/7692-...news-reader...js`: stories and acts stay; its frame becomes the story pane hosted by the Web card; `nsReg('news',...)` becomes act-only.
- Modify `page/script/762` (alias resolver, load migration, init), `764` (`nsOpen` entry), `766` (`nsLand` entry, `nsShowTool` disarm), `7671` (`wsAutoFire` lands `web`), `600` (demo script targets), `docs/*`, `CHANGELOG.md`, `e2e/areas.json`, e2e specs of the 8 files that name the chips.
- `src-tauri/src/nova_session/rules.rs`: one sentence.

---

### Task 1: Alias plumbing, the empty `web` kind, saved-layout migration

**Files:**
- Modify: `page/script/762-nova-s-surface-the-dock-round-65-b.js` (`nsReg`, `nsLoad`, `nsInit`, `nsChip`, `nsPaintSoon`), `page/script/764-nova-s-surface-the-cards.js` (`nsOpen`), `page/script/766-nova-s-surface-the-show-tool.js` (`nsLand`)
- Create: `page/script/7690-nova-s-web-card.js` (shell only), `e2e/tests/nova-web.spec.ts`
- Modify: `page/order.txt`, `e2e/areas.json`

**Interfaces:**
- Produces: `nsKindOf(kind: string): string` (returns `NS_KINDS[kind].alias` when set, else `kind`); `nsReg(kind, def)` accepts `def.alias`. `nsChip`, `nsOpen`, `nsLand`, `nsPaintSoon` call `nsKindOf` first. `nsLoad` maps saved `answer` and `news` in `order`, `hide`, `pinned` and `geo` to `web` (`order`/`pinned`: first occurrence wins; `hide`: only when both were hidden; `geo`: `web` keeps the News geometry if present, else Answer's).
- Consumes: nothing.

- [ ] **Step 1: Write `nova-web.spec.ts` (`@app` and `@demo`, tags `@novasurface`):** tests `chips: Web is there, Answer and News are not` (`Object.keys` of `NS.chips` contain `web`, not `answer`/`news`), `show news lands on the web chip` (`NS.chips.get('web').btn.classList.contains('new')` after a demo `show news`), and `a layout saved with answer and news loads as one web entry` (write `NS_KEY` with `{order:['pad','answer','news'],hide:['news'],pinned:[],geo:{}}`, reload, expect `NS.S.order` to equal `['pad','web']` and `NS.S.hide` to equal `[]`; with both hidden expect `['web']`).
- [ ] **Step 2: Implement the alias.** `nsReg` stays one line; add `nsKindOf` beside it; call it at the top of the four functions (re-point their `kind` parameter). `nsInit`'s always-loop skips defs with `alias`. Add the migration inside `nsLoad` before `take` results are returned (a pure function `nsMigrate(d)` so it is testable).
- [ ] **Step 3: Register the shell `web` kind** in `7690` with `title:'Web'`, `always:true`, `label:()=>'Web'`, `tip:()=>'Web'`, `meta:()=>"Nova's web results"`, a placeholder `body` that calls `nsEmpty`, and make `answer` and `news` registrations carry `alias:'web'` and drop their `always`.
- [ ] **Step 4: Check in the demo preview** (`tools/preview.ps1`, serve, `agent-browser`): the dock shows one Web chip; `show news` and `show answer` from the demo script land on it. Fix any `NS.chips.get('answer'|'news')` caller found by `grep` in `page/script` (newsRoot, newsRelabel, ansPaint, nsPaintSoon callers) to use `'web'`.

---

### Task 2: The Web card frame, list and filters

**Files:**
- Modify: `page/script/7690-nova-s-web-card.js`; Create: `page/style/267-nova-s-web-card.css`; Modify: `page/order.txt`/`html.parts` for the style part if styles are listed there.
- Test: `e2e/tests/nova-web.spec.ts`

**Interfaces:**
- Produces:
  - `WEB = {sel: null | {k:'a'|'n', id:string}, f:'all'|'a'|'n', reading:boolean}`.
  - `webItems(): Array<{k:'a'|'n', id:string, at:number, x:object}>` merging `ANS.list` and `NEWS.list`, newest `at` first, filtered by `WEB.f`.
  - `webUnread(): number` (stories with `!seen` plus answers with `!seen`); `ANS` items gain `seen:boolean` (new answers `false`, the one shown when opened `true`).
  - `webSelect(k, id)`, `webStep(d)`, `webPaint(b)` (frame once, then list, pills, count; never rebuilds the panes' controls).
  - DOM: `.ns-wb` root; `.ns-wb-l` list column (header "Latest" + `.ns-wb-un`, pills `data-wb="f" data-v`, `ul.ns-wb-ul` rows `li[data-wb-k][data-id]` with a type tag, source or "asked", time, headline, unread dot); `.ns-wb-p` pane host.
- Consumes: `NEWS.list`, `ANS.list`, `nsEmpty`, `nsKeepFocus`, `newsRow` look (rows follow the mockup).

- [ ] **Step 1: Write tests:** `the list is answers and stories, newest first` (demo: show one answer then news; `.ns-wb-ul li` count and the first row's tag), `filters` (click Answers: only answer rows; click News; All), `unread dot` (chip has class `new` while `webUnread()>0`; reading every row clears it), `empty states` (no items: `.ns-empty` text; filter with none: its line).
- [ ] **Step 2: Implement** `7690`: the frame with the card at 960 x 560 (16 px size, `maxw` 1180) when it has items, 410 wide empty; `webPaint` fills list, pills, and count through `nsKeepFocus(b,'wb',fn)`; `webSelect` marks the item seen, updates the two rows, calls the pane painter of its kind (Tasks 3 and 4), then `nsPaintChip` for the chip. Chip `chip:b=>b.classList.toggle('new',webUnread()>0)`; `label:()=>'Web'`; `tip:()=>'Web, '+webUnread()+' unread'` (or `'Web'`); `meta` "Reader" line with counts of answers and stories. CSS from the mockup (`.ns-wb*`), tokens from the existing `.ns-nw*` rules; under 540 px one column with `.reading` class and a Back button (reuse `NEWS_IC.back`).
- [ ] **Step 3: Verify in the demo preview:** the card matches `mockups/round77/a-one-feed.html` at 16 px (agent-browser screenshot of Helm's page only, side by side with the mockup page), the dot appears and clears, keyboard focus survives a repaint.

---

### Task 3: The story pane inside the Web card

**Files:** Modify `page/script/7692-nova-s-news-reader-round-67-c.js`, `page/style/268-nova-s-news-reader-round-67-c.css`; Test `e2e/tests/nova-news.spec.ts` (update), `nova-web.spec.ts`.

**Interfaces:**
- Produces: `newsPaneFrame(): HTMLElement` (the `.ns-nw-p` section: scroller `.ns-nw-sc` and footer `.ns-nw-ft` with Back, Previous, Next, text size, `n of m`, Open in browser), `newsPaneFill(root, story)` (today's `newsPane`), `newsOpen()` unchanged. `newsRoot()` returns the pane host's `.ns-nw-p` inside the Web card or null. `newsSelect`/`newsStep` delegate to `webSelect('n', id)`/`webStep(d)`.
- Consumes: Task 2's `webSelect`, `webStep`, `WEB`.
- `newsAct` unchanged except: it also sets `WEB.sel` to the first fresh story and `WEB.f` to `'all'` when the selected kind is filtered out; `nsLand('news', want)` still opens the card.

- [ ] **Step 1: Update `nova-news.spec.ts`** to the new structure (selectors `.ns-nw` root become `.ns-wb .ns-nw-p`, chip `web`; the `5 unread` header assertion becomes the `.ns-wb-un` text; keys J, K, Down, Up, Enter behave as before inside the card).
- [ ] **Step 2: Refactor** the reader: remove its own `aside`, pills and list (Task 2 owns them); keep byline, "Nova's short version", paragraphs, end line, footer, size buttons (`NEWS.size`), links (`newsLink`, `newsGround`). `newsGround` repaints through `webPaint`.
- [ ] **Step 3: Keys:** the J/K/Down/Up/Enter handler moves to the Web card root and acts only while the selected item is a story (answers keep their own keys); `/* keys: nova.next nova.prev nova.open */` comment stays on the handler.
- [ ] **Step 4: Verify in the demo preview:** stories read, steps, size, Open in browser disabled with no link, narrow card Back button.

---

### Task 4: The answer block inside the Web card

**Files:** Modify `page/script/7691-nova-s-answer-round-67-b.js`, `page/style/266-nova-s-answer-round-67-b.css`; Test `e2e/tests/nova-answer.spec.ts` (update), `nova-web.spec.ts`.

**Interfaces:**
- Produces: `ansBlock(): HTMLElement` (today's `.ns-an` frame, built once, moved into the pane host when an answer is selected, hidden when a story is), `ansFill(b, x)` (unchanged signature, `x` is the selected answer), `ansShown()` returns the selected answer from `WEB.sel` (null when a story is selected). The old Back button and `ANS.at` go away (history is the list); `ANS.more`, `ANS.field`, `ANS.asking` stay.
- Consumes: Task 2's `WEB`, `webSelect`.
- `ansAct` and `ansAuto` push to `ANS.list` as now, with `seen:false`, and set `WEB.sel={k:'a',id}` so the new answer shows; `ansAct` still pops this talk's `auto` item.

- [ ] **Step 1: Update `nova-answer.spec.ts`** (`ANS.at` and Back assertions become list assertions; chip is `web`; the field and Ask more behave as before; a Nova `show answer` replaces the auto item of its turn).
- [ ] **Step 2: Refactor** per the interfaces; `nsPaintSoon('answer')` calls become `nsPaintSoon('web')`; `ansGround` repaints through `webPaint`.
- [ ] **Step 3: Verify in the demo preview:** the demo's answer shows with citations, sources, Ask more field keeps its text when switching to a story and back, Copy works.

---

### Task 5: Auto-open and what lands in the card

**Files:** Modify `page/script/7671-nova-s-web-search.js` (`wsAutoArm`, `wsAutoFire`), `page/script/766-...show-tool.js` (`nsShowTool`), `page/script/600-nova-on-the-board-round-34-c.js` (demo script kinds stay; targets resolve through the alias); Test `e2e/tests/nova-web-search.spec.ts` (update), `nova-web.spec.ts`.

**Interfaces:**
- `wsAutoFire`: lands `nsLand('web', true)` (through the alias) as soon as `wsAutoArm`'s wait ends; the wait is `WS_AUTO_MS` 7000 today and becomes `WS_AUTO_SOON` 1000 ms after the results arrive while she is not mid-call (the user asked: open the card as soon as the results are in, not after she finishes). `wsAutoState` (her reply ended) still fires an armed wait at once.
- `nsShowTool`: the `kind==='news'` disarm moves to `nsKindOf(kind)==='web'&&kind==='news'` (unchanged behavior); a `show answer` call disarms too.
- A news search (`topic:'news'`) arms like any search, so a search with no `show` call still opens something; Nova's own `show news` or `show answer` disarms it (`wsAutoOff`), so a news request never ends with both an auto item and her stories.

- [ ] **Step 1: Update `nova-web-search.spec.ts`** for the 1 s wait (use the existing `NS.skew`/`WS.autoMs` test hook: set `WS.autoMs` small) and add: `a news request opens only the Web card, with no auto answer item`, `a failed show news call then a good one leaves one set of stories and no auto item`.
- [ ] **Step 2: Implement** the three interface changes; log `{op:'auto', why, items}`.
- [ ] **Step 3: Verify in the demo preview** with the demo's web_search result: the card opens by itself once, shows the results row selected.

---

### Task 6: Nova's words, docs, changelog

**Files:** Modify `src-tauri/src/nova_session/rules.rs` (`ACT_RULES`), `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `.claude/rules/architecture.md` (the "Nova card" paragraph and the `always` list), `CHANGELOG.md`, `e2e/areas.json`.

- [ ] **Step 1: `ACT_RULES`:** add after the sentence about cards: "After a web search, say the short version in one or two sentences; never read the results out." (The earlier "call the tool first and speak after" sentence stays.) Run `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_session::` (expect pass; a rules unit test, if one pins the text, is updated with it).
- [ ] **Step 2: Docs:** `docs/DECISIONS.md` gets a dated entry (2026-12-15: Answer and News are one "Web" card, option A, opens by itself when asked, keeps history; the chip says "Web" with a dot while unread; Nova says a web result once, in one sentence); `ARCHITECTURE.md` and the architecture rule replace "Answer (`answer`), News (`news`)" with "Web (`web`; `answer` and `news` are act-only aliases)".
- [ ] **Step 3: Changelog** under `## [Unreleased]` (Changed: Answer and News are one Web card; Fixed lines already there stay).
- [ ] **Step 4:** record in the PR/commit notes that `ACT_RULES` changed, so the routing eval (`nova_eval`, needs a real key) is run before the next installer; do not run it without the user's yes.

---

### Task 7: Update the remaining specs, then the affected run

**Files:** Modify `e2e/tests/nova-chips-always.spec.ts`, `nova-coverage.spec.ts`, `nova-surface.spec.ts`, `nova-acts.spec.ts`, `nova.spec.ts` (chip kind `answer`/`news` becomes `web`; "five always chips" counts drop by one; any "News 1 new" label assertion is already `News`).

- [ ] **Step 1:** `grep -n "'answer'\|'news'" e2e/tests/*.spec.ts` and change only chip and card lookups (`NS.chips.get`, `data-kind`); `show` call kinds stay.
- [ ] **Step 2:** tell the user what will run and why, then `cd e2e; npm run e2e:affected` (expected areas: `@novasurface`, `@nova`; if the map says full suite, say so first). All pass.
- [ ] **Step 3:** `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_session::` passes; `node --test tools/build-site.test.mjs` passes if the site build names these parts.
- [ ] **Step 4:** the user opens the dev app (`cargo tauri dev`) and asks Nova for the news, then a question: one Web chip, one card, a dot only while unread, her voice says the short version once. Commit only when the user asks.
