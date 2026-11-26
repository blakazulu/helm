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
});
