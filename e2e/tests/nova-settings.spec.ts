import type { Page } from '@playwright/test';
import { pageSource } from '../fixtures/page';
import { expect, test } from '../fixtures';

/**
 * Settings > Nova, round 44 A (mockups/round44 a-one-page): one page in place of Nova and Google AI keys, picks that wait
 * for Apply, and a quicker Play with a loading state.
 *
 * - The draft (NOVA.edit, novaDraft, novaChanged): voice, personality, humor, own words, microphone, speaker, wake, show
 *   and captions change only the draft; a picked row says "Not applied yet", the one in use "In use"; the bar says
 *   "N changes not applied" with the list, Discard and Apply; "Applied" for a moment after.
 * - Closing Settings with changes asks Apply, Discard or Keep editing: the X, Esc, the scrim, the Settings button and the app closing
 *   (confirmUnsavedAll). Nova's close_panel answers that there are changes and leaves Settings open. Another section keeps
 *   the draft, with a dot by Nova in the side list.
 * - Acting at once: Nova's head switch and the key actions (Remove asks in its own row).
 * - Play: loading within the press, then playing, then idle; a second press stops. The app keeps a played sample in
 *   Rust (sandbox mode: 300 ms "fetch" and a second of silence), so a replay answers "hit" with no request; a pick warms
 *   the draft's sample ahead (nova_sample_warm). The demo plays nothing and fakes the same states.
 * - The old Google AI keys section is gone: every way there opens Nova with its keys group open.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const voice = (page: Page, id: string) => page.locator(`.prefs [data-nv-v="${id}"]`);
const persona = (page: Page, id: string) => page.locator(`.prefs [data-nv-p="${id}"]`);
const humor = (page: Page, n: number) => page.locator(`.prefs [data-nv-h="${n}"]`);
const bar = (page: Page) => page.locator('.prefs .nv-ab');
const dlg = (page: Page) => page.locator('.prefs .nv-dlg');
const keysFold = (page: Page) => page.locator('.prefs [data-nv-fold=keys]');

async function openNova(page: Page) {
  await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova');
  await expect(page.locator('.prefs [data-nv=cols]')).not.toHaveClass(/\bwait\b/);
}
/** A voice that is not the one in use. */
const otherVoice = (page: Page) => js<string>(page, "novaVoiceList().find(v=>v.id!==novaInUse().voice).id");
const otherPersona = (page: Page) => js<string>(page, "['coach','butler'].find(p=>p!==novaInUse().persona)");

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];

