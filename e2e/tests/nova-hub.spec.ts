import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The Nova hub (round 73 C, mockups/round73/c-nova-hub.html): the bar, Nova and her chips become one dock seated on
 * the board's bottom edge, centered on the board (the user's answer to the spec's question 8). Its left wing is
 * today's bar (#strip moved in, so every bar function keeps working), the hub in the middle is Nova's button, the
 * right wing holds her chips. Fill, the layouts and the clamps end at the dock's top (question 10). "Float the bar"
 * puts today's floating bar back, kept in canvas-terminal-hub. With Nova off and no windows there is no dock and no
 * reserve. Both worlds.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
}
/** Starts a test docked, with Nova on and nothing open over the board. */
async function reset(page: Page) {
  await js(page, "(()=>{closeMenu(true);if(SET.nova===false){SET.nova=true;applySettings();}hubSet(false,'menu');return 1})()");
  await expect.poll(() => js<boolean>(page, 'hubOn()')).toBe(true);
}
const rect = (page: Page) => js<{ l: number; t: number; w: number; h: number; bw: number; bh: number }>(page, '({...hubRect(),bw:board.clientWidth,bh:board.clientHeight})');

const frame: [string, Body][] = [
  [
    'docked by default: #strip sits inside #hub, the dock touches the board\'s bottom edge and is centered on the board',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      expect(await js<boolean>(page, "!!document.querySelector('#hub #strip')")).toBe(true);
      await expect(page.locator('#hub')).toBeVisible();
      const r = await rect(page);
      expect(Math.abs(r.t + r.h - r.bh)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.l + r.w / 2 - r.bw / 2)).toBeLessThanOrEqual(1);
      expect(await js<number>(page, 'hubReserve()')).toBe(Math.round(r.h));
      // the hub button sits in the middle and rises over the dock's top edge
      const hb = await js<{ cx: number; top: number; dockTop: number; label: string }>(
        page,
        "(()=>{const b=HUB.core.getBoundingClientRect(),d=HUB.el.getBoundingClientRect();return{cx:b.left+b.width/2-(d.left+d.width/2),top:b.top,dockTop:d.top,label:HUB.core.getAttribute('aria-label')}})()",
      );
      expect(Math.abs(hb.cx)).toBeLessThanOrEqual(1);
      expect(hb.top).toBeLessThan(hb.dockTop);
      expect(hb.label).toMatch(/^Nova\. Click to talk/);
      expect(errors).toEqual([]);
    },
  ],
  [
    "the left wing keeps the bar's behavior: a click brings the window forward, amber while Claude waits, the minimize lands in its button",
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, "newTerm()");
      await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='term').length")).toBeGreaterThan(1);
      const first = await js<number>(page, "tiles.findIndex(t=>t.kind==='term'&&t!==front)");
      await page.locator('#hub #strip .items button').nth(await js<number>(page, `[...strip.querySelectorAll('.items button')].findIndex(b=>b._tile===tiles[${first}])`)).click();
      await expect.poll(() => js<boolean>(page, `front===tiles[${first}]`)).toBe(true);
      // amber while a Claude window waits: the same class the bar gives
      const amber = await js<boolean>(
        page,
        `(()=>{const t=tiles[${first}];t.ag=t.ag||{};const st=t.ag.st;t.ag.st='waiting';ckDot(t);const b=[...strip.querySelectorAll('.items button')].find(x=>x._tile===t);const on=b.classList.contains('waiting');t.ag.st=st;ckDot(t);return on})()`,
      );
      expect(amber).toBe(true);
      expect(await js<boolean>(page, `HUB.el.contains(mzButton(tiles[${first}]))`)).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    "fill and the layouts end at the dock's top",
    async (page, errors) => {
      await ready(page);
      await reset(page);
      const res = await js<number>(page, 'hubReserve()');
      expect(res).toBeGreaterThan(20);
      // the green light: a filled window ends 8 px above the dock
      const filled = await js<{ b: number; bh: number }>(
        page,
        "(()=>{const t=tiles.find(t=>t.kind==='term');t.saved={x:t.x,y:t.y,w:t.w,h:t.h};fillBoard(t);const b=t.y+t.h;t.saved=null;return{b,bh:board.clientHeight}})()",
      );
      expect(filled.b).toBeLessThanOrEqual(filled.bh - res + 1);
      await js(page, "arrange('grid')");
      await expect.poll(() => js<boolean>(page, 'tiles.every(t=>!t.fly)'), { timeout: 5_000 }).toBe(true);
      const bottoms = await js<number[]>(page, "tiles.filter(t=>!t.mz&&t.kind!=='watch').map(t=>t.y+t.h)");
      for (const b of bottoms) expect(b).toBeLessThanOrEqual(filled.bh - res + 1);
      expect(errors).toEqual([]);
    },
  ],
  [
    "Float the bar restores today's bar, kept across a reload",
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, "hubSet(true,'menu')");
      expect(await js<boolean>(page, 'strip.parentElement===surface&&!strip.classList.contains("in-hub")')).toBe(true);
      expect(await js<number>(page, 'hubReserve()')).toBe(0);
      expect(await js<boolean>(page, 'hubOn()')).toBe(false);
      await expect(page.locator('#hub')).toBeHidden();
      // the floating bar's place follows canvas-terminal-strip as before
      await js(page, "store.set(STRIP_KEY,{x:40,y:60,w:0,h:0});placeStrip()");
      expect(await js<boolean>(page, "strip.classList.contains('placed')")).toBe(true);
      await js(page, 'store.set(STRIP_KEY,null);placeStrip()');
      expect(await js<boolean>(page, "strip.classList.contains('placed')")).toBe(false);
      expect(await js<{ float: boolean }>(page, "store.get('canvas-terminal-hub')")).toMatchObject({ float: true });
      await page.reload({ waitUntil: 'load' });
      await ready(page);
      expect(await js<boolean>(page, 'HUB.float&&!hubOn()&&strip.parentElement===surface')).toBe(true);
      await reset(page);
      expect(errors).toEqual([]);
    },
  ],
  [
    'Nova off and no windows: no dock and no reserve; Nova off with windows: the wing alone, docked',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, 'SET.nova=false;applySettings()');
      await expect.poll(() => js<boolean>(page, 'HUB.core.hidden')).toBe(true);
      expect(await js<boolean>(page, 'hubOn()')).toBe(true);
      // no windows: renderStrip hides the bar, the dock goes
      await js(page, "for(const t of tiles)t.el.style.display='none';window.__keep=tiles.splice(0);renderStrip()");
      expect(await js<boolean>(page, 'hubOn()')).toBe(false);
      expect(await js<number>(page, 'hubReserve()')).toBe(0);
      await js(page, "tiles.push(...window.__keep);for(const t of tiles)t.el.style.display='';renderStrip()");
      await js(page, 'SET.nova=true;applySettings()');
      await expect.poll(() => js<boolean>(page, 'hubOn()&&!HUB.core.hidden')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
];

