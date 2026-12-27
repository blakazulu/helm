import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Nova AI's web card, the alias plumbing (the plan docs/superpowers/plans/2026-12-15-nova-web-card.md, Task 1; part 7690,
 * nsKindOf and nsMigrate in part 762): the Answer and News kinds stay registered as act-only kinds (alias 'web', so
 * Nova AI's show tool is unchanged) and have no chip of their own; what they show lands on the one Web chip. A dock layout
 * saved while they had chips of their own loads as one web entry (order and pinned: the first keeps its place; hide:
 * only when both were hidden; geo: the News card's place, else the Answer's).
 *
 * Both worlds. The demo's calls pass ctx.demo; the app's a turn number (no grounding is needed for these calls).
 *
 * Task 2: the list, filters and unread. Task 3: the story pane (WEB_PANES.n). Task 4: the answer block (WEB_PANES.a,
 * part 7691): one block, made once, shown while an answer is selected and hidden while a story is, so its follow-up
 * field keeps its text through a story and back and through a fold; a new answer is selected and shown, and is read
 * only once the open card shows it.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Ctx = { cancelled: boolean; turn?: number; demo?: boolean };
const ctxOf = (w: World, turn = 7): Ctx => (w === 'demo' ? { cancelled: false, demo: true } : { cancelled: false, turn });

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsKindOf==="function"&&typeof nsMigrate==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'ngReset();NOVA.live=false;true');
}
const show = (page: Page, kind: string, args: object, ctx: Ctx) =>
  js(page, `novaRunTool('show',${JSON.stringify({ kind, args: JSON.stringify(args), open: true })},${JSON.stringify(ctx)})`);
/** Loads a saved layout as the page does at start (the migration is in nsLoad). */
const load = (page: Page, saved: object) =>
  js<{ order: string[]; hide: string[]; pinned: string[]; geo: Record<string, { x: number; w: number }> }>(
    page,
    `(()=>{store.set(NS_KEY,${JSON.stringify(saved)});const d=nsLoad();localStorage.removeItem(NS_KEY);return d})()`,
  );

bodies.push(['chips: Web is there, Answer and News are not', async (page, errors) => {
  await ready(page);
  const keys = await js<string[]>(page, '[...NS.chips.keys()]');
  expect(keys).toContain('web');
  expect(keys).not.toContain('answer');
  expect(keys).not.toContain('news');
  // they stay kinds of the show tool (the act), and nsKindOf points them at the web
  expect(await js<string[]>(page, 'nsShowKinds()')).toEqual(expect.arrayContaining(['answer', 'news']));
  expect(await js<string[]>(page, "['answer','news','web','pad'].map(nsKindOf)")).toEqual(['web', 'web', 'web', 'pad']);
  // Nova AI never shows the web card by name
  expect(await js<string[]>(page, 'nsShowKinds()')).not.toContain('web');
  expect(errors).toEqual([]);
}]);

bodies.push(['show news lands on the web chip', async (page, errors, w) => {
  await ready(page);
  await show(page, 'news', { topic: 'Tech', stories: [{ h: 'A headline' }] }, ctxOf(w));
  expect(await js<boolean>(page, "NS.chips.has('web')&&!NS.chips.has('news')&&!NS.chips.has('answer')")).toBe(true);
  await expect(page.locator('.ns-card[data-kind=web]')).toHaveCount(1);
  await expect(page.locator('.ns-card[data-kind=news]')).toHaveCount(0);
  await js(page, "nsFold('web');true");
  await show(page, 'answer', { q: 'A question?', a: 'An answer.' }, ctxOf(w));
  expect(await js<boolean>(page, "NS.chips.has('web')&&!NS.chips.has('answer')")).toBe(true);
  await expect(page.locator('.ns-card[data-kind=web]')).toHaveCount(1);
  expect(errors).toEqual([]);
}]);

