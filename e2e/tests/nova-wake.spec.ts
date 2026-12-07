import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp, type HelmApp } from '../fixtures/app';
import { logFiles, sandboxData, sandboxLogs } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * "Hey Nova", the wake word (Settings > Nova, "Wake on Hey Nova"; Rust nova_wake.rs). On until the user chooses (the
 * user, 2026-12-07; an old saved off the user never chose counts as on). The app listens only while the switch is on,
 * the model files are there and a Google AI key is saved, on this PC (the microphone in shared mode, three small models), and a wake starts the
 * same talk as a click on Nova. The models are not part of Helm: it looks for melspectrogram.onnx,
 * embedding_model.onnx and hey_nova.onnx in <data>\wake and says "Wake word model not installed" with Open folder
 * when one is missing. Sandbox mode never opens a microphone: its listener hears only what nova_wake_feed feeds it,
 * and with HELM_E2E_WAKE=1 a loud feed stands in for the phrase (no models needed). The demo has no microphone: the
 * switch shows there, off and disabled.
 * Nothing here waits a fixed time: `chunks` (the 80 ms pieces the listener scored) says when a feed was heard, and that
 * a feed was not. A wake talk is checked through Rust's log (counts and timings only): the chime that went to the
 * sandbox speaker, the frames handed over from the listener, and what the scripted link was sent.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Info = { on: boolean; installed: boolean; missing: string[]; state: string; wakes: number; chunks: number };
type Answer = { ok?: boolean; said?: string; error?: string };
const info = (page: Page) => js<Info>(page, 'desktop.helm.novaWakeGet()');
const tool = (page: Page, args: unknown) => js<Answer>(page, `novaRunTool('nova_settings',${JSON.stringify(args)})`);
const FILES = ['melspectrogram.onnx', 'embedding_model.onnx', 'hey_nova.onnx'];
const row = (page: Page) => page.locator('.prefs [data-nw=row]');
const sw = (page: Page) => row(page).locator('[data-sw=novaWake]');
/** The switch changes Settings' draft (round 44 A): Apply sets it. */
async function flip(page: Page) {
  await sw(page).click();
  await page.locator('.prefs [data-act=nova-apply]').click();
}

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
}
async function openNova(page: Page) {
  await ready(page);
  await js(page, "NOVA.edit={};closePrefs(true);openPrefs();pfShow('nova',false);novaFoldGo('listen');true");
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova');
}
const wakeOf = (root: string) => JSON.parse(fs.readFileSync(path.join(sandboxData(root), 'settings.json'), 'utf8')).nova_wake;

