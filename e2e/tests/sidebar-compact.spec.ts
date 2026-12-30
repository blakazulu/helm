import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards } from '../fixtures/deck';

/**
 * The compact sidebar (round 112 C, 2026-12-30): a project with a window open keeps a small card and every other one is a
 * line, the search field is always there and empties when a folder is picked, and a button hides the whole sidebar.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function compact(page: Page) {
  // the app shows its sample folders until the real ones are read
  await expect.poll(() => js(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => js(page, 'DECK.on&&document.querySelectorAll("#deck-list .pcard").length>0'), { timeout: 30_000 }).toBe(true);
  await sideCards(page);
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  const card = page.locator('#deck-list .pcard').first();
  await expect(page.locator('#deck-list .pcard.has-win')).toHaveCount(0);
  const height = () => card.evaluate((e) => (e as HTMLElement).offsetHeight);
  const line = await height();
  expect(line).toBeLessThan(45);
  await js(page, `void createTerm({cwd:${JSON.stringify(await card.getAttribute('data-path'))},x:40,y:56})`);
  await expect(card).toHaveClass(/has-win/);
  expect(await height()).toBeGreaterThan(line + 15);

  // no button for the search; a picked folder empties it
  await expect(page.locator('#tsearch-btn')).toHaveCount(0);
  const box = page.locator('#tsearch-in');
  await expect(box).toBeVisible();
  const name = (await card.getAttribute('data-name'))!;
  await box.fill(name);
  await card.click();
  await expect(box).toHaveValue('');
  await expect.poll(() => js<string>(page, 'DECK.view')).toBe('drawer');
  await sideCards(page);

  await page.locator('#side-hide-btn').click();
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
  await js(page, "void HK_RUN['app.side-hide']()");
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(false);
}

test.describe('compact sidebar (demo)', { tag: ['@demo', '@sidebar'] }, () => {
  test('lines and cards, the search that empties, the hide button', async ({ preview }) => {
    await compact(preview.page);
    expect(preview.consoleErrors).toEqual([]);
  });
});

test.describe('compact sidebar (app)', { tag: ['@app', '@sidebar'] }, () => {
  test('lines and cards, the search that empties, the hide button', async ({ app }) => {
    await compact(app.page);
    expect(app.consoleErrors).toEqual([]);
  });
});