bodies.push(['a layout saved with answer and news loads as one web entry', async (page, errors) => {
  await ready(page);
  const one = await load(page, { order: ['pad', 'answer', 'news'], hide: ['news'], pinned: [], geo: {} });
  expect(one.order).toEqual(['pad', 'web']);
  expect(one.hide).toEqual([]);
  const both = await load(page, { order: ['pad', 'answer', 'news'], hide: ['news', 'answer'], pinned: [], geo: {} });
  expect(both.order).toEqual(['pad', 'web']);
  expect(both.hide).toEqual(['web']);
  // the first of the two keeps its place, in pinned too
  const pins = await load(page, { order: ['news', 'pad', 'answer'], hide: [], pinned: ['news', 'answer', 'pad'], geo: {} });
  expect(pins.order).toEqual(['web', 'pad']);
  expect(pins.pinned).toEqual(['web', 'pad']);
  // geo: the News card's place, else the Answer's
  const g = (x: number) => ({ x, y: 10, w: 400, h: null });
  const geoBoth = await load(page, { order: [], hide: [], pinned: [], geo: { answer: g(1), news: g(2), pad: g(3) } });
  expect(Object.keys(geoBoth.geo).sort()).toEqual(['pad', 'web']);
  expect(geoBoth.geo.web.x).toBe(2);
  const geoAns = await load(page, { order: [], hide: [], pinned: [], geo: { answer: g(1) } });
  expect(Object.keys(geoAns.geo)).toEqual(['web']);
  expect(geoAns.geo.web.x).toBe(1);
  // a saved web place of its own is kept
  const geoWeb = await load(page, { order: [], hide: [], pinned: [], geo: { answer: g(1), news: g(2), web: g(9) } });
  expect(geoWeb.geo.web.x).toBe(9);
  // a layout with no old kinds is untouched
  const plain = await load(page, { order: ['pad', 'time'], hide: ['time'], pinned: ['pad'], geo: {} });
  expect(plain).toMatchObject({ order: ['pad', 'time'], hide: ['time'], pinned: ['pad'] });
  expect(errors).toEqual([]);
}]);

bodies.push(['a reload with the old layout starts with one web chip and no error', async (page, errors) => {
  await ready(page);
  await js(page, `clearTimeout(NS.saveT);NS.saveT=0;localStorage.setItem(NS_KEY,${JSON.stringify(JSON.stringify({ order: ['pad', 'answer', 'news'], hide: [], pinned: [], geo: {} }))});true`);
  await page.reload({ waitUntil: 'load' });
  await ready(page);
  expect(await js<string[]>(page, '[...NS.chips.keys()]')).toContain('web');
  expect(await js<string[]>(page, '[...NS.chips.keys()]')).not.toContain('answer');
  const order = await js<string[]>(page, 'NS.S.order');
  expect(order.filter((k) => k === 'web')).toHaveLength(1);
  expect(order).not.toContain('answer');
  expect(order).not.toContain('news');
  await js(page, 'clearTimeout(NS.saveT);NS.saveT=0;localStorage.removeItem(NS_KEY);true');
  expect(errors).toEqual([]);
}]);

/* ---- the card: list, filters, unread (Task 2) ---- */
const card = (page: Page) => page.locator('.ns-card[data-kind=web]');
const rows = (page: Page) => card(page).locator('.ns-wb-ul li');
/** Empties the answers and stories and folds the card, so every test starts with nothing (the app's tests share one page). */
async function fresh(page: Page) {
  await js(page, "ANS.list=[];NEWS.list=[];WEB.sel=null;WEB.f='all';WEB.reading=false;nsFold('web');nsPaintSoon('web');true");
  await expect(card(page)).toHaveCount(0);
}
/** One answer, then (a second later on the surface's clock) a call of three stories. */
async function answerThenNews(page: Page, w: World) {
  await show(page, 'answer', { q: 'When does it ship?', a: 'In the spring.' }, ctxOf(w, 3));
  await js(page, 'NS.skew+=1000;true');
  await show(page, 'news', { topic: 'Tech', stories: [{ h: 'First story' }, { h: 'Second story' }, { h: 'Third story' }] }, ctxOf(w, 4));
  await expect(card(page)).toHaveCount(1);
}

