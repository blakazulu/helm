import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * A team's group on the board (round 120, TMG in part 324): it opens small, also on an empty board, and gets higher with its plan
 * until the user sizes it; the next team opens with that size. In a layout it is one window of it: it swaps, its handles size both
 * sides, dropped elsewhere it stays there, and the layout stays on. Played with the demo's made-up team. The smallest size and the
 * trade of sizes are in layout-tree.test.mjs.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type R = { x: number; y: number; w: number; h: number };
const WHO = "{manager:'claude',builder:'claude',reviewer:'claude'}";

/** the team, then the other windows, once nothing moves any more */
async function rects(page: Page): Promise<R[]> {
  const read = () => js<R[]>(page, "[teamRect(),...tiles.filter(t=>!t.tm&&!t.mz)].map(t=>({x:Math.round(t.x),y:Math.round(t.y),w:Math.round(t.w),h:Math.round(t.h)}))");
  let last = '';
  await expect.poll(async () => { await page.waitForTimeout(150); const now = JSON.stringify(await read()), same = now === last; last = now; return same; }, { timeout: 10_000 }).toBe(true);
  return read();
}
/** n terminals, and a team of several builders (or of three) that waits before its next step */
async function start(page: Page, n: number, several = true) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await js(page, "(document.querySelector('.banner')?.remove(),store.set(TEAM_SIZE,null),layEnd(),TT_DEMO_MS=TEAM_DEMO_MS=600000,[...tiles].forEach(t=>closeTile(t)),1)");
  await expect.poll(() => js(page, 'tiles.length')).toBe(0);
  await js(page, `(()=>{for(let i=0;i<${n};i++)createTerm({cwd:DEMO_TOP,x:40+i*30,y:40+i*30,w:420,h:300});})()`);
  await team(page, several);
}
async function team(page: Page, several = true) {
  await js(page, `teamStart(DEMO_TOP+'/pixel-notes','A login that holds',${WHO},0,'',null,${several ? '{lim:{builders:2,reviewers:1,all:6}}' : 'null'}).then(()=>1)`);
  await expect(page.locator('.tmg')).toBeVisible();
}
/** a plan of n tasks, those after the first one all in one column */
const plan = (page: Page, n: number) => js(page, `(TT.tasks=Array.from({length:${n}},(_,i)=>({id:String(i+1),title:'Task '+(i+1),task:'x',files:['f'+i],needs:i?['1']:[],st:i?'next':'done',by:'',round:0,fails:0,twice:0})),ttPaint(),1)`);
const over = async (page: Page) => {
  await js(page, 'Promise.resolve(TT?ttClose():TEAM&&teamClose()).then(()=>(layEnd(),store.set(TEAM_SIZE,null),TT_DEMO_MS=TEAM_DEMO_MS=3200,1))');
  await expect(page.locator('.tmg')).toHaveCount(0);
};
const at = (page: Page, sel: string, dx: number, dy: number) => js<{ x: number; y: number }>(page, `(b=>({x:b.x+${dx},y:b.y+${dy}}))(document.querySelector('${sel}').getBoundingClientRect())`);
const inBoard = (page: Page, r: R) => js<{ x: number; y: number }>(page, `(b=>({x:b.x+${r.x + r.w / 2},y:b.y+${r.y + r.h / 2}}))(board.getBoundingClientRect())`);
async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }, held?: () => Promise<void>) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 12, a.y + 12, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await held?.();
  await page.mouse.up();
}

