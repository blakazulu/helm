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
  await js(page, `(()=>{for(const k of Object.keys(NS_KINDS))if(k.startsWith('__')){NS.chips.get(k)?.btn.remove();NS.chips.delete(k);delete NS_KINDS[k];}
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

test.describe("Nova's surface: the dock (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe("Nova's surface: the dock (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
