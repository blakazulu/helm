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
      // the +N lists no closed window and the wing fits again (the demo at 1280 px may keep one window there: Cockpit
      // keeps its word)
      await expect.poll(() => js<boolean>(page, '(!HUB.over||HUB.over.hidden||HUB.overList.length<=1&&HUB.overList.every(t=>tiles.includes(t)))&&strip.offsetWidth<=hubWingMax()+.5')).toBe(true);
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

/*
 * Nova at rest in the hub (Task 4): docked, with "Show Nova on the board" off, her own canvases sit in the hub
 * button (a 96 px box at the default size, NOVA_HUB_N dots), #nova stays hidden, so her effects play their hidden
 * variants at the hub (novaBtnPt is the hub). Ctrl+Shift+Y flies her between the board and the hub. Floating mode
 * keeps today's meaning. Under automation she starts out of sight (NOVA.auto); novaShow lifts that gate.
 */
async function novaAt(page: Page, shown: boolean) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await js(page, `(()=>{closePrefs(true);if(NOVA.demo)novaDemo();novaMic(false);novaShow(${shown});novaSetState('resting');return 1})()`);
  await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 5_000 }).toBe(shown ? 'board' : 'hub');
}
/** Replaces novaOnTalk with a spy that only notes how it was called. */
const spyTalk = (page: Page) => js(page, "(()=>{window.__talk=[];if(!window.__talkO)window.__talkO=novaOnTalk;novaOnTalk=(w,v)=>{window.__talk.push(v)};return 1})()");
const unspyTalk = (page: Page) => js(page, '(()=>{if(window.__talkO){novaOnTalk=window.__talkO;window.__talkO=null}return 1})()');

