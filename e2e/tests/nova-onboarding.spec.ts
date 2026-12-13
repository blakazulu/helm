import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';

/**
 * Nova's setup wizard (round 71 A, the user's pick 2026-12-13: mockups/round71/a-setup-wizard.html), page part 595.
 *
 * - Six steps (Meet Nova, Google AI key, Web search, Voice and personality, Hey Nova and alerts, Ready) with Skip this step,
 *   Set up later, Back and Continue; nothing is required. Set up later with no key asks first ("Set up later?"), Esc is
 *   Set up later.
 * - The Google key goes through novaAddTested (Settings' and the tour's flow): a refused key is removed again. The key test
 *   also asks whether the key can search the web (nova_key_search; sandbox mode: ok-free- cannot, other ok- keys can; the
 *   demo: a key with "search" in it can). A key that can skips the Web search step ("Covered by your key"); one that
 *   cannot leads to the Tavily key (novaWebSave, Settings' flow). Settings > Nova API shows the answer on the key's row and,
 *   in the app, in the Google lane ("Not now").
 * - Voice, personality, humor and the five events are saved at once (novaSet, SET.novaTell*).
 * - Nova never presses the key buttons ([data-nwz-key] in NOVA_PRESS_NEVER) and a script's click does nothing (e.isTrusted).
 * - It opens by itself once, in the app only, after the tour that started by itself ends (nwzAfterTour; never under
 *   automation unless forced, never with Nova off, never twice); from Settings > Nova's Set up Nova; from NOVA AI with no
 *   key (nova-settings.spec.ts).
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];
const appOnly: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

const W = '.nwz';
const title = (page: Page) => page.locator(`${W} [data-nwz=t]`);
const go = (page: Page, o: 'next' | 'back' | 'skip' | 'later') => page.locator(`${W} [data-go=${o}]`).click();
const railStep = (page: Page, i: number) => page.locator(`${W} [data-nwz=steps] [data-step="${i}"]`);
const gField = (page: Page) => page.locator(`${W} input[data-nwz-f=gk]`);
const tField = (page: Page) => page.locator(`${W} input[data-nwz-f=tk]`);
const NEVER = { error: 'Only you add or test your keys: click it yourself in the setup.' };
const T = ['Meet Nova, the voice inside Helm', 'Give Nova a Google AI key', 'Let Nova look things up', 'How Nova sounds and talks', 'When Nova listens and speaks up', 'Nova is set up'];
/** keys that can and cannot search, per world (sandbox: ok-free- cannot; the demo: "search" in the key can) */
const CAN = (w: World) => (w === 'app' ? 'ok-search-key-7Qa1' : 'AIza-search-key-7Qa1');
const CANNOT = (w: World) => (w === 'app' ? 'ok-free-plain-x9Zb' : 'AIza-plain-key-x9Zb');
const REFUSED = (w: World) => (w === 'app' ? 'bad-key-0000' : 'short');

/** a clean start: no Google key, no Tavily key, the wizard closed and not seen */
async function fresh(page: Page, w: World) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof nwzOpen==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, "nwzEnd('later');closePrefs(true);NOVA.edit={};store.set(NWZ_KEY,null);true");
  if (w === 'app') {
    await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>{NOVA.keys=[];return true})');
    await js(page, 'desktop.helm.novaSearchKeyRemove().then(()=>true,()=>true)');
  } else {
    await js(page, "NOVA.keys=[];Object.assign(WS.demoKey,{has:false,last4:'',state:'unknown'});true");
  }
  await js(page, "WS.check=null;WS.view=null;true");
}
async function open(page: Page, at = 0) {
  expect(await js<boolean>(page, `nwzOpen({at:${at},via:'settings'})`)).toBe(true);
  await expect(title(page)).toHaveText(T[at]);
}
async function saveKey(page: Page, key: string) {
  await gField(page).fill(key);
  await page.locator(`${W} [data-act=gsave]`).click();
}
const leaked = (page: Page, key: string) => js<boolean>(page, `(document.body.innerHTML+JSON.stringify(localStorage)).includes(${JSON.stringify(key)})`);

