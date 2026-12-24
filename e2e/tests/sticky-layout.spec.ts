import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * A layout the user picks (Grid, Side by side, Stacked, Focus) stays on: the windows are fitted again when the sidebar,
 * Helm's window or the set of windows changes, until the user moves or resizes one. Cascade is laid out once.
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

bodies.push(['a grid fits the board again when the sidebar folds and unfolds, and when Helm gets smaller', async (page, errors) => {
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

for (const where of ['bar', 'grip'] as const)
  bodies.push([`the user's ${where === 'bar' ? 'move' : 'resize'} ends the layout; a click does not`, async (page, errors) => {
    await start(page, 4);
    await js(page, "arrange('grid')");
    const first = await rects(page);
    await drag(page, first[0].id, where, 0);
    expect(await js(page, 'LAY.mode')).toBe('grid');
    expect(await rects(page)).toEqual(first);
    await drag(page, first[0].id, where, -40);
    expect(await js(page, 'LAY.mode')).toBeNull();
    const sizes = (r: R[]) => r.map((x) => [x.id, x.w, x.h]);
    const before = sizes(await rects(page));
    await js(page, 'setCollapsed(true)');
    expect(sizes(await rects(page))).toEqual(before);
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
