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
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

const KIND = (label: string) =>
  `{title:'Test',icon:'',color:'var(--gold)',w:300,label:()=>${JSON.stringify(label)},tip:()=>'Test tip',meta:()=>'m',` +
  `body:b=>{b.textContent='body'},line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true,said:'ok'}),nd:()=>'Test'}`;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsChip==="function"'), { timeout: 30_000 }).toBe(true);
}
/** Registers the test kinds (__t, and __u when asked). */
async function reg(page: Page, kinds = ['__t']) {
  await js(page, `${kinds.map((k) => `nsReg(${JSON.stringify(k)},${KIND(k === '__t' ? 'T' : 'U')});`).join('')}true`);
}
/** Takes the test kinds, their chips and the saved layout out again. */
async function clean(page: Page) {
  await js(page, `(()=>{for(const k of Object.keys(NS_KINDS))if(k.startsWith('__')){const c=NS.chips.get(k);c?.card?.remove();c?.btn.remove();NS.chips.delete(k);delete NS_KINDS[k];}
    NS.layer?.querySelectorAll('.ns-card').forEach(e=>e.remove());
    clearTimeout(NS.saveT);NS.saveT=0;NS.S=NS_DEF();localStorage.removeItem(NS_KEY);nsRender();return true;})()`);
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
    expect(await js<string[]>(page, 'NS.S.order')).toEqual(['__t', '__u']);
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
    const p0 = await js<{ x: number; y: number }>(page, "(()=>{const c=NS.chips.get('__t');return {x:c.px,y:c.py};})()");
    // the header, on the title (not a tool button)
    await drag(page, '.ns-card[data-kind=__t] .ns-t', -120, 40, 0.2, 0.5);
    const g1 = await js<{ x: number; y: number; w: number; h: number | null }>(page, 'NS.S.geo.__t');
    expect(Math.abs(g1.x - (p0.x - 120))).toBeLessThanOrEqual(1);
    expect(Math.abs(g1.y - (p0.y + 40))).toBeLessThanOrEqual(1);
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
    await js(page, "nsClose('__t');true");
    // the card folds (190 ms), then the chip shrinks (180 ms); reduced motion has no shrink
    await expect.poll(() => js<boolean>(page, "RM.matches||!!NS.chips.get('__t')?.shrink")).toBe(true);
    await js(page, "nsOpen('__t');true");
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

test.describe("Nova's surface: the dock (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe("Nova's surface: the dock (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
