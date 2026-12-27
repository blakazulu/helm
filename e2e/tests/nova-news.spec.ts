import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova AI's news (slice 2 of Nova AI's surface, plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md, Task 5; the
 * look mockups/round67/c-page-reader.html, round 67 C; part 7692), since round 77 A the story pane of the web card
 * (plan docs/superpowers/plans/2026-12-15-nova-web-card.md, Task 3; part 7690 owns the list, filters and Back):
 * show {kind:'news', args:{topic, stories:[{h, src, dek, body, n}]}} puts the stories first (NEWS, memory only, newest
 * call first, 30 at most), selects the first and lands the web card: the list on the left (Latest, N unread, filters,
 * rows), the story pane on the right (motif, kicker, headline, byline, Nova AI's short version, paragraphs, end line), its
 * footer (Previous, Next, text size, n of m, Open in browser). Keys in the card while a story is selected: J or Down,
 * K or Up, Enter opens the story's source (source n of its turn's grounding, part 767; http and https only, quietly).
 * novaSchemaCheck's lists of objects refuse what Nova AI sends wrong (nova-map.spec.ts checks the rule on its own).
 *
 * Review Focus 2 (what Nova AI sends that is too much: 13 stories, a 300 KB body, an empty headline; a read never returns
 * story text), 3 (Hebrew stories read right to left) and 5 (the reader at the end of a talk: held while the user is in
 * it, closed once the user leaves it (its focusout, judged a moment later: Nova still has the focus and it is outside
 * the card; Nova's window losing the focus, Open in browser or a repaint is not leaving); no stories, no empty reader).
 *
 * Both worlds unless marked: the demo's calls pass ctx.demo (the demo reads args.stories as the app does; its stories
 * have no links), the app's calls a turn whose grounding the test sends.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const appOnly: [string, Body][] = [];
const demoOnly: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const CARD = '.ns-card[data-kind=web]';
/** The web card's root (the keys) and the story pane in it. */
const ROOT = '.ns-wb';
const PANE = '.ns-wb .ns-nw-p';
type Ans = { ok?: boolean; said?: string; error?: string };
type Ctx = { cancelled: boolean; turn?: number; demo?: boolean };
type Story = { h: string; src?: string; dek?: string; body?: string; n?: number };
const ctxOf = (w: World, turn = 7): Ctx => (w === 'demo' ? { cancelled: false, demo: true } : { cancelled: false, turn });

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof newsAct==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'ngReset();NOVA.live=false;true');
}
/** One 'grounding' event as Rust sends it (as nova-answer.spec.ts does). */
const ground = (page: Page, m: object) =>
  js(page, `(()=>{const was=NOVA.live;NOVA.live=true;try{novaEvent(NOVA.sess,${JSON.stringify({ t: 'grounding', ...m })})}finally{NOVA.live=was}return true})()`);
const ch = (title: string, uri = 'https://' + title + '.example/') => ({ title, uri });
/** show news through the tool, as Nova AI calls it (open: she was asked to show it). */
const news = (page: Page, args: object | null, ctx: Ctx, open = true) =>
  js<Ans>(page, `novaRunTool('show',${JSON.stringify({ kind: 'news', ...(args ? { args: JSON.stringify(args) } : {}), ...(open ? { open: true } : {}) })},${JSON.stringify(ctx)})`);
/** No stories or answers, the web card closed at once (its chip is always there), the card's state as at start. */
async function reset(page: Page) {
  await js(page, `(()=>{ngReset();NEWS.list=[];NEWS.size=1;ANS.list=[];WEB.sel=null;WEB.f='all';WEB.reading=false;NS.held=null;closeMenu(true);
    delete NS.S.geo.web;NS.S.pinned=NS.S.pinned.filter(k=>k!=='web');
    const c=NS.chips.get('web');if(c?.card){c.card.remove();c.card=null;nsChipOn(c,false);}if(NS.el)nsRender();nsPaintSoon('web');return true})()`);
}
const SIX: Story[] = Array.from({ length: 6 }, (_, i) => ({
  h: 'Headline ' + (i + 1),
  src: 'Publisher ' + (i + 1),
  dek: 'The short version ' + (i + 1) + '.',
  body: 'The first paragraph of story ' + (i + 1) + '.\n\nThe second paragraph.',
  n: (i % 3) + 1,
}));
const THREE = { chunks: [ch('one'), ch('two'), ch('three')], supports: [], queries: ['tech news'] };
const sel = (page: Page) => js<number>(page, 'webItems().findIndex(i=>i.k===WEB.sel?.k&&i.id===WEB.sel?.id)');
const frame = (page: Page) => js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');

