import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova AI check (round 81 B; plan .superpowers/sdd/2026-12-19-nova-check): the rows the check card shows, one per thing
 * Nova AI needs (the Google AI key, web search, the microphone, the speaker, Hey Nova, today's Gemini use, the connection).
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
  expect(mic.t).toBe('USB Mic is not connected. Nova AI uses Mic (Sandbox).');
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
  for (const id of ['mic', 'spk', 'wake']) expect(row(rs, id).t, id).toBe('In the Nova app.');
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
    expect(r.t, id).toBe('Nova could not check this.');
    expect(r.fix, id).toBeUndefined();
  }
  const net = row(rs, 'net');
  expect(net.s).toBe('bad');
  expect(net.t).toBe('Nova cannot reach Google. Check the internet connection.');
  expect(net.fix?.act).toBe('again');
  expect(row(rs, 'key').t).not.toBe('Google refused every key.');
  expect(errors).toEqual([]);
}]);

bodies.push(['keys not read', async (page, errors) => {
  await ready(page);
  // the keys could not be read and no list was loaded before: never "No Google AI key yet."
  const rs = await page.evaluate((i) => (globalThis as any).nkRows({ ...i, keys: [], keysFailed: true }), base());
  for (const id of ['key', 'use']) {
    const r = row(rs, id);
    expect(r.s, id).toBe('warn');
    expect(r.t, id).toBe('Nova could not check this.');
    expect(r.fix, id).toBeUndefined();
  }
  // a list that came back (keysFailed with keys) reads as usual
  const ok = await page.evaluate((i) => (globalThis as any).nkRows({ ...i, keysFailed: true }), base());
  expect(row(ok, 'key').t).toBe('Works. Ending in a9F2.');
  expect(errors).toEqual([]);
}]);

bodies.push(['wake state not read', async (page, errors) => {
  await ready(page);
  const rs = await page.evaluate((i) => (globalThis as any).nkRows({ ...i, wakeUnknown: true }), base());
  const wake = row(rs, 'wake');
  expect(wake.s).toBe('warn');
  expect(wake.t).toBe('Nova could not check this.');
  expect(wake.fix).toBeUndefined();
  // the demo says the app has it, whatever the state
  const demo = await page.evaluate((i) => (globalThis as any).nkRows({ ...i, wakeUnknown: true, demo: true }), base());
  expect(row(demo, 'wake').t).toBe('In the Nova app.');
  expect(errors).toEqual([]);
}]);

/** The demo's run: its own check, key list and WS.demoKey; it fills NK and lets go of busy. */
const demoBodies: [string, Body][] = [['the run (demo)', async (page, errors) => {
  await ready(page);
  const r = await page.evaluate(async () => {
    const g = globalThis as any;
    const t0 = Date.now();
    const rs = await g.nkRun();
    const NK = g.eval('NK'); // a const of the page's script: not a property of globalThis
    return { n: rs.length, busy: NK.busy, same: NK.rows === rs, at: NK.at >= t0 };
  });
  expect(r).toEqual({ n: 7, busy: false, same: true, at: true });
  expect(errors).toEqual([]);
}]];

