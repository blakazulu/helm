import type { Page } from '@playwright/test';
import { pageSource } from '../fixtures/page';
import { expect, test } from '../fixtures';

/**
 * Settings > Nova AI, round 44 A (mockups/round44 a-one-page): one page in place of Nova AI and Google AI keys, picks that wait
 * for Apply, and a quicker Play with a loading state.
 *
 * - The draft (NOVA.edit, novaDraft, novaChanged): voice, personality, humor, own words, microphone, speaker, wake, show
 *   and captions change only the draft; a picked row says "Not applied yet", the one in use "In use"; the bar says
 *   "N changes not applied" with the list, Discard and Apply; "Applied" for a moment after.
 * - Closing Settings with changes asks Apply, Discard or Keep editing: the X, Esc, the scrim, the Settings button and the app closing
 *   (confirmUnsavedAll). Nova AI's close_panel answers that there are changes and leaves Settings open. Another section keeps
 *   the draft, with a dot by Nova AI in the side list.
 * - Acting at once: Nova AI's head switch and the key actions (Remove asks in its own row).
 * - Play: loading within the press, then playing, then idle; a second press stops. The app keeps a played sample in
 *   Rust (sandbox mode: 300 ms "fetch" and a second of silence), so a replay answers "hit" with no request; a pick warms
 *   the draft's sample ahead (nova_sample_warm). The demo plays nothing and fakes the same states.
 * - The Google AI keys, Web answers and Today's Gemini use live in Settings > Nova AI keys and usage (round 69 E): every way to the
 *   keys opens it there.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const voice = (page: Page, id: string) => page.locator(`.prefs [data-nv-v="${id}"]`);
const persona = (page: Page, id: string) => page.locator(`.prefs [data-nv-p="${id}"]`);
const humor = (page: Page, n: number) => page.locator(`.prefs [data-nv-h="${n}"]`);
const bar = (page: Page) => page.locator('.prefs .nv-ab');
const dlg = (page: Page) => page.locator('.prefs .nv-dlg');
const keysFold = (page: Page) => page.locator('.prefs [data-nv=api]');

async function openNova(page: Page) {
  await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova AI');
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
  await js(page, "window.__saves=0;window.__nps0=desktop?.nova?.novaPrefsSet;if(window.__nps0)desktop.nova.novaPrefsSet=x=>{__saves++;return __nps0(x)};true");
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
      await expect.poll(() => js(page, 'desktop.nova.novaPrefsGet().then(p=>[p.voice,p.persona])')).toEqual([v, p]);
    } else {
      expect(await js(page, "store.get('canvas-terminal-nova-prefs')")).toMatchObject({ voice: v, persona: p });
    }
    // the log names the fields, never a voice or a persona
    expect(await js<boolean>(page, `log.text().includes('applied')&&!log.text().includes(${JSON.stringify(v)})`)).toBe(true);
  } finally {
    await js(page, "if(window.__nps0)desktop.nova.novaPrefsSet=__nps0;delete window.__nps0;closePrefs(true);true");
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
  await expect(dlg(page).locator('h3')).toHaveText('Apply your changes to Nova AI?');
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

bodies.push(["Nova AI's close_panel leaves Settings open while it has changes; the app closing asks the same question", async (page, errors) => {
  await openNova(page);
  await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
  const r = await js<{ error?: string }>(page, "novaRunTool('close_panel',{what:'settings'})");
  expect(r.error).toContain('not applied');
  await expect(page.locator('.prefs.on')).toBeVisible();
  // the app closing (confirmUnsavedAll): Keep editing keeps Nova open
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
    // the Control center (or Ship, What's new, the tour, a question, Nova AI's actions) closes Settings: no question
    await js(page, 'closePrefs(true);true');
    await expect(page.locator('.prefs')).toHaveCount(0);
    await expect(dlg(page)).toHaveCount(0);
    expect(await js(page, 'novaDraft().humor')).toBe(want);
    expect(await js(page, 'novaInUse().humor')).toBe(inUse);
    const kept = 'Nova AI settings have changes not applied. Open Settings to apply them.';
    expect(await js<string[]>(page, '__tap')).toEqual([kept]);
    // reopening (from any section) shows Nova AI with the draft and the Apply bar
    await js(page, "PF.last='appearance';openPrefs();true");
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova AI');
    await expect(bar(page)).toHaveClass(/\bon\b/);
    await expect(humor(page, want)).toHaveAttribute('aria-pressed', 'true');
    // a second forced close of the same draft: no second toast
    await js(page, 'closePrefs(true);true');
    expect(await js<string[]>(page, '__tap')).toEqual([kept]);
    // the app closing with Settings closed still asks: Settings opens at Nova AI with the question
    const go = js<boolean>(page, 'confirmUnsavedAll()');
    await expect(dlg(page)).toBeVisible();
    await expect(page.locator('.prefs.on .pf-head h2')).toHaveText('Nova AI');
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
  if (w === 'app') await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>desktop.nova.novaKeyAdd('Spare','ok-5678')).then(()=>pfNovaKeys()).then(()=>true)");
  else await js(page, "NOVA.keys=[...NOVA_DEMO_KEYS(),{id:'demo-spare',label:'Spare',last4:'5678',missing:false}];novaKeysPaint();true");
  // a draft beside: key actions leave it alone and need no Apply
  await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
  // the keys live in Nova AI API (round 69 E): the draft on Nova AI stays while they change
  await js(page, "pfShow('novaapi',false);true");
  const rows = keysFold(page).locator('[data-nova-id]');
  await expect(rows).toHaveCount(2);
  const [first, second] = await rows.locator('.lb').allTextContents();
  // up: the second key goes first, at once
  await rows.nth(1).locator('[data-act=nova-up]').click();
  await expect(rows.first()).toContainText(second.slice(0, 5));
  await expect(rows.first().locator('.nv-pos')).toHaveText('used first');
  await expect(rows.first().locator('[data-act=nova-up]')).toBeDisabled();
  if (w === 'app') expect((await js<{ label: string }[]>(page, 'desktop.nova.novaKeys()')).map((k) => k.label)).toEqual(['Spare', 'Main']);
  // remove: asks in the row, Remove removes it at once
  await rows.first().locator('[data-act=nova-rm]').click();
  await expect(keysFold(page).locator('.nv-krow.confirm')).toContainText('Remove "Spare"?');
  await keysFold(page).locator('[data-act=nova-rm-yes]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(first.slice(0, 4));
  if (w === 'app') expect(await js<unknown[]>(page, 'desktop.nova.novaKeys()')).toHaveLength(1);
  // the strip on Nova AI counts the keys; the draft is still there
  await js(page, "pfShow('nova',false);true");
  await expect(page.locator('.prefs [data-nv-goto=keys]')).toHaveText('1 key');
  expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
  if (w === 'app') await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
  else await js(page, 'NOVA.keys=NOVA_DEMO_KEYS();true');
  await js(page, 'novaDiscard();closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

/* ---- Tell me when it is done (plan slice 3, Task 7): what happens when a Claude session finishes, the chime, do not
   disturb and quiet hours; draft fields like the others, Apply writes them to SET ---- */
