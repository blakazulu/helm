import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp } from '../fixtures/app';
import { sandboxData } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/*
 * Helm opens where it was (src-tauri/src/winstate.rs): maximized the first time, then at the last place and size, or
 * maximized again, with the size it goes back to. Sandbox mode places its own window, so this is on only with
 * HELM_E2E_WINDOW. Each step is a real restart. The rules for screens that are gone are unit tests in winstate.rs.
 */
type Win = { x: number; y: number; w: number; h: number; max: boolean };
const read = (page: Page) =>
  page.evaluate(async () => {
    const w = (window as any).__TAURI__.window.getCurrentWindow();
    const [p, s, max] = await Promise.all([w.outerPosition(), w.innerSize(), w.isMaximized()]);
    return { x: p.x, y: p.y, w: s.width, h: s.height, max } as Win;
  });

test.describe('window place', { tag: ['@app', '@frame'] }, () => {
  test('maximized on a first start, then the last place and size, also after a maximize', async () => {
    test.setTimeout(170_000);
    const root = makeSandbox();
    const file = path.join(sandboxData(root), 'window.json');
    const saved = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
    /** One run of the app; `stop` kills it, so only what was saved while it ran counts. */
    const run = async (body: (page: Page) => Promise<void>) => {
      const { app, stop } = await launchApp(root, { HELM_E2E_WINDOW: '1' });
      try {
        await expect(app.page.locator('#tb-max')).toBeVisible();
        await body(app.page);
        expect(app.consoleErrors).toEqual([]);
      } finally {
        await stop();
      }
    };
    try {
      let normal!: Win;
      // the first start
      await run(async (page) => {
        await expect.poll(async () => (await read(page)).max).toBe(true);
        await page.locator('#tb-max').click();
        await expect.poll(async () => (await read(page)).max).toBe(false);
        const at = await read(page);
        await page.evaluate(async (at) => {
          const t = (window as any).__TAURI__;
          const w = t.window.getCurrentWindow();
          await w.setSize(new t.dpi.PhysicalSize(1010, 705));
          await w.setPosition(new t.dpi.PhysicalPosition(at.x + 37, at.y + 23));
        }, at);
        await expect.poll(async () => (await read(page)).w).toBe(1010);
        await expect.poll(async () => (await read(page)).x).toBe(at.x + 37);
        normal = await read(page);
        expect(normal).toMatchObject({ h: 705, max: false });
        await expect.poll(saved).toMatchObject({ normal: { x: normal.x, y: normal.y, w: 1010, h: 705 }, maximized: false });
      });
      // the same place and size; minimizing changes nothing
      await run(async (page) => {
        await expect.poll(() => read(page)).toEqual(normal);
        const before = fs.readFileSync(file, 'utf8');
        await page.evaluate(() => (window as any).__TAURI__.window.getCurrentWindow().minimize());
        await page.waitForTimeout(1500); // three times the quiet time before a save: nothing to wait for
        expect(fs.readFileSync(file, 'utf8')).toBe(before);
        await page.evaluate(() => (window as any).__TAURI__.window.getCurrentWindow().unminimize());
        await expect.poll(() => read(page)).toEqual(normal);
        // left maximized this time
        await page.locator('#tb-max').click();
        await expect.poll(saved).toMatchObject({ normal: { x: normal.x, y: normal.y, w: 1010, h: 705 }, maximized: true });
      });
      // maximized again, and Restore goes back to the old place and size
      await run(async (page) => {
        await expect.poll(async () => (await read(page)).max).toBe(true);
        await page.locator('#tb-max').click();
        await expect.poll(() => read(page)).toEqual(normal);
      });
    } finally {
      await removeSandbox(root);
    }
  });
});
