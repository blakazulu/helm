import { expect, test } from '../fixtures';

/**
 * A link clicked in a chat or terminal asks inline or in the user's browser (the popup, 360-sidebar.js chatLink).
 * The demo's browser choice opens a new tab; the test stubs window.open and records the address only in the test.
 */
const js = <T = unknown>(page: import('@playwright/test').Page, expr: string) =>
  page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('chat links: inline or in my browser (demo)', { tag: ['@demo', '@windows', '@terminal'] }, () => {
  test('a click asks; in my browser opens a new tab; Escape closes', async ({ preview }) => {
    const { page } = preview;
    await js(page, "(window.__opened=[],window.open=(u)=>{window.__opened.push(u);return null},1)");
    await js(page, "chatLink('https://example.com/guide',null,{clientX:200,clientY:160})");
    const pop = page.locator('.lk-pop');
    await expect(pop).toBeVisible();
    await expect(pop.locator('p')).toHaveText('https://example.com/guide');
    await expect(pop.locator('[data-w=inline]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    await js(page, "chatLink('https://example.com/guide',null,{clientX:200,clientY:160})");
    await page.locator('.lk-pop [data-w=ext]').click();
    await expect(pop).toHaveCount(0);
    expect(await js<string[]>(page, 'window.__opened')).toEqual(['https://example.com/guide']);
  });

  test('remember keeps the choice for that window only; a plain address is not opened', async ({ preview }) => {
    const { page } = preview;
    await js(page, "(window.__opened=[],window.open=(u)=>{window.__opened.push(u);return null},1)");
    const win = await js<string>(page, "(TW={kind:'term',linkPick:null},'ok')");
    expect(win).toBe('ok');
    await js(page, "chatLink('https://example.com/a',TW,{clientX:200,clientY:160})");
    await page.locator('.lk-pop input').check();
    await page.locator('.lk-pop [data-w=ext]').click();
    expect(await js<string>(page, 'TW.linkPick')).toBe('ext');
    await js(page, "chatLink('https://example.com/b',TW,{clientX:200,clientY:160})");
    await expect(page.locator('.lk-pop')).toHaveCount(0);
    expect(await js<string[]>(page, 'window.__opened')).toEqual(['https://example.com/a', 'https://example.com/b']);
    await js(page, "chatLink('ftp://example.com',TW,{})");
    await expect(page.locator('.lk-pop')).toHaveCount(0);
  });
});