const tellFold = (page: Page) => page.locator('.prefs [data-nv-fold=tell]');
const tellSel = (page: Page, k: string) => page.locator(`.prefs select[data-nv-sel="${k}"]`);
/** The tell me settings back to their defaults, saved. */
const tellReset = (page: Page) =>
  js(page, "for(const k of ['novaTellDone','novaTellFail','novaTellAsk','novaTellCi','novaTellTime'])delete SET[k];Object.assign(SET,{novaDone:'chime',novaChime:true,novaDnd:false,novaQuiet:false,novaQFrom:'22:00',novaQTo:'07:00'});store.set('canvas-terminal-settings',SET);true");
/** Round 70 A: an event's segmented choice (Nothing, Chime, Speak). */
const seg = (page: Page, k: string, v: string) => page.locator(`.prefs [data-nv-tell="${k}"][data-v="${v}"]`);
const segOn = (page: Page, k: string) => js<string>(page, `document.querySelector('.prefs [data-nv-tell="${k}"][aria-pressed=true]')?.dataset.v||''`);
const toastNow = (page: Page) => js<string>(page, "document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''");

bodies.push(['Settings > Nova AI has the tell me fold with its rows and summary', async (page, errors) => {
  await tellReset(page);
  await openNova(page);
  try {
    // after On the board, folded, with its summary
    expect(await js<string[]>(page, "[...document.querySelectorAll('.prefs .nv-low [data-nv-fold]')].map(e=>e.dataset.nvFold)")).toEqual(['listen', 'board', 'tell', 'memory']);
    await expect(tellFold(page).locator('.ft')).toHaveText('Tell me when it is done');
    const DEF = 'Speak: needs you, timers and reminders. Chime: failed';
    await expect(tellFold(page).locator('[data-nv-sum=tell]')).toHaveText(DEF);
    await js(page, "novaFoldGo('tell');true");
    await expect(tellFold(page)).toHaveClass(/\bopen\b/);
    // round 70 A (the user, 2026-12-13): one choice per event, then the chime, do not disturb and quiet hours
    const rows = await js<string[]>(page, "[...document.querySelectorAll('.prefs [data-nv-fold=tell] [data-nv-row]')].map(r=>r.dataset.nvRow+':'+(r.querySelector('.nv-ev')||r.querySelector('.lb').firstChild).textContent)");
    expect(rows).toEqual(['tellDone:Claude finished', 'tellFail:Claude failed', 'tellAsk:Claude needs you', 'tellCi:CI and deploys', 'tellTime:Timers and reminders',
      'chime:Chime', 'dnd:Do not disturb', 'quiet:Quiet hours', 'qfrom:From', 'qto:To']);
    const fold = tellFold(page);
    await expect(fold.locator('.nv-sec').first()).toHaveText('What Nova AI tells you');
    const subs = await js<string[]>(page, "['tellDone','tellFail','tellAsk','tellCi','tellTime'].map(k=>document.querySelector(`.prefs [data-nv-row=${k}] small`).textContent)");
    expect(subs).toEqual(['A Claude window is done with its turn.', 'A Claude window stopped on an error.', 'It asks a question or wants your approval.', 'A check or a deploy of a project ends.', 'One of yours comes due.']);
    const dots = await js<string[]>(page, "['tellDone','tellFail','tellAsk','tellCi','tellTime'].map(k=>document.querySelector(`.prefs [data-nv-row=${k}] .nv-evd`).style.getPropertyValue('--c'))");
    expect(dots).toEqual(['var(--green)', 'var(--red)', 'var(--orange)', 'var(--blue)', 'var(--yellow)']);
    // each event: Nothing, Chime, Speak, the one in use pressed (an untouched install: the defaults, the user 2026-12-13)
    expect(await js<string[]>(page, "[...document.querySelectorAll('.prefs [data-nv-row=tellDone] [data-nv-tell]')].map(b=>b.dataset.v+':'+b.textContent)")).toEqual(['off:Nothing', 'chime:Chime', 'speak:Speak']);
    await expect(fold.locator('[data-nv-row=tellDone] .nv-seg')).toHaveAttribute('aria-label', 'Claude finished');
    expect([await segOn(page, 'tellDone'), await segOn(page, 'tellFail'), await segOn(page, 'tellAsk'), await segOn(page, 'tellCi'), await segOn(page, 'tellTime')]).toEqual(['off', 'chime', 'speak', 'off', 'speak']);
    await expect(fold.locator('.nv-note').first()).toHaveText('Chime: a sound and a glow. Speak: the chime, and Nova AI says it. Everything still shows in While you were away.');
    await expect(fold).toContainText('Speak outside a talk uses one Gemini request each time.');
    await expect(fold.locator('[data-nv-row=chime] small')).toHaveText('Turns every chime on or off');
    await expect(fold.locator('[data-nv-row=dnd] small')).toHaveText('No chime and no voice. The glow and the digest stay.');
    await expect(fold.locator('[data-nv-row=quiet] small')).toHaveText('No chime and no voice between these times.');
    // the chime row carries its key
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
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText(DEF + '. Quiet 22:00 to 07:00');
    await expect(page.locator('.prefs [data-nv-dot=tell]')).toHaveClass(/\bhas\b/);
    await expect(fold.locator('[data-nv-row=quiet] [data-nv-mk]')).toHaveText('Not applied yet');
    await page.locator('.prefs [data-sw=novaDnd]').click();
    await seg(page, 'tellDone', 'speak').click();
    await seg(page, 'tellCi', 'chime').click();
    await expect(seg(page, 'tellDone', 'speak')).toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page, 'tellDone', 'chime')).toHaveAttribute('aria-pressed', 'false');
    await expect(fold.locator('[data-nv-row=tellDone] [data-nv-mk]')).toHaveText('Not applied yet');
    expect(await js(page, "dgTellMode('done')")).toBe('off');
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText('Speak: finished, needs you, timers and reminders. Chime: failed, CI and deploys. Do not disturb. Quiet 22:00 to 07:00');
    expect(await js<string[]>(page, 'novaChanged()')).toEqual(['tellDone', 'tellCi', 'dnd', 'quiet']);
    // the Apply bar: a colon after an event's label
    await expect(page.locator('.prefs .nv-ab [data-nv-abs]')).toHaveText('Claude finished: speak, CI and deploys: chime, Do not disturb on, Quiet hours on');
    // From and To the same: never quiet, and the summary says so
    await tellSel(page, 'qto').selectOption('22:00');
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText('Speak: finished, needs you, timers and reminders. Chime: failed, CI and deploys. Do not disturb. Quiet hours off (same times)');
    await tellSel(page, 'qto').selectOption('07:00');
    // the chime switch is a draft too
    await page.locator('.prefs [data-sw=novaChime]').click();
    await expect(page.locator('.prefs [data-sw=novaChime]')).toHaveAttribute('aria-checked', 'false');
    expect(await js(page, 'SET.novaChime')).toBe(true);
    // Discard puts them back
    await page.locator('.prefs [data-act=nova-discard]').click();
    await expect(fold.locator('[data-nv-sum=tell]')).toHaveText(DEF);
    expect(await segOn(page, 'tellDone')).toBe('off');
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
    // Nova AI runs it too and says where it left it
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

/* ---- Settings > Nova AI keys and usage (round 69 E, the user's pick 2026-12-13; plan 2026-12-11-nova-tavily-web-search, Task 7): the
   Google AI keys, Web answers and Today's Gemini use in their own section, the item right after Nova AI, plain titled cards
   in that order. Every way to the keys or the web key opens it; Settings > Nova AI keeps the voice, personality, listening,
   the board, Tell me when it is done, the strip (its facts open Nova AI API) and the try-out row. ---- */
const apiBodies: [string, Body][] = [];
const api = (page: Page) => page.locator('.prefs [data-nv=api]');
const head = (page: Page) => page.locator('.prefs.on .pf-head h2');
/** The card titles of Nova AI API, without their hints. */
const apiTitles = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('.prefs [data-nv=api] .pf-card-t')].map(t=>t.firstChild.textContent)");
async function openApi(page: Page) {
  await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('novaapi',false);true");
  await expect(head(page)).toHaveText('Nova AI keys and usage');
}
/** Nova AI API shows, with its group `g` in view inside the sheet's body and its title holding the keyboard focus. */
async function apiAt(page: Page, g: string) {
  await expect(head(page)).toHaveText('Nova AI keys and usage');
  expect(await js<string>(page, 'PF.cur')).toBe('novaapi');
  await expect
    .poll(() => js<boolean>(page, `(()=>{const t=document.querySelector('.prefs [data-na="${g}"]'),b=document.querySelector('.prefs .pf-body');if(!t||!b)return false;const r=t.getBoundingClientRect(),q=b.getBoundingClientRect();return r.top>=q.top-1&&r.top<q.bottom;})()`))
    .toBe(true);
  // the opened group's title takes the focus (as Nova AI's folds focused their header)
  await expect.poll(() => js<string>(page, "document.activeElement?.dataset?.na||''")).toBe(g);
}

apiBodies.push(['Nova AI API is the item after Nova AI', async (page, errors) => {
  await openApi(page);
  const ids = await js<string[]>(page, "[...document.querySelectorAll('.prefs .pf-it')].map(b=>b.dataset.sec)");
  expect(ids.indexOf('novaapi')).toBe(ids.indexOf('nova') + 1);
  await expect(page.locator('.prefs .pf-it[data-sec=novaapi]')).toHaveText('Nova AI keys and usage');
  await expect(page.locator('.prefs .pf-it[data-sec=novaapi]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.prefs .pf-it[data-sec=novaapi] .sq svg')).toHaveCount(1);
  // the arrow keys walk the nav in order: Nova AI, then Nova AI API
  await js(page, "pfShow('nova',false);document.querySelector('.prefs .pf-it[data-sec=nova]').focus();true");
  await page.keyboard.press('ArrowDown');
  await expect(head(page)).toHaveText('Nova AI keys and usage');
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(["the keys, Web answers and today's use live in Nova AI API and nowhere else", async (page, errors) => {
  await openApi(page);
  expect(await apiTitles(page)).toEqual(['Google AI keys', 'Web answers', "Today's Gemini use"]);
  await expect(api(page).locator('[data-na=keys] .hint')).toHaveText('act at once');
  await expect(api(page).locator('[data-na=web] .hint')).toHaveText('key actions act at once');
  for (const sel of ['[data-out=novaKeys]', '[data-nova-add]', '[data-out=novaMsg]', '[data-out=novaWeb]', '.ws-rule', '[data-out=novaUsage]'])
    await expect(api(page).locator(sel), sel).toHaveCount(1);
  // plain titled cards: no folds, no Apply bar, no head switch
  await expect(page.locator('.prefs .nv-fg')).toHaveCount(0);
  await expect(page.locator('.prefs .nv-ab')).toHaveCount(0);
  await expect(page.locator('.prefs .pf-head [data-sw=nova]')).toHaveCount(0);
  await expect(api(page)).toContainText('Free from AI Studio.');
  expect(await js<string>(page, "document.querySelector('.prefs .pf-body').textContent")).not.toMatch(/[–—\u{1F300}-\u{1FAFF}]/u);
  // Settings > Nova AI has none of them; its lower groups are Listening, On the board and Tell me when it is done
  await js(page, "pfShow('nova',false);true");
  await expect(head(page)).toHaveText('Nova AI');
  for (const sel of ['[data-out=novaKeys]', '[data-out=novaWeb]', '[data-out=novaUsage]', '[data-nv-fold=keys]', '[data-nv-fold=web]', '[data-nv-fold=usage]', '.ws-rule', '[data-nv=api]'])
    await expect(page.locator(`.prefs ${sel}`), sel).toHaveCount(0);
  await expect(page.locator('.prefs .nv-low [data-nv-fh] .ft')).toHaveText(['Listening', 'On the board', 'Tell me when it is done', 'Memory']);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(['every way to the keys opens Nova AI API', async (page, errors, w) => {
  // novaKeysOpen (a refused key, ENOKEY, the tour) with Settings closed, then with Nova AI showing
  await js(page, 'closePrefs(true);novaKeysOpen();true');
  await apiAt(page, 'keys');
  await js(page, "pfShow('nova',false);novaKeysOpen();true");
  await apiAt(page, 'keys');
  // novaWebOpen (the later onboarding): its group
  await js(page, 'closePrefs(true);novaWebOpen();true');
  await apiAt(page, 'web');
  await js(page, "pfShow('appearance',false);novaWebOpen();true");
  await apiAt(page, 'web');
  // a stored last section "novakeys" (the old Google AI keys section)
  await js(page, "closePrefs(true);PF.last='novakeys';openPrefs();true");
  await apiAt(page, 'keys');
  await expect(page.locator('.prefs .pf-it[data-sec=novakeys]')).toHaveCount(0);
  // the strip's key fact on Nova AI (the strip shows its facts once a key is saved)
  if (w === 'app') await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>pfNovaKeys()).then(()=>true)");
  await js(page, "pfShow('nova',false);true");
  await page.locator('.prefs [data-nv-goto=keys]').click();
  await apiAt(page, 'keys');
  if (w === 'app') {
    // no key and NOVA AI (its button, the hub or its key: novaOnTalk's via 'button'): the setup wizard opens at its Google
    // AI key step (round 71 A), no session starts; a click on Nova AI herself on the board opens Nova AI API's keys (nova.spec.ts)
    await js(page, 'closePrefs(true);desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    await js(page, 'novaOnTalk();true');
    await expect(page.locator('.nwz [data-nwz=t]')).toHaveText('Give Nova AI a Google AI key');
    expect(await js<boolean>(page, 'NOVA.live||NOVA.starting')).toBe(false);
    await js(page, "nwzEnd('later');store.set(NWZ_KEY,null);true");
  }
  // the toasts that name the place name Nova AI API
  expect(pageSource()).toContain('Check it in Settings > Nova AI keys and usage.');
  expect(pageSource()).toContain('Add one in Settings > Nova AI keys and usage.');
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(['the strip facts open Nova AI API at their group', async (page, errors, w) => {
  if (w === 'app') await js(page, "desktop.nova.novaKeys().then(l=>l.length?0:desktop.nova.novaKeyAdd('Main','ok-1234')).then(()=>true)");
  await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs [data-nv-goto=usage]')).toHaveCount(1);
  await page.locator('.prefs [data-nv-goto=usage]').click();
  await apiAt(page, 'usage');
  await js(page, "pfShow('nova',false);true");
  await page.locator('.prefs [data-nv-goto=keys]').click();
  await apiAt(page, 'keys');
  // Tab goes on from the focused title to the group's first control, inside Nova AI API
  await page.keyboard.press('Tab');
  expect(await js<string>(page, "(()=>{const a=document.activeElement,t=document.querySelector('.prefs [data-na=keys]'),w=document.querySelector('.prefs [data-na=web]');return a.closest('[data-nv=api]')&&!a.dataset.na&&(t.compareDocumentPosition(a)&4)&&(w.compareDocumentPosition(a)&2)?a.tagName:'';})()")).toMatch(/^(BUTTON|INPUT|A)$/);
  // any other focused element of the sheet that is not a control still wraps Tab back to the sheet's first control
  await js(page, "(()=>{const h=document.querySelector('.prefs .pf-head h2');h.tabIndex=-1;h.focus();return true;})()");
  await page.keyboard.press('Tab');
  expect(await js<boolean>(page, "(()=>{const f=[...document.querySelector('.prefs').querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')].filter(x=>x.getClientRects().length);return document.activeElement===f[0];})()")).toBe(true);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(['a dialog that keeps Settings shut leaves nothing asked for', async (page, errors) => {
  await js(page, "closePrefs(true);PF.last='appearance';NOVA_API.go='';dialogOpen=true;novaApiOpen('web');true");
  expect(await js<string>(page, "!!PF.el+':'+PF.last+':'+NOVA_API.go")).toBe('false:appearance:');
  // once the dialog is gone, Settings opens where it would have, and a later ask still works
  await js(page, 'dialogOpen=false;NOVA.edit={};openPrefs();true');
  expect(await js<string>(page, 'PF.cur')).toBe('appearance');
  await js(page, "novaApiOpen('web');true");
  await apiAt(page, 'web');
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(['searching key or usage lights Nova AI API', async (page, errors) => {
  for (const q of ['key', 'usage', 'tavily', 'credential manager']) {
    await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('appearance',false);true");
    await page.locator('.prefs [data-navq]').fill(q);
    await expect(head(page), q).toHaveText('Results');
    await expect(page.locator('.prefs .pf-it[data-sec=novaapi]'), q).not.toHaveClass(/\bdim\b/);
    await expect(page.locator('.prefs .pf-it[data-sec=nova]'), q).toHaveClass(/\bdim\b/);
    await page.locator('.prefs .pf-body [data-sec=novaapi]').first().click();
    await expect(head(page), q).toHaveText('Nova AI keys and usage');
  }
  // the voice words still find Nova AI
  await page.locator('.prefs [data-navq]').fill('personality');
  await page.locator('.prefs .pf-body [data-sec=nova]').click();
  await expect(head(page)).toHaveText('Nova AI');
  await page.locator('.prefs [data-navq]').fill('');
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(['Nova AI opens it by voice', async (page, errors) => {
  await js(page, 'closePrefs(true);NAP.apr=null;true');
  expect(await js(page, "novaRunTool('nova_action',{id:'app.settings'})")).toEqual({ ok: true });
  await expect(page.locator('.prefs.on')).toHaveCount(1);
  const r = await js<{ ok?: boolean; error?: string }>(page, "novaRunTool('use_app',{action:'press',name:'Nova AI keys and usage'})");
  expect(r.error, JSON.stringify(r)).toBeUndefined();
  await expect(head(page)).toHaveText('Nova AI keys and usage');
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

apiBodies.push(['the use card polls only while Nova AI API shows', async (page, errors) => {
  await openApi(page);
  await expect(api(page).locator('[data-out=novaUsage] [data-nu=sum]')).toHaveCount(1);
  await expect.poll(() => js<boolean>(page, '!!NOVA.usageT')).toBe(true);
  await js(page, "pfShow('nova',false);true");
  expect(await js<boolean>(page, '!!NOVA.usageT')).toBe(false);
  // Nova AI's own read (the strip's minutes) arms nothing there
  expect(await js<boolean>(page, 'novaUsageRead().then(()=>!!NOVA.usageT)')).toBe(false);
  await js(page, "pfShow('novaapi',false);true");
  await expect.poll(() => js<boolean>(page, '!!NOVA.usageT')).toBe(true);
  await js(page, 'closePrefs(true);true');
  expect(await js<boolean>(page, '!!NOVA.usageT')).toBe(false);
  expect(errors).toEqual([]);
}]);

apiBodies.push(['Apply on Nova AI is unchanged', async (page, errors, w) => {
  await js(page, "closePrefs(true);NOVA.edit={};openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs [data-nv=cols]')).not.toHaveClass(/\bwait\b/);
  try {
    await humor(page, (await js<number>(page, 'novaInUse().humor')) === 0 ? 2 : 0).click();
    expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
    // to Nova AI API: no question, the dot by Nova AI says there is a draft
    await page.locator('.prefs .pf-it[data-sec=novaapi]').click();
    await expect(head(page)).toHaveText('Nova AI keys and usage');
    await expect(dlg(page)).toHaveCount(0);
    await expect(page.locator('.prefs .pf-it[data-sec=nova] .nd')).toHaveClass(/\bdraft\b/);
    // a key action acts at once there (Save and test, then Remove in its row)
    await expect.poll(() => js<boolean>(page, 'Array.isArray(NOVA.keys)')).toBe(true);
    const n = await js<number>(page, 'NOVA.keys.length');
    await api(page).locator('[data-nova-add] [data-nova=label]').fill('Spare');
    await api(page).locator('[data-nova-add] [data-nova=key]').fill(w === 'app' ? 'ok-api-5678' : 'demo-api-5678');
    await api(page).locator('[data-nova-add] [data-act=nova-save]').click();
    await expect(api(page).locator('[data-nova-id]')).toHaveCount(n + 1, { timeout: 15_000 });
    await expect(api(page).locator('[data-nova-add] [data-nova=key]')).toHaveValue('');
    await expect(api(page).locator('[data-out=novaMsg]')).toHaveText('Saved Spare. It works.');
    const row = api(page).locator('[data-nova-id]').last();
    await row.locator('[data-act=nova-rm]').click();
    await api(page).locator('.nv-krow.confirm [data-act=nova-rm-yes]').click();
    await expect(api(page).locator('[data-nova-id]')).toHaveCount(n);
    // back on Nova AI: the draft and its bar are still there
    await page.locator('.prefs .pf-it[data-sec=nova]').click();
    await expect(head(page)).toHaveText('Nova AI');
    expect((await js<string[]>(page, 'novaChanged()')).length).toBe(1);
    await expect(bar(page)).toHaveClass(/\bon\b/);
  } finally {
    await js(page, 'novaDiscard();closePrefs(true);true');
  }
  expect(errors).toEqual([]);
}]);

apiBodies.push(['Nova AI cannot press the key buttons or type a key in Nova AI API', async (page, errors, w) => {
  if (w === 'app') await js(page, "desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>desktop.nova.novaKeyAdd('Main','ok-1234')).then(()=>true)");
  else await js(page, "NOVA.keys=NOVA_DEMO_KEYS();Object.assign(WS.demoKey,{has:true,last4:'k3Qf',state:'ok'});true");
  try {
    await openApi(page);
    await expect(api(page).locator('[data-nova-id]')).toHaveCount(1);
    if (w === 'app') {
      await js(page, "desktop.nova.novaSearchKeySave('tvly-ok-api1').then(()=>novaWebRead()).then(()=>true)");
    }
    await expect(api(page).locator('[data-ws-lane=tavily] [data-act=ws-test]')).toHaveCount(1);
    const ref = (id: string, sel: string) => js(page, `(NOVA_SEE.refs.set('${id}',document.querySelector('.prefs [data-nv=api] ${sel}')),true)`);
    const press = (id: string) => js<{ error?: string; needs_approval?: boolean; phrase?: string }>(page, `novaRunTool('use_app',{action:'press',ref:'${id}'})`);
    // the Tavily key's buttons: refused, naming the new place
    const never = { error: 'Only you change the web search key: click it yourself in Settings > Nova AI keys and usage.' };
    await ref('b9981', '[data-ws-lane=tavily] [data-act=ws-test]');
    await ref('b9982', '[data-ws-lane=tavily] [data-act=ws-rm]');
    await ref('b9983', '[data-ws-lane=tavily] [data-act=ws-paste]');
    await ref('b9984', '[data-ws-lane=tavily] [data-act=ws-save]');
    for (const id of ['b9981', 'b9982', 'b9983', 'b9984']) expect(await press(id), id).toEqual(never);
    // both key fields: Nova AI never types a key
    await ref('b9985', 'input[data-ws=key]');
    await ref('b9986', '[data-nova-add] input[data-nova=key]');
    for (const id of ['b9985', 'b9986'])
      expect(await js(page, `novaRunTool('use_app',{action:'type',ref:'${id}',text:'tvly-ok-nova',enter:true})`), id).toEqual({ error: 'Nova AI never handles key secrets: paste the key yourself.' });
    await expect(api(page).locator('input[data-ws=key]')).toHaveValue('');
    await expect(api(page).locator('[data-nova-add] input[data-nova=key]')).toHaveValue('');
    // a synthetic click on a Tavily key button does nothing
    const lane = () => js<string>(page, "document.querySelector('.prefs [data-ws-lane=tavily]').textContent+'|'+WS.confirm+'|'+WS.busy");
    const before = await lane();
    await js(page, "(()=>{const b=document.querySelector('.prefs [data-nv=api] [data-ws-lane=tavily] [data-act=ws-rm]');b.click();b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));return true})()");
    expect(await lane()).toBe(before);
    // the Google AI keys' buttons (the user, 2026-12-13): Save and test, Test, Remove and its confirm's Remove are refused
    // as the Tavily ones are, with no spoken-approval route (a heard phrase changes nothing); Up by its rule (seeNever)
    const gNever = { error: 'Only you change or test your Google AI keys: click it yourself in Settings > Nova AI keys and usage.' };
    await ref('b9988', '[data-nova-add] [data-act=nova-save]');
    await ref('b9989', '[data-nova-id] [data-act=nova-test]');
    await ref('b9990', '[data-nova-id] [data-act=nova-rm]');
    for (const id of ['b9988', 'b9989', 'b9990']) expect(await press(id), id).toEqual(gNever);
    expect(await js<string>(page, "seeNever(document.querySelector('.prefs [data-nova-id] [data-act=nova-up]'),'press')")).toBe(gNever.error);
    await expect(api(page).locator('.nv-krow.confirm')).toHaveCount(0);
    await api(page).locator('[data-nova-id] [data-act=nova-rm]').click();
    await ref('b9987', '.nv-krow.confirm [data-act=nova-rm-yes]');
    // no needs_approval answer, so no phrase can approve it; a second try is refused the same way
    expect(await press('b9987')).toEqual(gNever);
    expect(await press('b9987')).toEqual(gNever);
    await expect(api(page).locator('.nv-krow.confirm')).toHaveCount(1);
    expect(await js<number>(page, 'NOVA.keys.length')).toBe(1);
    // the strip's Save and test on Settings > Nova AI and the tour's and the one-time card's Save: the same rule
    expect(await js<string>(page, "(()=>{const b=document.createElement('button');b.dataset.o='nova-save';return seeNever(b,'press');})()")).toBe(gNever.error);
    expect(await js<string>(page, "(()=>{const d=document.createElement('div');d.innerHTML=novaAddHTML(true);return seeNever(d.querySelector('[data-act=nova-save]'),'press');})()")).toBe(gNever.error);
    // no approval entry is left for a Google AI key
    expect(await js<boolean>(page, "NOVA_PRESS_ASK.some(e=>/nova-(save|test|up|rm)/.test(e.sel))")).toBe(false);
    await api(page).locator('[data-act=nova-rm-no]').click();
    await expect(api(page).locator('[data-nova-id]')).toHaveCount(1);
  } finally {
    await js(page, 'NAP.apr=null;closePrefs(true);true');
    if (w === 'app') await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>desktop.nova.novaSearchKeyRemove()).then(()=>true,()=>true)');
    else await js(page, 'NOVA.keys=NOVA_DEMO_KEYS();true');
  }
  expect(errors).toEqual([]);
}]);

apiBodies.push(["a script's click or Enter on a Google AI key does nothing; the user's own click and Enter act", async (page, errors, w) => {
  test.setTimeout(90_000);
  if (w === 'app') await js(page, "desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>desktop.nova.novaKeyAdd('Main','ok-1111')).then(()=>desktop.nova.novaKeyAdd('Spare','ok-2222')).then(()=>true)");
  else await js(page, "NOVA.keys=[{id:'demo-1',label:'Main',last4:'1111',missing:false},{id:'demo-2',label:'Spare',last4:'2222',missing:false}];true");
  try {
    await openApi(page);
    const rows = api(page).locator('[data-nova-id]');
    await expect(rows).toHaveCount(2);
    const state = () => js<string>(page, "JSON.stringify([NOVA.keys.map(k=>k.label),NOVA.confirm,NOVA.busy,NOVA.kmsg,[...document.querySelectorAll('.prefs [data-nova-st]')].map(s=>s.textContent)])");
    const synth = (sel: string) => js(page, `(()=>{const b=document.querySelector('.prefs [data-nv=api] ${sel}');b.click();b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));return true;})()`);
    const before = await state();
    await synth('[data-nova-id]:nth-child(2) [data-act=nova-up]');
    await synth('[data-nova-id] [data-act=nova-test]');
    await synth('[data-nova-id] [data-act=nova-rm]');
    await api(page).locator('[data-nova-add] [data-nova=label]').fill('Synth');
    await api(page).locator('[data-nova-add] [data-nova=key]').fill(w === 'app' ? 'ok-synth-3333' : 'demo-synth-3333');
    await synth('[data-nova-add] [data-act=nova-save]');
    // a made-up Enter in the key field (nova.keysave) does nothing either
    await js(page, "(()=>{const f=document.querySelector('.prefs [data-nv=api] [data-nova-add] [data-nova=key]');f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return true;})()");
    await page.waitForTimeout(900);
    expect(await state()).toBe(before);
    await expect(api(page).locator('[data-nova-add] [data-nova=key]')).not.toHaveValue('');
    // the confirm row (a real click opens it): a script's Remove leaves the key
    await rows.first().locator('[data-act=nova-rm]').click();
    await expect(api(page).locator('.nv-krow.confirm')).toHaveCount(1);
    await synth('.nv-krow.confirm [data-act=nova-rm-yes]');
    await page.waitForTimeout(300);
    await expect(api(page).locator('.nv-krow.confirm')).toHaveCount(1);
    expect(await js<number>(page, 'NOVA.keys.length')).toBe(2);
    await api(page).locator('[data-act=nova-rm-no]').click();
    // the user's own Enter in the key field saves and tests it (nova.keysave)
    await api(page).locator('[data-nova-add] [data-nova=key]').focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(3, { timeout: 15_000 });
    await expect(api(page).locator('[data-nova-add] [data-nova=key]')).toHaveValue('');
    // the user's own clicks: Test, Up, Remove and its confirm
    await rows.first().locator('[data-act=nova-test]').click();
    await expect(rows.first().locator('[data-nova-st]')).not.toHaveText('', { timeout: 15_000 });
    await rows.nth(1).locator('[data-act=nova-up]').click();
    await expect(rows.first()).toContainText('Spare');
    await rows.last().locator('[data-act=nova-rm]').click();
    await api(page).locator('.nv-krow.confirm [data-act=nova-rm-yes]').click();
    await expect(rows).toHaveCount(2);
  } finally {
    await js(page, 'closePrefs(true);true');
    if (w === 'app') await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true,()=>true)');
    else await js(page, 'NOVA.keys=NOVA_DEMO_KEYS();true');
  }
  expect(errors).toEqual([]);
}]);

test.describe('Settings > Nova AI keys and usage (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of apiBodies) test(name, async ({ app }) => {
    await expect.poll(() => js<boolean>(app.page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    await body(app.page, app.consoleErrors, 'app');
  });
});

test.describe('Settings > Nova AI keys and usage (demo)', { tag: ['@nova', '@settings', '@demo'] }, () => {
  for (const [name, body] of apiBodies) test(name, async ({ preview }) => {
    await expect.poll(() => js<boolean>(preview.page, 'typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    await body(preview.page, preview.consoleErrors, 'demo');
  });
});

test.describe('Settings > Nova AI, one page with Apply (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => {
    await expect.poll(() => js<boolean>(app.page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await body(app.page, app.consoleErrors, 'app');
  });

  test('the choices apply with the draft and stay after a restart', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await tellReset(page);
    try {
      await openNova(page);
      await js(page, "novaFoldGo('tell');true");
      await seg(page, 'tellDone', 'speak').click();
      await seg(page, 'tellAsk', 'off').click();
      await seg(page, 'tellTime', 'chime').click();
      expect(await js(page, "dgTellMode('done')")).toBe('off');
      await page.locator('.prefs [data-act=nova-apply]').click();
      await expect(bar(page).locator('[data-nv-abt]')).toHaveText('Applied');
      expect(await js(page, "['done','fail','ask','ci','time'].map(dgTellMode)")).toEqual(['speak', 'chime', 'off', 'off', 'chime']);
      await js(page, 'closePrefs(true);true');
      await page.reload({ waitUntil: 'load' });
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof dgTellMode==="function"'), { timeout: 30_000 }).toBe(true);
      expect(await js(page, '[SET.novaTellDone,SET.novaTellAsk,SET.novaTellTime]')).toEqual(['speak', 'off', 'chime']);
      expect(await js(page, "['done','fail','ask','ci','time'].map(dgTellMode)")).toEqual(['speak', 'chime', 'off', 'off', 'chime']);
    } finally {
      await tellReset(page);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('Play: loading at once, then playing, then idle; a replay is kept and makes no request; a pick warms its sample', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await js(page, "desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>desktop.nova.novaKeyAdd('Main','ok-1234')).then(()=>true)");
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
      await js(page, 'closePrefs(true);desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Settings > Nova AI, one page with Apply (demo)', { tag: ['@nova', '@settings', '@demo'] }, () => {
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
    await expect(page.locator('.prefs [data-act=nova-hear]')).toHaveAttribute('data-tip', 'Samples need a Google AI key');
    await expect(page.locator('.prefs [data-nv-st=need]')).toBeVisible();
    await js(page, 'NOVA.keys=NOVA_DEMO_KEYS();closePrefs(true);true');
    expect(preview.consoleErrors).toEqual([]);
  });
});
