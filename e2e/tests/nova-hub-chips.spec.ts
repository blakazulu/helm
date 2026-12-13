import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Nova's chips in the hub (round 73 C, mockups/round73/c-nova-hub.html): docked, the dock of chips is the hub's right
 * wing, one slim row in the user's order with the "N hidden" tray at its end. A chip opens its card straight above
 * it, its bottom 38 px over the dock's top; a card nobody pinned, moved or keeps live closes the other such card
 * (the user's answer to question 9). Hiding the chips collapses the right wing with the FLIP glide and shows no tab;
 * Ctrl+Shift+, brings them back. Floating, the dock goes back to its saved edge with its tab as before. The risen
 * Nova and her captions never sit under a card the lanes placed.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

const KIND = (label: string) =>
  `{title:'Test',icon:'',color:'var(--gold)',w:300,label:()=>${JSON.stringify(label)},tip:()=>'Test tip',meta:()=>'m',` +
  `body:b=>{b.textContent='body'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true,said:'ok'}),nd:()=>'Test'}`;
const KINDS = ['__a', '__b', '__c', '__d'];
/** These tests are about the wing's machinery with kinds of their own: the To-dos and Time chips, which are always in
 * the dock (nova-chips-always.spec.ts), are taken out of it for them, so the wing's width is the test kinds' own. */
const NO_ALWAYS = `for(const [k,d] of Object.entries(NS_KINDS))if(d.always&&NS.chips.has(k)){const c=NS.chips.get(k);c.card?.remove();c.btn.remove();NS.chips.delete(k);}
    NS.S.order=NS.S.order.filter(k=>!NS_KINDS[k]?.always);NS.S.hide=NS.S.hide.filter(k=>!NS_KINDS[k]?.always);if(NS.el)nsRender();`;

/** Docked with Nova resting in the hub, the test kinds registered and their chips made (asked, so no gold dot). */
async function docked(page: Page, kinds = KINDS) {
  await expect.poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsChip==='function'"), { timeout: 30_000 }).toBe(true);
  await js(page, "(()=>{closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();NOVA.saying=false;novaTalkEdge();novaMic(false);if(SET.nova===false){SET.nova=true;applySettings();}hubSet(false,'menu');novaShow(false);novaSetState('resting');return 1})()");
  await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 8_000 }).toBe('hub');
  await js(page, `(()=>{${NO_ALWAYS}${kinds.map((k) => `nsReg(${JSON.stringify(k)},${KIND(k.slice(2).toUpperCase())});nsChip(${JSON.stringify(k)},{asked:true});`).join('')}return 1})()`);
  await still(page);
}
/** Takes the test kinds, their chips, their cards and the saved layout out again. */
async function clean(page: Page) {
  await js(page, `(()=>{for(const k of Object.keys(NS_KINDS))if(k.startsWith('__')){const c=NS.chips.get(k);c?.card?.remove();c?.btn.remove();NS.chips.delete(k);delete NS_KINDS[k];}
    NS.layer?.querySelectorAll('.ns-card').forEach(e=>e.remove());${NO_ALWAYS}
    clearTimeout(NS.saveT);NS.saveT=0;NS.S=NS_DEF();localStorage.removeItem(NS_KEY);nsRender();HUB.wingR.classList.remove('gone');HUB.el.classList.remove('r-gone');
    NS.dockAnim?.cancel();NS.dockAnim=null;if(NS.el){NS.el.classList.remove('gone','moving','drag');nsPlaceDock();}nsHintHide();closeMenu(true);return true;})()`);
}
/** Waits until nothing in the hub or the cards moves (the pulsing dots go on for ever). */
const still = (page: Page) =>
  expect.poll(() => js<number>(page, "document.getAnimations().filter(a=>a.effect?.getTiming?.().iterations!==Infinity&&a.effect?.target?.closest?.('#hub,.ns-card')).length"), { timeout: 5_000 }).toBe(0);