test.describe('Wake on Hey Nova: the switch and the model files (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, 'closePrefs(true);desktop.helm.novaWakeSet(false).then(()=>true,()=>true)');
  });

  test('on by default; without the model files it says so, opens the folder, nothing listens, and it cannot be turned on again once off', async ({ app, sandbox }) => {
    const { page } = app;
    await openNova(page);
    // the row: what it does, and that the microphone stays open and nothing leaves the PC
    await expect(row(page)).toContainText('Wake on Hey Nova');
    await expect(row(page)).toContainText('The microphone stays open while Helm runs, and nothing leaves this PC until the phrase is heard.');
    // and that it is not exact
    await expect(row(page)).toContainText('Words that sound like it can start a talk too.');
    // on, as the user never chose; nothing runs without the files (sandbox mode never opens a microphone anyway)
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    expect(await info(page)).toEqual({ on: true, installed: false, missing: FILES, state: 'nomodel', wakes: 0, chunks: 0 });
    await expect(row(page).locator('[data-nw=miss]')).toHaveText('Wake word model not installed');
    // it can be turned off, and that is the user's choice, saved
    await expect(sw(page)).toBeEnabled();
    await flip(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => wakeOf(sandbox)).toMatchObject({ on: false, chosen: true });
    expect(await info(page)).toMatchObject({ on: false, state: 'off' });
    await expect(sw(page)).toBeDisabled();
    // Open folder makes Helm's wake folder (sandbox mode opens no Explorer window)
    const dir = path.join(sandboxData(sandbox), 'wake');
    expect(fs.existsSync(dir)).toBe(false);
    await row(page).getByRole('button', { name: 'Open folder' }).click();
    await expect.poll(() => fs.existsSync(dir)).toBe(true);
    // neither Rust nor Nova's own tool turns it on without the files, and nothing is saved
    expect(await js<string>(page, 'desktop.helm.novaWakeSet(true).then(()=>"on",e=>novaCode(e))')).toBe('ENOMODEL');
    expect((await tool(page, { wake: true })).error).toMatch(/model is not installed/);
    expect((await info(page)).on).toBe(false);
    expect(wakeOf(sandbox).on).toBe(false);
    // no dashes or emojis in the row
    expect(await row(page).innerText()).not.toMatch(/[\u2013\u2014\u{1F300}-\u{1FAFF}]/u);
    expect(app.consoleErrors).toEqual([]);
  });

  test('with the files there the switch works; files that are not models say so and it can be turned off again', async ({ app, sandbox }) => {
    const { page } = app;
    const dir = path.join(sandboxData(sandbox), 'wake');
    fs.mkdirSync(dir, { recursive: true });
    await openNova(page);
    await expect(sw(page)).toBeDisabled();
    // two of three: still missing, by name
    for (const f of FILES.slice(0, 2)) fs.writeFileSync(path.join(dir, f), 'not a model');
    expect((await info(page)).missing).toEqual(['hey_nova.onnx']);
    fs.writeFileSync(path.join(dir, FILES[2]), 'not a model');
    // back in Helm with the section open: the row reads the folder again
    await js(page, "window.dispatchEvent(new Event('focus'));true");
    await expect(row(page).locator('[data-nw=miss]')).toHaveCount(0);
    await expect(sw(page)).toBeEnabled();
    await expect(row(page).getByRole('button', { name: 'Open folder' })).toBeHidden();
    // on: saved in Helm's settings file with the default numbers; these files are no models, and the row says so
    await flip(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => wakeOf(sandbox)).toEqual({ on: true, chosen: true, threshold: 50, patience: 3, refractory_ms: 2000 });
    // no Google AI key yet: nothing listens, and the row says when it will
    expect((await info(page)).state).toBe('nokey');
    await expect(row(page).locator('[data-nw=note]')).toHaveText('Helm listens once a Google AI key is saved.');
    // a key saved: the listener starts (these files are no models, so it says so); the row trusts Rust's state once the wake is on, also for a key
    // added where the page did not see it (here straight through the command, as another Helm would)
    await js(page, "desktop.helm.novaKeyAdd('Main','ok-1234').then(()=>true)");
    await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe('error');
    // the row heard it from Rust's state event (nothing here reads the state again)
    await expect.poll(() => js(page, 'NWK.state'), { timeout: 10_000 }).toBe('error');
    await expect(row(page).locator('[data-nw=note]')).toHaveText("The wake word model could not be loaded. Check the files in Helm's wake folder.", { timeout: 10_000 });
    await expect(row(page).getByRole('button', { name: 'Open folder' })).toBeVisible();
    // off again: the same switch element all along (it keeps its motion), nothing runs
    await flip(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await info(page)).state).toBe('off');
    await expect.poll(() => js(page, 'NWK.state')).toBe('off');
    await expect(row(page).locator('[data-nw=note]')).toHaveCount(0);
    expect(wakeOf(sandbox).on).toBe(false);
    // the log names states only, never a path of the folder
    const lines = (await js<string>(page, 'log.text()')).split('\n').filter((l) => /wake/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('.helm-e2e');
    await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
    expect(app.consoleErrors).toEqual([]);
  });

  test('the test feed is refused outside sandbox mode only: here it is taken, and nothing wakes while the switch is off', async ({ app }) => {
    const { page } = app;
    await ready(page);
    const before = await info(page);
    expect(before).toMatchObject({ on: false, state: 'off', wakes: 0 });
    expect(await js<string>(page, "window.__TAURI__.core.invoke('nova_wake_feed',{ms:1000,level:0.9}).then(()=>'ok',e=>String(e))")).toBe('ok');
    // no listener runs while the switch is off, so nobody scores the feed: not one piece more
    expect(await info(page)).toEqual(before);
    expect(await js(page, 'NOVA.live')).toBe(false);
  });
});

