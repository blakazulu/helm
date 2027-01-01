import type { Page } from '@playwright/test';
import { clickBarButton, expect, test } from '../fixtures';
import { mute } from '../fixtures/mute';

/*
 * The Nova AI hub (round 73 C, mockups/round73/c-nova-hub.html): the bar, Nova AI and her chips become one dock seated on
 * the board's bottom edge, centered on the board (the user's answer to the spec's question 8). Its left wing is
 * today's bar (#strip moved in, so every bar function keeps working), the hub in the middle is Nova AI's button, the
 * right wing holds her chips. Fill, the layouts and the clamps end at the dock's top (question 10). The bar never
 * floats (the user, 2026-12-14); the dock's place (left, center, right) is nova-hub-position.spec.ts. With Nova AI off and
 * no windows there is no dock and no reserve. Both worlds.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  // Nova fades in at the start: nothing counts as visible, and the dock may still move, until that is over
  await expect.poll(() => js<string>(page, 'getComputedStyle(surface).opacity')).toBe('1');
}
/** Starts a test docked, with Nova AI on and nothing open over the board. */
async function reset(page: Page) {
  await js(page, "(()=>{closeMenu(true);if(SET.nova===false){SET.nova=true;applySettings();}if(HUB.pos!=='c')hubPosSet('c','menu');return 1})()");
  await expect.poll(() => js<boolean>(page, 'hubOn()')).toBe(true);
}
const rect = (page: Page) => js<{ l: number; t: number; w: number; h: number; bw: number; bh: number; mid: number }>(page, '({...hubRect(),bw:board.clientWidth,bh:board.clientHeight,mid:innerWidth/2-board.getBoundingClientRect().left})');
/** Dock: Center's middle in board px: the window's middle, kept so the dock stays 8 px inside the board (the user, 2026-12-16) */
const midFor = (r: { w: number; bw: number; mid: number }) => {
  const lo = 8 + r.w / 2, hi = r.bw - 8 - r.w / 2;
  return lo > hi ? r.bw / 2 : Math.min(hi, Math.max(lo, r.mid));
};

const frame: [string, Body][] = [
  [
    'docked by default: #strip sits inside #hub, the dock touches the board\'s bottom edge and is centered on the window (inside the board)',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      expect(await js<boolean>(page, "!!document.querySelector('#hub #strip')")).toBe(true);
      await expect(page.locator('#hub')).toBeVisible();
      const r = await rect(page);
      expect(Math.abs(r.t + r.h - r.bh)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.l + r.w / 2 - midFor(r))).toBeLessThanOrEqual(1);
      expect(await js<number>(page, 'hubReserve()')).toBe(Math.round(r.h));
      // the hub button sits in the middle and rises over the dock's top edge
      const hb = await js<{ cx: number; top: number; dockTop: number; label: string }>(
        page,
        "(()=>{const b=HUB.core.getBoundingClientRect(),d=HUB.el.getBoundingClientRect();return{cx:b.left+b.width/2-(d.left+d.width/2),top:b.top,dockTop:d.top,label:HUB.core.getAttribute('aria-label')}})()",
      );
      expect(Math.abs(hb.cx)).toBeLessThanOrEqual(1);
      expect(hb.top).toBeLessThan(hb.dockTop);
      expect(hb.label).toMatch(/^Nova AI\. Click to talk/);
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
      await clickBarButton(page, `tiles[${first}]`);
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
    'Nova AI off and no windows: the dock keeps only the Drift pill; Nova AI off with windows: the wing alone, docked',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, 'SET.nova=false;applySettings()');
      await expect.poll(() => js<boolean>(page, 'HUB.core.hidden')).toBe(true);
      expect(await js<boolean>(page, 'hubOn()')).toBe(true);
      // no windows: the bar is the empty dock's Drift pill (round 78 C), so the dock stays
      await js(page, "for(const t of tiles)t.el.style.display='none';window.__keep=tiles.splice(0);renderStrip()");
      expect(await js<boolean>(page, 'hubOn()&&strip.classList.contains("empty")&&!strip.hidden')).toBe(true);
      expect(await js<number>(page, 'hubReserve()')).toBeGreaterThan(0);
      await js(page, "tiles.push(...window.__keep);for(const t of tiles)t.el.style.display='';renderStrip()");
      await js(page, 'SET.nova=true;applySettings()');
      await expect.poll(() => js<boolean>(page, 'hubOn()&&!HUB.core.hidden')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
];

