import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The board when Nova's window gets smaller or bigger:
 * - a window filled with the green light keeps filling the board (8 px inset) and comes back
 *   to its own size when restored;
 * - a window bigger than the board makes the board scroll (quiet overlay scrollbars) so all of it can be
 *   reached; with room again the scrollbars go away.
 * Same page code in both worlds: the demo resizes Playwright's viewport, the app its own window.
 */

type Resize = (w: number, h: number) => Promise<void>;

const tilesOf = (page: Page, kind: string) =>
  page.evaluate((k) => (globalThis as any).eval('tiles').map((t: any, i: number) => (t.kind === k ? i : -1)).filter((i: number) => i >= 0), kind);

/** The board: client (inside its scrollbars), full and scroll sizes, scroll mode. */
const boardOf = (page: Page) =>
  page.evaluate(() => {
    const b = document.getElementById('board')!;
    return {
      cw: b.clientWidth,
      ch: b.clientHeight,
      // the height windows are laid out in: above the docked hub (fill, pull-in)
      lh: b.clientHeight - (globalThis as any).eval('hubReserve()'),
      ow: b.offsetWidth,
      oh: b.offsetHeight,
      sw: b.scrollWidth,
      sh: b.scrollHeight,
      sl: b.scrollLeft,
      st: b.scrollTop,
      scroll: b.classList.contains('scroll'),
      overflow: getComputedStyle(b).overflow,
    };
  });

/** A window's place on the board (board coordinates, measured from the page), its model and its filled state. */
const tileOf = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles')[i];
    const b = document.getElementById('board')!;
    const r = t.el.getBoundingClientRect(),
      br = b.getBoundingClientRect();
    return {
      x: Math.round(r.left - br.left + b.scrollLeft),
      y: Math.round(r.top - br.top + b.scrollTop),
      w: Math.round(r.width),
      h: Math.round(r.height),
      filled: !!t.saved,
      cols: t.term ? t.term.cols : 0,
    };
  }, i);

/** Drags window `i`'s corner grip by (dx, dy). */
async function gripBy(page: Page, i: number, dx: number, dy: number) {
  const g = (await page.locator('section.tile').nth(i).locator('.grip').boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + dx, g.y + g.height / 2 + dy, { steps: 8 });
  await page.mouse.up();
}

const front = (page: Page, i: number) => page.evaluate((i) => (globalThis as any).eval('bringToFront')((globalThis as any).eval('tiles')[i]), i);
const lightMax = (page: Page, i: number) => page.locator('section.tile').nth(i).locator('.l-max');

/** No scrolling at all: the board looks exactly as before the change (1 px of subpixel rounding allowed). */
async function expectNoScroll(page: Page) {
  await expect
    .poll(async () => {
      const b = await boardOf(page);
      return { scroll: b.scroll, overflow: b.overflow, fitsW: b.sw <= b.cw + 1, fitsH: b.sh <= b.ch + 1, sl: b.sl, st: b.st };
    })
    .toEqual({ scroll: false, overflow: 'visible', fitsW: true, fitsH: true, sl: 0, st: 0 });
}

/** Fill window `i`, shrink to small: it still fills; restore: its own size again; grow back to big. */
async function filledFollowsBoard(page: Page, i: number, resize: Resize, small: [number, number], big: [number, number]) {
  await front(page, i);
  const before = await tileOf(page, i);
  expect(before.filled).toBe(false);

  await lightMax(page, i).click();
  let b = await boardOf(page);
  await expect.poll(() => tileOf(page, i)).toMatchObject({ x: 8, y: 8, w: b.cw - 16, h: b.lh - 16, filled: true });
  if (before.cols) await expect.poll(async () => (await tileOf(page, i)).cols).toBeGreaterThan(before.cols);
  const bigCols = (await tileOf(page, i)).cols;

  await resize(...small);
  await expect.poll(async () => (await boardOf(page)).cw).toBeLessThan(b.cw);
  b = await boardOf(page);
  await expect.poll(() => tileOf(page, i)).toMatchObject({ x: 8, y: 8, w: b.cw - 16, h: b.lh - 16, filled: true });
  await expectNoScroll(page);
  // the terminal inside was refitted to the smaller window
  if (bigCols) await expect.poll(async () => (await tileOf(page, i)).cols).toBeLessThan(bigCols);

  // restore: its saved size, pulled onto the board (double-click on the title bar, away from the
  // demo banner that sits over the filled window's lights)
  const bar = page.locator('section.tile').nth(i).locator('.bar');
  const bb = (await bar.boundingBox())!;
  await bar.dblclick({ position: { x: bb.width - 80, y: bb.height / 2 } });
  const back = await tileOf(page, i);
  expect(back).toMatchObject({ w: before.w, h: before.h, filled: false });
  b = await boardOf(page);
  expect(back.x).toBe(Math.min(before.x, Math.max(0, b.cw - before.w)));
  expect(back.y).toBe(Math.min(before.y, Math.max(0, b.lh - before.h)));
  // it scrolls only if the saved size does not fit the smaller board
  const over = back.x + back.w > b.ow || back.y + back.h > b.oh;
  await expect.poll(async () => (await boardOf(page)).scroll).toBe(over);

  await resize(...big);
  await expectNoScroll(page);
  await expect.poll(() => tileOf(page, i)).toMatchObject({ w: before.w, h: before.h, filled: false });
}

