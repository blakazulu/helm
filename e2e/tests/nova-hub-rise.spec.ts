import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The rise and the settle (round 73 C, mockups/round73/c-nova-hub.html): docked, with Nova resting in the hub, a talk
 * rises her out of the hub with the gather flight (its point the hub) to the size she wants, centered over the hub,
 * her ball's lowest point a caption's height plus 12 px above the dock; 1.5 s after the talk ended and she rests again
 * she settles back with the hub's land ring. A second click mid-rise turns the same flight round. While risen the
 * wheel sizes her and keeps the size, a drag does not move her, and her captions never sit under the dock. Reduced
 * motion: a fade in place. The demo's scripted talk is the talk; the app's talk needs a key, so the app tests drive
 * the same edge through NOVA.saying (a line said outside a talk rises her too).
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const state = (page: Page) => js<string>(page, 'NOVA.fly?"fly":novaHubState()');

async function inHub(page: Page) {
  await expect.poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&NOVA.ready&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
  await js(page, "(()=>{closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();NOVA.saying=false;novaTalkEdge();novaMic(false);if(SET.nova===false){SET.nova=true;applySettings();}hubSet(false,'menu');novaShow(false);novaSetState('resting');return 1})()");
  await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
}
/** Starts a talk: the demo's scripted talk, or in the app a line said outside a talk. */
const talk = (page: Page, w: World) => js(page, w === 'demo' ? 'novaOnTalk(false,"button")' : '(()=>{NOVA.saying=true;novaTalkEdge();return 1})()');
const endTalk = (page: Page, w: World) => js(page, w === 'demo' ? '(()=>{if(NOVA.demo)novaDemo();return 1})()' : '(()=>{NOVA.saying=false;novaTalkEdge();return 1})()');

