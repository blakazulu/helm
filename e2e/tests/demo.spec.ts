import { expect, test } from '../fixtures';

test.describe('demo page', { tag: '@demo' }, () => {
  test('loads with the three demo windows and the sample folder', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('.banner')).toContainText('Demo with sample files');
    await expect(page.locator('section.tile')).toHaveCount(3);
    await expect(page.locator('#root-in')).toHaveValue('~/Code');
    await expect(page.locator('#tree')).toContainText('nebula-app');
    expect(consoleErrors).toEqual([]);
  });

  test('opens Settings', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await page.locator('#set-btn').click();
    await expect(page.locator('.menu.settings')).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('is not in sandbox mode', async ({ preview }) => {
    expect(await preview.page.evaluate(() => typeof (window as any).__TAURI__)).toBe('undefined');
    expect(await preview.page.evaluate(() => (globalThis as any).eval('E2E_ROOT'))).toBeNull();
  });

  test('the terminal scrollbar shows while there is history, and only then', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const bar = page.locator('section.tile .scrollbar.vertical').nth(2);
    await expect(bar).toHaveClass(/\binvisible\b/);
    await page.evaluate(() => {
      const t = (window as any).eval('tiles').filter((t: any) => t.kind === 'term')[1];
      for (let i = 0; i < 60; i++) t.term.write('row ' + i + '\r\n');
    });
    await expect(bar).toHaveClass(/\bvisible\b/);
    // xterm 6 would fade it out about a second after scrolling stops; Helm keeps it, as before
    await page.mouse.move(5, 795);
    await page.waitForTimeout(2000);
    await expect(bar).toHaveClass(/(^|\s)visible\b/);
    expect(await bar.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    // no history left: no scrollbar
    await page.evaluate(() => (window as any).eval('tiles').filter((t: any) => t.kind === 'term')[1].term.clear());
    await expect(bar).toHaveClass(/\binvisible\b/);
    expect(consoleErrors).toEqual([]);
  });
});
