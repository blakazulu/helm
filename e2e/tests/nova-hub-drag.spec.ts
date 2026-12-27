import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Moving Nova AI while docked (the user, 2026-12-14): a drag out of the hub (past a small threshold, so a click still
 * talks) or a drag on the risen Nova AI during a talk puts her on the board where she is dropped, exactly as "Show Nova AI on
 * the board" with that place saved (canvas-terminal-nova). Hiding her (Ctrl+Shift+Y, the switch, her menu) or dropping
 * her onto the dock rests her in the hub again with the gather flight, and showing her flies her to the saved place
 * every time. Both worlds.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
type Pt = { x: number; y: number };
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const state = (page: Page) => js<string>(page, 'NOVA.fly?"fly":novaHubState()');

/** Docked, Nova AI on and resting in the hub, nothing open over the board. */
async function inHub(page: Page) {
  await expect.poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&NOVA.ready&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
  await js(page, "(()=>{closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();NOVA.saying=false;novaTalkEdge();novaMic(false);if(SET.nova===false){SET.nova=true;applySettings();}novaShow(false);novaSetState('resting');return 1})()");
  await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
}
/** A point on the page at a share of the board's width and height. */
const onBoard = (page: Page, fx: number, fy: number) =>
  js<Pt>(page, `(r=>({x:r.left+r.width*${fx},y:r.top+r.height*${fy}}))(board.getBoundingClientRect())`);
/** Where Nova AI's center should be for a drop at page point p: the point in board px, kept inside the board. */
const keptAt = (page: Page, p: Pt) =>
  js<Pt>(page, `(r=>novaKeep(${p.x}-r.left,${p.y}-r.top,NOVA.size,board.clientWidth,board.clientHeight))(board.getBoundingClientRect())`);
const at = (page: Page) => js<Pt>(page, '({x:NOVA.x,y:NOVA.y})');
const saved = (page: Page) => js<{ x: number; y: number; shown: boolean } | null>(page, 'store.get(NOVA_KEY)');
const hitPt = (page: Page) => js<Pt>(page, '(r=>({x:r.left+r.width/2,y:r.top+r.height/2}))(NOVA.hit.getBoundingClientRect())');
/** Replaces novaOnTalk with a spy that only notes how it was called. */
const spyTalk = (page: Page) => js(page, "(()=>{window.__talk=[];if(!window.__talkO)window.__talkO=novaOnTalk;novaOnTalk=(w,v)=>{window.__talk.push(v)};return 1})()");
const unspyTalk = (page: Page) => js(page, '(()=>{if(window.__talkO){novaOnTalk=window.__talkO;window.__talkO=null}return 1})()');
/** Starts a talk: the demo's scripted talk, or in the app a line said outside a talk. */
const talk = (page: Page, w: World) => js(page, w === 'demo' ? 'novaOnTalk(false,"button")' : '(()=>{NOVA.saying=true;novaTalkEdge();return 1})()');
const endTalk = (page: Page, w: World) => js(page, w === 'demo' ? '(()=>{if(NOVA.demo)novaDemo();return 1})()' : '(()=>{NOVA.saying=false;novaTalkEdge();return 1})()');