/**
 * The card (Task 3): the kind 'check', its three ways in (Nova AI's menu, a talk that cannot start, Nova AI's show tool) and
 * Check again. Runs in the app (sandbox mode: everything is fine) and the demo.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const CARD = '.ns-card[data-kind=check]';
type Ans = { ok?: boolean; said?: string; error?: string };
const cardBodies: [string, Body][] = [];

async function cardReady(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof nsOpen==="function"&&typeof novaStartFail==="function"'), { timeout: 30_000 }).toBe(true);
}
/** No check chip or card, nkRun and nkFix as they were, Settings and menus closed. */
async function cardReset(page: Page) {
  await js(page, `(()=>{if(globalThis.__nk0){nkRun=__nk0;delete globalThis.__nk0;}if(globalThis.__nf0){nkFix=__nf0;delete globalThis.__nf0;}
    if(globalThis.__nwk0){Object.assign(NWK,__nwk0);delete globalThis.__nwk0;}
    const c=NS.chips?.get('check');c?.card?.remove();c?.btn.remove();NS.chips?.delete('check');
    document.querySelectorAll('${CARD}').forEach(e=>e.remove());if(NS.el)nsRender();
    if(PF.el)closePrefs(true);closeMenu(true);return true})()`);
  await expect.poll(() => js<boolean>(page, 'NK.busy')).toBe(false);
}
/** nkRun answers these rows (two problems first, five ok rows) */
const STUB_ROWS = [
  { id: 'key', s: 'ok', n: 'Google AI key', t: 'Works. Ending in a9F2.' },
  { id: 'web', s: 'ok', n: 'Web search', t: 'Through Google Search on your key.' },
  { id: 'mic', s: 'bad', n: 'Microphone', t: 'Windows blocks desktop apps from using the microphone.', fix: { label: 'Open Windows settings', act: 'mic' } },
  { id: 'spk', s: 'ok', n: 'Speaker', t: 'Speakers (Sandbox).' },
  { id: 'wake', s: 'ok', n: 'Hey Nova', t: 'Off.' },
  { id: 'use', s: 'warn', n: "Today's Gemini use", t: 'Voice talk is used up on this key for now. Nova AI answers in text mode meanwhile.', fix: { label: 'Add a second key', act: 'keys' } },
  { id: 'net', s: 'ok', n: 'Connection', t: 'Google answers in 42 ms.' },
];
/** In the app the card shows the Hey Nova row as NWK says (nkView): this sets NWK for a test (kept once, put back by
 * cardReset); the demo has no NWK row to follow */
const NWK_SET = (o: object) =>
  `if(IN_TAURI){globalThis.__nwk0??={known:NWK.known,on:NWK.on,installed:NWK.installed,fetch:NWK.fetch};Object.assign(NWK,${JSON.stringify(o)});}`;
const NWK_OFF = { known: true, on: false, installed: true, fetch: { running: false, done: 0, total: 0, failed: null } };
/** nkRun answers these rows (a counter in __nkn); in the app Hey Nova is off, so its row is "Off." as in STUB_ROWS */
const stub = (page: Page, rows: object[] = STUB_ROWS) =>
  js(page, `(()=>{${NWK_SET(NWK_OFF)}globalThis.__nkn=0;globalThis.__nk0=nkRun;const rows=${JSON.stringify(rows)};nkRun=async()=>{__nkn++;NK.rows=rows;NK.at=Date.now();return rows;};return true})()`);

/**
 * In the app the sandbox starts with no Google AI key (a fresh settings file) and Hey Nova on with no model to download
 * (no NOVA_E2E_WAKE_SRC: it fails as offline), so "all good" needs both set first. A key whose secret starts with ok- is
 * one that searches in sandbox mode (nova::search_check_with) and nova_key_search keeps that yes, so novaKeys lists it with
 * search:true; it is moved to the top so it is the key the rows read. Nova AI check's sandbox answer (nova_check::sandbox)
 * is fixed: mic allowed, one input and one output, pick live, net_ms 42. With Hey Nova off its row is "Off." (ok).
 * The demo needs neither: its run uses the demo's check, key list and Tavily key, and its device and wake rows say
 * "In the Nova app.".
 */
async function allFine(page: Page) {
  await js(page, `(async()=>{if(!IN_TAURI)return true;
    globalThis.__nkWake=NWK.on;
    if(!(await novaWakeSet(false)))throw new Error('wake switch');
    const k=await desktop.nova.novaKeyAdd('Check','ok-check-1');globalThis.__nkKey=k.id;
    if(await desktop.nova.novaKeySearch(k.id)!=='yes')throw new Error('key search');
    let l=await desktop.nova.novaKeys();
    for(let i=0;i<10&&l[0]?.id!==k.id;i++){await desktop.nova.novaKeyUp(k.id);l=await desktop.nova.novaKeys();}
    NOVA.keys=l;return true})()`);
}
async function allFineUndo(page: Page) {
  await js(page, `(async()=>{if(!IN_TAURI)return true;
    if(globalThis.__nkKey){await desktop.nova.novaKeyRemove(__nkKey).catch(()=>{});delete globalThis.__nkKey;NOVA.keys=await desktop.nova.novaKeys().catch(()=>NOVA.keys);}
    if(globalThis.__nkWake){await novaWakeSet(true);}delete globalThis.__nkWake;return true})()`);
}