/*
 * The windows wing (Task 3): Layouts and Drift as icon buttons (their names in the tooltip), the wing fits itself
 * (smaller buttons, then the glyph and the number only, then the last buttons behind "+N"), Dock size, Float the bar
 * from the wing's menu or by dragging the grip up, the demo's cockpit pills after the window buttons, and one toast on
 * the first start after the update for people who used Helm before.
 */
const wing: [string, Body][] = [
  [
    'Layouts is an icon button that opens the layouts menu upward, Drift an icon that toggles Drift',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      const lay = page.locator('#hub .lay-btn');
      await expect(lay).toBeVisible();
      expect(await lay.getAttribute('title')).toMatch(/^Layouts/);
      await lay.click();
      const menu = page.locator('.menu.on');
      await expect(menu).toBeVisible();
      expect(await menu.locator('.mi .nm').allTextContents()).toEqual(['Grid', 'Side by side', 'Stacked', 'Cascade', 'Focus front window']);
      const up = await js<{ mb: number; lt: number }>(page, "({mb:document.querySelector('.menu.on').getBoundingClientRect().bottom,lt:document.querySelector('#hub .lay-btn').getBoundingClientRect().top})");
      expect(up.mb).toBeLessThanOrEqual(up.lt);
      await js(page, 'closeMenu(true)');
      // Drift: the icon only in the wing, its name in the tooltip
      const d = await js<{ text: string; title: string; w: number }>(page, "(()=>{const b=document.querySelector('#hub #drift-btn');return{text:getComputedStyle(b).fontSize,title:b.title,w:b.getBoundingClientRect().width}})()");
      expect(d.text).toBe('0px');
      expect(d.title).toMatch(/^Drift/);
      await page.locator('#hub #drift-btn').click();
      await expect.poll(() => js<boolean>(page, '!!DR?.on')).toBe(true);
      await page.locator('#hub #drift-btn').click();
      await expect.poll(() => js<boolean>(page, '!DR?.on')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'twelve windows on a 1280 px board: the wing scales, drops labels, then puts the rest under +N; the hub stays centered and the wing never overlaps it',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      const order0 = await js<number>(page, 'hkOrder().length');
      await js(page, `(()=>{const bw=board.clientWidth;window.__bw=bw;return 1})()`);
      // a 1280 px board: the board is the surface, so narrow the surface's own width
      await js(page, "surface.style.flex='none';surface.style.width='1280px';true");
      await js(page, "for(let i=0;i<12;i++)newTerm();true");
      await expect.poll(() => js<number>(page, 'hkOrder().length')).toBe(order0 + 12);
      await expect.poll(() => js<boolean>(page, '!!HUB.over&&!HUB.over.hidden')).toBe(true);
      const g = await js<{ ss: number; short: boolean; n: number; text: string; hub: number; board: number; wingR: number; hubL: number; order: boolean }>(
        page,
        `(()=>{const h=HUB.core.getBoundingClientRect(),b=board.getBoundingClientRect(),w=strip.getBoundingClientRect();
          const vis=[...strip.querySelectorAll('.items button')].filter(x=>!x.hidden);
          return{ss:+getComputedStyle(strip).getPropertyValue('--ss'),short:strip.classList.contains('short'),n:HUB.overList.length,text:HUB.over.textContent,
            hub:h.left+h.width/2,board:b.left+board.clientWidth/2,wingR:Math.max(...vis.map(x=>x.getBoundingClientRect().right),w.left),hubL:h.left,
            order:[...strip.querySelectorAll('.items button')].every((x,i)=>hkOrder()[i]===x._tile)}})()`,
      );
      expect(g.ss).toBeLessThanOrEqual(0.76);
      expect(g.short).toBe(true);
      expect(g.n).toBeGreaterThan(0);
      expect(g.text).toBe('+' + g.n);
      expect(Math.abs(g.hub - g.board)).toBeLessThanOrEqual(1);
      expect(g.wingR).toBeLessThanOrEqual(g.hubL);
      expect(g.order).toBe(true);
      // the +N menu lists the hidden windows; a pick jumps there
      await page.locator('#hub .hub-over').click();
      const rows = page.locator('.menu.on .mi');
      await expect(rows).toHaveCount(g.n);
      const last = await js<string>(page, 'HUB.overList.at(-1).label');
      await rows.nth(g.n - 1).click();
      await expect.poll(() => js<string>(page, 'front?.label')).toBe(last);
      await js(page, "for(const t of tiles.slice(-12))closeTile(t);surface.style.flex='';surface.style.width='';true");
      await expect.poll(() => js<boolean>(page, '!HUB.over||HUB.over.hidden')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'right-click on the wing: the bar menu with Float the bar and Dock size; Dock size Large makes the buttons larger (--ss up to 1.15) and is kept',
    async (page, errors, w) => {
      await ready(page);
      await reset(page);
      // the demo's windows and its labelled pills need a wide board for Large to fit without the overflow's shrink
      const vp = page.viewportSize();
      if (w === 'demo') await page.setViewportSize({ width: 2560, height: 1200 });
      const ssOf = () => js<number>(page, "+getComputedStyle(strip).getPropertyValue('--ss')");
      const ssM = await ssOf();
      await page.locator('#hub #strip .items button').first().click({ button: 'right' });
      await expect(page.locator('.menu.on')).toHaveCount(1);
      const names = await page.locator('.menu.on .mi .nm').allTextContents();
      expect(names).toContain('Float the bar');
      expect(names).toEqual(expect.arrayContaining(['Dock size: Small', 'Dock size: Normal', 'Dock size: Large']));
      expect(names).not.toContain('Dock to the edge');
      await page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: /^Dock size: Large$/ }) }).click();
      // larger than Normal: 1.15, or as close as the wing's room allows (the overflow's shrink)
      await expect.poll(ssOf).toBeGreaterThan(ssM);
      expect(await ssOf()).toBeLessThanOrEqual(1.15);
      if (w === 'app') expect(await ssOf()).toBe(1.15);
      expect(await js<{ size: string }>(page, "store.get('canvas-terminal-hub')")).toMatchObject({ size: 'l' });
      await js(page, "hubSize('m')");
      // floating: the bar's menu offers Dock to the edge instead
      await js(page, "hubSet(true,'menu')");
      await js(page, "stripMenu(null,300,300)");
      await expect(page.locator('.menu.on')).toHaveCount(1);
      const fl = await page.locator('.menu.on .mi .nm').allTextContents();
      expect(fl).toContain('Dock to the edge');
      expect(fl).not.toContain('Float the bar');
      await page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: /^Dock to the edge$/ }) }).click();
      await expect.poll(() => js<boolean>(page, 'hubOn()')).toBe(true);
      if (w === 'demo' && vp) await page.setViewportSize(vp);
      expect(errors).toEqual([]);
    },
  ],
  [
    'dragging the grip up 24 px floats the bar',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      const g = (await page.locator('#hub #strip .handle').boundingBox())!;
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 - 30, { steps: 6 });
      await page.mouse.up();
      await expect.poll(() => js<boolean>(page, 'HUB.float')).toBe(true);
      expect(await js<boolean>(page, "strip.parentElement===surface&&strip.classList.contains('placed')")).toBe(true);
      await reset(page);
      expect(errors).toEqual([]);
    },
  ],
  [
    'the first start in docked mode shows the toast once',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, 'HUB.noted=false;hubSave();window.__oo=ONB_OLD;ONB_OLD=true;window.__taps=[];TOAST_TAPS.add(window.__taps);hubNote();true');
      await expect(page.locator('#toast.on')).toHaveText('The bar, Nova and her chips are now one dock at the bottom. Right-click it to float the bar.');
      expect(await js<{ noted: boolean }>(page, "store.get('canvas-terminal-hub')")).toMatchObject({ noted: true });
      await js(page, "window.__taps.length=0;hubNote();true");
      expect(await js<string[]>(page, 'window.__taps')).toEqual([]);
      await js(page, 'TOAST_TAPS.delete(window.__taps);ONB_OLD=window.__oo;true');
      expect(errors).toEqual([]);
    },
  ],
];
const wingDemo: [string, Body][] = [
  [
    'demo: the cockpit pills sit in the left wing after the window buttons',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      const p = await js<{ inWing: boolean; after: boolean; beforeFiles: boolean }>(
        page,
        `(()=>{const p=document.querySelector('#ck-pills'),bs=[...strip.querySelectorAll('.items button')].filter(b=>!b.hidden),pr=p.getBoundingClientRect(),
          last=bs.at(-1).getBoundingClientRect(),d=document.querySelector('#drift-btn').getBoundingClientRect();
          return{inWing:HUB.wingL.contains(p),after:pr.left>=last.right-1,beforeFiles:pr.right<=d.left+1}})()`,
      );
      expect(p).toEqual({ inWing: true, after: true, beforeFiles: true });
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });

test.describe('Nova hub: the frame (app)', { tag: ['@app', '@hub', '@windows'] }, () => {
  for (const [name, body] of frame) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova hub: the frame (demo)', { tag: ['@demo', '@hub', '@windows'] }, () => {
  for (const [name, body] of frame) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});

test.describe('Nova hub: the wing (app)', { tag: ['@app', '@hub', '@windows'] }, () => {
  for (const [name, body] of wing) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova hub: the wing (demo)', { tag: ['@demo', '@hub', '@windows'] }, () => {
  for (const [name, body] of [...wing, ...wingDemo]) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
