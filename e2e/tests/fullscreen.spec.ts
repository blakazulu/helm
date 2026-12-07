import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Full screen (F11). The app: Helm's window itself goes full screen (Tauri's setFullscreen, read back here through the
 * window's own isFullscreen and isMaximized), from anywhere, a terminal included; the top bar slides away and comes
 * back, over the board, while the pointer rests at the very top edge; Esc does not leave; F11 or the top bar's restore
 * button leaves, and the window is then as it was before, maximized or not. A short note says how to leave. The demo:
 * the browser's full screen of the page. Both: "Full screen" at the end of the board's right-click menu, one fixed row
 * in the KEYS table, and an action Nova can run.
 *
 * The app tests share one app and run in order. The test window never takes the focus and stays on the test screen:
 * full screen fills that screen.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const win = (page: Page, what: 'isFullscreen' | 'isMaximized' | 'toggleMaximize') =>
  page.evaluate((w) => (window as any).__TAURI__.window.getCurrentWindow()[w](), what) as Promise<boolean>;
/** Whether Helm is in full screen, asked from the window (the app) or the browser (the demo). */
const isFull = (page: Page, w: World) => (w === 'app' ? win(page, 'isFullscreen') : js<boolean>(page, 'document.fullscreenElement===document.documentElement'));

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
}
/** Leaves full screen and closes any menu, so a test starts and ends in a plain window. */
async function plain(page: Page, w: World) {
  await js(page, '(async()=>{closeMenu(true);await fullSet(false);return 1})()');
  await expect.poll(() => isFull(page, w)).toBe(false);
  await expect.poll(() => js<boolean>(page, 'FULL.on||FULL.busy')).toBe(false);
}
const rootClass = (page: Page) => js<string>(page, 'document.documentElement.className');
const toastText = (page: Page) => js<string>(page, "(t=>t.classList.contains('on')?t.textContent:'')(document.querySelector('#toast'))");
/** A spot on the empty board (no window under it). */
async function emptyBoardSpot(page: Page) {
  const p = await page.evaluate(() => {
    const b = document.querySelector('#board')!.getBoundingClientRect();
    for (let y = b.bottom - 20; y > b.top + 20; y -= 20)
      for (let x = b.right - 20; x > b.left + 20; x -= 20) {
        const el = document.elementFromPoint(x, y);
        if (el && (el.id === 'board' || el.id === 'links')) return { x, y };
      }
    return null;
  });
  expect(p).not.toBeNull();
  return p!;
}
const menuItem = (page: Page, label: string) => page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) });
const bar = (page: Page) =>
  js<{ vis: string; top: number; drag: string | null; on: boolean }>(
    page,
    "(b=>({vis:getComputedStyle(b).visibility,top:Math.round(b.getBoundingClientRect().top),drag:b.getAttribute('data-tauri-drag-region'),on:FULL.bar}))(document.querySelector('#topbar'))",
  );

/** The parts both worlds share: the menu item, the one KEYS row, Settings and Nova. */
async function menuAndKeys(page: Page, errors: string[], w: World) {
  await ready(page);
  await plain(page, w);
  // the end of the board's right-click menu: Full screen, with its key; in full screen it reads Leave full screen
  let spot = await emptyBoardSpot(page);
  await page.mouse.click(spot.x, spot.y, { button: 'right' });
  await expect(menuItem(page, 'Full screen').locator('.sub')).toHaveText('F11');
  expect((await page.locator('.menu.on .mi .nm').allTextContents()).at(-1)).toBe('Full screen');
  await menuItem(page, 'Full screen').click();
  await expect.poll(() => isFull(page, w)).toBe(true);
  await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(true);
  await expect.poll(() => toastText(page)).toBe('Press F11 to leave full screen');
  spot = await emptyBoardSpot(page);
  await page.mouse.click(spot.x, spot.y, { button: 'right' });
  await expect(menuItem(page, 'Leave full screen')).toBeVisible();
  await menuItem(page, 'Leave full screen').click();
  await expect.poll(() => isFull(page, w)).toBe(false);
  await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(false);

  // one fixed row in the KEYS table: F11 can be nothing else, and its handler runs the same action as the menu
  expect(await js<string>(page, "keyText(hkItem('app.fullscreen').k)+' '+!!hkItem('app.fullscreen').def")).toBe('F11 false');
  expect(await js<string>(page, "hkCheck('win.new','F11').err")).toBe('F11 is taken: Full screen on or off. Pick other keys');
  await js(page, 'void document.activeElement?.blur()');
  await page.keyboard.press('Control+Slash');
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Keyboard shortcuts');
  await expect(page.locator('.prefs .hk[data-key="app.fullscreen"]')).toContainText('Full screen on or off');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);

  // Nova: the action is there, labelled, waits for the window and says where it left it
  expect(await js<boolean>(page, "novaActable('app.fullscreen')&&!!NOVA_LABEL['app.fullscreen']")).toBe(true);
  expect(await js<string>(page, "NOVA_NOW['app.fullscreen']()")).toBe('Helm is not in full screen.');
  if (w === 'app') {
    // (the demo's browser only goes full screen from a key or a click, never from a voice)
    expect(await js<string>(page, "(async()=>{await HK_RUN['app.fullscreen']();return NOVA_NOW['app.fullscreen']()})()")).toBe('Helm is in full screen. F11 leaves it.');
    expect(await isFull(page, w)).toBe(true);
  }
  await plain(page, w);
  expect(errors).toEqual([]);
}