const rest: [string, Body][] = [
  [
    'with Show Nova on the board off, Nova rests in the hub: a 96 px box (at the default size) centered on the hub, 1,200 dots drawn, no drag, the wheel does nothing',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await novaAt(page, false);
      const b = await js<{ parent: boolean; hidden: boolean; w: number; box: number; dx: number; dy: number }>(
        page,
        "(()=>{const c=NOVA.cv.getBoundingClientRect(),p=hubPt();return{parent:NOVA.cv.parentNode===HUB.core&&NOVA.tv.parentNode===HUB.core,hidden:NOVA.el.hidden,w:Math.round(c.width),box:novaHubBox(),dx:c.left+c.width/2-p.x,dy:c.top+c.height/2-p.y}})()",
      );
      expect(b.parent).toBe(true);
      expect(b.hidden).toBe(true);
      // 96 px at the default text size, scaled as the dock
      expect(b.box).toBe(await js<number>(page, 'Math.round(96*SET.size/13)'));
      expect(Math.abs(b.w - b.box)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.dx)).toBeLessThanOrEqual(1);
      expect(Math.abs(b.dy)).toBeLessThanOrEqual(1);
      await expect.poll(() => js<number>(page, 'Math.round(NOVA.geo.share*NOVA_N)')).toBe(1200);
      expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
      // the wheel over the hub leaves the size she wants on the board as it was
      const want = await js<number>(page, 'NOVA.want');
      const p = await js<{ x: number; y: number }>(page, 'hubPt()');
      await page.mouse.move(p.x, p.y);
      await page.mouse.wheel(0, -400);
      await page.mouse.wheel(0, 400);
      expect(await js<number>(page, 'NOVA.want')).toBe(want);
      // a drag on the hub does not move her or the dock
      const before = await rect(page);
      await page.mouse.down();
      await page.mouse.move(p.x - 120, p.y - 160, { steps: 6 });
      await page.mouse.up();
      expect(await js<string>(page, 'novaHubState()')).toBe('hub');
      expect(await rect(page)).toEqual(before);
      expect(errors).toEqual([]);
    },
  ],
  [
    'a click on the hub starts a talk as NOVA AI does; while the microphone is on the hub has the red ring and the NOVA label, never the swarm in red',
    async (page, errors, w) => {
      await ready(page);
      await reset(page);
      await novaAt(page, false);
      if (w === 'demo') {
        await page.locator('#hub .hub').click();
        await expect.poll(() => js<boolean>(page, '!!NOVA.demo')).toBe(true);
      } else {
        await spyTalk(page);
        try {
          await page.locator('#hub .hub').click();
          expect(await js<string[]>(page, 'window.__talk')).toEqual(['hub']);
        } finally {
          await unspyTalk(page);
        }
        await js(page, 'novaMic(true)');
      }
      expect(await js<boolean>(page, "HUB.core.classList.contains('out')")).toBe(true);
      // no swarm in the hub: its canvases faded out (or, in a talk, risen out of it with Nova: nova-hub-rise.spec.ts)
      await expect.poll(() => js<boolean>(page, "(c=>!c||getComputedStyle(c).opacity==='0')(HUB.core.querySelector('canvas'))")).toBe(true);
      // the label fades in (a transition)
      await expect.poll(() => js<string>(page, "getComputedStyle(HUB.core.querySelector('.hl')).opacity")).not.toBe('0');
      // her color stays a state's color (the red is only the ring)
      expect(await js<boolean>(page, 'NOVA.col[1]>100')).toBe(true);
      await js(page, '(()=>{if(NOVA.demo)novaDemo();novaMic(false);return 1})()');
      await expect.poll(() => js<boolean>(page, "HUB.core.classList.contains('out')")).toBe(false);
      expect(errors).toEqual([]);
    },
  ],
  [
    'Ctrl+Shift+Y flies Nova from the hub to the board and back with the gather flight; Show Nova on the board follows',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await novaAt(page, false);
      await page.keyboard.press('Control+Shift+KeyY');
      expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-fly')")).toBe(true);
      // the flight starts at the hub
      expect(await js<number>(page, '(p=>Math.hypot(NOVA.fly.bx-p.x,NOVA.fly.by-p.y))(hubPt())')).toBeLessThan(1);
      await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 5_000 }).toBe('board');
      expect(await js<boolean>(page, 'SET.novaShow!==false')).toBe(true);
      expect(await js<boolean>(page, 'NOVA.cv.parentNode===NOVA.el')).toBe(true);
      // her board size came back (never the hub's box)
      expect(await js<boolean>(page, 'NOVA.size>=Math.min(NOVA_MIN,NOVA.want)&&NOVA.size!==novaHubBox()')).toBe(true);
      await page.keyboard.press('Control+Shift+KeyY');
      expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-fly')")).toBe(true);
      await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 5_000 }).toBe('hub');
      expect(await js<boolean>(page, 'SET.novaShow===false')).toBe(true);
      expect(await js<number>(page, "document.querySelectorAll('canvas.nova-fly').length")).toBe(0);
      expect(errors).toEqual([]);
    },
  ],
  [
    'with Nova on the board the hub shows the gold ring and its label with no swarm, and a click talks',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await novaAt(page, true);
      expect(await js<boolean>(page, "HUB.core.classList.contains('nova-out')&&!HUB.core.querySelector('canvas')")).toBe(true);
      expect(await js<string>(page, "getComputedStyle(HUB.core.querySelector('.hl')).opacity")).not.toBe('0');
      await spyTalk(page);
      try {
        await page.locator('#hub .hub').click();
        expect(await js<string[]>(page, 'window.__talk')).toEqual(['hub']);
      } finally {
        await unspyTalk(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'effects at rest play their hidden variants at the hub: a close lands its dots on the hub, a failure rings the hub',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await novaAt(page, false);
      await js(page, 'newTerm()');
      await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='term').length")).toBeGreaterThan(1);
      // a shell still starting would make the close ask first
      await expect.poll(() => js<string>(page, 'front.state'), { timeout: 20_000 }).toBe('idle');
      const wid = await js<string>(page, "front.wid");
      expect(await js(page, `novaRunTool('helm_action',{id:'win.close',window:[${JSON.stringify(wid)}]})`)).toEqual({ ok: true });
      expect(await js<string | null>(page, "NOVA.fx?.kind==='close'?NOVA.fx.from:null")).toBe('button');
      expect(await js<number>(page, '(p=>Math.hypot(NOVA.fx.N.x-p.x,NOVA.fx.N.y-p.y))(hubPt())')).toBeLessThan(1);
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
      expect(await js<string>(page, 'novaHubState()')).toBe('hub');
      expect(await js<string | null>(page, "novaFail('tool')")).toBe('button');
      expect(await js<boolean>(page, "HUB.core.classList.contains('fail')&&!NOVA.btn.classList.contains('fail')")).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'floating mode keeps today\'s meaning: Show Nova on the board off hides her into NOVA AI',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await novaAt(page, false);
      await js(page, "hubSet(true,'menu')");
      await expect.poll(() => js<string>(page, 'novaHubState()')).toBe('hidden');
      expect(await js<boolean>(page, 'NOVA.cv.parentNode===NOVA.el&&NOVA.el.hidden')).toBe(true);
      expect(await js<boolean>(page, '(b=>{const r=NOVA.btn.getBoundingClientRect();return Math.abs(b.x-(r.left+r.width/2))<1})(novaBtnPt())')).toBe(true);
      await js(page, "hubSet(false,'menu')");
      await expect.poll(() => js<string>(page, 'novaHubState()')).toBe('hub');
      expect(errors).toEqual([]);
    },
  ],
];

