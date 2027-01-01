import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The Nova AI hub's place (the user, 2026-12-14): the bar can no longer float; the dock sits at the left, the center
 * (the default) or the right of the board's bottom edge, keeping the 8 px margin its max-width already leaves. The bar's
 * menu (and Nova AI's menu on the hub) has Dock: Left, Dock: Center and Dock: Right beside Dock size, the one in use
 * checked; the choice is kept in canvas-terminal-hub (pos), and a saved float:true from before is docked. A move is
 * instant (Dock size has no motion either). Whatever reads the dock follows it: the board's reserve and the layouts,
 * Nova AI at rest and her rise, the cards above their chips, the key tips' legend and the cockpit's gap. Both worlds.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
type Box = { l: number; r: number; t: number; b: number };
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const PLACES = ['l', 'c', 'r'] as const;
const NAME = { l: 'Left', c: 'Center', r: 'Right' };

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&NOVA.ready&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await js(page, "(()=>{closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();NOVA.saying=false;novaTalkEdge();novaMic(false);if(SET.nova===false){SET.nova=true;applySettings();}novaShow(false);novaSetState('resting');if(HUB.pos!=='c')hubPosSet('c','menu');return 1})()");
  await expect.poll(() => js<boolean>(page, 'hubOn()')).toBe(true);
  await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 8_000 }).toBe('hub');
}
/** The dock and the board in page px. */
const boxes = (page: Page) =>
  js<{ d: Box; b: Box; core: { x: number; y: number }; W: number }>(
    page,
    "(()=>{const d=HUB.el.getBoundingClientRect(),b=board.getBoundingClientRect(),c=HUB.core.getBoundingClientRect();return{d:{l:d.left,r:d.right,t:d.top,b:d.bottom},b:{l:b.left,r:b.right,t:b.top,b:b.bottom},core:{x:c.left+c.width/2,y:c.top+c.height/2},W:innerWidth}})()",
  );
/** Picks a Dock place from the bar's menu, as the user does. */
async function pick(page: Page, p: 'l' | 'c' | 'r') {
  await page.locator('#hub #strip .items button').first().click({ button: 'right' });
  await expect(page.locator('.menu.on')).toHaveCount(1);
  await openInner(page, 'Dock position');
  await page.locator('.menu.on').last().locator('.mi', { has: page.locator('.nm', { hasText: new RegExp(`^${NAME[p]}$`) }) }).click();
  await expect.poll(() => js<string>(page, 'HUB.pos')).toBe(p);
}
/** Opens one of the menu's inner menus (Dock size, Dock position) and returns its rows (the user, 2026-12-20). */
async function openInner(page: Page, label: string) {
  await page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) }).click();
  await expect(page.locator('.menu.on')).toHaveCount(2);
  return js<{ nm: string; sub: string }[]>(page, "[...document.querySelectorAll('.menu.on')].pop().querySelectorAll('.mi').length&&[...[...document.querySelectorAll('.menu.on')].pop().querySelectorAll('.mi')].map(b=>({nm:b.querySelector('.nm').textContent,sub:b.querySelector('.sub')?.textContent||''}))");
}
/** Where the dock should be for place p: its left or right edge against the board's, or (Center) its middle on the
 *  window's middle, kept 8 px inside the board's sides (the user, 2026-12-16). */
function placed(p: 'l' | 'c' | 'r', d: Box, b: Box, W: number) {
  if (p === 'l') return Math.abs(d.l - (b.l + 8));
  if (p === 'r') return Math.abs(b.r - 8 - d.r);
  return Math.abs((d.l + d.r) / 2 - centerFor(d, b, W));
}
/** The middle the Center dock aims for: the window's middle, clamped so the dock stays inside the board. */
function centerFor(d: Box, b: Box, W: number) {
  const w = d.r - d.l, lo = b.l + 8 + w / 2, hi = b.r - 8 - w / 2;
  return lo > hi ? (b.l + b.r) / 2 : Math.min(hi, Math.max(lo, W / 2));
}

