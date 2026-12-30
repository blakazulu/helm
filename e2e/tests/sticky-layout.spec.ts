import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * A layout the user picks (Grid, Side by side, Stacked, Focus) stays on: the windows are fitted again when the sidebar,
 * Nova's window or the set of windows changes. The user may adjust it: drag the lines between windows, swap two by
 * dragging one onto the other, take one out and put it back. Cascade is laid out once. The tree itself is tested in
 * layout-tree.test.mjs.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type R = { id: string; x: number; y: number; w: number; h: number };

/** The windows the layout holds, in its order, once every spring rests. */
async function rects(page: Page): Promise<R[]> {
  const read = () => js<R[]>(page, `(LAY.order.length?LAY.order:tiles).filter(t=>layIn(t)).map(t=>({id:t.wid,x:Math.round(t.x+(t.off||0)),y:Math.round(t.y),w:t.w,h:t.h}))`);
  let last = '';
  await expect
    .poll(async () => {
      await page.waitForTimeout(120);
      const now = JSON.stringify(await read()) + (await js(page, 'sideBusy()'));
      const same = now === last && now.endsWith('false');
      last = now;
      return same;
    }, { timeout: 10_000 })
    .toBe(true);
  return read();
}
const board = (page: Page) => js<{ w: number; h: number }>(page, '({w:board.offsetWidth,h:board.offsetHeight-hubReserve()})');
const near = (a: number, b: number, d = 2) => expect(Math.abs(a - b)).toBeLessThanOrEqual(d);

/** A 2 x 2 grid that fills the board: 12 px around, 10 px between. */
async function grid4(page: Page, r: R[]) {
  const b = await board(page);
  expect(r).toHaveLength(4);
  near(r[0].x, 12);
  near(r[1].x + r[1].w, b.w - 12);
  near(r[1].x - (r[0].x + r[0].w), 10);
  near(r[2].x, 12);
  near(r[2].y - (r[0].y + r[0].h), 10);
  near(r[3].y + r[3].h, b.h - 12);
}
/** Exactly n windows, all plain terminals. */
async function start(page: Page, n: number) {
  if (!(await js(page, 'IN_TAURI'))) await page.setViewportSize({ width: 1500, height: 900 });
  // the app is shared by the tests of a file: the sidebar open and no layout on
  await js(page, "(document.querySelector('.banner')?.remove(),setHidden(false),setCollapsed(false),layEnd())");
  await expect.poll(() => js(page, 'sideBusy()')).toBe(false);
  await js(page, `(()=>{for(const t of [...tiles])closeTile(t);})()`);
  await expect.poll(() => js(page, 'tiles.length')).toBe(0);
  await js(page, `(()=>{for(let i=0;i<${n};i++)createTerm({cwd:rootPath,x:40+i*30,y:40+i*30,w:420,h:300});})()`);
  await expect.poll(() => js(page, 'tiles.length')).toBe(n);
}
async function drag(page: Page, id: string, where: 'bar' | 'grip', dx: number) {
  const b = (await page.locator('section.tile').nth(await js<number>(page, `tiles.findIndex(t=>t.wid==='${id}')`)).locator('.' + where).boundingBox())!;
  const x = where === 'bar' ? b.x + b.width * 0.4 : b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  if (dx) await page.mouse.move(x + dx, y + dx, { steps: 4 });
  await page.waitForTimeout(150); // at rest before the release: no throw
  await page.mouse.up();
}

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];

