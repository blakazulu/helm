import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * The first-run tour (mockups/onboarding/a-spotlight-tour.html): six steps over the real page, skippable at any
 * step, replayed from Settings > About and logs. It never starts by itself in a test (sandbox mode and browsers under
 * automation skip it), so these tests start it with onbStart(true). Whether a new user gets it is a rule on the
 * saved layout and the flag, checked by reading them.
 *
 * The Nova AI step (round 36 C) shows Nova AI for the tour (it starts hidden under automation) and puts it back after;
 * in the app its card takes a Google AI key (sandbox secrets: "ok-..." works, anything else is refused; a refused key
 * is removed again). Ctrl+Shift+Y does nothing while the tour holds Nova AI.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const tour = (page: Page) => page.locator('.onb');
const step = (page: Page) => page.locator('.onb .onb-n');

async function walk(page: Page) {
  await js(page, 'onbStart(true)');
  await expect(tour(page)).toBeVisible();
  await expect(step(page)).toHaveText('Welcome to Nova');
  const names = ['Claude windows', 'Control center', 'Previews', 'Nova AI', 'You are ready'];
  await expect(page.locator('.onb .onb-pips i')).toHaveCount(6);
  for (const n of names) {
    await page.locator('.onb [data-o=next]').click();
    await expect(step(page)).toHaveText(n);
  }
  await expect(page.locator('.onb [data-o=next]')).toHaveText('Start using Nova');
  await expect(page.locator('.onb [data-o=skip]')).toBeHidden();
  await page.locator('.onb [data-o=next]').click();
  await expect(tour(page)).toHaveCount(0);
  expect(await js(page, `store.get(ONB_KEY)`)).toBe(1);
}

/** Goes to the Nova AI step (the fifth) of a tour just started. */
async function toNova(page: Page) {
  await js(page, 'onbStart(true)');
  for (let k = 0; k < 4; k++) await page.locator('.onb [data-o=next]').click();
  await expect(step(page)).toHaveText('Nova AI');
}

/** The Nova AI step: Nova AI shown with a round cutout on its sphere, the wide card beside it, Later goes on; after the
 *  tour Nova AI is hidden again (as automation keeps it) and nothing of its place is kept. */
async function novaStep(page: Page) {
  await expect.poll(() => js<boolean>(page, 'typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#nova')).toBeHidden();
  await toNova(page);
  await expect(page.locator('.onb h3')).toHaveText('Meet Nova AI, your voice assistant');
  await expect(page.locator('#nova')).toBeVisible();
  await expect(page.locator('.onb .onb-pips i.on')).toHaveCount(1);
  expect(await js<number>(page, "[...document.querySelectorAll('.onb .onb-pips i')].findIndex(i=>i.classList.contains('on'))")).toBe(4);
  await expect(page.locator('.onb [data-o=later]')).toBeVisible();
  await expect(page.locator('.onb [data-o=back]')).toBeHidden();
  await expect(page.locator('.onb .onb-steps a')).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
  await expect(page.locator('.onb .onb-disc')).toContainText('On the free tier Google may use what you say');
  // the cutout: a circle 62% of Nova AI's box, on its middle; the card beside it, wider than the others, on screen
  await expect.poll(() => js<boolean>(page, `(()=>{const h=document.querySelector('.onb-hole'),r=h.getBoundingClientRect(),n=NOVA.el.getBoundingClientRect(),d=n.width*.62;
    return getComputedStyle(h).borderRadius==='50%'&&Math.abs(r.width-d)<2&&Math.abs(r.left+r.width/2-(n.left+n.width/2))<2&&Math.abs(r.top+r.height/2-(n.top+n.height/2))<2})()`)).toBe(true);
  await expect.poll(() => js<boolean>(page, `(()=>{const c=document.querySelector('.onb-card').getBoundingClientRect(),h=document.querySelector('.onb-hole').getBoundingClientRect();
    return c.left>=0&&c.top>=0&&c.right<=innerWidth&&c.bottom<=innerHeight&&(c.right<=h.left||c.left>=h.right)})()`)).toBe(true);
  expect(await js<boolean>(page, "document.querySelector('.onb-card').classList.contains('wide')")).toBe(true);
  // Ctrl+Shift+Y does nothing while the tour holds Nova AI: the switch stays on, and Nova AI stays for the step
  await page.keyboard.press('Control+Shift+KeyY');
  expect(await js(page, 'novaKey();SET.novaShow')).toBe(true);
  await expect(page.locator('#nova')).toBeVisible();
  await expect(step(page)).toHaveText('Nova AI');
  // Later goes on to the next step
  await page.locator('.onb [data-o=later]').click();
  await expect(step(page)).toHaveText('You are ready');
  await page.locator('.onb [data-o=next]').click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page.locator('#nova')).toBeHidden();
  expect(await js(page, 'store.get(NOVA_KEY)')).toBeNull();
  expect(await js(page, 'store.get(NOVA_INTRO_KEY)')).toBe(1);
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
  await expect(step(page)).toHaveText('Welcome to Nova');
  await page.keyboard.press('KeyA');
  expect(await js(page, 'window.__leak')).toBe(0);
  await page.keyboard.press('Escape');
}

