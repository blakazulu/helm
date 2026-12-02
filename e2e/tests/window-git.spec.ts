import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/* The git chip in a terminal or Claude window's bar (round 25, variant 1): it shows the branch and what is ahead or behind;
   a click opens Pull, Push, Fetch, and the sub-menus Switch branch and Merge <branch> into. Also the placement of a new
   Claude window: the middle of the visible board. */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true, env: { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' } })
    .toString()
    .trim();

/** clicks a menu item by its start of text; sub-menu items open their sub-menu */
const pick = (page: Page, where: 'menu' | 'subMenu', text: string) =>
  js(page, `[...${where}.querySelectorAll('.mi')].find(b=>b.textContent.startsWith(${JSON.stringify(text)})).click()`);

test.describe('window git chip, demo', { tag: ['@demo', '@wingit'] }, () => {
  test('shows the branch, pulls, and switches from the sub-menu', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await js(page, `window.__t=createTerm({cwd:dfull('orbit-api'),x:200,y:200,w:700,h:400})`);
    const chip = page.locator('.tile .wg').last();
    await expect(chip).toContainText('dev');
    await expect(chip).toContainText('↓3');
    await chip.click();
    await expect(page.locator('.menu.on')).toContainText('Switch branch');
    await expect(page.locator('.menu.on')).toContainText('Merge dev into');
    await pick(page, 'menu', 'Pull');
    await expect(chip).not.toContainText('↓3');
    await chip.click();
    await pick(page, 'menu', 'Switch branch');
    await expect.poll(() => js<boolean>(page, '!!subMenu')).toBe(true);
    // the menu stays open beside its sub-menu
    expect(await js<boolean>(page, '!!menu')).toBe(true);
    await pick(page, 'subMenu', 'staging');
    await expect(chip).toContainText('staging');
    expect(consoleErrors).toEqual([]);
  });

  test('a new Claude window opens in the middle of the board', async ({ preview }) => {
    const { page } = preview;
    const r = await js<{ x: number; y: number; w: number; h: number; W: number; H: number }>(
      page,
      `(()=>{const t=openAgent(dfull('pixel-notes'));return{x:t.x,y:t.y,w:t.w,h:t.h,W:board.clientWidth,H:board.clientHeight,sx:board.scrollLeft}})()`,
    );
    expect(Math.abs(r.x - Math.max(0, (r.W - r.w) / 2))).toBeLessThanOrEqual(1 + 8 * 28);
    expect(Math.abs(r.y - Math.max(0, (r.H - r.h) / 2))).toBeLessThanOrEqual(1 + 8 * 28);
  });
});

test.describe('window git chip, app', { tag: ['@app', '@wingit'] }, () => {
  test('switches branches and merges one into another, then comes back', async ({ app, sandbox }) => {
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    git(beta, 'checkout', '--quiet', '-b', 'side');
    git(beta, 'commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'on side');
    git(beta, 'checkout', '--quiet', 'main');
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    await js(page, `window.__t=createTerm({cwd:${JSON.stringify(beta)},x:120,y:120})`);
    const chip = page.locator('.tile .wg').last();
    await expect(chip).toContainText('main', { timeout: 20_000 });

    // Switch branch > side
    await chip.click();
    await pick(page, 'menu', 'Switch branch');
    await expect.poll(() => js<string>(page, `subMenu?[...subMenu.querySelectorAll('.mi')].map(b=>b.textContent).join('|'):''`), { timeout: 10_000 }).toContain('side');
    await pick(page, 'subMenu', 'side');
    await expect(chip).toContainText('side', { timeout: 10_000 });
    expect(git(beta, 'branch', '--show-current')).toBe('side');

    // Merge side into > main: asks, merges, comes back to side
    await chip.click();
    await pick(page, 'menu', 'Merge side into');
    await expect.poll(() => js<boolean>(page, '!!subMenu'), { timeout: 10_000 }).toBe(true);
    await pick(page, 'subMenu', 'main');
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Merge side into main?');
    await dlg.getByRole('button', { name: 'Merge', exact: true }).click();
    await expect.poll(() => git(beta, 'log', '-1', '--format=%s', 'main'), { timeout: 10_000 }).toBe('on side');
    await expect.poll(() => git(beta, 'branch', '--show-current')).toBe('side');
    expect(app.consoleErrors).toEqual([]);
  });
});