/*
 * The windows wing (Task 3): Layouts and Drift as icon buttons (their names in the tooltip), the wing fits itself
 * (smaller buttons, then the glyph and the number only, then the last buttons behind "+N"), Dock size and Dock place
 * from the wing's menu, the demo's cockpit pills after the window buttons, and one toast on
 * the first start after the update for people who used Nova before.
 */
const wing: [string, Body][] = [
  [
    'Layouts is an icon button that opens the layouts menu upward, Drift an icon that starts the race',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      const lay = page.locator('#hub .lay-btn');
      await expect(lay).toBeVisible();
      expect(await lay.getAttribute('data-tip')).toMatch(/^Layouts/);
      await lay.click();
      const menu = page.locator('.menu.on');
      await expect(menu).toBeVisible();
      expect(await menu.locator('.mi .nm').allTextContents()).toEqual(['Grid', 'Side by side', 'Stacked', 'Cascade', 'Focus front window', 'Free: windows stay put']);
      const up = await js<{ mb: number; lt: number }>(page, "({mb:document.querySelector('.menu.on').getBoundingClientRect().bottom,lt:document.querySelector('#hub .lay-btn').getBoundingClientRect().top})");
      expect(up.mb).toBeLessThanOrEqual(up.lt);
      await js(page, 'closeMenu(true)');
      // Drift: the icon only, the first thing at Nova AI's right, its name in the tooltip
      expect(await js<boolean>(page, "(d=>HUB.wingR.firstElementChild===d&&d.getBoundingClientRect().left>=HUB.core.getBoundingClientRect().right-1)(document.querySelector('#drift-btn'))")).toBe(true);
      const d = await js<{ text: string; title: string; w: number }>(page, "(()=>{const b=document.querySelector('#hub #drift-btn');return{text:getComputedStyle(b).fontSize,title:b.dataset.tip,w:b.getBoundingClientRect().width}})()");
      expect(d.text).toBe('0px');
      expect(d.title).toMatch(/^Drift/);
      await mute(page);
      await js(page, 'DR.test=true');
      await page.locator('#hub #drift-btn').click();
      await expect.poll(() => js<boolean>(page, '!!DR?.up')).toBe(true);
      // the race covers the button now: the shortcut leaves it
      await page.keyboard.press('Control+Shift+KeyG');
      await expect.poll(() => js<boolean>(page, '!DR?.on')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'twelve windows on a 1280 px board: every window button keeps its name, the rest wait behind one button that lists them with what they do; the hub stays centered and the wing never overlaps it',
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
      const g = await js<{ ss: number; names: boolean; n: number; text: string; tip: string; hub: number; board: number; wingR: number; hubL: number; order: boolean }>(
        page,
        `(()=>{const h=HUB.core.getBoundingClientRect(),b=board.getBoundingClientRect(),w=strip.getBoundingClientRect();
          const vis=[...strip.querySelectorAll('.items button')].filter(x=>!x.hidden);
          return{ss:+getComputedStyle(strip).getPropertyValue('--ss'),names:vis.length>0&&vis.every(b=>b.lastChild.offsetWidth>0),n:HUB.overList.length,text:HUB.over.querySelector('.n').textContent,tip:HUB.over.dataset.tip,
            hub:h.left+h.width/2,board:(()=>{const d=HUB.el.getBoundingClientRect(),lo=b.left+8+d.width/2,hi=b.left+board.clientWidth-8-d.width/2;return lo>hi?b.left+board.clientWidth/2:Math.min(hi,Math.max(lo,innerWidth/2));})(),wingR:Math.max(...vis.map(x=>x.getBoundingClientRect().right),w.left),hubL:h.left,
            order:[...strip.querySelectorAll('.items button')].every((x,i)=>[STRIP_LEAD,...hkOrder().filter(t=>t!==STRIP_LEAD)][i]===x._tile)}})()`,
      );
      expect(g.ss).toBeLessThanOrEqual(0.9);
      expect(g.names).toBe(true);
      expect(g.n).toBeGreaterThan(0);
      expect(g.text).toBe(g.n + ' more');
      expect(g.tip).toBe(g.n + ' more windows');
      // one of them waits for the user: the button says it
      await js(page, "(t=>{t.aiSt='waiting';ckDot(t);})(HUB.overList[0])");
      await expect(page.locator('#hub .hub-over')).toHaveClass(/\bwaiting\b/);
      expect(await js<string>(page, 'HUB.over.dataset.tip')).toMatch(/^\d+ more windows, 1 waits for you$/);
      expect(Math.abs(g.hub - g.board)).toBeLessThanOrEqual(1);
      expect(g.wingR).toBeLessThanOrEqual(g.hubL);
      expect(g.order).toBe(true);
      // its menu lists the hidden windows; a pick jumps there
      await page.locator('#hub .hub-over').click();
      const rows = page.locator('.menu.on .mi');
      await expect(rows).toHaveCount(g.n);
      await expect(rows.first()).toContainText('Waits for you');
      await js(page, "(t=>{t.aiSt='';ckDot(t);})(HUB.overList[0])");
      const last = await js<string>(page, 'HUB.overList.at(-1).label');
      await rows.nth(g.n - 1).click();
      await expect.poll(() => js<string>(page, 'front?.label')).toBe(last);
      await js(page, "for(const t of tiles.slice(-12))closeTile(t);surface.style.flex='';surface.style.width='';true");
      // the +N lists no closed window and the wing fits again (the demo at 1280 px may keep two windows there: Cockpit
      // and the windows keep their words)
      await expect.poll(() => js<boolean>(page, '(!HUB.over||HUB.over.hidden||HUB.overList.length<=2&&HUB.overList.every(t=>tiles.includes(t)))&&strip.offsetWidth<=hubWingMax()+.5')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'right-click on the wing: the bar menu with Dock size and Dock place (no Float the bar); Dock size Large makes the buttons larger (--ss up to 1.15) and is kept',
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
      // the dock's size and position are inner menus (the user, 2026-12-20), not flat items
      expect(names).toEqual(expect.arrayContaining(['Dock size', 'Dock position']));
      expect(names.some((n) => n.startsWith('Dock: ') || n.startsWith('Dock size: '))).toBe(false);
      expect(names).not.toContain('Float the bar');
      expect(names).not.toContain('Dock to the edge');
      expect(names).not.toContain('Reset bar position');
      await page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: /^Dock size$/ }) }).click();
      await expect(page.locator('.menu.on')).toHaveCount(2);
      expect(await page.locator('.menu.on').last().locator('.mi .nm').allTextContents()).toEqual(['Small', 'Normal', 'Large']);
      await page.locator('.menu.on').last().locator('.mi', { has: page.locator('.nm', { hasText: /^Large$/ }) }).click();
      // never smaller than Normal: 1.15, or as close as the wing's room allows (the overflow's shrink walks one ladder for
      // every size, so a crowded wing may land Large on Normal's step)
      await expect.poll(async () => (await js<{ size?: string } | null>(page, "store.get('canvas-terminal-hub')"))?.size).toBe('l');
      expect(await ssOf()).toBeGreaterThanOrEqual(ssM);
      expect(await ssOf()).toBeLessThanOrEqual(1.15);
      // 1.15 unless the wing has no room for it (the windows earlier tests left on the board): then the overflow's shrink
      // holds it below
      if (w === 'app' && (await ssOf()) !== 1.15)
        expect(await js<boolean>(page, "(()=>{const o=strip.style.getPropertyValue('--ss');strip.style.setProperty('--ss','1.150');strip.classList.add('fit');const full=strip.offsetWidth>hubWingMax()+.5;strip.classList.remove('fit');strip.style.setProperty('--ss',o);return full})()")).toBe(true);
      expect(await js<{ size: string }>(page, "store.get('canvas-terminal-hub')")).toMatchObject({ size: 'l' });
      await js(page, "hubSize('m')");
      if (w === 'demo' && vp) await page.setViewportSize(vp);
      expect(errors).toEqual([]);
    },
  ],
  [
    'the first start in docked mode shows the toast once',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, 'HUB.noted=false;hubSave();window.__oo=ONB_OLD;ONB_OLD=true;window.__taps=[];TOAST_TAPS.add(window.__taps);hubNote();true');
      await expect(page.locator('#toast.on')).toHaveText('The bar, Nova AI and her chips are now one dock at the bottom. Right-click it to move it left, center or right.');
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

