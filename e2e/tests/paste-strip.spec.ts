import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Pasted pictures (round 14 variant 2, "Strip"): a Claude window that got pictures shows them in a strip under its
 * status strip, newest last, with a green dot on the ones already sent (Enter pressed after the paste). A click peeks at
 * one; Paste again types the newest one's path once more; Clear takes the strip away. The app's Ctrl+V of a real picture
 * is covered in clipboard.spec.ts; here pictures are added the way pasteImage adds them (picAdd), on the demo's images.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('pasted pictures strip', { tag: ['@demo', '@clipboard', '@cockpit'] }, () => {
  test('pictures show newest last, sent ones get a dot, click peeks, Paste again types the path, Clear removes it', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const top = await js<string>(page, `dfull('nebula-app')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent'&&t.term)`)).toBe(true);
    const A = `tiles.find(t=>t.kind==='agent')`;
    const win = page.locator('section.tile.k-agent').first();
    await expect(win.locator('.pic-ps')).toHaveCount(0);

    const gif = await js<string>(page, `dfull('nebula-app/docs/loader.gif')`);
    const webp = await js<string>(page, `dfull('nebula-app/docs/hero-dusk.webp')`);
    await js(page, `picAdd(${A},${JSON.stringify(gif)})`);
    await js(page, `picAdd(${A},${JSON.stringify(webp)})`);
    const strip = win.locator('.pic-ps');
    await expect(strip).toHaveCount(1);
    await expect(strip.locator('.pic-th')).toHaveCount(2);
    expect(await strip.locator('.pic-th').evaluateAll((b) => b.map((x) => (x as HTMLElement).title))).toEqual(['loader.gif', 'hero-dusk.webp']);
    // the thumbnails show the pictures themselves
    await expect(strip.locator('.pic-th img')).toHaveCount(2);
    // it sits right under the status strip
    expect(await js(page, `${A}.ckSt.nextElementSibling===${A}.picEl`)).toBe(true);
    await expect(strip.locator('.pic-th.sent')).toHaveCount(0);

    // Enter after the paste: both are sent
    await js(page, `${A}.term.focus()`);
    await page.keyboard.press('Enter');
    await expect(strip.locator('.pic-th.sent')).toHaveCount(2);

    // the same picture again moves to the end, unsent
    await js(page, `picAdd(${A},${JSON.stringify(gif)})`);
    expect(await strip.locator('.pic-th').evaluateAll((b) => b.map((x) => (x as HTMLElement).title))).toEqual(['hero-dusk.webp', 'loader.gif']);
    await expect(strip.locator('.pic-th.sent')).toHaveCount(1);

    // a click peeks at it
    await strip.locator('.pic-th').first().dispatchEvent('click'); // the demo test page's animation clock stands still (windows stay at their first frame), so clicks go to the element
    await expect(page.locator('.peek')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek')).toHaveCount(0);

    // Paste again types the newest one's path into the window's session
    await js(page, `window.__w=[];(t=>{const w=t.sess.write;t.sess.write=d=>{window.__w.push(d);return w.call(t.sess,d);};})(${A})`);
    await strip.locator('[data-pic=again]').dispatchEvent('click');
    await expect.poll(() => js<string>(page, `window.__w.join('')`)).toContain('loader.gif');

    // Clear takes the strip away
    await strip.locator('[data-pic=clear]').dispatchEvent('click');
    await expect(win.locator('.pic-ps')).toHaveCount(0);
    expect(await js(page, `${A}.pics.length`)).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a picture whose file is gone drops out', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await js(page, `openAgent(dfull('nebula-app'),{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent'&&t.term)`)).toBe(true);
    await js(page, `picAdd(tiles.find(t=>t.kind==='agent'),dfull('nebula-app/docs/gone.png'))`);
    await expect(page.locator('section.tile.k-agent .pic-ps')).toHaveCount(0, { timeout: 5000 });
    expect(preview.consoleErrors).toEqual([]);
  });
});
