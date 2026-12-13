import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova's visual surface (docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, round 65 B): a glass dock
 * of chips in #surface, one chip per kind Nova shows (NS_KINDS, nsReg), each opening its card. Slice 1, the dock: it
 * is built on the first chip (nsChip) and not drawn while there is none; by default it sits at the board's right edge,
 * 6 px in; SET.nova off takes it out of view (.ns-off) and on brings it back. Its layout (edge, place, order, hidden
 * chips, card places) is kept in canvas-terminal-nova-dock (nsSave, 300 ms after the last change and on pagehide); a
 * broken saved layout starts from the defaults and logs surface {what:'reset store'} (Review Focus 4). The tests
 * register their own kinds (names starting __) and take them out after. They run in the app and the demo.
 *
 * Task 2, the cards: a chip opens its card (nsOpen) out of the chip and folds it (nsFold); Close takes the chip away
 * (nsClose) unless the kind is live with something in it; a card moves by its header and resizes from its edges and
 * corners within 250 to 680 by at least 140 (times nsK()), kept in S.geo; the others are packed beside the dock around
 * the user's cards; a small board shrinks every card into it (Review Focus 1); a press outside or Esc folds the
 * unpinned ones, Esc in a terminal never does; the end of a talk closes the chips that are neither pinned nor live.
 * Drags are pointer events sent in the page (nsTrack listens on the window), so a drag may end past the board.
 *
 * Task 3, moving and hiding: the dots move the dock (a dashed gold slot shows where it snaps within 56 px of an edge,
 * and the drop lands exactly there), a chip dragged along the dock lands where the gold line showed, the chip menu
 * hides a chip into the tray ("N hidden") and moves it up or down, the tray's menu shows it again, Reset layout puts
 * everything back, and the key nova.dock (Ctrl+Shift+Comma), Nova's helm_action and the menus hide and show the whole
 * dock behind its tab, with a hint that never covers a card's title bar.
 *
 * Task 4, the show tool: one declared tool for every kind (show {kind, args?, open?, details?}); its kind enum and its
 * 'kind: line' list skip the test kinds (__), its description carries the time now; details and bad args run nothing;
 * open:true opens the card unless a question is on screen, otherwise the chip lands with the gold dot.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

const KIND = (label: string) =>
  `{title:'Test',icon:'',color:'var(--gold)',w:300,label:()=>${JSON.stringify(label)},tip:()=>'Test tip',meta:()=>'m',` +
  `body:b=>{b.textContent='body'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true,said:'ok'}),nd:()=>'Test'}`;

/** The tests with kinds of their own are about the dock's machinery: the To-dos and Time chips, which are always in the
 * dock (nova-chips-always.spec.ts), are taken out of it for them (reg, regWith, clean). */
const NO_ALWAYS = `for(const [k,d] of Object.entries(NS_KINDS))if(d.always&&NS.chips.has(k)){const c=NS.chips.get(k);c.card?.remove();c.btn.remove();NS.chips.delete(k);}
    NS.S.order=NS.S.order.filter(k=>!NS_KINDS[k]?.always);NS.S.hide=NS.S.hide.filter(k=>!NS_KINDS[k]?.always);if(NS.el)nsRender();`;
async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsChip==="function"'), { timeout: 30_000 }).toBe(true);
  // the dock at the board's edges is the floating mode's; docked, the chips sit in the Nova hub (nova-hub-chips.spec.ts)
  await js(page, "(()=>{if(!HUB.float)hubSet(true,'menu');return 1})()");
}
/** Registers the test kinds (__t, and __u when asked). */
async function reg(page: Page, kinds = ['__t']) {
  await js(page, `(()=>{${NO_ALWAYS}return 1})()`);
  await js(page, `${kinds.map((k) => `nsReg(${JSON.stringify(k)},${KIND(k === '__t' ? 'T' : 'U')});`).join('')}true`);
}
/** Takes the test kinds, their chips and the saved layout out again. */
async function clean(page: Page) {
  await js(page, `(()=>{for(const k of Object.keys(NS_KINDS))if(k.startsWith('__')){const c=NS.chips.get(k);c?.card?.remove();c?.btn.remove();NS.chips.delete(k);delete NS_KINDS[k];}
    NS.layer?.querySelectorAll('.ns-card').forEach(e=>e.remove());${NO_ALWAYS}
    clearTimeout(NS.saveT);NS.saveT=0;NS.S=NS_DEF();localStorage.removeItem(NS_KEY);nsRender();
    NS.dockAnim?.cancel();NS.dockAnim=null;if(NS.el){NS.el.style.translate='';NS.el.classList.remove('gone','moving','drag');nsPlaceDock();}nsHintHide();closeMenu(true);return true;})()`);
}
async function withKinds(page: Page, kinds: string[], body: () => Promise<void>) {
  await reg(page, kinds);
  try {
    await body();
  } finally {
    await clean(page);
  }
}

/** A kind of the test's own: KIND plus fields (live, has ...). */
async function regWith(page: Page, kind: string, extra = '{}') {
  await js(page, `(()=>{${NO_ALWAYS}return 1})()`);
  await js(page, `nsReg(${JSON.stringify(kind)},Object.assign(${KIND(kind.slice(2).toUpperCase())},${extra}));true`);
}
/** A drag in the page: press on sel at its point (fx, fy of its box), move by dx, dy in steps, release. */
async function drag(page: Page, sel: string, dx: number, dy: number, fx = 0.5, fy = 0.5) {
  await js(page, `(()=>{const el=document.querySelector(${JSON.stringify(sel)}),r=el.getBoundingClientRect();
    const x=r.left+r.width*${fx},y=r.top+r.height*${fy},o=(cx,cy)=>({clientX:cx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse',bubbles:true,cancelable:true,composed:true});
    el.dispatchEvent(new PointerEvent('pointerdown',o(x,y)));
    for(let i=1;i<=6;i++)window.dispatchEvent(new PointerEvent('pointermove',o(x+${dx}*i/6,y+${dy}*i/6)));
    window.dispatchEvent(new PointerEvent('pointerup',{...o(x+${dx},y+${dy}),buttons:0}));return true;})()`);
}
/** A drag held down: press on sel at its point (fx, fy of its box) and move by dx, dy in steps; release() lets go. */
async function press(page: Page, sel: string, dx: number, dy: number, fx = 0.5, fy = 0.5) {
  await js(page, `(()=>{const el=document.querySelector(${JSON.stringify(sel)}),r=el.getBoundingClientRect();
    const x=r.left+r.width*${fx},y=r.top+r.height*${fy},o=(cx,cy)=>({clientX:cx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse',bubbles:true,cancelable:true,composed:true});
    el.dispatchEvent(new PointerEvent('pointerdown',o(x,y)));
    for(let i=1;i<=6;i++)window.dispatchEvent(new PointerEvent('pointermove',o(x+${dx}*i/6,y+${dy}*i/6)));
    window.__dragAt=[x+${dx},y+${dy}];return true;})()`);
  // the drag moves once a frame
  await js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
}
async function release(page: Page) {
  await js(page, "(()=>{const [x,y]=window.__dragAt;window.dispatchEvent(new PointerEvent('pointerup',{clientX:x,clientY:y,button:0,buttons:0,pointerId:1,pointerType:'mouse',bubbles:true}));return true;})()");
}
/** An element's box in board pixels. */
const relBox = (page: Page, sel: string) =>
  js<{ l: number; t: number; w: number; h: number }>(page, `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(),b=board.getBoundingClientRect();
    return {l:r.left-b.left,t:r.top-b.top,w:r.width,h:r.height};})()`);