test.describe('Nova AI hub: the frame (app)', { tag: ['@app', '@hub', '@windows'] }, () => {
  for (const [name, body] of frame) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova AI hub: the frame (demo)', { tag: ['@demo', '@hub', '@windows'] }, () => {
  for (const [name, body] of frame) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});

test.describe('Nova AI hub: the wing (app)', { tag: ['@app', '@hub', '@windows'] }, () => {
  for (const [name, body] of wing) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova AI hub: the wing (demo)', { tag: ['@demo', '@hub', '@windows'] }, () => {
  for (const [name, body] of [...wing, ...wingDemo]) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});

/*
 * Nova AI at rest in the hub (Task 4): docked, with "Show Nova AI on the board" off, her own canvases sit in the hub
 * button (a 96 px box at the default size, NOVA_HUB_N dots), #nova stays hidden, so her effects play their hidden
 * variants at the hub (novaBtnPt is the hub). Ctrl+Shift+Y flies her between the board and the hub. Under automation she starts out of sight (NOVA.auto); novaShow lifts that gate.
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
    'with Show Nova AI on the board off, Nova AI rests in the hub: a 96 px box (at the default size) centered on the hub, 1,200 dots drawn, the wheel does nothing',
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
      // a drag out of the hub puts her on the board (nova-hub-drag.spec.ts); the dock stays where it is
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
      // risen out of the hub with Nova AI (nova-hub-rise.spec.ts): the label fades in (a transition); still in the hub (the
      // user, 2026-12-14: hidden mid-talk she rests there) the red ring never hides her and the label stays out
      await expect
        .poll(() => js<string>(page, "(()=>{const c=HUB.core.querySelector('canvas'),l=getComputedStyle(HUB.core.querySelector('.hl')).opacity;return c?(getComputedStyle(c).opacity==='1'&&l==='0'?'in':'bad'):(l!=='0'?'out':'bad')})()"))
        .not.toBe('bad');
      // her color stays a state's color (the red is only the ring)
      expect(await js<boolean>(page, 'NOVA.col[1]>100')).toBe(true);
      await js(page, '(()=>{if(NOVA.demo)novaDemo();novaMic(false);return 1})()');
      await expect.poll(() => js<boolean>(page, "HUB.core.classList.contains('out')")).toBe(false);
      expect(errors).toEqual([]);
    },
  ],
  [
    'Ctrl+Shift+Y flies Nova AI from the hub to the board and back with the gather flight; Show Nova AI on the board follows',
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
    'with Nova AI on the board the hub shows the gold ring and its label with no swarm, and a click talks',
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
      expect(await js(page, `novaRunTool('nova_action',{id:'win.close',window:[${JSON.stringify(wid)}]})`)).toEqual({ ok: true });
      expect(await js<string | null>(page, "NOVA.fx?.kind==='close'?NOVA.fx.from:null")).toBe('button');
      expect(await js<number>(page, '(p=>Math.hypot(NOVA.fx.N.x-p.x,NOVA.fx.N.y-p.y))(hubPt())')).toBeLessThan(1);
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
      expect(await js<string>(page, 'novaHubState()')).toBe('hub');
      expect(await js<string | null>(page, "novaFail('tool')")).toBe('button');
      expect(await js<boolean>(page, "HUB.core.classList.contains('fail')&&!NOVA.btn.classList.contains('fail')")).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
];

test.describe('Nova AI hub: Nova AI at rest (app)', { tag: ['@app', '@hub', '@nova'] }, () => {
  for (const [name, body] of rest) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova AI hub: Nova AI at rest (demo)', { tag: ['@demo', '@hub', '@nova'] }, () => {
  for (const [name, body] of rest) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});

/*
 * Task 7: the cockpit and What Nova AI did end 12 px above the dock (question 11); the key tips' legend sits above the dock; see_app names the hub, its wing buttons and chips.
 */
