import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Settings > Nova AI (round 44 A: one page; Nova AI's switch, the strip, voice and personality side by side, and the folded
 * groups Listening, On the board and Tell me when it is done) and Settings > Nova AI keys and usage (round 69 E: the Google AI keys,
 * Web answers and Today's Gemini use as plain titled cards). Picks go into a draft until Apply
 * (nova-settings.spec.ts covers the draft, the bar, the close question and Play). In the app a key goes from its password
 * field to Rust (nova.rs) on Save, the field is emptied at once and the page only ever shows the key's label and
 * last four characters. Sandbox mode keeps the secrets in a file under the sandbox and tests them by prefix
 * ("ok-..." works, "quota-..." is out of today's free limit, anything else is refused), with no network.
 * The demo shows the studio with the built-in voices and says the keys are kept in the Nova app. Sandbox mode
 * never reads Google's voice list: the app shows the built-in 30 too.
 *
 * Save tests the key at once (Settings and the tour's card, one rule): a key Google refuses is removed again, any
 * other outcome keeps it. A key Credential Manager cannot read (here: a key file that is not valid) is "unreadable",
 * not "missing".
 *
 * The app is shared by the tests of this file, so each app test starts by removing every key.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const rows = (page: Page) => page.locator('.prefs [data-nova-id]');
// Nova AI API's own add row and message (with no key the strip on Nova AI has a second one)
const keysFold = (page: Page) => page.locator('.prefs [data-nv=api]');
const msg = (page: Page) => keysFold(page).locator('[data-out=novaMsg]');
const apply = (page: Page) => page.locator('.prefs [data-act=nova-apply]');

async function openNova(page: Page) {
  await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs.on')).toBeVisible();
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI');
}

/** Opens a lower group of the Nova AI page (listen, board, tell). */
const fold = (page: Page, id: string) => js(page, `novaFoldGo(${JSON.stringify(id)});true`);

/** Settings > Nova AI keys and usage at its Google AI keys, as every way to the keys opens it (novaKeysOpen). */
async function openKeys(page: Page) {
  await js(page, "closePrefs(true);NOVA.edit={};novaKeysOpen();true");
  await expect(page.locator('.prefs.on')).toBeVisible();
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI keys and usage');
  await expect(keysFold(page)).toHaveCount(1);
}

/** Removes every key through the bridge (no dialog), then opens Settings > Nova AI keys and usage's keys on an empty list. */
async function fresh(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
  await openKeys(page);
  await expect(page.locator('.prefs .nova-none')).toBeVisible();
}

async function addKey(page: Page, label: string, key: string) {
  const add = keysFold(page).locator('[data-nova-add]');
  if (label) {
    await add.locator('[data-nova=label]').click();
    await typeText(page, label);
  }
  await add.locator('[data-nova=key]').click();
  await typeText(page, key);
  await add.locator('[data-act=nova-save]').click();
  // the field is emptied at once, whatever happens next
  await expect(add.locator('[data-nova=key]')).toHaveValue('');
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
  // the try-out phrase: English or Hebrew (right to left)
  await expect(page.locator('.prefs [data-nv-l=en]')).toHaveText('"Good morning"');
  await expect(page.locator('.prefs [data-nv-l=he]')).toHaveAttribute('dir', 'rtl');
  await page.locator('.prefs [data-nv-l=he]').click();
  await expect(page.locator('.prefs [data-nv-l=he]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.prefs [data-nv-l=en]').click();
  await expect(page.locator('.prefs [data-nv-l=en]')).toHaveAttribute('aria-pressed', 'true');
  // the Female filter shows only female voices; All shows them all again
  await filter(page, 'female').click();
  const n = await voices(page).count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(30);
  for (const t of await page.locator('.prefs [data-nv-v] .nv-tag').allTextContents()) expect(t.toLowerCase()).toBe('female');
  await filter(page, 'all').click();
  await expect(voices(page)).toHaveCount(30);
  // round 44 A: the wake switch and the device pickers in Listening, Show and Captions in On the board
  const listen = page.locator('.prefs [data-nv-fold=listen]');
  await expect(listen.locator('[data-nv-dev=mic]')).toHaveCount(1);
  await expect(listen.locator('[data-nv-dev=speaker]')).toHaveCount(1);
  await expect(listen.locator('[data-sw=novaWake]')).toHaveCount(1);
  const board = page.locator('.prefs [data-nv-fold=board]');
  await expect(board.locator('.pf-row .lb')).toContainText(['Show Nova AI on the board', 'Show what you and Nova AI say']);
  await expect(board.locator('[data-sw=novaCaps]')).toHaveAttribute('aria-checked', 'true');
  // the four lower groups (Memory, part 7695), one line each (the keys, Web answers and today's use are in Nova AI API, round 69 E)
  await expect(page.locator('.prefs .nv-low [data-nv-fh] .ft')).toHaveText(['Listening', 'On the board', 'Tell me when it is done', 'Memory']);
  await expect(page.locator('.prefs [data-nv-dev=mic] option').first()).toHaveText('Default');
  // the voice no longer "comes in the next update"
  expect(await js<boolean>(page, "document.body.innerText.includes('next update')")).toBe(false);
}

test.describe('Settings > Nova AI', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  // the Show switch turned off and on shows Nova AI on the board: hide it again for what runs later
  test.afterEach(async ({ app }) => novaDown(app.page));

  test('add, list and remove a key', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    await addKey(page, 'Main', 'ok-1234');
    await expect(msg(page)).toHaveText('Saved Main. It works.');
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, 'Main')).toContainText('1234');
    expect(await js<boolean>(page, "document.body.innerHTML.includes('ok-1234')")).toBe(false);
    expect(await js<boolean>(page, "JSON.stringify(localStorage).includes('ok-1234')")).toBe(false);

    await row(page, 'Main').locator('[data-act=nova-test]').click();
    await expect(row(page, 'Main').locator('[data-nova-st]')).toHaveText('Works');

    // Remove asks first, in the key's own row (round 44 A); Cancel keeps the key
    await row(page, 'Main').locator('[data-act=nova-rm]').click();
    await expect(row(page, 'Main')).toHaveClass(/\bconfirm\b/);
    await expect(row(page, 'Main')).toContainText('Remove "Main"?');
    await expect(page.locator('.dlg')).toHaveCount(0);
    await row(page, 'Main').locator('[data-act=nova-rm-no]').click();
    await expect(row(page, 'Main')).not.toHaveClass(/\bconfirm\b/);
    await expect(rows(page)).toHaveCount(1);
    // ...Remove removes it at once (no Apply), and the list is empty
    await row(page, 'Main').locator('[data-act=nova-rm]').click();
    await row(page, 'Main').locator('[data-act=nova-rm-yes]').click();
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova AI keys and usage');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('.prefs .nova-none')).toBeVisible();
    expect(await js<unknown[]>(page, 'desktop.nova.novaKeys()')).toEqual([]);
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
    expect(await js<unknown[]>(page, 'desktop.nova.novaKeys()')).toEqual([]);
    await js(page, 'closePrefs(true);true');
  });

  test('quota and invalid keys say so; a refused key is not kept', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    // out of today's limit: the key may be fine, so it stays
    await addKey(page, 'Spent', 'quota-1');
    await expect(msg(page)).toHaveText("Saved Spent. Today's free limit is used up.");
    await expect(row(page, 'Spent')).toHaveCount(1);
    // refused by Google: removed again, so it never sits first in the failover order
    await addKey(page, 'Bad', 'bad-1');
    await expect(msg(page)).toHaveText('Google refused this key. It was not saved.');
    await expect(row(page, 'Bad')).toHaveCount(0);
    expect(await js<{ label: string }[]>(page, 'desktop.nova.novaKeys()')).toEqual([expect.objectContaining({ label: 'Spent' })]);
    await row(page, 'Spent').locator('[data-act=nova-test]').click();
    await expect(row(page, 'Spent').locator('[data-nova-st]')).toHaveText("Today's free limit is used up");
    // a stored key Google refuses later says so on Test
    await js(page, "desktop.nova.novaKeyAdd('Bad','bad-1').then(()=>true)");
    await openKeys(page);
    await row(page, 'Bad').locator('[data-act=nova-test]').click();
    await expect(row(page, 'Bad').locator('[data-nova-st]')).toHaveText('Google refused this key');
    expect(await js<boolean>(page, "/quota-1|bad-1/.test(document.body.innerHTML)")).toBe(false);
    await js(page, 'closePrefs(true);true');
  });

  test('a key Credential Manager cannot read shows as unreadable, not missing, and Test says so', async ({ app, sandbox }) => {
    const { page } = app;
    await fresh(page);
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-4321').then(()=>true)");
    // sandbox mode keeps the secrets in this file; a file that is not valid fails every read, as a failing store does
    const file = path.join(sandbox, '.nova-e2e', 'nova-keys.json');
    const kept = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, '{not json');
    try {
      expect(await js(page, 'desktop.nova.novaKeys()')).toEqual([
        expect.objectContaining({ label: 'Main', missing: false, unreadable: true, last4: '' }),
      ]);
      await openKeys(page);
      await expect(row(page, 'Main').locator('[data-nova-unread]')).toHaveText('unreadable');
      await expect(row(page, 'Main')).toContainText('Cannot read this key from Windows Credential Manager right now.');
      await expect(row(page, 'Main').locator('.nova-miss', { hasText: 'missing' })).toHaveCount(0);
      await row(page, 'Main').locator('[data-act=nova-test]').click();
      await expect(row(page, 'Main').locator('[data-nova-st]')).toHaveText('Cannot read this key from Windows Credential Manager right now.');
    } finally {
      fs.writeFileSync(file, kept);
    }
    await openKeys(page);
    await expect(row(page, 'Main')).toContainText('4321');
    await js(page, 'closePrefs(true);true');
    expect(app.consoleErrors).toEqual([]);
  });

  test('the switches are saved with the settings', async ({ app }) => {
    const { page } = app;
    await openNova(page);
    // Nova AI's on/off switch sits in the head; Show on the board in its group
    await expect(page.locator('.prefs .pf-head [data-sw=nova]')).toHaveAttribute('aria-checked', 'true');
    await fold(page, 'board');
    const sw = page.locator('.prefs [data-sw=novaShow]');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    // the switch changes the draft; Apply saves it with the settings
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(await js(page, 'SET.novaShow')).toBe(true);
    await apply(page).click();
    await expect.poll(() => js(page, "store.get('canvas-terminal-settings').novaShow")).toBe(false);
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await apply(page).click();
    await expect.poll(() => js(page, 'SET.novaShow')).toBe(true);
    await js(page, 'closePrefs(true);true');
  });

  test('the studio shows every voice with its description, and the Female filter', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await openNova(page);
    await studioShows(page);
    // sandbox mode: the built-in list, straight from Rust
    expect(await js<number>(page, 'desktop.nova.novaVoices().then(l=>l.length)')).toBe(30);
    await js(page, 'closePrefs(true);true');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a voice, persona, humor and own words survive reopening Settings', async ({ app }) => {
    const { page } = app;
    await openNova(page);
    await expect(page.locator('.prefs [data-nv=cols]')).not.toHaveClass(/\bwait\b/);
    await voice(page, 'kore').locator('.pick').click();
    await expect(voice(page, 'kore')).toHaveClass(/\bpick\b/);
    await persona(page, 'butler').click();
    await expect(persona(page, 'butler')).toHaveAttribute('aria-pressed', 'true');
    await humor(page, 2).click();
    await expect(page.locator('.prefs [data-nv=who]')).toHaveText('Kore, Butler AI, humor plenty (not applied yet)');
    // "Your own" shows the text area; other presets hide it
    const area = page.locator('.prefs [data-nv-custom]');
    await expect(area).toBeHidden();
    await persona(page, 'custom').click();
    await expect(area).toBeVisible();
    await area.click();
    await typeText(page, 'Talk like a pirate.');
    // nothing is saved before Apply
    expect(await js(page, 'desktop.nova.novaPrefsGet().then(p=>p.voice)')).not.toBe('kore');
    await apply(page).click();
    await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet()')).toEqual({ voice: 'kore', persona: 'custom', humor: 2, custom: 'Talk like a pirate.', mic: null, speaker: null });

    // reopened, with the page's copy forgotten: everything comes back from Nova's settings file
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';true");
    await openNova(page);
    await expect(voice(page, 'kore')).toHaveClass(/\buse\b/);
    await expect(persona(page, 'custom')).toHaveAttribute('aria-pressed', 'true');
    await expect(humor(page, 2)).toHaveAttribute('aria-pressed', 'true');
    await expect(area).toHaveValue('Talk like a pirate.');
    // back to the defaults for the other tests
    await js(page, "closePrefs(true);desktop.nova.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:''}).then(()=>{NOVA.prefs=null;NOVA.prefsState='';return true})");
    expect(app.consoleErrors).toEqual([]);
  });

  test('until the saved prefs are read, nothing is picked or saved; Try again reads them', async ({ app }) => {
    const { page } = app;
    const saved = { voice: 'kore', persona: 'coach', humor: 3, custom: 'Mine.', mic: null, speaker: null };
    await js(page, `desktop.nova.novaPrefsSet(${JSON.stringify(saved)}).then(()=>true)`);
    // the read fails: the studio says so, shows nothing as picked and takes no picks
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';window.__npg=desktop.nova.novaPrefsGet;desktop.nova.novaPrefsGet=()=>Promise.reject(new Error('EIO: test'));true");
    await openNova(page);
    await expect(page.locator('.prefs [data-nv=err]')).toBeVisible();
    await expect(page.locator('.prefs [data-nv=cols]')).toHaveClass(/\bwait\b/);
    await expect(page.locator('.prefs [data-nv-custom]')).toBeDisabled();
    await expect(page.locator('.prefs .nv-v.use, .prefs .nv-v.pick')).toHaveCount(0);
    // a click that still reaches the studio (the keyboard) changes nothing, not even the draft
    await voice(page, 'zephyr').locator('.pick').dispatchEvent('click');
    await persona(page, 'wise').dispatchEvent('click');
    await humor(page, 0).dispatchEvent('click');
    await expect(page.locator('.prefs .nv-v.use, .prefs .nv-v.pick')).toHaveCount(0);
    expect(await js(page, 'novaChanged()')).toEqual([]);
    await js(page, 'desktop.nova.novaPrefsGet=window.__npg;true');
    expect(await js(page, 'desktop.nova.novaPrefsGet()')).toEqual(saved);
    // Try again reads them, and the studio shows them
    await page.locator('.prefs [data-act=nova-reread]').click();
    await expect(page.locator('.prefs [data-nv=err]')).toBeHidden();
    await expect(voice(page, 'kore')).toHaveClass(/\buse\b/);
    await expect(persona(page, 'coach')).toHaveAttribute('aria-pressed', 'true');
    await expect(humor(page, 3)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.prefs [data-nv-custom]')).toHaveValue('Mine.');
    await js(page, "closePrefs(true);desktop.nova.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:''}).then(()=>{NOVA.prefs=null;NOVA.prefsState='';return true})");
  });

  test('the microphone and speaker pickers list the devices, Default first, and keep the pick once applied', async ({ app }) => {
    const { page } = app;
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';true");
    await openNova(page);
    await fold(page, 'listen');
    const mic = page.locator('.prefs [data-nv-dev=mic]');
    const spk = page.locator('.prefs [data-nv-dev=speaker]');
    // sandbox mode: one made-up device each
    await expect(mic.locator('option')).toHaveText(['Default', 'Sandbox Microphone']);
    await expect(spk.locator('option')).toHaveText(['Default', 'Sandbox Speakers']);
    await expect(mic).toBeEnabled();
    await expect(mic).toHaveValue('');
    // a pick goes into the draft; Apply saves both
    await mic.selectOption('Sandbox Microphone');
    await spk.selectOption('Sandbox Speakers');
    expect(await js(page, 'novaChanged()')).toEqual(['mic', 'speaker']);
    expect(await js(page, 'desktop.nova.novaPrefsGet().then(p=>p.mic)')).toBeNull();
    await apply(page).click();
    await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>[p.mic,p.speaker])')).toEqual(['Sandbox Microphone', 'Sandbox Speakers']);
    // a pick elsewhere in the studio keeps the devices
    await humor(page, 0).click();
    await apply(page).click();
    await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>[p.humor,p.mic,p.speaker])')).toEqual([0, 'Sandbox Microphone', 'Sandbox Speakers']);
    // reopened from Nova's settings file: still picked
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';true");
    await openNova(page);
    await fold(page, 'listen');
    await expect(mic).toHaveValue('Sandbox Microphone');
    // Default is saved as null
    await mic.selectOption('');
    await apply(page).click();
    await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>p.mic)')).toBeNull();
    // a picked device that is not connected now still shows, as such
    await js(page, "desktop.nova.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:'',mic:'Gone Mic',speaker:null}).then(()=>{closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';return true})");
    await openNova(page);
    await fold(page, 'listen');
    await expect(mic).toHaveValue('Gone Mic');
    await expect(mic.locator('option:checked')).toHaveText('Gone Mic (not connected)');
    // the log never gets a device name
    await js(page, "closePrefs(true);desktop.nova.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:''}).then(()=>{NOVA.prefs=null;NOVA.prefsState='';return true})");
    expect(await js<boolean>(page, "/Sandbox Microphone|Sandbox Speakers|Gone Mic/.test(log.text())")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Play and Hear it ask Rust for the draft sample; what Rust refuses says so', async ({ app }) => {
    const { page } = app;
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';NOVA.lang='en';true");
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>true)");
    // the shim records each call (kind, voice, lang, the prefs it plays) and holds it a moment, so loading can be seen
    await js(
      page,
      "window.__ns=desktop.nova.novaSample;window.__samples=[];desktop.nova.novaSample=(k,v,l,p,on)=>{__samples.push([k,v,l,p&&p.persona]);return new Promise(r=>setTimeout(r,600)).then(()=>__ns(k,v,l,p,on))};true",
    );
    try {
      await openNova(page);
      await expect(page.locator('.prefs [data-nv=cols]')).not.toHaveClass(/\bwait\b/);
      const row = voice(page, 'kore');
      const play = row.locator('[data-act=nova-play]');
      await expect(play).toBeEnabled();
      // a persona picked and not applied: the sample plays it
      await persona(page, 'coach').click();
      await play.click();
      await expect(row).toHaveAttribute('data-ps', 'loading');
      await expect(row).not.toHaveAttribute('data-ps', /./, { timeout: 10_000 });
      expect(await js(page, '__samples')).toEqual([['hear', 'kore', 'en', 'coach']]);
      // Hear it: the draft's voice, in the language of the try-out chip
      const saved = await js<string>(page, 'novaDraft().voice');
      await page.locator('.prefs [data-nv-l=he]').click();
      const hear = page.locator('.prefs [data-act=nova-hear]');
      await hear.click();
      await expect(hear).toHaveAttribute('data-ps', /loading|playing/);
      await expect(hear).not.toHaveAttribute('data-ps', /./, { timeout: 10_000 });
      expect((await js<unknown[]>(page, '__samples'))[1]).toEqual(['hear', saved, 'he', 'coach']);
      // what Rust answers back, as a toast
      for (const [err, said] of [
        // only another sample that would not stop (a talk waits for a sample: Rust holds it)
        ['EBUSY', 'Another sample is still playing.'],
        ['silent', 'Google sent no sound. Try again.'],
        ['limit', "Today's free voice limit is used up."],
        ['refused', 'Google refused your key. Check it in Settings > Nova AI keys and usage.'],
        ['lost', 'Could not play the sample. Try again.'],
      ]) {
        await js(page, `desktop.nova.novaSample=()=>Promise.reject(new Error(${JSON.stringify(err)}));true`);
        await play.click();
        await expect(page.locator('.prefs .toast')).toHaveText(said);
        await expect(row).not.toHaveAttribute('data-ps', /./);
      }
      // no key after all: Settings > Nova AI keys and usage opens at its keys
      await js(page, "desktop.nova.novaSample=()=>Promise.reject(new Error('ENOKEY'));true");
      await play.click();
      await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI keys and usage');
      await expect(keysFold(page).locator('[data-out=novaKeys]')).toHaveCount(1);
    } finally {
      await js(page, "desktop.nova.novaSample=window.__ns;delete window.__ns;NOVA.lang='en';closePrefs(true);true");
      await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('without a key the picks still work, and Play and Hear it are off with a hint', async ({ app }) => {
    const { page } = app;
    await fresh(page);
    // the strip and the studio are on Settings > Nova AI (the keys are in Nova AI API, round 69 E)
    await js(page, "pfShow('nova',false);true");
    await expect(page.locator('.prefs [data-nv-st=need]')).toBeVisible();
    const play = voice(page, 'kore').locator('[data-act=nova-play]');
    await expect(play).toBeDisabled();
    await expect(play).toHaveAttribute('data-tip', 'Samples need a Google AI key');
    await expect(page.locator('.prefs [data-act=nova-hear]')).toBeDisabled();
    await voice(page, 'kore').locator('.pick').click();
    expect(await js(page, 'novaChanged()')).toEqual(['voice']);
    await page.locator('.prefs [data-act=nova-discard]').click();
    expect(await js(page, 'novaChanged()')).toEqual([]);
    await js(page, 'closePrefs(true);true');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Settings > Nova AI in the demo', { tag: ['@nova', '@demo'] }, () => {
  test('the studio shows with the built-in voices, and an applied pick is kept', async ({ preview }) => {
    const { page } = preview;
    await openNova(page);
    await expect(page.locator('.prefs [data-sw=nova]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs [data-sw=novaShow]')).toHaveAttribute('aria-checked', 'true');
    await studioShows(page);
    await voice(page, 'zephyr').locator('.pick').click();
    await persona(page, 'wise').click();
    // a pick waits for Apply: marked, in the bar, not saved
    await expect(voice(page, 'zephyr').locator('[data-nv-mk]')).toHaveText('Not applied yet');
    await expect(page.locator('.prefs .nv-ab')).toHaveClass(/\bon\b/);
    expect(await js(page, "store.get('canvas-terminal-nova-prefs')")).toBeNull();
    await apply(page).click();
    await expect.poll(() => js(page, "store.get('canvas-terminal-nova-prefs')")).toMatchObject({ voice: 'zephyr', persona: 'wise' });
    await expect(voice(page, 'zephyr').locator('[data-nv-mk]')).toHaveText('In use');
    await js(page, "closePrefs(true);store.set('canvas-terminal-nova-prefs',null);NOVA.prefs=null;true");
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Play shows loading, then playing, and says once that the demo plays nothing', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'NOVA.demoHeard=false;NOVA.kept=new Set();true');
    await openNova(page);
    const row = voice(page, 'kore');
    await row.locator('[data-act=nova-play]').click();
    await expect(page.locator('.prefs .toast')).toHaveText('Hear the voices in the Nova app. This demo plays nothing.');
    await expect(row).toHaveAttribute('data-ps', 'playing', { timeout: 5_000 });
    // a second press stops it
    await row.locator('[data-act=nova-play]').click();
    await expect(row).not.toHaveAttribute('data-ps', /./);
    // no devices in the demo: Default only
    await fold(page, 'listen');
    await expect(page.locator('.prefs [data-nv-dev=mic] option')).toHaveText(['Default']);
    await expect(page.locator('.prefs [data-nv-dev=speaker] option')).toHaveText(['Default']);
    await js(page, 'closePrefs(true);true');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the keys card says where keys are kept, and the search finds them under Nova AI API', async ({ preview }) => {
    const { page } = preview;
    await openKeys(page);
    await expect(keysFold(page)).toContainText('Kept in the Nova app, in Windows Credential Manager');
    await expect(keysFold(page)).toContainText('Google may use what you say and what Nova AI finds');
    await expect(keysFold(page).locator('a.mini', { hasText: 'Open AI Studio' })).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
    // the left search finds the sections: Gemini is Nova AI (her talk), a key is Nova AI API
    for (const [q, sec, open] of [['gemini', 'Nova AI', 'Nova AI'], ['google ai key', 'Nova AI keys and usage', 'Google AI keys']]) {
      await js(page, "closePrefs(true);PF.last='appearance';true");
      await page.locator('#set-btn').click();
      await expect(page.locator('.prefs .pf-head h2')).toHaveText('Appearance');
      await page.locator('.prefs [data-navq]').fill(q);
      await page.locator('.prefs .pf-body').getByRole('button', { name: 'Open ' + open, exact: true }).click();
      await expect(page.locator('.prefs .pf-head h2')).toHaveText(sec);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('.prefs')).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/*
 * Nova AI on the board (round 34 C, drawn as round 42 A's swarm): #nova over the board. Under automation it starts hidden (as the tour
 * does) until something shows it, so every test here shows it first. NOVA.x / NOVA.y are its center in the board's
 * visible area, NOVA.size its size (420 to 1280, never so big that the ball, novaBall, would not fit the board; the box
 * may hang over the board's edge, the ball never: novaKeep), NOVA.frames counts drawn frames.
 */
type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const boardBodies: [string, Body][] = [];
type NovaState = { x: number; y: number; size: number; frames: number; shown: boolean };
const nova = (page: Page) => js<NovaState>(page, '({x:NOVA.x,y:NOVA.y,size:NOVA.size,frames:NOVA.frames,shown:!!NOVA.el&&!NOVA.el.hidden})');
const frames = (page: Page) => js<number>(page, 'NOVA.frames');
/** The middle of Nova AI (the round part that takes the mouse), in page coordinates. */
const middle = (page: Page) =>
  js<{ x: number; y: number }>(page, '(()=>{const r=NOVA.hit.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()');
/** The board's size and the sizes Nova AI may take on it. */
const fits = (page: Page) =>
  js<{ W: number; H: number; lo: number; hi: number }>(page, '(()=>{const W=board.clientWidth,H=board.clientHeight;return{W,H,...novaSizes(W,H)}})()');
/** Where the ball is: its middle and visible radius in the board (novaBall), and the margin it keeps (novaEdge). */
const ball = (page: Page) =>
  js<{ x: number; y: number; r: number; e: number; W: number; H: number }>(
    page,
    '({x:NOVA.x,y:NOVA.y,r:novaBall(NOVA.size),e:novaEdge(),W:board.clientWidth,H:board.clientHeight})',
  );
/** The ball is inside the board with its margin (half a pixel for rounding). */
const ballInside = async (page: Page) => {
  const b = await ball(page);
  return b.x - b.r >= b.e - 0.5 && b.y - b.r >= b.e - 0.5 && b.x + b.r <= b.W - b.e + 0.5 && b.y + b.r <= b.H - b.e + 0.5;
};

/** The world is up, nothing over the board, Nova AI shown and resting, no stray spy. */
async function novaUp(page: Page) {
  // the app's Nova AI starts after startReal (novaInit): a show before that is undone by its automation gate
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  // the bar never floats (the user, 2026-12-14): a hidden Nova AI rests in the hub (nova-hub.spec.ts)
  await js(page, "closePrefs(true);closeMenu(true);if(window.__ot){novaOnTalk=window.__ot;delete window.__ot;}if(NOVA.demo)novaDemo();SET.nova=true;novaShow(true);novaSetState('resting');true");
  await expect(page.locator('#nova')).toBeVisible();
  // a show the user asks for flies out of NOVA AI (round 43 A): wait for it to land
  await expect.poll(() => js<boolean>(page, '!NOVA.fly'), { timeout: 5_000 }).toBe(true);
}
/** Puts Nova AI at a size and a center (board coordinates), as kept. */
const putNova = (page: Page, x: number, y: number, size: number) => js(page, `NOVA.want=${size};NOVA.x=${x};NOVA.y=${y};novaClampAll();NOVA.ease=NOVA.size;true`);
/** A live terminal (the shared app may have none left). */
async function aTerm(page: Page) {
  await js(page, "if(!tiles.some(t=>t.kind==='term'&&t.state!=='dead'&&!t.mz))newTerm();true");
  await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&t.state!=='dead'&&!t.mz&&!!t.term)"), { timeout: 30_000 }).toBe(true);
}
/** Back to the start state for later specs in the same worker: Nova AI hidden under automation, nothing kept in
 *  canvas-terminal-nova (a kept record lifts that gate, also across reloads), SET.nova and SET.novaShow on. */
async function novaDown(page: Page) {
  if (page.isClosed()) return;
  await expect.poll(() => js<boolean>(page, 'typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  // a voice session still running ends first (its ended event flips NOVA.live)
  await js(page, 'if(window.__ne){novaEvent=window.__ne;delete window.__ne;}if(NOVA.live)novaStop();true');
  await expect.poll(() => js<boolean>(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
  await js(
    page,
    "if(window.__ot){novaOnTalk=window.__ot;delete window.__ot;}if(NOVA.demo)novaDemo();novaLevel(0);novaSetState('resting');" +
      "if(SET.nova===false||SET.novaShow===false){SET.nova=true;SET.novaShow=true;store.set('canvas-terminal-settings',SET);pfSync();}" +
      "NOVA.sig=(SET.nova!==false)+'|'+(SET.novaShow!==false);NOVA.auto=true;novaApply();" +
      'clearTimeout(NOVA.placeT);NOVA.placeT=0;store.set(NOVA_KEY,null);true',
  );
  await expect(page.locator('#nova')).toBeHidden();
}
const away = (page: Page) => js(page, "document.hasFocus=()=>false;dispatchEvent(new Event('blur'));true");
const back = (page: Page) => js(page, "delete document.hasFocus;dispatchEvent(new Event('focus'));true");

boardBodies.push(['shows and hides with Ctrl+Shift+Y (also from a terminal), with the Settings switch, and after a reload', async (page, errors) => {
  await novaUp(page);
  expect(await js(page, 'SET.novaShow')).toBe(true);
  await aTerm(page);
  await js(page, "tiles.find(t=>t.kind==='term'&&t.state!=='dead'&&!t.mz).term.focus()");
  await page.keyboard.press('Control+Shift+KeyY');
  await expect(page.locator('#nova')).toBeHidden();
  expect(await js(page, 'SET.novaShow')).toBe(false);
  expect(await js(page, "store.get('canvas-terminal-settings').novaShow")).toBe(false);
  await expect.poll(() => js(page, 'store.get(NOVA_KEY)?.shown')).toBe(false);
  // the keys stayed with the terminal
  expect(await js(page, "!!document.activeElement.closest('.xterm')")).toBe(true);
  // kept after a reload
  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#nova')).toBeHidden();
  await js(page, 'document.activeElement?.blur?.()');
  await page.keyboard.press('Control+Shift+KeyY');
  await expect(page.locator('#nova')).toBeVisible();
  expect(await js(page, 'SET.novaShow')).toBe(true);
  await expect.poll(() => js(page, 'store.get(NOVA_KEY)?.shown')).toBe(true);
  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#nova')).toBeVisible();
  // Nova AI turned off in Settings hides it, and the key only says so
  await js(page, 'SET.nova=false;applySettings(true);true');
  await expect(page.locator('#nova')).toBeHidden();
  await page.keyboard.press('Control+Shift+KeyY');
  await expect(page.locator('#nova')).toBeHidden();
  await js(page, 'SET.nova=true;applySettings(true);true');
  await expect(page.locator('#nova')).toBeVisible();
  expect(errors).toEqual([]);
}]);

boardBodies.push(['the wheel over it resizes it within 420 and 1280 (or what the board allows), and a terminal under it keeps its scroll', async (page, errors) => {
  await novaUp(page);
  const f = await fits(page);
  await putNova(page, f.W / 2, f.H / 2, f.lo);
  // a terminal right under Nova AI's middle, scrolled up into its history
  await aTerm(page);
  await js(
    page,
    "(()=>{const t=window.__nt=tiles.find(t=>t.kind==='term'&&t.state!=='dead'&&!t.mz);t.x=Math.round(board.scrollLeft+board.clientWidth/2-t.el.offsetWidth/2-(t.off||0));t.y=Math.round(board.scrollTop+board.clientHeight/2-t.el.offsetHeight/2);place(t);t.term.write('\\r\\n'.repeat(300));return true})()",
  );
  await expect.poll(() => js<number>(page, '__nt.term.buffer.active.baseY')).toBeGreaterThan(100);
  await js(page, '__nt.term.scrollToLine(40)');
  await expect.poll(() => js<number>(page, '__nt.term.buffer.active.viewportY')).toBe(40);
  const m = await middle(page);
  expect(await js(page, `(()=>{const r=__nt.el.getBoundingClientRect();return r.left<${m.x}&&r.right>${m.x}&&r.top<${m.y}&&r.bottom>${m.y}})()`)).toBe(true);
  expect(await js(page, `NOVA.hit===document.elementFromPoint(${m.x},${m.y})`)).toBe(true);
  await page.mouse.move(m.x, m.y);
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -100);
  await expect.poll(() => js<number>(page, 'NOVA.size')).toBe(f.hi);
  // no size readout while it resizes (the user, 2026-12-07)
  await expect(page.locator('#nova .nova-hint')).toHaveCount(0);
  expect(await js<boolean>(page, "/\\d+ px/.test(document.getElementById('nova').textContent)")).toBe(false);
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 100);
  await expect.poll(() => js<number>(page, 'NOVA.size')).toBe(f.lo);
  expect(await js<number>(page, '__nt.term.buffer.active.viewportY')).toBe(40);
  // the size is kept
  await expect.poll(() => js(page, 'store.get(NOVA_KEY)?.size')).toBe(f.lo);
  expect(errors).toEqual([]);
}]);

boardBodies.push(['the ball goes into every corner, NOVA_EDGE px in; the box hangs over the edge, clipped by the surface', async (page, errors) => {
  await novaUp(page);
  const f = await fits(page);
  for (const size of [f.lo, Math.min(700, f.hi)]) {
    for (const [cx, cy] of [[1, 0], [0, 0], [0, 1], [1, 1]]) {
      // asked for a place far outside: kept with the ball inside, at the corner's margin
      await putNova(page, cx ? 99999 : -99999, cy ? 99999 : -99999, size);
      // the box takes its new size in the next drawn frame: the hit area is read once it has it
      await expect.poll(() => js<number>(page, 'NOVA.cur')).toBe(size);
      const b = await ball(page);
      expect(await ballInside(page), `${size} px at ${cx},${cy}`).toBe(true);
      expect(Math.abs((cx ? b.W - b.x : b.x) - (b.r + b.e)), `${size} px at ${cx},${cy}`).toBeLessThan(1);
      expect(Math.abs((cy ? b.H - b.y : b.y) - (b.r + b.e)), `${size} px at ${cx},${cy}`).toBeLessThan(1);
      // the box itself is over the edge (the ball is about 61% of it), and only its round middle takes the mouse
      expect(b.x - size / 2 < 0 || b.x + size / 2 > b.W).toBe(true);
      const hit = await js<boolean>(page, "(()=>{const h=NOVA.hit.getBoundingClientRect(),s=board.getBoundingClientRect();return h.left>=s.left&&h.top>=s.top&&h.right<=s.right+0.5&&h.bottom<=s.bottom+0.5})()");
      expect(hit).toBe(true);
    }
  }
  // the surface clips what hangs over: nothing of Nova AI paints over the sidebar or the top bar
  expect(await js<string>(page, 'getComputedStyle(surface).overflow')).toMatch(/clip|hidden/);
  expect(await js<boolean>(page, 'NOVA.el.parentNode===surface')).toBe(true);
  // a drag into the top right corner stops there
  await putNova(page, f.W / 2, f.H / 2, f.lo);
  const m = await middle(page);
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.mouse.move(m.x + f.W, m.y - f.H, { steps: 8 });
  await page.mouse.up();
  const b = await ball(page);
  expect(await ballInside(page)).toBe(true);
  expect(b.W - b.x - (b.r + b.e)).toBeLessThan(1);
  expect(b.y - (b.r + b.e)).toBeLessThan(1);
  // and the place is kept as it was dropped
  await expect.poll(() => js(page, 'store.get(NOVA_KEY)?.x')).toBe(Math.round(b.x));
  expect(errors).toEqual([]);
}]);

boardBodies.push(['at a size near the board\'s height it still moves sideways, and a saved place outside is pulled in on load', async (page, errors) => {
  await novaUp(page);
  const f = await fits(page);
  // the largest size the board allows: the ball fits the board's smaller side
  await putNova(page, f.W / 2, f.H / 2, f.hi);
  expect(await js<number>(page, 'NOVA.size')).toBe(f.hi);
  expect(await ballInside(page)).toBe(true);
  // the ball is far smaller than its box, so on a board wider than tall it still goes from side to side
  if (f.W > f.H) {
    await putNova(page, -99999, f.H / 2, f.hi);
    const left = (await ball(page)).x;
    await putNova(page, 99999, f.H / 2, f.hi);
    const right = (await ball(page)).x;
    expect(right - left).toBeGreaterThan(Math.min(200, f.W - f.H));
    expect(await ballInside(page)).toBe(true);
  }
  // a size near the board's height (the old limit was the box: here it can sit at the side)
  const near = Math.min(f.hi, Math.round(f.H * 0.95));
  await putNova(page, 99999, f.H / 2, near);
  const b = await ball(page);
  expect(b.x).toBeGreaterThan(f.W - near / 2);
  // a saved place outside the board (a bigger screen before) comes back with the ball inside
  await js(page, `store.set(NOVA_KEY,{x:${f.W + 500},y:-300,size:${f.lo},shown:true});NOVA.x=${f.W + 500};NOVA.y=-300;NOVA.want=${f.lo};novaClampAll(true);true`);
  expect(await ballInside(page)).toBe(true);
  expect(errors).toEqual([]);
}]);

boardBodies.push(['the captions stay inside the board: above Nova AI at the bottom edge, shifted in at a side', async (page, errors) => {
  await novaUp(page);
  const f = await fits(page);
  await js(page, "novaCaption('Hey Nova, good morning.','You');novaCaption('Good morning. Ready when you are.','Nova AI');true");
  const cap = () =>
    js<{ top: number; bottom: number; left: number; right: number; ballTop: number; ballBottom: number; e: number }>(
      page,
      "(()=>{const c=NOVA.cap.getBoundingClientRect(),s=board.getBoundingClientRect(),r=novaBall(NOVA.size);return{top:c.top-s.top,bottom:c.bottom-s.top,left:c.left-s.left,right:c.right-s.left,ballTop:NOVA.y-r,ballBottom:NOVA.y+r,e:novaEdge()}})()",
    );
  try {
    // in the middle: under the ball, as always
    await putNova(page, f.W / 2, f.H / 2, f.lo);
    let c = await cap();
    expect(c.top).toBeGreaterThan(c.ballBottom - 2);
    // at the bottom edge: above the ball, inside the board
    await putNova(page, f.W / 2, 99999, f.lo);
    c = await cap();
    expect(c.bottom).toBeLessThanOrEqual(f.H - c.e + 0.5);
    expect(c.top).toBeGreaterThanOrEqual(c.e - 0.5);
    expect(c.bottom).toBeLessThanOrEqual(c.ballTop + 2);
    // in the bottom left and right corners: shifted in from the side too
    for (const x of [-99999, 99999]) {
      await putNova(page, x, 99999, f.lo);
      c = await cap();
      expect(c.left).toBeGreaterThanOrEqual(c.e - 0.5);
      expect(c.right).toBeLessThanOrEqual(f.W - c.e + 0.5);
      expect(c.bottom).toBeLessThanOrEqual(f.H - c.e + 0.5);
    }
    // a drag moves them with Nova AI (no motion of their own: they are placed at once)
    await putNova(page, f.W / 2, f.H / 2, f.lo);
    expect(await js<string>(page, 'getComputedStyle(NOVA.cap).transitionProperty')).not.toMatch(/top|left|all/);
  } finally {
    await js(page, "novaCaption('');true");
  }
  expect(errors).toEqual([]);
}]);

boardBodies.push(['a drag moves it and the place is kept', async (page, errors) => {
  await novaUp(page);
  const f = await fits(page);
  await putNova(page, f.W / 2 - 100, f.H / 2 - 60, f.lo);
  const a = await nova(page);
  const m = await middle(page);
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.mouse.move(m.x + 100, m.y + 60, { steps: 5 });
  await page.mouse.move(m.x + 200, m.y + 120, { steps: 5 });
  await page.mouse.up();
  const b = await nova(page);
  expect(Math.round(b.x - a.x)).toBe(200);
  expect(Math.round(b.y - a.y)).toBe(120);
  // where it is drawn follows
  const m2 = await middle(page);
  expect(Math.round(m2.x - m.x)).toBe(200);
  expect(Math.round(m2.y - m.y)).toBe(120);
  await expect.poll(() => js(page, 'store.get(NOVA_KEY)?.x')).toBe(Math.round(b.x));
  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#nova')).toBeVisible();
  const c = await nova(page);
  expect([Math.round(c.x), Math.round(c.y), c.size]).toEqual([Math.round(b.x), Math.round(b.y), b.size]);
  expect(errors).toEqual([]);
}]);

boardBodies.push(['a click without a drag talks, a drag does not', async (page, errors) => {
  await novaUp(page);
  const f = await fits(page);
  await putNova(page, f.W / 2, f.H / 2, f.lo);
  await js(page, 'window.__talk=0;window.__ot=novaOnTalk;novaOnTalk=()=>{window.__talk++}');
  try {
    const m = await middle(page);
    await page.mouse.click(m.x, m.y);
    await expect.poll(() => js<number>(page, '__talk')).toBe(1);
    // a press that moves 3 px is still a click
    await page.mouse.move(m.x, m.y);
    await page.mouse.down();
    await page.mouse.move(m.x + 3, m.y);
    await page.mouse.up();
    await expect.poll(() => js<number>(page, '__talk')).toBe(2);
    // a drag is not
    await page.mouse.move(m.x, m.y);
    await page.mouse.down();
    await page.mouse.move(m.x + 60, m.y + 30, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    expect(await js<number>(page, '__talk')).toBe(2);
  } finally {
    await js(page, 'novaOnTalk=window.__ot;delete window.__ot;true');
  }
  expect(errors).toEqual([]);
}]);

boardBodies.push(['draws only when seen: not while hidden, not while Nova is not visible, not while it rests unfocused', async (page, errors) => {
  await novaUp(page);
  // no timed morph in the middle of the counts below
  await js(page, 'NOVA.geo.mt=NOVA_MORPH;true');
  const f0 = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(f0 + 5);
  // at rest: about 30 frames a second, never 60
  await expect.poll(() => js<boolean>(page, 'novaResting()')).toBe(true);
  const r0 = await frames(page);
  await page.waitForTimeout(1000);
  expect(await frames(page)).toBeLessThan(r0 + 42);
  // a running morph is never rest (it draws at the live rate); rest again once it ends
  await js(page, "NOVA.morph('working');true");
  expect(await js(page, 'novaResting()')).toBe(false);
  await expect.poll(() => js<boolean>(page, 'novaResting()'), { timeout: 5000 }).toBe(true);
  // hidden: once the flight has landed she rests in the hub (the bar never floats, the user, 2026-12-14) and draws there
  // at the rest rate only (Nova AI off draws nothing: below)
  await js(page, 'novaShow(false)');
  await expect.poll(() => js<boolean>(page, '!NOVA.fly&&!document.querySelector(".nova-fly")'), { timeout: 5_000 }).toBe(true);
  expect(await js<string>(page, 'novaHubState()')).toBe('hub');
  const f1 = await frames(page);
  await page.waitForTimeout(1000);
  expect(await frames(page)).toBeLessThan(f1 + 42);
  await js(page, 'novaShow(true)');
  await expect.poll(() => frames(page)).toBeGreaterThan(f1 + 2);
  await expect.poll(() => js<boolean>(page, '!NOVA.fly'), { timeout: 5_000 }).toBe(true);
  // Nova AI turned off in the middle of a hide: the flight lands at once (the button it flies into goes), no loop
  if (!(await js<boolean>(page, 'RM.matches'))) {
    await js(page, 'novaShow(false)');
    expect(await js<boolean>(page, '!!NOVA.fly')).toBe(true);
    try {
      await js(page, 'SET.nova=false;applySettings(true);true');
      expect(await js<boolean>(page, '!NOVA.fly&&!document.querySelector(".nova-fly")')).toBe(true);
      const f3 = await frames(page);
      await page.waitForTimeout(300);
      expect(await frames(page)).toBe(f3);
    } finally {
      await js(page, 'SET.nova=true;applySettings(true);novaShow(true);true');
    }
    await expect.poll(() => js<boolean>(page, '!NOVA.fly'), { timeout: 5_000 }).toBe(true);
  }
  // Nova not visible (minimized)
  await js(page, "Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));true");
  try {
    const f2 = await frames(page);
    await page.waitForTimeout(500);
    expect(await frames(page)).toBe(f2);
  } finally {
    await js(page, "delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));true");
  }
  const f3 = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(f3 + 2);
  // unfocused while resting: no frames; a state other than resting still draws
  await away(page);
  try {
    // no frame runs
    const f4 = await frames(page);
    await page.waitForTimeout(500);
    expect(await frames(page)).toBe(f4);
    expect(await js<number>(page, 'NOVA.geo.mt')).toBe(1.75);
    await js(page, "novaSetState('thinking')");
    await expect.poll(() => frames(page)).toBeGreaterThan(f4 + 5);
    await js(page, "novaSetState('resting')");
  } finally {
    await back(page);
  }
  expect(errors).toEqual([]);
}]);

/** The caption lines under Nova AI (round 37 A): your words, Nova AI's answer, a notice; shown ones lack .off. */
const capLine = (page: Page, cls: 'you' | 'say' | 'ntc') => page.locator(`#nova .nova-cap.on .nova-${cls}:not(.off)`);
/** A line's text without its label. */
const capText = (page: Page, cls: 'you' | 'say' | 'ntc') => js<string>(page, `document.querySelector('#nova .nova-${cls}').lastChild?.textContent??''`);

boardBodies.push(['captions are plain text in two lines and a notice line, never HTML', async (page, errors) => {
  await novaUp(page);
  await js(
    page,
    "window.__xss=0;novaCaption('<img src=x onerror=\"window.__xss=1\"> Hello & bye','Nova AI');novaCaption('Hi <i>there</i>','You');novaCaption('<b>Heads up</b>');true",
  );
  await expect(capLine(page, 'say').locator('b')).toHaveText('Nova AI');
  await expect(capLine(page, 'you').locator('b')).toHaveText('You');
  expect(await capText(page, 'say')).toBe('<img src=x onerror="window.__xss=1"> Hello & bye');
  expect(await capText(page, 'you')).toBe('Hi <i>there</i>');
  // a notice: the orange line, no label
  await expect(capLine(page, 'ntc')).toHaveText('<b>Heads up</b>');
  await expect(capLine(page, 'ntc').locator('b')).toHaveCount(0);
  expect(await js<number>(page, "document.querySelectorAll('#nova .nova-cap img,#nova .nova-cap i').length")).toBe(0);
  await page.waitForTimeout(100);
  expect(await js(page, 'window.__xss')).toBe(0);
  // each line is dir=auto, the label aside: a Hebrew line reads right to left
  await js(page, "novaCaption('בוקר טוב','You');true");
  expect(await capLine(page, 'you').evaluate((e) => getComputedStyle(e).direction)).toBe('rtl');
  await js(page, "novaCaption('Good morning','You');true");
  expect(await capLine(page, 'you').evaluate((e) => getComputedStyle(e).direction)).toBe('ltr');
  // an empty text hides its line; an empty text with no speaker hides them all
  await js(page, "novaCaption('','Nova AI');true");
  await expect(capLine(page, 'say')).toHaveCount(0);
  await expect(capLine(page, 'you')).toHaveCount(1);
  await js(page, "novaCaption('');true");
  await expect(page.locator('#nova .nova-cap.on')).toHaveCount(0);
  // NOVA AI is off outside a talk
  await expect(page.locator('#nova-ai.on')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

boardBodies.push(['captions fade a while after the last one, unless a session is live', async (page, errors) => {
  await novaUp(page);
  // the demo's own Claude window asks by itself, and Claude needs you speaks by default: its line would keep the captions up
  await js(page, "window.__ask=SET.novaTellAsk;SET.novaTellAsk='off';true");
  try {
  await js(page, "novaCaption('Short','Nova AI');true");
  await expect(capLine(page, 'say')).toHaveCount(1);
  expect(await js<number>(page, 'NOVA_CAP_MS')).toBe(6000);
  await expect(page.locator('#nova .nova-cap.on')).toHaveCount(0, { timeout: 10_000 });
  // live: no fade is even scheduled until it ends; then they fade
  await js(page, "NOVA.live=true;novaCaption('Stays','Nova AI');true");
  try {
    expect(await js<number>(page, 'NOVA.capT')).toBe(0);
    await expect(capLine(page, 'say')).toHaveCount(1);
  } finally {
    await js(page, 'NOVA.live=false;novaCapFade();true');
  }
  expect(await js<number>(page, 'NOVA.capT')).not.toBe(0);
  await expect(page.locator('#nova .nova-cap.on')).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await js(page, 'SET.novaTellAsk=window.__ask;delete window.__ask;true');
  }
  expect(errors).toEqual([]);
}]);

boardBodies.push(['"Show what you and Nova AI say" off hides your words and Nova AI\'s answer at once, notices still show', async (page, errors) => {
  await novaUp(page);
  try {
    await js(page, "NOVA.live=true;novaCaption('Hey Nova','You');novaCaption('Hello','Nova AI');novaCaption('Heads up');true");
    await expect(capLine(page, 'you')).toBeVisible();
    await expect(capLine(page, 'say')).toBeVisible();
    // the switch in Settings > Nova AI (in the On the board group), mid-talk: it applies with Apply
    await js(page, "NOVA.edit={};PF.last='nova';openPrefs();novaFoldGo('board');true");
    const sw = page.locator('.prefs [data-sw=novaCaps]');
    const apply = page.locator('.prefs [data-act=nova-apply]');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await apply.click();
    expect(await js(page, "store.get('canvas-terminal-settings').novaCaps")).toBe(false);
    await expect(capLine(page, 'you')).toBeHidden();
    await expect(capLine(page, 'say')).toBeHidden();
    await expect(capLine(page, 'ntc')).toBeVisible();
    // new words while it is off never show
    await js(page, "novaCaption('More words','You');true");
    await expect(capLine(page, 'you')).toBeHidden();
    // on again: the lines show at once
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await apply.click();
    await expect(capLine(page, 'you')).toBeVisible();
  } finally {
    await js(page, "novaDiscard();closePrefs(true);SET.novaCaps=true;applySettings(true);NOVA.live=false;novaCaption('');true");
  }
  expect(errors).toEqual([]);
}]);

boardBodies.push(['NOVA AI sits in the middle of the top bar (the demo: the top middle of the page), red only while the mic is on, and never turns the swarm red', async (page, errors, w) => {
  await novaUp(page);
  const btn = page.locator('#nova-ai');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('NOVA AI');
  // the old chip is gone, and the button is not inside Nova AI
  await expect(page.locator('.nova-mic')).toHaveCount(0);
  await expect(page.locator('#nova #nova-ai')).toHaveCount(0);
  // a real button: the talk key, its tooltip and key tip, pressed state
  await expect(btn).toHaveAttribute('data-key', 'nova.talk');
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  expect(await btn.evaluate((e) => getComputedStyle(e).pointerEvents)).not.toBe('none');
  expect(await js<string>(page, "NOVA.btn.dataset.tip||NOVA.btn.dataset.tl||''")).toMatch(/Talk to Nova AI/);
  // its tooltip names the talk key (the app: the top bar's tip reads data-kbd; the demo: data-tip, the sentence with its keys)
  const tipKeys = () => js<string>(page, "NOVA.btn.dataset.kbd||NOVA.btn.dataset.tip");
  expect(await tipKeys()).toContain('Ctrl+Shift+Q');
  // ...the keys now: a changed Talk to Nova AI shortcut shows its new keys there
  await js(page, "hkSet('nova.talk','Ctrl+Shift+KeyJ');true");
  try {
    expect(await tipKeys()).toContain('Ctrl+Shift+J');
    expect(await tipKeys()).not.toContain('Ctrl+Shift+Q');
  } finally {
    await js(page, "hkSet('nova.talk',null);true");
  }
  expect(await tipKeys()).toContain('Ctrl+Shift+Q');
  const red = () => js<boolean>(page, "getComputedStyle(NOVA.btn).boxShadow.includes('rgba(255, 59, 48')");
  try {
    // the microphone open to Google: red, pressed; the swarm keeps its colors
    await js(page, "NOVA.__f=getComputedStyle(NOVA.el).filter;novaMic(true);true");
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(red).toBe(true);
    expect(await js(page, 'getComputedStyle(NOVA.el).filter===NOVA.__f&&!NOVA.el.classList.contains("on")')).toBe(true);
    const g = await js<{ cx: number; cy: number; vw: number; inBar: boolean }>(
      page,
      "(()=>{const r=NOVA.btn.getBoundingClientRect();return{cx:r.left+r.width/2,cy:r.top+r.height/2,vw:innerWidth,inBar:NOVA.btn.parentNode.id==='topbar'}})()",
    );
    if (w === 'app') {
      expect(g.inBar).toBe(true);
      await expect
        .poll(() => js<number>(page, "(()=>{const r=NOVA.btn.getBoundingClientRect(),b=document.getElementById('topbar').getBoundingClientRect();return Math.abs((r.top+r.bottom)/2-(b.top+b.bottom)/2)})()"))
        .toBeLessThan(1.5);
      /* where it is: its middle, the free gap between the bar's buttons before it and after it (8 px kept on each
         side), whether it is short, and whether it is clear of every other part of the bar */
      type Spot = { cx: number; lo: number; hi: number; w: number; short: boolean; clear: boolean };
      const spot = () =>
        js<Spot>(
          page,
          "(()=>{const bar=document.getElementById('topbar'),m=NOVA.btn.getBoundingClientRect();let lo=0,hi=innerWidth,before=true;" +
            "for(const c of bar.children){if(c===NOVA.btn){before=false;continue;}const r=c.getBoundingClientRect();if(!r.width)continue;if(before)lo=Math.max(lo,r.right);else hi=Math.min(hi,r.left);}" +
            "const clear=[...bar.children].filter(c=>c!==NOVA.btn).every(c=>{const r=c.getBoundingClientRect();return !r.width||r.right<=m.left||r.left>=m.right});" +
            "return{cx:m.left+m.width/2,lo:lo+8,hi:hi-8,w:m.width,short:NOVA.btn.classList.contains('short'),clear}})()",
        );
      /* the full label's width, measured once */
      const full = await js<number>(page, "(()=>{const s=NOVA.btn.classList.contains('short');NOVA.btn.classList.remove('short');const w=NOVA.btn.getBoundingClientRect().width;if(s)NOVA.btn.classList.add('short');return w})()");
      // as the window is: centered over the whole window when it fits there, else in the middle of the free gap
      let s = await spot();
      expect(s.clear).toBe(true);
      expect(s.short).toBe(false);
      if (g.vw / 2 - full / 2 >= s.lo && g.vw / 2 + full / 2 <= s.hi) expect(Math.abs(s.cx - g.vw / 2)).toBeLessThan(1.5);
      else expect(Math.abs(s.cx - (s.lo + s.hi) / 2)).toBeLessThan(1.5);
      // (the browser's button sits just before the window buttons: its room is counted with theirs)
      const ctl = (px: string) =>
        js(page, `(()=>{const c=document.querySelector('#topbar .tb-ctl'),web=c.getBoundingClientRect().left-document.getElementById('tb-web').getBoundingClientRect().left;c.style.width=${px};if(c.style.width)c.style.width=(parseFloat(c.style.width)-web)+'px';novaBtnFit();return true})()`);
      try {
        // the window buttons take more room: room for the label only off the middle, so it moves into the gap
        await ctl(`(innerWidth-${JSON.stringify(Math.ceil(s.lo + full + 40))})+'px'`);
        s = await spot();
        expect(s.short).toBe(false);
        expect(s.clear).toBe(true);
        expect(s.cx - s.w / 2).toBeGreaterThanOrEqual(s.lo - 0.5);
        expect(s.cx + s.w / 2).toBeLessThanOrEqual(s.hi + 0.5);
        // less room still: the label goes, the dot stays, in the gap and clear of both sides
        await ctl(`(innerWidth-${JSON.stringify(Math.ceil(s.lo + 40))})+'px'`);
        s = await spot();
        expect(s.short).toBe(true);
        await expect(btn).toBeVisible();
        expect(await js<string>(page, "getComputedStyle(NOVA.btn.querySelector('span')).display")).toBe('none');
        expect(await js<string>(page, "getComputedStyle(NOVA.btn.querySelector('i')).display")).not.toBe('none');
        expect(s.clear).toBe(true);
        expect(Math.abs(s.cx - (s.lo + s.hi) / 2)).toBeLessThan(1.5);
      } finally {
        await ctl("''");
      }
      expect(await js<boolean>(page, "NOVA.btn.classList.contains('short')")).toBe(false);
      // the pills growing (a count, ADMIN) refit it by themselves (their size is watched)
      await js(page, "(()=>{const p=document.getElementById('ck-pills');p.style.minWidth=(p.offsetWidth+200)+'px';return true})()");
      try {
        await expect.poll(async () => (await spot()).clear).toBe(true);
      } finally {
        await js(page, "document.getElementById('ck-pills').style.minWidth='';true");
      }
    } else {
      // the demo: centered over the whole page, at its top
      expect(Math.abs(g.cx - g.vw / 2)).toBeLessThan(1.5);
      expect(g.inBar).toBe(false);
      expect(g.cy).toBeLessThan(40);
    }
  } finally {
    await js(page, 'novaMic(false);true');
  }
  await expect(page.locator('#nova-ai.on')).toHaveCount(0);
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  // Nova AI turned off: no button; on again: back
  await js(page, 'SET.nova=false;applySettings(true);true');
  try {
    await expect(btn).toBeHidden();
  } finally {
    await js(page, 'SET.nova=true;applySettings(true);true');
  }
  await expect(btn).toBeVisible();
  expect(errors).toEqual([]);
}]);

boardBodies.push(['the states blend into each other', async (page, errors) => {
  await novaUp(page);
  await expect.poll(() => js<number>(page, 'NOVA.w.resting')).toBeGreaterThan(0.98);
  await js(page, "novaSetState('speaking');novaLevel(0.8)");
  await page.waitForTimeout(600);
  await expect.poll(() => js<number>(page, 'NOVA.w.speaking'), { timeout: 2000 }).toBeGreaterThan(0.9);
  expect(await js<number>(page, 'NOVA.w.resting')).toBeLessThan(0.1);
  // the color follows: speaking is gold (round 42 A)
  await expect.poll(() => js<number[]>(page, 'NOVA.col.map(Math.round)'), { timeout: 3000 }).toEqual([255, 190, 26]);
  // an unknown state changes nothing
  await js(page, "novaSetState('dancing')");
  expect(await js(page, 'NOVA.state')).toBe('speaking');
  await js(page, "novaLevel(0);novaSetState('resting')");
  await expect.poll(() => js<number>(page, 'NOVA.w.resting'), { timeout: 3000 }).toBeGreaterThan(0.9);
  expect(errors).toEqual([]);
}]);

boardBodies.push(['each state has its own shape (round 82 B), a change flows from where the dots are, no timed morph', async (page, errors) => {
  await novaUp(page);
  // the random shapes and their timer are gone (the user, 2026-12-20)
  expect(await js<boolean>(page, "typeof NOVA_SHAPES==='undefined'&&typeof NOVA_SHAPE_NAMES==='undefined'")).toBe(true);
  expect(await js<string[]>(page, 'NOVA_STAR')).toEqual(['resting', 'listening', 'thinking', 'working', 'speaking', 'error']);
  // the shape follows the state
  await js(page, "novaSetState('thinking');true");
  await expect.poll(() => js(page, 'NOVA.geo.name')).toBe('thinking');
  await expect.poll(() => js<number>(page, 'NOVA.geo.mt'), { timeout: 5000 }).toBe(1.75);
  // mid-morph: a new state starts from where the dots are, and no dot jumps (a frame moves a dot less than 6% of the box)
  await js(page, "novaSetState('listening');true");
  await expect.poll(() => js<number>(page, 'NOVA.geo.mt')).toBeGreaterThan(0.3);
  const jump = await js<number>(page, `(async()=>{const G=NOVA.geo,at=()=>[G.base[6],G.base[7]];let p=at(),m=0;
    novaSetState('speaking');
    for(let f=0;f<60;f++){await new Promise(r=>setTimeout(r,20));const q=at();m=Math.max(m,Math.hypot(q[0]-p[0],q[1]-p[1]));p=q;}
    return m})()`);
  expect(jump).toBeLessThan(0.06 / 0.31);
  expect(await js(page, 'NOVA.geo.name')).toBe('speaking');
  // no timed morph: twelve seconds of the swarm's clock later the shape is the same
  await js(page, "novaSetState('resting');true");
  await expect.poll(() => js<number>(page, 'NOVA.geo.mt'), { timeout: 5000 }).toBe(1.75);
  await js(page, 'NOVA.geo.t+=12;true');
  const n = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(n + 3);
  expect(await js(page, 'NOVA.geo.name')).toBe('resting');
  // the hook: an unknown shape or the one drawn is refused
  expect(await js(page, "NOVA.morph('teapot')")).toBe(false);
  expect(await js(page, "NOVA.morph('resting')")).toBe(false);
  // only the dots under the share are worked out (the hub draws 1,200)
  expect(await js<number>(page, `(()=>{const G=NOVA.geo;let n=0;for(let i=0;i<NOVA_N;i++)if(G.R[i]<NOVA_HUB_N/NOVA_N)n++;return Math.abs(n-1200)})()`)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
}]);

boardBodies.push(['a talk starts with the flare, and the red error state gives way to a new talk', async (page, errors) => {
  await novaUp(page);
  // a talk flares (the demo's talk at once; the app's once its key is read, so novaWake itself): the wake shape, the rays, drawn at the live rate, gone within 3 s
  await js(page, 'if(IN_TAURI)novaWake();else novaOnTalk();true');
  expect(await js<number>(page, 'NOVA.wake')).toBeGreaterThan(0.9);
  expect(await js<boolean>(page, 'novaResting()')).toBe(false);
  await expect.poll(() => js(page, 'NOVA.geo.name')).toBe('wake');
  await expect.poll(() => js<number>(page, 'NOVA.rays')).toBe(8);
  await expect.poll(() => js<number>(page, 'NOVA.wake'), { timeout: 4000 }).toBe(0);
  await js(page, 'if(NOVA.demo)novaDemo();true');
  // error: red, and a new talk ends it at once
  await js(page, "novaSetState('error');true");
  await expect.poll(() => js<number>(page, 'NOVA.w.error'), { timeout: 3000 }).toBeGreaterThan(0.99);
  await expect.poll(() => js<number>(page, 'Math.max(...NOVA.col.map((v,i)=>Math.abs(v-[255,69,58][i])))'), { timeout: 3000 }).toBeLessThan(2);
  await expect.poll(() => js(page, 'NOVA.geo.name')).toBe('error');
  await js(page, 'novaWake();true');
  expect(await js(page, 'NOVA.state')).toBe('resting');
  // with no talk it holds NOVA_ERR_HOLD s, then rests
  await js(page, "novaSetState('error');NOVA.errAt-=NOVA_ERR_HOLD+1;true");
  await expect.poll(() => js(page, 'NOVA.state')).toBe('resting');
  expect(errors).toEqual([]);
}]);

test.describe('Nova AI on the board (app)', { tag: ['@nova', '@app'] }, () => {
  test.afterEach(async ({ app }) => novaDown(app.page));
  for (const [name, body] of boardBodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
  test("a click opens Settings > Nova AI keys and usage's keys without a key, and starts no session", async ({ app }) => {
    const { page } = app;
    await novaUp(page);
    await noKeys(page);
    const f = await fits(page);
    await putNova(page, f.W / 2, f.H / 2, f.lo);
    const m = await middle(page);
    await page.mouse.click(m.x, m.y);
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova AI keys and usage');
    await expect(keysFold(page).locator('[data-out=novaKeys]')).toHaveCount(1);
    expect(await js(page, 'NOVA.live')).toBe(false);
    await js(page, 'closePrefs(true);true');
    expect(app.consoleErrors).toEqual([]);
  });
});

/** Removes every key through the bridge. */
const noKeys = (page: Page) => js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');

/*
 * Nova AI talks (phase 2, round 37 A): a click on Nova AI starts a Rust voice session; its events (state, level, heard, said,
 * notice, ended) drive the sphere, the NOVA AI button and the caption lines. Sandbox mode runs a scripted session with no
 * microphone, speaker or network: listening, Heard "Good morning", speaking, Said "Good morning. Ready when you are.",
 * listening, then the quiet end 2 s later. A key secret starting "quota-" is out of quota on every rung (the notices walk
 * the ladder, the session ends "limit"), "bad-" is refused (the next key is used). The spy records every event but levels.
 */
test.describe('Nova AI talks (app)', { tag: ['@nova', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, "for(const t of tiles)if(t.__fakeMic){delete t.mic;delete t.__fakeMic;}true");
    await novaDown(app.page);
    await noKeys(app.page);
  });

  /** Nova AI shown in the middle of the board with these keys ([label, secret]), and the event spy on. */
  async function talkReady(page: Page, keys: [string, string][]) {
    await novaUp(page);
    await noKeys(page);
    for (const [label, key] of keys) await js(page, `desktop.nova.novaKeyAdd(${JSON.stringify(label)},${JSON.stringify(key)}).then(()=>true)`);
    const f = await fits(page);
    await putNova(page, f.W / 2, f.H / 2, f.lo);
    await js(page, "window.__ev=[];if(!window.__ne){window.__ne=novaEvent;novaEvent=(id,m)=>{if(m&&m.t!=='level')__ev.push(m);return __ne(id,m)};}true");
  }
  const click = async (page: Page) => {
    const m = await middle(page);
    await page.mouse.click(m.x, m.y);
  };
  const events = (page: Page) =>
    js<{ t: string; s?: string; text?: string; done?: boolean; kind?: string; reason?: string; on?: boolean }[]>(page, '__ev');
  const ended = (page: Page) => js<string | null>(page, "(__ev.find(e=>e.t==='ended')||{}).reason??null");
  /** A toggle within NOVA_TAP_MS of a start is ignored (a double click): wait until that is past. */
  const pastTap = (page: Page) => expect.poll(() => js<boolean>(page, 'performance.now()-(NOVA.tapAt??-1e9)>NOVA_TAP_MS'), { timeout: 5_000 }).toBe(true);

  test('a second toggle within 600 ms of the start is ignored (a double click never ends the talk it started)', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await js(page, "window.__stops=0;window.__nst2=desktop.nova.novaStop;desktop.nova.novaStop=()=>{__stops++;return __nst2()};true");
    try {
      // a double click on NOVA AI: one talk, still live
      await page.locator('#nova-ai').dblclick();
      await expect.poll(() => js(page, 'NOVA.live'), { timeout: 15_000 }).toBe(true);
      await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
      expect(await js(page, '__stops')).toBe(0);
      expect(await ended(page)).toBe(null);
      await expect(page.locator('#nova-ai.on')).toBeVisible();
      expect(await js<boolean>(page, "log.text().includes('second toggle ignored')")).toBe(true);
      // after it a click ends the talk, as always
      await pastTap(page);
      await page.locator('#nova-ai').click();
      await expect.poll(() => ended(page), { timeout: 5_000 }).toBe('stopped');
      expect(await js(page, '__stops')).toBe(1);
      await expect(page.locator('#nova-ai.on')).toHaveCount(0);
      // each toggle logs where it came from (button, key, nova, wake)
      expect(await js<boolean>(page, "log.text().includes('talk toggle')")).toBe(true);
    } finally {
      await js(page, 'desktop.nova.novaStop=window.__nst2;delete window.__nst2;true');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('a stop asked for while the talk starts never leaves NOVA AI red', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    // nova_start answers slowly: the stop lands while it starts
    await js(page, "window.__ns2=desktop.nova.novaStart;desktop.nova.novaStart=(...a)=>new Promise(r=>setTimeout(r,400)).then(()=>__ns2(...a));true");
    try {
      await click(page);
      // the stop lands while nova_start runs (NOVA.live is set just before it): a stop while the keys are still read
      // starts no session at all, so no ended would come
      await expect.poll(() => js(page, 'NOVA.starting&&NOVA.live'), { timeout: 5_000 }).toBe(true);
      await js(page, 'novaStop();true');
      await expect.poll(() => ended(page), { timeout: 10_000 }).toBe('stopped');
      expect(await js(page, 'NOVA.live')).toBe(false);
      await expect(page.locator('#nova-ai.on')).toHaveCount(0);
      // and Rust has nothing running
      expect(await js(page, 'desktop.nova.novaStop()')).toBe(false);
    } finally {
      await js(page, 'desktop.nova.novaStart=window.__ns2;delete window.__ns2;true');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('Play during a talk plays: the talk waits for the sample and goes on (never "busy")', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await click(page);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    // Rust holds the talk while the sample plays (sandbox mode: no sound, a short hold) and answers Ok
    expect(await js(page, "desktop.nova.novaSample('voice','kore','en').then(()=>'ok',e=>String(e?.message??e))")).toBe('ok');
    expect(await js(page, "desktop.nova.novaSample('hear','kore','en').then(()=>'ok',e=>String(e?.message??e))")).toBe('ok');
    // the talk goes on
    expect(await js(page, 'NOVA.live')).toBe(true);
    expect(await ended(page)).toBe(null);
    await pastTap(page);
    await click(page);
    await expect.poll(() => ended(page), { timeout: 5_000 }).toBe('stopped');
    expect(app.consoleErrors).toEqual([]);
  });

  test('during a talk picks wait for Apply, and Apply sends one restyle for everything that changed', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await js(page, "closePrefs(true);NOVA.prefs=null;NOVA.prefsState='';window.__nr=desktop.nova.novaRestyle;window.__restyles=0;desktop.nova.novaRestyle=s=>{__restyles++;return Promise.resolve(true)};true");
    try {
      await openNova(page);
      await expect(page.locator('.prefs [data-nv=cols]')).not.toHaveClass(/\bwait\b/);
      const bar = page.locator('.prefs .nv-ab');
      // no talk: Apply saves, nothing to restyle
      const other = await js<string>(page, "novaVoiceList().find(v=>v.id!==novaPrefs().voice).id");
      await voice(page, other).locator('.pick').click();
      await apply(page).click();
      await expect(bar).toHaveClass(/\bdone\b/);
      await expect(bar.locator('[data-nv-abt]')).toHaveText('Applied');
      await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>p.voice)')).toBe(other);
      expect(await js(page, '__restyles')).toBe(0);
      // a talk (fed by hand): picks change nothing until Apply, the bar says when she switches
      await js(page, "NOVA.live=true;window.__id=++NOVA.sess;novaPaint();true");
      await expect(page.locator('.prefs [data-nv-st=talk]')).toBeVisible();
      await persona(page, 'coach').click();
      await humor(page, 3).click();
      await expect(bar.locator('[data-nv-abt]')).toHaveText('2 changes not applied');
      await expect(bar.locator('[data-nv-abs]')).toHaveText('Nova AI switches when she finishes speaking.');
      expect(await js(page, '__restyles')).toBe(0);
      // Apply: one save, one restyle for both
      await apply(page).click();
      await expect.poll(() => js(page, '__restyles')).toBe(1);
      await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>[p.persona,p.humor])')).toEqual(['coach', 3]);
      expect(await js(page, 'novaChanged()')).toEqual([]);
      // your own words: typed into the draft, Ctrl+Enter applies them with one restyle
      await persona(page, 'custom').click();
      await page.locator('.prefs [data-nv-custom]').focus();
      for (const words of ['Talk like a pirate', 'Talk like a pirate, briefly'])
        await js(page, `(()=>{const t=document.querySelector('.prefs [data-nv-custom]');t.value=${JSON.stringify(words)};t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
      expect(await js(page, '__restyles')).toBe(1);
      await page.keyboard.press('Control+Enter');
      await expect.poll(() => js<number>(page, '__restyles')).toBe(2);
      await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>[p.persona,p.custom])')).toEqual(['custom', 'Talk like a pirate, briefly']);
      // a device applied during a talk is for the next one: no restyle
      await fold(page, 'listen');
      await page.locator('.prefs [data-nv-dev=speaker]').selectOption({ index: 1 });
      // the bar says she switches only for a voice or a personality
      await expect(bar.locator('[data-nv-abs]')).not.toHaveText('Nova AI switches when she finishes speaking.');
      await apply(page).click();
      await expect.poll(() => js(page, 'novaChanged()')).toEqual([]);
      await expect(bar.locator('[data-nv-abs]')).toHaveText('The microphone and speaker change from the next talk.');
      expect(await js(page, '__restyles')).toBe(2);
      // a change from outside (Nova AI's own nova_settings) is saved at once and restyles; untouched fields follow it
      await humor(page, 0).click();
      await js(page, "novaSet({persona:'butler'});true");
      await expect.poll(() => js<number>(page, '__restyles')).toBe(3);
      await expect(persona(page, 'butler')).toHaveAttribute('aria-pressed', 'true');
      expect(await js(page, 'novaChanged()')).toEqual(['humor']);
      // the talk ends: the strip says so
      await js(page, "novaEvent(__id,{t:'ended',reason:'stopped'});true");
      await expect(page.locator('.prefs [data-nv-st=talk]')).toHaveCount(0);
      // the log names neither a voice nor a persona
      expect(await js<boolean>(page, `log.text().includes(${JSON.stringify(other)})`)).toBe(false);
    } finally {
      await js(page, "desktop.nova.novaRestyle=window.__nr;delete window.__nr;NOVA.live=false;novaDiscard();closePrefs(true);desktop.nova.novaPrefsSet({voice:'charon',persona:'plain',humor:1,custom:''}).then(()=>{NOVA.prefs=null;NOVA.prefsState='';return true})");
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('a click starts a session: listening, the scripted exchange as captions, then resting', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await click(page);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    expect(await js(page, 'NOVA.live')).toBe(true);
    // the microphone is open to Google: NOVA AI is red and pressed
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    await expect(page.locator('#nova-ai')).toHaveAttribute('aria-pressed', 'true');
    // your words, then Nova AI's answer
    await expect(capLine(page, 'you')).toContainText('Good morning', { timeout: 15_000 });
    await expect(capLine(page, 'you').locator('b')).toHaveText('You');
    await expect(capLine(page, 'say')).toContainText('Good morning. Ready when you are.', { timeout: 15_000 });
    await expect(capLine(page, 'say').locator('b')).toHaveText('Nova AI');
    // the quiet end: resting, not live, NOVA AI grey again
    await expect.poll(() => ended(page), { timeout: 20_000 }).toBe('quiet');
    expect(await js(page, 'NOVA.live')).toBe(false);
    expect(await js(page, 'NOVA.state')).toBe('resting');
    await expect(page.locator('#nova-ai.on')).toHaveCount(0);
    // the order Rust sent: listening and speaking states, the heard words before the answer, ended last
    const ev = await events(page);
    const states = ev.filter((e) => e.t === 'state').map((e) => e.s);
    expect(states).toContain('listening');
    expect(states.indexOf('speaking')).toBeGreaterThan(states.indexOf('listening'));
    expect(states[states.length - 1]).toBe('resting');
    const heard = ev.findIndex((e) => e.t === 'heard' && e.done);
    const said = ev.findIndex((e) => e.t === 'said' && e.done);
    expect(heard).toBeGreaterThanOrEqual(0);
    expect(said).toBeGreaterThan(heard);
    expect(ev[ev.length - 1].t).toBe('ended');
    // the microphone's events bracket the session: open first, closed just before resting
    expect(ev[0]).toEqual({ t: 'mic', on: true });
    expect(ev[ev.length - 3]).toEqual({ t: 'mic', on: false });
    expect(ev.filter((e) => e.t === 'mic')).toHaveLength(2);
    // the captions stay a while after the end, then fade
    await expect(capLine(page, 'say')).toHaveCount(1);
    await expect(page.locator('#nova .nova-cap.on')).toHaveCount(0, { timeout: 10_000 });
    // the log has kinds and reasons, never what was said
    expect(await js<boolean>(page, "log.text().includes('Ready when you are')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a second click ends it at once', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await click(page);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    await pastTap(page);
    await click(page);
    await expect.poll(() => ended(page), { timeout: 5_000 }).toBe('stopped');
    expect(await js(page, 'NOVA.live')).toBe(false);
    expect(await js(page, 'NOVA.state')).toBe('resting');
    await expect(page.locator('#nova-ai.on')).toHaveCount(0);
    // nothing more arrives: no answer from the stopped session
    const n = (await events(page)).length;
    await page.waitForTimeout(3000);
    expect((await events(page)).length).toBe(n);
    expect((await events(page)).some((e) => e.t === 'said')).toBe(false);
    await expect(capLine(page, 'say')).toHaveCount(0);
    // the captions clear after the fade
    await expect(page.locator('#nova .nova-cap.on')).toHaveCount(0, { timeout: 10_000 });
    expect(app.consoleErrors).toEqual([]);
  });

  test('a used-up key walks the ladder in the captions', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Spent', 'quota-1234']]);
    await click(page);
    await expect.poll(() => ended(page), { timeout: 20_000 }).toBe('limit');
    const notices = (await events(page)).filter((e) => e.t === 'notice');
    expect(notices.map((e) => e.kind)).toEqual(['stepdown', 'stepdown', 'text', 'out']);
    expect(notices[0].text).toBe('The free per-minute limit for Gemini 4 Live is reached. Switching to Gemini 3.8 Live.');
    expect(notices[notices.length - 1].text).toBe("I've hit today's free limit, back after midnight Pacific time.");
    // the notice line shows the last one, in orange, with no label
    await expect(capLine(page, 'ntc')).toHaveText("I've hit today's free limit, back after midnight Pacific time.");
    await expect(capLine(page, 'ntc').locator('b')).toHaveCount(0);
    expect(await js(page, 'NOVA.live')).toBe(false);
    // a talk that ends on the day's limit leaves the red error state (round 82 B)
    expect(await js(page, 'NOVA.state')).toBe('error');
    // the log has the notice kinds only
    expect(await js<boolean>(page, "log.text().includes('midnight Pacific')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a refused key moves to the next', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Old', 'bad-1'], ['New', 'ok-1']]);
    await click(page);
    await expect(capLine(page, 'ntc')).toHaveText('Google refused the key Old. Using New instead.', { timeout: 15_000 });
    // then the exchange, on the next key
    await expect(capLine(page, 'say')).toContainText('Good morning. Ready when you are.', { timeout: 15_000 });
    await expect.poll(() => ended(page), { timeout: 20_000 }).toBe('quiet');
    const notices = (await events(page)).filter((e) => e.t === 'notice');
    expect(notices.map((e) => e.kind)).toEqual(['refused']);
    expect(app.consoleErrors).toEqual([]);
  });

  test('dictation and Nova AI take turns: a click on Nova AI waits for dictation, a click on Talk ends Nova AI and then dictates', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await aTerm(page);
    // a window whose dictation is recording: a click on Nova AI says so and starts nothing
    await js(page, "(()=>{const t=window.__mt=tiles.find(t=>t.kind==='term'&&t.state!=='dead'&&!t.mz);t.mic={b:document.createElement('button'),st:'rec',timer:0,since:0,asked:0};t.__fakeMic=1;return true})()");
    await click(page);
    await expect(page.locator('#toast')).toHaveText("Claude's dictation is recording. Stop it first, then click Nova AI.");
    await page.waitForTimeout(500);
    expect(await js(page, 'NOVA.live')).toBe(false);
    expect(await events(page)).toEqual([]);
    // dictation idle again: Nova AI starts
    await js(page, "__mt.mic.st='idle';__mt.mic.b.innerHTML=MIC_SVG+'<span class=\"mic-t\"></span>';__mt.typed=[];__mt.__w=__mt.sess.write;__mt.sess.write=s=>{__mt.typed.push(s)};true");
    await click(page);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    // the user, 2026-12-07: a click on Talk while Nova AI listens ends her talk, then dictation starts (nothing is typed
    // into Claude before her microphone is let go)
    // a second click while she stops says so (in the same evaluate: it lands before Nova AI's ended)
    expect(await js(page, 'micClick(__mt);const r=[__mt.typed.length,__mt.mic.nova];micClick(__mt);r')).toEqual([0, true]);
    await expect(page.locator('#toast')).toHaveText('Nova AI is stopping. Dictation starts in a moment');
    await expect.poll(() => ended(page), { timeout: 5_000 }).toBe('stopped');
    await expect.poll(() => js(page, '__mt.mic.st'), { timeout: 3_000 }).toBe('wait');
    expect(await js(page, 'NOVA.live')).toBe(false);
    expect(await js(page, '__mt.typed')).toEqual([' ']);
    // and Nova AI refuses again while it records
    await js(page, "clearTimeout(__mt.mic.timer);__mt.mic.st='rec';true");
    await pastTap(page);
    await click(page);
    await expect(page.locator('#toast')).toHaveText("Claude's dictation is recording. Stop it first, then click Nova AI.");
    expect(await js(page, 'NOVA.live')).toBe(false);
    await js(page, "__mt.sess.write=__mt.__w;__mt.mic.st='idle';true");
    expect(app.consoleErrors).toEqual([]);
  });

  test('turning Nova AI off while the click is still reading the keys starts no session', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    // the key list answers slowly, so the switch lands while novaOnTalk waits on it; NOVA AI is watched the whole time
    await js(
      page,
      "window.__nk=desktop.nova.novaKeys;desktop.nova.novaKeys=()=>new Promise(r=>setTimeout(r,800)).then(()=>__nk());" +
        "window.__micOn=0;window.__mo=new MutationObserver(()=>{if(NOVA.btn.classList.contains('on'))__micOn++});__mo.observe(NOVA.btn,{attributes:true});true",
    );
    try {
      await click(page);
      expect(await js(page, 'NOVA.starting')).toBe(true);
      // (hiding Nova AI no longer stops a talk: round 43 A; turning it off does)
      await js(page, 'SET.nova=false;applySettings(true);true');
      await expect(page.locator('#nova')).toBeHidden();
      await expect.poll(() => js(page, 'NOVA.starting'), { timeout: 5_000 }).toBe(false);
      // give a session that started anyway the time to show itself
      await page.waitForTimeout(2500);
      expect(await js(page, 'NOVA.live')).toBe(false);
      expect(await events(page)).toEqual([]);
      expect(await js(page, '__micOn')).toBe(0);
      // the tour's hold during the key read: no session either
      await js(page, 'SET.nova=true;applySettings(true);true');
      await novaUp(page);
      await click(page);
      expect(await js(page, 'NOVA.starting')).toBe(true);
      await js(page, 'novaHold(true);true');
      try {
        await expect.poll(() => js(page, 'NOVA.starting'), { timeout: 5_000 }).toBe(false);
        await page.waitForTimeout(2500);
        expect(await js(page, 'NOVA.live')).toBe(false);
        expect(await events(page)).toEqual([]);
        expect(await js(page, '__micOn')).toBe(0);
      } finally {
        await js(page, 'novaHold(false);true');
      }
    } finally {
      await js(page, 'desktop.nova.novaKeys=window.__nk;delete window.__nk;window.__mo?.disconnect();true');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('NOVA AI turns red with the microphone, not the state', async ({ app }) => {
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    const chip = page.locator('#nova-ai.on');
    // a session as the page sees it, fed by hand: the microphone opens while it still connects (resting)
    await js(page, "NOVA.live=true;window.__id=++NOVA.sess;novaEvent(__id,{t:'mic',on:true});true");
    await expect(chip).toBeVisible();
    expect(await js(page, 'NOVA.state')).toBe('resting');
    // listening does not turn it on or off; the microphone closing does
    await js(page, "novaEvent(__id,{t:'state',s:'listening'});novaEvent(__id,{t:'mic',on:false});true");
    await expect(chip).toHaveCount(0);
    expect(await js(page, 'NOVA.live')).toBe(true);
    await js(page, "novaEvent(__id,{t:'mic',on:true});novaEvent(__id,{t:'ended',reason:'stopped'});true");
    await expect(chip).toHaveCount(0);
    expect(await js(page, 'NOVA.live')).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a stop that finds no session clears the page', async ({ app }) => {
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await js(page, 'window.__nst=desktop.nova.novaStop;true');
    try {
      // the page shows a session Rust no longer has (its ended never came): the stop answers false
      await js(page, "desktop.nova.novaStop=()=>Promise.resolve(false);NOVA.live=true;++NOVA.sess;novaMic(true);novaSetState('listening');novaStop();true");
      await expect.poll(() => js(page, 'NOVA.live'), { timeout: 5_000 }).toBe(false);
      expect(await js(page, 'NOVA.state')).toBe('resting');
      await expect(page.locator('#nova-ai.on')).toHaveCount(0);
      // a stop that found one waits for its ended event
      await js(page, "desktop.nova.novaStop=()=>Promise.resolve(true);NOVA.live=true;++NOVA.sess;novaMic(true);novaSetState('listening');novaStop();true");
      await page.waitForTimeout(300);
      expect(await js(page, 'NOVA.live')).toBe(true);
      await js(page, "novaEnded('stopped');true");
      // the real command answers whether anything ran
      expect(await js(page, 'window.__nst()')).toBe(false);
    } finally {
      await js(page, 'desktop.nova.novaStop=window.__nst;delete window.__nst;true');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('Esc while she speaks stops her voice and the talk goes on; a click on Nova AI or NOVA AI still ends the talk', async ({ app }) => {
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await js(page, 'window.__nh=desktop.nova.novaHush;window.__nst=desktop.nova.novaStop;window.__hush=0;window.__stop=0;window.__cut=true;' +
      'desktop.nova.novaHush=()=>{window.__hush++;return Promise.resolve(window.__cut)};desktop.nova.novaStop=()=>{window.__stop++;return Promise.resolve(true)};true');
    try {
      // a session as the page sees it, fed by hand: Nova AI speaks, Settings is open over the board
      await js(page, "NOVA.live=true;window.__id=++NOVA.sess;novaEvent(__id,{t:'mic',on:true});novaEvent(__id,{t:'state',s:'speaking'});openPrefs();true");
      await expect(page.locator('.prefs')).toBeVisible();
      // Esc stops her voice first: Settings stays open, the talk goes on
      await page.keyboard.press('Escape');
      await expect.poll(() => js(page, 'window.__hush')).toBe(1);
      expect(await js(page, 'window.__stop')).toBe(0);
      await page.waitForTimeout(200);
      await expect(page.locator('.prefs')).toBeVisible();
      expect(await js(page, 'NOVA.live')).toBe(true);
      // Rust says listening: the next Esc is Settings' own again
      await js(page, "novaEvent(__id,{t:'state',s:'listening'});true");
      await page.keyboard.press('Escape');
      await expect(page.locator('.prefs')).toHaveCount(0);
      expect(await js(page, 'window.__hush')).toBe(1);
      // the page still shows speaking but Rust had nothing left to cut: the Esc goes on to Settings
      await js(page, "window.__cut=false;novaEvent(__id,{t:'state',s:'speaking'});openPrefs();true");
      await expect(page.locator('.prefs')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect.poll(() => js(page, 'window.__hush')).toBe(2);
      await expect(page.locator('.prefs')).toHaveCount(0);
      expect(await js(page, 'NOVA.live')).toBe(true);
      // a click on NOVA AI while she speaks ends the talk (round 43 A), as does a click on Nova AI (novaOnTalk)
      await page.locator('#nova-ai').click();
      await expect.poll(() => js(page, 'window.__stop')).toBe(1);
      expect(await js(page, 'window.__hush')).toBe(2);
      await js(page, 'novaOnTalk();true');
      await expect.poll(() => js(page, 'window.__stop')).toBe(2);
      // no talk: Esc is not Nova AI's
      await js(page, "novaEvent(__id,{t:'ended',reason:'stopped'});true");
      await page.keyboard.press('Escape');
      expect(await js(page, 'window.__hush')).toBe(2);
      // the key is in the shortcuts list
      expect(await js(page, "!!hkItem('nova.hush')")).toBe(true);
    } finally {
      await js(page, 'desktop.nova.novaHush=window.__nh;desktop.nova.novaStop=window.__nst;delete window.__nh;delete window.__nst;true');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('hiding Nova AI keeps the talk, its captions move under NOVA AI, and NOVA AI starts and ends a talk; the tour and turning Nova AI off end it', async ({ app }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    await click(page);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    await js(page, 'document.activeElement?.blur?.()');
    await page.keyboard.press('Control+Shift+KeyY');
    await expect(page.locator('#nova')).toBeHidden();
    // the dots fly into the button; the talk goes on
    expect(await js(page, '!!NOVA.fly')).toBe(true);
    await expect.poll(() => js<boolean>(page, '!NOVA.fly&&!document.querySelector(".nova-fly")'), { timeout: 5_000 }).toBe(true);
    await page.waitForTimeout(1000);
    expect(await js(page, 'NOVA.live')).toBe(true);
    expect(await ended(page)).toBe(null);
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    // the captions show under the button
    await expect(page.locator('.nova-capdock .nova-cap')).toHaveCount(1);
    await expect(page.locator('.nova-capdock .nova-cap.on .nova-you:not(.off)')).toContainText('Good morning', { timeout: 15_000 });
    // a click on NOVA AI ends it, Nova AI stays hidden
    await page.locator('#nova-ai').click();
    await expect.poll(() => ended(page), { timeout: 5_000 }).toBe('stopped');
    await expect(page.locator('#nova-ai.on')).toHaveCount(0);
    expect(await js(page, 'novaVisible()')).toBe(false);
    // and starts one, still hidden
    await js(page, 'window.__ev=[];true');
    await page.locator('#nova-ai').click();
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    expect(await js(page, 'novaVisible()')).toBe(false);
    // shown again: the captions go back under Nova AI
    await js(page, 'novaShow(true);true');
    await expect(page.locator('#nova .nova-cap')).toHaveCount(1);
    await expect.poll(() => js<boolean>(page, '!NOVA.fly'), { timeout: 5_000 }).toBe(true);
    // Nova AI turned off ends it
    await js(page, 'SET.nova=false;applySettings(true);true');
    try {
      await expect.poll(() => js(page, 'NOVA.live'), { timeout: 5_000 }).toBe(false);
      expect(await ended(page)).toBe('stopped');
    } finally {
      await js(page, 'SET.nova=true;applySettings(true);true');
    }
    // the tour's hold ends one too
    await novaUp(page);
    await js(page, 'window.__ev=[];true');
    await click(page);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 15_000 }).toBe('listening');
    await js(page, 'novaHold(true);true');
    try {
      await expect.poll(() => js(page, 'NOVA.live'), { timeout: 5_000 }).toBe(false);
      expect(await ended(page)).toBe('stopped');
    } finally {
      await js(page, 'novaHold(false);true');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  // Rust matches the goodbye ("bye Nova AI", "ביי נובה", ...) on the user's words (nova_session::bye_said, its unit tests)
  // and ends the talk as bye; the page treats it as any end and drops an approval Nova AI was waiting for
  test('a talk ended by a goodbye (reason bye) ends like any talk and takes back a waiting approval', async ({ app }) => {
    const { page } = app;
    await talkReady(page, [['Main', 'ok-1234']]);
    // the log's flood guard counts a second "session ended" line within 2 s instead of writing it (with its reason):
    // wait until the last one (an earlier test's talk) is over 2 s old
    await expect
      .poll(() => js<boolean>(page, "(()=>{const e=log.entries().filter(e=>e.area==='nova'&&e.msg.startsWith('session ended'));return !e.length||Date.now()-e[e.length-1].t>2200})()"), { timeout: 15_000 })
      .toBe(true);
    await js(page, "NOVA.live=true;window.__id=++NOVA.sess;NAP.apr={tool:'files',key:'files|delete|old.log',phrase:'I approve deleting old.log',words:['old.log','old','log'],at:performance.now(),sess:NOVA.sess};true");
    await js(page, "novaEvent(__id,{t:'heard',text:'Bye Nova AI.',done:true});true");
    await js(page, "novaEvent(__id,{t:'said',text:'Bye!',done:true});true");
    await js(page, "novaEvent(__id,{t:'ended',reason:'bye'});true");
    expect(await js<boolean>(page, 'NOVA.live')).toBe(false);
    expect(await js<boolean>(page, 'NAP.apr===null')).toBe(true);
    expect(await ended(page)).toBe('bye');
    await expect.poll(() => js<boolean>(page, "log.text().includes('session ended')&&/reason=\"?bye/.test(log.text())")).toBe(true);
    // the log never carries what was said
    expect(await js<boolean>(page, "log.text().includes('Bye Nova AI')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

/*
 * The one-time card (round 36 C): the tour's Nova AI card alone, for someone already using Nova when Nova AI came (ONB_OLD:
 * the tour taken or a saved layout, read at boot). novaIntroMaybe (1.5 s after boot) shows it only in the app, with no
 * key saved and the card never seen; while something is open (a dialog, Settings, a menu, the tour) it waits and
 * tries again every NOVA_INTRO_WAIT ms, at most NOVA_INTRO_TRIES times. Never under automation unless forced, so these
 * tests call novaIntroMaybe(true). It shows Nova AI (hidden here under automation) and puts it back.
 */
test.describe('the one-time Nova AI card', { tag: ['@nova', '@onboarding', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, "clearTimeout(NOVA.introT);NOVA.introT=0;if(ONB)onbEnd('skipped');store.set(NOVA_INTRO_KEY,null);store.set(ONB_KEY,null);ONB_OLD=false;true");
    await js(app.page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    await novaDown(app.page);
  });
  const card = (page: Page) => page.locator('.onb.intro');
  const ready = async (page: Page) => {
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    await js(page, "closePrefs(true);clearTimeout(NOVA.introT);NOVA.introT=0;if(ONB)onbEnd('skipped');store.set(ONB_KEY,1);ONB_OLD=true;store.set(NOVA_INTRO_KEY,null);true");
    await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
  };

  test('after the tour: shows once, Later hides it for good', async ({ app }) => {
    const { page } = app;
    await ready(page);
    // never by itself under automation
    expect(await js(page, 'novaIntroMaybe()')).toBe(false);
    await expect(card(page)).toHaveCount(0);
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(true);
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator('h3')).toHaveText('Meet Nova AI, your voice assistant');
    // no pips, Back, Skip or Next; Later and the key field
    await expect(card(page).locator('.onb-pips i')).toHaveCount(0);
    for (const o of ['back', 'skip', 'next']) await expect(card(page).locator(`[data-o=${o}]`)).toBeHidden();
    await expect(card(page).locator('[data-o=later]')).toBeVisible();
    await expect(card(page).locator('[data-onb-key]')).toBeVisible();
    // Nova AI is shown for it, under a round cutout
    await expect(page.locator('#nova')).toBeVisible();
    expect(await js(page, "getComputedStyle(document.querySelector('.onb-hole')).borderRadius")).toBe('50%');
    // the arrows do not leave it; Later does, and it never comes again
    await page.keyboard.press('ArrowRight');
    await expect(card(page)).toBeVisible();
    // Ctrl+Shift+Y does nothing while the card holds Nova AI: the switch stays as the user has it
    await page.keyboard.press('Control+Shift+KeyY');
    expect(await js(page, 'novaKey();SET.novaShow')).toBe(true);
    await expect(page.locator('#nova')).toBeVisible();
    await expect(card(page)).toBeVisible();
    expect(await js(page, "store.get('canvas-terminal-settings')?.novaShow")).not.toBe(false);
    expect(await js(page, 'store.get(NOVA_INTRO_KEY)')).toBeNull();
    await card(page).locator('[data-o=later]').click();
    await expect(card(page)).toHaveCount(0);
    expect(await js(page, 'store.get(NOVA_INTRO_KEY)')).toBe(1);
    await expect(page.locator('#nova')).toBeHidden();
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    await expect(card(page)).toHaveCount(0);
    // the tour itself is still to be had
    expect(await js(page, 'store.get(ONB_KEY)')).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Escape closes it for good too', async ({ app }) => {
    const { page } = app;
    await ready(page);
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    expect(await js(page, 'store.get(NOVA_INTRO_KEY)')).toBe(1);
  });

  test('a key that works is saved from the card, and the card is not asked about again', async ({ app }) => {
    const { page } = app;
    await ready(page);
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(true);
    const field = card(page).locator('[data-onb-key]');
    // the field has the focus: a paste goes straight in, and no key reaches a terminal
    await expect(field).toBeFocused();
    await typeText(page, 'ok-1234');
    // a script's click on Save (as Nova AI's would be) and a made-up Enter in the field save nothing (the user, 2026-12-13)
    await js(page, "(()=>{const b=document.querySelector('.onb [data-o=nova-save]');b.click();document.querySelector('.onb [data-onb-key]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return true;})()");
    await page.waitForTimeout(500);
    await expect(field).toHaveValue('ok-1234');
    expect(await js<unknown[]>(page, 'desktop.nova.novaKeys()')).toEqual([]);
    // the user's own click saves it
    await card(page).locator('[data-o=nova-save]').click();
    await expect(field).toHaveValue('');
    await expect(card(page).locator('.onb-ok')).toHaveText('Key saved. Click Nova AI to try it.');
    expect(await js(page, 'store.get(NOVA_INTRO_KEY)')).toBe(1);
    await expect(card(page).locator('[data-o=later]')).toHaveText('Done');
    await card(page).locator('[data-o=later]').click();
    await expect(card(page)).toHaveCount(0);
    expect(await js<{ last4: string }[]>(page, 'desktop.nova.novaKeys()')).toEqual([expect.objectContaining({ last4: '1234' })]);
    expect(app.consoleErrors).toEqual([]);
  });

  test('never with a key saved, nor for a new user', async ({ app }) => {
    const { page } = app;
    await ready(page);
    // a key saved
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-5678').then(()=>true)");
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    // a new user at boot (the tour has the Nova AI step), even once the tour is done in this run
    await js(page, 'ONB_OLD=false;true');
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    expect(await js(page, 'NOVA.introT')).toBe(0);
    await expect(card(page)).toHaveCount(0);
  });

  test('someone with a saved layout from before the tour counts as already using Nova', async ({ app }) => {
    const { page } = app;
    await ready(page);
    const layout = await js(page, "store.get('canvas-terminal-layout')");
    try {
      await js(page, "store.set(ONB_KEY,null);store.set('canvas-terminal-layout',null);true");
      expect(await js(page, 'onbOldUser()')).toBe(false);
      await js(page, "store.set('canvas-terminal-layout',[]);true");
      expect(await js(page, 'onbOldUser()')).toBe(true);
      await js(page, "store.set('canvas-terminal-layout',[{cwd:'x'}]);true");
      expect(await js(page, 'onbOldUser()')).toBe(true);
      // boot's reading of it lets the card show with no tour flag at all
      await js(page, 'ONB_OLD=onbOldUser();true');
      expect(await js(page, 'novaIntroMaybe(true)')).toBe(true);
      await expect(card(page)).toBeVisible();
    } finally {
      await js(page, `store.set('canvas-terminal-layout',${JSON.stringify(layout)});true`);
    }
  });

  test('waits while a dialog, Settings, a menu or the tour is open, and shows once it closes', async ({ app }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await ready(page);
    // a dialog (as "Open your last windows?" at start)
    await js(page, "window.__ask=askChoice('Open your last windows?','Test.',[['empty','Start empty'],['open','Open them',true]]);true");
    await expect(page.locator('.dlg')).toBeVisible();
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    expect(await js<number>(page, 'NOVA.introT')).not.toBe(0);
    await expect(card(page)).toHaveCount(0);
    await page.locator('.dlg button', { hasText: 'Start empty' }).click();
    await expect(card(page)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);

    // Settings
    await js(page, 'store.set(NOVA_INTRO_KEY,null);openPrefs();true');
    await expect(page.locator('.prefs.on')).toBeVisible();
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    await page.waitForTimeout(3500);
    await expect(card(page)).toHaveCount(0);
    await js(page, 'closePrefs(true);true');
    await expect(card(page)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');

    // a menu (the board's right-click menu)
    await js(page, 'store.set(NOVA_INTRO_KEY,null);true');
    // straight on the board (a window from an earlier test may cover any point of it)
    await js(page, "(()=>{const r=board.getBoundingClientRect();board.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+40}));return true})()");
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    await expect(card(page)).toHaveCount(0);
    await js(page, 'closeMenu(true);true');
    await expect(card(page)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');

    // the tour (its first step): the card waits for it too
    await js(page, 'store.set(NOVA_INTRO_KEY,null);onbStart(true)');
    await expect(page.locator('.onb')).toBeVisible();
    expect(await js(page, 'novaIntroMaybe(true)')).toBe(false);
    await expect(card(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('gives up after its last try', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await js(page, 'openPrefs();true');
    await expect(page.locator('.prefs.on')).toBeVisible();
    // the last try: nothing more is scheduled
    expect(await js(page, 'novaIntroMaybe(true,NOVA_INTRO_TRIES)')).toBe(false);
    expect(await js(page, 'NOVA.introT')).toBe(0);
    await js(page, 'closePrefs(true);true');
    await page.waitForTimeout(3500);
    await expect(card(page)).toHaveCount(0);
    // the bound: a minute at most
    expect(await js<number>(page, 'NOVA_INTRO_WAIT*NOVA_INTRO_TRIES')).toBeLessThanOrEqual(60_000);
  });
});

test.describe('Nova AI on the board (demo)', { tag: ['@nova', '@demo'] }, () => {
  test.afterEach(async ({ preview }) => novaDown(preview.page));
  for (const [name, body] of boardBodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('pulled back into view when the board gets smaller', async ({ preview }) => {
    const { page } = preview;
    await novaUp(page);
    const f = await fits(page);
    await putNova(page, f.W - 240, f.H - 240, 480);
    // the ball stays inside (its box may hang over the edge)
    const inside = () => ballInside(page);
    await page.setViewportSize({ width: 900, height: 640 });
    await expect.poll(inside).toBe(true);
    const g = await fits(page);
    expect(await js<number>(page, 'NOVA.size')).toBe(Math.min(480, g.hi));
    // a small board: the size whose ball fits it (the box is bigger than the board then)
    await page.setViewportSize({ width: 820, height: 380 });
    await expect.poll(inside).toBe(true);
    const h = await fits(page);
    await expect.poll(() => js<number>(page, 'NOVA.size')).toBe(Math.min(480, h.hi));
    // a bigger board again: the size picked comes back
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => js<number>(page, 'NOVA.size')).toBe(480);
    await expect.poll(inside).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  /*
   * Round 42 A: a swarm of gold dots that flows from shape to shape. Pixels are read from the dots' canvas
   * (NOVA.cv, device pixels) and the bloom's half-resolution canvas under it (NOVA.tv).
   */
  /** The largest alpha in a ring of `css` CSS px at the edge of both canvases. */
  const edgeAlpha = (page: Page, css: number) =>
    js<number[]>(
      page,
      `(()=>{const ring=(cv,px)=>{const W=cv.width,d=cv.getContext('2d').getImageData(0,0,W,W).data;let m=0;
        for(let y=0;y<W;y++)for(let x=0;x<W;x++){if(x>=px&&y>=px&&x<W-px&&y<W-px)continue;m=Math.max(m,d[(y*W+x)*4+3]);}return m;};
        return [ring(NOVA.cv,Math.ceil(${css}*NOVA.dpr)),ring(NOVA.tv,Math.ceil(${css}*NOVA.dpr/2))]})()`,
    );
  /** The farthest lit pixel of the dots' canvas from the middle, in CSS px, and novaBall for the size drawn. */
  const drawnReach = (page: Page) =>
    js<{ px: number; ball: number }>(
      page,
      `(()=>{const cv=NOVA.cv,W=cv.width,d=cv.getContext('2d').getImageData(0,0,W,W).data,c=W/2;let m=0;
        for(let y=0;y<W;y++)for(let x=0;x<W;x++)if(d[(y*W+x)*4+3]>8)m=Math.max(m,Math.hypot(x+.5-c,y+.5-c));
        return{px:m/NOVA.dpr,ball:novaBall(NOVA.cur)}})()`,
    );
  /** Bright gold pixels (and the hue of the light) in a ring 5 to 15% of the box from the middle. */
  const middleLight = (page: Page) =>
    js<{ gold: number; hue: number }>(
      page,
      `(()=>{const cv=NOVA.cv,W=cv.width,d=cv.getContext('2d').getImageData(0,0,W,W).data;let R=0,G=0,B=0,gold=0;
        for(let y=0;y<W;y+=2)for(let x=0;x<W;x+=2){const q=Math.hypot(x-W/2,y-W/2);if(q<W*.05||q>W*.15)continue;
          const i=(y*W+x)*4,a=d[i+3]/255;R+=d[i]*a;G+=d[i+1]*a;B+=d[i+2]*a;if(d[i+3]>200&&d[i]>200&&d[i+1]>120&&d[i+2]<150)gold++;}
        const mx=Math.max(R,G,B),mn=Math.min(R,G,B),c=mx-mn||1;
        let h=mx===R?((G-B)/c)%6:mx===G?(B-R)/c+2:(R-G)/c+4;h*=60;if(h<0)h+=360;return{gold,hue:Math.round(h)}})()`,
    );
  /** Holds the swarm on a shape (no timed morphs), settled. */
  const holdShape = (page: Page, name: string) => js(page, `NOVA.morph('${name}');NOVA.geo.mt=NOVA_MORPH;true`);
  /** CSS px between the lit dots and the caption lines below them (the NOVA AI button is in the top bar). */
  const gaps = (page: Page) =>
    js<{ cap: number }>(
      page,
      `(()=>{const cv=NOVA.cv,W=cv.width,d=cv.getContext('2d').getImageData(0,0,W,W).data;let top=W,bot=-1;
        for(let y=0;y<W;y++)for(let x=0;x<W;x++)if(d[(y*W+x)*4+3]>16){if(y<top)top=y;bot=y;break;}
        const k=NOVA.cur/W,b=NOVA.el.getBoundingClientRect(),c=NOVA.cap.getBoundingClientRect();
        return{cap:c.top-(b.top+bot*k)}})()`,
    );

  test('the swarm is built once, gold in the middle, and every shape stays inside its box and above the captions, at 420 and 1280 px', async ({ preview }) => {
    test.setTimeout(90_000);
    const { page } = preview;
    await page.setViewportSize({ width: 1700, height: 1450 });
    await novaUp(page);
    // the log line (counts and times only)
    expect(await js<boolean>(page, "/swarm built.*dots=16000/.test(log.text())")).toBe(true);
    expect(await js<boolean>(page, "/sphere built/.test(log.text())")).toBe(false);
    const f = await fits(page);
    expect(f.hi).toBe(1280);
    // speaking with the voice at full level and both caption lines shown: the shape at its largest
    await js(page, "NOVA.live=true;novaCaption('Hey Nova, good morning.','You');novaCaption('Good morning.','Nova AI');novaSetState('speaking');novaLevel(1);true");
    await expect.poll(() => js<number>(page, 'NOVA.w.speaking')).toBeGreaterThan(0.99);
    await expect.poll(() => js<number>(page, 'NOVA.geo.disp')).toBeGreaterThan(0.95);
    // how close the shapes come to novaBall (it is measured from the geometry, so some shape nearly reaches it)
    let reach = 0;
    for (const size of [420, 1280]) {
      await putNova(page, f.W / 2, f.H / 2, size);
      // the drawn size follows on the next frame
      await expect.poll(() => js<number>(page, 'NOVA.cur')).toBe(size);
      // drawn at the device pixel ratio, shown at the canvas's exact device size
      expect(await js<boolean>(page, 'NOVA.cv.width===Math.round(NOVA.cur*NOVA.dpr)&&parseFloat(NOVA.cv.style.width)===NOVA.cv.width/NOVA.dpr')).toBe(true);
      for (const name of [...(await js<string[]>(page, 'NOVA_STAR')), 'wake']) {
        await holdShape(page, name);
        const n = await frames(page);
        await expect.poll(() => frames(page)).toBeGreaterThan(n + 2);
        expect(await edgeAlpha(page, 4), `${name} at ${size} px`).toEqual([0, 0]);
        // the farthest dot drawn, at full level, is within the ball's radius the place is kept by (novaBall)
        const far = await drawnReach(page);
        expect(far.px, `${name} at ${size} px: drawn ${far.px} of ${far.ball}`).toBeLessThanOrEqual(far.ball);
        reach = Math.max(reach, far.px / far.ball);
        // the heart is speaking's gold whatever shape is held (the state stays speaking)
        expect((await middleLight(page)).gold, `${name} at ${size} px`).toBeGreaterThan(name === 'error' ? 0 : 5);
        const g = await gaps(page);
        expect(g.cap, `${name} at ${size} px: gap to the captions`).toBeGreaterThan(6);
      }
    }
    expect(reach).toBeGreaterThan(0.85);
    await js(page, "NOVA.live=false;novaCaption('');novaLevel(0);novaSetState('resting');true");
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the inner glow follows the microphone (round 50 A): none off, a little listening, more speaking with her voice, in the state color', async ({ preview }) => {
    const { page } = preview;
    await novaUp(page);
    const f = await fits(page);
    await putNova(page, f.W / 2, f.H / 2, 480);
    await holdShape(page, 'working');
    /** The state with the microphone on or off; waits for the blend and the glow to settle, then a few frames. */
    const settle = async (s: string, mic: boolean, level = 0) => {
      await js(page, `novaMic(${mic});novaSetState('${s}');novaLevel(${level});true`);
      await expect.poll(() => js<number>(page, `NOVA.w.${s}`), { timeout: 3000 }).toBeGreaterThan(0.99);
      // a frame first: NOVA.glowT is worked out in the frame, so right after the change it still holds the old target
      // and the glow would read as settled before its 200 ms ease even started
      const n = await frames(page);
      await expect.poll(() => frames(page)).toBeGreaterThan(n + 2);
      await expect.poll(() => js<number>(page, 'Math.abs(NOVA.glow-NOVA.glowT)'), { timeout: 3000 }).toBeLessThan(0.005);
      return js<number>(page, 'NOVA.glow');
    };
    try {
      // mic off: no glow at all (the gold of the dots only)
      expect(await settle('resting', false)).toBeLessThan(0.005);
      const rest = (await middleLight(page)).hue;
      expect(rest).toBeGreaterThan(38);
      expect(rest).toBeLessThan(55);
      // listening without the microphone open: still none
      expect(await settle('listening', false)).toBeLessThan(0.005);
      // the microphone on: a small soft glow, in the state's color (cyan listening, amber thinking)
      const listen = await settle('listening', true);
      expect(listen).toBeGreaterThan(0.25);
      expect(listen).toBeLessThan(0.31);
      await expect.poll(() => js<number[]>(page, 'NOVA.hot.map(Math.round)')).toEqual([128, 255, 255]);
      expect((await middleLight(page)).hue).toBeGreaterThan(rest + 20);
      expect(await settle('thinking', true)).toBeCloseTo(listen, 2);
      await expect.poll(() => js<number[]>(page, 'NOVA.hot.map(Math.round)')).toEqual([255, 192, 128]);
      // speaking: brighter, and her voice lifts it
      const quiet = await settle('speaking', true, 0);
      await expect.poll(() => js<number>(page, 'NOVA.geo.disp'), { timeout: 3000 }).toBeLessThan(0.01);
      expect(quiet).toBeGreaterThan(listen + 0.15);
      await js(page, 'novaLevel(1);true');
      await expect.poll(() => js<number>(page, 'NOVA.glow'), { timeout: 3000 }).toBeGreaterThan(quiet + 0.2);
      // the talk ends: the glow fades out and Nova AI rests again
      await js(page, "novaLevel(0);novaMic(false);novaSetState('resting');true");
      await expect.poll(() => js<number>(page, 'NOVA.glow'), { timeout: 3000 }).toBeLessThan(0.005);
      await expect.poll(() => js<boolean>(page, 'novaResting()'), { timeout: 3000 }).toBe(true);
    } finally {
      await js(page, "novaLevel(0);novaMic(false);novaSetState('resting');true");
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('while she speaks every dot jitters with her live voice level, never otherwise (round 50 A)', async ({ preview }) => {
    const { page } = preview;
    await novaUp(page);
    const f = await fits(page);
    await putNova(page, f.W / 2, f.H / 2, 420);
    await holdShape(page, 'working');
    try {
      // listening with a loud microphone: no jitter
      await js(page, "novaMic(true);novaSetState('listening');novaLevel(1);true");
      await expect.poll(() => js<number>(page, 'NOVA.w.listening'), { timeout: 3000 }).toBeGreaterThan(0.99);
      expect(await js<number>(page, 'NOVA.jit')).toBeLessThan(0.01);
      // speaking at full voice: up to 2 px at 420 px (S x NOVA_JIT), never more
      await js(page, "novaSetState('speaking');novaLevel(1);true");
      await expect.poll(() => js<number>(page, 'NOVA.jit'), { timeout: 3000 }).toBeGreaterThan(1.9);
      expect(await js<number>(page, 'NOVA.jit')).toBeLessThanOrEqual(2 + 1e-9);
      // the user, 2026-12-08: 2 px at every size (a bigger orb no longer trembles more), and the ball counts only that
      if (f.hi >= 600) {
        await putNova(page, f.W / 2, f.H / 2, f.hi);
        await expect.poll(() => js<number>(page, 'NOVA.cur'), { timeout: 3000 }).toBe(f.hi);
        await expect.poll(() => js<number>(page, 'NOVA.jit'), { timeout: 3000 }).toBeGreaterThan(1.9);
        expect(await js<number>(page, 'NOVA.jit')).toBeLessThanOrEqual(2 + 1e-9);
        await putNova(page, f.W / 2, f.H / 2, 420);
      }
      expect(await js<number>(page, 'novaJit(1280)')).toBe(2);
      expect(await js<number>(page, 'novaBall(1280)-novaBall(1279)')).toBeCloseTo(await js<number>(page, 'NOVA_REACH+1.36*NOVA_PERSP/1000'), 6);
      // between words: still
      await js(page, 'novaLevel(0);true');
      await expect.poll(() => js<number>(page, 'NOVA.jit'), { timeout: 3000 }).toBeLessThan(0.01);
      // the jitter's start in its table moves every drawn frame (no new random numbers per frame)
      const fr = await js<number>(page, 'NOVA.geo.fr');
      const n = await frames(page);
      await expect.poll(() => frames(page)).toBeGreaterThan(n + 1);
      expect(await js<number>(page, 'NOVA.geo.fr')).not.toBe(fr);
      expect(await js<number>(page, 'NOVA.geo.JT.length')).toBe(4096);
    } finally {
      await js(page, "novaLevel(0);novaMic(false);novaSetState('resting');true");
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: no morph travel and no flare rays (round 82 B)', async ({ preview }) => {
    const { page } = preview;
    await novaUp(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      // a change of state shows the new shape at once
      await js(page, "novaSetState('thinking');true");
      await expect.poll(() => js(page, 'NOVA.geo.name')).toBe('thinking');
      expect(await js<number>(page, 'NOVA.geo.mt')).toBe(1.75);
      expect(await js<number>(page, 'NOVA.geo.disp')).toBe(0);
      // the wake: its glow only, no rays
      await js(page, 'novaWake();true');
      const n = await frames(page);
      await expect.poll(() => frames(page)).toBeGreaterThan(n + 3);
      expect(await js<number>(page, 'NOVA.rays')).toBe(0);
      expect(await js<number>(page, 'NOVA.geo.mt')).toBe(1.75);
      // round 50 A: speaking at full voice, no jitter and no voice lift; the glow still fades to speaking's level
      await js(page, "novaMic(true);novaSetState('speaking');novaLevel(1);true");
      await expect.poll(() => js<number>(page, 'NOVA.glow'), { timeout: 3000 }).toBeGreaterThan(0.49);
      const n2 = await frames(page);
      await expect.poll(() => frames(page)).toBeGreaterThan(n2 + 5);
      expect(await js<number>(page, 'NOVA.jit')).toBe(0);
      expect(await js<number>(page, 'NOVA.glow')).toBeLessThan(0.51);
      await js(page, "novaLevel(0);novaMic(false);true");
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await js(page, "novaSetState('resting');true");
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a resize changes the dot count only once the size settles, with a fade', async ({ preview }) => {
    const { page } = preview;
    await page.setViewportSize({ width: 1700, height: 1450 });
    await novaUp(page);
    const f = await fits(page);
    await putNova(page, f.W / 2, f.H / 2, 420);
    await js(page, "novaSetState('thinking');true");
    await expect.poll(() => js<boolean>(page, 'NOVA.geo.sf>=1&&NOVA.geo.share===novaShare(420)')).toBe(true);
    // a wheel-like resize: while the size eases, the share stays
    await js(page, 'NOVA.want=1280;novaClampAll();novaSync();true');
    await expect.poll(() => js<boolean>(page, 'NOVA.ease>500')).toBe(true);
    expect(await js<boolean>(page, 'NOVA.ease===NOVA.size||NOVA.geo.share===novaShare(420)')).toBe(true);
    // settled: the new share fades in over 0.4 s
    await expect.poll(() => js<number>(page, 'NOVA.geo.share')).toBe(1);
    await expect.poll(() => js<number>(page, 'NOVA.geo.sf')).toBe(1);
    await js(page, "novaSetState('resting');true");
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the demo conversation plays: English, then Hebrew right to left', async ({ preview }) => {
    // the script plays in real time: about 69 s since slice 4's error and What Claude did steps, about 82 s with slice 5's
    // plan and command steps, about 95 s (44 steps) with slice 6's task and the Claude limits and model steps (2026-12-11)
    test.setTimeout(180_000);
    const { page } = preview;
    await novaUp(page);
    const f = await fits(page);
    await putNova(page, f.W / 2, f.H / 2, 480);
    // the demo's live Claude window (nebula-app) asks its own question a few seconds after load, and the demo's talk
    // says that cue as Nova AI's line (slice 3, nova-digest.spec.ts); its time against the script varies, so this test
    // turns Claude's events off to see only the script's lines
    await js(page, "SET.novaDone='off';true");
    const m = await middle(page);
    await page.mouse.click(m.x, m.y);
    // round 37 A's two lines: your words, then Nova AI's answer under them
    const you = capLine(page, 'you');
    const say = capLine(page, 'say');
    await expect(you).toContainText('Hey Nova, good morning.');
    await expect(you.locator('b')).toHaveText('You');
    expect(await js(page, 'NOVA.state')).toBe('listening');
    await expect(say).toContainText('Good morning. Two Claude sessions finished overnight', { timeout: 10_000 });
    await expect(say.locator('b')).toHaveText('Nova AI');
    // your words stay while Nova AI answers
    await expect(you).toContainText('Hey Nova, good morning.');
    expect(await js(page, 'NOVA.state')).toBe('speaking');
    // the Hebrew line reads right to left; a new turn takes the last answer away
    await expect(you).toContainText('תפתח את הסשן של nova', { timeout: 10_000 });
    expect(await you.evaluate((e) => getComputedStyle(e).direction)).toBe('rtl');
    await expect(say).toHaveCount(0);
    await expect.poll(() => js(page, 'NOVA.state'), { timeout: 10_000 }).toBe('working');
    // what Nova AI hands to Claude shows in the notice line
    await expect(capLine(page, 'ntc')).toContainText('נשלח ל-Claude');
    // the demo's talk lights NOVA AI as a real one does
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    // round 65 B: the talk then adds a to-do and a timer through the show tool: their chips are in Nova AI's dock
    await expect(page.locator('.ns-chip[data-kind=pad]')).toHaveCount(1, { timeout: 20_000 });
    await expect(page.locator('.ns-chip[data-kind=time]')).toHaveCount(1, { timeout: 20_000 });
    // at the end it rests again
    await expect.poll(() => js(page, 'NOVA.state+":"+!!NOVA.demo'), { timeout: 120_000 }).toBe('resting:false');
    // What Nova AI did lists both calls in the kinds' own words
    const said = await js<string[]>(page, 'ND.talks.flatMap(t=>t.items).flatMap(u=>u.tools||[]).map(x=>x.label)');
    expect(said).toContain('Pad: added 1');
    expect(said).toContain('Time: timer 10 min');
    // the demo's end never calls nsTalkEnded, so both chips are still there; the timer is live and the to-do stays in the pad
    await expect(page.locator('.ns-chip[data-kind=time]')).toHaveCount(1);
    expect(await js<number>(page, 'PAD.items.length')).toBeGreaterThanOrEqual(1);
    // slice 4's error and What Claude did steps opened their cards (the error card is 660 px wide, over Nova AI's middle):
    // fold them so the click reaches Nova AI
    await expect(page.locator('.ns-chip[data-kind=error]')).toHaveCount(1);
    await expect(page.locator('.ns-chip[data-kind=claude]')).toHaveCount(1);
    // slice 5's plan and command steps leave both cards in review for the visitor's click; nothing ran
    await expect(page.locator('.ns-chip[data-kind=plan]')).toHaveCount(1);
    await expect(page.locator('.ns-chip[data-kind=command]')).toHaveCount(1);
    expect(await js(page, 'PL.x?.state+":"+CM.x?.state')).toBe('review:review');
    await js(page, 'nsFoldLoose();true');
    await expect(page.locator('.ns-card')).toHaveCount(0);
    // a click while it plays stops it
    await page.mouse.click(m.x, m.y);
    await expect.poll(() => js(page, 'NOVA.state')).toBe('listening');
    await page.mouse.click(m.x, m.y);
    expect(await js(page, 'NOVA.state+":"+!!NOVA.demo')).toBe('resting:false');
    await expect(page.locator('#nova .nova-cap.on')).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("the demo talk shows a web answer and the news; a second play leaves one answer and six stories", async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, 'typeof NOVA==="object"&&NOVA.ready')).toBe(true);
    // no sample link is ever opened: count window.open calls
    await js(page, 'window.__opens=0;window.open=()=>{window.__opens++;return null;};if(NOVA.demo)novaDemo();SET.nova=true;novaShow(true);novaFlyEnd();true');
    const play = async () => {
      await js(page, 'novaDemo();true');
      // step through the script: each step ends at once (bounded by the script's own length, which grows with each slice)
      const steps = await js<number>(page, 'NOVA_DEMO.length');
      for (let i = 0; i < steps + 5; i++) {
        const at = await js<number>(page, 'NOVA.demo?(NOVA.demo.end=0,NOVA.demo.i):-9');
        if (at === -9) break;
        await expect.poll(() => js<number>(page, 'NOVA.demo?NOVA.demo.i:-9')).not.toBe(at);
      }
      expect(await js(page, 'NOVA.demo')).toBeNull();
    };
    await play();
    // the web answer: its card shows the sample's three sources and the Google Search line
    await expect(page.locator('.ns-chip[data-kind=web]')).toHaveCount(1);
    expect(await js<number>(page, 'ANS.list.length')).toBe(1);
    expect(await js<number>(page, 'NEWS.list.length')).toBe(6);
    // a sample story has no uri and no link: newsLinkNow answers null for every one
    expect(await js<boolean>(page, 'NEWS.list.every(s=>!s.uri&&newsLinkNow(s)===null)')).toBe(true);
    await js(page, 'nsOpen("web");webSelect("a",ANS.list[0].id);true');
    const card = page.locator('.ns-card[data-kind=web]');
    await expect(card.locator('.ns-an-s li')).toHaveCount(3);
    await expect(card.locator('.ns-an-g')).toContainText('Google Search');
    // the news: the sample stories have no link, so Open in browser is disabled
    await js(page, 'webSelect("n",NEWS.list[0].id);true');
    await expect(page.locator('.ns-card[data-kind=web] .ns-nw-open')).toBeDisabled();
    // What Nova AI did lists both calls in the kinds' own words
    const said = await js<string[]>(page, 'ND.talks.flatMap(t=>t.items).flatMap(u=>u.tools||[]).map(x=>x.label)');
    expect(said).toContain('Web answer');
    expect(said).toContain('News: 6 stories');
    // a second play replaces the demo's answer and stories, never piles them up
    await play();
    expect(await js<number>(page, 'ANS.list.length')).toBe(1);
    expect(await js<number>(page, 'NEWS.list.length')).toBe(6);
    expect(await js<number>(page, 'window.__opens')).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });
});