bodies.push(['the list is answers and stories, newest first', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  await expect(rows(page)).toHaveCount(4);
  // the stories came last, so they lead, in Nova AI's order; the answer is last
  await expect(rows(page).first()).toHaveAttribute('data-wb-k', 'n');
  await expect(rows(page).first().locator('.ns-wb-tg')).toHaveText(/news/i);
  await expect(rows(page).first().locator('b')).toHaveText('First story');
  await expect(rows(page).last()).toHaveAttribute('data-wb-k', 'a');
  await expect(rows(page).last().locator('.ns-wb-tg')).toHaveText(/answer/i);
  await expect(rows(page).last().locator('.ns-wb-sub')).toContainText('asked');
  await expect(rows(page).last().locator('b')).toHaveText('When does it ship?');
  expect(await js<string[]>(page, 'webItems().map(i=>i.k)')).toEqual(['n', 'n', 'n', 'a']);
  // the card is the reader's size with items in it, and says what it holds
  expect(await js<number>(page, "NS_KINDS.web.w")).toBe(960);
  await expect(card(page).locator('.ns-meta')).toHaveText(/Reader · 1 answer · 3 stories/);
  expect(errors).toEqual([]);
}]);

bodies.push(['filters', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  const pill = (v: string) => card(page).locator(`[data-wb="f"][data-v="${v}"]`);
  await pill('a').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toHaveAttribute('data-wb-k', 'a');
  await expect(pill('a')).toHaveAttribute('aria-pressed', 'true');
  await pill('n').click();
  await expect(rows(page)).toHaveCount(3);
  expect(await js<string[]>(page, "[...document.querySelectorAll('.ns-card[data-kind=web] .ns-wb-ul li')].map(l=>l.dataset.wbK)")).toEqual(['n', 'n', 'n']);
  await pill('all').click();
  await expect(rows(page)).toHaveCount(4);
  expect(errors).toEqual([]);
}]);

bodies.push(['unread dot', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  const chip = page.locator('.ns-chip[data-kind=web]');
  // the item shown counts as read; the others are not
  expect(await js<number>(page, 'webUnread()')).toBeGreaterThan(0);
  await expect(chip).toHaveClass(/\bnew\b/);
  await expect(card(page).locator('.ns-wb-un')).toHaveText(/\d+ unread/);
  for (let i = 0; i < 4; i++) await rows(page).nth(i).click();
  // a story stays selected (the demo's next answer replaces its answer, never the stories)
  await rows(page).first().click();
  expect(await js<number>(page, 'webUnread()')).toBe(0);
  await expect(chip).not.toHaveClass(/\bnew\b/);
  await expect(card(page).locator('.ns-wb-un')).toHaveText('all read');
  await expect(card(page).locator('.ns-wb-ul li:not(.seen)')).toHaveCount(0);
  // a new answer while the card is open is selected and shown, so it is read at once: no dot
  await js(page, 'NS.skew+=1000;true');
  await show(page, 'answer', { q: 'And another?', a: 'Yes.' }, ctxOf(w, 5));
  await expect.poll(() => js<string | null>(page, "WEB.sel?.k==='a'?ANS.list.find(x=>x.id===WEB.sel.id)?.q??null:null")).toBe('And another?');
  await expect.poll(() => js<number>(page, 'webUnread()')).toBe(0);
  await expect(chip).not.toHaveClass(/\bnew\b/);
  // a news call while it is open: its first story shows (read), the second waits unread, so the dot is back
  await js(page, 'NS.skew+=1000;true');
  await show(page, 'news', { topic: 'Tech', stories: [{ h: 'Late one' }, { h: 'Late two' }] }, ctxOf(w, 6));
  await expect.poll(() => js<number>(page, 'webUnread()')).toBe(1);
  await expect(chip).toHaveClass(/\bnew\b/);
  // stepping onto it reads it
  await js(page, "webStep(1);true");
  await expect(chip).not.toHaveClass(/\bnew\b/);
  expect(errors).toEqual([]);
}]);

