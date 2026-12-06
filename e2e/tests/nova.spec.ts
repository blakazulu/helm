import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Settings > Nova (the studio, round 35 C: Nova's switch, voice and personality) and Settings > Google AI keys
 * (the user's keys). In the app a key goes from its password
 * field to Rust (nova.rs) on Save, the field is emptied at once and the page only ever shows the key's label and
 * last four characters. Sandbox mode keeps the secrets in a file under the sandbox and tests them by prefix
 * ("ok-..." works, "quota-..." is out of today's free limit, anything else is refused), with no network.
 * The demo shows the studio with the built-in voices and says the keys are kept in the Helm app. Sandbox mode
 * never reads Google's voice list: the app shows the built-in 30 too.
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

async function openKeys(page: Page) {
  await js(page, "closePrefs(true);openPrefs();pfShow('novakeys',false);true");
  await expect(page.locator('.prefs.on')).toBeVisible();
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Google AI keys');
}

/** Removes every key through the bridge (no dialog), then opens Settings > Google AI keys on an empty list. */
async function fresh(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
  await openKeys(page);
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
const voices = (page: Page) => page.locator('.prefs [data-nv-v]');
const voice = (page: Page, id: string) => page.locator(`.prefs [data-nv-v="${id}"]`);
const persona = (page: Page, id: string) => page.locator(`.prefs [data-nv-p="${id}"]`);
const humor = (page: Page, n: number) => page.locator(`.prefs [data-nv-h="${n}"]`);
const filter = (page: Page, g: string) => page.locator(`.prefs [data-nv-g="${g}"]`);

/** The studio: 30 voice rows, each with a name and a description, the five presets and the four humor levels. */
async function studioShows(page: Page) {
  await expect(voices(page)).toHaveCount(30);
  const descs = await page.locator('.prefs [data-nv-v] .pick small').allTextContents();
  expect(descs).toHaveLength(30);
  for (const d of descs) expect(d.trim().length).toBeGreaterThan(10);
  await expect(page.locator('.prefs [data-nv-p]')).toHaveCount(5);
  await expect(page.locator('.prefs [data-nv-p]')).toContainText(['Straight', 'Wisecracker', 'Butler AI', 'Coach', 'Your own']);
  await expect(page.locator('.prefs [data-nv-h]')).toHaveText(['None', 'A little', 'Plenty', 'Merciless']);
  // the sample line, and Hebrew reads right to left
  await expect(page.locator('.prefs [data-nv=bubble]')).toContainText('Good morning');
  await page.locator('.prefs [data-nv-l=he]').click();
  await expect(page.locator('.prefs [data-nv=bubble]')).toHaveAttribute('dir', 'rtl');
  await page.locator('.prefs [data-nv-l=en]').click();
  await expect(page.locator('.prefs [data-nv=bubble]')).toHaveAttribute('dir', 'ltr');
  // the Female filter shows only female voices; All shows them all again
  await filter(page, 'female').click();
  const n = await voices(page).count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(30);
  for (const t of await page.locator('.prefs [data-nv-v] .nv-tag').allTextContents()) expect(t.toLowerCase()).toBe('female');
  await filter(page, 'all').click();
  await expect(voices(page)).toHaveCount(30);
  // no voice yet: Play says so
  await voice(page, 'kore').locator('[data-act=nova-play]').click();
  await expect(page.locator('.prefs .toast')).toContainText("Nova's voice comes in the next update.");
}

test.describe('Settings > Nova', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('add, list and remove a key', async ({ app }) => {
    const { page } = app;
    await fresh(page);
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
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Google AI keys');
    await expect(rows(page)).toHaveCount(1);
    // ...Remove removes it, and Settings > Google AI keys comes back with an empty list
    await row(page, 'Main').locator('[data-act=nova-rm]').click();
    await page.locator('.dlg button', { hasText: 'Remove' }).click();
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Google AI keys');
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
    // Nova's on/off switch sits in the head; Show on the board below the studio
    await expect(page.locator('.prefs .pf-head [data-sw=nova]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs [data-sw=novaShow]')).toHaveAttribute('aria-checked', 'true');
    // the keys are not here: they have their own section
    await expect(page.locator('.prefs [data-nova=key]')).toHaveCount(0);
    const sw = page.locator('.prefs [data-sw=novaShow]');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(await js(page, "store.get('canvas-terminal-settings').novaShow")).toBe(false);
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(await js(page, 'SET.novaShow')).toBe(true);
    await js(page, 'closePrefs(true);true');
  });

  test('the studio shows every voice with its description, and the Female filter', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await openNova(page);
    await studioShows(page);
    // sandbox mode: the built-in list, straight from Rust
    expect(await js<number>(page, 'desktop.helm.novaVoices().then(l=>l.length)')).toBe(30);
    await js(page, 'closePrefs(true);true');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a voice, persona, humor and own words survive reopening Settings', async ({ app }) => {
    const { page } = app;
    await openNova(page);
    await voice(page, 'kore').locator('.pick').click();
    await expect(voice(page, 'kore')).toHaveClass(/\bsel\b/);
    await persona(page, 'butler').click();
    await expect(persona(page, 'butler')).toHaveAttribute('aria-pressed', 'true');
    await humor(page, 2).click();
    await expect(page.locator('.prefs [data-nv=who]')).toHaveText('Voice: Kore, Butler AI, humor: plenty');
    // "Your own" shows the text area; other presets hide it
    const area = page.locator('.prefs [data-nv-custom]');
    await expect(area).toBeHidden();
    await persona(page, 'custom').click();
    await expect(area).toBeVisible();
    await area.click();
    await typeText(page, 'Talk like a pirate.');
    await expect.poll(() => js<string>(page, 'desktop.helm.novaPrefsGet().then(p=>p.custom)')).toBe('Talk like a pirate.');
    expect(await js(page, 'desktop.helm.novaPrefsGet()')).toEqual({ voice: 'kore', persona: 'custom', humor: 2, custom: 'Talk like a pirate.' });

    // reopened, with the page's copy forgotten: everything comes back from Helm's settings file
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';true");
    await openNova(page);
    await expect(voice(page, 'kore')).toHaveClass(/\bsel\b/);
    await expect(persona(page, 'custom')).toHaveAttribute('aria-pressed', 'true');
    await expect(humor(page, 2)).toHaveAttribute('aria-pressed', 'true');
    await expect(area).toHaveValue('Talk like a pirate.');
    // back to the defaults for the other tests
    await js(page, "closePrefs(true);desktop.helm.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:''}).then(()=>{NOVA.prefs=null;NOVA.prefsState='';return true})");
    expect(app.consoleErrors).toEqual([]);
  });

  test('until the saved prefs are read, nothing is picked or saved; Try again reads them', async ({ app }) => {
    const { page } = app;
    const saved = { voice: 'kore', persona: 'coach', humor: 3, custom: 'Mine.' };
    await js(page, `desktop.helm.novaPrefsSet(${JSON.stringify(saved)}).then(()=>true)`);
    // the read fails: the studio says so, shows nothing as picked and takes no picks
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';window.__npg=desktop.helm.novaPrefsGet;desktop.helm.novaPrefsGet=()=>Promise.reject(new Error('EIO: test'));true");
    await openNova(page);
    await expect(page.locator('.prefs [data-nv=err]')).toBeVisible();
    await expect(page.locator('.prefs [data-nv=cols]')).toHaveClass(/\bwait\b/);
    await expect(page.locator('.prefs [data-nv-custom]')).toBeDisabled();
    await expect(page.locator('.prefs .nv-v.sel')).toHaveCount(0);
    // a click that still reaches the studio (the keyboard) changes nothing
    await voice(page, 'zephyr').locator('.pick').dispatchEvent('click');
    await persona(page, 'wise').dispatchEvent('click');
    await humor(page, 0).dispatchEvent('click');
    await expect(page.locator('.prefs .nv-v.sel')).toHaveCount(0);
    await js(page, 'desktop.helm.novaPrefsGet=window.__npg;true');
    expect(await js(page, 'desktop.helm.novaPrefsGet()')).toEqual(saved);
    // Try again reads them, and the studio shows them
    await page.locator('.prefs [data-act=nova-reread]').click();
    await expect(page.locator('.prefs [data-nv=err]')).toBeHidden();
    await expect(voice(page, 'kore')).toHaveClass(/\bsel\b/);
    await expect(persona(page, 'coach')).toHaveAttribute('aria-pressed', 'true');
    await expect(humor(page, 3)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.prefs [data-nv-custom]')).toHaveValue('Mine.');
    await js(page, "closePrefs(true);desktop.helm.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:''}).then(()=>{NOVA.prefs=null;NOVA.prefsState='';return true})");
  });
});

test.describe('Settings > Nova in the demo', { tag: ['@nova', '@demo'] }, () => {
  test('the studio shows with the built-in voices, and a pick is kept', async ({ preview }) => {
    const { page } = preview;
    await openNova(page);
    await expect(page.locator('.prefs [data-sw=nova]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs [data-sw=novaShow]')).toHaveAttribute('aria-checked', 'true');
    await studioShows(page);
    await voice(page, 'zephyr').locator('.pick').click();
    await persona(page, 'wise').click();
    expect(await js(page, "store.get('canvas-terminal-nova-prefs')")).toMatchObject({ voice: 'zephyr', persona: 'wise' });
    await js(page, "closePrefs(true);store.set('canvas-terminal-nova-prefs',null);NOVA.prefs=null;true");
    expect(preview.consoleErrors).toEqual([]);
  });

  test('says the keys are kept in the Helm app', async ({ preview }) => {
    const { page } = preview;
    await openKeys(page);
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
