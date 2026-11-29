import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Paths in terminal output: only existing paths are links; right-click on one gives a menu (Open, Pin, Show in
 * sidebar, Show in Explorer, Copy path, new terminal); a program asks before it opens; Show in sidebar reveals it.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('paths in terminal output', { tag: ['@demo', '@terminal', '@sidebar'] }, () => {
  test('detection finds paths, drops flags and urls, strips :line suffixes', async ({ preview }) => {
    const { page } = preview;
    const BS = String.fromCharCode(92);
    const text = `Installer: C:${BS}Code${BS}x${BS}Helm_0.7.0_x64-setup.exe (3.86 MiB) see src/app.ts:42:7 and "~/Code/a b/c.txt" -rf --out=a/b https://x.io/a/b ok.`;
    const got = await page.evaluate((a) => (globalThis as any).pathsIn(a.text, a.cwd) as [number, number, string][], { text, cwd: '~/Code/proj' });
    const sep = await js<string>(page, 'FS.sep');
    const paths = got.map((g) => g[2]);
    expect(paths).toContain(`C:${BS}Code${BS}x${BS}Helm_0.7.0_x64-setup.exe`.split(BS).join(sep));
    expect(paths).toContain('~/Code/proj/src/app.ts'.split('/').join(sep));
    expect(paths).toContain('~/Code/a b/c.txt'.split('/').join(sep));
    expect(paths.some((p) => p.includes('io/a/b') || p.includes('--out'))).toBe(false);
  });

  test('right-click on an existing path in a terminal: the menu; Show in sidebar selects it; a program asks first', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown')));
    const top = await js<string>(page, `dfull('nebula-app')`);
    const file = top + (await js<string>(page, 'FS.sep')) + 'src' + (await js<string>(page, 'FS.sep')) + 'index.ts';
    const idx = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(top)},x:60,y:70,w:760,h:420,link:front,type:null});return tiles.indexOf(t);})()`);
    // print a line with the path and one that does not exist, then find where they are on screen
    const NL = String.fromCharCode(13, 10);
    await js(page, `tiles[${idx}].term.write(${JSON.stringify(`${NL}built ${file} done${NL}missing ${top}/nope/none.ts${NL}`)})`);
    await expect.poll(() => js<boolean>(page, `(tiles[${idx}].term.buffer.active.getLine(tiles[${idx}].term.buffer.active.baseY+tiles[${idx}].term.buffer.active.cursorY-2)?.translateToString(true)||'').includes('built')`)).toBe(true);
    const spot = await js<{ x: number; y: number; bad: { x: number; y: number } }>(
      page,
      `(()=>{const t=tiles[${idx}],term=t.term,b=term.buffer.active,sc=term.element.querySelector('.xterm-screen').getBoundingClientRect(),cw=sc.width/term.cols,ch=sc.height/term.rows;
        const row=b.baseY+b.cursorY-2-b.viewportY,col=('built ').length+3;
        return {x:sc.left+(col+.5)*cw,y:sc.top+(row+.5)*ch,bad:{x:sc.left+(('missing ').length+3.5)*cw,y:sc.top+(row+1.5)*ch}};})()`,
    );
    // a path that does not exist is no link: no menu
    await page.mouse.move(spot.bad.x, spot.bad.y);
    await page.waitForTimeout(300);
    await page.mouse.click(spot.bad.x, spot.bad.y, { button: 'right' });
    await expect(page.locator('.menu .mi', { hasText: 'Show in Explorer' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    // an existing one is
    await page.mouse.move(spot.x - 4, spot.y);
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => js(page, `tiles[${idx}].hoverLink&&tiles[${idx}].hoverLink.path`), { timeout: 5000 }).toBe(file);
    await page.mouse.click(spot.x, spot.y, { button: 'right' });
    for (const label of ['Open', 'Pin to board', 'Show in sidebar', 'Show in Explorer', 'Copy path', 'Open its folder in a new terminal']) {
      await expect(page.locator('.menu .mi', { hasText: label }).first()).toBeVisible();
    }
    await page.locator('.menu .mi', { hasText: 'Show in sidebar' }).click();
    await expect.poll(() => js<string[]>(page, `[...document.querySelectorAll('#tree .row.sel')].map(r=>r.dataset.path)`), { timeout: 8000 }).toEqual([file]);

    // a program: Open asks first, Cancel leaves everything alone
    await js(page, `void linkOpen(${JSON.stringify(top + '/setup.exe')})`);
    await expect(page.getByText('Opening it runs it with Windows')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Opening it runs it with Windows')).toHaveCount(0);
  });
});