bodies.push(['empty states', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await js(page, "nsOpen('web');true");
  await expect(card(page).locator('.ns-empty')).toHaveText('Nothing from the web yet. Ask Nova AI a question.');
  await expect(card(page).locator('.ns-wb')).toBeHidden();
  await expect(page.locator('.ns-chip[data-kind=web]')).not.toHaveClass(/\bnew\b/);
  expect(await js<number>(page, 'NS_KINDS.web.w')).toBe(410);
  await js(page, "nsFold('web');true");
  await expect(card(page)).toHaveCount(0);
  // one answer only: the News filter says it has none
  await show(page, 'answer', { q: 'A question?', a: 'An answer.' }, ctxOf(w, 6));
  await expect(card(page).locator('.ns-empty')).toBeHidden();
  await card(page).locator('[data-wb="f"][data-v="n"]').click();
  await expect(rows(page)).toHaveCount(0);
  await expect(card(page).locator('.ns-wb-none')).toHaveText(/No news yet/);
  await card(page).locator('[data-wb="f"][data-v="a"]').click();
  await expect(card(page).locator('.ns-wb-none')).toBeHidden();
  await expect(rows(page)).toHaveCount(1);
  expect(errors).toEqual([]);
}]);

bodies.push(['a focused row keeps the keys through a repaint', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  await rows(page).nth(1).click();
  await rows(page).nth(1).focus();
  const id = await rows(page).nth(1).getAttribute('data-id');
  // a new answer lands while a story row has the keys: the list repaints (a new first row), the row keeps them. The
  // demo's answer replaces its earlier one, so the demo has one row fewer
  await js(page, 'NS.skew+=1000;true');
  await show(page, 'answer', { q: 'A later question?', a: 'A later answer.' }, ctxOf(w, 7));
  await expect(rows(page)).toHaveCount(w === 'demo' ? 4 : 5);
  await expect(rows(page).first()).toHaveAttribute('data-wb-k', 'a');
  expect(await js<string | null>(page, "document.activeElement?.closest?.('.ns-wb-ul li')?.dataset.id??null")).toBe(id);
  // a filter pill keeps them too
  await card(page).locator('[data-wb="f"][data-v="n"]').focus();
  await js(page, "webPaint(NS.chips.get('web').card.querySelector('.ns-body'));true");
  expect(await js<string | null>(page, "document.activeElement?.dataset?.v??null")).toBe('n');
  expect(errors).toEqual([]);
}]);

/* ---- the story pane (Task 3; part 7692 fills WEB_PANES.n) ---- */
const pane = (page: Page) => card(page).locator('.ns-wb-p > .ns-nw-p');
const selOf = (page: Page) => js<string | null>(page, "WEB.sel?WEB.sel.k+':'+(WEB.sel.k==='n'?NEWS.list.findIndex(s=>s.id===WEB.sel.id):ANS.list.findIndex(x=>x.id===WEB.sel.id)):null");

bodies.push(['the story pane: one pane, shown only for a story, filled from the selection', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  // the news call selected its first story, which shows (and so is read)
  await expect(pane(page)).toHaveCount(1);
  await expect(pane(page)).toBeVisible();
  await expect(pane(page).locator('.ns-nw-in h2')).toHaveText('First story');
  await expect(pane(page).locator('.ns-nw-pos')).toHaveText('1 of 4');
  await expect.poll(() => js<boolean>(page, 'NEWS.list[0].seen')).toBe(true);
  // its footer has no Back of its own (the web card's is the one Back)
  await expect(pane(page).locator('[aria-label="Back to the list"]')).toHaveCount(0);
  await expect(card(page).locator('button[aria-label="Back to the list"]')).toHaveCount(1);
  // a story with no link: Open in browser disabled, its tip says why
  await expect(pane(page).locator('.ns-nw-open')).toBeDisabled();
  await expect(pane(page).locator('.ns-nw-open')).toHaveAttribute('data-tip', 'No link for this story');
  // Next steps through the list the filter shows, onto the answer at the end: the story pane hides
  await pane(page).locator('[data-nw=step][data-v="1"]').click();
  await expect(pane(page).locator('.ns-nw-in h2')).toHaveText('Second story');
  await expect(pane(page).locator('.ns-nw-pos')).toHaveText('2 of 4');
  await rows(page).last().click();
  await expect(pane(page)).toHaveClass(/ns-wb-off/);
  await expect(pane(page)).toBeHidden();
  // back on a story: the same pane element, shown again
  await rows(page).first().click();
  await expect(pane(page)).toHaveCount(1);
  await expect(pane(page)).toBeVisible();
  await expect(pane(page).locator('.ns-nw-in h2')).toHaveText('First story');
  expect(errors).toEqual([]);
}]);

