import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { lines, permission, realIdle, working } from '../fixtures/tui-samples';

/**
 * Nova AI's pad (round 66 C; spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Pad"): the kind 'pad'
 * of Nova AI's surface, a checklist card. Nova AI changes it through show {kind:'pad', args} (add, due, item with set,
 * clear_done, or a read whose open lines come back only inside an untrusted block); the user through the card (the
 * add field with Enter, nova.cardadd; the tick; the due button's cycle; Send to Claude, which pastes into a Claude
 * window without Enter and then follows that window's state). Kept in canvas-terminal-nova-pad; a broken value starts
 * empty (Review Focus 4). Keep in a file (the chip menu, padLink) links a Markdown checklist under the sidebar folder:
 * read before every change and written after, its other lines kept byte for byte, a read error changing nothing. Hebrew and long text wrap inside the card (Review Focus 3); Send to Claude refuses while
 * Claude asks and drops the row's Claude line when the window closes (Review Focus 5). The Claude windows are cut off
 * from their program as in terminal-find.spec.ts (the demo's scripted Claude or the app's fake one): the test draws
 * Claude Code's screens and records what Nova writes. Every test runs in the app and the demo.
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

bodies.push(['clear done with nothing ticked says that nothing was removed', async (page) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { add: ['Update docs'] });
    expect((await show(page, { clear_done: true })).said).toBe('Nothing was removed: no to-do is ticked done. 1 left. To delete one, call again with item and set remove.');
    expect(await js<number>(page, 'PAD.items.length')).toBe(1);
    expect((await show(page, { item: '1', set: 'remove' })).said).toBe('Removed.');
    expect(await js<number>(page, 'PAD.items.length')).toBe(0);
  } finally {
    await reset(page);
  }
}]);

bodies.push(['asking what is on the list opens the card, also when only its details were asked for', async (page) => {
  await ready(page);
  try {
    for (const more of [{}, { details: true }]) {
      await reset(page);
      await show(page, { add: ['Update docs'] });
      await expect(page.locator(CARD)).toHaveCount(0);
      const r = await js<Answer & { parameters?: string }>(page, `novaRunTool('show',${JSON.stringify({ kind: 'pad', ...more })})`);
      expect(r.ok).toBe(true);
      expect(!!r.parameters).toBe('details' in more);
      await expect(page.locator(CARD)).toHaveCount(1);
    }
    // details with arguments that do not fit: the schema, and nothing changes
    const bad = await js<Answer & { parameters?: string }>(page, "novaRunTool('show',{kind:'pad',details:true,args:'{\"what\":1}'})");
    expect(bad.parameters).toContain('clear_done');
    expect(await js<number>(page, 'PAD.items.length')).toBe(1);
  } finally {
    await reset(page);
  }
}]);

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
    const input = card.locator('.ns-add:not(.ns-pd-file) input');
    await expect(input).toHaveAttribute('aria-label', 'Add a to-do');
    await expect(input).toHaveAttribute('data-key', 'nova.cardadd');
    await input.focus();
    await typeText(page, 'Order coffee beans');
    await page.keyboard.press('Enter');
    await expect.poll(() => rows(page)).toBe(1);
    // the field keeps the keys for the next one, empty
    expect(await js<boolean>(page, `document.activeElement===document.querySelector('${CARD} .ns-add:not(.ns-pd-file) input')`)).toBe(true);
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
/* a Claude window in the sidebar folder, idle at its input box; in the app the start command Nova types first is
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
    // in Claude's input: no Send, so it is never pasted twice
    await expect(page.locator(`${CARD} .ns-pd-send`)).toHaveCount(0);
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
    // waiting again, the to-do is ticked meanwhile: the wait ends with nothing typed and its Waiting note goes
    await js(page, `globalThis.__pdR=padSendTo(PAD.items[0],__pdT[${c}]);true`);
    await expect.poll(() => toastText(page)).toContain('Waiting for Claude');
    await js(page, 'PAD.items[0].done=true;true');
    expect(await js<Answer>(page, '__pdR')).toEqual({ error: 'gone' });
    expect(await toastText(page)).toBe('');
    expect(await wrote(page, c)).toEqual([]);
    await js(page, 'PAD.items[0].done=false;true');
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
    // the calls themselves: the log's flood guard folds a second "nova surface" line within 2 s (an earlier test's)
    await js(page, "window.__ri=[];window.__li=log.info;log.info=(a,m,d)=>{window.__ri.push({a,m,d});return window.__li(a,m,d);};true");
    const bads = ['[]', '42', '"pad"', '{"items":"x"}', '{"items":[{"id":1,"t":"x"}]}'];
    for (const bad of bads) {
      await js(page, `localStorage.setItem(PAD_KEY,${JSON.stringify(bad)});PAD={items:[{id:'z',t:'old',done:false}]};padLoad();true`);
      expect(await js<number>(page, 'PAD.items.length'), bad).toBe(0);
    }
    expect(await js<number>(page, "window.__ri.filter(e=>e.a==='nova'&&e.m==='surface'&&e.d?.what==='reset store'&&e.d?.kind==='pad').length")).toBe(bads.length);
    await js(page, 'log.info=window.__li;delete window.__li;delete window.__ri;true');
    // a good to-do beside a broken one stays; the bad one goes; where it was sent is not kept across a start
    await js(page, `localStorage.setItem(PAD_KEY,JSON.stringify({items:[{id:'p3',t:'keep',done:true,due:'2026-12-12',nova:true,at:1,sent:{wid:'w1',p0:0,st:'input'}},{id:'p4',t:5,done:false}],file:null,seq:3}));padLoad();true`);
    expect(await js<any>(page, 'PAD')).toMatchObject({ items: [{ id: 'p3', t: 'keep', done: true, due: '2026-12-12', nova: true, sent: null }], file: null });
    // the next id is new
    await show(page, { add: ['new'] });
    expect(await js<string>(page, 'PAD.items[1].id')).toBe('p4');
  } finally {
    await js(page, 'if(window.__li){log.info=window.__li;delete window.__li;delete window.__ri;}true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/** A file under the sidebar folder (made fresh for the test) and what it holds. */