/** The kinds in the hub's wing, in the order it shows them. */
const wingOrder = (page: Page) => js<string[]>(page, "[...HUB.wingR.querySelectorAll('.ns-cs .ns-chip')].map(b=>b.dataset.kind).filter(k=>k.startsWith('__'))");
/** A card against its chip: the centers' difference and its bottom against the dock's top less 38 px. */
const above = (page: Page, kind: string) =>
  js<{ dx: number; dy: number }>(page, `(()=>{const c=NS.chips.get(${JSON.stringify(kind)}),r=c.card.getBoundingClientRect(),b=c.btn.getBoundingClientRect(),h=HUB.el.getBoundingClientRect();
    return{dx:(r.left+r.width/2)-(b.left+b.width/2),dy:r.bottom-(h.top-38)};})()`);
const open = (page: Page) => js<string[]>(page, "nsOpenCards().map(c=>c.kind).filter(k=>k.startsWith('__')).sort()");

const bodies: [string, Body][] = [
  [
    'in docked mode the chips sit in the right wing in their saved order, slim',
    async (page, errors) => {
      await docked(page);
      try {
        expect(await js<boolean>(page, 'nsInHub()&&NS.el.parentElement===HUB.wingR&&NS.el.classList.contains("in-hub")')).toBe(true);
        expect(await js<number>(page, "HUB.wingR.querySelectorAll('.ns-chip.sm').length")).toBe(await js<number>(page, 'NS.chips.size'));
        expect(await wingOrder(page)).toEqual(await js<string[]>(page, "NS.S.order.filter(k=>k.startsWith('__'))"));
        // a new order shows at once, in the wing
        await js(page, "(()=>{NS.S.order=['__d','__c','__b','__a',...NS.S.order.filter(k=>!k.startsWith('__'))];nsRender();return 1})()");
        expect(await wingOrder(page)).toEqual(['__d', '__c', '__b', '__a']);
        // the dock's own glass, grip and tab are not drawn in the hub; the chips are on the dock's row
        const g = await js<{ grip: string; tab: boolean; bg: string; edge: string; side: string; mid: number }>(
          page,
          "(()=>{const h=HUB.el.getBoundingClientRect(),c=NS.chips.get('__a').btn.getBoundingClientRect();return{grip:getComputedStyle(NS.el.querySelector('.ns-grip')).display,tab:NS.tab.classList.contains('on'),bg:getComputedStyle(NS.el).backgroundColor,edge:NS.el.dataset.edge,side:NS.el.dataset.side,mid:Math.abs((c.top+c.height/2)-(h.top+h.height/2))}})()",
        );
        expect(g).toMatchObject({ grip: 'none', tab: false, bg: 'rgba(0, 0, 0, 0)', edge: 'hub', side: 'above' });
        expect(g.mid).toBeLessThanOrEqual(1);
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'a chip opens its card straight above it',
    async (page, errors) => {
      await docked(page);
      try {
        await page.locator('#hub .ns-chip[data-kind="__b"]').click();
        await expect.poll(() => open(page)).toEqual(['__b']);
        await still(page);
        const a = await above(page, '__b');
        expect(Math.abs(a.dx)).toBeLessThanOrEqual(1);
        expect(Math.abs(a.dy)).toBeLessThanOrEqual(1);
        // nsAboveChip says the same place
        const p = await js<{ l: number; t: number; x: number; y: number }>(
          page,
          "(()=>{const c=NS.chips.get('__b'),p=nsAboveChip(c.card,c.btn);return{...p,x:c.px,y:c.py}})()",
        );
        expect(Math.abs(p.l - p.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.t - p.y)).toBeLessThanOrEqual(1);
        // a second click folds it back into its chip
        await page.locator('#hub .ns-chip[data-kind="__b"]').click();
        await expect.poll(() => open(page)).toEqual([]);
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'opening another unpinned card closes the first; a pinned or moved card stays open',
    async (page, errors) => {
      await docked(page);
      try {
        await js(page, "nsOpen('__a');1");
        await js(page, "nsOpen('__b');1");
        await expect.poll(() => open(page)).toEqual(['__b']);
        // pinned: it stays when another opens
        await js(page, "(()=>{nsPin('__b',true);nsOpen('__c');return 1})()");
        await expect.poll(() => open(page)).toEqual(['__b', '__c']);
        // moved (a place of its own): it stays, and opening it closes no other
        await js(page, "(()=>{NS.S.geo.__a={x:40,y:40,w:300};nsOpen('__a');return 1})()");
        await expect.poll(() => open(page)).toEqual(['__a', '__b', '__c']);
        // the next loose card closes the loose one only
        await js(page, "nsOpen('__d');1");
        await expect.poll(() => open(page)).toEqual(['__a', '__b', '__d']);
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'hiding the chips collapses the right wing with the FLIP glide and shows no tab; Ctrl+Shift+, brings them back',
    async (page, errors) => {
      await docked(page);
      try {
        await js(page, "nsOpen('__a');1");
        const w0 = await js<number>(page, 'HUB.wingR.offsetWidth');
        expect(w0).toBeGreaterThan(0);
        // the dock's glass glides to its new width (the hub and the bar's wing slide with it)
        const g = await js<{ glide: number; core0: number; core1: number }>(page, "(()=>{const core0=HUB.core.getBoundingClientRect().left;nsSetHidden(true,'menu');return{glide:HUB.el.getAnimations().length,core0,core1:HUB.core.getBoundingClientRect().left}})()");
        expect(g.glide).toBeGreaterThan(0);
        // nothing jumps: right after the change the hub is where it was
        expect(Math.abs(g.core1 - g.core0)).toBeLessThanOrEqual(1);
        expect(await js<number>(page, 'HUB.wingR.offsetWidth')).toBe(0);
        expect(await js<boolean>(page, "NS.tab.classList.contains('on')||NS.hint.classList.contains('on')")).toBe(false);
        // the loose card folded with the chips
        await expect.poll(() => open(page)).toEqual([]);
        await still(page);
        await page.keyboard.press('Control+Shift+Comma');
        await expect.poll(() => js<boolean>(page, 'NS.S.hidden')).toBe(false);
        await still(page);
        expect(await js<number>(page, 'HUB.wingR.offsetWidth')).toBe(w0);
        expect(await js<boolean>(page, "NS.tab.classList.contains('on')")).toBe(false);
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'reorder by drag and the +N tray work in the wing',
    async (page, errors) => {
      await docked(page, ['__a', '__b', '__c']);
      try {
        await js(page, "(()=>{NS.S.order=['__a','__b','__c',...NS.S.order.filter(k=>!k.startsWith('__'))];nsRender();return 1})()");
        expect(await wingOrder(page)).toEqual(['__a', '__b', '__c']);
        // drag __a along the row past __b: the row is horizontal in the hub
        await js(page, `(()=>{const el=NS.chips.get('__a').btn,r=el.getBoundingClientRect(),b=NS.chips.get('__b').btn.getBoundingClientRect();
          const x=r.left+r.width/2,y=r.top+r.height/2,to=b.right+2,o=(cx,cy)=>({clientX:cx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse',bubbles:true,cancelable:true,composed:true});
          el.dispatchEvent(new PointerEvent('pointerdown',o(x,y)));
          for(let i=1;i<=6;i++)window.dispatchEvent(new PointerEvent('pointermove',o(x+(to-x)*i/6,y)));
          window.__dragAt=[to,y];return 1})()`);
        await js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
        await js(page, "(()=>{const [x,y]=window.__dragAt;window.dispatchEvent(new PointerEvent('pointerup',{clientX:x,clientY:y,button:0,buttons:0,pointerId:1,pointerType:'mouse',bubbles:true}));return 1})()");
        await expect.poll(() => wingOrder(page)).toEqual(['__b', '__a', '__c']);
        // a hidden chip goes into the tray at the wing's end
        await js(page, "nsHideChip('__c');1");
        await still(page);
        const t = await js<{ inWing: boolean; shown: boolean; label: string; sm: boolean; last: boolean }>(
          page,
          "(()=>{const t=NS.tray;return{inWing:HUB.wingR.contains(t),shown:!t.hidden&&t.offsetWidth>0,label:t.querySelector('.ns-l').textContent,sm:t.classList.contains('sm'),last:t.getBoundingClientRect().left>=NS.chips.get('__a').btn.getBoundingClientRect().right}})()",
        );
        expect(t).toEqual({ inWing: true, shown: true, label: '1 hidden', sm: true, last: true });
        expect(await wingOrder(page)).toEqual(['__b', '__a']);
        // the tray's menu brings it back
        await page.locator('#hub .ns-tray').click();
        await expect(page.locator('.menu.on')).toBeVisible();
        await js(page, "nsShowChip('__c');closeMenu(true);1");
        await expect.poll(() => js<boolean>(page, 'NS.tray.hidden')).toBe(true);
        expect((await wingOrder(page)).sort()).toEqual(['__a', '__b', '__c']);
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'floating mode: the dock goes back to its saved edge with its tab and snap outline as today',
    async (page, errors) => {
      await docked(page, ['__a', '__b']);
      try {
        await js(page, "hubSet(true,'menu');1");
        const f = await js<{ inSurface: boolean; inHub: boolean; sm: number; edge: string; right: number; grip: string }>(
          page,
          "(()=>{const r=NS.el.getBoundingClientRect(),b=board.getBoundingClientRect();return{inSurface:NS.el.parentElement===surface,inHub:NS.el.classList.contains('in-hub'),sm:document.querySelectorAll('.ns-chip.sm').length,edge:NS.el.dataset.edge,right:b.right-r.right,grip:getComputedStyle(NS.el.querySelector('.ns-grip')).display}})()",
        );
        expect(f).toMatchObject({ inSurface: true, inHub: false, sm: 0, edge: 'right' });
        expect(f.grip).not.toBe('none');
        expect(f.right).toBeLessThan(20);
        // the snap outline is the floating dock's own, still in the page
        expect(await js<boolean>(page, 'NS.snap.isConnected&&NS.snap.parentElement===surface')).toBe(true);
        // hidden while floating: the gold tab as before
        await js(page, "nsSetHidden(true,'menu');1");
        expect(await js<boolean>(page, "NS.tab.classList.contains('on')")).toBe(true);
        await js(page, "nsSetHidden(false,'menu');1");
        // docked again: back in the wing, and the saved edge is untouched
        await js(page, "hubSet(false,'menu');1");
        expect(await js<boolean>(page, "NS.el.parentElement===HUB.wingR&&NS.S.edge==='right'&&HUB.wingR.querySelectorAll('.ns-chip.sm').length===NS.chips.size")).toBe(true);
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
  [
    'the risen Nova and her captions never sit under a card the lanes placed',
    async (page, errors, w) => {
      await docked(page, ['__a', '__b']);
      try {
        await js(page, "(()=>{nsOpen('__a');nsPin('__a',true);nsOpen('__b');return 1})()");
        await js(page, w === 'demo' ? 'novaOnTalk(false,"button")' : '(()=>{NOVA.saying=true;novaTalkEdge();NOVA.cap.textContent="A line";return 1})()');
        await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 8_000 }).toBe('risen');
        await still(page);
        const hits = await js<string[]>(
          page,
          `(()=>{const out=[],m=nsNovaBoxes();for(const c of nsOpenCards()){const r=nsRel(c.card),box={l:r.l,t:r.t,r:r.r,b:r.b};for(const o of m)if(nsHit(box,o))out.push(c.kind);}return out})()`,
        );
        expect(hits).toEqual([]);
        expect(await js<number>(page, 'nsNovaBoxes().length')).toBeGreaterThan(0);
        await js(page, w === 'demo' ? '(()=>{if(NOVA.demo)novaDemo();return 1})()' : '(()=>{NOVA.saying=false;novaTalkEdge();return 1})()');
        await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 8_000 }).toBe('hub');
      } finally {
        await clean(page);
      }
      expect(errors).toEqual([]);
    },
  ],
];

test.describe.configure({ mode: 'serial' });

test.describe("Nova hub: Nova's chips in the right wing (app)", { tag: ['@app', '@hub', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe("Nova hub: Nova's chips in the right wing (demo)", { tag: ['@demo', '@hub', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
