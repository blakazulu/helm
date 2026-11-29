import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The sidebar follows the front window: a terminal's folder or a file window's file is opened and selected in the
 * tree; the button next to + (#follow-btn) turns it off and on, and the choice is remembered.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const selected = (page: Page) => js<string[]>(page, `[...document.querySelectorAll('#tree .row.sel')].map(r=>r.dataset.path)`);

test.describe('the sidebar follows the focused window', { tag: ['@demo', '@sidebar'] }, () => {
  test('a terminal selects its folder, a file window its file; the button switches it off and on', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    // windows made by a script never move the tree; the first real input arms it (as any click does)
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown')));
    // the demo's header is full, so the switch is only drawn in the app: click it through the page here
    const btn = page.locator('#follow-btn');
    const press = () => page.evaluate(() => (document.getElementById('follow-btn') as HTMLElement).click());
    await expect(btn).toHaveAttribute('aria-pressed', 'true');

    // a terminal in a nested folder: its parents open and the folder is selected
    const src = await js<string>(page, `dfull('nebula-app')+FS.sep+'src'`);
    await js(page, `createTerm({cwd:${JSON.stringify(src)},x:60,y:70,link:front,type:'ls'})`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([src]);

    // a terminal in a top-level folder
    const notes = await js<string>(page, `dfull('pixel-notes')`);
    const t2 = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(notes)},x:90,y:100,link:front,type:'ls'});return tiles.indexOf(t);})()`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([notes]);

    // a file window: its file
    const file = notes + (await js<string>(page, 'FS.sep')) + 'mockups' + (await js<string>(page, 'FS.sep')) + 'v1-classic.html';
    await js(page, `openFileTile(${JSON.stringify(file)})`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([file]);

    // off: focusing another window leaves the tree alone
    await press();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(await js(page, `store.get('canvas-terminal-settings').follow`)).toBe(false);
    await js(page, `bringToFront(tiles[${t2}])`);
    await page.waitForTimeout(500);
    expect(await selected(page)).toEqual([file]);

    // on again: it jumps to the front window right away
    await press();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([notes]);
    expect(await js(page, `store.get('canvas-terminal-settings').follow`)).toBe(true);
  });
});

test.describe('the follow switch in the app', { tag: ['@app', '@sidebar'] }, () => {
  test('the switch sits next to + in the sidebar header, is on by default and is remembered', async ({ app }) => {
    const { page } = app;
    const btn = page.locator('#follow-btn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    // right before the + button
    expect(await page.evaluate(() => document.getElementById('follow-btn')!.nextElementSibling?.id)).toBe('new-btn');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('canvas-terminal-settings') || '{}').follow)).toBe(false);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(app.consoleErrors).toEqual([]);
  });
});