test.describe.configure({ mode: 'serial' });

test.describe('full screen (app)', { tag: ['@app', '@frame', '@hotkeys'] }, () => {
  test('F11 puts the window in full screen from a terminal, Esc does not leave, F11 leaves, and the window is as it was', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await plain(page, 'app');
    for (const round of ['as the test window opens', 'the other way round']) {
      const maxBefore = await win(page, 'isMaximized');
      const sizeBefore = await js<number[]>(page, '[innerWidth,innerHeight]');
      // from inside a terminal: the key is Helm's, the shell never gets it
      await js(page, "(()=>{window.__f11=[];const t=tiles.find(t=>t.kind==='term');t.term.focus();const d=t.term.onData(d=>window.__f11.push(d));window.__f11off=()=>d.dispose();return 1})()");
      await page.keyboard.press('F11');
      await expect.poll(() => win(page, 'isFullscreen'), { message: round }).toBe(true);
      await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(true);
      expect(await js<string[]>(page, 'window.__f11')).toEqual([]);
      expect(await rootClass(page)).toMatch(/\bfscr\b/);
      await expect.poll(() => toastText(page)).toBe('Press F11 to leave full screen');
      // Helm has the whole screen: no top bar, nothing kept free for it
      const b = await bar(page);
      expect(b.vis).toBe('hidden');
      expect(b.drag).toBeNull();
      expect(await js<string>(page, 'getComputedStyle(document.body).paddingTop')).toBe('0px');
      await expect.poll(() => js<boolean>(page, 'Math.abs(innerWidth-screen.width)<=2&&Math.abs(innerHeight-screen.height)<=2'), { message: round }).toBe(true);
      await expect(page.locator('#tb-max')).toHaveAttribute('title', 'Leave full screen (F11)');
      // Esc closes things in Helm and never leaves full screen
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      expect(await win(page, 'isFullscreen')).toBe(true);
      expect(await js<boolean>(page, 'FULL.on')).toBe(true);

      // F11 again: back, the window as it was
      await page.keyboard.press('F11');
      await expect.poll(() => win(page, 'isFullscreen'), { message: round }).toBe(false);
      await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(false);
      expect(await js<string[]>(page, 'window.__f11')).toEqual([]);
      await js(page, 'void window.__f11off?.()');
      expect(await rootClass(page)).not.toMatch(/\bfscr\b/);
      await expect.poll(() => win(page, 'isMaximized'), { message: round }).toBe(maxBefore);
      await expect.poll(() => js<number[]>(page, '[innerWidth,innerHeight]'), { message: round }).toEqual(sizeBefore);
      const a = await bar(page);
      expect(a.vis).toBe('visible');
      expect(a.top).toBe(0);
      expect(a.drag).toBe('deep');
      await expect(page.locator('#tb-max')).toHaveAttribute('title', maxBefore ? 'Restore' : 'Maximize');
      expect(await js<string>(page, 'getComputedStyle(document.body).paddingTop')).not.toBe('0px');
      // the second round starts from the other state (maximized, or restored)
      await win(page, 'toggleMaximize');
      await expect.poll(() => win(page, 'isMaximized')).toBe(!maxBefore);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('in full screen the top bar comes back while the pointer rests at the top edge, and its restore button leaves', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await plain(page, 'app');
    await js(page, '(async()=>{await fullSet(true);return 1})()');
    await expect.poll(() => win(page, 'isFullscreen')).toBe(true);
    await page.mouse.move(600, 300, { steps: 2 });
    expect((await bar(page)).on).toBe(false);

    // a pointer that only passes the top edge, or reaches it with a button held, shows nothing
    await page.evaluate(() => {
      const mv = (y: number, buttons = 0) => document.dispatchEvent(new PointerEvent('pointermove', { clientX: 600, clientY: y, buttons, bubbles: true }));
      mv(3);
      mv(200);
      mv(3, 1);
    });
    await page.waitForTimeout(450);
    expect((await bar(page)).on).toBe(false);
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove', { clientX: 600, clientY: 300, buttons: 0, bubbles: true })));

    // resting at the top edge: the bar slides in over the board
    await page.mouse.move(600, 2, { steps: 4 });
    await expect.poll(async () => (await bar(page)).on).toBe(true);
    await expect.poll(async () => (await bar(page)).top).toBe(0);
    expect((await bar(page)).vis).toBe('visible');
    // it stays while the pointer is on it, and goes a moment after the pointer left it
    const set = (await page.locator('#tb-set').boundingBox())!;
    await page.mouse.move(set.x + set.width / 2, set.y + set.height / 2, { steps: 3 });
    await page.waitForTimeout(600);
    expect((await bar(page)).on).toBe(true);
    await page.mouse.move(600, 300, { steps: 3 });
    await expect.poll(async () => (await bar(page)).on).toBe(false);
    await expect.poll(async () => (await bar(page)).vis).toBe('hidden');

    // out through the top of the page (the window's own resize strip lies over the first pixels): the top edge too
    await page.evaluate(() => {
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 600, clientY: 9, buttons: 0, bubbles: true }));
      document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientX: 600, clientY: -1, buttons: 0 }));
    });
    await expect.poll(async () => (await bar(page)).on).toBe(true);
    // out through the bottom is not
    await page.mouse.move(600, 300, { steps: 3 });
    await expect.poll(async () => (await bar(page)).on).toBe(false);
    await page.evaluate(() => document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientX: 600, clientY: innerHeight + 2, buttons: 0 })));
    await page.waitForTimeout(450);
    expect((await bar(page)).on).toBe(false);

    // the restore button of the bar leaves full screen
    await page.mouse.move(600, 2, { steps: 4 });
    await expect.poll(async () => (await bar(page)).top).toBe(0);
    await page.locator('#tb-max').click();
    await expect.poll(() => win(page, 'isFullscreen')).toBe(false);
    await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(false);
    expect(await rootClass(page)).not.toMatch(/\bfscr/);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Full screen is in the board menu, in the KEYS table and among Nova\'s actions', async ({ app }) => {
    await menuAndKeys(app.page, app.consoleErrors, 'app');
  });
});

