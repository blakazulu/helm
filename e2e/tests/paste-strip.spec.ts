import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Pasted pictures (round 15 variant 3, "Row at the bottom"): a Claude window that got pictures shows them in a row at
 * its bottom, under Claude's own lines, newest last, with a green dot on the ones already sent (Enter pressed after the paste). A click peeks at
 * one; Paste again types the newest one's path once more; Clear takes the strip away. The app's Ctrl+V of a real picture
 * is covered in clipboard.spec.ts; here pictures are added the way pasteImage adds them (picAdd), on the demo's images.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('pasted pictures strip', { tag: ['@demo', '@clipboard', '@cockpit'] }, () => {
  test('pictures show newest last, sent ones get a dot, click peeks, Paste again types the path, Clear removes it', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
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
    expect(await strip.locator('.pic-th').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.tip))).toEqual(['loader.gif', 'hero-dusk.webp']);
    // the thumbnails show the pictures themselves
    await expect(strip.locator('.pic-th img')).toHaveCount(2);
    // it has its own row right under the terminal, and the terminal ends above it
    expect(await js(page, `${A}.term.element.closest('.term').nextElementSibling===${A}.picEl`)).toBe(true);
    expect(await js(page, `${A}.term.element.closest('.term').getBoundingClientRect().bottom<=${A}.picEl.getBoundingClientRect().top`)).toBe(true);
    await expect(strip.locator('.pic-th.sent')).toHaveCount(0);

    // Enter after the paste: both are sent
    await js(page, `${A}.term.focus()`);
    await page.keyboard.press('Enter');
    await expect(strip.locator('.pic-th.sent')).toHaveCount(2);

    // the same picture again moves to the end, unsent
    await js(page, `picAdd(${A},${JSON.stringify(gif)})`);
    expect(await strip.locator('.pic-th').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.tip))).toEqual(['hero-dusk.webp', 'loader.gif']);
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

    // a program that takes pastes (the real Claude Code) gets it as one paste: it attaches the picture and shows
    // [Image #1]. Typed, the path stays plain text.
    await js(page, `new Promise(r=>${A}.term.write(String.fromCharCode(27)+'[?2004h',r))`);
    await js(page, 'window.__w=[];1');
    await strip.locator('[data-pic=again]').dispatchEvent('click');
    const ESC = String.fromCharCode(27);
    await expect.poll(() => js<string>(page, `window.__w.join('')`)).toContain(`${ESC}[200~${gif}${ESC}[201~`);

    // Clear takes the strip away
    await strip.locator('[data-pic=clear]').dispatchEvent('click');
    await expect(win.locator('.pic-ps')).toHaveCount(0);
    expect(await js(page, `${A}.pics.length`)).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("Claude Code's labels: each gets its own picture by the number on screen, in color, with a preview on hover", async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    // a Claude window of its own, idle: the demo's scripted one keeps drawing over its screen
    await js(page, `openAgent(dfull('nebula-app'),{cmd:'claude'}).el.classList.add('e2e-labels')`);
    const A = `tiles.find(t=>t.el.classList.contains('e2e-labels'))`;
    const win = page.locator('section.tile.e2e-labels');
    await expect.poll(() => js(page, `AGP.screen(ckLines(${A})).box`), { timeout: 10_000 }).toBe(true);
    const gif = await js<string>(page, `dfull('nebula-app/docs/loader.gif')`);
    const webp = await js<string>(page, `dfull('nebula-app/docs/hero-dusk.webp')`);
    const ESC = String.fromCharCode(27);
    /** The program's screen: full screen, the prompt on row 5. */
    const draw = (prompt: string) => js(page, `new Promise(r=>${A}.term.write(${JSON.stringify(`${ESC}[?2004h${ESC}[?1049h${ESC}[2J${ESC}[5;1H❯ ${prompt}`)},r))`);
    const labels = win.locator('.pic-lab');
    // a label that was there before any paste is nobody's: it stays as it is
    await draw('look at [Image #3]');
    await js(page, `picAdd(${A},${JSON.stringify(gif)})`);
    await expect(win.locator('.pic-th img')).toHaveCount(1);
    await expect(labels).toHaveCount(0);
    // the numbers are Claude Code's, not ours: they need not start at 1
    await draw('look at [Image #3] and [Image #5]');
    await expect(labels).toHaveText(['[Image #5]']);
    await expect(win.locator('.pic-th .n')).toHaveText(['5']);
    // two pasted at once get theirs in order; a wide character before them shifts no label
    await js(page, `picAdd(${A},${JSON.stringify(webp)})`);
    await js(page, `picAdd(${A},${JSON.stringify(gif)})`);
    await draw('日本 [Image #5] [Image #7] [Image #8]');
    await expect(labels).toHaveText(['[Image #5]', '[Image #7]', '[Image #8]']);
    expect(await js(page, `[...${A}.picN].sort((a,b)=>a[0]-b[0]).map(([n,p])=>n+':'+baseName(p))`)).toEqual(['5:loader.gif', '7:hero-dusk.webp', '8:loader.gif']);
    // a label lies exactly on its cells: column 8 (the sign, a space, two double-width letters, a space), row 5
    const off = await js<number[]>(
      page,
      `(()=>{const t=${A}.term,sc=t.element.querySelector('.xterm-screen').getBoundingClientRect(),r=t.element.querySelector('.pic-lab').getBoundingClientRect(),w=sc.width/t.cols,h=sc.height/t.rows;
        return [(r.left-sc.left)/w,(r.top-sc.top)/h,r.width/w].map(x=>Math.round(x*10)/10);})()`,
    );
    expect(off).toEqual([7, 4, 10]);
    // green, not the terminal's own color
    expect(await labels.first().evaluate((e) => getComputedStyle(e).color)).toBe('rgb(48, 209, 88)');
    // pointing at one shows its picture, and marks its thumbnail; leaving hides it
    await js(page, `bringToFront(${A})`);
    await labels.nth(1).dispatchEvent('pointerenter');
    const card = page.locator('.pic-card.on');
    await expect(card).toHaveCount(1);
    await expect(card.locator('b')).toHaveText('Image 7');
    await expect(card.locator('span')).toHaveText(/^\d+ x \d+$/);
    await expect(win.locator('.pic-th.hot')).toHaveAttribute('data-tip', 'hero-dusk.webp');
    await labels.nth(1).dispatchEvent('pointerleave');
    await expect(card).toHaveCount(0);
    await expect(win.locator('.hot')).toHaveCount(0);
    // the thumbnail shows the same
    await win.locator('.pic-th', { hasText: '7' }).dispatchEvent('pointerenter');
    await expect(card.locator('b')).toHaveText('Image 7');
    // a label that goes while its card shows takes the card with it
    await win.locator('.pic-th', { hasText: '7' }).dispatchEvent('pointerleave');
    await labels.nth(1).dispatchEvent('pointerenter');
    await expect(card).toHaveCount(1);
    await draw('gone');
    await expect(labels).toHaveCount(0);
    await expect(card).toHaveCount(0);
    // a click peeks at it
    await draw('again [Image #7]');
    await expect(labels).toHaveCount(1);
    await labels.first().dispatchEvent('click', { detail: 1 });
    await expect(page.locator('.peek')).toContainText('hero-dusk.webp');
    await page.keyboard.press('Escape');
    // Clear takes the color away too
    await win.locator('[data-pic=clear]').dispatchEvent('click');
    await expect(labels).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a picture whose file is gone drops out', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    await js(page, `openAgent(dfull('nebula-app'),{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent'&&t.term)`)).toBe(true);
    await js(page, `picAdd(tiles.find(t=>t.kind==='agent'),dfull('nebula-app/docs/gone.png'))`);
    await expect(page.locator('section.tile.k-agent .pic-ps')).toHaveCount(0, { timeout: 5000 });
    expect(preview.consoleErrors).toEqual([]);
  });
});