bodies.push(['a grid fits the board again when the sidebar folds and unfolds, and when Nova gets smaller', async (page, errors) => {
  await start(page, 4);
  await js(page, "arrange('grid')");
  const first = await rects(page);
  await grid4(page, first);
  await js(page, 'setCollapsed(true)');
  const wide = await rects(page);
  await grid4(page, wide);
  expect(wide[0].w).toBeGreaterThan(first[0].w + 50);
  await js(page, 'setCollapsed(false)');
  expect(await rects(page)).toEqual(first);
  if (!(await js(page, 'IN_TAURI'))) {
    await page.setViewportSize({ width: 1300, height: 800 });
    await grid4(page, await rects(page));
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['minimizing, restoring, opening and closing a window fit the rest, in the same order', async (page, errors) => {
  await start(page, 3);
  await js(page, "arrange('cols')");
  const first = await rects(page);
  await js(page, 'minimize(LAY.order[1])');
  const two = await rects(page);
  expect(two.map((r) => r.id)).toEqual([first[0].id, first[2].id]);
  expect(two[0].w).toBeGreaterThan(first[0].w);
  await js(page, 'restore(LAY.order[1])');
  expect(await rects(page)).toEqual(first);
  const id = await js<string>(page, 'createTerm({cwd:rootPath,x:20,y:20}).wid');
  const four = await rects(page);
  expect(four.map((r) => r.id)).toEqual([...first.map((r) => r.id), id]);
  // more windows than fit at their smallest overlap evenly and stay on the board
  near(four[3].x + four[3].w, (await board(page)).w - 12);
  await js(page, `closeTile(tiles.find(t=>t.wid==='${id}'))`);
  expect(await rects(page)).toEqual(first);
  expect(errors).toEqual([]);
}]);

/** The middle of a line between windows, in page coordinates: the upright one (v) or a flat one (h). */
const line = (page: Page, d: 'v' | 'h') =>
  js<{ x: number; y: number }>(page, `(()=>{const l=layShown.find(l=>l.d==='${d}'),b=board.getBoundingClientRect();return{x:b.left+l.r.x+l.r.w/2,y:b.top+l.r.y+l.r.h/2}})()`);
/** Press at from, move to to, rest, release. */
async function pull(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, key?: string) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.waitForTimeout(200);
  if (key) await page.keyboard.down(key);
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}
/** A point on window id's title bar. */
const bar = (page: Page, id: string) =>
  js<{ x: number; y: number }>(page, `(()=>{const b=tiles.find(t=>t.wid==='${id}').el.querySelector('.bar').getBoundingClientRect();return{x:b.left+b.width*.4,y:b.top+b.height/2}})()`);
/** A point over the strip that shows while a window is dragged. */
const strip = (page: Page) => js<{ x: number; y: number }>(page, '(()=>{const b=surface.getBoundingClientRect();return{x:b.left+surface.offsetWidth/2,y:b.top+52}})()');
const out = (page: Page, id: string) => js<boolean>(page, `!!tiles.find(t=>t.wid==='${id}').float`);

bodies.push(['a line between windows resizes both sides, and new and closed windows leave the wide one alone', async (page, errors) => {
  await start(page, 4);
  await js(page, "arrange('grid')");
  const first = await rects(page);
  await expect(page.locator('.lline')).toHaveCount(3);
  const v = await line(page, 'v');
  await pull(page, v, { x: v.x + 120, y: v.y });
  const wide = await rects(page);
  near(wide[0].w, first[0].w + 120);
  near(wide[1].w, first[1].w - 120);
  near(wide[2].w, wide[0].w);
  expect(await js(page, 'LAY.mode')).toBe('grid');
  if (await js(page, 'IN_TAURI')) await expect.poll(() => js(page, 'store.get(LAY_TREE_KEY)?.d')).toBe('h');
  const id = await js<string>(page, 'createTerm({cwd:rootPath,x:20,y:20}).wid');
  const five = await rects(page);
  expect([five[0].w, five[0].h, five[2].w]).toEqual([wide[0].w, wide[0].h, wide[2].w]);
  near(five[4].w, wide[1].w);
  await js(page, `closeTile(tiles.find(t=>t.wid==='${id}'))`);
  expect((await rects(page))[0].w).toBe(wide[0].w);
  // a double-click evens the two sides, the arrow keys move a focused line
  await page.locator('.lline.v').dblclick();
  near((await rects(page))[0].w, first[0].w);
  await page.locator('.lline.v').focus();
  await page.keyboard.press('ArrowRight');
  near((await rects(page))[0].w, first[0].w + 24);
  // picking the layout again evens everything
  await js(page, "arrange('grid')");
  expect((await rects(page)).map((r) => r.w)).toEqual(first.map((r) => r.w));
  expect(errors).toEqual([]);
}]);

bodies.push(['dragged by its bar a window swaps, floats from the strip or with Alt, and goes back', async (page, errors) => {
  await start(page, 4);
  await js(page, "arrange('grid')");
  const first = await rects(page);
  const [a, b] = [first[0].id, first[3].id];
  // a click changes nothing
  await pull(page, await bar(page, a), await bar(page, a));
  expect(await rects(page)).toEqual(first);
  await pull(page, await bar(page, a), await bar(page, b));
  const swapped = await rects(page);
  expect(swapped.map((r) => r.id)).toEqual([b, first[1].id, first[2].id, a]);
  expect(swapped.map((r) => [r.x, r.y])).toEqual(first.map((r) => [r.x, r.y]));
  // on the strip it leaves the layout, which stays on without it
  await pull(page, await bar(page, a), await strip(page));
  expect(await rects(page)).toHaveLength(3);
  expect(await out(page, a)).toBe(true);
  expect(await js(page, 'LAY.mode')).toBe('grid');
  await pull(page, await bar(page, a), await strip(page));
  await expect.poll(() => out(page, a)).toBe(false);
  expect(await rects(page)).toEqual(swapped);
  await pull(page, await bar(page, a), { x: (await bar(page, a)).x - 200, y: (await bar(page, a)).y - 100 }, 'Alt');
  expect(await rects(page)).toHaveLength(3);
  expect(await out(page, a)).toBe(true);
  await expect(page.locator('.lstrip.on, .lghost')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['a window\'s inner edge moves the line beside it; an outer edge takes it out; a filled one hides the lines', async (page, errors) => {
  await start(page, 4);
  await js(page, "arrange('grid')");
  const first = await rects(page);
  const edge = (id: string, side: 'right' | 'left') =>
    js<{ x: number; y: number }>(page, `(()=>{const b=tiles.find(t=>t.wid==='${id}').el.getBoundingClientRect();return{x:${side === 'right' ? 'b.right+1' : 'b.left-1'},y:b.top+b.height*.3}})()`);
  const r = await edge(first[1].id, 'left');
  await pull(page, r, { x: r.x + 60, y: r.y });
  const moved = await rects(page);
  near(moved[0].w, first[0].w + 60);
  near(moved[1].w, first[1].w - 60);
  const l = await edge(first[0].id, 'left');
  await pull(page, l, { x: l.x + 60, y: l.y });
  expect(await out(page, first[0].id)).toBe(true);
  expect(await rects(page)).toHaveLength(3);
  expect(await js(page, 'LAY.mode')).toBe('grid');
  const max = `tiles.find(t=>t.wid==='${first[1].id}').el.querySelector('.l-max').click()`;
  await js(page, max);
  await expect(page.locator('.lline')).toHaveCount(0);
  await js(page, max);
  await expect(page.locator('.lline')).not.toHaveCount(0);
  await js(page, 'layEnd()');
  await expect(page.locator('.lline')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['a filled window stays filled, and its green button puts it in its slot', async (page, errors) => {
  await start(page, 4);
  await js(page, "arrange('grid')");
  const first = await rects(page);
  const max = `tiles.find(t=>t.wid==='${first[1].id}').el.querySelector('.l-max').click()`;
  await js(page, max);
  await js(page, 'setCollapsed(true)');
  const wide = await rects(page);
  expect(wide[1]).toMatchObject({ x: 8, y: 8, w: (await board(page)).w - 16 });
  await js(page, max);
  await grid4(page, await rects(page));
  expect(errors).toEqual([]);
}]);

bodies.push(['a watch card or a pinned window is no part of it: moving one keeps the layout', async (page, errors) => {
  await start(page, 4);
  await js(page, `(()=>{tiles[3].corner='tl';arrange('grid');bringToFront(tiles[3]);})()`);
  const first = await rects(page);
  expect(first).toHaveLength(3);
  await drag(page, await js<string>(page, 'tiles[3].wid'), 'grip', -40);
  expect(await js(page, 'LAY.mode')).toBe('grid');
  expect(await rects(page)).toEqual(first);
  expect(errors).toEqual([]);
}]);

bodies.push(['cascade is laid out once, and the user\'s own place is kept through a refit', async (page, errors) => {
  await start(page, 3);
  await js(page, "arrange('grid')");
  await rects(page);
  await js(page, `tiles[0].home={x:1,y:2,w:400,h:300,full:false}`);
  await js(page, 'setCollapsed(true)');
  await rects(page);
  expect(await js(page, 'tiles[0].home')).toEqual({ x: 1, y: 2, w: 400, h: 300, full: false });
  await js(page, "arrange('cascade')");
  expect(await js(page, 'LAY.mode')).toBeNull();
  expect(errors).toEqual([]);
}]);

bodies.push(['many windows at once are fitted once; the layout is marked in its menu, kept, and ends with the last window', async (page, errors) => {
  await start(page, 2);
  await js(page, "arrange('grid')");
  await rects(page);
  await js(page, `(()=>{globalThis.__n=0;const a=arrange;arrange=(...r)=>{__n++;return a(...r);};for(let i=0;i<8;i++)createTerm({cwd:rootPath,x:20,y:20});})()`);
  expect(await rects(page)).toHaveLength(10);
  expect(await js(page, '__n')).toBe(1);
  expect(await js(page, `layoutItems().map(x=>/^✓/.test(x[4]))`)).toEqual([true, false, false, false, false]);
  expect(await js(page, `store.get(LAY_KEY)`)).toBe('grid');
  await js(page, `(()=>{for(const t of [...tiles])closeTile(t);})()`);
  await expect.poll(() => js(page, 'LAY.mode')).toBeNull();
  expect(errors).toEqual([]);
}]);

test.describe('sticky layouts (app)', { tag: ['@app', '@board'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ app }) => {
    await expect.poll(() => js(app.page, `REAL_READY===IN_TAURI`), { timeout: 30_000 }).toBe(true);
    await body(app.page, app.consoleErrors);
  });
});
test.describe('sticky layouts (demo)', { tag: ['@demo', '@board'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
