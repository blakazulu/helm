import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp, type NovaApp } from '../fixtures/app';
import { logFiles, sandboxData, sandboxLogs } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * "Hey Nova", the wake word (Settings > Nova AI, "Wake on Hey Nova"; Rust nova_wake.rs). On until the user chooses (the
 * user, 2026-12-07; an old saved off the user never chose counts as on). The app listens only while the switch is on,
 * the model files are there and a Google AI key is saved, on this PC (the microphone in shared mode, three small models), and a wake starts the
 * same talk as a click on Nova AI. The models are not part of Nova: it reads melspectrogram.onnx,
 * embedding_model.onnx and hey_nova.onnx from <data>\wake and downloads the missing ones on first use (by itself a
 * moment after its start with the switch on, once per run; the switch, Try again and Nova AI's nova_settings too), each
 * pinned by size and SHA-256. The row shows it as round 49 A: a note under the description and a thin bar; a failure
 * says why with Try again. Sandbox mode never touches the network: its download copies from NOVA_E2E_WAKE_SRC (no such
 * variable: it fails as offline), checked against that folder's pins.json, NOVA_E2E_WAKE_SLOW slowing it down. Sandbox
 * mode never opens a microphone: its listener hears only what nova_wake_feed feeds it, and with NOVA_E2E_WAKE=1 a loud
 * feed stands in for the phrase (no models needed). The demo has no microphone: the switch shows there, off and
 * disabled.
 * Nothing here waits a fixed time: `chunks` (the 80 ms pieces the listener scored) says when a feed was heard, and that
 * a feed was not. A wake talk is checked through Rust's log (counts and timings only): the chime that went to the
 * sandbox speaker, the frames handed over from the listener, and what the scripted link was sent.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Fetch = { running: boolean; done: number; total: number; failed: string | null };
type Info = { on: boolean; installed: boolean; missing: string[]; state: string; wakes: number; chunks: number; fetch: Fetch };
const NO_FETCH: Fetch = { running: false, done: 0, total: 0, failed: null };
type Answer = { ok?: boolean; said?: string; error?: string };
const info = (page: Page) => js<Info>(page, 'desktop.nova.novaWakeGet()');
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
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI');
}
const wakeOf = (root: string) => JSON.parse(fs.readFileSync(path.join(sandboxData(root), 'settings.json'), 'utf8')).nova_wake;

