import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, smallWindows, test } from '../fixtures';
import { sideCards, sideOpen } from '../fixtures/deck';

/**
 * One quiet scrollbar look everywhere (mockups/round8-media-scroll.html, variant 1 "Quiet", with variant 3's
 * minimap made slimmer): native bars are hidden; an area's overlay bar shows only while it scrolls or the pointer
 * is at its edge, widens there, and fades when idle. Long content gets a 38 px minimap (at the default 16 px size)
 * that scrolls on a click or a drag. The wheel goes to the window under the pointer; the board and the page never
 * scroll from it.
 */

const g = (page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr);
const LONG = Array.from({ length: 600 }, (_, i) => (i === 3 ? '// ' + 'wide '.repeat(120) : i % 7 === 0 ? `// part ${i}` : `  const v${i} = compute(${i}, "${'x'.repeat(i % 40)}");`)).join('\n');
const SHORT = 'export const one = 1;\nexport const two = 2;\n';

type Files = { long: string; long2: string; short: string; many: string };

/** the files: in the app's sandbox, or in the demo's sample file system */
async function setup(page: Page, sandbox?: string): Promise<Files> {
  await smallWindows(page);
  if (sandbox) {
    const dir = path.join(sandbox, 'notes', 'scroll');
    const many = path.join(sandbox, 'many');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(many, { recursive: true });
    for (let i = 0; i < 80; i++) fs.writeFileSync(path.join(many, `f${String(i).padStart(2, '0')}.txt`), 'x');
    const f = { long: path.join(dir, 'long.ts'), long2: path.join(dir, 'long2.ts'), short: path.join(dir, 'short.ts'), many };
    fs.writeFileSync(f.long, LONG);
    fs.writeFileSync(f.long2, LONG);
    fs.writeFileSync(f.short, SHORT);
    await expect.poll(() => g(page, 'REAL'), { timeout: 30_000 }).toBe(true);
    await g(page, 'reloadDir(rootPath)');
    return f;
  }
  return page.evaluate(
    ({ LONG, SHORT }) => {
      const g = globalThis as any;
      const FILES = g.eval('FILES'), ORIG = g.eval('ORIG'), NP = g.eval('NP'), dfull = g.eval('dfull');
      const put = (rel: string, t: string) => { FILES[NP + rel] = ORIG[NP + rel] = t; return dfull(NP + rel); };
      for (let i = 0; i < 80; i++) put(`many/f${String(i).padStart(2, '0')}.txt`, 'x');
      const f = { long: put('scroll/long.ts', LONG), long2: put('scroll/long2.ts', LONG), short: put('scroll/short.ts', SHORT), many: dfull(NP + 'many') };
      g.eval('reloadDir')(g.eval('DEMO_ROOT'));
      return f;
    },
    { LONG, SHORT },
  );
}

/** the overlay bar of an element (found by a selector): its classes, opacity and thumb sizes */
const bar = (page: Page, sel: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const b = el && (globalThis as any).eval('QSB').bars.get(el);
    if (!b) return null;
    const tv = b.tv.getBoundingClientRect(), th = b.th.getBoundingClientRect();
    return { cls: b.el.className as string, op: Number(getComputedStyle(b.el).opacity), vw: Math.round(tv.width), vh: Math.round(th.height), tvTop: tv.top, tvH: tv.height };
  }, sel);

