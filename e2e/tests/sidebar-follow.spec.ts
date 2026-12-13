import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards, sideOpen } from '../fixtures/deck';

/*
 * The sidebar follows the front window (the Fleet Deck, question 7, 2026-12-13): in the deck view the window's project
 * card gets a subtle ring (.fol); with a drawer open, the drawer steps to the window's folder and selects it (a file
 * window: its file). The button in the deck head (#follow-btn) turns it off and on, and the choice is remembered.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const selected = (page: Page) => js<string[]>(page, `[...document.querySelectorAll('#tree .row.sel')].map(r=>r.dataset.path)`);
/** The drawer's project folder name, or '' in the deck view. */
const drawerTop = (page: Page) => js<string>(page, `DECK.view==='drawer'&&DECK.top?baseName(DECK.top):''`);
const ringed = (page: Page) => js<string[]>(page, `[...document.querySelectorAll('#deck-list .pcard.fol')].map(r=>r.dataset.name)`);

test.describe('the sidebar follows the focused window', { tag: ['@demo', '@sidebar'] }, () => {
  test('the deck rings the card; the drawer steps to the folder or file; the button switches it off and on', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    // windows made by a script never move the sidebar; the first real input arms it (as any click does)
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown')));
    const btn = page.locator('#follow-btn');
    const press = () => page.evaluate(() => (document.getElementById('follow-btn') as HTMLElement).click());
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    const sep = await js<string>(page, 'FS.sep');

    // the deck view: a terminal in a nested folder rings its project's card and stays on the cards
    const nebula = await js<string>(page, `dfull('nebula-app')`);
    const src = nebula + sep + 'src';
    const t1 = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(src)},x:60,y:70,link:front,type:'ls'});return tiles.indexOf(t);})()`);
    await expect.poll(() => ringed(page), { timeout: 8000 }).toEqual(['nebula-app']);
    expect(await drawerTop(page)).toBe('');

    // a drawer open: a terminal in a top-level project steps the drawer into it
    await sideOpen(page, nebula);
    const notes = await js<string>(page, `dfull('pixel-notes')`);
    const t2 = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(notes)},x:90,y:100,link:front,type:'ls'});return tiles.indexOf(t);})()`);
    await expect.poll(() => drawerTop(page), { timeout: 8000 }).toBe('pixel-notes');

    // the terminal in the nested folder again: the drawer steps there and selects the folder
    await js(page, `bringToFront(tiles[${t1}])`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([src]);
    expect(await drawerTop(page)).toBe('nebula-app');

    // a file window: the drawer steps to its folder and selects the file
    const file = notes + sep + 'mockups' + sep + 'v1-classic.html';
    await js(page, `openFileTile(${JSON.stringify(file)})`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([file]);

    // off: focusing another window leaves the sidebar alone
    await press();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(await js(page, `store.get('canvas-terminal-settings').follow`)).toBe(false);
    await js(page, `bringToFront(tiles[${t2}])`);
    await page.waitForTimeout(500);
    expect(await selected(page)).toEqual([file]);

    // on again: it jumps to the front window right away
    await press();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => js<string>(page, `DECK.view+':'+baseName(DECK.top||'')+':'+DECK.sub`), { timeout: 8000 }).toBe('drawer:pixel-notes:');
    expect(await js(page, `store.get('canvas-terminal-settings').follow`)).toBe(true);
    await sideCards(page);
  });
});

test.describe('the follow switch in the app', { tag: ['@app', '@sidebar'] }, () => {
  test('the switch sits in the deck head before the find button and +, is on by default and is remembered', async ({ app }) => {
    const { page } = app;
    const btn = page.locator('#follow-btn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    // in the deck head: follow, find, then +
    expect(await page.evaluate(() => [...document.querySelectorAll('.deck-head > [id]')].map((e) => e.id).slice(-3))).toEqual(['follow-btn', 'tsearch-btn', 'new-btn']);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('canvas-terminal-settings') || '{}').follow)).toBe(false);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(app.consoleErrors).toEqual([]);
  });
});
