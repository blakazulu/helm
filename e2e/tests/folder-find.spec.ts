import { expect, test } from '../fixtures';

/**
 * The search icon next to "Files" in the sidebar: it finds a project folder by name.
 * The root's top-level list narrows to folders whose name contains the text (files
 * are hidden while it is on); Escape closes it and shows everything again.
 */
test.describe('@demo @sidebar folder find', () => {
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