bodies.push(['a pick is a draft: marks, the bar and its list, Discard puts everything back', async (page, errors) => {
  await openNova(page);
  const v = await otherVoice(page);
  const used = await js<string>(page, 'novaInUse().voice');
  await expect(bar(page)).not.toHaveClass(/\bon\b/);
  await voice(page, v).locator('.pick').click();
  await expect(voice(page, v)).toHaveClass(/\bpick\b/);
  await expect(voice(page, v).locator('[data-nv-mk]')).toHaveText('Not applied yet');
  await expect(voice(page, used).locator('[data-nv-mk]')).toHaveText('In use');
  await humor(page, 3).click();
  const wasHumor = await js<number>(page, 'novaInUse().humor');
  const n = wasHumor === 3 ? 1 : 2;
  await expect(bar(page)).toHaveClass(/\bon\b/);
  await expect(bar(page).locator('[data-nv-abt]')).toHaveText(`${n} ${n === 1 ? 'change' : 'changes'} not applied`);
  await expect(bar(page).locator('[data-nv-abs]')).toContainText('Voice ');
  // the groups with changes get a dot, the side list too
  await expect(page.locator('.prefs [data-nv-dot=voice]')).toHaveClass(/\bhas\b/);
  await expect(page.locator('.prefs .pf-it[data-sec=nova] .nd')).toHaveClass(/\bdraft\b/);
  // the switches of the lower groups are drafts too
  await js(page, "novaFoldGo('board');true");
  await page.locator('.prefs [data-sw=novaCaps]').click();
  await expect(page.locator('.prefs [data-sw=novaCaps]')).toHaveAttribute('aria-checked', 'false');
  expect(await js(page, 'SET.novaCaps')).toBe(true);
  await expect(page.locator('.prefs [data-nv-row=caps] [data-nv-mk]')).toHaveText('Not applied yet');
  // another section keeps the draft (no question), the dot says so
  await js(page, "pfShow('appearance',false);true");
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator('.prefs .pf-it[data-sec=nova] .nd')).toHaveClass(/\bdraft\b/);
  await js(page, "pfShow('nova',false);true");
  expect(await js<string[]>(page, 'novaChanged()')).toContain('caps');
  // Discard: everything shows what is in use again, nothing was saved
  await page.locator('.prefs [data-act=nova-discard]').click();
  expect(await js(page, 'novaChanged()')).toEqual([]);
  await expect(bar(page)).not.toHaveClass(/\bon\b/);
  await expect(voice(page, used)).toHaveClass(/\buse\b/);
  await expect(voice(page, v)).not.toHaveClass(/\bpick\b/);
  await expect(page.locator('.prefs [data-sw=novaCaps]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.prefs .pf-it[data-sec=nova] .nd')).not.toHaveClass(/\bdraft\b/);
  // no dashes or emojis on the page, the folded groups too (textContent reads hidden text)
  expect(await js<string>(page, "document.querySelector('.prefs .pf-body').textContent")).not.toMatch(/[–—\u{1F300}-\u{1FAFF}]/u);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['Apply saves the draft in one go, says Applied, and the marks follow', async (page, errors, w) => {
  await openNova(page);
  const before = await js<{ voice: string; persona: string }>(page, 'novaInUse()');
  const v = await otherVoice(page);
  const p = await otherPersona(page);
  await voice(page, v).locator('.pick').click();
  await persona(page, p).click();
  await js(page, "window.__saves=0;window.__nps0=desktop?.helm?.novaPrefsSet;if(window.__nps0)desktop.helm.novaPrefsSet=x=>{__saves++;return __nps0(x)};true");
  try {
    await page.locator('.prefs [data-act=nova-apply]').click();
    await expect(bar(page).locator('[data-nv-abt]')).toHaveText('Applied');
    await expect(voice(page, v)).toHaveClass(/\buse\b/);
    await expect(voice(page, v).locator('[data-nv-mk]')).toHaveText('In use');
    await expect(persona(page, p)).toHaveClass(/\buse\b/);
    expect(await js(page, 'novaChanged()')).toEqual([]);
    // the bar goes after a moment
    await expect(bar(page)).not.toHaveClass(/\bon\b/, { timeout: 5_000 });
    if (w === 'app') {
      expect(await js(page, '__saves')).toBe(1);
      await expect.poll(() => js(page, 'desktop.helm.novaPrefsGet().then(p=>[p.voice,p.persona])')).toEqual([v, p]);
    } else {
      expect(await js(page, "store.get('canvas-terminal-nova-prefs')")).toMatchObject({ voice: v, persona: p });
    }
    // the log names the fields, never a voice or a persona
    expect(await js<boolean>(page, `log.text().includes('applied')&&!log.text().includes(${JSON.stringify(v)})`)).toBe(true);
  } finally {
    await js(page, "if(window.__nps0)desktop.helm.novaPrefsSet=__nps0;delete window.__nps0;closePrefs(true);true");
    await js(page, `novaSet(${JSON.stringify({ voice: before.voice, persona: before.persona })});novaPrefsFlush().then(()=>true)`);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['closing with changes asks: X, Esc, the scrim and the Settings button; Keep editing, Discard and Apply do what they say', async (page, errors) => {
  await openNova(page);
  const pick = async () => {
    await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
    expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
  };
  await pick();
  // the X: the question lists the change
  await page.locator('.prefs [data-close]').click();
  await expect(dlg(page)).toBeVisible();
  await expect(dlg(page).locator('h3')).toHaveText('Apply your changes to Nova?');
  await expect(dlg(page)).toContainText('1 change is not applied yet.');
  await expect(dlg(page).locator('li')).toContainText('Humor: ');
  // Keep editing: still open, still a draft
  await dlg(page).locator('[data-act=nv-dlg-keep]').click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator('.prefs.on')).toBeVisible();
  expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
  // Esc asks; Esc in the question keeps editing
  await js(page, 'document.activeElement?.blur();true');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator('.prefs.on')).toBeVisible();
  // the scrim asks; Discard closes and drops the draft
  await js(page, "document.querySelector('.pf-scrim').click();true");
  await expect(dlg(page)).toBeVisible();
  await dlg(page).locator('[data-act=nv-dlg-discard]').click();
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(await js(page, 'novaChanged()')).toEqual([]);
  // the Settings button (togglePrefs) asks too; Apply applies and closes
  await openNova(page);
  const had = await js<number>(page, 'novaInUse().humor');
  await pick();
  const want = await js<number>(page, 'novaDraft().humor');
  await js(page, 'togglePrefs();true');
  await expect(dlg(page)).toBeVisible();
  await dlg(page).locator('[data-act=nv-dlg-apply]').click();
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(await js(page, 'novaInUse().humor')).toBe(want);
  // the humor in use goes back, so later tests start from the same place
  await js(page, `novaSet({humor:${had}});novaPrefsFlush().then(()=>true)`);
  // without changes nothing asks
  await openNova(page);
  await page.locator('.prefs [data-close]').click();
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

bodies.push(["Nova's close_panel leaves Settings open while it has changes; the app closing asks the same question", async (page, errors) => {
  await openNova(page);
  await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
  const r = await js<{ error?: string }>(page, "novaRunTool('close_panel',{what:'settings'})");
  expect(r.error).toContain('not applied');
  await expect(page.locator('.prefs.on')).toBeVisible();
  // the app closing (confirmUnsavedAll): Keep editing keeps Helm open
  const keep = js<boolean>(page, 'window.__cu=confirmUnsavedAll()');
  await expect(dlg(page)).toBeVisible();
  await dlg(page).locator('[data-act=nv-dlg-keep]').click();
  expect(await keep).toBe(false);
  expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
  // ...Discard lets it close
  const go = js<boolean>(page, 'confirmUnsavedAll()');
  await expect(dlg(page)).toBeVisible();
  await dlg(page).locator('[data-act=nv-dlg-discard]').click();
  expect(await go).toBe(true);
  expect(await js(page, 'novaChanged()')).toEqual([]);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['a close the user did not make keeps the draft: one toast, the next open shows it with the bar, the app closing still asks', async (page, errors) => {
  await openNova(page);
  await js(page, 'NOVA.keptSaid=false;window.__tap=[];TOAST_TAPS.add(__tap);true');
  try {
    await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
    const want = await js<number>(page, 'novaDraft().humor');
    const inUse = await js<number>(page, 'novaInUse().humor');
    // the Control center (or Ship, What's new, the tour, a question, Nova's actions) closes Settings: no question
    await js(page, 'closePrefs(true);true');
    await expect(page.locator('.prefs')).toHaveCount(0);
    await expect(dlg(page)).toHaveCount(0);
    expect(await js(page, 'novaDraft().humor')).toBe(want);
    expect(await js(page, 'novaInUse().humor')).toBe(inUse);
    const kept = 'Nova settings have changes not applied. Open Settings to apply them.';
    expect(await js<string[]>(page, '__tap')).toEqual([kept]);
    // reopening (from any section) shows Nova with the draft and the Apply bar
    await js(page, "PF.last='appearance';openPrefs();true");
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova');
    await expect(bar(page)).toHaveClass(/\bon\b/);
    await expect(humor(page, want)).toHaveAttribute('aria-pressed', 'true');
    // a second forced close of the same draft: no second toast
    await js(page, 'closePrefs(true);true');
    expect(await js<string[]>(page, '__tap')).toEqual([kept]);
    // the app closing with Settings closed still asks: Settings opens at Nova with the question
    const go = js<boolean>(page, 'confirmUnsavedAll()');
    await expect(dlg(page)).toBeVisible();
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova');
    await dlg(page).locator('[data-act=nv-dlg-discard]').click();
    expect(await go).toBe(true);
    expect(await js(page, 'novaChanged()')).toEqual([]);
  } finally {
    await js(page, 'TOAST_TAPS.delete(__tap);delete window.__tap;novaDiscard();closePrefs(true);true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['key actions act at once and are not part of Apply; Remove asks in its row', async (page, errors, w) => {
  await openNova(page);
  if (w === 'app') await js(page, "desktop.helm.novaKeyAdd('Main','ok-1234').then(()=>desktop.helm.novaKeyAdd('Spare','ok-5678')).then(()=>pfNovaKeys()).then(()=>true)");
  else await js(page, "NOVA.keys=[...NOVA_DEMO_KEYS(),{id:'demo-spare',label:'Spare',last4:'5678',missing:false}];novaKeysPaint();true");
  await js(page, "novaFoldGo('keys');true");
  const rows = keysFold(page).locator('[data-nova-id]');
  await expect(rows).toHaveCount(2);
  const [first, second] = await rows.locator('.lb').allTextContents();
  // a draft beside: key actions leave it alone and need no Apply
  await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
  // up: the second key goes first, at once
  await rows.nth(1).locator('[data-act=nova-up]').click();
  await expect(rows.first()).toContainText(second.slice(0, 5));
  await expect(rows.first().locator('.nv-pos')).toHaveText('used first');
  await expect(rows.first().locator('[data-act=nova-up]')).toBeDisabled();
  if (w === 'app') expect((await js<{ label: string }[]>(page, 'desktop.helm.novaKeys()')).map((k) => k.label)).toEqual(['Spare', 'Main']);
  // remove: asks in the row, Remove removes it at once
  await rows.first().locator('[data-act=nova-rm]').click();
  await expect(keysFold(page).locator('.nv-krow.confirm')).toContainText('Remove "Spare"?');
  await keysFold(page).locator('[data-act=nova-rm-yes]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(first.slice(0, 4));
  if (w === 'app') expect(await js<unknown[]>(page, 'desktop.helm.novaKeys()')).toHaveLength(1);
  // the strip counts the keys; the draft is still there
  await expect(page.locator('.prefs [data-nv-goto=keys]')).toHaveText('1 key');
  expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
  if (w === 'app') await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
  else await js(page, 'NOVA.keys=NOVA_DEMO_KEYS();true');
  await js(page, 'novaDiscard();closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['every way to the old Google AI keys section opens Nova with its keys in view; the search finds keys under Nova', async (page, errors) => {
  // a stored last section "novakeys" is Nova now
  await js(page, "closePrefs(true);PF.last='novakeys';openPrefs();true");
  await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova');
  await expect(keysFold(page)).toHaveClass(/\bopen\b/);
  await expect(page.locator('.prefs .pf-it[data-sec=novakeys]')).toHaveCount(0);
  // novaKeysOpen (no key, ENOKEY, a refused key) with Settings closed and with Nova already open
  await js(page, "novaFold('keys',false);closePrefs(true);novaKeysOpen();true");
  await expect(keysFold(page)).toHaveClass(/\bopen\b/);
  await js(page, "novaFold('keys',false);novaKeysOpen();true");
  await expect(keysFold(page)).toHaveClass(/\bopen\b/);
  await expect(page.locator('.prefs [data-nv-fh=keys]')).toBeFocused();
  // one lower group open at a time
  await js(page, "novaFoldGo('usage');true");
  await expect(keysFold(page)).not.toHaveClass(/\bopen\b/);
  // the search: key words find Nova
  await js(page, "pfShow('appearance',false);true");
  await page.locator('.prefs [data-navq]').fill('credential manager');
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova');
  await page.locator('.prefs [data-navq]').fill('');
  // texts that named the section name Nova now
  expect(pageSource()).not.toMatch(/Settings &gt; Google AI keys|Settings > Google AI keys/);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

/* ---- Tell me when it is done (plan slice 3, Task 7): what happens when a Claude session finishes, the chime, do not
   disturb and quiet hours; draft fields like the others, Apply writes them to SET ---- */
const tellFold = (page: Page) => page.locator('.prefs [data-nv-fold=tell]');
const tellSel = (page: Page, k: string) => page.locator(`.prefs select[data-nv-sel="${k}"]`);
/** The tell me settings back to their defaults, saved. */
const tellReset = (page: Page) =>
  js(page, "Object.assign(SET,{novaDone:'chime',novaChime:true,novaDnd:false,novaQuiet:false,novaQFrom:'22:00',novaQTo:'07:00'});store.set('canvas-terminal-settings',SET);true");
const toastNow = (page: Page) => js<string>(page, "document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''");

bodies.push(['Settings > Nova has the tell me fold with its rows and summary', async (page, errors) => {
  await tellReset(page);
  await openNova(page);
  try {
    // after On the board, folded, with its summary
    expect(await js<string[]>(page, "[...document.querySelectorAll('.prefs .nv-low [data-nv-fold]')].map(e=>e.dataset.nvFold)")).toEqual(['listen', 'board', 'tell', 'keys', 'usage']);
    await expect(tellFold(page).locator('.ft')).toHaveText('Tell me when it is done');
    await expect(tellFold(page).locator('[data-nv-sum=tell]')).toHaveText('Chime and glow');
    await js(page, "novaFoldGo('tell');true");
    await expect(tellFold(page)).toHaveClass(/\bopen\b/);
    // the rows and their words
    const labels = await js<string[]>(page, "[...document.querySelectorAll('.prefs [data-nv-fold=tell] [data-nv-row]')].map(r=>r.dataset.nvRow+':'+r.querySelector('.lb').firstChild.textContent)");
    expect(labels).toEqual(['done:When a Claude session finishes', 'chime:Chime', 'dnd:Do not disturb', 'quiet:Quiet hours', 'qfrom:From', 'qto:To']);
    const fold = tellFold(page);
    await expect(fold.locator('[data-nv-row=done] small')).toHaveText('In a talk Nova says it, unless this is Nothing. Speak outside a talk uses one Gemini request each time.');
    await expect(fold.locator('[data-nv-row=chime] small')).toHaveText('For timers, reminders and finished sessions');
    await expect(fold.locator('[data-nv-row=dnd] small')).toHaveText('No chime and no voice. The glow and the digest stay.');
    await expect(fold.locator('[data-nv-row=quiet] small')).toHaveText('No chime and no voice between these times.');
    // due timers and reminders are said aloud outside a talk too, one Gemini request each time
    await expect(fold).toContainText('Outside a talk each time uses one Gemini request.');
    // the choices; the chime row carries its key
    expect(await tellSel(page, 'done').evaluate((s: HTMLSelectElement) => [...s.options].map((o) => o.value + ':' + o.textContent))).toEqual(['chime:Chime and glow', 'speak:Speak', 'off:Nothing']);
    await expect(tellSel(page, 'done')).toHaveAttribute('aria-label', 'When a Claude session finishes');
    await expect(fold.locator('[data-nv-row=chime] .lb')).toHaveAttribute('data-key', 'nova.chime');
    const times = await tellSel(page, 'qfrom').evaluate((s: HTMLSelectElement) => [...s.options].map((o) => o.value));
    expect(times.length).toBe(48);
    expect([times[0], times[1], times[47]]).toEqual(['00:00', '00:30', '23:30']);
    await expect(tellSel(page, 'qfrom')).toHaveValue('22:00');
    await expect(tellSel(page, 'qto')).toHaveValue('07:00');
    await expect(tellSel(page, 'qfrom')).toHaveAttribute('aria-label', 'Quiet hours from');
    await expect(tellSel(page, 'qto')).toHaveAttribute('aria-label', 'Quiet hours to');
    // the selects wait for the switch; the switches are drafts
    await expect(tellSel(page, 'qfrom')).toBeDisabled();
    await expect(tellSel(page, 'qto')).toBeDisabled();
    await page.locator('.prefs [data-sw=novaQuiet]').click();
    await expect(page.locator('.prefs [data-sw=novaQuiet]')).toHaveAttribute('aria-checked', 'true');
    await expect(tellSel(page, 'qfrom')).toBeEnabled();
    expect(await js(page, 'SET.novaQuiet')).toBe(false);
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText('Chime and glow, quiet 22:00 to 07:00');
    await expect(page.locator('.prefs [data-nv-dot=tell]')).toHaveClass(/\bhas\b/);
    await expect(fold.locator('[data-nv-row=quiet] [data-nv-mk]')).toHaveText('Not applied yet');
    await page.locator('.prefs [data-sw=novaDnd]').click();
    await tellSel(page, 'done').selectOption('speak');
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText('Speak, do not disturb, quiet 22:00 to 07:00');
    expect(await js<string[]>(page, 'novaChanged()')).toEqual(['done', 'dnd', 'quiet']);
    // the Apply bar: a colon after the Finished label
    await expect(page.locator('.prefs .nv-ab [data-nv-abs]')).toHaveText('When a Claude session finishes: speak, Do not disturb on, Quiet hours on');
    // From and To the same: never quiet, and the summary says so
    await tellSel(page, 'qto').selectOption('22:00');
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText('Speak, do not disturb, quiet hours off (same times)');
    await tellSel(page, 'qto').selectOption('07:00');
    // the chime switch is a draft too
    await page.locator('.prefs [data-sw=novaChime]').click();
    await expect(page.locator('.prefs [data-sw=novaChime]')).toHaveAttribute('aria-checked', 'false');
    expect(await js(page, 'SET.novaChime')).toBe(true);
    // Discard puts them back
    await page.locator('.prefs [data-act=nova-discard]').click();
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText('Chime and glow');
    await expect(tellSel(page, 'qfrom')).toBeDisabled();
    expect(await js<string>(page, "document.querySelector('.prefs [data-nv-fold=tell]').textContent")).not.toMatch(/[–—\u{1F300}-\u{1FAFF}]/u);
  } finally {
    await js(page, 'novaDiscard();closePrefs(true);true');
    await tellReset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the quiet hours selects apply through the change handler', async (page, errors) => {
  await tellReset(page);
  await openNova(page);
  try {
    await js(page, "novaFoldGo('tell');true");
    await page.locator('.prefs [data-sw=novaQuiet]').click();
    await tellSel(page, 'qfrom').selectOption('23:00');
    await tellSel(page, 'qto').selectOption('06:30');
    expect(await js<object>(page, '({...NOVA.edit})')).toMatchObject({ quiet: true, qfrom: '23:00', qto: '06:30' });
    expect(await js(page, 'SET.novaQFrom')).toBe('22:00');
    await page.locator('.prefs [data-act=nova-apply]').click();
    await expect(bar(page).locator('[data-nv-abt]')).toHaveText('Applied');
    expect(await js<object>(page, '[SET.novaQuiet,SET.novaQFrom,SET.novaQTo]')).toEqual([true, '23:00', '06:30']);
    expect(await js<object>(page, "store.get('canvas-terminal-settings')")).toMatchObject({ novaQuiet: true, novaQFrom: '23:00', novaQTo: '06:30' });
    expect(await js(page, 'novaChanged()')).toEqual([]);
  } finally {
    await js(page, 'novaDiscard();closePrefs(true);true');
    await tellReset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the chime key toggles the chime from a terminal and says so', async (page, errors) => {
  await tellReset(page);
  try {
    await js(page, 'closePrefs(true);true');
    expect(await js<string>(page, "hkSub('nova.chime')")).toBe('Ctrl+Shift+;');
    await js(page, "tiles.find(t=>t.kind==='term').term.focus();true");
    expect(await js<boolean>(page, "!!document.activeElement.closest('.xterm')")).toBe(true);
    await page.keyboard.press('Control+Shift+Semicolon');
    await expect.poll(() => js(page, 'SET.novaChime')).toBe(false);
    expect(await toastNow(page)).toBe('Chime off');
    expect(await js<boolean>(page, "store.get('canvas-terminal-settings').novaChime")).toBe(false);
    await page.keyboard.press('Control+Shift+Semicolon');
    await expect.poll(() => js(page, 'SET.novaChime')).toBe(true);
    expect(await toastNow(page)).toBe('Chime on');
    // Nova runs it too and says where it left it
    expect(await js<string>(page, "NOVA_NOW['nova.chime']()")).toBe('The chime is on.');
    expect(await js<boolean>(page, "NOVA_RARE.has('nova.chime')&&!Object.hasOwn(NOVA_WHY,'nova.chime')")).toBe(true);
  } finally {
    await tellReset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the key while a Settings draft is open is not undone by Apply', async (page, errors) => {
  await tellReset(page);
  await openNova(page);
  try {
    await js(page, "novaFoldGo('tell');true");
    await page.locator('.prefs [data-sw=novaDnd]').click();
    await page.locator('.prefs [data-sw=novaChime]').click();
    expect(await js<string[]>(page, 'novaChanged()')).toEqual(['chime', 'dnd']);
    // a close the user did not make keeps the draft; the key works with Settings closed
    await js(page, "closePrefs(true);tiles.find(t=>t.kind==='term').term.focus();true");
    await page.keyboard.press('Control+Shift+Semicolon');
    await expect.poll(() => js(page, 'SET.novaChime')).toBe(false);
    // the key took the chime out of the draft
    expect(await js<string[]>(page, 'novaChanged()')).toEqual(['dnd']);
    await page.keyboard.press('Control+Shift+Semicolon');
    await expect.poll(() => js(page, 'SET.novaChime')).toBe(true);
    await js(page, "openPrefs();pfShow('nova',false);true");
    await page.locator('.prefs [data-act=nova-apply]').click();
    await expect(bar(page).locator('[data-nv-abt]')).toHaveText('Applied');
    expect(await js<object>(page, '[SET.novaChime,SET.novaDnd]')).toEqual([true, true]);
  } finally {
    await js(page, 'novaDiscard();closePrefs(true);true');
    await tellReset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe('Settings > Nova, one page with Apply (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => {
    await expect.poll(() => js<boolean>(app.page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await body(app.page, app.consoleErrors, 'app');
  });

  test('the mode applies with the draft and stays after a restart', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await tellReset(page);
    try {
      await openNova(page);
      await js(page, "novaFoldGo('tell');true");
      await tellSel(page, 'done').selectOption('speak');
      expect(await js(page, 'SET.novaDone')).toBe('chime');
      expect(await js(page, 'dgDone()')).toBe('chime');
      await page.locator('.prefs [data-act=nova-apply]').click();
      await expect(bar(page).locator('[data-nv-abt]')).toHaveText('Applied');
      expect(await js(page, 'dgDone()')).toBe('speak');
      await js(page, 'closePrefs(true);true');
      await page.reload({ waitUntil: 'load' });
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof dgDone==="function"'), { timeout: 30_000 }).toBe(true);
      expect(await js(page, 'SET.novaDone')).toBe('speak');
      expect(await js(page, 'dgDone()')).toBe('speak');
    } finally {
      await tellReset(page);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('Play: loading at once, then playing, then idle; a replay is kept and makes no request; a pick warms its sample', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await js(page, "desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>desktop.helm.novaKeyAdd('Main','ok-1234')).then(()=>true)");
    await js(page, "NOVA.lang='en';true");
    try {
      await openNova(page);
      await expect.poll(() => js(page, 'NOVA.keys?.length')).toBe(1);
      const v = await js<string>(page, "novaVoiceList().find(v=>v.id!==novaInUse().voice&&v.id!=='kore').id");
      const row = voice(page, v);
      // the press shows loading in the same frame (the sandbox "fetches" for 300 ms)
      const st = await js<string>(page, `(()=>{document.querySelector('.prefs [data-nv-v="${v}"] [data-act=nova-play]').click();return document.querySelector('.prefs [data-nv-v="${v}"]').dataset.ps})()`);
      expect(st).toBe('loading');
      await expect(row).toHaveAttribute('data-ps', 'playing');
      await expect(row).not.toHaveAttribute('data-ps', /./, { timeout: 10_000 });
      expect(await js(page, 'NOVA.lastCache')).toBe('miss');
      // the replay: kept, so it plays with no request (Rust answers hit)
      await row.locator('[data-act=nova-play]').click();
      await expect(row).toHaveAttribute('data-ps', 'playing');
      await expect(row).not.toHaveAttribute('data-ps', /./, { timeout: 10_000 });
      expect(await js(page, 'NOVA.lastCache')).toBe('hit');
      // a second press stops it; another voice stops the first
      await row.locator('[data-act=nova-play]').click();
      await expect(row).toHaveAttribute('data-ps', /loading|playing/);
      await row.locator('[data-act=nova-play]').click();
      await expect(row).not.toHaveAttribute('data-ps', /./);
      await row.locator('[data-act=nova-play]').click();
      await voice(page, 'kore').locator('[data-act=nova-play]').click();
      await expect(row).not.toHaveAttribute('data-ps', /./);
      await expect(voice(page, 'kore')).toHaveAttribute('data-ps', /loading|playing/);
      await expect(voice(page, 'kore')).not.toHaveAttribute('data-ps', /./, { timeout: 10_000 });
      // a pick warms the draft's sample ahead: its Play is then a hit
      // (a warm-up of an earlier test may have left 'warmed': this pick's own answer is waited for)
      await js(page, 'NOVA.lastWarm=null;true');
      await persona(page, await otherPersona(page)).click();
      await expect.poll(() => js(page, 'NOVA.lastWarm'), { timeout: 10_000 }).toBe('warmed');
      await page.locator('.prefs [data-act=nova-hear]').click();
      await expect(page.locator('.prefs [data-act=nova-hear]')).not.toHaveAttribute('data-ps', /./, { timeout: 10_000 });
      expect(await js(page, 'NOVA.lastCache')).toBe('hit');
      // the log: cache answers and times, never a voice
      const lines = (await js<string>(page, 'log.text()')).split('\n').filter((l) => /sample/.test(l));
      expect(lines.join('\n')).toMatch(/cache/);
      expect(lines.join('\n')).not.toContain(v);
    } finally {
      await js(page, 'closePrefs(true);desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Settings > Nova, one page with Apply (demo)', { tag: ['@nova', '@settings', '@demo'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('novaDiff: only touched fields that differ, in a fixed order', async ({ preview }) => {
    const { page } = preview;
    const diff = (use: object, edit: object) => js<string[]>(page, `novaDiff(${JSON.stringify(use)},${JSON.stringify(edit)})`);
    const use = { voice: 'charon', persona: 'plain', humor: 1, custom: '', mic: null, speaker: null, wake: true, show: true, caps: true };
    expect(await diff(use, {})).toEqual([]);
    // a field set back to what is in use is no change
    expect(await diff(use, { voice: 'charon', humor: 1 })).toEqual([]);
    expect(await diff(use, { caps: false, voice: 'kore', mic: 'USB' })).toEqual(['voice', 'mic', 'caps']);
    // Default (null) picked again is no change
    expect(await diff(use, { speaker: null, custom: 'Mine.' })).toEqual(['custom']);
    // unknown fields never count
    expect(await diff(use, { size: 600 })).toEqual([]);
  });

  test('Play: loading, then playing, then idle; a replay starts at once', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'NOVA.kept=new Set();NOVA.demoHeard=true;true');
    await openNova(page);
    const row = voice(page, 'kore');
    const st = await js<string>(page, `(()=>{document.querySelector('.prefs [data-nv-v="kore"] [data-act=nova-play]').click();return document.querySelector('.prefs [data-nv-v="kore"]').dataset.ps})()`);
    expect(st).toBe('loading');
    await expect(row).toHaveAttribute('data-ps', 'playing');
    expect(await js(page, 'NOVA.lastCache')).toBe('miss');
    await row.locator('[data-act=nova-play]').click();
    await expect(row).not.toHaveAttribute('data-ps', /./);
    // kept: playing at once
    const st2 = await js<string>(page, `(()=>{document.querySelector('.prefs [data-nv-v="kore"] [data-act=nova-play]').click();return document.querySelector('.prefs [data-nv-v="kore"]').dataset.ps})()`);
    expect(st2).toBe('playing');
    expect(await js(page, 'NOVA.lastCache')).toBe('hit');
    // with no key: Play and Hear it are off, with the hint
    await js(page, 'novaPlayStop();NOVA.keys=[];novaKeysPaint();true');
    await expect(row.locator('[data-act=nova-play]')).toBeDisabled();
    await expect(page.locator('.prefs [data-act=nova-hear]')).toHaveAttribute('title', 'Samples need a Google AI key');
    await expect(page.locator('.prefs [data-nv-st=need]')).toBeVisible();
    await js(page, 'NOVA.keys=NOVA_DEMO_KEYS();closePrefs(true);true');
    expect(preview.consoleErrors).toEqual([]);
  });
});
