import { expect, test } from '../fixtures';

test.describe('demo page', { tag: ['@demo', '@boot'] }, () => {
  test('loads with the three demo windows and the sample folder', { tag: '@smoke' }, async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('.banner')).toContainText('Demo with sample files');
    await expect(page.locator('section.tile')).toHaveCount(3);
    await expect(page.locator('#root-in')).toHaveValue('~/Code');
    await expect(page.locator('#deck-list')).toContainText('nebula-app');
    expect(consoleErrors).toEqual([]);
  });

  test('a page with window.claude still boots the demo, pointing at the Helm app', async ({ page, previewServer }) => {
    // An old Claude artifact host: its desktop capability never answers. Helm must not wait on it.
    await page.addInitScript(() => { (window as any).claude = { use: () => new Promise(() => {}) }; });
    await page.goto(previewServer + '/_preview.html');
    const banner = page.locator('.banner');
    await expect(banner).toContainText('Demo with sample files', { timeout: 5000 });
    await expect(banner).toContainText('Get the Helm app');
    await expect(banner.locator('a')).toHaveAttribute('href', 'https://github.com/blakazulu/helm');
    await expect(page.locator('.gate')).toHaveCount(0);
  });

  test('opens Settings', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await page.locator('#set-btn').click();
    await expect(page.locator('.prefs.on')).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('is not in sandbox mode', async ({ preview }) => {
    expect(await preview.page.evaluate(() => typeof (window as any).__TAURI__)).toBe('undefined');
    expect(await preview.page.evaluate(() => (globalThis as any).eval('E2E_ROOT'))).toBeNull();
  });

  test('the terminal scrollbar has the quiet look: shown when you scroll it, fading when idle, gone without history', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const bar = page.locator('section.tile .scrollbar.vertical').nth(2);
    const op = () => bar.evaluate((e) => Number(getComputedStyle(e).opacity));
    expect(await op()).toBe(0);
    await page.mouse.move(5, 795);
    await page.evaluate(() => {
      const t = (window as any).eval('tiles').filter((t: any) => t.kind === 'term')[1];
      for (let i = 0; i < 60; i++) t.term.write('row ' + i + '\r\n');
    });
    // output scrolling by does not show it
    await page.waitForTimeout(300);
    expect(await op()).toBe(0);
    // scrolling it with the wheel does
    const r = (await page.locator('section.tile .term').nth(2).boundingBox())!;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.wheel(0, -100);
    await expect.poll(op).toBe(1);
    // idle, with the pointer elsewhere: it fades
    await page.mouse.move(5, 795);
    await expect.poll(op, { timeout: 5000 }).toBe(0);
    // the thumb is the slim one, the same color as the other bars
    expect(await bar.locator('.slider').evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(4);
    // no history left: no scrollbar
    await page.evaluate(() => (window as any).eval('tiles').filter((t: any) => t.kind === 'term')[1].term.clear());
    await expect(bar).toHaveClass(/\binvisible\b/);
    expect(consoleErrors).toEqual([]);
  });
});
