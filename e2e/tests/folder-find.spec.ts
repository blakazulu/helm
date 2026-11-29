import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The search icon next to "Files" in the sidebar: it finds a project folder by name.
 * It narrows the tree to folders whose name contains the text, at the top level and
 * inside folders that only group projects (C:\Code\Work\project); files are hidden while
 * it is on. Escape closes it, shows everything again and folds what the search opened.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
/** The names of the rows a person can see in the tree. */
const shown = (page: Page) => page.locator('#tree .row:visible .nm').allTextContents();

async function nested(page: Page) {
  await page.click('#tsearch-btn');
  const box = page.locator('#tsearch-in');
  // a project inside a group folder that is folded: its group opens to show it
  await box.fill('INNER');
  await expect.poll(() => shown(page)).toEqual(['group', 'inner-proj']);
  // keys and Select all only reach rows that are shown
  expect(await js(page, `visRows().map(r=>baseName(r.dataset.path))`)).toEqual(['group', 'inner-proj']);
  // one more level of grouping
  await box.fill('deepest');
  await expect.poll(() => shown(page)).toEqual(['group', 'sub', 'deepest-proj']);
  // a project's own folders are not searched, and nothing found says so
  await box.fill('hidden-src');
  await expect(page.locator('#tree .tf-none')).toHaveText('No folder with that name');
  expect(await shown(page)).toEqual([]);
  // back to a match, then Escape: everything is back and the group is folded again
  await box.fill('inner');
  await expect.poll(() => shown(page)).toEqual(['group', 'inner-proj']);
  await expect(page.locator('#tree .tf-none')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#tsearch')).toBeHidden();
  await expect(page.locator('#tree .tf-off')).toHaveCount(0);
  await expect.poll(() => shown(page)).not.toContain('inner-proj');
  // a match that was picked stays in view after the search closes
  await page.click('#tsearch-btn');
  await box.fill('inner');
  await expect.poll(() => shown(page)).toEqual(['group', 'inner-proj']);
  await page.locator('#tree .row.dir', { hasText: 'inner-proj' }).click();
  await box.focus();
  await page.keyboard.press('Escape');
  await expect.poll(() => shown(page)).toContain('inner-proj');
}

test.describe('@demo @sidebar folder find', () => {
  test('finds projects inside group folders', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBe(3);
    await js(page, `(()=>{for(const f of ['group/inner-proj/hidden-src/a.txt','group/sub/deepest-proj/a.txt'])FILES[f]=ORIG[f]='x';for(const p of ['group/inner-proj','group/sub/deepest-proj'])addRepo(dfull(p),'main');return renderDir(rootPath,$('#tree'));})()`);
    await expect.poll(() => shown(page)).toContain('group');
    await nested(page);
    expect(consoleErrors).toEqual([]);
  });

  test('narrows the top-level folders by name and Escape restores them', async ({ preview }) => {
    const page = preview.page;
    const rows = () => page.locator('#tree>li:not(.tf-off)>.row');
    await expect(rows().first()).toBeVisible();
    const all = await rows().count();
    await page.click('#tsearch-btn');
    await expect(page.locator('#tsearch-in')).toBeFocused();
    await page.locator('#tsearch-in').fill('zzzz-no-such-folder');
    await expect(rows()).toHaveCount(0);
    const name = (await page.locator('#tree>li>.row.dir>.nm').first().textContent())!;
    await page.locator('#tsearch-in').fill(name.slice(0, 3).toUpperCase());
    expect(await rows().count()).toBeGreaterThan(0);
    expect(await page.locator('#tree>li:not(.tf-off)>.row.file').count()).toBe(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#tsearch')).toBeHidden();
    await expect(rows()).toHaveCount(all);
  });
});

test.describe('@app @sidebar folder find in the app', () => {
  test('finds projects inside group folders', async ({ app, sandbox }) => {
    const { page } = app;
    for (const d of ['group/inner-proj/.git', 'group/inner-proj/hidden-src', 'group/sub/deepest-proj/.git'])
      fs.mkdirSync(path.join(sandbox, d), { recursive: true });
    await js(page, `renderDir(rootPath,$('#tree'))`);
    await expect.poll(() => shown(page)).toContain('group');
    await nested(page);
    expect(app.consoleErrors).toEqual([]);
  });
});
