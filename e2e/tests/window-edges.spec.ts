import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, smallWindows, test } from '../fixtures';

/**
 * Every board window resizes from all four edges and all four corners (thin zones on the frame, mostly
 * outside it), with a "W × H" label next to the pointer while it does; the orange light minimizes a
 * window into its button in the bar and the button brings it back; in the app the machine strip sits
 * at the top right, right next to the window buttons.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];

async function ready(page: Page, w: World) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  // Claude windows run a plain shell in the app
  if (w === 'app') await js(page, 'makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env)');
  // Nova AI's dock can come up by itself (the demo's Claude window asks, and Claude needs you speaks by default) and
  // float over a window's edge; these tests are about the windows, so it stays out of the way
  // (a rule added through the CSSOM: the app's CSP refuses a new style element)
  await js(page, "if(!window.__weNoDock){document.styleSheets[0].insertRule('.ns-dock{display:none!important}',0);window.__weNoDock=1;}true");
}

/** A fresh terminal at a known place and size; returns its index in tiles. */
async function placed(page: Page, x = 260, y = 160, w = 600, h = 360): Promise<number> {
  return js<number>(
    page,
    `(t=>{t.stop.forEach(s=>s());t.stop=[];t.saved=null;t.el.classList.remove('min');t.x=${x};t.y=${y};t.w=${w};t.h=${h};t.el.style.width='${w}px';t.el.style.height='${h}px';place(t);bringToFront(t);return tiles.indexOf(t);})(newTerm())`,
  );
}

/** A window's rect in board coordinates, from the page. */
const rect = (page: Page, i: number) =>
  js<{ x: number; y: number; w: number; h: number }>(
    page,
    `(t=>{const r=t.el.getBoundingClientRect(),b=board.getBoundingClientRect();return{x:Math.round(r.left-b.left+board.scrollLeft),y:Math.round(r.top-b.top+board.scrollTop),w:Math.round(r.width),h:Math.round(r.height)};})(tiles[${i}])`,
  );

/** The page point at the middle of a window's resize zone for direction d. */
const zone = (page: Page, i: number, d: string) =>
  js<{ x: number; y: number }>(page, `(z=>{const r=z.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})(tiles[${i}].el.querySelector('.wrz[data-d=${d}]'))`);

const label = (page: Page) =>
  js<{ on: boolean; text: string; l: number; t: number; r: number; b: number } | null>(
    page,
    "(e=>e?{on:e.classList.contains('on'),text:e.textContent,...(r=>({l:r.left,t:r.top,r:r.right,b:r.bottom}))(e.getBoundingClientRect())}:null)(document.querySelector('.rzl'))",
  );

/** Drags zone d of window i by (dx, dy); in the middle of the drag checks the size label. */
async function dragZone(page: Page, i: number, d: string, dx: number, dy: number) {
  // under load something drawn late can sit on the zone; wait until the press would reach it (a failure names what covers it)
  await expect.poll(() => js<string>(page, `(z=>{const r=z.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return e===z?'zone':e?(e.tagName+'.'+e.className):'none';})(tiles[${i}].el.querySelector('.wrz[data-d=${d}]'))`), d).toBe('zone');
  const p = await zone(page, i, d);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + dx / 2, p.y + dy / 2, { steps: 4 });
  await page.mouse.move(p.x + dx, p.y + dy, { steps: 4 });
  const l = (await label(page))!;
  const size = await js<string>(page, `tiles[${i}].el.offsetWidth+' \\u00d7 '+tiles[${i}].el.offsetHeight`);
  expect(l.on, d).toBe(true);
  expect(l.text, d).toBe(size);
  // next to the pointer, never under it
  const px = p.x + dx, py = p.y + dy;
  expect(px >= l.l && px <= l.r && py >= l.t && py <= l.b, d).toBe(false);
  expect(Math.hypot((l.l + l.r) / 2 - px, (l.t + l.b) / 2 - py), d).toBeLessThan(120);
  await page.mouse.up();
  await expect.poll(async () => (await label(page))!.on).toBe(false);
}

