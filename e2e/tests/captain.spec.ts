import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/* The easter egg (round 26): three clicks on Helm's name or icon spin the icon, sail a ship along the bottom while a
   terminal types a hello, and the terminal grows into the Captain's log. Esc, the close button or a click outside
   close it. The app counts for real (canvas-terminal-captain); the demo shows sample numbers. */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe("captain's log, demo", { tag: ['@demo', '@egg'] }, () => {
  test('three clicks on the sidebar name open the terminal, then the log; Esc closes it', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    // the sidebar's name sits in the Fleet Deck's head (the demo's brand row), moved there with its listener
    const name = page.locator('.deck-brand b');
    await name.click();
    await name.click();
    expect(await page.locator('.cap-win').count()).toBe(0);
    await name.click();
    await expect(page.locator('.cap-win .cap-term')).toContainText('helm --captain', { timeout: 5_000 });
    await expect(page.locator('.cap-win.log')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.cap-st .n').first()).toHaveText('1,284', { timeout: 5_000 });
    await expect(page.locator('.cap-lg')).toContainText('Ports of call');
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('.cap-win,.cap-scrim,.cap-sea').count()).toBe(0);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("captain's log, app", { tag: ['@app', '@egg', '@frame'] }, () => {
  test('the top bar brand is out of the drag region, counts windows, and opens the log', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    expect(await page.locator('#tb-brand').getAttribute('data-tauri-drag-region')).toBe('false');
    const before = await js<number>(page, 'CAP.win');
    await js(page, `createTerm({cwd:${JSON.stringify(sandbox + '\\beta')},x:120,y:120})`);
    expect(await js<number>(page, 'CAP.win')).toBe(before + 1);
    expect(await js<number>(page, "CAP.ports.beta||0")).toBeGreaterThan(0);
    await page.locator('#tb-brand').click({ clickCount: 3 });
    await expect(page.locator('.cap-win.log')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.cap-st .n').first()).toHaveText((before + 1).toLocaleString('en-US'), { timeout: 5_000 });
    await expect(page.locator('.cap-port .nm', { hasText: 'beta' })).toBeVisible();
    await page.locator('.cap-lg .x').click();
    await expect.poll(() => page.locator('.cap-win,.cap-scrim,.cap-sea').count()).toBe(0);
    expect(app.consoleErrors).toEqual([]);
  });
});
