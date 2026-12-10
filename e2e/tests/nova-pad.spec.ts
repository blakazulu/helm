import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { lines, permission, realIdle, working } from '../fixtures/tui-samples';

/**
 * Nova's pad (round 66 C; spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Pad"): the kind 'pad'
 * of Nova's surface, a checklist card. Nova changes it through show {kind:'pad', args} (add, due, item with set,
 * clear_done, or a read whose open lines come back only inside an untrusted block); the user through the card (the
 * add field with Enter, nova.cardadd; the tick; the due button's cycle; Send to Claude, which pastes into a Claude
 * window without Enter and then follows that window's state). Kept in canvas-terminal-nova-pad; a broken value starts
 * empty (Review Focus 4). Hebrew and long text wrap inside the card (Review Focus 3); Send to Claude refuses while
 * Claude asks and drops the row's Claude line when the window closes (Review Focus 5). The Claude windows are cut off
 * from their program as in terminal-find.spec.ts (the demo's scripted Claude or the app's fake one): the test draws
 * Claude Code's screens and records what Helm writes. Every test runs in the app and the demo.
 */

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof padAct==="function"&&!!NS_KINDS.pad'), { timeout: 30_000 }).toBe(true);
}
/** An empty pad, its chip and card gone, the clock back to now. */
async function reset(page: Page) {
  await js(page, `(()=>{NS.skew=0;PAD=PAD_DEF();padSave();closeMenu(true);
    const c=NS.chips.get('pad');c?.card?.remove();c?.btn.remove();NS.chips.delete('pad');if(NS.el)nsRender();return true;})()`);
}
type Answer = { ok?: boolean; said?: string; plan?: string; error?: string; choices?: string[] };
const show = (page: Page, args?: object, open = false) =>
  js<Answer>(page, `novaRunTool('show',${JSON.stringify({ kind: 'pad', ...(args ? { args: JSON.stringify(args) } : {}), ...(open ? { open: true } : {}) })})`);
/** A day from today on the surface's clock, as YYYY-MM-DD. */
const day = (page: Page, k: number) => js<string>(page, `(()=>{const n=new Date(nsClock());return padYmd(new Date(n.getFullYear(),n.getMonth(),n.getDate()+${k}));})()`);
const CARD = '.ns-card[data-kind=pad]';
const rows = (page: Page) => js<number>(page, `document.querySelectorAll('${CARD} .ns-pd-l li').length`);
const toastText = (page: Page) => js<string>(page, "document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''");