async function checkQuiet(page: Page, f: Files) {
  // the folder with 80 files in the Fleet Deck's drawer: the sidebar list scrolls
  await sideOpen(page, f.many);
  await expect(page.locator('#tree .row', { hasText: 'f79.txt' })).toHaveCount(1);
  const tree = page.locator('#tree');
  await expect.poll(() => tree.evaluate((t) => t.scrollHeight > t.clientHeight + 50)).toBe(true);
  // at rest: nothing shows (no bar yet, or an invisible one), and no native bar takes room
  await expect.poll(async () => (await bar(page, '#tree'))?.op ?? 0, { timeout: 5_000 }).toBe(0);
  expect(await tree.evaluate((t) => t.offsetWidth - t.clientWidth)).toBe(0);
  // the wheel scrolls it and shows the bar
  const r = (await tree.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => tree.evaluate((t) => t.scrollTop)).toBeGreaterThan(100);
  await expect.poll(async () => (await bar(page, '#tree'))?.cls).toMatch(/\bon\b/);
  await expect.poll(async () => (await bar(page, '#tree'))?.op).toBe(1);
  expect((await bar(page, '#tree'))!.cls).toMatch(/\byv\b/);
  expect((await bar(page, '#tree'))!.vw).toBe(5);
  // idle: it fades out
  await page.mouse.move(r.x + r.width / 2, r.y + 20);
  await expect.poll(async () => (await bar(page, '#tree'))!.op, { timeout: 4000 }).toBe(0);
  expect((await bar(page, '#tree'))!.cls).not.toMatch(/\bon\b/);
  // the pointer at the right edge: shown and wider
  await page.mouse.move(r.x + r.width - 4, r.y + r.height / 2);
  await expect.poll(async () => (await bar(page, '#tree'))?.cls).toMatch(/\bnv\b/);
  await expect.poll(async () => (await bar(page, '#tree'))!.op).toBe(1);
  await expect.poll(async () => (await bar(page, '#tree'))!.vw).toBe(9);
  // drag the thumb down: the list follows
  const b = (await bar(page, '#tree'))!;
  const st0 = await tree.evaluate((t) => t.scrollTop);
  await page.mouse.move(r.x + r.width - 6, b.tvTop + b.tvH / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width - 6, b.tvTop + b.tvH / 2 + 60, { steps: 6 });
  expect((await bar(page, '#tree'))!.cls).toMatch(/\bdv\b/);
  await page.mouse.up();
  await expect.poll(() => tree.evaluate((t) => t.scrollTop)).toBeGreaterThan(st0 + 60);
  // away from the edge: back to thin, then gone
  await page.mouse.move(r.x + 40, r.y + 40);
  await expect.poll(async () => (await bar(page, '#tree'))!.cls).not.toMatch(/\bnv\b/);
  await expect.poll(async () => (await bar(page, '#tree'))!.op, { timeout: 4000 }).toBe(0);
  await sideCards(page);
}