test.describe('first-run tour', { tag: ['@onboarding', '@demo'] }, () => {
  test('walks all six steps and remembers it was seen', async ({ preview }) => {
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
    await expect(step(page)).toHaveText('Welcome to Nova');
    for (let k = 0; k < 6; k++) {
      await expect.poll(() => js<boolean>(page, `(()=>{const c=document.querySelector('.onb-card').getBoundingClientRect();return c.left>=0&&c.top>=0&&c.right<=innerWidth&&c.bottom<=innerHeight})()`)).toBe(true);
      if (k < 5) await page.locator('.onb [data-o=next]').click();
    }
    await page.keyboard.press('Escape');
    await expect(tour(page)).toHaveCount(0);
  });
  test('the Nova AI step spotlights Nova AI, and in the demo says keys are added in the Nova app', async ({ preview }) => {
    const { page } = preview;
    await toNova(page);
    await expect(page.locator('.onb .onb-demo')).toContainText('Keys are added in the Nova app, in Settings > Nova AI keys and usage.');
    await expect(page.locator('.onb [data-onb-key]')).toHaveCount(0);
    await expect(page.locator('.onb .onb-steps a')).toHaveAttribute('target', '_blank');
    await page.keyboard.press('Escape');
    await expect(tour(page)).toHaveCount(0);
    await novaStep(page);
    expect(preview.consoleErrors).toEqual([]);
  });
  test('Settings > About and logs replays it', async ({ preview }) => {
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
  test('walks all six steps, and the control center step points at its button', async ({ app }) => {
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
  test('the Nova AI step spotlights Nova AI and puts it back after the tour', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await novaStep(page);
    expect(app.consoleErrors).toEqual([]);
  });
  test('the Nova AI step takes a key: one that works says so and is in Settings, a refused one says why and is not kept', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    const noKeys = () => js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    await noKeys();
    try {
      await toNova(page);
      const field = page.locator('.onb [data-onb-key]');
      const out = page.locator('.onb .onb-ok');
      // typing reaches the field (the tour keeps every other key from the page)
      await field.click();
      await typeText(page, 'bad-1');
      await expect(field).toHaveValue('bad-1');
      await page.locator('.onb [data-o=nova-save]').click();
      await expect(field).toHaveValue('');
      await expect(out).toHaveText('Google refused this key. It was not saved.');
      await expect(out).toHaveClass(/\bbad\b/);
      // the refused key is not kept: it would sit first in the failover order and stop the one-time card
      expect(await js(page, 'desktop.nova.novaKeys()')).toEqual([]);
      // Enter in the field saves too
      await field.click();
      await typeText(page, 'ok-1234');
      await page.keyboard.press('Enter');
      await expect(field).toHaveValue('');
      await expect(out).toHaveText('Key saved. Click Nova AI to try it.');
      await expect(step(page)).toHaveText('Nova AI');
      expect(await js<unknown[]>(page, 'desktop.nova.novaKeys()')).toHaveLength(1);
      await expect(page.locator('.onb [data-o=later]')).toBeHidden();
      expect(await js<boolean>(page, "/ok-1234|bad-1/.test(document.body.innerHTML+JSON.stringify(localStorage))")).toBe(false);
      await page.keyboard.press('Escape');
      await expect(tour(page)).toHaveCount(0);
      // the key is in Settings > Nova AI keys and usage's keys
      await js(page, 'closePrefs(true);novaKeysOpen();true');
      await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI keys and usage');
      await expect(page.locator('.prefs [data-nova-id]').filter({ hasText: '1234' })).toHaveCount(1);
      await expect(page.locator('.prefs [data-nova-id]')).toHaveCount(1);
      await js(page, 'closePrefs(true);true');
    } finally {
      await noKeys();
      await js(page, "store.set(NOVA_INTRO_KEY,null);true");
    }
    expect(app.consoleErrors).toEqual([]);
  });
  test('sandbox mode never starts it by itself', async ({ app }) => {
    const { page } = app;
    await expect(page.locator('#tb-cc')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    await expect(tour(page)).toHaveCount(0);
  });
});