/** Fill window `i` on a smaller board, drag it a little: it is no longer filled (like Windows), so a bigger board keeps its place and size. */
async function dragUnfills(page: Page, i: number, resize: Resize, start: [number, number], big: [number, number]) {
  await resize(...start);
  await front(page, i);
  await lightMax(page, i).click();
  await expect.poll(async () => (await tileOf(page, i)).filled).toBe(true);
  const filled = await tileOf(page, i);
  // drag by the title bar, right of the demo banner, slowly (no glide)
  const bar = (await page.locator('section.tile').nth(i).locator('.bar').boundingBox())!;
  const gx = bar.x + bar.width - 80,
    gy = bar.y + bar.height / 2;
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(gx + 100, gy + 100, { steps: 10 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  // the window is nearly as big as the board, so the drag ends clamped at the board's edge
  const b = await boardOf(page);
  // docked, the drag ends at the dock's top (b.lh)
  const want = { x: Math.max(0, b.cw - filled.w), y: Math.max(0, b.lh - filled.h), w: filled.w, h: filled.h, filled: false };
  expect(want.x).toBeGreaterThan(8);
  await expect.poll(() => tileOf(page, i)).toMatchObject(want);

  // a bigger board: it stays where it was dragged, at its size (a filled window would grow to the new board)
  await resize(...big);
  await expect.poll(async () => (await boardOf(page)).cw).toBeGreaterThan(b.cw);
  await expect.poll(() => tileOf(page, i)).toMatchObject(want);
  await expectNoScroll(page);
}

/** Grow window `i` with its corner grip to the board's edges, shrink: the board scrolls to all of it; grow: no scrolling. */
async function bigWindowScrolls(page: Page, i: number, resize: Resize, small: [number, number], big: [number, number], bars: number) {
  await front(page, i);
  const tile = page.locator('section.tile').nth(i);
  await expectNoScroll(page);
  // move it to the board's top-left corner by its title bar (slowly, so it does not glide on), then grow it
  const start = await tileOf(page, i);
  const bar = (await tile.locator('.bar').boundingBox())!;
  const gx = bar.x + bar.width - 120, // left of the bell and the mockup button
    gy = bar.y + bar.height / 2;
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(gx - start.x, gy - start.y, { steps: 10 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect.poll(async () => { const t = await tileOf(page, i); return [t.x, t.y]; }).toEqual([0, 0]);
  await gripBy(page, i, 2000, 2000);
  let b = await boardOf(page);
  const grown = await tileOf(page, i);
  expect(grown.x + grown.w).toBeGreaterThanOrEqual(b.cw - 2);
  // docked, the grip grows it down to the dock's top (b.lh)
  expect(grown.y + grown.h).toBeGreaterThanOrEqual(b.lh - 2);
  await expectNoScroll(page);

  await resize(...small);
  await expect.poll(async () => (await boardOf(page)).scroll).toBe(true);
  b = await boardOf(page);
  const t = await tileOf(page, i);
  expect(t.w).toBeGreaterThan(b.cw);
  expect(t.h).toBeGreaterThan(b.ch);
  expect(t).toMatchObject({ x: 0, y: 0, w: grown.w, h: grown.h });
  expect(b.overflow).toBe('auto');
  expect(b.sw).toBeGreaterThan(b.cw);
  expect(b.sh).toBeGreaterThan(b.ch);
  // Nova's overlay scrollbars take no room (native bars are hidden everywhere); the bar and banner live outside it.
  expect(b.ow - b.cw).toBe(bars);
  expect(b.oh - b.ch).toBe(bars);
  expect(await page.evaluate(() => !!document.querySelector('#board #strip, #board .banner'))).toBe(false);

  // scrolled to the end, the whole window can be reached: its grip is right under the mouse
  await page.evaluate(() => {
    const b = document.getElementById('board')!;
    b.scrollTo(b.scrollWidth, b.scrollHeight);
  });
  const end = await page.evaluate((i) => {
    const b = document.getElementById('board')!;
    const t = (globalThis as any).eval('tiles')[i];
    const r = t.el.getBoundingClientRect(),
      br = b.getBoundingClientRect(),
      g = t.el.querySelector('.grip').getBoundingClientRect();
    const hit = document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2);
    return {
      right: r.right <= br.left + b.clientWidth + 0.5,
      bottom: r.bottom <= br.top + b.clientHeight + 0.5,
      grip: hit === t.el.querySelector('.grip'),
      sl: b.scrollLeft,
      st: b.scrollTop,
    };
  }, i);
  expect(end).toMatchObject({ right: true, bottom: true, grip: true });
  expect(end.sl).toBeGreaterThan(0);
  expect(end.st).toBeGreaterThan(0);

  // scrolled, board positions stay right: the drop ghost and double-click-to-create use board coordinates
  const pos = await page.evaluate(() => {
    const w = globalThis as any;
    const b = document.getElementById('board')!;
    const br = b.getBoundingClientRect(),
      cx = br.left + 40,
      cy = br.top + 30;
    b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: new DataTransfer() }));
    const gm = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(document.getElementById('ghost')!.style.transform);
    const ghost = gm ? [Math.round(+gm[1]), Math.round(+gm[2])] : null;
    b.dispatchEvent(new DragEvent('dragleave', { bubbles: true }));
    const n = w.eval('tiles').length;
    b.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
    const made = w.eval('tiles')[n];
    const r = made?.el.getBoundingClientRect();
    const out = {
      ghost,
      want: [Math.round(cx - br.left + b.scrollLeft - 250), Math.round(cy - br.top + b.scrollTop - 17)],
      made: !!made,
      // a double-click on the empty board opens Claude there, in the sidebar folder
      kind: made?.kind,
      // the new window lands in the part of the board you can see
      inView: !!r && r.left >= br.left - 0.5 && r.top >= br.top - 0.5 && r.right <= br.left + b.clientWidth + 0.5 && r.bottom <= br.top + b.clientHeight + 0.5,
    };
    if (made) w.eval('closeTile')(made);
    return out;
  });
  // (within a pixel: on a scaled display the scroll offset and the board's top are fractional)
  expect(pos.ghost).not.toBeNull();
  expect(Math.abs(pos.ghost![0] - pos.want[0])).toBeLessThanOrEqual(1);
  expect(Math.abs(pos.ghost![1] - pos.want[1])).toBeLessThanOrEqual(1);
  expect(pos).toMatchObject({ made: true, kind: 'agent', inView: true });

  await resize(...big);
  await expectNoScroll(page);
  expect(await tileOf(page, i)).toMatchObject({ w: grown.w, h: grown.h });
}

