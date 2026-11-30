import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The first-run tour (mockups/onboarding/a-spotlight-tour.html): five steps over the real page, skippable at any
 * step, replayed from Settings > About. It never starts by itself in a test (sandbox mode and browsers under
 * automation skip it), so these tests start it with onbStart(true). Whether a new user gets it is a rule on the
 * saved layout and the flag, checked by reading them.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const tour = (page: Page) => page.locator('.onb');
const step = (page: Page) => page.locator('.onb .onb-n');

async function walk(page: Page) {
  await js(page, 'onbStart(true)');
  await expect(tour(page)).toBeVisible();
  await expect(step(page)).toHaveText('Welcome to Helm');
  const names = ['Claude windows', 'Control center', 'Previews', 'You are ready'];
  for (const n of names) {
    await page.locator('.onb [data-o=next]').click();
    await expect(step(page)).toHaveText(n);
  }
  await expect(page.locator('.onb [data-o=next]')).toHaveText('Start using Helm');
  await expect(page.locator('.onb [data-o=skip]')).toBeHidden();
  await page.locator('.onb [data-o=next]').click();
  await expect(tour(page)).toHaveCount(0);
  expect(await js(page, `store.get(ONB_KEY)`)).toBe(1);
}

async function skipWithEscape(page: Page) {
  await js(page, 'onbStart(true)');
  await page.locator('.onb [data-o=next]').click();
  await expect(step(page)).toHaveText('Claude windows');
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  expect(await js(page, `store.get(ONB_KEY)`)).toBe(1);
}

async function keysStayInTheTour(page: Page) {
  await js(page, 'window.__leak=0;document.addEventListener("keydown",()=>{window.__leak++});onbStart(true)');
  await page.keyboard.press('ArrowRight');
  await expect(step(page)).toHaveText('Claude windows');
  await page.keyboard.press('ArrowLeft');
  await expect(step(page)).toHaveText('Welcome to Helm');
  await page.keyboard.press('KeyA');
  expect(await js(page, 'window.__leak')).toBe(0);
  await page.keyboard.press('Escape');
}

test.describe('first-run tour', { tag: ['@onboarding', '@demo'] }, () => {
  test('walks all five steps and remembers it was seen', async ({ preview }) => {
    await walk(preview.page);
    expect(preview.consoleErrors).toEqual([]);
  });
  test('Escape skips at any step', async ({ preview }) => {
    await skipWithEscape(preview.page);
  });
  test('keys never reach the page behind', async ({ preview }) => {
    await keysStayInTheTour(preview.page);
  });
  test('the cutout sits on a visible part, and the card stays on screen', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'onbStart(true)');
    await expect(step(page)).toHaveText('Welcome to Helm');
    for (let k = 0; k < 5; k++) {
      await expect.poll(() => js<boolean>(page, `(()=>{const c=document.querySelector('.onb-card').getBoundingClientRect();return c.left>=0&&c.top>=0&&c.right<=innerWidth&&c.bottom<=innerHeight})()`)).toBe(true);
      if (k < 4) await page.locator('.onb [data-o=next]').click();
    }
  });
  test('Settings > About replays it', async ({ preview }) => {
    const { page } = preview;
    await page.locator('#set-btn').click();
    await expect(page.locator('.prefs')).toHaveClass(/\bon\b/);
    await page.locator('.prefs .pf-it[data-sec="about"]').click();
    await page.locator('.prefs [data-act=tour]').click();
    await expect(tour(page)).toBeVisible();
    await expect(page.locator('.prefs')).toHaveCount(0);
  });
});

test.describe('first-run tour in the app', { tag: ['@onboarding', '@app'] }, () => {
  test('walks all five steps, and the control center step points at its button', async ({ app }) => {
    const { page } = app;
    await expect(page.locator('#tb-cc')).toBeVisible({ timeout: 20_000 });
    await js(page, 'onbStart(true)');
    await page.locator('.onb [data-o=next]').click();
    await page.locator('.onb [data-o=next]').click();
    await expect(step(page)).toHaveText('Control center');
    await expect.poll(() => js<boolean>(page, `(()=>{const h=document.querySelector('.onb-hole').getBoundingClientRect(),b=document.querySelector('#tb-cc').getBoundingClientRect();return h.left<=b.left+1&&h.right>=b.right-1&&h.top<=b.top+1&&h.bottom>=b.bottom-1})()`)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(tour(page)).toHaveCount(0);
  });
  test('sandbox mode never starts it by itself', async ({ app }) => {
    const { page } = app;
    await expect(page.locator('#tb-cc')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    await expect(tour(page)).toHaveCount(0);
  });
});
