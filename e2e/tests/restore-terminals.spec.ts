import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Start of the app: the terminals that were open when Helm closed come back only when the user says so, and the
 * board never opens a blank one. The sandbox's own start keeps one terminal (the tests start from it), so these
 * tests call offerRestore with a saved layout the way startReal does.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('last terminals on start (app)', { tag: ['@app', '@boot'] }, () => {
  test('the question names what was open; Open brings them back, Start empty forgets them', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js(page, `REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')`), { timeout: 30_000 }).toBe(true);
    const alpha = `${sandbox}\\alpha`;
    const beta = `${sandbox}\\beta`;
    const layout = JSON.stringify([
      { cwd: alpha, x: 40, y: 60, w: 520, h: 300, link: -1 },
      { cwd: beta, x: 600, y: 60, w: 520, h: 300, link: 0 },
    ]);
    const home = JSON.stringify(sandbox);
    const before = await js<number>(page, `tiles.length`);

    // Open them
    await js(page, `(window.__r=offerRestore(${layout},${home}),1)`);
    const dlg = page.locator('.dlg');
    await expect(dlg).toContainText('Open your last windows?');
    await expect(dlg).toContainText('2 terminals were open when Helm closed (alpha, beta)');
    expect(await js(page, `tiles.length`)).toBe(before);
    await dlg.getByRole('button', { name: 'Open them' }).click();
    await expect.poll(() => js(page, `tiles.length`)).toBe(before + 2);
    expect(await js(page, `tiles.slice(-2).map(t=>t.cwd.split('\\\\').pop()).join()`)).toBe('alpha,beta');
    expect(await js(page, `tiles.at(-1).link===tiles.at(-2)`)).toBe(true);

    // Start empty: nothing opens, and the saved layout is cleared (the layout the new windows save settles first)
    await expect.poll(() => js(page, `store.get('canvas-terminal-layout')?.length`)).toBe(before + 2);
    await js(page, `(store.set('canvas-terminal-layout',${layout}),window.__r=offerRestore(${layout},${home}),1)`);
    await expect(dlg).toContainText('Open your last windows?');
    await dlg.getByRole('button', { name: 'Start empty' }).click();
    await expect(dlg).toHaveCount(0);
    expect(await js(page, `tiles.length`)).toBe(before + 2);
    expect(await js(page, `store.get('canvas-terminal-layout')`)).toEqual([]);

    // a Claude window counts too (declined here: the sandbox has no Claude to resume)
    const mixed = JSON.stringify([{ cwd: alpha, x: 40, y: 60, w: 520, h: 300, link: -1 }, { cwd: beta, x: 600, y: 60, w: 520, h: 300, link: -1, agent: true, sid: '' }]);
    await js(page, `(window.__r=offerRestore(${mixed},${home}),1)`);
    await expect(dlg).toContainText('1 terminal and 1 Claude window were open when Helm closed (alpha, beta)');
    await dlg.getByRole('button', { name: 'Start empty' }).click();
    await expect(dlg).toHaveCount(0);

    // Esc is the same as Start empty
    await js(page, `(window.__r=offerRestore(${layout},${home}),1)`);
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    expect(await js(page, `tiles.length`)).toBe(before + 2);
  });
});
