import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';

/**
 * Helm's own window frame in the app: no Windows title bar, a glass strip on
 * top that drags the window (double-click maximizes) with Helm's minimize,
 * maximize and close, the ADMIN badge when Helm runs elevated, and the Mica
 * backdrop, which Reduce effects turns off. The demo page has none of it.
 *
 * The tests run in order and end by minimizing and closing the window.
 */

const invoke = (page: Page, cmd: string, args?: Record<string, unknown>) =>
  page.evaluate(([cmd, args]) => (window as any).__TAURI__.core.invoke(cmd, args), [cmd, args] as const);
const win = (page: Page, what: 'isMaximized' | 'isMinimized' | 'title') =>
  page.evaluate((what) => (window as any).__TAURI__.window.getCurrentWindow()[what](), what);
const logText = (root: string) =>
  logFiles(sandboxLogs(root))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('');

/** Whether this test run itself is elevated (the app then inherits it). */
function runnerElevated(): boolean {
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test.describe.configure({ mode: 'serial' });

test.describe('window frame', { tag: ['@app', '@frame'] }, () => {
  test('a glass strip on top with three window buttons; the app starts below it', async ({ app }) => {
    const { page } = app;
    const bar = page.locator('#topbar');
    await expect(bar).toBeVisible();
    await expect(bar.locator('.tb-ctl button')).toHaveCount(3);
    await expect(page.locator('#tb-min')).toHaveAttribute('data-tip', 'Minimize');
    await expect(page.locator('#tb-max')).toHaveAttribute('data-tip', 'Maximize');
    await expect(page.locator('#tb-close')).toHaveAttribute('data-tip', 'Close');
    await expect(bar.locator('.tb-name')).toHaveText('Helm');

    const geo = await page.evaluate(() => {
      const r = document.getElementById('topbar')!.getBoundingClientRect();
      const a = document.getElementById('app')!.getBoundingClientRect();
      const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--k'));
      return { top: r.top, left: r.left, width: r.width, height: r.height, appTop: a.top, appBottom: a.bottom, k, vw: innerWidth, vh: innerHeight };
    });
    expect(geo.top).toBe(0);
    expect(geo.left).toBe(0);
    expect(geo.width).toBe(geo.vw);
    expect(geo.height).toBeCloseTo(34 * geo.k, 0);
    expect(geo.appTop).toBeCloseTo(geo.height, 0);
    expect(geo.appBottom).toBeCloseTo(geo.vh, 0);
    // the page itself never scrolls (a hidden card or tooltip parked past the bottom made it 6 px scrollable, and a
    // focus then moved the whole app up under the top bar)
    const pageScroll = await page.evaluate(() => {
      const se = document.scrollingElement!;
      se.scrollTop = 40;
      const r = { sh: se.scrollHeight, ch: se.clientHeight, top: se.scrollTop };
      se.scrollTop = 0;
      return r;
    });
    expect(pageScroll).toEqual({ sh: pageScroll.ch, ch: pageScroll.ch, top: 0 });

    // Not elevated in the sandbox (unless the test run itself is): no badge, title "Helm"
    const elevated = runnerElevated();
    await expect(page.locator('#tb-admin')).toBeVisible({ visible: elevated });
    expect(await win(page, 'title')).toBe(elevated ? 'Helm (admin)' : 'Helm');
    expect(app.consoleErrors).toEqual([]);
  });

  test('the ADMIN badge shows when Helm runs elevated', async ({ app }) => {
    const { page } = app;
    const badge = page.locator('#tb-admin');
    const before = await page.evaluate(() => (window as any).eval('ADMIN.mode'));
    // Simulated: the sandbox never elevates. The badge follows the page's admin state.
    await page.evaluate(() => (window as any).eval("ADMIN.mode='elevated';frameAdmin()"));
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText('ADMIN');
    await page.evaluate(() => (window as any).eval("ADMIN.mode='none';frameAdmin()"));
    await expect(badge).toBeHidden();
    await page.evaluate((m) => (window as any).eval(`ADMIN.mode=${JSON.stringify(m)};frameAdmin()`), before);
  });

  test('the strip is the drag region, never its buttons; double-click on it toggles maximize', async ({ app }) => {
    const { page } = app;
    // One drag region in the page: the strip, with its whole subtree ("deep"), except Helm's icon and name (the easter egg's three clicks)
    expect(
      await page.evaluate(() => [...document.querySelectorAll('[data-tauri-drag-region]')].map((e) => e.id + '=' + e.getAttribute('data-tauri-drag-region'))),
    ).toEqual(['topbar=deep', 'tb-brand=false']);
    for (const id of ['#tb-min', '#tb-max', '#tb-close', '#tb-set', '#tb-keys']) await expect(page.locator(id)).not.toHaveAttribute('data-tauri-drag-region');
    // Nothing interactive inside the app is a drag region
    expect(await page.locator('#app [data-tauri-drag-region], .menu [data-tauri-drag-region]').count()).toBe(0);

    // The second press of a double-click (Tauri's drag script reads e.detail === 2)
    const dbl = (sel: string) =>
      page.evaluate((sel) => document.querySelector(sel)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true, button: 0, detail: 2 })), sel);
    expect(await win(page, 'isMaximized')).toBe(false);
    await dbl('#topbar .tb-sep');
    await expect.poll(() => win(page, 'isMaximized')).toBe(true);
    await expect(page.locator('#tb-max')).toHaveAttribute('data-tip', 'Restore');
    await dbl('#topbar');
    await expect.poll(() => win(page, 'isMaximized')).toBe(false);
    await expect(page.locator('#tb-max')).toHaveAttribute('data-tip', 'Maximize');
    // ...but not on a button, nor on Helm's icon or name
    await dbl('#tb-max');
    await dbl('#topbar .tb-name');
    await page.waitForTimeout(500);
    expect(await win(page, 'isMaximized')).toBe(false);
  });

  test('maximize and restore', async ({ app }) => {
    const { page } = app;
    await page.locator('#tb-max').click();
    await expect.poll(() => win(page, 'isMaximized')).toBe(true);
    await expect(page.locator('#tb-max')).toHaveAttribute('data-tip', 'Restore');
    await page.locator('#tb-max').click();
    await expect.poll(() => win(page, 'isMaximized')).toBe(false);
    await expect(page.locator('#tb-max')).toHaveAttribute('data-tip', 'Maximize');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Mica behind the window and rounded corners; Reduce effects turns Mica off and on', async ({ app, sandbox }) => {
    const { page } = app;
    expect(await invoke(page, 'window_frame')).toEqual({ backdrop: 'mica', corners: 'round' });
    expect(await page.evaluate(() => document.documentElement.dataset.backdrop)).toBe('mica');
    const bodyBg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(await bodyBg()).toBe('rgba(0, 0, 0, 0)');

    await page.locator('#tb-set').click();
    await page.locator('.prefs .pf-it[data-sec="appearance"]').click();
    const lite = page.locator('.prefs [data-sw="lite"]');
    await expect(lite).toHaveAttribute('aria-checked', 'false');
    await lite.click();
    await expect.poll(async () => (await invoke(page, 'window_frame')).backdrop).toBe('none');
    expect(await page.evaluate(() => document.documentElement.dataset.backdrop)).toBe('none');
    expect(await bodyBg()).toBe('rgb(11, 11, 20)'); // solid again
    expect(await page.locator('#topbar').evaluate((e) => getComputedStyle(e).backdropFilter)).toBe('none');

    await lite.click();
    await expect.poll(async () => (await invoke(page, 'window_frame')).backdrop).toBe('mica');
    expect(await page.evaluate(() => document.documentElement.dataset.backdrop)).toBe('mica');
    expect(await bodyBg()).toBe('rgba(0, 0, 0, 0)');
    await page.keyboard.press('Escape');

    await expect.poll(() => logText(sandbox)).toMatch(/backdrop none .*ms=\d+/);
    expect(logText(sandbox)).toMatch(/backdrop mica .*ms=\d+/);
    expect(app.consoleErrors).toEqual([]);
  });

  test('minimize, then close ends Helm', async ({ app }) => {
    const { page } = app;
    await page.locator('#tb-min').click();
    await expect.poll(() => win(page, 'isMinimized')).toBe(true);
    expect(app.consoleErrors).toEqual([]);
    // Last: closing the window ends the app (the page goes with it)
    await page.evaluate(() => document.getElementById('tb-close')!.click()).catch(() => {});
    await expect.poll(() => alive(app.pid), { timeout: 15_000 }).toBe(false);
  });
});

test.describe('window frame in the demo', { tag: ['@demo', '@frame'] }, () => {
  test('the demo has no strip, no drag region and keeps its solid backdrop', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await expect(page.locator('#topbar')).toHaveCount(0);
    expect(await page.locator('[data-tauri-drag-region]').count()).toBe(0);
    const s = await page.evaluate(() => ({
      tauri: document.documentElement.classList.contains('tauri'),
      backdrop: document.documentElement.dataset.backdrop ?? null,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      bodyPad: getComputedStyle(document.body).paddingTop,
      appPos: getComputedStyle(document.getElementById('app')!).position,
      appTop: document.getElementById('app')!.getBoundingClientRect().top,
    }));
    expect(s).toEqual({ tauri: false, backdrop: null, bodyBg: 'rgb(11, 11, 20)', bodyPad: '0px', appPos: 'relative', appTop: 0 });
    expect(consoleErrors).toEqual([]);
  });
});