async function checkMinimap(page: Page, f: Files) {
  await g(page, `openFileTile(${JSON.stringify(f.long)},{x:20,y:20})`);
  const tile = page.locator('section.tile.k-file', { has: page.locator('textarea') }).last();
  const ta = tile.locator('textarea');
  await expect(ta).toHaveValue(/part 595/);
  const mm = page.locator('.mm:not([hidden])');
  await expect(mm).toHaveCount(1);
  // the chosen width: 31px x the size factor, 38 px at the default 16 px
  expect(Math.round((await mm.boundingBox())!.width)).toBe(38);
  await expect(tile.locator('.ed-main')).toHaveClass(/has-mm/);
  // it stands beside the text (not over it) and is the vertical bar there: no overlay thumb for the editor
  const mr = (await mm.boundingBox())!, er = (await tile.locator('.ed-main').boundingBox())!;
  expect(Math.abs(mr.x - (er.x + er.width))).toBeLessThan(1.5);
  await page.mouse.move(er.x + 100, er.y + 100);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => ta.evaluate((t) => t.scrollTop)).toBeGreaterThan(100);
  await expect.poll(async () => (await bar(page, 'section.tile.k-file:last-of-type textarea'))?.cls ?? '').not.toMatch(/\byv\b/);
  // a click low in the minimap jumps there
  const before = await ta.evaluate((t) => t.scrollTop);
  await page.mouse.click(mr.x + mr.width / 2, mr.y + mr.height * 0.8);
  await expect.poll(() => ta.evaluate((t) => t.scrollTop), { timeout: 5000 }).toBeGreaterThan(before + 2000);
  // dragging its window scrolls with the pointer
  const w = (await page.locator('.mm:not([hidden]) .mm-w').boundingBox())!;
  const at = await ta.evaluate((t) => t.scrollTop);
  await page.mouse.move(w.x + w.width / 2, w.y + w.height / 2);
  await page.mouse.down();
  await page.mouse.move(w.x + w.width / 2, w.y + w.height / 2 - 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => ta.evaluate((t) => t.scrollTop)).toBeLessThan(at - 400);
  // wide content, wrapped (word wrap is on by default): it stays inside the window, so there is nothing to scroll sideways
  await ta.evaluate((t) => (t.scrollTop = 0));
  expect(await g(page, 'WRAP.on')).toBe(true);
  expect(await ta.evaluate((t) => t.scrollWidth - t.clientWidth)).toBe(0);
  expect((await bar(page, 'section.tile.k-file:last-of-type textarea'))?.cls ?? '').not.toMatch(/\bxv\b/);
  // word wrap off: the text is as wide as its longest line, and the horizontal overlay bar shows while it scrolls
  await g(page, 'void setWrap(false)');
  await expect.poll(() => ta.evaluate((t) => t.scrollWidth - t.clientWidth)).toBeGreaterThan(100);
  await ta.evaluate((t) => (t.scrollTop = 0));
  await page.mouse.move(er.x + 100, er.y + 60);
  await page.mouse.wheel(400, 0);
  await expect.poll(() => ta.evaluate((t) => t.scrollLeft)).toBeGreaterThan(100);
  await expect.poll(async () => (await bar(page, 'section.tile.k-file:last-of-type textarea'))?.cls ?? '').toMatch(/\bxv\b.*\bon\b|\bon\b.*\bxv\b/);
  await g(page, 'void setWrap(true)');
  await expect.poll(() => ta.evaluate((t) => t.scrollWidth - t.clientWidth)).toBe(0);
  // a short file has no minimap
  await g(page, `openFileTile(${JSON.stringify(f.short)},{x:600,y:300})`);
  await expect(page.locator('section.tile.k-file', { has: page.locator('textarea') })).toHaveCount(2);
  await page.waitForTimeout(400);
  await expect(page.locator('.mm:not([hidden])')).toHaveCount(1);
  await g(page, `tiles.filter(t=>t.kind==='file').forEach(t=>closeTile(t))`);
  await expect(page.locator('section.tile.k-file')).toHaveCount(0);
  await expect(page.locator('.mm')).toHaveCount(0);
}

async function checkWheelTarget(page: Page, f: Files) {
  await g(page, `openFileTile(${JSON.stringify(f.long)},{x:20,y:20})`);
  await g(page, `openFileTile(${JSON.stringify(f.long2)},{x:560,y:20})`);
  const a = page.locator('section.tile.k-file', { hasText: 'long.ts' }).first().locator('textarea');
  const b = page.locator('section.tile.k-file', { hasText: 'long2.ts' }).locator('textarea');
  await expect(a).toHaveValue(/part 595/);
  await expect(b).toHaveValue(/part 595/);
  const top = () => Promise.all([a.evaluate((t) => t.scrollTop), b.evaluate((t) => t.scrollTop), g(page, 'board.scrollTop'), g(page, 'document.scrollingElement.scrollTop')]);
  const ra = (await a.boundingBox())!, rb = (await b.boundingBox())!;
  await page.mouse.move(ra.x + 80, ra.y + 80);
  await page.mouse.wheel(0, 500);
  await expect.poll(async () => (await top())[0]).toBeGreaterThan(200);
  expect((await top()).slice(1)).toEqual([0, 0, 0]);
  await page.mouse.move(rb.x + 80, rb.y + 80);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await top())[1]).toBeGreaterThan(100);
  const [a1] = await top();
  // at the end of a window, more wheel stays there: nothing else scrolls
  await b.evaluate((t) => (t.scrollTop = t.scrollHeight));
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(300);
  const [a2, , board, doc] = await top();
  expect([a2, board, doc]).toEqual([a1, 0, 0]);
  expect(await g(page, 'getComputedStyle(document.body).overflow')).toBe('clip');
  await g(page, `tiles.filter(t=>t.kind==='file').forEach(t=>closeTile(t))`);
  await expect(page.locator('section.tile.k-file')).toHaveCount(0);
}