test.describe('Nova hub: Nova at rest (app)', { tag: ['@app', '@hub', '@nova'] }, () => {
  for (const [name, body] of rest) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova hub: Nova at rest (demo)', { tag: ['@demo', '@hub', '@nova'] }, () => {
  for (const [name, body] of rest) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});

/*
 * Task 7: the cockpit and What Nova did end 12 px above the dock while it is docked (question 11) and where they always
 * did when the bar floats; the key tips' legend sits above the dock; see_helm names the hub, its wing buttons and chips.
 */
/** A box's bottom against the dock's top (docked) or the board's bottom (floating), in page px. */
const panelEdge = (page: Page, sel: string) =>
  js<{ bottom: number; hubTop: number; boardBottom: number }>(page, `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
    return{bottom:r.bottom,hubTop:hubOn()?HUB.el.getBoundingClientRect().top:NaN,boardBottom:board.getBoundingClientRect().bottom};})()`);
const panels: [string, Body][] = [
  [
    'the cockpit and What Nova did end 12 px above the dock in docked mode and at the board\'s bottom when floating',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      try {
        await js(page, '(()=>{ckPanel(true,true);ndOpen();return 1})()');
        await expect.poll(() => js<boolean>(page, "!!ND.el&&!ND.el.classList.contains('pre')&&document.getElementById('ck-panel').classList.contains('on')")).toBe(true);
        // (both slide in: measured once they stand still)
        for (const sel of ['#ck-panel', 'aside.nd'])
          await expect.poll(async () => { const e = await panelEdge(page, sel); return Math.abs(Math.round(e.hubTop - 12 - e.bottom)); }, { message: `${sel} docked` }).toBe(0);
        // the cockpit is placed in #app, whose bottom is 12 px under the board's: 12 + the dock + 12
        expect(await js<string>(page, "getComputedStyle(document.getElementById('ck-panel')).bottom")).toBe(`${await js<number>(page, 'hubReserve()+24')}px`);
        await js(page, "hubSet(true,'menu');1");
        for (const sel of ['#ck-panel', 'aside.nd'])
          await expect.poll(async () => { const e = await panelEdge(page, sel); return Math.abs(Math.round(e.boardBottom - e.bottom)); }, { message: `${sel} floating` }).toBe(0);
      } finally {
        await js(page, "(()=>{ndClose();ckPanel(false,true);hubSet(false,'menu');return 1})()");
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'holding Ctrl shows the window numbers on the wing\'s buttons and the legend above the dock and its hub',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      try {
        await js(page, 'keyTipsShow();1');
        await expect.poll(() => js<number>(page, "document.querySelectorAll('#keytips .keytip').length")).toBeGreaterThan(0);
        // window 1's number sits on its button in the wing (on its top edge)
        expect(
          await js<boolean>(page, `(()=>{const b=strip.querySelector('.items [data-key="win.jump"][data-key-n="1"]');if(!b||!HUB.wingL.contains(b))return false;const r=b.getBoundingClientRect(),
            t=[...document.querySelectorAll('#keytips .keytip')].find(e=>e.dataset.k==='win.jump'&&e.dataset.n==='1');return !!t&&Math.abs(parseFloat(t.style.left)-(r.left+r.width/2))<1;})()`),
        ).toBe(true);
        // the legend: centered on the dock, its bottom 16 px above the hub button's top (it rises over the dock)
        const g = await js<{ cx: number; bottom: number; hcx: number; top: number }>(
          page,
          "(()=>{const l=document.querySelector('#keytips .kt-leg').getBoundingClientRect(),h=HUB.el.getBoundingClientRect();return{cx:l.left+l.width/2,bottom:l.bottom,hcx:h.left+h.width/2,top:h.top}})()",
        );
        expect(Math.abs(g.cx - g.hcx)).toBeLessThanOrEqual(1);
        await expect.poll(() => js<number>(page, "(()=>{const l=document.querySelector('#keytips .kt-leg').getBoundingClientRect();return Math.round(Math.min(HUB.el.getBoundingClientRect().top,HUB.core.getBoundingClientRect().top)-16-l.bottom)})()")).toBe(0);
      } finally {
        await js(page, 'keyTipsHide(true);1');
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'see_helm lists the hub\'s wing buttons and chips; use_helm never presses Float the bar',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, "(()=>{nsReg('__h',{title:'Hub test',icon:'',color:'var(--gold)',w:300,label:()=>'Hubchip',tip:()=>'Hub test chip',meta:()=>'m',body:b=>{b.textContent='body'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>'Test'});nsChip('__h',{asked:true});return 1})()");
      try {
        const a = await js<string>(page, "Promise.resolve(novaRunTool('see_helm',{where:'bar'})).then(r=>JSON.stringify(r))");
        expect(a).toContain('Nova hub');
        // a window button of the wing and the chip in the right wing are listed
        expect(a).toContain('window bar');
        expect(a).toContain('Hub test chip');
        // Float the bar is refused for Nova, from the bar's own menu
        await js(page, "(()=>{stripMenu(null);return 1})()");
        await expect(page.locator('.menu.on [data-mid="hub.float"]')).toBeVisible();
        expect(await js<boolean>(page, "NOVA_PRESS_NEVER.some(r=>document.querySelector('.menu.on [data-mid=\"hub.float\"]').matches(r.sel))")).toBe(true);
      } finally {
        await js(page, "(()=>{closeMenu(true);const c=NS.chips.get('__h');c?.btn.remove();NS.chips.delete('__h');delete NS_KINDS.__h;NS.S.order=NS.S.order.filter(k=>k!=='__h');nsRender();return 1})()");
      }
      expect(errors).toEqual([]);
    },
  ],
];

test.describe('Nova hub: the panels, key tips and see_helm (app)', { tag: ['@app', '@hub', '@cockpit', '@hotkeys', '@nova'] }, () => {
  for (const [name, body] of panels) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova hub: the panels, key tips and see_helm (demo)', { tag: ['@demo', '@hub', '@cockpit', '@hotkeys', '@nova'] }, () => {
  for (const [name, body] of panels) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