test.describe('Wake on Hey Nova: a wake starts a talk (app, stand-in model)', { tag: ['@nova', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  let root = '';
  let app: HelmApp;
  let stop: () => Promise<void>;
  const feed = (ms: number, level: number) =>
    js(app.page, `window.__TAURI__.core.invoke('nova_wake_feed',{ms:${ms},level:${level}}).then(()=>true)`);
  const state = async () => (await info(app.page)).state;
  /** The 80 ms pieces the listener scored so far. */
  const scored = async () => (await info(app.page)).chunks;
  /** The lines of Rust's log that match. */
  const rust = (re: RegExp) =>
    logFiles(sandboxLogs(root))
      .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
      .filter((l) => re.test(l));
  const num = (line: string, key: string) => Number(new RegExp(`\\b${key}=(\\d+)`).exec(line)?.[1] ?? NaN);
  // (a log line is the message, two spaces, then its fields)
  const CHIME = /nova wake talk {2}chime_ms=/;
  const HANDED = /nova wake talk takes what was said since the phrase/;
  const LINK = /nova sandbox link closed/;
  const ENDED = /nova session end/;
  const noKeys = () => js(app.page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');

  test.beforeAll(async () => {
    root = makeSandbox();
    // HELM_E2E_WAKE: the listener runs without model files and takes a loud feed for the phrase
    ({ app, stop } = await launchApp(root, { HELM_E2E_WAKE: '1' }));
    await ready(app.page);
  });
  test.afterAll(async () => {
    await stop?.();
    if (root) await removeSandbox(root);
  });

  test('on by default: it listens once a key is saved, the phrase starts the talk a click starts, Nova stays hidden, and the listener pauses while it runs', async () => {
    const { page } = app;
    // on, as the user never chose, but no key yet: nothing listens
    expect(await info(page)).toEqual({ on: true, installed: true, missing: [], state: 'nokey', wakes: 0, chunks: 0 });
    await js(page, "desktop.helm.novaKeyAdd('Main','ok-1234').then(()=>true)");
    // a key saved starts it, and the user's choice is still open (nothing written as chosen)
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    expect(fs.existsSync(path.join(sandboxData(root), 'settings.json')) ? wakeOf(root)?.chosen ?? false : false).toBe(false);
    // by voice it is already on
    expect((await tool(page, { wake: true })).said).toBe('Already so.');
    expect((await tool(page, {})).said).toMatch(/, wake word on\.$/);
    // quiet sound is not the phrase: all of it was scored (1.2 s is 15 pieces of 80 ms) and nothing woke
    const quiet = await scored();
    await feed(1200, 0.1);
    await expect.poll(scored).toBeGreaterThanOrEqual(quiet + 15);
    expect(await info(page)).toMatchObject({ state: 'listening', wakes: 0 });
    expect(await js(page, 'NOVA.live')).toBe(false);
    expect(rust(CHIME)).toEqual([]);
    // the phrase: one wake, a talk starts, the NOVA AI button lights, Nova stays hidden as it was
    const hidden = await js<boolean>(page, '!novaVisible()');
    await feed(1200, 0.9);
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    expect(await js<boolean>(page, '!novaVisible()')).toBe(hidden);
    expect(await info(page)).toMatchObject({ state: 'paused', wakes: 1 });
    // a wake talk (the page said so to Rust): its chime went to the speaker, a short one
    await expect.poll(() => rust(CHIME).length, { timeout: 10_000 }).toBe(1);
    const chime = num(rust(CHIME)[0], 'chime_ms');
    expect(chime).toBeGreaterThanOrEqual(150);
    expect(chime).toBeLessThanOrEqual(250);
    // and what the listener heard after the phrase (the rest of the feed) was handed to the talk when its own
    // microphone brought its first frame
    await expect.poll(() => rust(HANDED).length, { timeout: 10_000 }).toBe(1);
    const handed = num(rust(HANDED)[0], 'frames');
    expect(handed).toBeGreaterThan(0);
    // while the talk runs nothing is heard: no second wake, and the talk is not ended by one
    const atWake = await scored();
    await feed(1200, 0.9);
    expect((await info(page)).wakes).toBe(1);
    expect(await js(page, 'NOVA.live')).toBe(true);
    // the sandbox talk ends by itself; the listener listens again, and of what was fed meanwhile not one piece
    // was scored (the microphone opens empty)
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 30_000 }).toBe(false);
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    expect(await info(page)).toMatchObject({ wakes: 1, chunks: atWake });
    // the scripted link got every handed frame: only they are loud (the sandbox microphone is quiet), and they
    // went up although the chime was still playing
    await expect.poll(() => rust(LINK).length, { timeout: 10_000 }).toBe(1);
    expect(num(rust(LINK)[0], 'loud')).toBe(handed);
    expect(num(rust(LINK)[0], 'audio')).toBeGreaterThanOrEqual(handed);
    // and it wakes again
    await feed(1200, 0.9);
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    expect((await info(page)).wakes).toBe(2);
    await js(page, 'novaStop();true');
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
    await expect.poll(() => rust(CHIME).length, { timeout: 10_000 }).toBe(2);
    // Rust's log: one line per wake with its score, never a path of the sandbox
    expect(rust(/nova wake {2}score=\d/).length).toBe(2);
    expect(rust(/wake/).join('\n')).not.toContain('.helm-e2e');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Nova switched off holds the listener; without a key a wake only says so; the tool turns it off', async () => {
    const { page } = app;
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    const wakes = (await info(page)).wakes;
    // the open row follows Rust's state events at once: another Helm listening is said in plain words
    await openNova(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await js(page, "novaWakeState('other');true");
    await expect(row(page).locator('[data-nw=note]')).toHaveText('Another Helm window is listening.');
    await js(page, "novaWakeState('listening');true");
    await expect(row(page).locator('[data-nw=note]')).toHaveCount(0);
    // Nova off: the microphone is let go (the row's state follows by itself), nothing wakes
    await js(page, 'SET.nova=false;applySettings(true);true');
    await expect.poll(state).toBe('paused');
    await expect.poll(() => js(page, 'NWK.state')).toBe('paused');
    const held = await scored();
    await feed(1200, 0.9);
    expect((await info(page)).wakes).toBe(wakes);
    await js(page, 'SET.nova=true;applySettings(true);true');
    await expect.poll(state).toBe('listening');
    await expect.poll(() => js(page, 'NWK.state')).toBe('listening');
    // of what was fed while it was held not one piece was scored
    expect(await info(page)).toMatchObject({ wakes, chunks: held });
    await js(page, 'closePrefs(true);true');
    // no key: nothing listens (a wake could start no talk), nothing is scored, and a key brings it back
    await noKeys();
    await expect.poll(state).toBe('nokey');
    const keyless = await scored();
    await feed(1200, 0.9);
    expect(await info(page)).toMatchObject({ wakes, chunks: keyless });
    await js(page, "desktop.helm.novaKeyAdd('Main','ok-1234').then(()=>true)");
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    // a wake talk, then a click soon after it is a talk like any other: the page did not say "wake", so Rust plays no
    // chime and hands nothing over
    await feed(1200, 0.9);
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    await js(page, 'novaStop();true');
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    const [chimes, handovers, ends] = [rust(CHIME).length, rust(HANDED).length, rust(ENDED).length];
    await js(page, 'NOVA.tapAt=-1e9;novaOnTalk();true');
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    await js(page, 'novaStop();true');
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
    // the log is written in order: once this talk's end is there, a chime of it would be too
    await expect.poll(() => rust(ENDED).length, { timeout: 10_000 }).toBe(ends + 1);
    expect([rust(CHIME).length, rust(HANDED).length]).toEqual([chimes, handovers]);
    // the quiet time after a wake ends on its own
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    // off by voice
    expect((await tool(page, { wake: false })).said).toBe('Wake word off.');
    await expect.poll(state).toBe('off');
    expect(wakeOf(root)).toMatchObject({ on: false, chosen: true });
    expect((await tool(page, { wake: 'off' })).said).toBe('Already so.');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Wake on Hey Nova (demo)', { tag: ['@nova', '@settings', '@demo'] }, () => {
  test('the demo shows the switch off and disabled, and says it has no microphone', async ({ preview }) => {
    const { page } = preview;
    await openNova(page);
    await expect(row(page)).toContainText('Wake on Hey Nova');
    await expect(row(page)).toContainText('This demo has no microphone.');
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect(sw(page)).toBeDisabled();
    await expect(row(page).getByRole('button', { name: 'Open folder' })).toHaveCount(0);
    expect((await tool(page, { wake: true })).error).toBe('The wake word works in the Helm app. This demo has no microphone.');
    expect((await tool(page, {})).said).not.toMatch(/wake word/);
    expect(preview.consoleErrors).toEqual([]);
  });
});