bodies.push(['news by voice: the wide reader with six stories', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    if (w === 'app') await ground(page, { turn: 7, ...THREE });
    const r = await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
    expect(r.said).toBe('6 stories in the reader.');
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    expect(await js<boolean>(page, `document.querySelector('${CARD} .ns-body').classList.contains('ns-q')`)).toBe(true);
    await frame(page);
    const box = await js<{ w: number; h: number; bw: number; bh: number; k: number }>(
      page,
      `(()=>{const c=document.querySelector('${CARD}');return{w:c.offsetWidth,h:c.offsetHeight,bw:board.clientWidth,bh:board.clientHeight,k:nsK()}})()`,
    );
    expect(box.w).toBeGreaterThanOrEqual(Math.min(840 * box.k, box.bw - 16) - 1);
    expect(box.h).toBe(Math.round(Math.min(560 * box.k, box.bh - 16)));
    // two columns: the list and the story
    expect(await js<number>(page, `getComputedStyle(document.querySelector('${CARD} ${ROOT}')).gridTemplateColumns.split(' ').length`)).toBe(2);
    await expect(card.locator('.ns-wb-ul li')).toHaveCount(6);
    await expect(card.locator('.ns-wb-ul li.on b')).toHaveText('Headline 1');
    await expect(card.locator(PANE)).toBeVisible();
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Headline 1');
    await expect(card.locator('.ns-nw-k')).toHaveText('Tech');
    await expect(card.locator('.ns-nw-sum p')).toHaveText('The short version 1.');
    await expect(card.locator('.ns-nw-in > p')).toHaveText(['The first paragraph of story 1.', 'The second paragraph.']);
    await expect(card.locator('.ns-nw-end')).toHaveText('End of the story · Publisher 1');
    await expect(card.locator('.ns-nw-by')).toContainText('1 min read');
    await expect(card.locator('.ns-nw-pos')).toHaveText('1 of 6');
    // the first story shows, so it is read; the other five are not
    await expect(card.locator('.ns-wb-un')).toHaveText('5 unread');
    await expect(card.locator('.ns-wb-ul li:not(.seen)')).toHaveCount(5);
    await expect(card.locator('.ns-wb-sn').first()).toHaveText('Publisher 1');
    await expect(card.locator('.ns-wb-sub').first()).toHaveText(/\d\d:\d\d$/);
    await expect(card.locator('.ns-meta')).toHaveText(/^Reader · 6 stories$/);
    expect(await js<string>(page, "NS.chips.get('web').btn.querySelector('.ns-l').textContent")).toBe('Web');
    // unread stories show as the chip's notification dot
    expect(await js<boolean>(page, "NS.chips.get('web').btn.classList.contains('new')")).toBe(true);
    // the chip's tip and label: fixed words and counts only
    expect(await js<string>(page, "NS.chips.get('web').btn.getAttribute('aria-label')")).toBe('Web, 5 unread');
    // the footer's buttons and their tips
    for (const [sel, label, title] of [
      ['[data-nw=step][data-v="-1"]', 'Previous story', 'Previous (K)'],
      ['[data-nw=step][data-v="1"]', 'Next story', 'Next (J)'],
    ]) {
      await expect(card.locator(sel)).toHaveAttribute('aria-label', label);
      await expect(card.locator(sel)).toHaveAttribute('data-tip', title);
    }
    await expect(card.locator('[data-nw=size][data-v="-1"]')).toHaveAttribute('aria-label', 'Smaller text');
    await expect(card.locator('[data-nw=size][data-v="1"]')).toHaveAttribute('aria-label', 'Larger text');
    if (w === 'app') {
      await expect(card.locator('.ns-nw-open')).toBeEnabled();
      await expect(card.locator('.ns-nw-open')).toHaveAttribute('data-tip', 'Opens one.example in your browser');
    }
    // the motif is drawn from constants: no story text in it
    expect(await js<string>(page, `document.querySelector('${CARD} .ns-nw-pa').innerHTML`)).not.toContain('Headline');
    // the log: counts only
    const l = await js<any[]>(page, "log.entries().filter(e=>e.area==='nova'&&e.msg==='news').map(e=>e.data)");
    expect(l.at(-1)).toEqual({ op: 'shown', stories: 6 });
    const logs = await js<string>(page, 'log.text()');
    for (const t of ['Headline 1', 'Publisher 1', 'The short version', 'one.example']) expect(logs).not.toContain(t);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['next and previous by key', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    await card.locator(ROOT).focus();
    await page.keyboard.press('j');
    expect(await sel(page)).toBe(1);
    await page.keyboard.press('ArrowDown');
    expect(await sel(page)).toBe(2);
    await expect(card.locator('.ns-nw-pos')).toHaveText('3 of 6');
    await page.keyboard.press('k');
    expect(await sel(page)).toBe(1);
    await page.keyboard.press('ArrowUp');
    expect(await sel(page)).toBe(0);
    // wraps
    await page.keyboard.press('ArrowUp');
    expect(await sel(page)).toBe(5);
    await page.keyboard.press('j');
    expect(await sel(page)).toBe(0);
    // the stories shown on the way (1, 2, 3 and 6) lose their dot; the chip keeps its notification dot while 4 and 5
    // are unread
    expect(await js<string>(page, "NS.chips.get('web').btn.querySelector('.ns-l').textContent")).toBe('Web');
    expect(await js<boolean>(page, "NS.chips.get('web').btn.classList.contains('new')")).toBe(true);
    await expect(card.locator('.ns-wb-un')).toHaveText('2 unread');
    await expect(card.locator('.ns-wb-ul li:not(.seen) b')).toHaveText(['Headline 4', 'Headline 5']);
    // Enter on the Next button only moves (no link opens)
    await js(page, "window.__ol=[];window.__olReal=openLink;openLink=(u,q)=>{__ol.push([u,q])};true");
    try {
      await card.locator('[data-nw=step][data-v="1"]').focus();
      await page.keyboard.press('Enter');
      expect(await sel(page)).toBe(1);
      expect(await js<unknown[]>(page, '__ol')).toEqual([]);
    } finally {
      await js(page, 'openLink=window.__olReal;true');
    }
    // j with the keys nowhere in the reader changes nothing
    await js(page, 'document.activeElement?.blur();true');
    await page.keyboard.press('j');
    expect(await sel(page)).toBe(1);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appOnly.push(['open by key', async (page, errors) => {
  await ready(page);
  await reset(page);
  await js(page, 'window.__ol=[];window.__olReal=desktop.nova.openLink;desktop.nova.openLink=async(u,q)=>{__ol.push([u,q])};true');
  try {
    await ground(page, { turn: 7, ...THREE });
    await news(page, { topic: 'Tech', stories: SIX }, { cancelled: false, turn: 7 });
    const card = page.locator(CARD);
    await card.locator(ROOT).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => js<unknown[]>(page, '__ol')).toEqual([['https://one.example/', true]]);
    await expect(card.locator('.ns-nw-rd')).toHaveText('Opened');
    expect(await js<boolean>(page, 'newsSel().opened')).toBe(true);
    // a row's Enter opens its story's source (the second story: source 2)
    await card.locator('.ns-wb-ul li').nth(1).click();
    await page.keyboard.press('Enter');
    await expect.poll(() => js<unknown[]>(page, '__ol')).toEqual([
      ['https://one.example/', true],
      ['https://two.example/', true],
    ]);
    expect(await js<string>(page, 'log.text()')).not.toContain('two.example');
  } finally {
    await js(page, 'desktop.nova.openLink=window.__olReal;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a story without a link cannot be opened', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  await js(page, "window.__ol=[];window.__olReal=openLink;openLink=(u,q)=>{__ol.push([u,q])};true");
  try {
    if (w === 'app') await ground(page, { turn: 7, ...THREE });
    await news(page, { topic: 'Tech', stories: [{ h: 'No link', src: 'Somewhere' }] }, ctxOf(w));
    const card = page.locator(CARD);
    const open = card.locator('.ns-nw-open');
    await expect(open).toBeDisabled();
    await expect(open).toHaveAttribute('data-tip', 'No link for this story');
    await expect(open).toHaveAttribute('aria-label', 'Open in browser');
    await card.locator(ROOT).focus();
    await page.keyboard.press('Enter');
    expect(await js<unknown[]>(page, '__ol')).toEqual([]);
    expect(await js<boolean>(page, 'newsOpen()')).toBe(false);
  } finally {
    await js(page, 'openLink=window.__olReal;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['narrow: one column with a back button', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    await js(page, "nsKeepGeo('web',{w:500});nsLayout();true");
    await expect.poll(() => js<number>(page, `document.querySelector('${CARD}').offsetWidth`)).toBe(500);
    expect(await js<number>(page, `getComputedStyle(document.querySelector('${CARD} ${ROOT}')).gridTemplateColumns.split(' ').length`)).toBe(1);
    // what Nova AI showed is on screen: the first story, not the list
    await expect(card.locator(PANE)).toBeVisible();
    await expect(card.locator('.ns-wb-l')).toBeHidden();
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Headline 1');
    await card.locator('.ns-wb-back').click();
    await expect(card.locator('.ns-wb-ul')).toBeVisible();
    await expect(card.locator(PANE)).toBeHidden();
    await card.locator('.ns-wb-ul li').nth(2).click();
    await expect(card.locator(PANE)).toBeVisible();
    await expect(card.locator('.ns-wb-l')).toBeHidden();
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Headline 3');
    // one Back: the web card's (the story's footer has none of its own)
    const back = card.locator('button[aria-label="Back to the list"]');
    await expect(back).toHaveCount(1);
    await expect(back).toBeVisible();
    await expect(back).toHaveClass(/ns-wb-back/);
    // the row that was clicked is hidden now: the card keeps the keys
    expect(await js<boolean>(page, `document.querySelector('${CARD}').contains(document.activeElement)`)).toBe(true);
    await back.click();
    await expect(card.locator('.ns-wb-l')).toBeVisible();
    await expect(card.locator(PANE)).toBeHidden();
    // a news call while the narrow card shows the list: the card shows the new first story, which counts as read
    await news(page, { topic: 'Science', stories: [{ h: 'Narrow new one' }, { h: 'Narrow new two' }] }, ctxOf(w, 8));
    await expect(card.locator(PANE)).toBeVisible();
    await expect(card.locator('.ns-wb-l')).toBeHidden();
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Narrow new one');
    await expect.poll(() => js<boolean[]>(page, "NEWS.list.slice(0,2).map(s=>s.seen)")).toEqual([true, false]);
    await expect.poll(() => js<boolean>(page, "NS.chips.get('web').btn.classList.contains('new')===(webUnread()>0)")).toBe(true);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appOnly.push(['what Nova AI sends that is too much', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const ctx = { cancelled: false, turn: 7 };
    // 13 stories: refused by the schema, nothing shown
    const bad = await news(page, { stories: Array.from({ length: 13 }, (_, i) => ({ h: 'h' + i })) }, ctx);
    expect(bad.error).toBe('news: stories must be a list of at most 12.');
    expect(await js<number>(page, 'NEWS.list.length')).toBe(0);
    expect(await js<boolean>(page, "NS.chips.has('news')||!!NS.chips.get('web')?.card")).toBe(false);
    // an empty headline: refused, naming the story and the field
    expect((await news(page, { stories: [{ h: 'fine' }, { h: '' }] }, ctx)).error).toBe('news: stories 2: h is needed.');
    expect((await news(page, { stories: [{ h: '' }] }, ctx)).error).toBe('news: stories 1: h is needed.');
    expect((await news(page, { stories: [{ h: 'x', url: 'https://evil.example/' }] }, ctx)).error).toBe('news: stories 1: url is not one of its arguments.');
    expect(await js<number>(page, 'NEWS.list.length')).toBe(0);
    // a 300 KB body keeps 6,000 characters in at most 12 paragraphs
    await news(page, { stories: [{ h: 'big', body: 'x'.repeat(300_000) }] }, ctx);
    expect(await js<number[]>(page, 'NEWS.list[0].body.map(p=>p.length)')).toEqual([6000]);
    await news(page, { stories: [{ h: 'many', body: Array.from({ length: 40 }, (_, i) => 'Paragraph ' + i + '.').join('\n\n') }] }, ctx);
    expect(await js<number>(page, 'NEWS.list[0].body.length')).toBe(12);
    expect(await js<string>(page, 'NEWS.list[0].body.at(-1)')).toMatch(/^Paragraph 11\. Paragraph 12\./);
    const huge = 'p'.repeat(200) + '\n\n';
    await news(page, { stories: [{ h: 'cut', body: huge.repeat(1500) }] }, ctx);
    expect(await js<number>(page, "NEWS.list[0].body.join('').length")).toBeLessThanOrEqual(6000);
    expect(await js<number>(page, 'NEWS.list[0].body.length')).toBeLessThanOrEqual(12);
    // long fields are cut: topic 40, headline 200, source 80, short version 600
    await news(page, { topic: 't'.repeat(100), stories: [{ h: 'h'.repeat(1000), src: 's'.repeat(1000), dek: 'd'.repeat(5000) }] }, ctx);
    expect(await js<number[]>(page, '(s=>[s.topic.length,s.h.length,s.src.length,s.dek.length])(NEWS.list[0])')).toEqual([40, 200, 80, 600]);
    // thirty stories kept at most, the newest first
    for (let i = 0; i < 3; i++) await news(page, { topic: 'T' + i, stories: Array.from({ length: 12 }, (_, j) => ({ h: i + '-' + j })) }, ctx);
    expect(await js<number>(page, 'NEWS.list.length')).toBe(30);
    expect(await js<string>(page, 'NEWS.list[0].h')).toBe('2-0');
    // the header tools stay inside the card with a long headline shown
    const inside = await js<boolean>(page, `(()=>{const c=document.querySelector('${CARD}'),r=c.getBoundingClientRect();
      return [...c.querySelectorAll('.ns-tools button,.ns-nw-open')].every(b=>{const q=b.getBoundingClientRect();return q.left>=r.left-1&&q.right<=r.right+1})})()`);
    expect(inside).toBe(true);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Hebrew stories read right to left', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'חדשות', stories: [{ h: 'יצרני השבבים מסכימים על תקן אחד', src: 'הארץ', dek: 'חמש חברות יציעו ממשק משותף.', body: 'הפסקה הראשונה.\n\nהפסקה השנייה.' }] }, ctxOf(w));
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    for (const s of ['.ns-nw-in h2', '.ns-nw-sum p', '.ns-nw-in > p', '.ns-wb-ul li b', '.ns-wb-sn', '.ns-nw-k']) {
      expect(await js<string[]>(page, `[...document.querySelectorAll('${CARD} ${s}')].map(e=>e.getAttribute('dir')+':'+getComputedStyle(e).direction)`), s).toEqual(
        expect.arrayContaining(['auto:rtl']),
      );
    }
    expect(await js<string[]>(page, `[...document.querySelectorAll('${CARD} .ns-nw-in > p')].map(e=>getComputedStyle(e).direction)`)).toEqual(['rtl', 'rtl']);
    // the header tools stay inside the card
    expect(await js<boolean>(page, `(()=>{const c=document.querySelector('${CARD}'),r=c.getBoundingClientRect();return[...c.querySelectorAll('.ns-tools button')].every(b=>{const q=b.getBoundingClientRect();return q.left>=r.left-1&&q.right<=r.right+1})})()`)).toBe(true);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['no stories, no empty reader', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    expect(await news(page, { topic: 'Tech', stories: [] }, ctxOf(w))).toEqual({ ok: true, said: 'No stories to show.' });
    expect(await js<boolean>(page, "NS.chips.has('news')")).toBe(false);
    await expect(page.locator(CARD)).toHaveCount(0);
    // a read with nothing there: no card either
    expect(await news(page, null, ctxOf(w), false)).toEqual({ ok: true, said: 'No news yet.' });
    expect(await js<boolean>(page, "NS.chips.has('news')")).toBe(false);
    await expect(page.locator(CARD)).toHaveCount(0);
    // with stories there, an empty call keeps them
    await news(page, { topic: 'Tech', stories: SIX.slice(0, 2) }, ctxOf(w));
    expect(await news(page, { stories: [] }, ctxOf(w))).toEqual({ ok: true, said: 'No stories to show.' });
    expect(await js<string[]>(page, 'NEWS.list.map(s=>s.h)')).toEqual(['Headline 1', 'Headline 2']);
    await expect(page.locator(`${CARD} .ns-wb-ul li`)).toHaveCount(2);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/** Nova's window has the focus (true) or not (false): document.hasFocus as the held card's focusout reads it (the app's
 * test window never takes the focus, so the tests set it); null puts the real one back. */
const winFocus = (page: Page, on: boolean | null) =>
  js(page, on == null ? 'delete document.hasFocus;true' : `document.hasFocus=()=>${on};true`);
/** Counts nsTalkEnded's runs from here on (__te). */
const countEnds = (page: Page) => js(page, 'window.__te=0;window.__teReal=nsTalkEnded;nsTalkEnded=function(){__te++;return __teReal.apply(this,arguments)};true');
const uncountEnds = (page: Page) => js(page, 'if(window.__teReal)nsTalkEnded=window.__teReal;window.__teReal=null;true');
/** The reader open with the focus on its root, the talk ended: held. */
async function heldReader(page: Page, w: World) {
  await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
  const card = page.locator(CARD);
  await expect(card).toHaveCount(1);
  await card.locator(ROOT).focus();
  await js(page, 'NOVA.live=false;nsTalkEnded();true');
  expect(await js<string | null>(page, 'NS.held')).toBe('web');
  return card;
}

bodies.push(['the reader the user is reading stays when the talk ends', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  const live0 = await js<boolean>(page, 'NOVA.live');
  await winFocus(page, true);
  try {
    const card = await heldReader(page, w);
    await frame(page);
    await expect(card).toHaveCount(1);
    // the focus leaves while another talk is live: it stays (that talk's own end decides)
    await js(page, 'NOVA.live=true;document.activeElement.blur();true');
    await frame(page);
    await expect(card).toHaveCount(1);
    expect(await js<string | null>(page, 'NS.held')).toBe('web');
    // no talk: the focus leaves and the reader goes, with no further call from the test
    await js(page, 'NOVA.live=false;true');
    await card.locator(ROOT).focus();
    await js(page, 'document.activeElement.blur();true');
    await expect(card).toHaveCount(0);
    // the Web chip is always in the dock (the user, 2026-12-14): only the card goes
    await expect.poll(() => js<boolean>(page, "NS.chips.has('web')&&!NS.chips.get('web').card")).toBe(true);
    expect(await js<string | null>(page, 'NS.held')).toBe(null);
    // the same by a click on the board (it folds the reader: the user left it)
    await heldReader(page, w);
    await js(page, "(()=>{const b=board.getBoundingClientRect();const el=document.elementFromPoint(b.left+8,b.top+8)||board;for(const t of ['pointerdown','mousedown','pointerup','mouseup','click'])el.dispatchEvent(new (t.startsWith('pointer')?PointerEvent:MouseEvent)(t,{bubbles:true,button:0,clientX:b.left+8,clientY:b.top+8}));document.activeElement?.blur();return true})()");
    await expect(card).toHaveCount(0);
    // the Web chip is always in the dock (the user, 2026-12-14): only the card goes
    await expect.poll(() => js<boolean>(page, "NS.chips.has('web')&&!NS.chips.get('web').card")).toBe(true);
    expect(await js<string | null>(page, 'NS.held')).toBe(null);
    // an unfocused, unpinned reader closes at once
    await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
    await expect(card).toHaveCount(1);
    // the app keeps the stories of each show (up to NEWS_MAX); a replay of the demo's script replaces its own
    const kept = await js<number>(page, 'NEWS.list.length');
    expect(kept).toBe(w === 'app' ? 18 : 6);
    await js(page, 'document.activeElement?.blur();nsTalkEnded();true');
    expect(await js<string | null>(page, 'NS.held')).toBe(null);
    await expect(card).toHaveCount(0);
    // the Web chip is always in the dock (the user, 2026-12-14): only the card goes
    await expect.poll(() => js<boolean>(page, "NS.chips.has('web')&&!NS.chips.get('web').card")).toBe(true);
    // the stories stay in memory
    expect(await js<number>(page, 'NEWS.list.length')).toBe(kept);
  } finally {
    await winFocus(page, null);
    await js(page, `NOVA.live=${live0};true`);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a held reader is not left when Nova loses the focus or repaints', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  const live0 = await js<boolean>(page, 'NOVA.live');
  await winFocus(page, true);
  try {
    const card = await heldReader(page, w);
    // a focusout with no relatedTarget (as Chromium fires when the window loses the focus) while the focus is still
    // inside the card, and the window's blur: it stays
    await js(page, "document.activeElement.dispatchEvent(new FocusEvent('focusout',{bubbles:true,relatedTarget:null}));window.dispatchEvent(new Event('blur'));true");
    await frame(page);
    await expect(card).toHaveCount(1);
    expect(await js<string | null>(page, 'NS.held')).toBe('web');
    // Nova's window loses the focus (Alt+Tab, the browser opening): the element loses it too; it stays
    await winFocus(page, false);
    await js(page, 'document.activeElement.blur();true');
    await frame(page);
    await expect(card).toHaveCount(1);
    expect(await js<string | null>(page, 'NS.held')).toBe('web');
    await winFocus(page, true);
    // Open in browser: the press and the browser taking the focus leave it open
    await js(page, "newsSel().link={uri:'https://one.example/',domain:'one.example'};webPaint(document.querySelector('" + CARD + " .ns-body'));window.__ol=[];window.__olReal=openLink;openLink=(u,q)=>{__ol.push([u,q])};true");
    try {
      await card.locator('.ns-nw-open').focus();
      await card.locator('.ns-nw-open').click();
      expect(await js<unknown[]>(page, '__ol')).toEqual([['https://one.example/', true]]);
      await winFocus(page, false);
      await js(page, 'document.activeElement.blur();true');
      await frame(page);
      await expect(card).toHaveCount(1);
      expect(await js<string | null>(page, 'NS.held')).toBe('web');
      await winFocus(page, true);
    } finally {
      await js(page, 'openLink=window.__olReal;true');
    }
    // a filter pill with the focus while a story lands and the card repaints: the focus stays on it, the card stays
    await js(page, "NEWS.list.push({id:'sci1',topic:'Science',h:'Science one',src:'',dek:'',body:[],n:null,turn:null,sess:null,at:nsClock(),seen:false,opened:false,link:null});true");
    await card.locator('[data-wb="f"][data-v="n"]').focus();
    await js(page, "nsPaintSoon('news');true");
    await frame(page);
    await frame(page);
    await expect(card).toHaveCount(1);
    await expect(card.locator('.ns-wb-ul li')).toHaveCount(7);
    expect(await js<string | null>(page, 'NS.held')).toBe('web');
    expect(await js<string | null>(page, 'document.activeElement?.dataset?.v??null')).toBe('n');
    // real leaving: the focus moves out of the card (to a field on the board, as a terminal takes it): it closes, once
    await countEnds(page);
    try {
      await js(page, "window.__out=document.createElement('textarea');__out.setAttribute('aria-label','x');board.append(__out);__out.focus();true");
      await expect(card).toHaveCount(0);
      // the Web chip is always in the dock (the user, 2026-12-14): only the card goes
      await expect.poll(() => js<boolean>(page, "NS.chips.has('web')&&!NS.chips.get('web').card")).toBe(true);
      await frame(page);
      expect(await js<number>(page, '__te')).toBe(1);
      expect(await js<string | null>(page, 'NS.held')).toBe(null);
    } finally {
      await uncountEnds(page);
      await js(page, 'window.__out?.remove();true');
    }
  } finally {
    await winFocus(page, null);
    await js(page, `NOVA.live=${live0};true`);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a held card folded or closed is no longer held', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  const live0 = await js<boolean>(page, 'NOVA.live');
  await winFocus(page, true);
  try {
    // closed: held cleared
    await heldReader(page, w);
    await js(page, "nsClose('web');true");
    expect(await js<string | null>(page, 'NS.held')).toBe(null);
    await expect(page.locator(CARD)).toHaveCount(0);
    // folded (Esc): held cleared, and the ended talk takes its chip
    await heldReader(page, w);
    await page.keyboard.press('Escape');
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await js<string | null>(page, 'NS.held')).toBe(null);
    // the Web chip is always in the dock (the user, 2026-12-14): only the card goes
    await expect.poll(() => js<boolean>(page, "NS.chips.has('web')&&!NS.chips.get('web').card")).toBe(true);
  } finally {
    await winFocus(page, null);
    await js(page, `NOVA.live=${live0};true`);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['narrow: Enter on the list shows the story', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  await js(page, "window.__ol=[];window.__olReal=openLink;openLink=(u,q)=>{__ol.push([u,q])};true");
  try {
    await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
    const card = page.locator(CARD);
    await js(page, "NEWS.list.forEach(s=>{s.link={uri:'https://one.example/',domain:'one.example'}});nsKeepGeo('web',{w:500});nsLayout();true");
    await expect.poll(() => js<number>(page, `document.querySelector('${CARD}').offsetWidth`)).toBe(500);
    // the narrow card shows the story Nova AI showed; Back shows the list
    await expect(card.locator(PANE)).toBeVisible();
    await card.locator('.ns-wb-back').click();
    await expect(card.locator(PANE)).toBeHidden();
    await card.locator(ROOT).focus();
    await page.keyboard.press('Enter');
    // the selected story shows; nothing opens
    await expect(card.locator(PANE)).toBeVisible();
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Headline 1');
    expect(await js<unknown[]>(page, '__ol')).toEqual([]);
    // on the story, Enter opens it
    await card.locator(ROOT).focus();
    await page.keyboard.press('Enter');
    expect(await js<unknown[]>(page, '__ol')).toEqual([['https://one.example/', true]]);
  } finally {
    await js(page, 'openLink=window.__olReal;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

demoOnly.push(['a replay of the demo replaces its stories', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: SIX }, { cancelled: false, demo: true });
    await news(page, { topic: 'Tech', stories: SIX }, { cancelled: false, demo: true });
    expect(await js<number>(page, 'NEWS.list.length')).toBe(6);
    await expect(page.locator(`${CARD} .ns-wb-ul li`)).toHaveCount(6);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

demoOnly.push(["show news in the demo without the script is the app's", async (page, errors) => {
  await ready(page);
  await reset(page);
  expect((await news(page, { stories: SIX }, { cancelled: false })).error).toBe(await js<string>(page, 'NOVA_APP_ONLY'));
  expect(await js<number>(page, 'NEWS.list.length')).toBe(0);
  expect(await js<boolean>(page, "NS.chips.has('news')")).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['a read of the reader never returns its text', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    expect((await news(page, { topic: 'SECRET-T', stories: [{ h: 'SECRET-H', dek: 'SECRET-D', src: 'SECRET-S' }] }, ctxOf(w))).said).toBe('1 story in the reader.');
    await expect.poll(() => js<number>(page, 'newsUnread()')).toBe(0); // read once the card has drawn it
    const r = await news(page, null, ctxOf(w), false);
    expect(r).toEqual({ ok: true, said: 'Stories: 1. Unread: 0.' });
    expect(JSON.stringify(r)).not.toContain('SECRET');
    expect(await js<string>(page, 'log.text()')).not.toContain('SECRET');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appOnly.push(['late sources fill the open link', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: SIX.slice(0, 2) }, { cancelled: false, turn: 11 });
    const open = page.locator(`${CARD} .ns-nw-open`);
    await expect(open).toBeDisabled();
    await ground(page, { turn: 11, ...THREE });
    await expect(open).toBeEnabled();
    await expect(open).toHaveAttribute('data-tip', 'Opens one.example in your browser');
    await expect(page.locator(`${CARD} .ns-nw-by .ns-fv`)).toHaveText('O');
    // another turn's grounding never reaches it
    await ground(page, { turn: 12, chunks: [ch('other')], supports: [], queries: [] });
    expect(await js<string | null>(page, 'newsLink(NEWS.list[1])?.uri??null')).toBe('https://two.example/');
    // the talk ends: the stories keep their links
    await js(page, "ngReset();NOVA.sess=NOVA.sess+1000;true");
    try {
      expect(await js<string | null>(page, 'newsLink(NEWS.list[0])?.uri??null')).toBe('https://one.example/');
    } finally {
      await js(page, 'NOVA.sess=NOVA.sess-1000;true');
    }
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appOnly.push(['two calls: the newest call first, n of m counts the list', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: [{ h: 'Tech one' }, { h: 'Tech two' }] }, { cancelled: false, turn: 3 });
    await js(page, 'NS.skew+=1000;true');
    await news(page, { topic: 'Science', stories: [{ h: 'Science one' }] }, { cancelled: false, turn: 4 });
    const card = page.locator(CARD);
    await expect(card.locator('.ns-wb-ul li b')).toHaveText(['Science one', 'Tech one', 'Tech two']);
    // the newest call's first story is selected and shows
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Science one');
    await expect(card.locator('.ns-nw-pos')).toHaveText('1 of 3');
    await card.locator('.ns-wb-ul li').nth(2).click();
    await expect(card.locator('.ns-nw-in h2')).toHaveText('Tech two');
    await expect(card.locator('.ns-nw-pos')).toHaveText('3 of 3');
    // the News filter lists the same three
    await card.locator('[data-wb="f"][data-v="n"]').click();
    await expect(card.locator('.ns-nw-pos')).toHaveText('3 of 3');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['text size steps', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: SIX }, ctxOf(w));
    const card = page.locator(CARD);
    const fs = () => js<string>(page, `document.querySelector('${CARD} ${PANE}').style.getPropertyValue('--fs')`);
    expect(await fs()).toBe('1');
    const larger = card.locator('[data-nw=size][data-v="1"]');
    await larger.click();
    expect(await fs()).toBe('1.1');
    await larger.click();
    expect(await fs()).toBe('1.22');
    await expect(larger).toBeDisabled();
    expect(await js<number>(page, 'newsSize(1),NEWS.size')).toBe(3);
    expect(await fs()).toBe('1.22');
    const smaller = card.locator('[data-nw=size][data-v="-1"]');
    for (let i = 0; i < 3; i++) await smaller.click();
    expect(await fs()).toBe('0.92');
    await expect(smaller).toBeDisabled();
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['news and what Nova AI did', async (page, errors) => {
  await ready(page);
  expect((await js<{ label: string }>(page, `ndWords('show',{kind:'news',args:${JSON.stringify(JSON.stringify({ stories: SIX }))}})`)).label).toBe('News: 6 stories');
  expect((await js<{ label: string }>(page, "ndWords('show',{kind:'news'})")).label).toBe('Showed the news');
  expect((await js<{ label: string }>(page, `ndWords('show',{kind:'news',args:${JSON.stringify(JSON.stringify({ stories: [{ h: 'x' }] }))}})`)).label).toBe('News: 1 story');
  expect(errors).toEqual([]);
}]);

bodies.push(['a story shown a few turns after the search keeps its link', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    if (w !== 'app') return;
    await ground(page, { turn: 4, ...THREE });
    await news(page, { topic: 'Tech', stories: [{ h: 'Later', n: 2 }] }, ctxOf(w, 7));
    await expect(page.locator(CARD + ' .ns-nw-open')).toBeEnabled();
    await expect(page.locator(CARD + ' .ns-nw-open')).toHaveAttribute('data-tip', 'Opens two.example in your browser');
  } finally {
    await reset(page);
  }
}]);

bodies.push(['news she shows opens by itself, without being asked to open it', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  try {
    await news(page, { topic: 'Tech', stories: [{ h: 'Opens' }] }, ctxOf(w), false);
    await expect(page.locator(CARD)).toHaveCount(1);
    // a read shows nothing new
    await reset(page);
    await news(page, null, ctxOf(w), false);
    await expect(page.locator(CARD)).toHaveCount(0);
  } finally {
    await reset(page);
  }
}]);

test.describe("Nova AI's news in the web card (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
  for (const [name, body] of appOnly) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe("Nova AI's news in the web card (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
  for (const [name, body] of demoOnly) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