bodies.push(['a repaint keeps where the story was read; a select starts at the top', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  const long = Array.from({ length: 12 }, (_, i) => 'Paragraph ' + i + ' ' + 'word '.repeat(80)).join('\n\n');
  await show(page, 'news', { topic: 'Tech', stories: [{ h: 'Long one', body: long }, { h: 'Long two', body: long }] }, ctxOf(w));
  await expect(pane(page)).toBeVisible();
  const sc = "document.querySelector('.ns-card[data-kind=web] .ns-nw-sc')";
  await expect.poll(() => js<boolean>(page, `${sc}.scrollHeight>${sc}.clientHeight+100`)).toBe(true);
  await js(page, `${sc}.scrollTop=80;webPaint(NS.chips.get('web').card.querySelector('.ns-body'));true`);
  expect(await js<number>(page, `${sc}.scrollTop`)).toBe(80);
  await js(page, "webSelect('n',NEWS.list[1].id);true");
  expect(await js<number>(page, `${sc}.scrollTop`)).toBe(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['keys: J K Down Up step through answers and stories, rows by keyboard', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  const root = card(page).locator('.ns-wb');
  await root.focus();
  await page.keyboard.press('j');
  expect(await selOf(page)).toBe('n:1');
  await page.keyboard.press('ArrowDown');
  expect(await selOf(page)).toBe('n:2');
  await page.keyboard.press('k');
  expect(await selOf(page)).toBe('n:1');
  await page.keyboard.press('ArrowUp');
  expect(await selOf(page)).toBe('n:0');
  // round the end: the answer is last in the list, so K from the first story selects it
  await page.keyboard.press('k');
  expect(await selOf(page)).toMatch(/^a:/);
  // with an answer selected the keys go on: J round the end to the first story, Up back to the answer, Down again
  await root.focus();
  await page.keyboard.press('j');
  expect(await selOf(page)).toBe('n:0');
  await page.keyboard.press('ArrowUp');
  expect(await selOf(page)).toMatch(/^a:/);
  await page.keyboard.press('ArrowDown');
  expect(await selOf(page)).toBe('n:0');
  await page.keyboard.press('k');
  expect(await selOf(page)).toMatch(/^a:/);
  // Enter on the card with an answer selected opens nothing
  await js(page, "window.__ol=[];window.__olReal=openLink;openLink=(u,q)=>{__ol.push([u,q])};true");
  try {
    await page.keyboard.press('Enter');
    expect(await js<unknown[]>(page, '__ol')).toEqual([]);
  } finally {
    await js(page, 'openLink=window.__olReal;true');
  }
  // the selected row is the one in the Tab order
  expect(await js<number[]>(page, "[...document.querySelectorAll('.ns-card[data-kind=web] .ns-wb-ul li')].map(l=>l.tabIndex)")).toEqual([-1, -1, -1, 0]);
  // Enter on a focused row that is not selected selects it
  await rows(page).nth(1).focus();
  await page.keyboard.press('Enter');
  expect(await selOf(page)).toBe('n:1');
  expect(await js<number[]>(page, "[...document.querySelectorAll('.ns-card[data-kind=web] .ns-wb-ul li')].map(l=>l.tabIndex)")).toEqual([-1, 0, -1, -1]);
  // a step from a focused row hands the keys to the row now selected
  await page.keyboard.press('ArrowDown');
  expect(await selOf(page)).toBe('n:2');
  expect(await js<string | null>(page, "document.activeElement?.closest?.('.ns-wb-ul li')?.dataset.id??null")).toBe(await rows(page).nth(2).getAttribute('data-id'));
  // never with a modifier
  await js(page, "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'j',code:'KeyJ',shiftKey:true,bubbles:true,cancelable:true}));true");
  expect(await selOf(page)).toBe('n:2');
  // Space on a focused row selects it, as Enter does (the answer's row too)
  await rows(page).last().focus();
  await page.keyboard.press('Space');
  expect(await selOf(page)).toMatch(/^a:/);
  await rows(page).first().focus();
  await page.keyboard.press('Space');
  expect(await selOf(page)).toBe('n:0');
  // never from a text field: a field in the card keeps J and the arrows
  await js(page, "window.__f=document.createElement('input');__f.setAttribute('aria-label','x');document.querySelector('.ns-card[data-kind=web] .ns-wb-l').append(__f);__f.focus();true");
  try {
    await page.keyboard.press('ArrowDown');
    expect(await selOf(page)).toBe('n:0');
  } finally {
    await js(page, 'window.__f?.remove();true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a pane that had the keys hides: the card takes them', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  // the story footer's Next has the keys (once the news call's repaint shows the story pane: a hidden button cannot take
  // them); a new answer lands and is selected: the story pane hides, the card keeps them
  await expect(pane(page)).toBeVisible();
  const next = pane(page).locator('[data-nw=step][data-v="1"]');
  await next.focus();
  await expect(next).toBeFocused();
  await js(page, 'NS.skew+=1000;true');
  await show(page, 'answer', { q: 'A later question?', a: 'A later answer.' }, ctxOf(w, 8));
  await expect(pane(page)).toBeHidden();
  await expect.poll(() => js<string>(page, "document.activeElement?.className??''")).toMatch(/\bns-wb\b/);
  // the answer block's control has the keys; a news call selects its first story: the block hides, the card keeps them
  await expect(block(page)).toBeVisible();
  await js(page, "document.querySelector('.ns-card[data-kind=web] .ns-wb-p > .ns-an button:not([disabled])')?.focus();true");
  await js(page, 'NS.skew+=1000;true');
  await show(page, 'news', { topic: 'Tech', stories: [{ h: 'Later story' }] }, ctxOf(w, 9));
  await expect(pane(page)).toBeVisible();
  expect(await js<boolean>(page, "document.activeElement===document.querySelector('.ns-card[data-kind=web] .ns-wb')||!!document.activeElement?.closest?.('.ns-card[data-kind=web] .ns-nw-p')")).toBe(true);
  expect(await js<boolean>(page, "document.activeElement!==document.body")).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['the narrow card on its list: the new selection of a filter is not read until it shows', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  await js(page, "nsKeepGeo('web',{w:500});nsLayout();true");
  await expect.poll(() => js<number>(page, "document.querySelector('.ns-card[data-kind=web]').offsetWidth")).toBe(500);
  await card(page).locator('.ns-wb-back').click();
  await expect(pane(page)).toBeHidden();
  // the Answers filter selects the answer (made unread for the test), which only the list shows: still unread
  await js(page, 'ANS.list.at(-1).seen=false;true');
  await card(page).locator('[data-wb="f"][data-v="a"]').click();
  expect(await selOf(page)).toMatch(/^a:/);
  expect(await js<boolean>(page, 'ANS.list.at(-1).seen')).toBe(false);
  // shown: read
  await rows(page).first().click();
  await expect.poll(() => js<boolean>(page, 'ANS.list.at(-1).seen')).toBe(true);
  await js(page, "delete NS.S.geo.web;true");
  expect(errors).toEqual([]);
}]);

bodies.push(['a news call selects its first story; it is read only once the card shows it', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await js(page, "WEB.f='a';true");
  // the act alone (no card opened): selected, the filter back on All, still unread
  const r = await js<{ ok?: boolean }>(page, `newsAct({topic:'Tech',stories:[{h:'Quiet one'},{h:'Quiet two'}]},${JSON.stringify(ctxOf(w))})`);
  expect(r.ok).toBe(true);
  expect(await js<string>(page, 'WEB.f')).toBe('all');
  expect(await selOf(page)).toBe('n:0');
  expect(await js<number>(page, 'webUnread()')).toBe(2);
  await js(page, "nsPaintSoon('web');true");
  await expect(page.locator('.ns-chip[data-kind=web]')).toHaveClass(/\bnew\b/);
  // the card opens and shows it: read
  await js(page, "nsOpen('web');true");
  await expect(pane(page).locator('.ns-nw-in h2')).toHaveText('Quiet one');
  await expect.poll(() => js<number>(page, 'webUnread()')).toBe(1);
  // a read without args answers counts only
  expect(await js<{ said: string }>(page, `newsAct({},${JSON.stringify(ctxOf(w))})`)).toEqual({ ok: true, said: 'Stories: 2. Unread: 1.' });
  expect(errors).toEqual([]);
}]);

/* ---- the answer block (Task 4; part 7691 fills WEB_PANES.a) ---- */
const block = (page: Page) => card(page).locator('.ns-wb-p > .ns-an');

bodies.push(['an answer and a story in one list: the answer block for an answer, the story pane for a story', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await answerThenNews(page, w);
  // the news call came last and selected its first story: the story pane shows, the answer block waits hidden
  await expect(pane(page)).toBeVisible();
  await expect(block(page)).toHaveCount(1);
  await expect(block(page)).toHaveClass(/ns-wb-off/);
  await expect(block(page)).toBeHidden();
  expect(await js<unknown>(page, 'ansShown()')).toBe(null);
  // the answer's row: the block shows its answer, the story pane hides
  await rows(page).last().click();
  await expect(block(page)).toBeVisible();
  await expect(pane(page)).toBeHidden();
  await expect(block(page).locator('.ns-an-qt')).toHaveText('When does it ship?');
  await expect(block(page).locator('.ns-an-a')).toHaveText('In the spring.');
  expect(await js<string>(page, 'ansShown().a')).toBe('In the spring.');
  // one block on the page, the one made once
  expect(await js<number>(page, "document.querySelectorAll('.ns-an').length")).toBe(1);
  expect(await js<boolean>(page, "document.querySelector('.ns-card[data-kind=web] .ns-wb-p > .ns-an')===ANS.block")).toBe(true);
  // the keys step on from the answer (round the end to the first story, then back); the block has no Back of its own
  // (the web card's is the one)
  await card(page).locator('.ns-wb').focus();
  await page.keyboard.press('j');
  expect(await selOf(page)).toBe('n:0');
  await page.keyboard.press('k');
  expect(await selOf(page)).toMatch(/^a:/);
  await expect(block(page).locator('.ns-an-back')).toHaveCount(0);
  await expect(card(page).locator('button[aria-label="Back to the list"]')).toHaveCount(1);
  // a story again: the block hides, the story pane shows
  await rows(page).first().click();
  await expect(block(page)).toBeHidden();
  await expect(pane(page)).toBeVisible();
  expect(errors).toEqual([]);
}]);

bodies.push(['the follow-up field keeps its words through a story and back, and through a fold', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  try {
    await show(page, 'answer', { q: 'When does it ship?', a: 'In the spring.', next: ['And the price?'] }, ctxOf(w, 3));
    await js(page, 'NS.skew+=1000;true');
    await show(page, 'news', { topic: 'Tech', stories: [{ h: 'First story' }] }, ctxOf(w, 4));
    await rows(page).last().click();
    await block(page).locator('.ns-an-ask').click();
    await expect(block(page).locator('.ns-an-ask')).toHaveAttribute('aria-expanded', 'true');
    const field = block(page).locator('.ns-add input');
    await field.focus();
    await typeText(page, 'not sent yet');
    await js(page, "window.__f1=ANS.field.querySelector('input');true");
    // a story, then the answer again: the same field, its words, Ask more still open
    await rows(page).first().click();
    await expect(block(page)).toBeHidden();
    await rows(page).last().click();
    await expect(block(page)).toBeVisible();
    await expect(field).toHaveValue('not sent yet');
    expect(await js<boolean>(page, "document.querySelector('.ns-card[data-kind=web] .ns-add input')===window.__f1")).toBe(true);
    expect(await js<boolean>(page, "ANS.more&&!document.querySelector('.ns-card[data-kind=web] .ns-an-mi').inert")).toBe(true);
    // fold and reopen: the same again
    await js(page, "nsFold('web');true");
    await expect(card(page)).toHaveCount(0);
    await js(page, "nsOpen('web');true");
    await expect(block(page)).toBeVisible();
    await expect(block(page).locator('.ns-add input')).toHaveValue('not sent yet');
    expect(await js<boolean>(page, "document.querySelector('.ns-card[data-kind=web] .ns-add input')===window.__f1")).toBe(true);
    // a new answer with words in the field: Ask more stays open for them
    await js(page, 'NS.skew+=1000;true');
    await show(page, 'answer', { q: 'And later?', a: 'Later.' }, ctxOf(w, 5));
    await expect(block(page).locator('.ns-an-a')).toHaveText('Later.');
    expect(await js<boolean>(page, 'ANS.more')).toBe(true);
    await expect(block(page).locator('.ns-add input')).toHaveValue('not sent yet');
  } finally {
    await js(page, "ANS.field&&(ANS.field.querySelector('input').value='');ANS.more=false;true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a new answer is selected; it is read only once the card shows it', async (page, errors, w) => {
  await ready(page);
  await fresh(page);
  await js(page, "WEB.f='n';true");
  // the act alone (no card opened): selected, the filter back on All, still unread
  const ctx = w === 'demo' ? { cancelled: false, demo: true } : { cancelled: false, turn: 7 };
  const r = await js<{ ok?: boolean; said?: string }>(page, `ansAct({q:'Quiet question?',a:'Quiet answer.'},${JSON.stringify(ctx)})`);
  expect(r).toEqual({ ok: true, said: 'Shown.' });
  expect(await js<string>(page, 'WEB.f')).toBe('all');
  expect(await selOf(page)).toBe('a:0');
  expect(await js<boolean>(page, 'WEB.reading')).toBe(true);
  expect(await js<number>(page, 'webUnread()')).toBe(1);
  await js(page, "nsPaintSoon('web');true");
  await expect(page.locator('.ns-chip[data-kind=web]')).toHaveClass(/\bnew\b/);
  // the card opens and shows it: read
  await js(page, "nsOpen('web');true");
  await expect(block(page).locator('.ns-an-a')).toHaveText('Quiet answer.');
  await expect.poll(() => js<number>(page, 'webUnread()')).toBe(0);
  // a read without args answers counts only
  const read = await js<{ said: string }>(page, `ansAct({},${JSON.stringify(ctx)})`);
  expect(read.said).toMatch(/^Answers kept: 1\. Sources of the one shown: \d+\.$/);
  expect(JSON.stringify(read)).not.toContain('Quiet');
  // a story selected: the read counts no shown answer's sources
  await js(page, `newsAct({topic:'Tech',stories:[{h:'A story'}]},${JSON.stringify(ctx)});true`);
  expect(await js<unknown>(page, 'ansShown()')).toBe(null);
  expect((await js<{ said: string }>(page, `ansAct({},${JSON.stringify(ctx)})`)).said).toBe('Answers kept: 1. Sources of the one shown: 0.');
  expect(errors).toEqual([]);
}]);

test.describe("Nova AI's web card (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe("Nova AI's web card (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