/* the wheel past an end pulls the content a bounded way and it springs back; never under reduced motion */
async function checkRubber(page: Page, f: Files) {
  await g(page, `openFileTile(${JSON.stringify(f.long)},{x:20,y:20})`);
  const tile = page.locator('section.tile.k-file', { has: page.locator('textarea') }).last();
  const ta = tile.locator('textarea'), ed = tile.locator('.ed');
  await expect(ta).toHaveValue(/part 595/);
  const r = (await ta.boundingBox())!;
  await page.mouse.move(r.x + 120, r.y + 120);
  await page.mouse.move(r.x + 130, r.y + 130);
  await page.waitForTimeout(100);
  const shift = () => ed.evaluate((e) => { const m = /translate3d\(0px, (-?[\d.]+)px/.exec(e.style.transform); return m ? Number(m[1]) : 0; });
  const cap = (await ta.evaluate((t) => t.clientHeight)) * 0.09;
  // at the top: pulled down, never past 9% of the area however long the wheel (or a trackpad's inertia) goes
  await page.mouse.wheel(0, -300);
  await expect.poll(shift).toBeGreaterThan(5);
  for (let k = 0; k < 12; k++) await page.mouse.wheel(0, -120);
  const top = await shift();
  expect(top).toBeGreaterThan(cap * 0.6);
  expect(top).toBeLessThanOrEqual(cap + 0.5);
  expect(await ta.evaluate((t) => t.scrollTop)).toBe(0);
  // the other way unwinds it with the spring (still part way on the next frame), and the text does not scroll too
  await page.mouse.wheel(0, 120);
  const mid = await shift();
  expect(mid).toBeGreaterThan(0);
  expect(await ta.evaluate((t) => t.scrollTop)).toBe(0);
  await expect.poll(shift, { timeout: 3000 }).toBe(0);
  await expect.poll(() => ed.evaluate((e) => e.style.transform)).toBe('');
  // pulled again, then let go: it springs back
  await page.mouse.wheel(0, -200);
  await expect.poll(shift).toBeGreaterThan(5);
  await expect.poll(shift, { timeout: 3000 }).toBe(0);
  // at the bottom: pulled up
  await ta.evaluate((t) => (t.scrollTop = t.scrollHeight));
  await page.waitForTimeout(100);
  await page.mouse.wheel(0, 300);
  await expect.poll(shift).toBeLessThan(-10);
  await expect.poll(shift, { timeout: 3000 }).toBe(0);
  // in the middle the wheel just scrolls
  await ta.evaluate((t) => (t.scrollTop = 2000));
  await page.mouse.wheel(0, 200);
  await expect.poll(() => ta.evaluate((t) => t.scrollTop)).toBeGreaterThan(2100);
  expect(await shift()).toBe(0);
  // reduced motion: no pull at all
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ta.evaluate((t) => (t.scrollTop = 0));
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(250);
  expect(await ed.evaluate((e) => e.style.transform)).toBe('');
  await page.emulateMedia({ reducedMotion: null });
  await g(page, `tiles.filter(t=>t.kind==='file').forEach(t=>closeTile(t))`);
  await expect(page.locator('section.tile.k-file')).toHaveCount(0);
}

/* nested scroll areas: an inner list at its end hands the wheel on to the area around it (no pull) while that one
   can still move; only when nothing around can go further does the inner one pull. The cockpit's file list in its
   body, and a job log in the machine dropdown, rebuilt here with their own classes. */
async function checkNested(page: Page) {
  await page.evaluate(() => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => 'line ' + i).join('\n');
    const box = document.createElement('div');
    box.id = 'nest-test';
    box.style.cssText = 'position:absolute;left:300px;top:60px;width:300px;height:260px;display:flex;flex-direction:column;z-index:99999;background:#222';
    box.innerHTML = `<div class="ck-body" style="height:260px"><div style="height:200px">top</div><div class="ck-files"><pre style="margin:0">${lines(40)}</pre></div><div style="height:600px">bottom</div></div>`;
    document.getElementById('board')!.appendChild(box);
    const md = document.createElement('div');
    md.className = 'mdrop';
    md.id = 'nest-test-2';
    md.style.cssText = 'left:660px;top:60px;width:300px;height:260px;max-height:260px;display:block;opacity:1;visibility:visible;transform:none;pointer-events:auto';
    md.innerHTML = `<div class="mx"><div style="height:200px">top</div><pre class="jlog">${lines(60)}</pre><div style="height:600px">bottom</div></div>`;
    document.body.appendChild(md);
  });
  for (const [outerSel, innerSel] of [['#nest-test .ck-body', '#nest-test .ck-files'], ['#nest-test-2', '#nest-test-2 .jlog']]) {
    const outer = page.locator(outerSel), inner = page.locator(innerSel);
    await outer.evaluate((e) => (e.scrollTop = 120));
    await inner.evaluate((e) => (e.scrollTop = 0));
    const r = (await inner.boundingBox())!;
    await page.mouse.move(r.x + 40, r.y + 30);
    await page.mouse.move(r.x + 50, r.y + 35);
    await page.waitForTimeout(100);
    // the inner list is at its top, the area around it is not: the wheel scrolls the outer one, nothing pulls
    await page.mouse.wheel(0, -60);
    await expect.poll(() => outer.evaluate((e) => e.scrollTop)).toBeLessThan(120);
    expect(await inner.evaluate((e) => (e as HTMLElement).style.transform)).toBe('');
    // both at the top: now the inner one pulls
    await outer.evaluate((e) => (e.scrollTop = 0));
    // a new wheel gesture (Chromium makes the rest of a gesture whose first event scrolled natively uncancelable,
    // and then Helm leaves it alone)
    await page.waitForTimeout(800);
    const r2 = (await inner.boundingBox())!;
    await page.mouse.move(r2.x + 50, r2.y + 30);
    await page.mouse.wheel(0, -200);
    await expect.poll(() => inner.evaluate((e) => (e as HTMLElement).style.transform)).toMatch(/translate3d/);
    await expect.poll(() => inner.evaluate((e) => (e as HTMLElement).style.transform), { timeout: 3000 }).toBe('');
  }
  await page.evaluate(() => { document.getElementById('nest-test')?.remove(); document.getElementById('nest-test-2')?.remove(); });
}