/** The open menu's item names. */
const menuNames = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('.menu.on .mi .nm')].map(e=>e.textContent)");
/** Drags from the hub to page point `to` and releases there. */
async function dragFromHub(page: Page, to: Pt) {
  const h = await js<Pt>(page, 'hubPt()');
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}
/** Drags Nova AI on the board (by her middle) to page point `to` and releases there. */
async function dragNova(page: Page, to: Pt) {
  const h = await hitPt(page);
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

const drag: [string, Body][] = [
  [
    'her menu says Break NOVA out while she rests in the hub and Minimize while she is on the board, from the hub and from Nova AI (the user, 2026-12-14)',
    async (page, errors) => {
      await inHub(page);
      const h = await js<Pt>(page, 'hubPt()');
      await page.mouse.click(h.x, h.y, { button: 'right' });
      await expect(page.locator('.menu.on')).toBeVisible();
      expect((await menuNames(page))[1]).toBe('Break NOVA out');
      await page.locator('.menu.on .mi', { hasText: 'Break NOVA out' }).click();
      await expect.poll(() => state(page), { timeout: 8_000 }).toBe('board');
      // on the board: Nova AI's own menu and the hub's both say Minimize
      const n = await hitPt(page);
      await page.mouse.click(n.x, n.y, { button: 'right' });
      await expect(page.locator('.menu.on')).toBeVisible();
      expect((await menuNames(page))[1]).toBe('Minimize');
      await page.keyboard.press('Escape');
      await expect(page.locator('.menu.on')).toHaveCount(0);
      const h2 = await js<Pt>(page, 'hubPt()');
      await page.mouse.click(h2.x, h2.y, { button: 'right' });
      await expect(page.locator('.menu.on')).toBeVisible();
      expect((await menuNames(page))[1]).toBe('Minimize');
      await page.locator('.menu.on .mi', { hasText: 'Minimize' }).click();
      await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
      expect(errors).toEqual([]);
    },
  ],
  [
    'a drag out of the hub puts Nova AI on the board where she is dropped, as Show Nova AI on the board, with that place saved; no talk starts',
    async (page, errors) => {
      await inHub(page);
      await spyTalk(page);
      try {
        const to = await onBoard(page, 0.4, 0.45);
        await dragFromHub(page, to);
        expect(await js<string[]>(page, 'window.__talk')).toEqual([]);
      } finally {
        await unspyTalk(page);
      }
      expect(await state(page)).toBe('board');
      expect(await js<boolean>(page, 'SET.novaShow!==false&&NOVA.cv.parentNode===NOVA.el&&!NOVA.el.hidden&&!NOVA.inHub')).toBe(true);
      const want = await keptAt(page, await onBoard(page, 0.4, 0.45));
      const p = await at(page);
      expect(Math.abs(p.x - want.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y - want.y)).toBeLessThanOrEqual(1);
      // the place is kept by novaWrite (300 ms after the last change)
      await expect.poll(() => saved(page)).toEqual({ x: Math.round(p.x), y: Math.round(p.y), size: await js<number>(page, 'Math.round(NOVA.want)'), shown: true });
      // her board size, never the hub's box (she grows to it)
      await expect.poll(() => js<boolean>(page, 'NOVA.ease===NOVA.size&&NOVA.size!==novaHubBox()')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'a press on the hub that moves less than the threshold still talks and leaves her in the hub',
    async (page, errors) => {
      await inHub(page);
      await spyTalk(page);
      try {
        const h = await js<Pt>(page, 'hubPt()');
        await page.mouse.move(h.x, h.y);
        await page.mouse.down();
        await page.mouse.move(h.x + 2, h.y - 2);
        await page.mouse.up();
        expect(await js<string[]>(page, 'window.__talk')).toEqual(['hub']);
      } finally {
        await unspyTalk(page);
      }
      expect(await state(page)).toBe('hub');
      expect(await js<boolean>(page, 'SET.novaShow===false')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'hiding sends her back to the hub with the gather flight, and showing flies her to the saved place every time',
    async (page, errors, w) => {
      await inHub(page);
      const to = await onBoard(page, 0.3, 0.4);
      await dragFromHub(page, to);
      expect(await state(page)).toBe('board');
      const p = await at(page);
      for (let i = 0; i < 2; i++) {
        await page.keyboard.press('Control+Shift+KeyY');
        expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-fly')")).toBe(true);
        await expect.poll(() => state(page), { timeout: 5_000 }).toBe('hub');
        expect(await js<boolean>(page, 'SET.novaShow===false')).toBe(true);
        if (i === 1) {
          // a talk's rise and settle in between keeps the place too
          await talk(page, w);
          await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
          await endTalk(page, w);
          await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
        }
        await page.keyboard.press('Control+Shift+KeyY');
        expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-fly')")).toBe(true);
        // the flight ends at her saved place
        expect(await js<number>(page, `(o=>Math.hypot(NOVA.fly.ox+NOVA.cur/2-o.x-${p.x},NOVA.fly.oy+NOVA.cur/2-o.y-${p.y}))(NOVA.org||{x:0,y:0})`)).toBeLessThanOrEqual(1);
        await expect.poll(() => state(page), { timeout: 5_000 }).toBe('board');
        expect(await at(page)).toEqual(p);
      }
      await expect.poll(() => js<number[]>(page, '(s=>[s.x,s.y])(store.get(NOVA_KEY))')).toEqual([Math.round(p.x), Math.round(p.y)]);
      expect(errors).toEqual([]);
    },
  ],
  [
    'dropping her onto the dock rests her in the hub again, and her saved place stays the one from before the drag',
    async (page, errors) => {
      await inHub(page);
      await dragFromHub(page, await onBoard(page, 0.35, 0.4));
      expect(await state(page)).toBe('board');
      const p = await at(page);
      await expect.poll(() => js<number[]>(page, '(s=>[s.x,s.y])(store.get(NOVA_KEY))')).toEqual([Math.round(p.x), Math.round(p.y)]);
      // the board Nova AI dragged onto the hub button
      await dragNova(page, await js<Pt>(page, 'hubPt()'));
      expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-fly')")).toBe(true);
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('hub');
      expect(await js<boolean>(page, 'SET.novaShow===false')).toBe(true);
      await expect.poll(() => saved(page)).toMatchObject({ x: Math.round(p.x), y: Math.round(p.y), shown: false });
      // out of the hub and back onto the dock (its windows wing) in one drag: in the hub, the place unchanged
      const wing = await js<Pt>(page, '(r=>({x:r.left+r.width/2,y:r.top+r.height/2}))(HUB.wingL.getBoundingClientRect())');
      const h = await js<Pt>(page, 'hubPt()');
      const mid = await onBoard(page, 0.6, 0.35);
      await page.mouse.move(h.x, h.y);
      await page.mouse.down();
      await page.mouse.move(mid.x, mid.y, { steps: 6 });
      expect(await state(page)).toBe('board');
      await page.mouse.move(wing.x, wing.y, { steps: 6 });
      await page.mouse.up();
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('hub');
      expect(await at(page)).toEqual(p);
      await expect.poll(() => saved(page)).toMatchObject({ x: Math.round(p.x), y: Math.round(p.y), shown: false });
      // and showing her again flies her to that place
      await js(page, 'novaShow(true)');
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('board');
      expect(await at(page)).toEqual(p);
      expect(errors).toEqual([]);
    },
  ],
  [
    'a risen Nova AI that is dragged stops settling back and stays on the board where she is dropped; the release does not talk',
    async (page, errors, w) => {
      await inHub(page);
      await talk(page, w);
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
      const h = await hitPt(page);
      const to = { x: h.x - 150, y: h.y - 100 };
      await spyTalk(page);
      try {
        await dragNova(page, to);
        expect(await js<string[]>(page, 'window.__talk')).toEqual([]);
      } finally {
        await unspyTalk(page);
      }
      expect(await state(page)).toBe('board');
      expect(await js<boolean>(page, 'SET.novaShow!==false&&!NOVA.risen&&NOVA.riseKeep===null')).toBe(true);
      const p = await at(page);
      await endTalk(page, w);
      // past the settle time she is still on the board, where she was dropped
      await page.waitForTimeout(2200);
      expect(await state(page)).toBe('board');
      expect(await at(page)).toEqual(p);
      await expect.poll(() => saved(page)).toMatchObject({ x: Math.round(p.x), y: Math.round(p.y), shown: true });
      expect(errors).toEqual([]);
    },
  ],
  [
    'hidden mid-talk after a drag out of the rise, she rests in the hub and stays visible inside its red ring (the user, 2026-12-14)',
    async (page, errors, w) => {
      await inHub(page);
      await talk(page, w);
      if (w === 'app') await js(page, 'novaMic(true)');
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
      const h = await hitPt(page);
      await dragNova(page, { x: h.x - 150, y: h.y - 100 });
      expect(await state(page)).toBe('board');
      // her menu's Minimize
      await js(page, 'novaKey()');
      await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
      expect(await js<boolean>(page, "HUB.core.classList.contains('out')")).toBe(true);
      // the swarm shows inside the ring, the NOVA label stays out
      await expect.poll(() => js<string>(page, "getComputedStyle(HUB.core.querySelector('canvas')).opacity")).toBe('1');
      await expect.poll(() => js<string>(page, "getComputedStyle(HUB.core.querySelector('.hl')).opacity")).toBe('0');
      await endTalk(page, w);
      if (w === 'app') await js(page, 'novaMic(false)');
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });
test.describe('Nova AI hub: moving Nova AI while docked (app)', { tag: ['@app', '@hub', '@nova'] }, () => {
  for (const [name, body] of drag) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova AI hub: moving Nova AI while docked (demo)', { tag: ['@demo', '@hub', '@nova'] }, () => {
  for (const [name, body] of drag) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