/** The kinds in the dock, in the order it shows them. */
const dockOrder = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('.ns-cs .ns-chip')].map(b=>b.dataset.kind)");
/** Waits until the dock stands still (its own glides and the moving scale done). */
const dockStill = (page: Page) => expect.poll(() => js<number>(page, 'NS.el.getAnimations().length')).toBe(0);
const menuItem = (page: Page, nm: string) => page.locator('.menu.on .mi').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${nm}$`) }) });
type Box = { l: number; t: number; r: number; b: number };
/** A card's box in board pixels. */
const cardBox = (page: Page, kind: string) =>
  js<Box>(page, `(()=>{const r=document.querySelector('.ns-card[data-kind=${kind}]').getBoundingClientRect(),b=board.getBoundingClientRect();
    return {l:r.left-b.left,t:r.top-b.top,r:r.right-b.left,b:r.bottom-b.top};})()`);
const boardSize = (page: Page) => js<{ w: number; h: number }>(page, 'nsDims()');
/** Waits until the open cards stand still (open springs and the placed glide done). */
async function settled(page: Page) {
  await expect.poll(() => js<number>(page, `(()=>{const n=s=>{const a=(s==='none'?'0px':s).split(' ').map(parseFloat);return Math.round(a[0]||0)+','+Math.round(a[1]||0);};
    return document.getAnimations().filter(a=>a.effect?.target?.closest?.('.ns-card')).length+
      [...document.querySelectorAll('.ns-card')].filter(c=>n(getComputedStyle(c).translate)!==n(c.style.translate)).length;})()`)).toBe(0);
}

bodies.push(['a chip makes the dock: right edge, inside the board, one chip with the gold dot', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    const dock = page.locator('.ns-dock');
    await expect(dock).toBeVisible();
    const chip = page.locator('.ns-chip[data-kind=__t]');
    await expect(chip).toHaveCount(1);
    await expect(chip).toHaveClass(/\bnew\b/);
    await expect(chip.locator('.ns-l')).toHaveText('T');
    await expect(chip).toHaveAttribute('aria-label', 'Test tip');
    await expect(dock).toHaveAttribute('aria-label', 'What Nova shows');
    const r = await js<{ d: DOMRect; b: DOMRect }>(page, "({d:document.querySelector('.ns-dock').getBoundingClientRect().toJSON(),b:board.getBoundingClientRect().toJSON()})");
    expect(r.d.left).toBeGreaterThanOrEqual(r.b.left);
    expect(r.d.top).toBeGreaterThanOrEqual(r.b.top);
    expect(r.d.right).toBeLessThanOrEqual(r.b.right);
    expect(r.d.bottom).toBeLessThanOrEqual(r.b.bottom);
    expect(r.b.right - r.d.right).toBeLessThanOrEqual(8);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['no chip, no dock', async (page, errors) => {
  await ready(page);
  await clean(page);
  expect(await js<number>(page, 'NS.chips.size')).toBe(0);
  await expect(page.locator('.ns-dock')).toBeHidden();
  // a chip that comes and goes leaves no dock behind
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    await expect(page.locator('.ns-dock')).toBeVisible();
  });
  await expect(page.locator('.ns-dock')).toBeHidden();
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova off hides the dock and on brings it back', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    await expect(page.locator('.ns-dock')).toBeVisible();
    try {
      await js(page, 'SET.nova=false;applySettings();true');
      await expect(page.locator('.ns-dock.ns-off')).toHaveCount(1);
      await expect(page.locator('.ns-dock')).toBeHidden();
    } finally {
      await js(page, 'SET.nova=true;applySettings();true');
    }
    await expect(page.locator('.ns-dock.ns-off')).toHaveCount(0);
    await expect(page.locator('.ns-dock')).toBeVisible();
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['the layout survives a reload', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    await reg(page, ['__t', '__u']);
    // new kinds go in at the front, so these two would come as ['__u','__t'] on their own: save the other order
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsChip('__u',{asked:false,by:'nova'});NS.S.order=['__t','__u'];nsSave();true");
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    // the To-dos and Time chips made at start join the order (always in the dock)
    expect(await js<string[]>(page, "NS.S.order.filter(k=>k.startsWith('__'))")).toEqual(['__t', '__u']);
    await reg(page, ['__t', '__u']);
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsChip('__u',{asked:false,by:'nova'});true");
    expect(await js<string[]>(page, "[...document.querySelectorAll('.ns-cs .ns-chip')].map(b=>b.dataset.kind)")).toEqual(['__t', '__u']);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a broken saved layout starts from the defaults', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    for (const raw of ['[]', '7', '{"edge":5,"geo":{"__t":{"x":"NaN"}}}']) {
      await js(page, `localStorage.setItem(NS_KEY,${JSON.stringify(raw)});true`);
      await page.reload({ waitUntil: 'load' });
      await ready(page);
      expect(await js<string>(page, 'NS.S.edge'), raw).toBe('right');
      expect(await js<boolean>(page, "log.entries().some(e=>e.area==='nova'&&e.msg==='surface'&&e.data?.what==='reset store')"), raw).toBe(true);
      // it still works: a chip makes the dock
      await reg(page);
      await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
      await expect(page.locator('.ns-dock')).toBeVisible();
      await clean(page);
    }
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a chip click opens its card from the chip, a second click folds it', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    const chip = page.locator('.ns-chip[data-kind=__t]');
    await expect(chip).toHaveAttribute('aria-expanded', 'false');
    await chip.click();
    const card = page.locator('.ns-card[data-kind=__t]');
    await expect(card).toBeVisible();
    await expect(card.locator('.ns-body')).toHaveText('body');
    await expect(card).toHaveAttribute('role', 'region');
    await expect(card).toHaveAttribute('aria-label', 'Test, m');
    await expect(chip).toHaveClass(/\bon\b/);
    await expect(chip).not.toHaveClass(/\bnew\b/);
    await expect(chip).toHaveAttribute('aria-expanded', 'true');
    await expect(card.locator('.ns-tools .pin')).toHaveAttribute('aria-label', 'Pin: keep it after the talk');
    await expect(card.locator('.ns-tools .fold')).toHaveAttribute('aria-label', 'Back to the dock');
    await expect(card.locator('.ns-tools .x')).toHaveAttribute('aria-label', 'Close');
    await expect(card.locator('.ns-rz')).toHaveCount(8);
    // opened by a click, the card did not take the keys
    expect(await js<boolean>(page, "document.activeElement?.closest?.('.ns-card')==null")).toBe(true);
    await chip.click();
    await expect(card).toHaveCount(0);
    await expect(chip).not.toHaveClass(/\bon\b/);
    await expect(chip).toHaveAttribute('aria-expanded', 'false');
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a pinned card stays open on a click outside; an unpinned one folds', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsOpen('__t');true");
    const card = page.locator('.ns-card[data-kind=__t]');
    await expect(card).toBeVisible();
    await card.locator('.ns-tools .pin').click();
    await expect(card).toHaveClass(/\bpinned\b/);
    expect(await js<string[]>(page, 'NS.S.pinned')).toEqual(['__t']);
    await expect(page.locator('.ns-chip[data-kind=__t]')).toHaveClass(/\bpinned\b/);
    // a press on the board, far from the card and the dock
    const b = await js<{ x: number; y: number }>(page, '(()=>{const r=board.getBoundingClientRect();return {x:r.left+12,y:r.bottom-12};})()');
    await page.mouse.click(b.x, b.y);
    await expect(card).toBeVisible();
    await js(page, "nsPin('__t',false);true");
    await expect(card).not.toHaveClass(/\bpinned\b/);
    await page.mouse.click(b.x, b.y);
    await expect(card).toHaveCount(0);
    // folded, not closed: the chip stays
    await expect(page.locator('.ns-chip[data-kind=__t]')).toHaveCount(1);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['Close removes the chip; a live kind with content only folds', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    await reg(page);
    await regWith(page, '__l', '{live:true,has:()=>true}');
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsChip('__l',{asked:false,by:'nova'});nsOpen('__t');true");
    const t = page.locator('.ns-card[data-kind=__t]');
    await expect(t).toBeVisible();
    await t.locator('.ns-tools .x').click();
    await expect(t).toHaveCount(0);
    await expect(page.locator('.ns-chip[data-kind=__t]')).toHaveCount(0);
    expect(await js<boolean>(page, "NS.chips.has('__t')")).toBe(false);
    await js(page, "nsOpen('__l');true");
    const l = page.locator('.ns-card[data-kind=__l]');
    await expect(l).toBeVisible();
    await expect(l.locator('.ns-tools .x')).toHaveAttribute('aria-label', 'Back to the dock');
    await l.locator('.ns-tools .x').click();
    await expect(l).toHaveCount(0);
    await expect(page.locator('.ns-chip[data-kind=__l]')).toHaveCount(1);
    // nsClose itself keeps it too
    await js(page, "nsClose('__l');true");
    await expect(page.locator('.ns-chip[data-kind=__l]')).toHaveCount(1);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['moving and resizing are kept, within 250 to 680 by at least 140', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    await reg(page);
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await settled(page);
    const p0 = await js<{ x: number; y: number; w: number; h: number }>(page, "(()=>{const c=NS.chips.get('__t');return {x:c.px,y:c.py,w:c.card.offsetWidth,h:c.card.offsetHeight};})()");
    // the header, on the title (not a tool button), by a move that stays on the board wherever the card opened
    // (Nova's ball left by an earlier test pushes it into another lane, near an edge)
    const b0 = await boardSize(page);
    const dx = p0.x >= 120 ? -120 : 120, dy = p0.y + p0.h + 40 <= b0.h ? 40 : -40;
    await drag(page, '.ns-card[data-kind=__t] .ns-t', dx, dy, 0.2, 0.5);
    const g1 = await js<{ x: number; y: number; w: number; h: number | null }>(page, 'NS.S.geo.__t');
    expect(Math.abs(g1.x - (p0.x + dx))).toBeLessThanOrEqual(1);
    expect(Math.abs(g1.y - (p0.y + dy))).toBeLessThanOrEqual(1);
    expect(g1.h).toBeNull();
    // the bottom right corner, far past the board: the widest a card may be, the board's height at most
    await drag(page, '.ns-card[data-kind=__t] .ns-rz[data-rz=se]', 1000, 1000);
    const k = await js<number>(page, 'nsK()');
    const dims = await boardSize(page);
    const g2 = await js<{ x: number; y: number; w: number; h: number }>(page, 'NS.S.geo.__t');
    expect(g2.w).toBe(Math.round(680 * k));
    expect(g2.h).toBeLessThanOrEqual(dims.h - 16);
    expect(g2.h).toBeGreaterThanOrEqual(Math.round(140 * k));
    // still inside the board
    expect(g2.x).toBeGreaterThanOrEqual(0);
    expect(g2.y).toBeGreaterThanOrEqual(0);
    expect(g2.x + g2.w).toBeLessThanOrEqual(dims.w);
    expect(g2.y + g2.h).toBeLessThanOrEqual(dims.h);
    // the smallest: 250 by 140
    await drag(page, '.ns-card[data-kind=__t] .ns-rz[data-rz=nw]', 2000, 2000);
    const g3 = await js<{ w: number; h: number }>(page, 'NS.S.geo.__t');
    expect(g3.w).toBe(Math.round(250 * k));
    expect(g3.h).toBe(Math.round(140 * k));
    // the saved place opens the card there after a reload
    await js(page, 'nsWrite();true');
    const g = await js<{ x: number; y: number; w: number; h: number }>(page, 'NS.S.geo.__t');
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    await reg(page);
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await settled(page);
    const r = await cardBox(page, '__t');
    expect(Math.abs(r.l - g.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.t - g.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.r - r.l - g.w)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.b - r.t - g.h)).toBeLessThanOrEqual(1);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['automatic placement flows around a card the user placed', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    for (const k of ['__a', '__b', '__c']) await regWith(page, k);
    await js(page, "for(const k of ['__a','__b','__c'])nsChip(k,{asked:false,by:'nova'});nsOpen('__a');true");
    await expect(page.locator('.ns-card[data-kind=__a]')).toBeVisible();
    await settled(page);
    // by hand, into the middle of the lane beside the dock
    await js(page, `(()=>{const c=NS.chips.get('__a'),{h}=nsDims(),ch=Math.round(200*nsK());
      NS.S.geo.__a={x:Math.round(c.px),y:Math.round(h/2-ch/2),w:c.card.offsetWidth,h:ch};nsLayout();return true;})()`);
    await js(page, "nsOpen('__b');nsOpen('__c');true");
    await expect(page.locator('.ns-card')).toHaveCount(3);
    await settled(page);
    const dims = await boardSize(page);
    const boxes = await Promise.all(['__a', '__b', '__c'].map((k) => cardBox(page, k)));
    const hit = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      expect(a.l).toBeGreaterThanOrEqual(-1);
      expect(a.t).toBeGreaterThanOrEqual(-1);
      expect(a.r).toBeLessThanOrEqual(dims.w + 1);
      expect(a.b).toBeLessThanOrEqual(dims.h + 1);
      for (let j = i + 1; j < boxes.length; j++) expect(hit(a, boxes[j]), `${i} and ${j}`).toBe(false);
    }
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a small board keeps every card reachable', async (page, errors, w) => {
  await ready(page);
  await clean(page);
  try {
    // the demo can make the board small; in the app the saved card is bigger than the board anyway
    if (w === 'demo') await page.setViewportSize({ width: 900, height: 600 });
    await reg(page);
    await js(page, "NS.S.geo.__t={x:1600,y:40,w:680,h:900};nsChip('__t',{asked:false,by:'nova'});nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await settled(page);
    const dims = await boardSize(page);
    const r = await cardBox(page, '__t');
    expect(r.l).toBeGreaterThanOrEqual(-1);
    expect(r.t).toBeGreaterThanOrEqual(-1);
    expect(r.r).toBeLessThanOrEqual(dims.w + 1);
    expect(r.b).toBeLessThanOrEqual(dims.h + 1);
    expect(r.b - r.t).toBeLessThanOrEqual(dims.h - 16 + 1);
    // the saved place is kept for a bigger board
    expect(await js<number>(page, 'NS.S.geo.__t.x')).toBe(1600);
  } finally {
    if (w === 'demo') await page.setViewportSize({ width: 1280, height: 800 });
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Esc inside a card folds it; Esc in a terminal does not', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsOpen('__t',{focus:true});true");
    const card = page.locator('.ns-card[data-kind=__t]');
    await expect(card).toBeVisible();
    expect(await js<boolean>(page, "!!document.activeElement?.closest?.('.ns-card')")).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    // a terminal has the keys: its Esc is the shell's
    await js(page, "(()=>{if(!tiles.some(t=>t.kind==='term'&&t.term&&t.state!=='dead'))newTerm();return true;})()");
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&!!t.term)")).toBe(true);
    await js(page, "nsOpen('__t');true");
    await expect(card).toBeVisible();
    await js(page, "(()=>{const t=tiles.find(t=>t.kind==='term'&&t.term);bringToFront(t);t.term.focus();return true;})()");
    await expect.poll(() => js<boolean>(page, "!!document.activeElement?.closest?.('.xterm')")).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    // nothing has the keys: the end of Helm's Esc chain folds it
    await js(page, 'document.activeElement?.blur();true');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['the end of a talk closes unpinned non-live chips', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    await reg(page);
    await regWith(page, '__p');
    await regWith(page, '__l', '{live:true,has:()=>false}');
    await js(page, "for(const k of ['__t','__p','__l'])nsChip(k,{asked:false,by:'nova'});nsPin('__p',true);nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await js(page, 'nsTalkEnded();true');
    await expect(page.locator('.ns-card[data-kind=__t]')).toHaveCount(0);
    await expect(page.locator('.ns-chip[data-kind=__t]')).toHaveCount(0);
    await expect(page.locator('.ns-chip[data-kind=__p]')).toHaveCount(1);
    await expect(page.locator('.ns-chip[data-kind=__l]')).toHaveCount(1);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a card folded during a drag ends the drag quietly', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await settled(page);
    for (const sel of ['.ns-t', '.ns-rz[data-rz=se]']) {
      // press and move past the threshold, then the card folds (the talk ends, Nova, an Esc) while the pointer is down
      await js(page, `(()=>{const el=document.querySelector('.ns-card[data-kind=__t] ${sel}'),r=el.getBoundingClientRect(),x=r.left+r.width*.3,y=r.top+r.height/2;
        const o=(cx,cy)=>({clientX:cx,clientY:cy,button:0,buttons:1,pointerId:1,pointerType:'mouse',bubbles:true,cancelable:true,composed:true});
        window.__dragAt=[x,y];el.dispatchEvent(new PointerEvent('pointerdown',o(x,y)));window.dispatchEvent(new PointerEvent('pointermove',o(x+30,y+10)));
        nsFold('__t');return true;})()`);
      for (let i = 1; i <= 3; i++) {
        await js(page, `(()=>{const [x,y]=window.__dragAt;window.dispatchEvent(new PointerEvent('pointermove',{clientX:x+30+${i * 20},clientY:y+10,buttons:1,pointerId:1,bubbles:true}));return true;})()`);
        await js(page, 'new Promise(r=>requestAnimationFrame(()=>r(true)))');
      }
      await js(page, "(()=>{const [x,y]=window.__dragAt;window.dispatchEvent(new PointerEvent('pointerup',{clientX:x+90,clientY:y+10,pointerId:1,bubbles:true}));return true;})()");
      await expect(page.locator('.ns-card[data-kind=__t]')).toHaveCount(0);
      expect(await js<unknown>(page, 'NS.S.geo.__t??null')).toBeNull();
      expect(await js<boolean>(page, "document.body.classList.contains('dragging')")).toBe(false);
      await js(page, "nsOpen('__t');true");
      await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
      await settled(page);
    }
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a chip opened again while Close shrinks it stays whole', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    // the card folds (190 ms), then the chip shrinks (180 ms); reduced motion has no shrink. The shrink is held where it
    // starts (paused), so the open below always lands while it runs: a poll alone can miss a 180 ms window under load
    await js(page, "(()=>{const b=NS.chips.get('__t').btn,an=b.animate;b.animate=function(...a){const x=an.apply(this,a);if(a[1]?.fill==='forwards'){x.pause();delete b.animate;}return x};return true})()");
    await js(page, "nsClose('__t');true");
    await expect.poll(() => js<boolean>(page, "RM.matches||(NS.chips.get('__t')?.shrink?.playState==='paused'&&!!NS.chips.get('__t').closing)")).toBe(true);
    await js(page, "delete NS.chips.get('__t')?.btn.animate;nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await expect(page.locator('.ns-chip[data-kind=__t]')).toHaveCount(1);
    await expect.poll(() => js<string>(page, "(()=>{const b=NS.chips.get('__t').btn;return b.getAnimations().length+' '+getComputedStyle(b).opacity+' '+getComputedStyle(b).transform;})()")).toBe('0 1 none');
    expect(await js<boolean>(page, "NS.chips.has('__t')&&!NS.chips.get('__t').closing")).toBe(true);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a card whose content grows stays inside the board', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    await regWith(page, '__g', "{body:b=>{b.textContent='';for(let i=0;i<(window.__nsLines||1);i++){const d=document.createElement('div');d.textContent='line '+i;b.append(d);}}}");
    await js(page, "window.__nsLines=1;nsChip('__g',{asked:false,by:'nova'});nsOpen('__g');true");
    await expect(page.locator('.ns-card[data-kind=__g]')).toBeVisible();
    await settled(page);
    // moved low on the board with no height of its own
    await js(page, "(()=>{const {h}=nsDims();NS.S.geo.__g={x:40,y:h-160,w:300,h:null};nsLayout();return true;})()");
    await settled(page);
    const dims = await boardSize(page);
    expect((await cardBox(page, '__g')).t).toBeGreaterThan(dims.h / 2);
    // its content grows to more than the board's height
    await js(page, "window.__nsLines=200;nsPaintSoon('__g');true");
    await expect(page.locator('.ns-card[data-kind=__g] .ns-body > div')).toHaveCount(200);
    await settled(page);
    const r = await cardBox(page, '__g');
    expect(r.t).toBeGreaterThanOrEqual(-1);
    expect(r.b).toBeLessThanOrEqual(dims.h + 1);
  } finally {
    await js(page, 'delete window.__nsLines;true');
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the dock key hides and shows the dock, and so does Nova', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    await expect(page.locator('.ns-dock')).toBeVisible();
    // the hide button and the tab carry the key (hold-Ctrl key tips and their own tips)
    const key = await js<string>(page, "hkSub('nova.dock')");
    expect(key).toBe('Ctrl+Shift+,');
    await expect(page.locator('.ns-hide')).toHaveAttribute('data-key', 'nova.dock');
    await expect(page.locator('.ns-tab')).toHaveAttribute('data-key', 'nova.dock');
    await js(page, 'document.activeElement?.blur();true');
    await page.keyboard.press('Control+Shift+Comma');
    await expect(page.locator('.ns-tab.on')).toHaveCount(1);
    await expect.poll(() => js<string>(page, 'getComputedStyle(NS.el).visibility')).toBe('hidden');
    expect(await js<boolean>(page, 'NS.S.hidden')).toBe(true);
    // the hint names the key and the way back
    await expect(page.locator('.ns-hint')).toHaveText(`Dock hidden. Bring it back from this tab, ${key} or Nova's right-click menu.`);
    await page.keyboard.press('Control+Shift+Comma');
    await expect(page.locator('.ns-tab.on')).toHaveCount(0);
    await expect.poll(() => js<string>(page, 'getComputedStyle(NS.el).visibility')).toBe('visible');
    await expect(page.locator('.ns-hint.on')).toHaveCount(0);
    // Nova's helm_action runs the same key and says where it left the dock
    const a = await js<{ ok?: boolean; said?: string }>(page, "novaRunTool('helm_action',{id:'nova.dock'})");
    expect(a).toMatchObject({ ok: true, said: 'The dock is hidden.' });
    await expect(page.locator('.ns-tab.on')).toHaveCount(1);
    // the tab brings it back
    await page.locator('.ns-tab').click();
    await expect.poll(() => js<string>(page, 'getComputedStyle(NS.el).visibility')).toBe('visible');
    const b = await js<{ ok?: boolean; said?: string }>(page, "novaRunTool('helm_action',{id:'nova.dock'})");
    expect(b).toMatchObject({ ok: true, said: 'The dock is hidden.' });
    const c = await js<{ ok?: boolean; said?: string }>(page, "novaRunTool('helm_action',{id:'nova.dock'})");
    expect(c).toMatchObject({ ok: true, said: 'The dock is shown.' });
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['the snap outline is where the dock lands', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    for (const k of ['__a', '__b', '__c']) await regWith(page, k);
    await js(page, "for(const k of ['__a','__b','__c'])nsChip(k,{asked:true,by:'nova'});true");
    await expect(page.locator('.ns-dock')).toBeVisible();
    await dockStill(page);
    for (const edge of ['left', 'top', 'bottom', 'right']) {
      // the dock's near side 20 px from that edge, its middle in the middle of the other way
      const m = await js<{ dx: number; dy: number }>(page, `(()=>{const {w,h}=nsDims(),db=NS.db,dw=NS.el.offsetWidth,dh=NS.el.offsetHeight,e=${JSON.stringify(edge)};
        const x=e==='left'?20:e==='right'?w-dw-20:(w-dw)/2,y=e==='top'?20:e==='bottom'?h-dh-20:(h-dh)/2;return {dx:x-db.l,dy:y-db.t};})()`);
      await press(page, '.ns-dock .ns-dots', m.dx, m.dy);
      await expect(page.locator('.ns-snap.on')).toHaveCount(1);
      await expect.poll(() => js<number>(page, "NS.snap.getAnimations().filter(a=>a.transitionProperty!=='opacity').length")).toBe(0);
      const snap = await relBox(page, '.ns-snap');
      await release(page);
      await expect(page.locator('.ns-snap.on')).toHaveCount(0);
      await dockStill(page);
      expect(await js<string>(page, 'NS.S.edge'), edge).toBe(edge);
      const dock = await relBox(page, '.ns-dock');
      for (const f of ['l', 't', 'w', 'h'] as const) expect(Math.abs(dock[f] - snap[f]), `${edge} ${f}: ${dock[f]} vs ${snap[f]}`).toBeLessThanOrEqual(1);
    }
    // anywhere else it stays where it was let go: the board's middle (Nova's ball, when an earlier test left it on the
    // right, pushes the right edge's dock down near the bottom, so a plain move left would still be within the snap)
    const mid = await js<{ dx: number; dy: number }>(page, "(()=>{const {w,h}=nsDims(),db=NS.db;return {dx:(w-NS.el.offsetWidth)/2-db.l,dy:(h-NS.el.offsetHeight)/2-db.t};})()");
    await press(page, '.ns-dock .ns-dots', mid.dx, mid.dy);
    await expect(page.locator('.ns-snap.on')).toHaveCount(0);
    await release(page);
    expect(await js<string>(page, 'NS.S.edge')).toBe('free');
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the hide hint never covers a card title', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    for (const edge of ['right', 'left', 'top', 'bottom']) {
      await js(page, `nsSetHidden(false);NS.S.edge=${JSON.stringify(edge)};NS.S.orient=${JSON.stringify(edge === 'top' || edge === 'bottom' ? 'h' : 'v')};NS.S.along=null;
        nsChip('__t',{asked:true,by:'nova'});nsOpen('__t');nsPin('__t',true);true`);
      await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
      await settled(page);
      // hidden: the pinned card stays open, beside the tab
      await js(page, "nsSetHidden(true,'key');true");
      await settled(page);
      await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
      const r = await js<{ on: boolean; h: DOMRect; c: DOMRect }>(page, "({on:NS.hint.classList.contains('on'),h:NS.hint.getBoundingClientRect().toJSON(),c:document.querySelector('.ns-card[data-kind=__t] .ns-h').getBoundingClientRect().toJSON()})");
      if (r.on) {
        const hit = r.h.left < r.c.right && r.h.right > r.c.left && r.h.top < r.c.bottom && r.h.bottom > r.c.top;
        expect(hit, `${edge}: the hint covers the card's title bar`).toBe(false);
        // inside the board
        const b = await js<DOMRect>(page, 'board.getBoundingClientRect().toJSON()');
        expect(r.h.left).toBeGreaterThanOrEqual(b.left);
        expect(r.h.right).toBeLessThanOrEqual(b.right);
        expect(r.h.top).toBeGreaterThanOrEqual(b.top);
        expect(r.h.bottom).toBeLessThanOrEqual(b.bottom);
      }
      await js(page, "nsSetHidden(false);nsPin('__t',false);nsFold('__t');true");
      await expect(page.locator('.ns-card[data-kind=__t]')).toHaveCount(0);
    }
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a chip dragged along the dock lands where the line showed and stays after reload', async (page, errors) => {
  await ready(page);
  await clean(page);
  try {
    for (const k of ['__a', '__b', '__c']) await regWith(page, k);
    await js(page, "for(const k of ['__a','__b','__c'])nsChip(k,{asked:true,by:'nova'});true");
    await dockStill(page);
    const before = await dockOrder(page);
    const first = before[0];
    // down past the last chip's middle
    const dy = await js<number>(page, `(()=>{const cs=[...document.querySelectorAll('.ns-cs .ns-chip')].map(b=>b.getBoundingClientRect());return cs[2].top+cs[2].height/2-(cs[0].top+cs[0].height/2)+8;})()`);
    await press(page, `.ns-chip[data-kind=${first}]`, 0, dy);
    await expect(page.locator('.ns-drop.on')).toHaveCount(1);
    await expect.poll(() => js<number>(page, 'NS.drop.getAnimations().length')).toBe(0);
    // where the line is: after this many of the other chips
    const n = await js<number>(page, `(()=>{const r=NS.drop.getBoundingClientRect(),y=r.top+r.height/2;
      return [...document.querySelectorAll('.ns-cs .ns-chip')].filter(b=>b.dataset.kind!==${JSON.stringify(first)}).filter(b=>{const q=b.getBoundingClientRect();return q.top+q.height/2<y;}).length;})()`);
    expect(n).toBe(2);
    await release(page);
    await expect(page.locator('.ns-drop.on')).toHaveCount(0);
    const others = before.filter((k) => k !== first);
    const want = [...others.slice(0, n), first, ...others.slice(n)];
    await expect.poll(() => dockOrder(page)).toEqual(want);
    await expect(page.locator('.ns-chip.lift')).toHaveCount(0);
    // kept (300 ms after the change), and so after a reload
    await expect.poll(() => js<string[]>(page, 'JSON.parse(localStorage.getItem(NS_KEY)||"{}").order||[]')).toEqual(want);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    for (const k of ['__a', '__b', '__c']) await regWith(page, k);
    await js(page, "for(const k of ['__a','__b','__c'])nsChip(k,{asked:true,by:'nova'});true");
    expect(await dockOrder(page)).toEqual(want);
  } finally {
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['hide a chip, find it in the tray, show it again', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t', '__u'], async () => {
    await js(page, "nsChip('__t',{asked:true,by:'nova'});nsChip('__u',{asked:true,by:'nova'});true");
    const chip = page.locator('.ns-cs .ns-chip[data-kind=__t]');
    await expect(chip).toBeVisible();
    await chip.click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js(page, 'menu.dataset.from')).toBe('ns-chip');
    await menuItem(page, 'Hide this chip').click();
    await expect(page.locator('.ns-cs .ns-chip[data-kind=__t]')).toHaveCount(0);
    const tray = page.locator('.ns-tray');
    await expect(tray).toBeVisible();
    await expect(tray.locator('.ns-l')).toHaveText('1 hidden');
    expect(await js<string[]>(page, 'NS.S.hide')).toEqual(['__t']);
    await tray.click();
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js(page, 'menu.dataset.from')).toBe('ns-tray');
    const item = menuItem(page, 'Test tip');
    await expect(item).toHaveCount(1);
    await expect(item.locator('.sub')).toHaveText('Show');
    // one hidden chip: no Show all
    await expect(menuItem(page, 'Show all')).toHaveCount(0);
    await item.click();
    await expect(page.locator('.ns-cs .ns-chip[data-kind=__t]')).toHaveCount(1);
    await expect(tray).toBeHidden();
    expect(await js<string[]>(page, 'NS.S.hide')).toEqual([]);
    // two hidden: Show all brings both back
    await js(page, "nsHideChip('__t');nsHideChip('__u');true");
    await expect(tray.locator('.ns-l')).toHaveText('2 hidden');
    await tray.click();
    await menuItem(page, 'Show all').click();
    await expect(page.locator('.ns-cs .ns-chip')).toHaveCount(2);
    await expect(tray).toBeHidden();
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['Reset layout puts the dock, order, hidden chips and cards back', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t', '__u'], async () => {
    await js(page, "nsChip('__t',{asked:true,by:'nova'});nsChip('__u',{asked:true,by:'nova'});nsOpen('__t');true");
    await expect(page.locator('.ns-card[data-kind=__t]')).toBeVisible();
    await settled(page);
    // the user's layout: the left edge, the old order, a hidden chip, a card moved and sized by hand
    await js(page, `(()=>{NS.S.edge='left';NS.S.order=['__t','__u'];NS.S.geo.__t={x:300,y:120,w:Math.round(420*nsK()),h:Math.round(260*nsK())};
      nsFlip(()=>nsRender());nsHideChip('__u');nsSave();return true;})()`);
    await expect(page.locator('.ns-tray')).toBeVisible();
    await settled(page);
    await dockStill(page);
    // the dock's own menu, on its grip
    await page.locator('.ns-dock .ns-dots').click({ button: 'right' });
    expect(await js(page, 'menu.dataset.from')).toBe('ns-dock');
    await menuItem(page, 'Reset layout').click();
    const S = await js<{ edge: string; hide: string[]; geo: object; order: string[] }>(page, 'NS.S');
    expect(S.edge).toBe('right');
    expect(S.hide).toEqual([]);
    expect(S.geo).toEqual({});
    // the newest first
    expect(S.order).toEqual(['__u', '__t']);
    await expect(page.locator('.ns-tray')).toBeHidden();
    await expect.poll(() => dockOrder(page)).toEqual(['__u', '__t']);
    await dockStill(page);
    const d = await js<{ d: DOMRect; b: DOMRect }>(page, "({d:NS.el.getBoundingClientRect().toJSON(),b:board.getBoundingClientRect().toJSON()})");
    expect(d.b.right - d.d.right).toBeLessThanOrEqual(8);
    // the card is back beside the dock, at its own width
    await settled(page);
    await expect.poll(() => js<number>(page, "document.querySelector('.ns-card[data-kind=__t]').offsetWidth")).toBe(await js<number>(page, 'Math.round(300*nsK())'));
    const c = await cardBox(page, '__t');
    expect(c.r).toBeLessThanOrEqual(d.d.left - d.b.left + 1);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['Move up from the chip menu reorders without a mouse drag', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t', '__u'], async () => {
    await js(page, "nsChip('__t',{asked:true,by:'nova'});nsChip('__u',{asked:true,by:'nova'});true");
    const before = await dockOrder(page);
    const second = before[1];
    await page.locator(`.ns-chip[data-kind=${second}]`).click({ button: 'right' });
    await expect(menuItem(page, 'Move up')).toHaveCount(1);
    // the last chip cannot go further down
    await expect(menuItem(page, 'Move down')).toHaveCount(0);
    await menuItem(page, 'Move up').click();
    await expect.poll(() => dockOrder(page)).toEqual([second, before[0]]);
    // the keys stay on the chip that moved
    expect(await js<string>(page, 'document.activeElement?.dataset?.kind')).toBe(second);
    await expect.poll(() => js<string[]>(page, 'JSON.parse(localStorage.getItem(NS_KEY)||"{}").order||[]')).toEqual(expect.arrayContaining([second]));
    expect((await js<string[]>(page, 'NS.S.order')).filter((k) => k.startsWith('__'))).toEqual([second, before[0]]);
  });
  expect(errors).toEqual([]);
}]);