test.describe('board fit in the demo', { tag: ['@demo', '@board'] }, () => {
  const resizer = (page: Page): Resize => (w, h) => page.setViewportSize({ width: w, height: h });

  test('a filled terminal follows the board and comes back to its size', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await expectNoScroll(page);
    const [i] = await tilesOf(page, 'term');
    await filledFollowsBoard(page, i, resizer(page), [980, 640], [1280, 800]);
    expect(consoleErrors).toEqual([]);
  });

  test('the resize corner stays on top of a terminal scrollbar that shows', async ({ preview }) => {
    const { page } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    // a pointer at a terminal's right edge (or its output scrolling) shows xterm's scrollbar, which reaches the
    // window's bottom corner; the grip must still be what a press there hits
    const hit = await page.evaluate(() => {
      const t = (globalThis as any).eval('tiles').find((x: any) => x.kind === 'agent');
      (globalThis as any).eval('bringToFront')(t);
      t.el.querySelector('.term').classList.add('qs-on');
      const sb = t.el.querySelector('.xterm-scrollable-element>.scrollbar.vertical');
      sb.classList.remove('invisible');
      sb.classList.add('visible');
      const g = t.el.querySelector('.grip').getBoundingClientRect();
      const el = document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2) as HTMLElement;
      return el.className;
    });
    expect(hit).toBe('grip');
  });

  test('a window bigger than the board makes it scroll, and only then', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const [i] = await tilesOf(page, 'agent');
    await bigWindowScrolls(page, i, resizer(page), [900, 560], [1280, 800], 0);
    expect(consoleErrors).toEqual([]);
  });

  test('dragging a filled window unfills it', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const [i] = await tilesOf(page, 'term');
    await dragUnfills(page, i, resizer(page), [1100, 700], [1280, 800]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe('the bar in the demo', { tag: ['@demo', '@windows'] }, () => {
  test('the bar (the Nova AI hub at its default place) sits in the middle of the window, inside the board, with the sidebar open or folded', async ({ preview }) => {
    const { page } = preview;
    // the bar never floats (the user, 2026-12-14): at Dock: Center the hub is centered on the window, kept 8 px inside
    // the board (the user, 2026-12-16; nova-hub-position.spec.ts)
    const off = () =>
      page.evaluate(() => {
        const s = document.querySelector('#hub')!.getBoundingClientRect();
        const b = document.querySelector('#board')!.getBoundingClientRect();
        const lo = b.left + 8 + s.width / 2, hi = b.right - 8 - s.width / 2;
        return Math.abs((s.left + s.right) / 2 - (lo > hi ? (b.left + b.right) / 2 : Math.min(hi, Math.max(lo, innerWidth / 2))));
      });
    await expect(page.locator('#hub')).toBeVisible();
    await expect.poll(off).toBeLessThan(1.5);
    await page.evaluate(() => (globalThis as any).eval('setCollapsed(true)'));
    await expect.poll(off).toBeLessThan(1.5);
    await page.evaluate(() => (globalThis as any).eval('setCollapsed(false)'));
    await expect.poll(off).toBeLessThan(1.5);
  });
});

test.describe('board fit in the app', { tag: ['@app', '@board'] }, () => {
  test.describe.configure({ mode: 'serial' });

  /** Resizes Nova's own window (logical pixels) and waits for the page to see it. */
  const resizer =
    (page: Page): Resize =>
    async (w, h) => {
      await page.evaluate(
        ([w, h]) => {
          const T = (window as any).__TAURI__;
          return T.window.getCurrentWindow().setSize(new T.dpi.LogicalSize(w, h));
        },
        [w, h],
      );
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([w, h]);
    };
  let original: [number, number];

  test.beforeAll(async ({}, info) => info.setTimeout(info.timeout + 60_000));

  test('a filled file window follows the board and comes back to its size', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').length)).toBeGreaterThan(0);
    original = (await page.evaluate(() => [innerWidth, innerHeight])) as [number, number];
    expect(await page.evaluate(() => (window as any).__TAURI__.window.getCurrentWindow().isMaximized())).toBe(false);
    await expectNoScroll(page);
    // the start terminal (800 x 600) would not fit the small board: make it small first
    const [k] = await tilesOf(page, 'term');
    await front(page, k);
    await gripBy(page, k, -2000, -2000);
    await expect.poll(() => tileOf(page, k)).toMatchObject({ w: 300, h: 170 });
    await page.evaluate((p) => (globalThis as any).eval('openFileTile')(p), path.join(sandbox, 'alpha', 'src', 'app.js'));
    await expect.poll(async () => (await tilesOf(page, 'file')).length).toBe(1);
    const [i] = await tilesOf(page, 'file');
    await filledFollowsBoard(page, i, resizer(page), [820, 560], original);
    // and the terminal too: its columns follow the board (the file window, 800 x 600 again, made small first)
    await front(page, i);
    await gripBy(page, i, -2000, -2000);
    await expect.poll(() => tileOf(page, i)).toMatchObject({ w: 300, h: 170 });
    await filledFollowsBoard(page, k, resizer(page), [820, 560], original);
    // dragged, the file window is no longer filled
    await dragUnfills(page, i, resizer(page), [1000, 680], original);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a window bigger than the board makes it scroll, and only then', async ({ app }) => {
    const { page } = app;
    const [i] = await tilesOf(page, 'term');
    try {
      await bigWindowScrolls(page, i, resizer(page), [820, 560], original, 0);
    } finally {
      await resizer(page)(...original).catch(() => {});
    }
    expect(app.consoleErrors).toEqual([]);
  });
});