test.describe('full screen (demo)', { tag: ['@demo', '@frame', '@hotkeys'] }, () => {
  test('F11 puts the page in full screen and back, from a terminal too', async ({ preview }) => {
    const page = preview.page;
    await ready(page);
    test.skip(!(await js<boolean>(page, 'document.fullscreenEnabled')), 'this browser has no full screen');
    await js(page, "void tiles.find(t=>t.kind==='term').term.focus()");
    await page.keyboard.press('F11');
    await expect.poll(() => isFull(page, 'demo')).toBe(true);
    await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(true);
    expect(await rootClass(page)).toMatch(/\bfscr\b/);
    await expect.poll(() => toastText(page)).toBe('Press F11 to leave full screen');
    await page.keyboard.press('F11');
    await expect.poll(() => isFull(page, 'demo')).toBe(false);
    await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(false);
    expect(await rootClass(page)).not.toMatch(/\bfscr\b/);
    // the browser leaving full screen by itself is followed
    await page.keyboard.press('F11');
    await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(true);
    await js(page, '(async()=>{await document.exitFullscreen();return 1})()');
    await expect.poll(() => js<boolean>(page, 'FULL.on')).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });
  test('Full screen is in the board menu, in the KEYS table and among Nova\'s actions', async ({ preview }) => {
    await ready(preview.page);
    test.skip(!(await js<boolean>(preview.page, 'document.fullscreenEnabled')), 'this browser has no full screen');
    await menuAndKeys(preview.page, preview.consoleErrors, 'demo');
  });
});