/** A box's bottom against the dock's top and the board's bottom, in page px. */
const panelEdge = (page: Page, sel: string) =>
  js<{ bottom: number; hubTop: number; boardBottom: number }>(page, `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
    return{bottom:r.bottom,hubTop:hubOn()?HUB.el.getBoundingClientRect().top:NaN,boardBottom:board.getBoundingClientRect().bottom};})()`);
const panels: [string, Body][] = [
  [
    'the cockpit and What Nova AI did end 12 px above the dock',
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
      } finally {
        await js(page, "(()=>{ndClose();ckPanel(false,true);return 1})()");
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
        await expect
          .poll(() => js<number>(page, "(()=>{const l=document.querySelector('#keytips .kt-leg').getBoundingClientRect(),h=HUB.el.getBoundingClientRect();return Math.abs(l.left+l.width/2-(h.left+h.width/2))})()"))
          .toBeLessThanOrEqual(1);
        await expect.poll(() => js<number>(page, "(()=>{const l=document.querySelector('#keytips .kt-leg').getBoundingClientRect();return Math.round(Math.min(HUB.el.getBoundingClientRect().top,HUB.core.getBoundingClientRect().top)-16-l.bottom)})()")).toBe(0);
      } finally {
        await js(page, 'keyTipsHide(true);1');
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'see_app lists the hub\'s wing buttons and chips; use_app never presses Dock: Left, Center or Right',
    async (page, errors) => {
      await ready(page);
      await reset(page);
      await js(page, "(()=>{nsReg('__h',{title:'Hub test',icon:'',color:'var(--gold)',w:300,label:()=>'Hubchip',tip:()=>'Hub test chip',meta:()=>'m',body:b=>{b.textContent='body'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>'Test'});nsChip('__h',{asked:true});return 1})()");
      try {
        const a = await js<string>(page, "Promise.resolve(novaRunTool('see_app',{where:'bar'})).then(r=>JSON.stringify(r))");
        expect(a).toContain('Nova AI hub');
        // a window button of the wing and the chip in the right wing are listed
        expect(a).toContain('window bar');
        expect(a).toContain('Hub test chip');
        // the dock's places are refused for Nova AI, from the bar's own menu; Float the bar is gone
        await js(page, "(()=>{stripMenu(null);return 1})()");
        await expect(page.locator('.menu.on [data-mid="hub.float"]')).toHaveCount(0);
        await page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: /^Dock position$/ }) }).click();
        await expect(page.locator('.menu.on')).toHaveCount(2);
        for (const p of ['l', 'c', 'r']) {
          await expect(page.locator(`.menu.on [data-mid="hub.pos.${p}"]`)).toBeVisible();
          expect(await js<boolean>(page, `NOVA_PRESS_NEVER.some(r=>document.querySelector('.menu.on [data-mid="hub.pos.${p}"]').matches(r.sel))`)).toBe(true);
        }
      } finally {
        await js(page, "(()=>{closeMenu(true);const c=NS.chips.get('__h');c?.btn.remove();NS.chips.delete('__h');delete NS_KINDS.__h;NS.S.order=NS.S.order.filter(k=>k!=='__h');nsRender();return 1})()");
      }
      expect(errors).toEqual([]);
    },
  ],
];

test.describe('Nova AI hub: the panels, key tips and see_app (app)', { tag: ['@app', '@hub', '@cockpit', '@hotkeys', '@nova'] }, () => {
  for (const [name, body] of panels) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova AI hub: the panels, key tips and see_app (demo)', { tag: ['@demo', '@hub', '@cockpit', '@hotkeys', '@nova'] }, () => {
  for (const [name, body] of panels) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