const padPath = (page: Page, name: string) => js<string>(page, `novaJoin(${JSON.stringify(name)})`);
const putFile = (page: Page, p: string, text: string) => js(page, `FS.write(${JSON.stringify(p)},${JSON.stringify(text)}).then(()=>true)`);
const fileText = (page: Page, p: string) => js<string | null>(page, `FS.load(${JSON.stringify(p)}).then(r=>r.text,()=>null)`);
const link = (page: Page, p: string | null) => js<Answer>(page, `padLink(${JSON.stringify(p)})`);
const padMenuItem = (page: Page, nm: string) =>
  page.locator('.menu.on .mi').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });

bodies.push(['a linked file round-trips its other lines byte for byte', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-roundtrip.md');
  try {
    const due = await day(page, 2);
    const text = `# Sprint\r\n\r\nSome notes, kept as they are.\r\n- [ ] Write the tests\r\n  * [X] Ship it (due ${due})\r\n\r\n## Later\r\n- [ ]\r\n- [ ] Clean up\r\n`;
    await putFile(page, p, text);
    expect((await link(page, p)).ok).toBe(true);
    expect(await js<any>(page, 'PAD.items.map(i=>[i.t,i.done,i.due])')).toEqual([['Write the tests', false, null], ['Ship it', true, due], ['Clean up', false, null]]);
    // linking an empty pad, opening the card and a read change nothing in the file
    expect(await fileText(page, p)).toBe(text);
    await show(page, {}, true);
    await expect(page.locator(CARD)).toHaveCount(1);
    await expect.poll(() => js<string>(page, `document.querySelector('${CARD} .ns-meta').textContent`)).toBe('2 left · pad-roundtrip.md');
    expect(await fileText(page, p)).toBe(text);
    // a tick changes its own line only; the rest stays byte for byte, CRLF kept
    expect((await show(page, { item: '1', set: 'done' })).said).toBe('Marked done. 1 left.');
    expect(await fileText(page, p)).toBe(text.replace('- [ ] Write the tests', '- [x] Write the tests'));
    // the parse and format alone: an untouched text comes back as it was, LF or CRLF
    for (const t of [text, text.replace(/\r\n/g, '\n'), '', 'no line break at the end', '- [ ] a\n\n\n- [x] b (due 2026-12-12T09:30)'])
      expect(await js<string>(page, `(()=>{const q=padParse(${JSON.stringify(t)});return padFormat(q.items,q.other);})()`)).toBe(t);
    // the store keeps the file only
    expect(await js<any>(page, 'store.get(PAD_KEY)')).toEqual({ file: p });
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a change writes the checklist line, a read error changes nothing', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-new.md');
  try {
    // a name without an extension gets .md; a missing file is made at once (the only way a file is made)
    expect((await link(page, 'pad-new')).ok).toBe(true);
    expect(await js<string>(page, 'PAD.file')).toBe(p);
    expect(await fileText(page, p)).toBe('');
    const due = await day(page, 1);
    await show(page, { add: ['Buy milk'], due });
    expect(await fileText(page, p)).toBe(`- [ ] Buy milk (due ${due})\n`);
    await show(page, { add: ['Call Dana'] });
    expect(await fileText(page, p)).toBe(`- [ ] Buy milk (due ${due})\n- [ ] Call Dana\n`);
    // a line added outside Nova shows on the next read
    await putFile(page, p, `- [ ] Buy milk (due ${due})\n- [ ] Call Dana\n- [ ] From the editor\n`);
    expect((await show(page)).said).toContain('3 left');
    // the file cannot be read: nothing changes, the card says so
    await show(page, {}, true);
    await expect(page.locator(CARD)).toHaveCount(1);
    await js(page, 'globalThis.__pdLoad=FS.load;FS.load=async()=>{throw new Error("locked")};true');
    const r = await show(page, { add: ['Lost'] });
    // what Gemini hears says "the file" (a name is never outside an untrusted block); the card names it
    expect(r.error).toBe('Could not read the file. Nothing was changed.');
    await expect(page.locator(`${CARD} .ns-pd-err`)).toHaveText('Could not read pad-new.md. Nothing was changed.');
    await js(page, 'FS.load=__pdLoad;true');
    expect(await fileText(page, p)).toBe(`- [ ] Buy milk (due ${due})\n- [ ] Call Dana\n- [ ] From the editor\n`);
    // read again: the error goes
    await show(page, { item: '3', set: 'done' });
    await expect(page.locator(`${CARD} .ns-pd-err`)).toBeHidden();
    expect(await fileText(page, p)).toBe(`- [ ] Buy milk (due ${due})\n- [ ] Call Dana\n- [x] From the editor\n`);
    // the log has counts only, never the file's name or a to-do
    const lg = await js<string>(page, 'log.text()');
    expect(lg.includes('pad-new')).toBe(false);
    expect(lg.includes('Buy milk')).toBe(false);
  } finally {
    await js(page, 'if(globalThis.__pdLoad){FS.load=__pdLoad;delete globalThis.__pdLoad;}true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a write that fails tells Gemini a fixed line and the card names the file', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-wfail.md');
  try {
    await putFile(page, p, '- [ ] one\n');
    expect((await link(page, p)).ok).toBe(true);
    await show(page, {}, true);
    await expect(page.locator(CARD)).toHaveCount(1);
    await js(page, 'globalThis.__pdWrite=FS.write;FS.write=async()=>{throw new Error("locked")};true');
    const r = await show(page, { add: ['Lost'] });
    // what Gemini hears is fixed (no file name); the card names the file
    expect(r.error).toBe('Could not write the file. Nothing was changed.');
    expect(await js<string>(page, 'PAD_CANT_WRITE')).toBe('Could not write the file. Nothing was changed.');
    await expect(page.locator(`${CARD} .ns-pd-err`)).toHaveText('Could not write pad-wfail.md.');
    await js(page, 'FS.write=__pdWrite;true');
    expect(await fileText(page, p)).toBe('- [ ] one\n');
    expect(await js<boolean>(page, "log.text().includes('pad-wfail')")).toBe(false);
  } finally {
    await js(page, 'if(globalThis.__pdWrite){FS.write=__pdWrite;delete globalThis.__pdWrite;}true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Keep in Nova unlinks and keeps the items', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-keep.md');
  try {
    await putFile(page, p, '# Mine\n- [ ] From the file\n');
    await show(page, { add: ['From Nova'] }, true);
    // the chip menu's Keep in a file... turns the card's foot into the file name field; Esc goes back
    await page.locator('.ns-chip[data-kind=pad]').click({ button: 'right' });
    await padMenuItem(page, 'Keep in a file...').click();
    const field = page.locator(`${CARD} input[aria-label="File for the to-dos"]`);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('placeholder', 'TODO.md');
    await expect(page.locator(`${CARD} input[aria-label="Add a to-do"]`)).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(field).toBeHidden();
    await expect(page.locator(CARD)).toHaveCount(1);
    // again, and Enter links: the file's lines stay, Nova's to-do goes in after them
    await page.locator('.ns-chip[data-kind=pad]').click({ button: 'right' });
    await padMenuItem(page, 'Keep in a file...').click();
    await expect(field).toBeFocused();
    await typeText(page, 'pad-keep.md');
    await page.keyboard.press('Enter');
    await expect.poll(() => js<string | null>(page, 'PAD.file')).toBe(p);
    await expect(field).toBeHidden();
    expect(await fileText(page, p)).toBe('# Mine\n- [ ] From the file\n- [ ] From Nova\n');
    await expect.poll(() => js<string>(page, `document.querySelector('${CARD} .ns-meta').textContent`)).toBe('2 left · pad-keep.md');
    // Keep in Nova: unlinked, the to-dos stay in Nova's store, the file stays as it was
    await page.locator('.ns-chip[data-kind=pad]').click({ button: 'right' });
    await expect(padMenuItem(page, 'Keep in a file...')).toHaveCount(0);
    await padMenuItem(page, 'Keep in Nova').click();
    await expect.poll(() => js<string | null>(page, 'PAD.file')).toBe(null);
    expect(await js<string[]>(page, 'store.get(PAD_KEY).items.map(i=>i.t)')).toEqual(['From the file', 'From Nova']);
    expect(await js<boolean>(page, "store.get(PAD_KEY).items.every(i=>!('f' in i))")).toBe(true);
    await expect.poll(() => js<string>(page, `document.querySelector('${CARD} .ns-meta').textContent`)).toBe('2 left');
    await show(page, { add: ['Only in Nova'] });
    expect(await fileText(page, p)).toBe('# Mine\n- [ ] From the file\n- [ ] From Nova\n');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a path outside the sidebar folder is refused', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { add: ['stay'] });
    const out = await js<string>(page, 'FS.parent(spRoot())+FS.sep+"outside.md"');
    const cases = ['../outside.md', 'notes/../../outside.md', '..\\outside.md'];
    // in the app an absolute path above the sidebar folder too (the demo reads such a name from its folder)
    if (await js<boolean>(page, 'IN_TAURI')) cases.push(out);
    for (const c of cases) expect((await link(page, c)).error, c).toBe('The file must be inside the sidebar folder.');
    expect(await js<string | null>(page, 'PAD.file')).toBe(null);
    expect(await js<string[]>(page, 'PAD.items.map(i=>i.t)')).toEqual(['stay']);
    expect(await fileText(page, out)).toBe(null);
    // the card's field says it and stays open
    await show(page, {}, true);
    await js(page, 'padAskFile();true');
    await typeText(page, '../outside');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${CARD} .ns-pd-err`)).toHaveText('The file must be inside the sidebar folder.');
    await expect(page.locator(`${CARD} input[aria-label="File for the to-dos"]`)).toBeVisible();
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a removed to-do leaves the others in their own sections', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-sections.md');
  try {
    await putFile(page, p, '# A\n- [ ] a1\n- [ ] a2\n# B\n- [ ] b1\n# C\nend\n');
    expect((await link(page, p)).ok).toBe(true);
    // a1 goes: b1 stays under B, not one place up under A
    expect((await show(page, { item: 'a1', set: 'remove' })).said).toBe('Removed.');
    expect(await fileText(page, p)).toBe('# A\n- [ ] a2\n# B\n- [ ] b1\n# C\nend\n');
    // clear_done: the done one's line goes, the rest stay where they are; a new one goes after the file's last to-do
    await show(page, { item: 'a2', set: 'done' });
    expect((await show(page, { clear_done: true })).said).toBe('Cleared 1 done.');
    expect(await fileText(page, p)).toBe('# A\n# B\n- [ ] b1\n# C\nend\n');
    await show(page, { add: ['new one'] });
    expect(await fileText(page, p)).toBe('# A\n# B\n- [ ] b1\n- [ ] new one\n# C\nend\n');
    // the same, pure
    expect(await js<string>(page, `(()=>{const q=padParse('# A\\n- [ ] a1\\n# B\\n- [ ] b1\\n');q.items.splice(0,1);return padFormat(q.items,q.other);})()`))
      .toBe('# A\n# B\n- [ ] b1\n');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a tick on a long line keeps its whole text', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-long.md');
  try {
    const long = 'Long '.repeat(70).trim(); // 349 characters, over the card's 300
    await putFile(page, p, `- [ ] ${long}\n- [ ] tab\tand  two spaces\n`);
    expect((await link(page, p)).ok).toBe(true);
    // the card shows the cut text; the file keeps the whole line
    expect(await js<number>(page, 'PAD.items[0].t.length')).toBe(300);
    await show(page, { item: '1', set: 'done' });
    const due = await day(page, 1);
    await show(page, { item: '2', set: 'due', due });
    expect(await fileText(page, p)).toBe(`- [x] ${long}\n- [ ] tab\tand  two spaces (due ${due})\n`);
    // the same, pure
    expect(await js<string>(page, `(()=>{const l='x'.repeat(350),q=padParse('- [ ] '+l+'\\n');q.items[0].done=true;return padFormat(q.items,q.other)==='- [x] '+l+'\\n';})()`)).toBe(true);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a link that would pass 200 to-dos is refused and changes nothing', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-full.md');
  try {
    // the file: 179 open to-dos and "shared" done; Nova: "shared" open and 50 more, so 30 would not fit
    const text = Array.from({ length: 179 }, (_, k) => `- [ ] f${k + 1}`).join('\n') + '\n- [x] shared\n';
    await putFile(page, p, text);
    await show(page, { add: ['shared'] });
    await show(page, { add: Array.from({ length: 50 }, (_, k) => `h${k + 1}`) });
    const before = await js<any>(page, 'PAD.items.map(i=>({id:i.id,t:i.t,done:i.done,nova:i.nova}))');
    const r = await link(page, p);
    expect(r.error).toBe("The list holds at most 200 to-dos: 30 of Nova's to-dos would not fit in pad-full.md. Nothing was changed.");
    expect(await js<string | null>(page, 'PAD.file')).toBe(null);
    expect(await js<any>(page, 'PAD.items.map(i=>({id:i.id,t:i.t,done:i.done,nova:i.nova}))')).toEqual(before);
    expect(await js<boolean>(page, "PAD.items.every(i=>!('f' in i))")).toBe(true);
    expect(await js<number>(page, 'store.get(PAD_KEY).items.length')).toBe(51);
    expect(await fileText(page, p)).toBe(text);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a linked file that is gone refuses every change and is never made again', async (page, errors) => {
  await ready(page);
  await reset(page);
  const p = await padPath(page, 'pad-gone.md');
  try {
    await putFile(page, p, '# Mine\n- [ ] one\n- [ ] two\n');
    expect((await link(page, p)).ok).toBe(true);
    await show(page, {}, true);
    await expect(page.locator(CARD)).toHaveCount(1);
    // the file goes outside Nova
    await js(page, `(async()=>{const p=${JSON.stringify(p)};if(IN_TAURI)await desktop.nova.deletePermanent(p);else delete FILES[drel(p)];return true;})()`);
    expect(await fileText(page, p)).toBe(null);
    // Nova AI's change: refused, the file never made again, the pad as it was; the card names the file, Gemini hears "the file"
    const r = await show(page, { add: ['Lost'] });
    expect(r.error).toBe('The file is gone. Keep in Nova, then keep it in a file again.');
    await expect(page.locator(`${CARD} .ns-pd-err`)).toHaveText('pad-gone.md is gone. Keep in Nova, then keep it in a file again.');
    expect(await js<string[]>(page, 'PAD.items.map(i=>i.t)')).toEqual(['one', 'two']);
    expect(await fileText(page, p)).toBe(null);
    // a tick on the card: the same
    await js(page, `document.querySelector('${CARD} .ns-pd-cb').click();true`);
    await page.waitForTimeout(300);
    expect(await js<boolean>(page, 'PAD.items[0].done')).toBe(false);
    expect(await fileText(page, p)).toBe(null);
    // linking it again makes it, with the pad's to-dos
    expect((await link(page, p)).ok).toBe(true);
    expect(await fileText(page, p)).toBe('- [ ] one\n- [ ] two\n');
    await expect(page.locator(`${CARD} .ns-pd-err`)).toBeHidden();
    // the log has the operation only
    expect(await js<boolean>(page, "log.text().includes('pad-gone')")).toBe(false);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the keys stay on a row control when the card repaints', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { add: ['a', 'b', 'c'] }, true);
    await expect.poll(() => rows(page)).toBe(3);
    const focused = () => js<string>(page, "(()=>{const a=document.activeElement;return (a?.closest('li')?.dataset.id??'none')+':'+(a?.dataset?.pd??a?.tagName)})()");
    const id = (k: number) => js<string>(page, `PAD.items[${k}].id`);
    // the due button of row 2, pressed: the row is drawn again and the new due button has the keys
    await js(page, `(()=>{const b=document.querySelector('${CARD} li[data-id="'+PAD.items[1].id+'"] [data-pd=due]');b.focus();b.click();return true;})()`);
    await expect.poll(() => js<string | null>(page, 'PAD.items[1].due')).not.toBe(null);
    await expect.poll(focused).toBe(`${await id(1)}:due`);
    // its tick; then row 2 goes (Nova AI removes it): the keys go to the row now in its place
    await js(page, `document.querySelector('${CARD} li[data-id="'+PAD.items[1].id+'"] [data-pd=tick]').focus();true`);
    expect((await show(page, { item: '2', set: 'remove' })).said).toBe('Removed.');
    await expect.poll(focused).toBe(`${await id(1)}:tick`);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Esc in the Send menu after a repaint goes back to the Send button', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await show(page, { add: ['a', 'b'] }, true);
    await expect.poll(() => rows(page)).toBe(2);
    const id = await js<string>(page, 'PAD.items[1].id');
    const send = `${CARD} li[data-id="${id}"] .ns-pd-send`;
    await js(page, `(()=>{const b=document.querySelector('${send}');b.focus();b.click();return true;})()`);
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js<string>(page, 'menu.dataset.from')).toBe('ns-pad');
    // the card is drawn again while the menu is open: the button the menu came from is gone
    await js(page, `(()=>{const o=document.querySelector('${send}');PAD.items[0].t='a2';padChanged();globalThis.__pdOld=o;return true;})()`);
    await expect.poll(() => js<boolean>(page, '!__pdOld.isConnected')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu.on')).toHaveCount(0);
    // the keys go to the row's new Send button, not to +
    await expect.poll(() => js<string>(page, "(()=>{const a=document.activeElement;return (a?.closest('li')?.dataset.id??'none')+':'+(a?.dataset?.pd??a?.id)})()"))
      .toBe(`${id}:send`);
  } finally {
    await js(page, 'delete globalThis.__pdOld;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova AI's pad (app)", { tag: ['@app', '@novasurface', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe("Nova AI's pad (demo)", { tag: ['@demo', '@novasurface', '@cockpit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