const pos: [string, Body][] = [
  [
    'the bar menu has Dock: Left, Center and Right beside Dock size, the current one checked; each puts the dock there at once and is kept',
    async (page, errors) => {
      await ready(page);
      try {
        await page.locator('#hub #strip .items button').first().click({ button: 'right' });
        await expect(page.locator('.menu.on')).toHaveCount(1);
        const rows = await js<{ nm: string; sub: string }[]>(page, "[...document.querySelectorAll('.menu.on .mi')].map(b=>({nm:b.querySelector('.nm').textContent,sub:b.querySelector('.sub')?.textContent||''}))");
        const names = rows.map((r) => r.nm);
        // two inner menus, side by side, and none of the old flat items
        const at = names.indexOf('Dock size');
        expect(at).toBeGreaterThan(-1);
        expect(names[at + 1]).toBe('Dock position');
        expect(names.some((n) => n.startsWith('Dock: ') || n.startsWith('Dock size: '))).toBe(false);
        const size = await openInner(page, 'Dock size');
        expect(size.map((r) => r.nm)).toEqual(['Small', 'Normal', 'Large']);
        expect(size.filter((r) => r.sub === '✓').length).toBe(1);
        const where = await openInner(page, 'Dock position');
        expect(where.map((r) => r.nm)).toEqual(['Left', 'Center', 'Right']);
        expect(where.find((r) => r.nm === 'Center')!.sub).toBe('✓');
        expect(where.filter((r) => r.sub === '✓').length).toBe(1);
        await js(page, 'closeMenu(true);1');
        for (const p of ['l', 'r', 'c'] as const) {
          await pick(page, p);
          // no motion of its own: in place in the same frame, with no animation on the dock
          expect(await js<number>(page, 'HUB.el.getAnimations().length')).toBe(0);
          const { d, b, W } = await boxes(page);
          expect(placed(p, d, b, W), `Dock: ${NAME[p]}`).toBeLessThanOrEqual(1);
          // still on the board's bottom edge
          expect(Math.abs(d.b - b.b)).toBeLessThanOrEqual(1);
          expect(await js<{ pos: string }>(page, "store.get('canvas-terminal-hub')")).toMatchObject({ pos: p });
          // the menu marks the new one
          await page.locator('#hub #strip .items button').first().click({ button: 'right' });
          await expect(page.locator('.menu.on')).toHaveCount(1);
          expect((await openInner(page, 'Dock position')).find((r) => r.nm === NAME[p])!.sub).toBe('✓');
          await js(page, 'closeMenu(true);1');
        }
        expect(await js<boolean>(page, "log.entries().some(e=>e.area==='hub'&&e.msg==='pos'&&e.data?.pos==='l')")).toBe(true);
      } finally {
        await js(page, "closeMenu(true);hubPosSet('c','menu');1");
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    "Nova AI's menu on the hub has the same places; Nova AI never presses them",
    async (page, errors) => {
      await ready(page);
      try {
        await page.locator('#hub .hub').click({ button: 'right' });
        await expect(page.locator('.menu.on')).toHaveCount(1);
        await openInner(page, 'Dock position');
        for (const p of PLACES) {
          await expect(page.locator(`.menu.on [data-mid="hub.pos.${p}"]`)).toBeVisible();
          expect(await js<boolean>(page, `NOVA_PRESS_NEVER.some(r=>document.querySelector('.menu.on [data-mid="hub.pos.${p}"]').matches(r.sel))`)).toBe(true);
        }
        await expect(page.locator('.menu.on [data-mid="hub.float"]')).toHaveCount(0);
      } finally {
        await js(page, 'closeMenu(true);1');
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'the bar can no longer float: no Float the bar, no grip, no resize edges, nothing to float it with',
    async (page, errors) => {
      await ready(page);
      await page.locator('#hub #strip .items button').first().click({ button: 'right' });
      await expect(page.locator('.menu.on')).toHaveCount(1);
      const names = await page.locator('.menu.on .mi .nm').allTextContents();
      expect(names).not.toContain('Float the bar');
      expect(names).not.toContain('Dock to the edge');
      expect(names).not.toContain('Reset bar position');
      await js(page, 'closeMenu(true);1');
      expect(await js<number>(page, "strip.querySelectorAll('.handle,.rs,.rc').length")).toBe(0);
      expect(await js<boolean>(page, "typeof hubSet==='undefined'&&typeof placeStrip==='undefined'&&!('float' in HUB)")).toBe(true);
      expect(await js<boolean>(page, 'strip.parentElement===HUB.wingL&&strip.classList.contains("in-hub")')).toBe(true);
      // Nova AI's chips have no floating dock either: no tab, hint or snap outline in the page
      expect(await js<number>(page, "document.querySelectorAll('.ns-tab,.ns-hint,.ns-snap,.ns-grip').length")).toBe(0);
      expect(errors).toEqual([]);
    },
  ],
  [
    'windows and Nova AI follow the dock: the reserve and the layouts end at its top, Nova AI rests in the hub and rises over it, cards open above their chips',
    async (page, errors) => {
      await ready(page);
      try {
        const res0 = await js<number>(page, 'hubReserve()');
        const gap0 = await js<string>(page, "getComputedStyle(document.getElementById('app')).getPropertyValue('--hubgap')");
        for (const p of PLACES) {
          await js(page, `hubPosSet('${p}','menu');1`);
          const { d, b, core } = await boxes(page);
          // the board keeps the same room above the dock at every place, and the cockpit's gap with it
          expect(await js<number>(page, 'hubReserve()'), p).toBe(res0);
          expect(await js<string>(page, "getComputedStyle(document.getElementById('app')).getPropertyValue('--hubgap')"), p).toBe(gap0);
          // a layout ends above the dock
          await js(page, "arrange('grid');1");
          await expect
            .poll(() => js<number>(page, "Math.max(...tiles.filter(t=>!t.mz&&t.kind!=='watch'&&!t.corner).map(t=>t.el.getBoundingClientRect().bottom))"))
            .toBeLessThanOrEqual(d.t + 1);
          // Nova AI at rest sits in the hub where it is: her canvases in the hub button, her point is its middle
          expect(await js<boolean>(page, 'NOVA.inHub&&NOVA.cv.parentNode===HUB.core'), p).toBe(true);
          const pt = await js<{ x: number; y: number }>(page, 'novaBtnPt()');
          expect(Math.hypot(pt.x - core.x, pt.y - core.y), p).toBeLessThan(1);
          // the rise: over the hub (her ball inside the board), above the dock
          const rb = await js<{ x: number; y: number; S: number; m: number; W: number }>(page, '(()=>{const r=novaRisenBox();return{...r,m:novaBall(r.S)+novaEdge(),W:board.clientWidth}})()');
          const hubX = core.x - b.l;
          expect(rb.x, p).toBeGreaterThanOrEqual(rb.m - 0.5);
          expect(rb.x, p).toBeLessThanOrEqual(rb.W - rb.m + 0.5);
          if (p === 'c') expect(Math.abs(rb.x - hubX)).toBeLessThanOrEqual(1);
          else expect(Math.abs(rb.x - Math.min(Math.max(hubX, rb.m), rb.W - rb.m))).toBeLessThanOrEqual(1);
          expect(rb.y, p).toBeLessThan(d.t - b.t);
          // a card opens straight above its chip, inside the board
          await js(page, "nsOpen('pad');1");
          await expect.poll(() => js<boolean>(page, "!!NS.chips.get('pad').card&&!NS.chips.get('pad').card.getAnimations().length")).toBe(true);
          const c = await js<{ cx: number; chip: number; bottom: number; l: number; r: number }>(
            page,
            "(()=>{const k=NS.chips.get('pad').card.getBoundingClientRect(),c=NS.chips.get('pad').btn.getBoundingClientRect();return{cx:k.left+k.width/2,chip:c.left+c.width/2,bottom:k.bottom,l:k.left,r:k.right}})()",
          );
          expect(c.bottom, p).toBeLessThanOrEqual(d.t + 1);
          expect(c.l, p).toBeGreaterThanOrEqual(b.l + 7);
          expect(c.r, p).toBeLessThanOrEqual(b.r - 7);
          // centered on the chip unless the board's edge keeps it in
          if (c.l > b.l + 9 && c.r < b.r - 9) expect(Math.abs(c.cx - c.chip), p).toBeLessThanOrEqual(1.5);
          await js(page, "nsFold('pad');1");
          await expect.poll(() => js<boolean>(page, "!NS.chips.get('pad').card")).toBe(true);
        }
      } finally {
        await js(page, "hubPosSet('c','menu');1");
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'a risen Nova AI moves over the hub when the dock moves',
    async (page, errors) => {
      await ready(page);
      try {
        await js(page, "NOVA.saying=true;novaTalkEdge();1");
        await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 8_000 }).toBe('risen');
        for (const p of ['r', 'l'] as const) {
          await js(page, `hubPosSet('${p}','menu');1`);
          const want = await js<number>(page, 'novaRisenBox().x');
          expect(await js<number>(page, 'NOVA.x'), p).toBeCloseTo(want, 0);
        }
      } finally {
        await js(page, "NOVA.saying=false;novaTalkEdge();hubPosSet('c','menu');1");
        await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 10_000 }).toBe('hub');
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'the key tips legend stays inside the surface with the dock at the left',
    async (page, errors) => {
      await ready(page);
      try {
        await js(page, "hubPosSet('l','menu');keyTipsShow();1");
        await expect.poll(() => js<number>(page, "document.querySelectorAll('#keytips .kt-leg').length")).toBe(1);
        const g = await js<{ l: number; sl: number; r: number; sr: number }>(
          page,
          "(()=>{const l=document.querySelector('#keytips .kt-leg').getBoundingClientRect(),s=surface.getBoundingClientRect();return{l:l.left,sl:s.left,r:l.right,sr:s.right}})()",
        );
        expect(g.l).toBeGreaterThanOrEqual(g.sl);
        expect(g.r).toBeLessThanOrEqual(g.sr);
      } finally {
        await js(page, "keyTipsHide(true);hubPosSet('c','menu');1");
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    "Dock: Center sits on the window's middle, not the board's: with the sidebar open, wider and folded to the rail, Nova AI on or off, kept inside the board",
    async (page, errors) => {
      await ready(page);
      const w0 = await js<number>(page, 'SIDE.w');
      const settle = () => expect.poll(() => js<boolean>(page, 'side.moving||SW.on'), { timeout: 5_000 }).toBe(false);
      try {
        for (const nova of [false, true]) {
          await js(page, `SET.nova=${nova};applySettings();1`);
          for (const step of ['open', 'wide', 'rail'] as const) {
            if (step === 'open') await js(page, 'SIDE.collapsed&&setCollapsed(false);SIDE.w=250;sideAim(slotFor());1');
            if (step === 'wide') await js(page, 'SIDE.w=420;sideAim(slotFor());1');
            if (step === 'rail') await js(page, 'setCollapsed(true);1');
            await settle();
            await expect.poll(async () => { const { d, b, W } = await boxes(page); return placed('c', d, b, W); }, { message: `${step}, Nova AI ${nova}` }).toBeLessThanOrEqual(1);
            const { d, b, W, core } = await boxes(page);
            // inside the board, never over the sidebar
            expect(d.l, step).toBeGreaterThanOrEqual(b.l + 7);
            expect(d.r, step).toBeLessThanOrEqual(b.r - 7);
            // the Nova AI-off dock is narrow enough to sit exactly on the window's middle (beside a wide sidebar not always)
            if (!nova && step !== 'wide') expect(Math.abs((d.l + d.r) / 2 - W / 2), step).toBeLessThanOrEqual(1);
            // the hub button stays in the dock's middle
            if (nova) expect(Math.abs(core.x - (d.l + d.r) / 2), step).toBeLessThanOrEqual(1);
          }
        }
        // Left and Right keep their places against the board's sides
        for (const p of ['l', 'r'] as const) {
          await js(page, `hubPosSet('${p}','menu');1`);
          const { d, b, W } = await boxes(page);
          expect(placed(p, d, b, W), p).toBeLessThanOrEqual(1);
        }
      } finally {
        await js(page, `hubPosSet('c','menu');if(SET.nova===false){SET.nova=true;applySettings();}SIDE.collapsed&&setCollapsed(false);SIDE.w=${w0};sideAim(slotFor());1`);
        await settle();
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'the place survives a reload; a saved floating bar comes back docked; a bad place is the center',
    async (page, errors) => {
      await ready(page);
      try {
        await js(page, "hubPosSet('r','menu');1");
        expect(await js<object>(page, "store.get('canvas-terminal-hub')")).toMatchObject({ pos: 'r' });
        await page.reload({ waitUntil: 'load' });
        await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof HUB==="object"&&hubOn()'), { timeout: 30_000 }).toBe(true);
        expect(await js<string>(page, 'HUB.pos')).toBe('r');
        const r = await boxes(page);
        expect(placed('r', r.d, r.b, r.W)).toBeLessThanOrEqual(1);
        // the floating bar of an earlier version: docked, at its place, and saved without float
        await js(page, "store.set('canvas-terminal-hub',{float:true,pos:'l',size:'m',noted:true});store.set('canvas-terminal-strip',{x:40,y:60,w:0,h:0});1");
        await page.reload({ waitUntil: 'load' });
        await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof HUB==="object"&&hubOn()'), { timeout: 30_000 }).toBe(true);
        expect(await js<boolean>(page, 'strip.parentElement===HUB.wingL&&strip.classList.contains("in-hub")')).toBe(true);
        expect(await js<object>(page, "store.get('canvas-terminal-hub')")).toEqual({ pos: 'l', size: 'm', noted: true });
        const l = await boxes(page);
        expect(placed('l', l.d, l.b, l.W)).toBeLessThanOrEqual(1);
        expect(await js<boolean>(page, "log.entries().some(e=>e.area==='hub'&&e.msg==='float migrated')")).toBe(true);
        // an old floating bar with no place, or a place that is not one: the center
        await js(page, "store.set('canvas-terminal-hub',{float:true,pos:'x',size:'m',noted:true});1");
        await page.reload({ waitUntil: 'load' });
        await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof HUB==="object"&&hubOn()'), { timeout: 30_000 }).toBe(true);
        expect(await js<string>(page, 'HUB.pos')).toBe('c');
        const c = await boxes(page);
        expect(placed('c', c.d, c.b, c.W)).toBeLessThanOrEqual(1);
      } finally {
        await js(page, "store.set('canvas-terminal-hub',{pos:'c',size:'m',noted:true});store.set('canvas-terminal-strip',null);1");
      }
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });
test.describe('Nova AI hub: the dock at the left, center or right (app)', { tag: ['@app', '@hub', '@windows'] }, () => {
  for (const [name, body] of pos) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova AI hub: the dock at the left, center or right (demo)', { tag: ['@demo', '@hub', '@windows'] }, () => {
  for (const [name, body] of pos) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