/* a terminal's own bar: shown only when the user scrolls it (wheel, keys) or with the pointer at its right edge;
   never for output scrolling by, never just for hovering it */
async function checkTerminalBar(page: Page) {
  if (!(await g(page, `tiles.some(t=>t.kind==='term')`))) await g(page, `createTerm({cwd:rootPath,x:40,y:40,w:520,h:320})`);
  const i = await g(page, `tiles.findIndex(t=>t.kind==='term')`);
  const host = page.locator('section.tile').nth(await g(page, `[...document.querySelectorAll('section.tile')].indexOf(tiles[${i}].el)`)).locator('.term');
  await g(page, `(t=>{bringToFront(t);t.el.style.zIndex=9999})(tiles[${i}])`);
  const bar = host.locator('.scrollbar.vertical');
  const op = () => bar.evaluate((e) => Number(getComputedStyle(e).opacity));
  await page.mouse.move(2, 2);
  await g(page, `(t=>{for(let k=0;k<80;k++)t.term.write('history '+k+'\\r\\n')})(tiles[${i}])`);
  // output scrolling by: nothing shows
  await page.waitForTimeout(300);
  await expect(host).not.toHaveClass(/qs-on/);
  expect(await op()).toBe(0);
  // the user's wheel over it: shown
  const r = (await host.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.wheel(0, -120);
  await expect(host).toHaveClass(/qs-on/);
  await expect.poll(op).toBe(1);
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await expect.poll(op, { timeout: 4000 }).toBe(0);
  await page.mouse.move(r.x + r.width / 2 + 10, r.y + r.height / 2 + 5);
  await page.waitForTimeout(600);
  expect(await op()).toBe(0);
  await expect(host).not.toHaveClass(/qs-nv/);
  // at its right edge: shown
  await page.mouse.move(r.x + r.width - 5, r.y + r.height / 2);
  await expect(host).toHaveClass(/qs-nv/);
  await expect.poll(op).toBe(1);
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await expect(host).not.toHaveClass(/qs-nv/);
  await expect.poll(op, { timeout: 4000 }).toBe(0);  await g(page, `tiles[${i}].el.style.zIndex='1'`);
}

const CHECKS: [string, (p: Page, f: Files) => Promise<void>][] = [
  ['scrollbars are hidden at rest, show while scrolling, widen at the edge, drag, and fade', checkQuiet],
  ['long content gets a slim minimap that scrolls on click and drag; wide content wraps, and with word wrap off gets a horizontal bar', checkMinimap],
  ['the wheel scrolls the window under the pointer, never another window, the board or the page', checkWheelTarget],
  ['past an end the wheel pulls the content and it springs back; reduced motion: no pull', checkRubber],
  ['the terminal bar shows when you scroll it or at its edge, never for output or a hover', (p) => checkTerminalBar(p)],
  ['an inner list at its end hands the wheel to the area around it before it pulls', (p) => checkNested(p)],
];

test.describe.configure({ mode: 'serial' });

test.describe('scrollbars', { tag: ['@app', '@scrollbars'] }, () => {
  let files: Files | undefined;
  for (const [name, check] of CHECKS)
    test(name, async ({ app, sandbox }) => {
      files ??= await setup(app.page, sandbox);
      await check(app.page, files);
      expect(app.consoleErrors).toEqual([]);
    });
});

test.describe('Always show scrollbars', { tag: ['@app', '@scrollbars', '@settings'] }, () => {
  test('the Windows setting is read, and with it the bars are thin native ones that never hide', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => g(page, 'REAL'), { timeout: 30_000 }).toBe(true);
    expect(typeof (await page.evaluate(() => (globalThis as any).eval('desktop').helm.scrollbarsAlways()))).toBe('boolean');
    const f = await setup(page, sandbox);
    await g(page, `(QSB.off=true,document.documentElement.classList.add('bars-always'))`);
    await g(page, `(t=>{bringToFront(t);t.el.style.zIndex='99999'})(openFileTile(${JSON.stringify(f.long)},{x:20,y:20}))`);
    const ta = page.locator('section.tile.k-file textarea').last();
    await expect(ta).toHaveValue(/part 595/);
    // a native bar takes its room again (WebView2 draws it), and no overlay is made
    await expect.poll(() => ta.evaluate((t) => t.offsetWidth - t.clientWidth)).toBeGreaterThan(0);
    const r = (await ta.boundingBox())!;
    await page.mouse.move(r.x + 100, r.y + 100);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => ta.evaluate((t) => t.scrollTop)).toBeGreaterThan(100);
    await page.waitForTimeout(200);
    expect(await g(page, `QSB.bars.has(document.querySelector('section.tile.k-file:last-of-type textarea'))`)).toBe(false);
    await g(page, `(QSB.off=false,document.documentElement.classList.remove('bars-always'),tiles.filter(t=>t.kind==='file').forEach(t=>closeTile(t)))`);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('scrollbars (demo)', { tag: ['@demo', '@scrollbars'] }, () => {
  for (const [name, check] of CHECKS)
    test(name, async ({ preview }) => {
      const files = await setup(preview.page);
      await check(preview.page, files);
      expect(preview.consoleErrors).toEqual([]);
    });
});