const rise: [string, Body][] = [
  [
    'a talk rises Nova out of the hub to her saved size, centered over the hub, a caption plus 12 px above the hub; the flight starts at the hub',
    async (page, errors, w) => {
      await inHub(page);
      await talk(page, w);
      expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-fly')")).toBe(true);
      expect(await js<number>(page, '(p=>Math.hypot(NOVA.fly.bx-p.x,NOVA.fly.by-p.y))(hubPt())')).toBeLessThan(1);
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
      const g = await js<{ dx: number; size: number; fit: number; cap: number; low: number; top: number; capH: number }>(
        page,
        "(()=>{const r=hubRect(),b=novaRisenBox();return{dx:NOVA.x-(r.l+r.w/2),size:NOVA.size,fit:b.S,cap:NOVA.y+.34*NOVA.size,low:NOVA.y+novaBall(NOVA.size),top:novaHubTop(),capH:novaRiseCapH()}})()",
      );
      expect(Math.abs(g.dx)).toBeLessThanOrEqual(1);
      expect(g.size).toBe(g.fit);
      // the captions' line under her ball starts a caption's height plus 12 px above the dock; her ball ends above it
      expect(Math.abs(g.top - 12 - g.capH - g.cap)).toBeLessThanOrEqual(1);
      expect(g.low).toBeLessThanOrEqual(g.cap);
      expect(await js<boolean>(page, 'NOVA.cv.parentNode===NOVA.el&&!NOVA.el.hidden&&novaVisible()')).toBe(true);
      await endTalk(page, w);
      await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
      expect(errors).toEqual([]);
    },
  ],
  [
    "captions sit between the risen ball and the dock and never under the dock or the hub",
    async (page, errors, w) => {
      await inHub(page);
      await talk(page, w);
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
      await js(page, "novaCaption('A caption that sits above the dock','Nova')");
      const c = await js<{ bottom: number; dockTop: number; ballLow: number; top: number }>(
        page,
        "(()=>{novaCapFit(true);const c=NOVA.cap.getBoundingClientRect(),d=HUB.el.getBoundingClientRect(),h=HUB.core.getBoundingClientRect(),n=NOVA.cv.getBoundingClientRect();return{bottom:c.bottom,dockTop:Math.min(d.top,h.top),ballLow:n.top+n.height/2+novaBall(NOVA.size),top:c.top}})()",
      );
      expect(c.bottom).toBeLessThanOrEqual(c.dockTop);
      expect(c.top).toBeGreaterThanOrEqual(c.ballLow - 1);
      await endTalk(page, w);
      await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
      expect(errors).toEqual([]);
    },
  ],
  [
    'the talk\'s end settles her 1.5 s after she rests again, with the land ring on the hub',
    async (page, errors, w) => {
      await inHub(page);
      await talk(page, w);
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
      // the land ring's class is on for one ring only: noted when it comes, not polled
      await js(page, "(()=>{window.__land=false;window.__landMo?.disconnect();window.__landMo=new MutationObserver(()=>{if(HUB.core.classList.contains('land'))window.__land=true});window.__landMo.observe(HUB.core,{attributes:true,attributeFilter:['class']});return 1})()");
      await endTalk(page, w);
      const t0 = Date.now();
      // still risen a second later
      await page.waitForTimeout(1000);
      expect(await state(page)).toBe('risen');
      await expect.poll(() => js<boolean>(page, "!!document.querySelector('canvas.nova-fly')"), { timeout: 3_000 }).toBe(true);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(1400);
      await expect.poll(() => js<boolean>(page, 'window.__land'), { timeout: 3_000 }).toBe(true);
      await js(page, '(()=>{window.__landMo?.disconnect();return 1})()');
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('hub');
      expect(await js<number>(page, "document.querySelectorAll('canvas.nova-fly').length")).toBe(0);
      // her board place came back
      expect(await js<boolean>(page, 'NOVA.riseKeep===null&&!NOVA.risen')).toBe(true);
      expect(errors).toEqual([]);
    },
  ],
  [
    'a second click mid-rise turns the same flight back into the hub',
    async (page, errors, w) => {
      await inHub(page);
      // the talk and its end in one go, so the rise is still in flight under load
      const start = w === 'demo' ? 'novaOnTalk(false,"button")' : 'NOVA.saying=true;novaTalkEdge()';
      const end = w === 'demo' ? 'if(NOVA.demo)novaDemo()' : 'NOVA.saying=false;novaTalkEdge()';
      const f = await js<{ up: boolean; n1: number; down: boolean; n2: number }>(
        page,
        `(()=>{${start};const up=!!NOVA.fly&&NOVA.fly.goal===1,n1=document.querySelectorAll('canvas.nova-fly').length;${end};
          return{up,n1,down:!!NOVA.fly&&NOVA.fly.goal===0,n2:document.querySelectorAll('canvas.nova-fly').length}})()`,
      );
      expect(f).toEqual({ up: true, n1: 1, down: true, n2: 1 });
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('hub');
      expect(await js<number>(page, "document.querySelectorAll('canvas.nova-fly').length")).toBe(0);
      expect(errors).toEqual([]);
    },
  ],
  [
    'the wheel over the risen Nova resizes and keeps the size she wants; she cannot be dragged while risen',
    async (page, errors, w) => {
      await inHub(page);
      await js(page, '(()=>{NOVA.want=NOVA_MIN;return 1})()');
      const keep = await js<(number | null)[]>(page, '[NOVA.x??null,NOVA.y??null]');
      await talk(page, w);
      await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
      const before = await js<{ x: number; y: number; size: number }>(page, '({x:NOVA.x,y:NOVA.y,size:NOVA.size})');
      const r = await js<{ x: number; y: number }>(page, '(r=>({x:r.left+r.width/2,y:r.top+r.height/2}))(NOVA.hit.getBoundingClientRect())');
      await page.mouse.move(r.x, r.y);
      await page.mouse.wheel(0, -300);
      await expect.poll(() => js<number>(page, 'NOVA.want')).toBeGreaterThan(before.size);
      await expect.poll(() => js<number>(page, 'NOVA.size')).toBeGreaterThan(before.size);
      // still centered over the hub, still clear of the dock
      expect(await js<number>(page, '(r=>Math.abs(NOVA.x-(r.l+r.w/2)))(hubRect())')).toBeLessThanOrEqual(1);
      await expect.poll(() => js<number>(page, "(store.get(NOVA_KEY)||{}).size")).toBe(await js<number>(page, 'Math.round(NOVA.want)'));
      // a drag does not move her
      const at = await js<{ x: number; y: number }>(page, '({x:NOVA.x,y:NOVA.y})');
      const h = await js<{ x: number; y: number }>(page, '(r=>({x:r.left+r.width/2,y:r.top+r.height/2}))(NOVA.hit.getBoundingClientRect())');
      // the release talks as a click on Nova does (spied here, so the talk goes on until endTalk)
      await js(page, "(()=>{window.__talk=[];window.__talkO=novaOnTalk;novaOnTalk=(a,v)=>{window.__talk.push(v)};return 1})()");
      try {
        await page.mouse.move(h.x, h.y);
        await page.mouse.down();
        await page.mouse.move(h.x - 150, h.y - 100, { steps: 6 });
        expect(await js<{ x: number; y: number }>(page, '({x:NOVA.x,y:NOVA.y})')).toEqual(at);
        await page.mouse.up();
        expect(await js<string[]>(page, 'window.__talk')).toEqual(['nova']);
      } finally {
        await js(page, '(()=>{novaOnTalk=window.__talkO;return 1})()');
      }
      await endTalk(page, w);
      await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
      // the place she keeps on the board is the one from before the rise
      expect(await js<(number | null)[]>(page, '[NOVA.x??null,NOVA.y??null]')).toEqual(keep);
      await js(page, '(()=>{NOVA.want=NOVA_SIZE;return 1})()');
      expect(errors).toEqual([]);
    },
  ],
  [
    'reduced motion: the rise is a fade in place',
    async (page, errors, w) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      try {
        await inHub(page);
        await talk(page, w);
        await expect.poll(() => state(page), { timeout: 5_000 }).toBe('risen');
        await endTalk(page, w);
        await expect.poll(() => state(page), { timeout: 8_000 }).toBe('hub');
      } finally {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
      }
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });

test.describe('Nova hub: the rise and the settle (app)', { tag: ['@app', '@hub', '@nova'] }, () => {
  for (const [name, body] of rise) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('Nova hub: the rise and the settle (demo)', { tag: ['@demo', '@hub', '@nova'] }, () => {
  for (const [name, body] of rise) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