/** A kind with fields for the show tool: what (a or b, needed), n (1 to 5); its act counts its runs in __showRuns. */
const SHOW_KIND =
  `Object.assign(${KIND('S')},{params:{type:'object',properties:{what:{type:'string',enum:['a','b']},n:{type:'integer',minimum:1,maximum:5}},required:['what']},` +
  `act:a=>{globalThis.__showRuns=(globalThis.__showRuns||0)+1;return{ok:true,said:'Ran '+a.what+'.'};},nd:a=>'S: '+a.what})`;
async function withShowKind(page: Page, body: () => Promise<void>) {
  await js(page, `globalThis.__showRuns=0;nsReg('__s',${SHOW_KIND});true`);
  try {
    await body();
  } finally {
    await js(page, 'delete globalThis.__showRuns;true');
    await clean(page);
  }
}
const showRuns = (page: Page) => js<number>(page, 'globalThis.__showRuns');
type Answer = { ok?: boolean; error?: string; said?: string; tool?: string; description?: string; parameters?: string; choices?: string[] };
const show = (page: Page, a: object) => js<Answer>(page, `novaRunTool('show',${JSON.stringify(a)})`);

bodies.push(['the catalog declares show with its kinds and the time', async (page, errors) => {
  await ready(page);
  await clean(page);
  // a kind the catalog declares (no __), and a test kind it never does
  await js(page, `nsReg('zzshow',${KIND('Z')});nsReg('__t',${KIND('T')});true`);
  try {
    const t = await js<{ name: string; description: string; parameters: any }>(page, "novaTools(true).find(t=>t.name==='show')");
    expect(t, 'show is declared').toBeTruthy();
    const kinds = await js<string[]>(page, "Object.keys(NS_KINDS).filter(k=>!k.startsWith('__'))");
    expect(t.parameters.properties.kind.enum).toEqual(kinds);
    expect(t.parameters.properties.kind.enum).toContain('zzshow');
    expect(t.parameters.properties.kind.enum).not.toContain('__t');
    expect(t.parameters.required).toEqual(['kind']);
    for (const p of ['args', 'open', 'details']) expect(t.parameters.properties[p], p).toBeTruthy();
    expect(t.description.startsWith(await js<string>(page, 'NS_SHOW_HEAD'))).toBe(true);
    expect(t.description).toMatch(/Now: \w+ \d{4}-\d{2}-\d{2} \d{2}:\d{2} local\./);
    expect(t.description).toContain('zzshow: a test kind');
    expect(t.description).not.toContain('__t');
    // measured 2026-12-10 in the demo with the pad, time and answer kinds: 830 characters (about 851 with this test kind); 1,104 with news and digest (measured again in the demo, 2026-12-11); 1,359 with the error kind (demo, 2026-12-11); 1,524 with error and claude (measured in the demo, 2026-12-11); 1,714 with the command kind (demo, 2026-12-11; the limit 1,950, ruling P25 of slice 5); 1,890 with the plan kind too (measured in the demo, 2026-12-11); 2,007 with the task kind (measured in the demo, 2026-12-11; the limit 2,100, ruling T15 of slice 6)
    expect(t.description.length).toBeLessThan(2100);
    // nsNowLine follows the surface's clock
    expect(await js<string>(page, 'nsNowLine()')).toMatch(/^Now: (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) \d{4}-\d{2}-\d{2} \d{2}:\d{2} local\.$/);
  } finally {
    await js(page, 'delete NS_KINDS.zzshow;true');
    await clean(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["details answers the kind's fields and runs nothing", async (page, errors) => {
  await ready(page);
  await clean(page);
  await withShowKind(page, async () => {
    const r = await show(page, { kind: '__s', details: true });
    expect(r.ok).toBe(true);
    expect(r.tool).toBe('__s');
    expect(r.description).toBe('a test kind');
    expect(JSON.parse(r.parameters!).required).toEqual(['what']);
    expect(await showRuns(page)).toBe(0);
    // nothing shown either
    await expect(page.locator('.ns-chip[data-kind=__s]')).toHaveCount(0);
    // an unknown kind answers the kinds, never runs
    const u = await show(page, { kind: 'nope' });
    expect(u.error).toMatch(/^No such card\./);
    expect(await showRuns(page)).toBe(0);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['bad args answer the field and the schema and run nothing', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withShowKind(page, async () => {
    for (const [args, want] of [
      ['not json', /^show: args must be a JSON object\.$/],
      ['{"n":2}', /^__s: what is needed\.$/],
      ['{"what":"c"}', /^__s: what must be one of a, b\.$/],
      ['{"what":"a","n":9}', /^__s: n must be a number from 1 to 5\.$/],
      ['{"what":"a","x":1}', /^__s: x is not one of its arguments\.$/],
      ['[1]', /^__s: args must be a JSON object\.$/],
    ] as const) {
      const r = await show(page, { kind: '__s', args });
      expect(r.error, args).toMatch(want);
      expect(JSON.parse(r.parameters!).properties.what.enum, args).toEqual(['a', 'b']);
    }
    expect(await showRuns(page)).toBe(0);
    await expect(page.locator('.ns-chip[data-kind=__s]')).toHaveCount(0);
    // nulls count as left out; a good call runs once
    const ok = await show(page, { kind: '__s', args: '{"what":"b","n":null}' });
    expect(ok).toEqual({ ok: true, said: 'Ran b.' });
    expect(await showRuns(page)).toBe(1);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a call without args is a read: required fields are for calls that set something', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withShowKind(page, async () => {
    // no args, blank args or {}: the act runs (a read), though the schema requires what
    for (const a of [{ kind: '__s' }, { kind: '__s', args: ' ' }, { kind: '__s', args: '{}' }]) {
      const r = await show(page, a);
      expect(r.error, JSON.stringify(a)).toBeUndefined();
      expect(r.said, JSON.stringify(a)).toBe('Ran undefined.');
    }
    expect(await showRuns(page)).toBe(3);
    // args without a required field are still refused, also when it is sent as null; nothing runs
    for (const args of ['{"n":2}', '{"what":null}', '{"what":""}']) {
      const r = await show(page, { kind: '__s', args });
      expect(r.error, args).toBe('__s: what is needed.');
    }
    expect(await showRuns(page)).toBe(3);
  });
  // the answer kind the same way: a read answers, a call without q is refused
  expect((await show(page, { kind: 'answer', args: '{"a":"x"}' })).error).toBe('answer: q is needed.');
  // pad and time reads answer exactly what their acts answer for no args
  for (const k of ['pad', 'time']) {
    const direct = await js<unknown>(page, `(async()=>novaResult(await NS_KINDS.${k}.act({},{cancelled:false})))()`);
    expect(await show(page, { kind: k }), k).toEqual(direct);
  }
  await js(page, "for(const k of ['pad','time']){const c=NS.chips.get(k);c?.card?.remove();c?.btn.remove();NS.chips.delete(k);}nsRender();true");
  expect(errors).toEqual([]);
}]);

bodies.push(['open:true opens the card; without it the chip lands with the gold dot', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withShowKind(page, async () => {
    expect((await show(page, { kind: '__s', args: '{"what":"a"}' })).ok).toBe(true);
    const chip = page.locator('.ns-chip[data-kind=__s]');
    await expect(chip).toHaveCount(1);
    await expect(chip).toHaveClass(/\bnew\b/);
    await expect(page.locator('.ns-card[data-kind=__s]')).toHaveCount(0);
    // asked to see it: the card opens with the fresh ring, the dot goes
    expect((await show(page, { kind: '__s', open: true, args: '{"what":"b"}' })).ok).toBe(true);
    const card = page.locator('.ns-card[data-kind=__s]');
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/\bfresh\b/);
    await expect(chip).not.toHaveClass(/\bnew\b/);
    expect(await showRuns(page)).toBe(2);
    // shown again while open: the card comes to the front with the fresh ring, no second card
    // (the ring and the ping from the open above taken off, so what follows is this call's own)
    await js(page, "document.querySelector('.ns-card[data-kind=__s]').classList.remove('fresh');document.querySelector('.ns-chip[data-kind=__s]').classList.remove('ping');true");
    expect((await show(page, { kind: '__s', args: '{"what":"a"}' })).ok).toBe(true);
    await expect(card).toHaveClass(/\bfresh\b/);
    await expect(card).toHaveCount(1);
    // the user is looking at the card: the chip gets no gold dot and no ping, and folding leaves none behind
    await expect(chip).not.toHaveClass(/\bnew\b/);
    await expect(chip).not.toHaveClass(/\bping\b/);
    expect(await js<boolean>(page, "NS.chips.get('__s').unseen")).toBe(false);
    await js(page, "nsFold('__s');true");
    await expect(card).toHaveCount(0);
    await expect(chip).not.toHaveClass(/\bnew\b/);
    // an act waiting for the user's approval shows nothing and passes the answer through
    await js(page, "NS_KINDS.__s.act=()=>({needs_approval:true,phrase:'I approve it',said:'Ask.'});true");
    const ap = await js<{ needs_approval?: boolean }>(page, `novaRunTool('show',{kind:'__s',open:true,args:'{"what":"a"}'})`);
    expect(ap.needs_approval).toBe(true);
    await expect(card).toHaveCount(0);
    await expect(chip).not.toHaveClass(/\bnew\b/);
    // a failed act shows nothing new
    await js(page, "NS_KINDS.__s.act=()=>({error:'It broke.'});nsClose('__s');true");
    await expect(chip).toHaveCount(0);
    expect((await show(page, { kind: '__s', open: true, args: '{"what":"a"}' })).error).toBe('It broke.');
    await expect(chip).toHaveCount(0);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a question on screen keeps the card closed', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withShowKind(page, async () => {
    await js(page, "window.__q=askChoice('A question','Its body',[['a','First'],['b','Second',true]]);true");
    await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(true);
    try {
      expect((await show(page, { kind: '__s', open: true, args: '{"what":"a"}' })).ok).toBe(true);
      const chip = page.locator('.ns-chip[data-kind=__s]');
      await expect(chip).toHaveCount(1);
      await expect(chip).toHaveClass(/\bnew\b/);
      await expect(page.locator('.ns-card[data-kind=__s]')).toHaveCount(0);
    } finally {
      await page.keyboard.press('Escape');
      await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(false);
    }
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['What Nova did words show calls', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withShowKind(page, async () => {
    const words = (a: object) => js<{ label: string; arg: string }>(page, `ndWords('show',${JSON.stringify(a)})`);
    // the kind's own words for what its args do
    expect((await words({ kind: '__s', args: '{"what":"a"}' })).label).toBe('S: a');
    // no args: the card shown, by its title
    expect((await words({ kind: '__s' })).label).toBe('Showed the test');
    expect((await words({ kind: '__s', args: 'not json' })).label).toBe('Showed the test');
    expect((await words({ kind: 'nope' })).label).toBe('Show a card');
  });
  expect(errors).toEqual([]);
}]);

/* ---- the final review's fixes ---- */
/** No pad or time chip, card or data; the dock's layout back to its defaults. */
async function noKinds(page: Page) {
  await js(page, `(()=>{PAD=PAD_DEF();padSave();TIME=TIME_DEF();timeSave();timeArm();closeMenu(true);
    for(const k of ['pad','time']){const c=NS.chips.get(k);c?.card?.remove();c?.btn.remove();NS.chips.delete(k);}
    clearTimeout(NS.saveT);NS.saveT=0;NS.S=NS_DEF();localStorage.removeItem(NS_KEY);if(NS.el)nsRender();return true;})()`);
}
const menuNames = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('.menu.on .mi .nm')].map(e=>e.textContent)");

bodies.push(["Nova's menu and the dock's open To-dos and Timers and reminders by hand", async (page, errors) => {
  await ready(page);
  await noKinds(page);
  try {
    // Nova's menu: the two items, then a click opens the card with its chip made first (no talk)
    await js(page, 'novaMenu(300,300,"btn");true');
    await expect(page.locator('.menu.on')).toBeVisible();
    const names = await menuNames(page);
    expect(names).toContain('To-dos');
    expect(names).toContain('Timers and reminders');
    expect(names.indexOf('To-dos')).toBeLessThan(names.indexOf('Dock: show or hide'));
    await menuItem(page, 'To-dos').click();
    await expect(page.locator('.ns-card[data-kind=pad]')).toHaveCount(1);
    expect(await js<boolean>(page, "NS.chips.has('pad')&&!NS.chips.get('pad').btn.classList.contains('new')")).toBe(true);
    expect(await js<boolean>(page, 'NOVA.live')).toBe(false);
    // the dock's menu (right-click on the dock's grip): the same two items
    await page.locator('.ns-dock .ns-grip').click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js<string>(page, 'menu.dataset.from')).toBe('ns-dock');
    expect((await menuNames(page)).slice(0, 2)).toEqual(['To-dos', 'Timers and reminders']);
    await menuItem(page, 'Timers and reminders').click();
    await expect(page.locator('.ns-card[data-kind=time]')).toHaveCount(1);
  } finally {
    await noKinds(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a right-click outside the cards keeps them open; Esc in a chip menu gives the keys back to the chip', async (page, errors) => {
  await ready(page);
  await noKinds(page);
  try {
    await js(page, "nsOpen('pad');true");
    await expect(page.locator('.ns-card[data-kind=pad]')).toHaveCount(1);
    // a right-click (the board's menu) leaves the card open; a main-button press folds it
    await js(page, "document.body.dispatchEvent(new PointerEvent('pointerdown',{button:2,bubbles:true}));true");
    expect(await js<boolean>(page, "!!NS.chips.get('pad').card")).toBe(true);
    // the chip's menu, then Esc: the menu goes and the chip has the keys
    await page.locator('.ns-chip[data-kind=pad]').click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    await expect.poll(() => js<boolean>(page, "!!document.activeElement?.closest('.menu')")).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu.on')).toHaveCount(0);
    expect(await js<boolean>(page, "document.activeElement===NS.chips.get('pad').btn")).toBe(true);
    await js(page, "document.body.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true}));true");
    await expect(page.locator('.ns-card[data-kind=pad]')).toHaveCount(0);
  } finally {
    await noKinds(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["the demo's talk played again never piles up its to-do and timer", async (page, errors) => {
  await ready(page);
  await noKinds(page);
  try {
    const run = (kind: string, args: object) =>
      js(page, `novaRunTool('show',${JSON.stringify({ kind, args: JSON.stringify(args) })},{cancelled:false,demo:true})`);
    // the user's own to-do and timer, then three plays of the demo's two steps
    await js(page, "PAD.items.push(padNew('Mine'));padChanged();timeAddTimer(5,'Tea',false);true");
    for (let k = 0; k < 3; k++) {
      await run('pad', { add: ['Renew the TLS certificate'] });
      await run('time', { minutes: 10, label: 'Tea' });
    }
    expect(await js<string[]>(page, "PAD.items.map(i=>i.t+(i.demo?' (demo)':''))")).toEqual(['Mine', 'Renew the TLS certificate (demo)']);
    expect(await js<string[]>(page, "TIME.timers.map(t=>t.label+' '+t.total+(t.demo?' (demo)':''))")).toEqual(['Tea 300', 'Tea 600 (demo)']);
    // the mark is kept, so a play after a restart still finds them
    await js(page, 'padLoad();timeLoad();true');
    await run('pad', { add: ['Renew the TLS certificate'] });
    await run('time', { minutes: 10, label: 'Tea' });
    expect(await js<number>(page, 'PAD.items.length')).toBe(2);
    expect(await js<number>(page, 'TIME.timers.length')).toBe(2);
    // the script's to-do and timer steps run for real (slice 2 added its answer and news steps) and pass the mark
    expect(await js<boolean>(page, "['pad','time'].every(k=>NOVA_DEMO.some(s=>s.tool?.run&&(typeof s.tool.args==='function'?s.tool.args():s.tool.args).kind===k))&&/demo:true/.test(String(novaTick))")).toBe(true);
  } finally {
    await noKinds(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a pinned to-do list keeps its chip after a restart', async (page, errors) => {
  await ready(page);
  await noKinds(page);
  try {
    await js(page, `clearTimeout(NS.saveT);NS.saveT=0;store.set(NS_KEY,{...NS_DEF(),pinned:['pad']});
      store.set(PAD_KEY,{items:[{id:'p1',t:'kept',done:false,due:null}],file:null,seq:1});true`);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    await expect.poll(() => js<boolean>(page, "NS.chips.has('pad')"), { timeout: 10_000 }).toBe(true);
    // nothing new: no gold dot; no talk
    expect(await js<boolean>(page, "NS.chips.get('pad').btn.classList.contains('new')")).toBe(false);
    expect(await js<string>(page, "NS.chips.get('pad').btn.getAttribute('aria-label')")).toBe('To-dos, 1 left');
    expect(await js<boolean>(page, 'NOVA.live')).toBe(false);
  } finally {
    await noKinds(page);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a chip brought back at start while the dock is hidden puts no dot on the tab', async (page, errors) => {
  await ready(page);
  await noKinds(page);
  try {
    await js(page, `clearTimeout(NS.saveT);NS.saveT=0;store.set(NS_KEY,{...NS_DEF(),pinned:['pad'],hidden:true});
      store.set(PAD_KEY,{items:[{id:'p1',t:'kept',done:false,due:null}],file:null,seq:1});true`);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    await expect.poll(() => js<boolean>(page, "NS.chips.has('pad')"), { timeout: 10_000 }).toBe(true);
    expect(await js<boolean>(page, 'NS.S.hidden')).toBe(true);
    // nothing new: no dot on the chip, none on the tab, nothing unseen
    expect(await js<boolean>(page, "NS.chips.get('pad').btn.classList.contains('new')||NS.chips.get('pad').unseen")).toBe(false);
    expect(await js<boolean>(page, "NS.tab.classList.contains('new')")).toBe(false);
    // the time kind's own start (timeLoad) is just as quiet
    await js(page, `(()=>{timeAddTimer(5,'Tea',false);const c=NS.chips.get('time');c?.card?.remove();c?.btn.remove();NS.chips.delete('time');
      NS.tab.classList.remove('new');timeLoad();return true;})()`);
    expect(await js<boolean>(page, "NS.chips.has('time')&&!NS.chips.get('time').btn.classList.contains('new')&&!NS.chips.get('time').unseen")).toBe(true);
    expect(await js<boolean>(page, "NS.tab.classList.contains('new')")).toBe(false);
    // a real new chip afterwards still lights it
    await reg(page);
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    expect(await js<boolean>(page, "NS.tab.classList.contains('new')")).toBe(true);
    // nsTabSync keeps it while a chip is unseen and takes it away once none is
    await js(page, 'nsTabSync();true');
    expect(await js<boolean>(page, "NS.tab.classList.contains('new')")).toBe(true);
    await js(page, "(()=>{const c=NS.chips.get('__t');c.unseen=false;c.btn.classList.remove('new');nsTabSync();return true;})()");
    expect(await js<boolean>(page, "NS.tab.classList.contains('new')")).toBe(false);
  } finally {
    await clean(page);
    await noKinds(page);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['while the dock hides, opening the last unseen chip takes the dot off the tab; a quiet hidden chip leaves it clean', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t', '__u'], async () => {
    const tabNew = () => js<boolean>(page, "NS.tab.classList.contains('new')");
    await js(page, "nsChip('__t',{asked:false,by:'nova'});nsSetHidden(true,'menu');NS.tab.classList.remove('new');true");
    // a real new chip while the dock hides lights the tab; opening its card takes the dot away
    await js(page, "nsChip('__u',{asked:false,by:'nova'});true");
    expect(await tabNew()).toBe(true);
    await js(page, "NS.chips.get('__t').unseen=false;NS.chips.get('__t').btn.classList.remove('new');nsOpen('__u');true");
    expect(await tabNew()).toBe(false);
    // two unseen: opening one keeps the dot for the other
    await js(page, "nsFold('__u');NS.tab.classList.remove('new');nsChip('__t',{asked:false,by:'nova'});nsChip('__u',{asked:false,by:'nova'});true");
    expect(await tabNew()).toBe(true);
    await js(page, "nsOpen('__u');true");
    expect(await tabNew()).toBe(true);
    await js(page, "nsOpen('__t');true");
    expect(await tabNew()).toBe(false);
    // a hidden chip (in the tray) brought back quiet: nothing unseen, no dot on the tab or the tray
    await js(page, "nsFold('__t');nsFold('__u');const c=NS.chips.get('__t');c.btn.remove();NS.chips.delete('__t');NS.S.hide.push('__t');nsChip('__t',{quiet:true});true");
    expect(await js<boolean>(page, "NS.chips.get('__t').unseen||NS.tray.classList.contains('new')")).toBe(false);
    expect(await tabNew()).toBe(false);
    await js(page, 'nsSetHidden(false,"menu");true');
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['opening a card from the chip menu by keyboard moves the focus into it; a mouse click and a use_helm press do not', async (page, errors) => {
  await ready(page);
  await clean(page);
  await withKinds(page, ['__t'], async () => {
    const card = page.locator('.ns-card[data-kind=__t]');
    const inCard = (k: string) => js<boolean>(page, `!!document.activeElement?.closest?.('.ns-card[data-kind=${k}]')`);
    await js(page, "nsChip('__t',{asked:false,by:'nova'});true");
    // by keyboard: Enter on the item (a click with detail 0)
    await js(page, 'nsChipMenu("__t",300,300);true');
    await menuItem(page, 'Open the card').focus();
    await page.keyboard.press('Enter');
    await expect(card).toBeVisible();
    await expect.poll(() => inCard('__t')).toBe(true);
    await js(page, "nsFold('__t');document.activeElement?.blur();true");
    await expect(card).toHaveCount(0);
    // by mouse: the card opens, the focus stays where it was
    await js(page, 'nsChipMenu("__t",300,300);true');
    await menuItem(page, 'Open the card').click();
    await expect(card).toBeVisible();
    expect(await inCard('__t')).toBe(false);
    await js(page, "nsFold('__t');document.activeElement?.blur();true");
    await expect(card).toHaveCount(0);
    // Nova's use_helm press (a click with detail 0 inside NOVA.pressing): no focus either
    await js(page, 'nsChipMenu("__t",300,300);true');
    // the menu takes .on in the next frame: wait for the open menu's item before the in-page press
    await expect(menuItem(page, 'Open the card')).toHaveCount(1);
    await js(page, `(()=>{const b=[...document.querySelectorAll('.menu.on .mi')].find(b=>b.querySelector('.nm').textContent==='Open the card');
      NOVA.pressing=(NOVA.pressing||0)+1;try{b.click();}finally{NOVA.pressing--;}return true;})()`);
    await expect(card).toBeVisible();
    expect(await inCard('__t')).toBe(false);
  });
  // the hand items (Nova's menu: To-dos) by keyboard too
  await noKinds(page);
  try {
    await js(page, 'novaMenu(300,300,"btn");true');
    await menuItem(page, 'To-dos').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.ns-card[data-kind=pad]')).toHaveCount(1);
    await expect.poll(() => js<boolean>(page, "!!document.activeElement?.closest?.('.ns-card[data-kind=pad]')")).toBe(true);
  } finally {
    await noKinds(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova's surface: the dock (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe("Nova's surface: the dock (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