cardBodies.push(['opens from the menu', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await allFine(page);
    await js(page, "novaMenu(300,300,'btn');true");
    await expect(page.locator('.menu.on [data-mid="nova.check"]')).toBeVisible();
    await page.locator('.menu.on [data-mid="nova.check"]').click();
    await expect(page.locator(CARD)).toBeVisible({ timeout: 3000 });
    await expect(page.locator(`${CARD} .ns-meta`)).toHaveText('all good');
    await expect(page.locator(`${CARD} .nk-bad li`)).toHaveCount(1);
    await expect(page.locator(`${CARD} .nk-bad li b`)).toHaveText('Nova AI is ready');
    await expect(page.locator(`${CARD} .nk-fold`)).toHaveText('7 things are fine');
    await expect(page.locator(`${CARD} [data-nk-at]`)).toHaveText(/^Checked \d\d:\d\d$/);
    expect(await js<boolean>(page, 'NOVA.live')).toBe(false);
  } finally {
    await cardReset(page);
    await allFineUndo(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['problems first, fine rows folded', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await stub(page);
    await js(page, "nsOpen('check');true");
    await expect(page.locator(`${CARD} .nk-bad li`)).toHaveCount(2);
    await expect(page.locator(`${CARD} .nk-bad li`).nth(0)).toHaveAttribute('data-id', 'mic');
    await expect(page.locator(`${CARD} .nk-bad [data-nk-fix="mic"]`)).toHaveClass(/nk-gold/);
    await expect(page.locator(`${CARD} .nk-bad [data-nk-fix="keys"]`)).not.toHaveClass(/nk-gold/);
    await expect(page.locator(`${CARD} .ns-meta`)).toHaveText('2 to look at');
    await expect(page.locator(`${CARD} .nk-fold`)).toHaveText('5 things are fine');
    await expect(page.locator(`${CARD} .nk-good`)).toBeHidden();
    await page.locator(`${CARD} .nk-fold`).click();
    await expect(page.locator(`${CARD} .nk-good`)).toBeVisible();
    await expect(page.locator(`${CARD} .nk-good li`)).toHaveCount(5);
    await expect(page.locator(`${CARD} .nk-fold`)).toHaveAttribute('aria-expanded', 'true');
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['Check again runs once on a double click', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await js(page, "nsOpen('check');true");
    await expect(page.locator(`${CARD} .ns-meta`)).not.toHaveText(/^(checking)?$/);
    await expect.poll(() => js<boolean>(page, 'NK.busy')).toBe(false);
    // a wrapper that counts the calls and runs the real check
    await js(page, 'globalThis.__nkn=0;globalThis.__nk0=nkRun;nkRun=function(...a){__nkn++;return __nk0(...a)};true');
    await page.locator(`${CARD} [data-nk-again]`).dblclick();
    await expect.poll(() => js<boolean>(page, 'NK.busy')).toBe(false);
    await expect(page.locator(`${CARD} [data-nk-again]`)).toHaveText('Check again');
    await expect(page.locator(`${CARD} [data-nk-again]`)).toBeEnabled();
    expect(await js<number>(page, '__nkn')).toBe(1);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['a failed start opens the card', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    expect(await js<boolean>(page, 'NOVA.live')).toBe(false);
    await js(page, "novaStartFail('EMIC',false);true");
    await expect(page.locator(CARD)).toBeVisible({ timeout: 3000 });
    await expect(page.getByText('privacy settings')).toHaveCount(0);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['ENOKEY keeps opening the keys', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await js(page, "novaStartFail('ENOKEY',false);true");
    await expect.poll(() => js<string>(page, "PF.el?PF.cur:''")).toBe('novaapi');
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await js<boolean>(page, "NS.chips?.has('check')||false")).toBe(false);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['use_app refuses a Fix', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await stub(page);
    await js(page, 'globalThis.__nfn=0;globalThis.__nf0=nkFix;nkFix=function(...a){__nfn++;return __nf0(...a)};true');
    await js(page, "nsOpen('check');true");
    await expect(page.locator(`${CARD} [data-nk-fix]`).first()).toBeVisible();
    const u = await js<Ans>(page, `(()=>{NOVA_SEE.refs.set('b9981',document.querySelector('${CARD} [data-nk-fix]'));return novaRunTool('use_app',{action:'press',ref:'b9981'});})()`);
    expect(u).toEqual({ error: 'Only you fix that: click the button on the Nova AI check card.' });
    // a click that is not the user's own does nothing either
    await js(page, `document.querySelector('${CARD} [data-nk-fix]').click();true`);
    expect(await js<number>(page, '__nfn')).toBe(0);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(["Nova AI's show says the short version", async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await stub(page);
    const a = await js<Ans>(page, "novaRunTool('show',{kind:'check'})");
    expect(a.ok).toBe(true);
    expect(a.said).toBe('2 things to look at: Microphone. Windows blocks desktop apps from using the microphone.');
    await expect(page.locator(CARD)).toBeVisible();
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['the wake row updates in place and Nova AI never says a device name', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    // a picked microphone that is unplugged (its name in the row) and the wake word downloading
    const rows = STUB_ROWS.map((r) =>
      r.id === 'mic' ? { ...r, s: 'warn', t: 'USB Mic is not connected. Nova AI uses Mic (Sandbox).', fix: { label: 'Open Settings', act: 'nova' } }
      : r.id === 'wake' ? { id: 'wake', s: 'busy', n: 'Hey Nova', t: 'Downloading the wake word model, 10%.', pct: 10 } : r);
    // in the app the card shows the Hey Nova row from NWK while it downloads (nkView): NWK says the same, put back after
    await stub(page, rows);
    await js(page, `${NWK_SET({ known: true, on: true, installed: false, fetch: { running: true, done: 10, total: 100, failed: null } })}true`);
    const a = await js<Ans>(page, "novaRunTool('show',{kind:'check'})");
    expect(a.said).toBe('3 things to look at: Microphone. The one you picked is not connected.');
    expect(a.said).not.toContain('USB Mic');
    // the Fix keeps the keys while the download moves on: the row is written in place, never rebuilt
    await page.locator(`${CARD} [data-nk-fix="nova"]`).focus();
    await js(page, `(()=>{globalThis.__li=document.querySelector('${CARD} li[data-id=mic]');
      NK.rows=NK.rows.map(r=>r.id==='wake'?{...r,t:'Downloading the wake word model, 55%.',pct:55}:r);if(IN_TAURI)NWK.fetch.done=55;nkPaint();return true})()`);
    await expect(page.locator(`${CARD} li[data-id=wake] small`)).toHaveText('Downloading the wake word model, 55%.');
    expect(await js<string>(page, `document.querySelector('${CARD} li[data-id=wake] .nk-bar').getAttribute('aria-valuenow')`)).toBe('55');
    expect(await js<boolean>(page, `__li===document.querySelector('${CARD} li[data-id=mic]')&&document.activeElement===__li.querySelector('[data-nk-fix]')`)).toBe(true);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['an open card checks again from a failed start and the menu', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await stub(page);
    await js(page, "nsOpen('check');true");
    await expect.poll(() => js<number>(page, '__nkn')).toBe(1);
    await expect(page.locator(`${CARD} .nk-bad li`)).toHaveCount(2);
    // the card is open: a failed start runs the check again and paints its answer
    await js(page, `(()=>{const rows=NK.rows.map(r=>r.id==='mic'?{id:'mic',s:'ok',n:'Microphone',t:'Mic (Sandbox).'}:r);nkRun=async()=>{__nkn++;NK.rows=rows;NK.at=Date.now();return rows;};return true})()`);
    await js(page, "novaStartFail('ENOSPEAKER',false);true");
    await expect.poll(() => js<number>(page, '__nkn')).toBe(2);
    await expect(page.locator(`${CARD} .nk-bad li`)).toHaveCount(1);
    await expect(page.locator(`${CARD} .ns-meta`)).toHaveText('1 to look at');
    // and so does Check Nova AI from the menu
    await js(page, "novaMenu(300,300,'btn');true");
    await page.locator('.menu.on [data-mid="nova.check"]').click();
    await expect.poll(() => js<number>(page, '__nkn')).toBe(3);
    await expect(page.locator(CARD)).toHaveCount(1);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(["Nova AI never says a key's last four", async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await stub(page, STUB_ROWS.map((r) => (r.id === 'key' ? { ...r, s: 'bad', t: 'Nova cannot read the key ending in a9F2 from Credential Manager.', fix: { label: 'Add a key', act: 'keys' } } : r)));
    const a = await js<Ans>(page, "novaRunTool('show',{kind:'check'})");
    expect(a.said).toBe('3 things to look at: Google AI key. Nova cannot read the key from Credential Manager.');
    expect(a.said).not.toContain('a9F2');
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

/** The app only: the Hey Nova row follows NWK from the stored answer on (a retry that downloads, the switch turned on). */
const appCardBodies: [string, Body][] = [['the Hey Nova row follows the wake word state', async (page, errors) => {
  await cardReady(page);
  await cardReset(page);
  try {
    await stub(page, STUB_ROWS.map((r) => (r.id === 'wake' ? { id: 'wake', s: 'warn', n: 'Hey Nova', t: 'The wake word model did not download.', fix: { label: 'Try again', act: 'wake' } } : r)));
    await js(page, `${NWK_SET({ known: true, on: true, installed: false, fetch: { running: false, done: 0, total: 0, failed: 'offline' } })}true`);
    await js(page, "nsOpen('check');true");
    await expect(page.locator(`${CARD} li[data-id=wake] small`)).toHaveText('The wake word model did not download.');
    // Try again: the download runs, then lands
    await js(page, `${NWK_SET({ fetch: { running: true, done: 5, total: 10, failed: null } })}nkPaintSoon();true`);
    await expect(page.locator(`${CARD} li[data-id=wake]`)).toHaveAttribute('data-s', 'busy');
    await expect(page.locator(`${CARD} li[data-id=wake] small`)).toHaveText('Downloading the wake word model, 50%.');
    await js(page, `${NWK_SET({ installed: true, fetch: { running: false, done: 10, total: 10, failed: null } })}nkPaintSoon();true`);
    await expect(page.locator(`${CARD} li[data-id=wake]`)).toHaveAttribute('data-s', 'ok');
    await expect(page.locator(`${CARD} li[data-id=wake] small`)).toHaveText('Ready. Say "Hey Nova" to start a talk.');
    await expect(page.locator(`${CARD} [data-nk-fix="wake"]`)).toHaveCount(0);
    await expect(page.locator(`${CARD} .ns-meta`)).toHaveText('2 to look at');
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]];

test.describe('nova check card @novacheck @novasurface (app)', { tag: ['@app', '@novacheck', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of [...cardBodies, ...appCardBodies]) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe('nova check card @novacheck @novasurface (demo)', { tag: ['@demo', '@novacheck', '@novasurface'] }, () => {
  for (const [name, body] of cardBodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});

test.describe('nova check rows @novacheck (app)', { tag: ['@app', '@novacheck'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe('nova check rows @novacheck (demo)', { tag: ['@demo', '@novacheck'] }, () => {
  for (const [name, body] of [...bodies, ...demoBodies]) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