test.describe('Wake on Hey Nova: the switch and the model files (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, 'closePrefs(true);desktop.nova.novaWakeSet(false).then(()=>true,()=>true)');
  });

  test('on by default; without the model files it tries to download them once at start, says why it could not, and offers Try again', async ({ app, sandbox }) => {
    const { page } = app;
    const rust = (re: RegExp) =>
      logFiles(sandboxLogs(sandbox))
        .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
        .filter((l) => re.test(l));
    await openNova(page);
    // the row: what it does, and that the microphone stays open and nothing leaves the PC
    await expect(row(page)).toContainText('Wake on Hey Nova');
    await expect(row(page)).toContainText('The microphone stays open while Nova runs, and nothing leaves this PC until the phrase is heard.');
    // and that it is not exact
    await expect(row(page)).toContainText('Words that sound like it can start a talk too.');
    // on, as the user never chose; the files are missing, so Nova tried to download them once at its start: this
    // sandbox has no download folder, which is no internet
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => (await info(page)).fetch.failed, { timeout: 15_000 }).toBe('offline');
    expect(await info(page)).toEqual({ on: true, installed: false, missing: FILES, state: 'nomodel', wakes: 0, chunks: 0, fetch: { running: false, done: 0, total: 3_273_939, failed: 'offline' } });
    expect(rust(/nova wake fetch at start/).length).toBe(1);
    await expect.poll(() => rust(/nova wake fetch failed/).length).toBe(1);
    expect(rust(/nova wake fetch failed/)[0]).toMatch(/reason="?offline"?/);
    // the row says why in one line, with Try again; Open folder is only for files that would not load
    const failed = row(page).locator('[data-nw=failed]');
    await expect(failed).toHaveText('Could not download the wake word: no internet. Nova tries again when it next starts.');
    await expect(row(page).getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(row(page).getByRole('button', { name: 'Open folder' })).toBeHidden();
    await expect(row(page).locator('[data-nw=bar]')).toBeHidden();
    // Try again: one more try, no loop
    await row(page).getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => rust(/nova wake fetch failed/).length, { timeout: 15_000 }).toBe(2);
    await expect.poll(async () => (await info(page)).fetch).toMatchObject({ running: false, failed: 'offline' });
    await expect(failed).toBeVisible();
    // it can be turned off, and that is the user's choice, saved; off, it says what turning it on does
    await expect(sw(page)).toBeEnabled();
    await flip(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => wakeOf(sandbox)).toMatchObject({ on: false, chosen: true });
    expect(await info(page)).toMatchObject({ on: false, state: 'off' });
    await expect(row(page).locator('[data-nw=note]')).toHaveText('Turning it on downloads the wake word, about 3.3 MB.');
    await expect(row(page).getByRole('button', { name: 'Try again' })).toBeHidden();
    // and it can be turned on again without the files: Rust downloads them (here: fails again, as offline)
    await expect(sw(page)).toBeEnabled();
    const fails = rust(/nova wake fetch failed/).length;
    // through the page, as the switch and Nova AI do (NWK follows what Rust answers)
    expect(await js<boolean>(page, 'novaWakeSet(true).then(()=>NWK.on)')).toBe(true);
    await expect.poll(() => rust(/nova wake fetch failed/).length, { timeout: 15_000 }).toBe(fails + 1);
    expect(await js<string>(page, 'novaWakeSet(false).then(()=>NWK.state)')).toBe('off');
    // by voice too: Nova AI says it downloads first
    expect((await tool(page, { wake: true })).said).toBe('Wake word on (Nova is downloading it first, about 3.3 MB).');
    await expect.poll(() => rust(/nova wake fetch failed/).length, { timeout: 15_000 }).toBe(fails + 2);
    expect((await tool(page, { wake: false })).said).toBe('Wake word off.');
    expect(wakeOf(sandbox).on).toBe(false);
    // the log names files, sizes and reasons, never an address or a path of the sandbox
    const lines = rust(/wake/).join('\n');
    expect(lines).not.toMatch(/https?:|github|\.nova-e2e/);
    // no dashes or emojis in the row
    expect(await row(page).innerText()).not.toMatch(/[\u2013\u2014\u{1F300}-\u{1FAFF}]/u);
    expect(app.consoleErrors).toEqual([]);
  });

  test('with the files there the switch works; files that are not models say so and it can be turned off again', async ({ app, sandbox }) => {
    const { page } = app;
    const dir = path.join(sandboxData(sandbox), 'wake');
    fs.mkdirSync(dir, { recursive: true });
    await openNova(page);
    // off (the test before chose so), and it could be turned on: that would download the files
    await expect(sw(page)).toBeEnabled();
    // two of three: still missing, by name
    for (const f of FILES.slice(0, 2)) fs.writeFileSync(path.join(dir, f), 'not a model');
    expect((await info(page)).missing).toEqual(['hey_nova.onnx']);
    fs.writeFileSync(path.join(dir, FILES[2]), 'not a model');
    // back in Nova with the section open: the row reads the folder again
    await js(page, "window.dispatchEvent(new Event('focus'));true");
    await expect.poll(() => js(page, 'NWK.installed')).toBe(true);
    await expect(row(page).locator('[data-nw=note]')).toHaveCount(0);
    await expect(sw(page)).toBeEnabled();
    await expect(row(page).getByRole('button', { name: 'Open folder' })).toBeHidden();
    // on: saved in Nova's settings file with the default numbers; these files are no models, and the row says so
    await flip(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => wakeOf(sandbox)).toEqual({ on: true, chosen: true, threshold: 50, patience: 3, refractory_ms: 2000, keep_sound: false });
    // no Google AI key yet: nothing listens, and the row says when it will
    expect((await info(page)).state).toBe('nokey');
    await expect(row(page).locator('[data-nw=note]')).toHaveText('Nova listens once a Google AI key is saved.');
    // a key saved: the listener starts (these files are no models, so it says so); the row trusts Rust's state once the wake is on, also for a key
    // added where the page did not see it (here straight through the command, as another Nova would)
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>true)");
    await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe('error');
    // the row heard it from Rust's state event (nothing here reads the state again)
    await expect.poll(() => js(page, 'NWK.state'), { timeout: 10_000 }).toBe('error');
    await expect(row(page).locator('[data-nw=note]')).toHaveText("The wake word model could not be loaded. Check the files in Nova's wake folder.", { timeout: 10_000 });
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
    expect(lines.join('\n')).not.toContain('.nova-e2e');
    await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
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
  let app: NovaApp;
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
  const noKeys = () => js(app.page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');

  test.beforeAll(async () => {
    root = makeSandbox();
    // NOVA_E2E_WAKE: the listener runs without model files and takes a loud feed for the phrase
    ({ app, stop } = await launchApp(root, { NOVA_E2E_WAKE: '1' }));
    await ready(app.page);
  });
  test.afterAll(async () => {
    await stop?.();
    if (root) await removeSandbox(root);
  });

  test('on by default: it listens once a key is saved, the phrase starts the talk a click starts, Nova AI stays hidden, and the listener pauses while it runs', async () => {
    const { page } = app;
    // on, as the user never chose, but no key yet: nothing listens
    expect(await info(page)).toEqual({ on: true, installed: true, missing: [], state: 'nokey', wakes: 0, chunks: 0, fetch: NO_FETCH });
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>true)");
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
    // the phrase: one wake, a talk starts, the NOVA AI button lights, Nova AI stays hidden as it was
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
    expect(rust(/wake/).join('\n')).not.toContain('.nova-e2e');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Nova AI switched off holds the listener; without a key a wake only says so; the tool turns it off', async () => {
    const { page } = app;
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    const wakes = (await info(page)).wakes;
    // the open row follows Rust's state events at once: another Nova listening is said in plain words
    await openNova(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await js(page, "novaWakeState('other');true");
    await expect(row(page).locator('[data-nw=note]')).toHaveText('Another Nova window is listening.');
    await js(page, "novaWakeState('listening');true");
    await expect(row(page).locator('[data-nw=note]')).toHaveCount(0);
    // Nova AI off: the microphone is let go (the row's state follows by itself), nothing wakes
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
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>true)");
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

test.describe('Wake on Hey Nova: the model download (app, fake download)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  let root = '';
  let src = '';
  let app: NovaApp;
  let stop: () => Promise<void>;
  // three stand-in files, 1.2 MB in all: 20 pieces of 64 KB, each followed by a pause (NOVA_E2E_WAKE_SLOW), so a test
  // sees the download half way
  const SIZES = [400_000, 500_000, 300_000];
  const bytes = SIZES.map((n, i) => Buffer.alloc(n, i + 1));
  const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
  /** The pins the fake download checks against; `wrong` names a file whose hash does not match. */
  const pins = (wrong?: string) =>
    fs.writeFileSync(
      path.join(src, 'pins.json'),
      JSON.stringify(Object.fromEntries(FILES.map((f, i) => [f, { size: SIZES[i], sha256: f === wrong ? '0'.repeat(64) : sha(bytes[i]) }]))),
    );
  const wakeDir = () => path.join(sandboxData(root), 'wake');
  const parts = () => (fs.existsSync(wakeDir()) ? fs.readdirSync(wakeDir()).filter((f) => f.endsWith('.part')) : []);
  const rust = (re: RegExp) =>
    logFiles(sandboxLogs(root))
      .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
      .filter((l) => re.test(l));
  const state = async () => (await info(app.page)).state;
  /** Off, the files gone, Settings > Nova AI open: the next turn on downloads them all. */
  async function fresh() {
    const { page } = app;
    await js(page, 'closePrefs(true);desktop.nova.novaWakeSet(false).then(()=>true)');
    await expect.poll(async () => (await info(page)).fetch.running).toBe(false);
    for (const f of FILES) fs.rmSync(path.join(wakeDir(), f), { force: true });
    await openNova(page);
    await expect.poll(() => js(page, 'NWK.installed===false&&NWK.on===false')).toBe(true);
  }
  const downloading = (page: Page) => row(page).locator('[data-nw=fetch]');

  test.beforeAll(async () => {
    root = makeSandbox();
    src = path.join(root, 'wake-src');
    fs.mkdirSync(src);
    FILES.forEach((f, i) => fs.writeFileSync(path.join(src, f), bytes[i]));
    pins();
    // NOVA_E2E_WAKE: the stand-in listener; NOVA_E2E_WAKE_SRC: the files count as missing until downloaded from there
    ({ app, stop } = await launchApp(root, { NOVA_E2E_WAKE: '1', NOVA_E2E_WAKE_SRC: src, NOVA_E2E_WAKE_SLOW: '150' }));
    await ready(app.page);
  });
  test.afterAll(async () => {
    await stop?.();
    if (root) await removeSandbox(root);
  });

  test('on by default, a new PC downloads the files by itself after the start; turned on without them, it walks from downloading to listening', async () => {
    const { page } = app;
    // the start's download: once, all three files, then the listener as the switch says (no key yet)
    await expect.poll(async () => (await info(page)).installed, { timeout: 20_000 }).toBe(true);
    await expect.poll(() => rust(/nova wake fetch done/).length).toBe(1);
    expect(rust(/nova wake fetch at start/).length).toBe(1);
    expect(rust(/nova wake file fetched/).length).toBe(3);
    expect(parts()).toEqual([]);
    await expect.poll(state).toBe('nokey');
    expect((await info(page)).fetch).toEqual({ running: false, done: 1_200_000, total: 1_200_000, failed: null });
    // files there and matching are never downloaded again: a key starts the listener at once
    await js(page, "desktop.nova.novaKeyAdd('Main','ok-1234').then(()=>true)");
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    expect(rust(/nova wake file fetched/).length).toBe(3);
    // off, the files gone: turning it on downloads them, and the row shows it (round 49 A)
    await fresh();
    await flip(page);
    await expect(downloading(page)).toBeVisible({ timeout: 10_000 });
    await expect(downloading(page)).toHaveText(/^Downloading the wake word, \d\.\d of 1\.2 MB$/);
    expect(await downloading(page).evaluate((e) => getComputedStyle(e).fontVariantNumeric)).toBe('tabular-nums');
    await expect(row(page).locator('[data-nw=bar]')).toBeVisible();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    // the note counts up (repainted at most once a frame from Rust's progress, at most every 100 ms)
    const first = await downloading(page).innerText();
    await expect.poll(() => downloading(page).innerText(), { timeout: 10_000 }).not.toBe(first);
    // then the files are in and the listener starts: the note and the bar go, nothing else shows
    await expect.poll(state, { timeout: 20_000 }).toBe('listening');
    await expect.poll(() => js(page, 'NWK.state')).toBe('listening');
    await expect(downloading(page)).toHaveCount(0);
    await expect(row(page).locator('[data-nw=bar]')).toBeHidden();
    await expect(row(page).locator('[data-nw=notes] small')).toHaveCount(0);
    expect(parts()).toEqual([]);
    await expect.poll(() => rust(/nova wake fetch done/).length).toBe(2);
    // and it wakes on the stand-in phrase
    await js(page, "window.__TAURI__.core.invoke('nova_wake_feed',{ms:1200,level:0.9}).then(()=>true)");
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    await js(page, 'novaStop();true');
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a failed download says why with Try again, which fetches only what is still missing', async () => {
    const { page } = app;
    await fresh();
    // the word's file does not match its pin: the first two come in, it is deleted, and the row says so
    pins(FILES[2]);
    await flip(page);
    await expect(row(page).locator('[data-nw=failed]')).toHaveText(
      'Could not download the wake word: the file was not the expected one. Nova tries again when it next starts.',
      { timeout: 20_000 },
    );
    expect(await info(page)).toMatchObject({ on: true, installed: false, missing: [FILES[2]], state: 'nomodel', fetch: { running: false, failed: 'mismatch' } });
    expect(parts()).toEqual([]);
    expect(fs.existsSync(path.join(wakeDir(), FILES[2]))).toBe(false);
    await expect.poll(() => rust(/nova wake fetch failed/).length).toBeGreaterThan(0);
    expect(rust(/nova wake fetch failed/).pop()).toMatch(/reason="?mismatch"?.*file="?hey_nova\.onnx"?|file="?hey_nova\.onnx"?.*reason="?mismatch"?/);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await expect(row(page).locator('[data-nw=bar]')).toBeHidden();
    // nothing tries again by itself
    const fetched = rust(/nova wake file fetched/).length;
    const tryAgain = row(page).getByRole('button', { name: 'Try again' });
    await expect(tryAgain).toBeVisible();
    // the file gone from its source: no internet, said in plain words
    fs.renameSync(path.join(src, FILES[2]), path.join(src, 'away'));
    await tryAgain.click();
    await expect(row(page).locator('[data-nw=failed]')).toHaveText(
      'Could not download the wake word: no internet. Nova tries again when it next starts.',
      { timeout: 20_000 },
    );
    // back, with the right pin: Try again fetches the one file and the listener starts
    fs.renameSync(path.join(src, 'away'), path.join(src, FILES[2]));
    pins();
    await tryAgain.click();
    await expect.poll(state, { timeout: 20_000 }).toBe('listening');
    await expect(row(page).locator('[data-nw=failed]')).toHaveCount(0);
    await expect(tryAgain).toBeHidden();
    await expect.poll(() => rust(/nova wake file fetched/).length).toBe(fetched + 1);
    expect((await info(page)).fetch).toMatchObject({ running: false, failed: null, total: SIZES[2] });
    expect(app.consoleErrors).toEqual([]);
  });

  test('turning the switch off half way stops the download and leaves nothing behind', async () => {
    const { page } = app;
    await fresh();
    await flip(page);
    await expect(downloading(page)).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => (await info(page)).fetch.done, { timeout: 10_000 }).toBeGreaterThan(0);
    await flip(page);
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await info(page)).fetch.running, { timeout: 10_000 }).toBe(false);
    await expect.poll(() => rust(/nova wake fetch stopped/).length, { timeout: 10_000 }).toBe(1);
    // no failure to show, no part file, the rest still missing, nothing listens
    const i = await info(page);
    expect(i).toMatchObject({ on: false, installed: false, state: 'off', fetch: { running: false, failed: null } });
    expect(i.missing.length).toBeGreaterThan(0);
    expect(parts()).toEqual([]);
    await expect(downloading(page)).toHaveCount(0);
    await expect(row(page).locator('[data-nw=bar]')).toBeHidden();
    await expect(row(page).locator('[data-nw=failed]')).toHaveCount(0);
    await expect(row(page).locator('[data-nw=note]')).toHaveText('Turning it on downloads the wake word, about 3.3 MB.');
    // the log: files, sizes, timings and reason words, never an address or a path
    expect(rust(/wake/).join('\n')).not.toMatch(/https?:|github|\.nova-e2e|wake-src/);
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
    // the download's parts are the app's only: no Try again, no bar, no note
    await expect(row(page).locator('[data-act=nova-wake-retry]')).toHaveCount(0);
    await expect(row(page).locator('[data-nw=bar]')).toHaveCount(0);
    await expect(row(page).locator('[data-nw=notes]')).toHaveCount(0);
    expect((await tool(page, { wake: true })).error).toBe('The wake word works in the Nova app. This demo has no microphone.');
    expect((await tool(page, {})).said).not.toMatch(/wake word/);
    expect(preview.consoleErrors).toEqual([]);
  });
});
