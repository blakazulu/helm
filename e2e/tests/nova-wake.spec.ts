import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp, type HelmApp } from '../fixtures/app';
import { sandboxData } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * "Hey Nova", the wake word (Settings > Nova, "Wake on Hey Nova"; Rust nova_wake.rs). Off by default. The app listens
 * only while the switch is on, on this PC (the microphone in shared mode, three small models), and a wake starts the
 * same talk as a click on Nova. The models are not part of Helm: it looks for melspectrogram.onnx,
 * embedding_model.onnx and hey_nova.onnx in <data>\wake and says "Wake word model not installed" with Open folder
 * when one is missing. Sandbox mode never opens a microphone: its listener hears only what nova_wake_feed feeds it,
 * and with HELM_E2E_WAKE=1 a loud feed stands in for the phrase (no models needed). The demo has no microphone: the
 * switch shows there, off and disabled.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Info = { on: boolean; installed: boolean; missing: string[]; state: string; wakes: number };
type Answer = { ok?: boolean; said?: string; error?: string };
const info = (page: Page) => js<Info>(page, 'desktop.helm.novaWakeGet()');
const tool = (page: Page, args: unknown) => js<Answer>(page, `novaRunTool('nova_settings',${JSON.stringify(args)})`);
const FILES = ['melspectrogram.onnx', 'embedding_model.onnx', 'hey_nova.onnx'];
const row = (page: Page) => page.locator('.prefs [data-nw=row]');
const sw = (page: Page) => row(page).locator('[data-sw=novaWake]');

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
}
async function openNova(page: Page) {
  await ready(page);
  await js(page, "closePrefs(true);openPrefs();pfShow('nova',false);true");
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova');
}
const wakeOf = (root: string) => JSON.parse(fs.readFileSync(path.join(sandboxData(root), 'settings.json'), 'utf8')).nova_wake;

test.describe('Wake on Hey Nova: the switch and the model files (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, 'closePrefs(true);desktop.helm.novaWakeSet(false).then(()=>true,()=>true)');
  });

  test('off by default; without the model files it says so, opens the folder, and cannot be turned on', async ({ app, sandbox }) => {
    const { page } = app;
    await openNova(page);
    // the row: what it does, and that the microphone stays open and nothing leaves the PC
    await expect(row(page)).toContainText('Wake on Hey Nova');
    await expect(row(page)).toContainText('The microphone stays open while Helm runs, and nothing leaves this PC until the phrase is heard.');
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    // Rust: off, nothing runs, all three files missing
    expect(await info(page)).toEqual({ on: false, installed: false, missing: FILES, state: 'off', wakes: 0 });
    await expect(row(page).locator('[data-nw=miss]')).toHaveText('Wake word model not installed');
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
    expect(fs.existsSync(path.join(sandboxData(sandbox), 'settings.json')) ? wakeOf(sandbox)?.on ?? false : false).toBe(false);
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
    await sw(page).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => wakeOf(sandbox)).toEqual({ on: true, threshold: 50, patience: 3, refractory_ms: 2000 });
    await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe('error');
    await expect(row(page).locator('[data-nw=note]')).toHaveText("The wake word model could not be loaded. Check the files in Helm's wake folder.", { timeout: 10_000 });
    await expect(row(page).getByRole('button', { name: 'Open folder' })).toBeVisible();
    // off again: the same switch element all along (it keeps its motion), nothing runs
    await sw(page).click();
    await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await info(page)).state).toBe('off');
    expect(wakeOf(sandbox).on).toBe(false);
    // the log names states only, never a path of the folder
    const lines = (await js<string>(page, 'log.text()')).split('\n').filter((l) => /wake/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('.helm-e2e');
    expect(app.consoleErrors).toEqual([]);
  });

  test('the test feed is refused outside sandbox mode only: here it is taken, and nothing wakes while the switch is off', async ({ app }) => {
    const { page } = app;
    await ready(page);
    expect(await js<string>(page, "window.__TAURI__.core.invoke('nova_wake_feed',{ms:1000,level:0.9}).then(()=>'ok',e=>String(e))")).toBe('ok');
    await page.waitForTimeout(400);
    expect(await info(page)).toMatchObject({ on: false, state: 'off', wakes: 0 });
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

  test('the phrase starts the talk a click starts, Nova stays hidden, and the listener pauses while it runs', async () => {
    const { page } = app;
    expect(await info(page)).toEqual({ on: false, installed: true, missing: [], state: 'off', wakes: 0 });
    await js(page, "desktop.helm.novaKeyAdd('Main','ok-1234').then(()=>true)");
    // by voice: Nova's own settings tool turns it on
    const on = await tool(page, { wake: true });
    expect(on.said, JSON.stringify(on)).toBe('Wake word on.');
    expect(wakeOf(root).on).toBe(true);
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    expect((await tool(page, {})).said).toMatch(/, wake word on\.$/);
    // quiet sound is not the phrase
    await feed(1200, 0.1);
    await page.waitForTimeout(500);
    expect(await info(page)).toMatchObject({ state: 'listening', wakes: 0 });
    expect(await js(page, 'NOVA.live')).toBe(false);
    // the phrase: one wake, a talk starts, the NOVA AI button lights, Nova stays hidden as it was
    const hidden = await js<boolean>(page, '!novaVisible()');
    await feed(1200, 0.9);
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    expect(await js<boolean>(page, '!novaVisible()')).toBe(hidden);
    expect(await info(page)).toMatchObject({ state: 'paused', wakes: 1 });
    // while the talk runs nothing is heard: no second wake, and the talk is not ended by one
    await feed(1200, 0.9);
    await page.waitForTimeout(500);
    expect((await info(page)).wakes).toBe(1);
    expect(await js(page, 'NOVA.live')).toBe(true);
    // the sandbox talk ends by itself; the listener listens again and wakes again
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 30_000 }).toBe(false);
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    await feed(1200, 0.9);
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 10_000 }).toBe(true);
    expect((await info(page)).wakes).toBe(2);
    await js(page, 'novaStop();true');
    await expect.poll(() => js(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
    // Rust's log: wakes with a rounded score, never audio
    expect(app.consoleErrors).toEqual([]);
  });

  test('Nova switched off holds the listener; without a key a wake only says so; the tool turns it off', async () => {
    const { page } = app;
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    const wakes = (await info(page)).wakes;
    // Nova off: the microphone is let go, nothing wakes
    await js(page, 'SET.nova=false;applySettings(true);true');
    await expect.poll(state).toBe('paused');
    await feed(1200, 0.9);
    await page.waitForTimeout(500);
    expect((await info(page)).wakes).toBe(wakes);
    await js(page, 'SET.nova=true;applySettings(true);true');
    await expect.poll(state).toBe('listening');
    // no key: the wake is heard, a toast says why nothing starts, Settings stays closed
    await noKeys();
    await feed(1200, 0.9);
    await expect(page.locator('#toast')).toHaveText('Hey Nova heard, but Nova has no Google AI key yet. Add one in Settings > Google AI keys.', { timeout: 10_000 });
    expect((await info(page)).wakes).toBe(wakes + 1);
    expect(await js<boolean>(page, '!PF.el&&!NOVA.live')).toBe(true);
    // the quiet time after a wake ends on its own
    await expect.poll(state, { timeout: 10_000 }).toBe('listening');
    // off by voice
    expect((await tool(page, { wake: false })).said).toBe('Wake word off.');
    await expect.poll(state).toBe('off');
    expect(wakeOf(root).on).toBe(false);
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