test.describe('A team on the board and in a layout (demo)', { tag: ['@demo', '@agents', '@board'] }, () => {
  test.afterEach(async ({ preview }) => { await over(preview.page); expect(preview.consoleErrors).toEqual([]); });

  test('it opens small on an empty board, gets higher with its plan, and keeps the size the user gives it for the next team', async ({ preview }) => {
    const { page } = preview;
    await start(page, 0);
    const H = await js<number>(page, 'boardH()'), [a] = await rects(page);
    expect([a.w, a.h]).toEqual([1030, Math.round(H * 0.6)]);
    await plan(page, 3);
    expect((await rects(page))[0].h).toBe(a.h);
    await plan(page, 7);
    const [b] = await rects(page);
    expect(b.h).toBeGreaterThan(a.h + 40);
    expect(await js(page, "(m=>m.scrollHeight<=m.clientHeight+2)(TT.el.querySelector('.tt-map'))")).toBe(true);
    await plan(page, 30);
    const [c] = await rects(page);
    expect(c.h).toBe(H - 24);
    expect(c.y).toBeGreaterThanOrEqual(0);
    // sized by hand: it stays so, whatever the plan does
    const g = await at(page, '.tmg .wrz[data-d=se]', 8, 8);
    await drag(page, g, { x: g.x - 120, y: g.y - 250 });
    const [d] = await rects(page);
    expect([d.w, d.h]).toEqual([c.w - 120, c.h - 250]);
    await plan(page, 31);
    expect((await rects(page))[0]).toEqual(d);
    await js(page, 'ttClose().then(()=>1)');
    await expect(page.locator('.tmg')).toHaveCount(0);
    await team(page);
    const [e] = await rects(page);
    expect([e.w, e.h]).toEqual([d.w, d.h]);
  });

  test('in a layout it swaps with its size, its handle sizes both sides, and it stays where it is dropped; the layout stays on', async ({ preview }) => {
    const { page } = preview;
    await start(page, 2);
    await js(page, "arrange('cols')");
    const a = await rects(page);
    expect(a[0].x).toBe(12);
    expect(a[0].w).toBeGreaterThanOrEqual(640);
    for (const r of a) expect(r.h).toBe(a[0].h);
    // onto the middle of the last window: the target says Swap, and the team takes its width along
    await drag(page, await at(page, '.tmg .tm-num', 4, 6), await inBoard(page, a[2]), async () => {
      await expect(page.locator('.laim.hot')).toHaveText('Swap');
      await expect(page.locator('.tmg')).toHaveClass(/\baim\b/);
    });
    const b = await rects(page);
    expect(b[0].x).toBeGreaterThan(b[1].x);
    expect(b[2].x).toBe(12);
    expect(b[0].w).toBeGreaterThanOrEqual(640);
    await expect(page.locator('.tmg')).not.toHaveClass(/\b(aim|lift)\b/);
    // a window dragged onto the team swaps too
    const bar = await js<{ x: number; y: number }>(page, "(b=>({x:b.x+85,y:b.y+5}))(tiles.filter(t=>!t.tm)[1].el.querySelector('.bar').getBoundingClientRect())");
    await drag(page, bar, await inBoard(page, b[0]));
    const c = await rects(page);
    expect(c[0].x).toBe(12);
    // the handle beside it
    await js(page, "arrange('grid')");
    const d = await rects(page), l = await js<{ x: number; y: number }>(page, '(b=>({x:b.x+b.width/2,y:b.y+b.height/2}))(layLineEls[0].getBoundingClientRect())');
    await drag(page, l, { x: l.x - 60, y: l.y });
    const e = await rects(page);
    expect([e[0].w, e[1].w, e[1].x]).toEqual([d[0].w - 60, d[1].w + 60, d[1].x - 60]);
    // Escape calls a drag off; dropped elsewhere it stays there, and no other window moves
    const grab = await at(page, '.tmg .tm-num', 4, 6);
    await drag(page, grab, { x: grab.x + 150, y: grab.y + 90 }, () => page.keyboard.press('Escape'));
    expect(await rects(page)).toEqual(e);
    await drag(page, grab, { x: grab.x + 90, y: grab.y + 10 });
    const f = await rects(page);
    expect([f[0].x, f[0].y]).toEqual([e[0].x + 90, e[0].y + 10]);
    expect(f.slice(1)).toEqual(e.slice(1));
    expect(await js(page, '[LAY.mode,TMG.float]')).toEqual(['grid', true]);
    // the layout picked again takes it back
    await js(page, "arrange('grid')");
    expect(await rects(page)).toEqual(d);
  });

  test('folded, filled and minimized it keeps its place in the layout; a layout picked while it fills the board shows every window', async ({ preview }) => {
    const { page } = preview;
    await start(page, 2);
    await js(page, "arrange('cols')");
    const a = await rects(page);
    await js(page, "ttMode('fold')");
    const fold = await rects(page);
    expect([fold[0].x, fold[0].y, fold[0].w]).toEqual([a[0].x, a[0].y, a[0].w]);
    expect(fold[0].h).toBeLessThan(a[0].h);
    await js(page, "ttMode('fold')");
    expect(await rects(page)).toEqual(a);
    await js(page, "ttMode('min')");
    expect((await rects(page))[1].x).toBe(12);
    await js(page, "teamMode('open')");
    expect(await rects(page)).toEqual(a);
    await js(page, "ttMode('fill')");
    await expect.poll(() => js(page, 'tiles.filter(t=>!t.tm&&!t.mz).length')).toBe(0);
    await js(page, "arrange('cols')");
    expect(await rects(page)).toEqual(a);
    expect(await js(page, '[TT.mode,LAY.mode]')).toEqual(['open', 'cols']);
  });

  test('a team of three opens as small, and is one window of the layout too', async ({ preview }) => {
    const { page } = preview;
    await start(page, 2, false);
    const H = await js<number>(page, 'boardH()'), [a] = await rects(page);
    expect([a.w, a.h]).toEqual([1030, Math.round(H * 0.6)]);
    await js(page, "arrange('cols')");
    const b = await rects(page);
    await drag(page, await at(page, '.tmg .tm-num', 2, 8), await inBoard(page, b[2]));
    const c = await rects(page);
    expect(c[0].x).toBeGreaterThan(c[1].x);
    expect(await js(page, 'LAY.mode')).toBe('cols');
    // the orchestrator's window went with the group
    expect(await js(page, '(t=>t.x>=TEAM.rect.x&&t.x+t.w<=TEAM.rect.x+TEAM.rect.w)(TEAM.t.manager)')).toBe(true);
  });
});
