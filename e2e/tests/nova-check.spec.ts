import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova check (round 81 B; plan .superpowers/sdd/2026-12-19-nova-check): the rows the check card shows, one per thing
 * Nova needs (the Google AI key, web search, the microphone, the speaker, Hey Nova, today's Gemini use, the connection).
 * nkRows is pure: it turns what the run read (keys, the Tavily key, Rust's nova_check, the wake word state and the picked
 * devices) into rows {id, s, n, t, pct?, fix?}. Each test starts from an input where all is fine and changes one thing.
 * Every test runs in the app and the demo.
 */

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];
type Row = { id: string; s: string; n: string; t: string; pct?: number; fix?: { label: string; act: string } };
type Input = {
  keys: object[];
  tavily: boolean;
  check: {
    mic: string; inputs: string[] | null; outputs: string[] | null; pick: { kind: string; model: string | null };
    reset_at: number; net_ms: number | null; failed?: boolean;
  };
  wake: { on: boolean; installed: boolean; fetch: { running: boolean; done?: number; total?: number; failed?: string | null } };
  prefs: { mic: string; speaker: string };
  demo: boolean;
};

const base = (): Input => ({
  keys: [{ id: 'k1', label: 'Main', last4: 'a9F2', missing: false, unreadable: false, search: true }],
  tavily: false,
  check: { mic: 'allowed', inputs: ['Mic (Sandbox)'], outputs: ['Speakers (Sandbox)'], pick: { kind: 'live', model: 'Gemini 4 Live' }, reset_at: 1_800_000_000, net_ms: 42 },
  wake: { on: true, installed: true, fetch: { running: false } },
  prefs: { mic: '', speaker: '' },
  demo: false,
});

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => (globalThis as any).REAL_READY === (globalThis as any).IN_TAURI), { timeout: 30_000 }).toBe(true);
}
const rows = (page: Page, input: Input) => page.evaluate((i) => (globalThis as any).nkRows(i), input) as Promise<Row[]>;
const row = (rs: Row[], id: string) => {
  const r = rs.find((x) => x.id === id);
  expect(r, `row ${id}`).toBeTruthy();
  return r!;
};

bodies.push(['all fine', async (page, errors) => {
  await ready(page);
  const rs = await rows(page, base());
  expect(rs).toHaveLength(7);
  expect(rs.map((r) => r.id)).toEqual(['key', 'web', 'mic', 'spk', 'wake', 'use', 'net']);
  expect(rs.map((r) => r.n)).toEqual(['Google AI key', 'Web search', 'Microphone', 'Speaker', 'Hey Nova', "Today's Gemini use", 'Connection']);
  for (const r of rs) expect(r.s, r.id).toBe('ok');
  expect(row(rs, 'key').t).toBe('Works. Ending in a9F2.');
  expect(row(rs, 'net').t).toBe('Google answers in 42 ms.');
  expect(errors).toEqual([]);
}]);

bodies.push(['no key', async (page, errors) => {
  await ready(page);
  const rs = await rows(page, { ...base(), keys: [] });
  const key = row(rs, 'key');
  expect(key.s).toBe('bad');
  expect(key.t).toBe('No Google AI key yet.');
  expect(key.fix?.act).toBe('keys');
  const use = row(rs, 'use');
  expect(use.t).toBe('Needs a key first.');
  expect(use.fix).toBeUndefined();
  expect(errors).toEqual([]);
}]);

bodies.push(['desktop apps blocked', async (page, errors) => {
  await ready(page);
  const i = base();
  i.check.mic = 'desktop_off';
  const mic = row(await rows(page, i), 'mic');
  expect(mic.s).toBe('bad');
  expect(mic.t).toBe('Windows blocks desktop apps from using the microphone.');
  expect(mic.fix?.act).toBe('mic');
  expect(errors).toEqual([]);
}]);

bodies.push(['picked mic unplugged', async (page, errors) => {
  await ready(page);
  const i = base();
  i.prefs.mic = 'USB Mic';
  i.check.inputs = ['Mic (Sandbox)'];
  const mic = row(await rows(page, i), 'mic');
  expect(mic.s).toBe('warn');
  expect(mic.t).toBe('USB Mic is not connected. Nova uses Mic (Sandbox).');
  expect(errors).toEqual([]);
}]);

bodies.push(['wake downloading', async (page, errors) => {
  await ready(page);
  const i = base();
  i.wake.fetch = { running: true, done: 62, total: 100 };
  const wake = row(await rows(page, i), 'wake');
  expect(wake.s).toBe('busy');
  expect(wake.pct).toBe(62);
  expect(wake.t).toBe('Downloading the wake word model, 62%.');
  expect(errors).toEqual([]);
}]);

bodies.push(['text mode, one key', async (page, errors) => {
  await ready(page);
  const i = base();
  i.check.pick = { kind: 'text', model: null };
  const use = row(await rows(page, i), 'use');
  expect(use.s).toBe('warn');
  expect(use.fix?.act).toBe('keys');
  const two = { ...i, keys: [...i.keys, { id: 'k2', label: 'Spare', last4: 'Zz01', missing: false, unreadable: false, search: true }] };
  expect(row(await rows(page, two), 'use').fix).toBeUndefined();
  expect(errors).toEqual([]);
}]);

bodies.push(['offline', async (page, errors) => {
  await ready(page);
  const i = base();
  i.check.net_ms = null;
  const net = row(await rows(page, i), 'net');
  expect(net.s).toBe('bad');
  expect(net.fix?.act).toBe('again');
  expect(errors).toEqual([]);
}]);

bodies.push(['demo', async (page, errors) => {
  await ready(page);
  const rs = await rows(page, { ...base(), demo: true });
  for (const id of ['mic', 'spk', 'wake']) expect(row(rs, id).t, id).toBe('In the Helm app.');
  expect(errors).toEqual([]);
}]);

bodies.push(['check failed', async (page, errors) => {
  await ready(page);
  const i = base();
  i.check = { mic: 'allowed', inputs: null, outputs: null, pick: { kind: 'none', model: null }, reset_at: 0, net_ms: null, failed: true };
  const rs = await rows(page, i);
  expect(rs).toHaveLength(7);
  for (const id of ['mic', 'spk', 'use']) {
    const r = row(rs, id);
    expect(r.s, id).toBe('warn');
    expect(r.t, id).toBe('Helm could not check this.');
    expect(r.fix, id).toBeUndefined();
  }
  const net = row(rs, 'net');
  expect(net.s).toBe('bad');
  expect(net.t).toBe('Helm cannot reach Google. Check the internet connection.');
  expect(net.fix?.act).toBe('again');
  expect(row(rs, 'key').t).not.toBe('Google refused every key.');
  expect(errors).toEqual([]);
}]);

/** The demo's run: its own check, key list and WS.demoKey; it fills NK and lets go of busy. */
const demoBodies: [string, Body][] = [['the run (demo)', async (page, errors) => {
  await ready(page);
  const r = await page.evaluate(async () => {
    const g = globalThis as any;
    const t0 = Date.now();
    const rs = await g.nkRun();
    return { n: rs.length, busy: g.NK.busy, same: g.NK.rows === rs, at: g.NK.at >= t0 };
  });
  expect(r).toEqual({ n: 7, busy: false, same: true, at: true });
  expect(errors).toEqual([]);
}]];

test.describe('nova check rows @novacheck (app)', { tag: ['@app', '@novacheck'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe('nova check rows @novacheck (demo)', { tag: ['@demo', '@novacheck'] }, () => {
  for (const [name, body] of [...bodies, ...demoBodies]) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