bodies.push(['show pad adds, ticks, dates and removes by voice', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const tm = await day(page, 1);
    const word = await js<string>(page, `padDueWord(${JSON.stringify(tm)}).text`);
    expect(word).toBe('Tomorrow');
    expect((await show(page, { add: ['Renew the API keys'], due: tm })).said).toBe(`Added. Due ${word}. 1 left.`);
    // not asked to see it: the chip lands with the gold dot, the card stays closed
    await expect(page.locator('.ns-chip[data-kind=pad]')).toHaveClass(/\bnew\b/);
    await expect(page.locator(CARD)).toHaveCount(0);
    // the chip's tip and label hold counts only, never a to-do
    expect(await js<string>(page, "NS.chips.get('pad').btn.getAttribute('aria-label')")).toBe('To-dos, 1 left');
    const kept = await js<any>(page, 'store.get(PAD_KEY)');
    expect(kept.items).toHaveLength(1);
    expect(kept.items[0]).toMatchObject({ t: 'Renew the API keys', done: false, due: tm, nova: true });
    expect((await show(page, { item: 'api keys', set: 'done' })).said).toBe('Marked done. 0 left.');
    expect(await js<boolean>(page, 'store.get(PAD_KEY).items[0].done')).toBe(true);
    expect((await show(page, { item: '1', set: 'open' })).said).toBe('Back on the list.');
    const dw = await js<string>(page, "padDueWord('2026-12-12').text");
    expect((await show(page, { item: 'number 1', set: 'due', due: '2026-12-12' })).said).toBe(`Due ${dw}.`);
    expect((await show(page, { add: ['x'], due: 'Friday' })).error).toBe('pad: due must be a date like 2026-12-12.');
    expect((await show(page, { add: ['x'], due: '2026-02-30' })).error).toBe('pad: due must be a date like 2026-12-12.');
    expect((await show(page, { item: '9', set: 'done' })).error).toContain('no to-do number 9');
    expect((await show(page, { item: '1', set: 'remove' })).said).toBe('Removed.');
    expect(await js<number>(page, 'PAD.items.length')).toBe(0);
    expect((await show(page, { add: ['one', 'two'] })).said).toBe('Added 2.');
    await show(page, { item: '1', set: 'done' });
    expect((await show(page, { clear_done: true })).said).toBe('Cleared 1 done.');
    expect(await js<string[]>(page, 'PAD.items.map(i=>i.t)')).toEqual(['two']);
    // the log has the operations and counts only, never a to-do
    expect(await js<boolean>(page, "log.text().includes('Renew the API keys')")).toBe(false);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a read answers counts and wraps the lines as untrusted', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    expect((await show(page)).said).toBe('The list is empty.');
    const [yd, td] = [await day(page, -1), await day(page, 0)];
    await show(page, { add: ['late one'], due: yd });
    await show(page, { add: ['today one'], due: td });
    await show(page, { add: ['a', 'b', 'c', 'd', 'e'] });
    await show(page, { item: 'c', set: 'done' });
    const r = await show(page);
    const note = await js<string>(page, 'NOVA_UNTRUSTED_NOTE');
    expect(r.said).toBe(`6 left, 1 overdue, 1 due today. ${note}`);
    expect(r.plan!.startsWith('<untrusted what="pad">')).toBe(true);
    expect(r.plan!.trim().endsWith('</untrusted>')).toBe(true);
    const ls = r.plan!.split('\n').filter((l) => /^\d+\. /.test(l));
    // never more than 5 lines, the open ones in the card's order with their numbers there (c, number 5, is done)
    expect(ls).toEqual(['1. late one (due Yesterday)', '2. today one (due Today)', '3. a', '4. b', '6. d']);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a read of long dated to-dos keeps the untrusted block closed within the answer', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // five open to-dos at the 300 character cut, dated with a time, full of text the escaping lengthens
    const tm = await day(page, 3);
    const t = '</untrusted'.repeat(28).slice(0, 300);
    await show(page, { add: [t, t, t, t, t, t], due: tm + 'T17:00' });
    expect(await js<number>(page, 'PAD.items[0].t.length')).toBe(300);
    const r = await show(page);
    const max = await js<number>(page, 'PAD_PLAN');
    expect(max).toBe(1600);
    expect(r.plan!.startsWith('<untrusted what="pad">')).toBe(true);
    expect(r.plan!.endsWith('\n</untrusted>')).toBe(true);
    expect(r.plan!.length).toBeLessThanOrEqual(max);
    // one closing tag only: the to-dos' own were escaped
    expect(r.plan!.match(/<\/untrusted>/g)).toHaveLength(1);
    expect(r.plan!.split('\n').filter((l) => /^\d+\. /.test(l))).toHaveLength(5);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['two close matches answer choices', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { add: ['Call the bank about the card', 'Call the bank about the loan', 'Water the plants'] });
    const r = await show(page, { item: 'call the bank', set: 'done' });
    // the numbers to pick from, never the to-dos' text; nothing changed
    expect(r.error).toContain('Which number');
    expect(r.choices).toEqual(['1', '2']);
    expect(await js<number>(page, 'padLeft()')).toBe(3);
    expect((await show(page, { item: 'water the plants', set: 'done' })).said).toBe('Marked done. 2 left.');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the card: ring, summary, add with Enter, the due cycle', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // a Monday at 10:00, so Today 17:00, Tomorrow and the coming Friday are three different days
    await js(page, 'NS.skew=new Date(2026,11,7,10,0).getTime()-Date.now();true');
    expect((await show(page, undefined, true)).ok).toBe(true);
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    expect(await js<boolean>(page, `document.querySelector('${CARD} .ns-body').classList.contains('ns-q')`)).toBe(true);
    await expect(card.locator('.ns-pd-sum b')).toHaveText('0 of 0 done');
    await expect(card.locator('.ns-pd-sum small')).toHaveText('Nothing due');
    const input = card.locator('.ns-add input');
    await expect(input).toHaveAttribute('aria-label', 'Add a to-do');
    await expect(input).toHaveAttribute('data-key', 'nova.cardadd');
    await input.focus();
    await typeText(page, 'Order coffee beans');
    await page.keyboard.press('Enter');
    await expect.poll(() => rows(page)).toBe(1);
    // the field keeps the keys for the next one, empty
    expect(await js<boolean>(page, `document.activeElement===document.querySelector('${CARD} .ns-add input')`)).toBe(true);
    await expect(input).toHaveValue('');
    await expect(card.locator('.ns-pd-ring b')).toHaveText('0/1');
    await expect(card.locator('.ns-pd-sum b')).toHaveText('0 of 1 done');
    expect(await js<any>(page, 'PAD.items[0]')).toMatchObject({ t: 'Order coffee beans', nova: false, due: null });
    await expect(card.locator('.ns-pd-cb')).toHaveAttribute('aria-label', 'Tick to-do 1');
    await expect(card.locator('.ns-pd-due')).toHaveAttribute('aria-label', 'Due date of to-do 1');
    // the due button's cycle
    const seen: string[] = [];
    for (let k = 0; k < 5; k++) {
      seen.push(await js<string>(page, `document.querySelector('${CARD} .ns-pd-due').textContent`));
      if (k < 4) {
        const before = seen[seen.length - 1];
        await js(page, `document.querySelector('${CARD} .ns-pd-due').click()`);
        await expect.poll(() => js<string>(page, `document.querySelector('${CARD} .ns-pd-due').textContent`)).not.toBe(before);
      }
    }
    expect(seen).toEqual(['No date', 'Today 17:00', 'Tomorrow', 'Friday', 'No date']);
    expect(await js<string | null>(page, 'PAD.items[0].due')).toBe(null);
    // the tick
    await js(page, `document.querySelector('${CARD} .ns-pd-cb').click()`);
    await expect(card.locator('.ns-pd-l li')).toHaveClass(/\bdone\b/);
    await expect(card.locator('.ns-pd-ring b')).toHaveText('1/1');
    await expect(card.locator('.ns-pd-send')).toHaveCount(0);
    await expect(card.locator('.ns-meta')).toHaveText('0 left');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Hebrew and long text stay inside the card', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const he = 'לחדש את מפתחות ה-API לפני שהם פגים '.repeat(20).slice(0, 400);
    expect(he.length).toBe(400);
    await show(page, { add: [he, 'x'.repeat(300)] });
    expect(await js<number>(page, 'PAD.items[0].t.length')).toBe(300);
    await show(page, undefined, true);
    await expect.poll(() => rows(page)).toBe(2);
    const g = await js<{ dir: string; card: DOMRect; tools: DOMRect; rows: DOMRect[] }>(page, `(()=>{const c=document.querySelector('${CARD}'),r=e=>e.getBoundingClientRect().toJSON();
      return{dir:c.querySelector('.ns-pd-l li').getAttribute('dir'),card:r(c),tools:r(c.querySelector('.ns-tools')),rows:[...c.querySelectorAll('.ns-pd-tx')].map(r)};})()`);
    expect(g.dir).toBe('auto');
    expect(g.tools.left).toBeGreaterThanOrEqual(g.card.left - 0.5);
    expect(g.tools.right).toBeLessThanOrEqual(g.card.right + 0.5);
    for (const r of g.rows) expect(r.right).toBeLessThanOrEqual(g.card.right + 0.5);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- Send to Claude ---- */
const ESC = '\x1b';
const screen = (s: string) => `${ESC}[?2004h${ESC}[2J${ESC}[3J${ESC}[H` + lines(s).join('\r\n');
const OWN = "t=>{t.sent=[];t.sess.write=d=>{t.sent.push(d);};const w=t.term.write.bind(t.term);t.rawWrite=w;t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};return t;}";
const wrote = (page: Page, i: number) => js<string[]>(page, `__pdT[${i}].sent.filter(d=>d!=='\\x0c')`);
const put = (page: Page, i: number, s: string) =>
  page.evaluate(([n, x]) => new Promise<void>((ok) => (globalThis as any).eval(`__pdT[${n}]`).rawWrite(x, ok)), [i, s] as [number, string]);
const read = (page: Page, i: number) => js<string>(page, `(()=>{const t=__pdT[${i}];ckApply(t,AGP.screen(ckLines(t)));return t.ag.st;})()`);
async function noClaude(page: Page) {
  await js(page, "tiles.filter(t=>t.kind==='agent').forEach(t=>closeTile(t));true");
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(0);
}
/* a Claude window in the sidebar folder, idle at its input box; in the app the start command Helm types first is
   waited for and forgotten */
async function newClaude(page: Page): Promise<number> {
  const i = await js<number>(page, `(globalThis.__pdT||=[]).push((${OWN})(openAgent(rootPath,{cmd:CK.agentCmd(),w:900,h:420})))-1`);
  if (await js<boolean>(page, 'IN_TAURI')) {
    await expect.poll(() => js<boolean>(page, `__pdT[${i}].sent.some(d=>d.endsWith('\\r')&&!d.startsWith('\\x1b'))`), { timeout: 20_000 }).toBe(true);
    await js(page, `__pdT[${i}].sent=[];true`);
  }
  await put(page, i, screen(realIdle));
  await expect.poll(() => js<boolean>(page, `AGP.screen(ckLines(__pdT[${i}])).box`)).toBe(true);
  return i;
}
const line = (page: Page) => js<string>(page, `document.querySelector('${CARD} .ns-pd-cl')?.textContent??''`);

bodies.push(['Send to Claude pastes without Enter and follows the window', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const c = await newClaude(page);
    const name = await js<string>(page, `ckName(__pdT[${c}])`);
    await show(page, { add: ['Fix the flaky expiry test'] }, true);
    await expect.poll(() => rows(page)).toBe(1);
    await js(page, `document.querySelector('${CARD} .ns-pd-send').click()`);
    await expect.poll(() => js<string[]>(page, "[...document.querySelectorAll('.menu .mi .nm')].map(e=>e.textContent)"))
      .toEqual([name, 'New Claude window in ' + (await js<string>(page, 'baseName(rootPath)'))]);
    await page.locator('.menu .mi').first().dispatchEvent('click');
    await expect.poll(() => wrote(page, c)).toEqual([`${ESC}[200~Fix the flaky expiry test${ESC}[201~`]);
    await expect.poll(() => toastText(page)).toBe(`Pasted into Claude in ${name}. Not sent: press Enter there.`);
    // never Enter: nothing more comes
    await page.waitForTimeout(500);
    expect(await wrote(page, c)).toEqual([`${ESC}[200~Fix the flaky expiry test${ESC}[201~`]);
    await expect.poll(() => line(page)).toBe(`In Claude's input in ${name}`);
    await expect(page.locator(`${CARD} .ns-pd-sum small`)).toHaveText('1 with Claude');
    // filling, minimizing and arranging the window, and what a bar drag or a resize does first (its springs stopped),
    // keep the line: they run the window's stop list, never its close
    await js(page, `(()=>{const t=__pdT[${c}];t.el.querySelector('.l-max').click();t.el.querySelector('.l-max').click();
      t.stop.forEach(s=>s());t.stop=[];minimize(t,true);restore(t,true);arrange('grid');return true;})()`);
    await page.waitForTimeout(300);
    expect(await line(page)).toBe(`In Claude's input in ${name}`);
    expect(await js<string>(page, 'PAD.items[0].sent?.st')).toBe('input');
    // the user sends it there and Claude works: the row follows, Send hides
    await js(page, `__pdT[${c}].ckPrompts=(__pdT[${c}].ckPrompts||0)+1;true`);
    await put(page, c, screen(working));
    expect(await read(page, c)).toBe('working');
    await expect.poll(() => line(page)).toBe(`Claude in ${name}, working`);
    await expect(page.locator(`${CARD} .ns-pd-send`)).toHaveCount(0);
    // done: "check it"
    await put(page, c, screen(realIdle));
    expect(await read(page, c)).toBe('done');
    await expect.poll(() => line(page)).toBe('Claude finished, check it');
    // the log never has the to-do
    expect(await js<boolean>(page, "log.text().includes('flaky expiry')")).toBe(false);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Send to Claude refuses when Claude asks or the window closed', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const c = await newClaude(page);
    await show(page, { add: ['Bump the version'] }, true);
    await put(page, c, screen(permission));
    await js(page, `padSendTo(PAD.items[0],__pdT[${c}]);true`);
    await expect.poll(() => toastText(page)).toContain('is asking you something');
    expect(await toastText(page)).toContain('Nothing was typed');
    await page.waitForTimeout(500);
    expect(await wrote(page, c)).toEqual([]);
    expect(await js<unknown>(page, 'PAD.items[0].sent')).toBe(null);
    // working: Send waits; a prompt the user sends there meanwhile calls it off, nothing typed
    await put(page, c, screen(working));
    expect(await read(page, c)).toBe('working');
    await js(page, `globalThis.__pdR=padSendTo(PAD.items[0],__pdT[${c}]);true`);
    await expect.poll(() => toastText(page)).toContain('Waiting for Claude');
    await js(page, `__pdT[${c}].ckPrompts=(__pdT[${c}].ckPrompts||0)+1;true`);
    await expect.poll(() => toastText(page)).toContain('a prompt yourself');
    expect(await wrote(page, c)).toEqual([]);
    // idle again: it goes in; then the window closes and the row drops its Claude line
    await put(page, c, screen(realIdle));
    await read(page, c);
    expect((await js<Answer>(page, `padSendTo(PAD.items[0],__pdT[${c}])`)).ok).toBe(true);
    await expect.poll(() => line(page)).not.toBe('');
    // a minimize and restore first: the line stays; then the close drops it
    await js(page, `minimize(__pdT[${c}],true);restore(__pdT[${c}],true);true`);
    await page.waitForTimeout(300);
    expect(await line(page)).not.toBe('');
    await js(page, `closeTile(__pdT[${c}]);true`);
    await expect.poll(() => line(page)).toBe('');
    expect(await js<unknown>(page, 'PAD.items[0].sent')).toBe(null);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a broken saved pad starts empty', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    for (const bad of ['[]', '42', '"pad"', '{"items":"x"}', '{"items":[{"id":1,"t":"x"}]}']) {
      await js(page, `localStorage.setItem(PAD_KEY,${JSON.stringify(bad)});PAD={items:[{id:'z',t:'old',done:false}]};padLoad();true`);
      expect(await js<number>(page, 'PAD.items.length'), bad).toBe(0);
    }
    expect(await js<boolean>(page, "log.text().includes('reset store')")).toBe(true);
    // a good to-do beside a broken one stays; the bad one goes; where it was sent is not kept across a start
    await js(page, `localStorage.setItem(PAD_KEY,JSON.stringify({items:[{id:'p3',t:'keep',done:true,due:'2026-12-12',nova:true,at:1,sent:{wid:'w1',p0:0,st:'input'}},{id:'p4',t:5,done:false}],file:null,seq:3}));padLoad();true`);
    expect(await js<any>(page, 'PAD')).toMatchObject({ items: [{ id: 'p3', t: 'keep', done: true, due: '2026-12-12', nova: true, sent: null }], file: null });
    // the next id is new
    await show(page, { add: ['new'] });
    expect(await js<string>(page, 'PAD.items[1].id')).toBe('p4');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova's pad (app)", { tag: ['@app', '@novasurface', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe("Nova's pad (demo)", { tag: ['@demo', '@novasurface', '@cockpit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