bodies.push(['the six steps, Back, Skip and Continue, with nothing required', async (page, errors, w) => {
  await fresh(page, w);
  await open(page);
  await expect(page.locator(`${W} [data-go=next]`)).toHaveText('Set up Nova');
  await expect(page.locator(`${W} .nwz-cap`)).toHaveCount(8);
  await expect(page.locator(`${W} [data-go=back]`)).toBeHidden();
  await expect(page.locator(`${W} [data-go=skip]`)).toBeHidden();
  await go(page, 'next');
  await expect(title(page)).toHaveText(T[1]);
  await expect(page.locator(`${W} [data-go=next]`)).toHaveText('Continue');
  // Continue with no key: the step counts as skipped
  await go(page, 'next');
  await expect(title(page)).toHaveText(T[2]);
  await expect(railStep(page, 1)).toContainText('Skipped');
  await expect(page.locator(`${W} .nwz-banner`)).toContainText('Add a Google key first.');
  await go(page, 'back');
  await expect(title(page)).toHaveText(T[1]);
  await railStep(page, 2).click();
  await go(page, 'skip');
  await expect(title(page)).toHaveText(T[3]);
  await expect(railStep(page, 2)).toContainText('Skipped');
  await go(page, 'next');
  await expect(title(page)).toHaveText(T[4]);
  await go(page, 'next');
  await expect(title(page)).toHaveText(T[5]);
  await expect(page.locator(`${W} [data-go=next]`)).toHaveText('Start using Helm');
  await expect(page.locator(`${W} .sum`)).toContainText('Skipped');
  await expect(page.locator(`${W} .sum`)).toContainText('Not set. Nova can talk but not look things up.');
  await go(page, 'next');
  await expect(page.locator(W)).toHaveCount(0);
  expect(await js(page, 'store.get(NWZ_KEY)')).toBe(1);
  expect(await js(page, 'dialogOpen')).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['Set up later asks first with no key; Esc is Set up later', async (page, errors, w) => {
  await fresh(page, w);
  await open(page, 1);
  await go(page, 'later');
  await expect(title(page)).toHaveText('Set up later?');
  await expect(page.locator(`${W} [data-nwz=l]`)).toHaveText('Nova stays off until she has a key. Click NOVA AI at the top, or open Settings > Nova, to come back here.');
  // Back returns to the step
  await go(page, 'back');
  await expect(title(page)).toHaveText(T[1]);
  await go(page, 'later');
  await expect(page.locator(`${W} [data-go=next]`)).toHaveText('Close');
  await go(page, 'next');
  await expect(page.locator(W)).toHaveCount(0);
  // Esc: the later screen, then closed
  await open(page);
  await page.keyboard.press('Escape');
  await expect(title(page)).toHaveText('Set up later?');
  await page.keyboard.press('Escape');
  await expect(page.locator(W)).toHaveCount(0);
  expect(await js(page, 'store.get(NWZ_KEY)')).toBe(1);
  expect(errors).toEqual([]);
}]);

bodies.push(['a key that can search the web skips the web step', async (page, errors, w) => {
  test.setTimeout(60_000);
  await fresh(page, w);
  await open(page, 1);
  await saveKey(page, CAN(w));
  await expect(page.locator(`${W} .saved .t`)).toContainText('Key works. Web search: yes.', { timeout: 20_000 });
  await expect(page.locator(`${W} .saved .ks`)).toHaveText('...7Qa1');
  expect(await leaked(page, CAN(w))).toBe(false);
  await expect(railStep(page, 2)).toContainText('Covered by your key');
  await go(page, 'next');
  await expect(title(page)).toHaveText(T[3]);
  await go(page, 'back');
  await expect(title(page)).toHaveText(T[1]);
  // the key's row in Settings > Nova API says it
  await js(page, "nwzEnd('later');novaKeysOpen();true");
  await expect(page.locator('.prefs [data-nova-id] [data-nova-search]')).toHaveText('Web search: yes');
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['a key that cannot search leads to the Tavily key', async (page, errors, w) => {
  test.setTimeout(60_000);
  await fresh(page, w);
  await open(page, 1);
  await saveKey(page, CANNOT(w));
  await expect(page.locator(`${W} .saved .t`)).toContainText('Key works. This key cannot search the web, so Nova uses a free Tavily key for that.', { timeout: 20_000 });
  await expect(page.locator(`${W} .nx`)).toHaveText('Next: a free Tavily key, so Nova can look things up.');
  await go(page, 'next');
  await expect(title(page)).toHaveText(T[2]);
  await tField(page).fill('tvly-ok-5');
  await page.locator(`${W} [data-act=tsave]`).click();
  await expect(page.locator(`${W} .lane .saved .t`)).toContainText('Tavily key works', { timeout: 20_000 });
  await expect(page.locator(`${W} .lane .saved .ks`)).toHaveText('tvly-...ok-5');
  expect(await leaked(page, 'tvly-ok-5')).toBe(false);
  expect(await leaked(page, CANNOT(w))).toBe(false);
  await go(page, 'next');
  await expect(railStep(page, 2)).toHaveClass(/done/);
  await railStep(page, 5).click();
  await expect(page.locator(`${W} .sum`)).toContainText('works, cannot search the web');
  await expect(page.locator(`${W} .sum`)).toContainText('Tavily, 1,000 free searches a month');
  await js(page, "nwzEnd('later');novaKeysOpen();true");
  await expect(page.locator('.prefs [data-nova-id] [data-nova-search]')).toHaveText('Cannot search the web');
  if (w === 'app') {
    // the Google lane: the key's check said no
    await js(page, 'closePrefs(true);novaWebOpen();true');
    await expect(page.locator('.prefs [data-ws-lane=google] .ws-pill')).toHaveText('Not now');
    await expect(page.locator('.prefs [data-ws-lane=google]')).toContainText('cannot search the web, so Nova uses Tavily for that.');
  }
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['a refused key is not kept and the field is empty', async (page, errors, w) => {
  test.setTimeout(60_000);
  await fresh(page, w);
  await open(page, 1);
  await saveKey(page, REFUSED(w));
  await expect(page.locator(`${W} [data-nwz=gmsg]`)).toHaveText('Google refused this key. Copy it again from AI Studio and paste it here.', { timeout: 20_000 });
  await expect(gField(page)).toHaveValue('');
  if (w === 'app') expect(await js<unknown[]>(page, 'desktop.helm.novaKeys()')).toHaveLength(0);
  else expect(await js<number>(page, 'NOVA.keys.length')).toBe(0);
  // an empty field asks for a key
  await page.locator(`${W} [data-act=gsave]`).click();
  await expect(page.locator(`${W} [data-nwz=gmsg]`)).toHaveText('Paste a key first.');
  expect(errors).toEqual([]);
}]);

bodies.push(['voice, personality, humor and the events are saved at once', async (page, errors, w) => {
  await fresh(page, w);
  const before = await js<{ voice: string; persona: string; humor: number }>(page, '({...novaPrefs()})');
  const tells = await js<string>(page, 'JSON.stringify([SET.novaTellDone,SET.novaTellFail])');
  try {
    await open(page, 3);
    await expect(page.locator(`${W} [data-nv-v]`)).toHaveCount(6);
    await expect(page.locator(`${W} [data-nwz-p]`)).toHaveCount(5);
    await page.locator(`${W} [data-nv-v=kore]`).click();
    await expect(page.locator(`${W} [data-nv-v=kore]`)).toHaveAttribute('aria-pressed', 'true');
    await page.locator(`${W} [data-nwz-p=butler]`).click();
    await page.locator(`${W} [data-nwz-h="3"]`).click();
    await expect(page.locator(`${W} .sample small`)).toHaveText('Kore, Butler AI');
    expect(await js(page, '({v:novaPrefs().voice,p:novaPrefs().persona,h:novaPrefs().humor})')).toEqual({ v: 'kore', p: 'butler', h: 3 });
    if (w === 'app') {
      // saved in Rust, not a draft
      await expect.poll(() => js(page, 'novaPrefsRead().then(()=>novaPrefs().voice)')).toBe('kore');
      expect(await js(page, 'NOVA.edit&&Object.keys(NOVA.edit).length||0')).toBe(0);
    }
    await go(page, 'next');
    await expect(title(page)).toHaveText(T[4]);
    await expect(page.locator(`${W} .ev`)).toHaveCount(5);
    await page.locator(`${W} [data-nwz-ev=tellDone][data-v=speak]`).click();
    await page.locator(`${W} [data-nwz-ev=tellFail][data-v=off]`).click();
    expect(await js(page, '[SET.novaTellDone,SET.novaTellFail]')).toEqual(['speak', 'off']);
    await expect(page.locator(`${W} [data-nwz-ev=tellDone][data-v=speak]`)).toHaveAttribute('aria-pressed', 'true');
    if (w === 'demo') await expect(page.locator(`${W} [data-nwz=wake]`)).toBeDisabled();
    await go(page, 'next');
    await expect(page.locator(`${W} .sum`)).toContainText('Kore, Butler AI, humor merciless');
    await expect(page.locator(`${W} .sum`)).toContainText('Claude finished (speak)');
    expect(await js<string>(page, `document.querySelector('${W} .sum').textContent`)).not.toContain('Claude failed');
  } finally {
    await js(page, `nwzEnd('later');novaSet(${JSON.stringify({ voice: before.voice, persona: before.persona, humor: before.humor })});[SET.novaTellDone,SET.novaTellFail]=${tells};applySettings(true);true`);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova cannot press the key buttons, and a script click does nothing', async (page, errors, w) => {
  await fresh(page, w);
  await open(page, 1);
  const ref = (id: string, sel: string) => js(page, `(NOVA_SEE.refs.set('${id}',document.querySelector('${W} ${sel}')),true)`);
  await ref('b9961', '[data-act=gsave]');
  await ref('b9962', '[data-act=gpaste]');
  await ref('b9963', 'input[data-nwz-f=gk]');
  for (const id of ['b9961', 'b9962']) expect(await js(page, `novaRunTool('use_helm',{action:'press',ref:'${id}'})`)).toEqual(NEVER);
  expect(await js(page, "novaRunTool('use_helm',{action:'type',ref:'b9963',text:'ok-nova-typed',enter:true})")).toEqual({ error: 'Nova never handles key secrets: paste the key yourself.' });
  await expect(gField(page)).toHaveValue('');
  // a script's click and Enter are not the user's
  await js(page, `document.querySelector('${W} input[data-nwz-f=gk]').value='ok-script-key';document.querySelector('${W} [data-act=gpaste]').click();document.querySelector('${W} [data-act=gsave]').click();true`);
  await js(page, `document.querySelector('${W} input[data-nwz-f=gk]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));true`);
  await page.waitForTimeout(800);
  await expect(page.locator(`${W} [data-nwz=gmsg]`)).toHaveText('');
  if (w === 'app') expect(await js<unknown[]>(page, 'desktop.helm.novaKeys()')).toHaveLength(0);
  else expect(await js<number>(page, 'NOVA.keys.length')).toBe(0);
  await js(page, "nwzEnd('later');true");
  expect(errors).toEqual([]);
}]);

bodies.push(['Settings > Nova has Set up Nova', async (page, errors, w) => {
  await fresh(page, w);
  await js(page, "openPrefs();pfShow('nova',false);true");
  await page.locator('.prefs [data-act=nova-setup]').click();
  await expect(title(page)).toHaveText(T[0]);
  await expect(page.locator('.prefs')).toHaveCount(0);
  await js(page, "nwzEnd('later');true");
  expect(errors).toEqual([]);
}]);

appOnly.push(['it opens once by itself after the first tour, never under automation or with Nova off', async (page, errors) => {
  await fresh(page, 'app');
  // under automation nothing opens unless forced
  expect(await js(page, 'nwzAfterTour()')).toBe(false);
  // the tour that started by itself calls it when it ends; a replayed tour does not
  await js(page, 'window.__nat=nwzAfterTour;window.__n=0;nwzAfterTour=()=>{__n++;return false};true');
  try {
    await js(page, "onbStart(false);onbEnd('skipped');true");
    await js(page, "onbStart(true);onbEnd('skipped');true");
    expect(await js(page, '__n')).toBe(1);
  } finally {
    await js(page, 'nwzAfterTour=window.__nat;delete window.__nat;true');
  }
  // seen before, or Nova off: no wizard
  await js(page, 'store.set(NWZ_KEY,1);true');
  expect(await js(page, 'nwzAfterTour(true)')).toBe(false);
  await js(page, 'store.set(NWZ_KEY,null);SET.nova=false;true');
  try {
    expect(await js(page, 'nwzAfterTour(true)')).toBe(false);
  } finally {
    await js(page, 'SET.nova=true;true');
  }
  expect(await js(page, 'nwzAfterTour(true)')).toBe(true);
  await expect(title(page)).toHaveText(T[0], { timeout: 5_000 });
  // no key: Set up later asks first, then Close
  await go(page, 'later');
  await expect(title(page)).toHaveText('Set up later?');
  await go(page, 'next');
  await expect(page.locator(W)).toHaveCount(0);
  expect(await js(page, 'nwzAfterTour(true)')).toBe(false);
  expect(errors).toEqual([]);
}]);

appOnly.push(['Paste reads the key in Rust, and the log has no key', async (page, errors, _w, sandbox) => {
  test.setTimeout(60_000);
  await fresh(page, 'app');
  await open(page, 1);
  fs.writeFileSync(`${sandbox}\\clip.txt`, 'ok-pasted-key-Pq42');
  try {
    await page.locator(`${W} [data-act=gpaste]`).click();
    await expect(page.locator(`${W} .saved .t`)).toContainText('Key works. Web search: yes.', { timeout: 20_000 });
    await expect(page.locator(`${W} .saved .ks`)).toHaveText('...Pq42');
    expect(await leaked(page, 'ok-pasted-key-Pq42')).toBe(false);
    // an empty clipboard says so
    fs.writeFileSync(`${sandbox}\\clip.txt`, 'nothing here');
    await page.locator(`${W} [data-act=rekey]`).click();
    await page.locator(`${W} [data-act=gpaste]`).click();
    await expect(page.locator(`${W} [data-nwz=gmsg]`)).toHaveText('The clipboard has no Google AI key. Copy it in AI Studio first.', { timeout: 20_000 });
  } finally {
    fs.rmSync(`${sandbox}\\clip.txt`, { force: true });
    await js(page, "nwzEnd('later');true");
  }
  const text = logFiles(sandboxLogs(sandbox!)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  expect(text).toContain('key search checked');
  expect(text).not.toContain('ok-pasted-key-Pq42');
  expect(text).not.toContain(CAN('app'));
  expect(errors).toEqual([]);
}]);

test.describe('Nova setup wizard (app)', { tag: ['@app', '@nova', '@onboarding'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, "nwzEnd('later');closePrefs(true);store.set(NWZ_KEY,null);true");
    await js(app.page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
    await js(app.page, 'desktop.helm.novaSearchKeyRemove().then(()=>true,()=>true)');
  });
  for (const [name, body] of [...bodies, ...appOnly]) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
});

test.describe('Nova setup wizard (demo)', { tag: ['@demo', '@nova', '@onboarding'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
