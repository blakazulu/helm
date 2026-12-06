import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Settings > Nova: Nova's switches, and the user's Google AI keys. In the app a key goes from its password
 * field to Rust (nova.rs) on Save, the field is emptied at once and the page only ever shows the key's label and
 * last four characters. Sandbox mode keeps the secrets in a file under the sandbox and tests them by prefix
 * ("ok-..." works, "quota-..." is out of today's free limit, anything else is refused), with no network.
 * The demo shows the switches and says the keys are kept in the Helm app.
 *
 * The app is shared by the tests of this file, so each app test starts by removing every key.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const rows = (page: Page) => page.locator('.prefs [data-nova-id]');
const msg = (page: Page) => page.locator('.prefs [data-out=novaMsg]');

async function openNova(page: Page) {
  await js(page, "closePrefs(true);openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs.on')).toBeVisible();
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova');
}

/** Removes every key through the bridge (no dialog), then opens Settings > Nova on an empty list. */
async function fresh(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
  await openNova(page);
  await expect(page.locator('.prefs .nova-none')).toBeVisible();
}

async function addKey(page: Page, label: string, key: string) {
  if (label) {
    await page.locator('.prefs [data-nova=label]').click();
    await typeText(page, label);
  }
  await page.locator('.prefs [data-nova=key]').click();
  await typeText(page, key);
  await page.locator('.prefs [data-act=nova-save]').click();
  // the field is emptied at once, whatever happens next
  await expect(page.locator('.prefs [data-nova=key]')).toHaveValue('');
}

const row = (page: Page, label: string) => rows(page).filter({ hasText: label });

test.describe('Settings > Nova', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('add, list and remove a key', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    // the section and its switches
    await expect(page.locator('.prefs [data-sw=nova]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs [data-sw=novaShow]')).toHaveAttribute('aria-checked', 'true');

    await addKey(page, 'Main', 'ok-1234');
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, 'Main')).toContainText('1234');
    expect(await js<boolean>(page, "document.body.innerHTML.includes('ok-1234')")).toBe(false);
    expect(await js<boolean>(page, "JSON.stringify(localStorage).includes('ok-1234')")).toBe(false);

    await row(page, 'Main').locator('[data-act=nova-test]').click();
    await expect(row(page, 'Main').locator('[data-nova-st]')).toHaveText('Works');

    // Remove asks first; Cancel keeps the key
    await row(page, 'Main').locator('[data-act=nova-rm]').click();
    await expect(page.locator('.dlg')).toBeVisible();
    await expect(page.locator('.dlg h3')).toHaveText('Remove this key?');
    await page.locator('.dlg button', { hasText: 'Cancel' }).click();
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova');
    await expect(rows(page)).toHaveCount(1);
    // ...Remove removes it, and Settings > Nova comes back with an empty list
    await row(page, 'Main').locator('[data-act=nova-rm]').click();
    await page.locator('.dlg button', { hasText: 'Remove' }).click();
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('.prefs .nova-none')).toBeVisible();
    expect(await js<unknown[]>(page, 'desktop.helm.novaKeys()')).toEqual([]);
    await js(page, 'closePrefs(true);true');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a pasted key is cleaned', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    await addKey(page, '', "  'ok-9999'\n");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('9999');
    // a blank label becomes "Key N"
    await expect(rows(page).first()).toContainText('Key 1');
    await rows(page).first().locator('[data-act=nova-test]').click();
    await expect(rows(page).first().locator('[data-nova-st]')).toHaveText('Works');
    await js(page, 'closePrefs(true);true');
  });

  test('empty key is refused', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    await addKey(page, 'Blank', '   ');
    await expect(msg(page)).toContainText('The key is empty');
    await expect(rows(page)).toHaveCount(0);
    // a key with a space inside: Rust refuses it
    await addKey(page, 'Spaced', 'ok-12 34');
    await expect(msg(page)).toContainText('does not look like a key');
    await expect(rows(page)).toHaveCount(0);
    expect(await js<unknown[]>(page, 'desktop.helm.novaKeys()')).toEqual([]);
    await js(page, 'closePrefs(true);true');
  });

  test('quota and invalid keys say so', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    await addKey(page, 'Spent', 'quota-1');
    await expect(row(page, 'Spent')).toHaveCount(1);
    await addKey(page, 'Bad', 'bad-1');
    await expect(row(page, 'Bad')).toHaveCount(1);
    await row(page, 'Spent').locator('[data-act=nova-test]').click();
    await expect(row(page, 'Spent').locator('[data-nova-st]')).toHaveText("Today's free limit is used up");
    await row(page, 'Bad').locator('[data-act=nova-test]').click();
    await expect(row(page, 'Bad').locator('[data-nova-st]')).toHaveText('Google refused this key');
    expect(await js<boolean>(page, "/quota-1|bad-1/.test(document.body.innerHTML)")).toBe(false);
    await js(page, 'closePrefs(true);true');
  });

  test('the switches are saved with the settings', async ({ app }) => {
    const { page } = app;
    await openNova(page);
    const sw = page.locator('.prefs [data-sw=novaShow]');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(await js(page, "store.get('canvas-terminal-settings').novaShow")).toBe(false);
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(await js(page, 'SET.novaShow')).toBe(true);
    await js(page, 'closePrefs(true);true');
  });
});

test.describe('Settings > Nova in the demo', { tag: ['@nova', '@demo'] }, () => {
  test('shows the switches and says the keys are kept in the Helm app', async ({ preview }) => {
    const { page } = preview;
    await openNova(page);
    await expect(page.locator('.prefs [data-sw=nova]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs [data-sw=novaShow]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs .pf-body')).toContainText('kept in the Helm app');
    await expect(page.locator('.prefs [data-nova=key]')).toHaveCount(0);
    await expect(page.locator('.prefs .pf-body')).toContainText('Google may use what you say and what Nova finds');
    await expect(page.locator('.prefs a.mini', { hasText: 'Open AI Studio' })).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
    // the left search finds the section
    await js(page, "closePrefs(true);PF.last='appearance';true");
    await page.locator('#set-btn').click();
    await expect(page.locator('.prefs .pf-head h2')).toHaveText('Appearance');
    await page.locator('.prefs [data-navq]').fill('gemini');
    await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.prefs')).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });
});