bodies.push(['resize from every edge and corner: size and place change, the opposite edges stay put, a size label follows the pointer', async (page, errors, w) => {
  await ready(page, w);
  const i = await placed(page);
  expect(await js(page, `tiles[${i}].el.querySelectorAll('.wrz').length`)).toBe(8);
  // each zone's cursor
  const cursors = await js<Record<string, string>>(page, `Object.fromEntries([...tiles[${i}].el.querySelectorAll('.wrz')].map(z=>[z.dataset.d,getComputedStyle(z).cursor]))`);
  expect(cursors).toEqual({ n: 'ns-resize', s: 'ns-resize', w: 'ew-resize', e: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' });
  const cases: [string, number, number][] = [
    ['e', 60, 0], ['w', -50, 0], ['s', 0, 40], ['n', 0, -30],
    ['se', 30, 20], ['nw', -20, -25], ['ne', 35, -15], ['sw', -25, 30],
  ];
  for (const [d, dx, dy] of cases) {
    const a = await rect(page, i);
    await dragZone(page, i, d, dx, dy);
    const b = await rect(page, i);
    const ex = { x: a.x, y: a.y, w: a.w, h: a.h };
    if (d.includes('e')) ex.w = a.w + dx;
    if (d.includes('w')) { ex.x = a.x + dx; ex.w = a.w - dx; }
    if (d.startsWith('s')) ex.h = a.h + dy;
    if (d.startsWith('n')) { ex.y = a.y + dy; ex.h = a.h - dy; }
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(b[k] - ex[k]), `${d} ${k}: ${JSON.stringify({ a, b, ex })}`).toBeLessThanOrEqual(1);
    // the opposite edges stay put
    if (d.includes('w')) expect(Math.abs(b.x + b.w - (a.x + a.w))).toBeLessThanOrEqual(1);
    if (d.startsWith('n')) expect(Math.abs(b.y + b.h - (a.y + a.h))).toBeLessThanOrEqual(1);
    // the model follows
    expect(await js(page, `(t=>[Math.round(t.x),Math.round(t.y),Math.round(t.w),Math.round(t.h)])(tiles[${i}])`)).toEqual([b.x, b.y, b.w, b.h]);
  }
  // the minimum size holds, with the right and bottom edges fixed
  const a = await rect(page, i);
  await dragZone(page, i, 'nw', 900, 900);
  const m = await rect(page, i);
  expect([m.w, m.h]).toEqual([300, 170]);
  expect([m.x + m.w, m.y + m.h]).toEqual([a.x + a.w, a.y + a.h]);
  // the terminal refits to its new size
  const cols = await js<number>(page, `tiles[${i}].term.cols`);
  await dragZone(page, i, 'e', 200, 0);
  await expect.poll(() => js<number>(page, `tiles[${i}].term.cols`)).toBeGreaterThan(cols);
  // a filled window stops being filled when resized
  await js(page, `tiles[${i}].el.querySelector('.l-max').click()`);
  expect(await js(page, `!!tiles[${i}].saved`)).toBe(true);
  await page.waitForTimeout(100);
  await dragZone(page, i, 'e', -120, 0);
  expect(await js(page, `!!tiles[${i}].saved`)).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['the zones never take the title bar buttons, the scrollbar or a terminal selection', async (page, errors, w) => {
  await ready(page, w);
  const i = await placed(page, 240, 150, 640, 380);
  // the three lights, the title bar's middle (drag region) and points 4 px inside every edge are not resize zones
  const hits = await js<Record<string, string>>(
    page,
    `(t=>{const r=t.el.getBoundingClientRect(),o={};const at=(k,x,y)=>{const e=document.elementFromPoint(x,y);o[k]=e?.closest('.wrz')?'zone':e?.closest('.lights button')?.className||e?.closest('.bar')&&'bar'||e?.closest('.xterm')&&'xterm'||e?.className||'';};
      for(const b of t.el.querySelectorAll('.lights button')){const q=b.getBoundingClientRect();at(b.className,q.left+q.width/2,q.top+q.height/2);}
      at('bar',r.left+r.width/2,r.top+4);at('left',r.left+4,r.top+r.height/2);at('right',r.right-4,r.top+r.height/2);at('bottom',r.left+r.width/2,r.bottom-4);
      at('outL',r.left-3,r.top+r.height/2);at('outT',r.left+r.width/2,r.top-3);at('outR',r.right+3,r.top+r.height/2);at('outB',r.left+r.width/2,r.bottom+3);return o;})(tiles[${i}])`,
  );
  expect(hits['l-close']).toBe('l-close');
  expect(hits['l-min']).toBe('l-min');
  expect(hits['l-max']).toBe('l-max');
  expect(hits.bar).toBe('bar');
  for (const k of ['left', 'right', 'bottom']) expect(hits[k], k).not.toBe('zone');
  for (const k of ['outL', 'outT', 'outR', 'outB']) expect(hits[k], k).toBe('zone');
  // the terminal's own scrollbar at its right edge is the terminal's
  expect(
    await js(page, `(t=>{const s=t.el.querySelector('.xterm .xterm-scrollable-element>.scrollbar.vertical')||t.el.querySelector('.xterm-viewport');if(!s)return 'none';const q=s.getBoundingClientRect();const e=document.elementFromPoint(q.right-2,q.top+q.height/2);return e?.closest('.wrz')?'zone':'ok';})(tiles[${i}])`),
  ).toBe('ok');
  // a drag-select starting near the terminal's left edge selects text and leaves the window alone
  await js(page, `tiles[${i}].term.write('select me near the edge, select me near the edge\\r\\n')`);
  await page.waitForTimeout(150);
  const before = await rect(page, i);
  const sp = await js<{ x: number; y: number }>(page, `(t=>{const r=t.el.querySelector('.xterm-screen').getBoundingClientRect();return{x:r.left+2,y:r.top+r.height/2};})(tiles[${i}])`);
  await page.mouse.move(sp.x, sp.y);
  await page.mouse.down();
  await page.mouse.move(sp.x + 200, sp.y - 30, { steps: 6 });
  await page.mouse.up();
  expect(await js(page, `tiles[${i}].term.hasSelection()`)).toBe(true);
  expect(await rect(page, i)).toEqual(before);
  await js(page, `tiles[${i}].term.clearSelection()`);
  // the green light still fills from a click
  await js(page, `tiles[${i}].el.querySelector('.l-max').click()`);
  expect(await js(page, `!!tiles[${i}].saved`)).toBe(true);
  await js(page, `tiles[${i}].el.querySelector('.l-max').click()`);
  expect(await js(page, `!!tiles[${i}].saved`)).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['a file window resizes from its edges too', async (page, errors, w, sandbox) => {
  await ready(page, w);
  const file = w === 'app' ? path.join(sandbox!, 'alpha', 'README.md') : await js<string>(page, "dfull(Object.keys(FILES).find(k=>k.endsWith('.md')))");
  const i = await js<number>(page, `(t=>{t.x=300;t.y=180;t.w=560;t.h=360;t.el.style.width='560px';t.el.style.height='360px';place(t);bringToFront(t);return tiles.indexOf(t);})(openFileTile(${JSON.stringify(file)}))`);
  await expect.poll(() => js(page, `tiles[${i}].kind`)).toBe('file');
  const a = await rect(page, i);
  await dragZone(page, i, 'nw', -40, -30);
  const b = await rect(page, i);
  expect([b.x, b.y, b.w, b.h]).toEqual([a.x - 40, a.y - 30, a.w + 40, a.h + 30]);
  await dragZone(page, i, 'e', 50, 0);
  expect((await rect(page, i)).w).toBe(b.w + 50);
  expect(errors).toEqual([]);
}]);

/** Text in a terminal's buffer. */
const bufferHas = (page: Page, i: number, s: string) =>
  js<boolean>(page, `(t=>{const b=t.term.buffer.active;for(let y=0;y<b.length;y++)if(b.getLine(y)?.translateToString(true).includes(${JSON.stringify(s)}))return true;return false;})(tiles[${i}])`);

bodies.push(['the orange light minimizes into the bar; the bar button brings the window back to the same place and size', async (page, errors, w) => {
  await ready(page, w);
  // the demo's docked bar holds its pills too: a wider board keeps every window's button in the wing (none behind "+N")
  const vp = page.viewportSize();
  if (w === 'demo') await page.setViewportSize({ width: 1600, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const host = await placed(page, 60, 60, 520, 320);
  const i = await placed(page, 420, 220, 560, 340);
  await js(page, `tiles[${i}].link=tiles[${host}];drawLinks()`);
  await expect.poll(() => js(page, `linkPaths.has(tiles[${i}])`)).toBe(true);
  const before = await rect(page, i);
  const gpu = await js<boolean>(page, `!!tiles[${i}].gpu`);
  // its bar button, found again each time (the window in focus is the leftmost button, so the order moves)
  const btn = async () => page.locator('#strip .items button').nth(await js<number>(page, `[...strip.querySelectorAll('.items button')].findIndex(b=>b._tile===tiles[${i}])`));
  const btnCls = () => js<string>(page, `[...strip.querySelectorAll('.items button')].find(b=>b._tile===tiles[${i}])?.className||''`);
  await page.locator('section.tile').nth(i).locator('.l-min').click();
  // it animates down into its button, then is not drawn at all
  expect(await js(page, `tiles[${i}].mz&&tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).some(a=>a.effect.getKeyframes().some(k=>k.transform))`)).toBe(true);
  await expect.poll(() => js(page, `getComputedStyle(tiles[${i}].el).display`)).toBe('none');
  expect(await js(page, `tiles[${i}].gpu`)).toBe(null);
  expect(await js(page, `linkPaths.has(tiles[${i}])`)).toBe(false);
  await expect.poll(btnCls).toMatch(/\bmz\b/);
  expect(await js(page, `front!==tiles[${i}]`)).toBe(true);
  // its shell keeps running and its output is kept
  await js(page, `tiles[${i}].sess.write(${JSON.stringify(w === 'app' ? 'echo mzcheck123\r' : 'mzcheck123\r')})`);
  await expect.poll(() => bufferHas(page, i, w === 'app' ? 'mzcheck123' : 'mzcheck123: not in the demo'), { timeout: 20_000 }).toBe(true);
  expect(await js(page, `tiles[${i}].state`)).not.toBe('dead');
  // arrange leaves it where it is
  await js(page, "arrange('grid')");
  await page.waitForTimeout(700);
  expect(await js(page, `(t=>[Math.round(t.x),Math.round(t.y),t.w,t.h,t.mz])(tiles[${i}])`)).toEqual([before.x, before.y, before.w, before.h, true]);
  // (the layout stays on and would give it a slot: sticky-layout.spec.ts)
  await js(page, 'layEnd()');
  // the bar button brings it back, animated, to the same place and size
  await (await btn()).click();
  expect(await js(page, `!tiles[${i}].mz&&getComputedStyle(tiles[${i}].el).display!=='none'&&tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).length>0`)).toBe(true);
  await expect.poll(() => js(page, `tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).length`)).toBe(0);
  expect(await rect(page, i)).toEqual(before);
  expect(await js(page, `!!tiles[${i}].gpu`)).toBe(gpu);
  expect(await js(page, `front===tiles[${i}]`)).toBe(true);
  await expect.poll(btnCls).not.toMatch(/\bmz\b/);
  await expect.poll(() => js(page, `linkPaths.has(tiles[${i}])`)).toBe(true);
  expect(await bufferHas(page, i, 'mzcheck123')).toBe(true);
  // clicked again half way down: it turns around from where it is
  await page.locator('section.tile').nth(i).locator('.l-min').click();
  await page.waitForTimeout(90);
  await (await btn()).click();
  await expect.poll(() => js(page, `tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).length`)).toBe(0);
  expect(await js(page, `!tiles[${i}].mz&&getComputedStyle(tiles[${i}].el).display`)).toBe('flex');
  expect(await rect(page, i)).toEqual(before);
  if (w === 'demo' && vp) await page.setViewportSize(vp);
  expect(errors).toEqual([]);
}]);

bodies.push(['minimize from the key is instant and rebindable; fold stays on Ctrl+Shift+H; a file window goes into Files', async (page, errors, w, sandbox) => {
  await ready(page, w);
  await smallWindows(page);
  const i = await placed(page);
  await js(page, 'document.activeElement?.blur()');
  expect(await js(page, "hkGet('win.minimize')")).toBe('Ctrl+Shift+KeyD');
  await page.keyboard.press('Control+Shift+KeyD');
  expect(await js(page, `tiles[${i}].mz&&getComputedStyle(tiles[${i}].el).display==='none'&&tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).length===0`)).toBe(true);
  // Window 1 to 9 and next / previous bring it back at once
  const n = await js<number>(page, `hkOrder().indexOf(tiles[${i}])+1`);
  if (n <= 9) {
    await page.keyboard.press(`Control+Shift+Digit${n}`);
    expect(await js(page, `!tiles[${i}].mz&&getComputedStyle(tiles[${i}].el).display!=='none'&&tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).length===0`)).toBe(true);
  } else await js(page, `jump(tiles[${i}],true)`);
  // fold is still Ctrl+Shift+H
  await js(page, `bringToFront(tiles[${i}]);document.activeElement?.blur()`);
  await page.keyboard.press('Control+Shift+KeyH');
  expect(await js(page, `tiles[${i}].el.classList.contains('min')&&!tiles[${i}].mz`)).toBe(true);
  await page.keyboard.press('Control+Shift+KeyH');
  expect(await js(page, `tiles[${i}].el.classList.contains('min')`)).toBe(false);
  // the double-click on the title bar still fills
  await page.locator('section.tile').nth(i).locator('.bar .path').dblclick();
  expect(await js(page, `!!tiles[${i}].saved`)).toBe(true);
  await page.locator('section.tile').nth(i).locator('.bar .path').dblclick();
  expect(await js(page, `!!tiles[${i}].saved`)).toBe(false);
  // a file window minimizes into the Files button and is marked in its list
  const file = w === 'app' ? path.join(sandbox!, 'alpha', 'README.md') : await js<string>(page, "dfull(Object.keys(FILES).find(k=>k.endsWith('.md')))");
  const f = await js<number>(page, `tiles.indexOf(openFileTile(${JSON.stringify(file)}))`);
  await expect.poll(() => js(page, `tiles[${f}].kind`)).toBe('file');
  await page.locator('section.tile').nth(f).locator('.l-min').click();
  await expect.poll(() => js(page, `getComputedStyle(tiles[${f}].el).display`)).toBe('none');
  await page.locator('#files-btn').click();
  await expect(page.locator('.menu .mi', { hasText: '(minimized)' })).toHaveCount(1);
  await page.locator('.menu .mi', { hasText: '(minimized)' }).click();
  await expect.poll(() => js(page, `!tiles[${f}].mz&&tiles[${f}].el.getAnimations().filter(a=>a.constructor===Animation).length===0&&getComputedStyle(tiles[${f}].el).display`)).toBe('flex');
  expect(errors).toEqual([]);
}]);

bodies.push(['a waiting agent minimized still counts in Needs you, shows on its button, and Ctrl+Shift+J brings it back', async (page, errors, w) => {
  await ready(page, w);
  await smallWindows(page);
  const a = await js<number>(page, 'tiles.indexOf(openAgent(rootPath))');
  // its shell settled first, so no screen read of a fresh prompt replaces the state set below
  await expect.poll(() => js(page, `tiles[${a}].state`), { timeout: 20_000 }).toBe('idle');
  await page.waitForTimeout(1500);
  await page.locator('section.tile').nth(a).locator('.l-min').click();
  await expect.poll(() => js(page, `getComputedStyle(tiles[${a}].el).display`)).toBe('none');
  // a screen read of this plain shell (its prompt can still redraw on a busy/idle edge under load) would put back
  // the state read from the screen: it is held off for this window while the test sets waiting by hand
  await js(page, `(t=>{window.__ca=ckApply;ckApply=(x,p)=>x===t?undefined:__ca(x,p);ckOf(t).st='waiting';ckDot(t);ckPaint();})(tiles[${a}])`);
  expect(await js(page, `ckWaiting().includes(tiles[${a}])`)).toBe(true);
  const cls = await js<string>(page, `[...strip.querySelectorAll('.items button')].find(b=>b._tile===tiles[${a}]).className`);
  expect(cls).toMatch(/\bwaiting\b/);
  expect(cls).toMatch(/\bmz\b/);
  await js(page, 'document.activeElement?.blur()');
  await page.keyboard.press('Control+Shift+KeyJ');
  expect(await js(page, `!tiles[${a}].mz&&getComputedStyle(tiles[${a}].el).display!=='none'&&front===tiles[${a}]`)).toBe(true);
  await js(page, `(t=>{ckApply=window.__ca;delete window.__ca;t.ag.st='working';ckDot(t);ckPaint();})(tiles[${a}])`);
  expect(errors).toEqual([]);
}]);

bodies.push(['reduced motion: minimize and restore only fade', async (page, errors, w) => {
  await ready(page, w);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    const i = await placed(page);
    const before = await rect(page, i);
    await page.locator('section.tile').nth(i).locator('.l-min').click();
    const kf = await js<{ t: boolean; o: boolean }>(page, `(a=>({t:a.effect.getKeyframes().some(k=>k.transform),o:a.effect.getKeyframes().some(k=>k.opacity!=null)}))(tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation)[0])`);
    expect(kf).toEqual({ t: false, o: true });
    await expect.poll(() => js(page, `getComputedStyle(tiles[${i}].el).display`)).toBe('none');
    await js(page, `jump(tiles[${i}])`);
    expect(await js(page, `tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).every(a=>!a.effect.getKeyframes().some(k=>k.transform))`)).toBe(true);
    await expect.poll(() => js(page, `tiles[${i}].el.getAnimations().filter(a=>a.constructor===Animation).length`)).toBe(0);
    expect(await rect(page, i)).toEqual(before);
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  expect(errors).toEqual([]);
}]);

test.describe('window edges and minimize (app)', { tag: ['@app', '@windows'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));

  test('the machine strip sits in the sidebar foot (bottom left), above the Claude drop, not in the top bar', async ({ app }) => {
    const { page } = app;
    await expect(page.locator('#side-full .side-foot #ms')).toBeVisible({ timeout: 30_000 });
    const g = await page.evaluate(() => {
      const ms = document.getElementById('ms')!.getBoundingClientRect(), drop = document.getElementById('claude-drop')!.getBoundingClientRect(), side = document.getElementById('side')!.getBoundingClientRect();
      return { above: ms.bottom <= drop.top, inSide: ms.left >= side.left && ms.right <= side.right, inBar: !!document.querySelector('#topbar #ms') };
    });
    expect(g.above).toBe(true);
    expect(g.inSide).toBe(true);
    expect(g.inBar).toBe(false);
  });
});
test.describe('window edges and minimize (demo)', { tag: ['@demo', '@windows'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('the peek and the bar stay above windows however often windows came to the front', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    // every bringToFront raises a window's z-index; 60 switches take it past every fixed layer of the surface
    await js(page, 'for(let i=0;i<60;i++)bringToFront(tiles[i%tiles.length])');
    await js(page, "openPeek(Object.keys(FILES).map(dfull).find(p=>p.endsWith('README.md')))");
    await expect(page.locator('.peek')).toBeVisible();
    const top = (sel: string) =>
      js<boolean>(page, `(e=>{const r=e.getBoundingClientRect();const h=document.elementFromPoint(r.left+r.width/2,r.top+Math.min(r.height/2,20));return e.contains(h);})(document.querySelector(${JSON.stringify(sel)}))`);
    expect(await top('.peek')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek')).toHaveCount(0);
    expect(await top('#strip')).toBe(true);
    expect(consoleErrors).toEqual([]);
  });

  test('the machine strip stays in the sidebar foot outside the app', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => page.evaluate(() => !!document.querySelector('#side-full .side-foot #ms')), { timeout: 20_000 }).toBe(true);
  });
});
