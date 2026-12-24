import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';
import { launchApp, type HelmApp } from '../fixtures/app';
import { startFakeGithub, type FakeGithub, type FakeGithubOptions } from '../fixtures/fake-github';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * The update popup (docs/superpowers/specs/2026-12-02-update-check-design.md; look: mockups/round21/3-release.html).
 *
 * A newer Helm shows a popup at the bottom left with Update now, On next close and Dismiss. Update now asks first when
 * agents are working or terminals are open (and says how many); then it downloads (with a bar), and Helm closes and
 * installs. On next close downloads quietly and waits. Failures say that nothing was installed. These tests drive the
 * page with fake bridge calls; the Rust side and the installer have their own tests (update.rs, and the end-to-end
 * part of this file).
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

const OFFER = {
  version: '0.11.3',
  notes: ['Answer buttons that only said "a" and "b" now show the words', 'Branch names line up in the sidebar', 'Installers now come from GitHub'],
  size: 4_489_980,
  url: 'https://github.com/blakazulu/helm/releases/download/v0.11.3/Helm_0.11.3_x64-setup.exe',
  sha256: '0'.repeat(64),
};

/** Replaces the bridge calls the popup makes with ones the test controls, and sets what is "running". */
async function fake(page: Page, counts = { working: 0, terms: 0 }) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(
    page,
    `window.__up={calls:[],dl:null};
     desktop.helm.updateDownload=cb=>new Promise((res,rej)=>{__up.calls.push('download');__up.dl={res,rej,cb};});
     desktop.helm.updateInstall=async now=>{__up.calls.push('install:'+now);};
     desktop.helm.updateCancel=async()=>{__up.calls.push('cancel');__up.dl&&__up.dl.rej(new Error('cancelled'));};
     desktop.helm.updateUnschedule=async()=>{__up.calls.push('unschedule');};
     upCounts=()=>(${JSON.stringify(counts)});
     UP.ready='';UP.busy=false;upHideNow&&upHideNow();true`,
  );
}
const offer = async (page: Page) => {
  await js(page, `upOffered(${JSON.stringify(OFFER)});true`);
  await expect(page.locator('#upd.in')).toBeVisible();
};
const pop = (page: Page) => page.locator('#upd');
const btn = (page: Page, name: string) => pop(page).getByRole('button', { name, exact: true });
const state = (page: Page) => js<string>(page, 'UP.state');
const calls = (page: Page) => js<string[]>(page, '__up.calls');

test.describe('the update popup', { tag: ['@app', '@update'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('the offer shows the version, the size, what changed and three choices at the bottom left', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await offer(page);
    const p = pop(page);
    await expect(p).toContainText('A new Helm is ready');
    await expect(p.locator('.upd-ver')).toContainText('0.11.3');
    await expect(p.locator('.upd-ver')).toContainText('4.3 MB');
    expect(await p.locator('.upd-new li').allTextContents()).toEqual(OFFER.notes);
    for (const n of ['Update now', 'On next close', 'Dismiss']) await expect(btn(page, n)).toBeVisible();
    // bottom left of the window, 16 px in
    await expect.poll(() => js<number>(page, "Math.round(document.getElementById('upd').getBoundingClientRect().left)")).toBe(16);
    await expect.poll(() => js<number>(page, "Math.round(innerHeight-document.getElementById('upd').getBoundingClientRect().bottom)")).toBe(16);
    expect(app.consoleErrors).toEqual([]);
  });

  test("Show changes opens What's new with the new version in full, and Escape closes it", async ({ app }) => {
    const { page } = app;
    await fake(page);
    const long = 'A long change that the popup cuts to one line and the sheet shows in full, to its very last word: pelican';
    await js(page, `upOffered(${JSON.stringify({ ...OFFER, changes: [{ title: 'Fixed', items: [long] }] })});true`);
    await btn(page, 'Show changes \u2192').click();
    const sheet = page.getByRole('dialog', { name: "What's new" });
    await expect(sheet).toContainText(`What's new in ${OFFER.version}`);
    await expect(sheet.locator('li')).toHaveText([long]);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(btn(page, 'Update now')).toBeVisible();
    await js(page, 'upHideNow()');
  });

  test("Settings > What's new lists the released versions, the newest open", async ({ app }) => {
    const { page } = app;
    await js(page, "openPrefs();pfShow('news')");
    const versions = page.locator('.prefs .wn-ver');
    await expect.poll(() => versions.count()).toBeGreaterThan(3);
    await expect(versions.first()).toHaveAttribute('open', '');
    await expect(versions.nth(1)).not.toHaveAttribute('open', '');
    await js(page, 'closePrefs(true)');
  });

  test('without notes the popup still works', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await js(page, `upOffered(${JSON.stringify({ ...OFFER, notes: [] })});true`);
    await expect(pop(page).locator('.upd-new')).toHaveCount(0);
    await expect(btn(page, 'Update now')).toBeVisible();
    await js(page, 'upHideNow()');
  });

  test('Dismiss hides it and keeps nothing', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await offer(page);
    const keys = () => js<string[]>(page, "Object.keys(localStorage).filter(k=>/upd|updat/i.test(k))");
    expect(await keys()).toEqual([]);
    await btn(page, 'Dismiss').click();
    await expect(page.locator('#upd.in')).toHaveCount(0);
    expect(await keys()).toEqual([]);
    // the corner button does the same
    await offer(page);
    await pop(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('#upd.in')).toHaveCount(0);
  });

  test('Update now with nothing running goes straight to downloading, then installs', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await offer(page);
    await btn(page, 'Update now').click();
    await expect.poll(() => state(page)).toBe('down');
    expect(await calls(page)).toEqual(['download']);
    await js(page, '__up.dl.cb(2200000)');
    await expect(pop(page)).toContainText('2.1 of 4.3 MB');
    await js(page, '__up.dl.res()');
    await expect.poll(() => state(page)).toBe('install');
    await expect(pop(page)).toContainText('Closing Helm to install 0.11.3');
    expect(await calls(page)).toEqual(['download', 'install:true']);
    // no buttons while it hands over
    await expect(pop(page).getByRole('button', { name: /Update|Dismiss|Cancel|Back/ })).toHaveCount(0);
  });

  test('Update now with agents working or terminals open asks first, with the counts', async ({ app }) => {
    const { page } = app;
    const cases: [{ working: number; terms: number }, string][] = [
      [{ working: 2, terms: 5 }, '2 agents are working and 5 terminals are open.'],
      [{ working: 1, terms: 1 }, '1 agent is working and 1 terminal is open.'],
      [{ working: 0, terms: 3 }, '3 terminals are open.'],
      [{ working: 2, terms: 0 }, '2 agents are working.'],
    ];
    for (const [counts, text] of cases) {
      await fake(page, counts);
      await offer(page);
      await btn(page, 'Update now').click();
      await expect.poll(() => state(page)).toBe('confirm');
      await expect(pop(page)).toContainText(text);
      await expect(pop(page)).toContainText('This closes work in progress');
      expect(await calls(page)).toEqual([]);
    }
    // the orange button goes on; Back returns to the offer
    await btn(page, 'Back').click();
    await expect.poll(() => state(page)).toBe('offer');
    await btn(page, 'Update now').click();
    await btn(page, 'Close and update').click();
    await expect.poll(() => state(page)).toBe('down');
    expect(await calls(page)).toEqual(['download']);
    await js(page, 'upHideNow()');
  });

  test('On next close downloads, then waits; Cancel takes it back', async ({ app }) => {
    const { page } = app;
    await fake(page, { working: 2, terms: 5 });
    await offer(page);
    await btn(page, 'On next close').click();
    await expect.poll(() => state(page)).toBe('down');
    await js(page, '__up.dl.res()');
    await expect.poll(() => state(page)).toBe('sched');
    expect(await calls(page)).toEqual(['download', 'install:false']);
    await expect(pop(page)).toContainText('Ready for when you close Helm');
    for (const n of ['Update now instead', 'Cancel']) await expect(btn(page, n)).toBeVisible();
    await btn(page, 'Cancel').click();
    await expect.poll(() => state(page)).toBe('offer');
    expect(await calls(page)).toEqual(['download', 'install:false', 'unschedule']);
    await js(page, 'upHideNow()');
  });

  test('Cancel while downloading stops it and returns to the offer', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await offer(page);
    await btn(page, 'Update now').click();
    await expect.poll(() => state(page)).toBe('down');
    await btn(page, 'Cancel').click();
    await expect.poll(() => state(page)).toBe('offer');
    expect(await calls(page)).toEqual(['download', 'cancel']);
    await js(page, 'upHideNow()');
  });

  test('a second choice is ignored while the unsaved-files question is open', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await js(page, 'window.__q=null;window.__orig=confirmUnsavedAll;confirmUnsavedAll=()=>new Promise(r=>{window.__q=r;});true');
    try {
      await offer(page);
      await btn(page, 'Update now').click();
      await expect.poll(() => js<boolean>(page, '!!window.__q')).toBe(true);
      await btn(page, 'On next close').click();
      await btn(page, 'Update now').click();
      await page.waitForTimeout(300);
      expect(await calls(page)).toEqual([]);
      await js(page, '__q(true);true');
      await expect.poll(() => state(page)).toBe('down');
      expect(await calls(page)).toEqual(['download']);
    } finally {
      await js(page, 'confirmUnsavedAll=__orig;upHideNow();true');
    }
  });

  test('work that started during the download is asked about again, without downloading twice', async ({ app }) => {
    const { page } = app;
    await fake(page, { working: 0, terms: 0 });
    await offer(page);
    await btn(page, 'Update now').click();
    await expect.poll(() => state(page)).toBe('down');
    await js(page, 'upCounts=()=>({working:1,terms:2});true');
    await js(page, '__up.dl.res()');
    await expect.poll(() => state(page)).toBe('confirm');
    await expect(pop(page)).toContainText('1 agent is working and 2 terminals are open.');
    expect(await calls(page)).toEqual(['download']);
    await btn(page, 'Close and update').click();
    await expect.poll(() => state(page)).toBe('install');
    expect(await calls(page)).toEqual(['download', 'install:true']);
  });

  test('Cancel returns to the offer at once, even if the download never answers', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await js(page, 'desktop.helm.updateCancel=async()=>{__up.calls.push("cancel");};true'); // the stalled download does not react
    await offer(page);
    await btn(page, 'Update now').click();
    await expect.poll(() => state(page)).toBe('down');
    await btn(page, 'Cancel').click();
    await expect.poll(() => state(page)).toBe('offer');
    await btn(page, 'Update now').click();
    await expect.poll(() => state(page)).toBe('down');
    expect(await calls(page)).toEqual(['download', 'cancel', 'download']);
    await js(page, 'upHideNow()');
  });

  test('a failure says nothing was installed and offers Try again', async ({ app }) => {
    const { page } = app;
    const words: [string, string][] = [
      ['checksum', 'The download did not match its checksum'],
      ['size', 'The download was not the size GitHub lists'],
      ['network', 'The download did not arrive'],
      ['disk', 'Helm could not save the download'],
      ['refused', 'Helm could not use this download'],
    ];
    for (const [code, text] of words) {
      await fake(page);
      await offer(page);
      await btn(page, 'Update now').click();
      await expect.poll(() => state(page)).toBe('down');
      await js(page, `__up.dl.rej(new Error(${JSON.stringify(code)}))`);
      await expect.poll(() => state(page)).toBe('fail');
      await expect(pop(page)).toContainText(text);
      await expect(pop(page)).toContainText('Nothing was installed.');
      await expect(pop(page)).toContainText('keeps working');
    }
    await btn(page, 'Try again').click();
    await expect.poll(() => state(page)).toBe('down');
    expect(await calls(page)).toEqual(['download', 'download']);
    await js(page, '__up.dl.rej(new Error("network"))');
    await expect.poll(() => state(page)).toBe('fail');
    await btn(page, 'Dismiss').click();
    await expect(page.locator('#upd.in')).toHaveCount(0);
  });

  test('the popup stays inside the window at the smallest size and the largest text', async ({ app }) => {
    const { page } = app;
    await fake(page, { working: 2, terms: 5 });
    const size = await js<[number, number]>(page, '[innerWidth,innerHeight]');
    const set = async (w: number, h: number) => {
      await page.evaluate(([w, h]) => {
        const T = (window as any).__TAURI__;
        return T.window.getCurrentWindow().setSize(new T.dpi.LogicalSize(w, h));
      }, [w, h]);
      await expect.poll(() => js<number[]>(page, '[innerWidth,innerHeight]')).toEqual([w, h]);
    };
    const before = await js<number>(page, 'SET.size');
    try {
      await set(720, 480);
      await js(page, 'SET.size=24;applySettings();true');
      for (const st of ['offer', 'confirm', 'fail']) {
        await js(page, `upOffered(${JSON.stringify(OFFER)});UP.err='checksum';UP.counts=upCounts();upShow(${JSON.stringify(st)});true`);
        await expect(page.locator('#upd.in')).toBeVisible();
        await page.waitForTimeout(450);
        const r = await js<{ l: number; t: number; r: number; b: number; w: number; h: number; clipped: string[] }>(
          page,
          `(()=>{const p=document.getElementById('upd'),b=p.getBoundingClientRect();
            const clipped=[...p.querySelectorAll('button')].filter(x=>{const c=x.getBoundingClientRect();return c.left<b.left-1||c.right>b.right+1||(c.bottom>b.bottom+1&&p.scrollHeight<=p.clientHeight);}).map(x=>x.textContent);
            return{l:b.left,t:b.top,r:b.right,b:b.bottom,w:innerWidth,h:innerHeight,clipped};})()`,
        );
        expect(r.l, st).toBeGreaterThanOrEqual(0);
        expect(r.t, st).toBeGreaterThanOrEqual(0);
        expect(r.r, st).toBeLessThanOrEqual(r.w);
        expect(r.b, st).toBeLessThanOrEqual(r.h);
        expect(r.clipped, st).toEqual([]);
        // every button can be reached: the popup scrolls inside itself when it is taller than the window
        const n = await pop(page).locator('button').count();
        for (let i = 0; i < n; i++) await expect(pop(page).locator('button').nth(i), st).toBeVisible();
      }
    } finally {
      await js(page, `SET.size=${before};applySettings();upHideNow();true`);
      await set(size[0], size[1]);
    }
  });

  test('it never takes the focus and is a polite status region', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await js(page, "document.body.focus();true");
    const before = await js<string>(page, 'document.activeElement.tagName+"#"+document.activeElement.id+"."+document.activeElement.className');
    await offer(page);
    await page.waitForTimeout(500);
    expect(await js<string>(page, 'document.activeElement.tagName+"#"+document.activeElement.id+"."+document.activeElement.className')).toBe(before);
    await expect(pop(page)).toHaveAttribute('role', 'status');
    await expect(pop(page)).toHaveAttribute('aria-live', 'polite');
    await js(page, 'upHideNow()');
  });

  test('with reduced motion it only fades', async ({ app }) => {
    const { page } = app;
    await fake(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await offer(page);
      const t = await js<{ prop: string; tf: string }>(
        page,
        "(()=>{const s=getComputedStyle(document.getElementById('upd'));return{prop:s.transitionProperty,tf:s.transform};})()",
      );
      expect(t.prop).toBe('opacity');
      expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(t.tf);
    } finally {
      await page.emulateMedia({ reducedMotion: null });
      await js(page, 'upHideNow()');
    }
  });
});

test.describe('the update check and Settings > About and logs', { tag: ['@app', '@update'] }, () => {
  test.describe.configure({ mode: 'serial' });

  /** Counts the check calls the page makes and answers with `answer`; the switch starts as `on`. */
  async function bridge(page: Page, answer: unknown, on = true) {
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    await js(
      page,
      `window.__ck={manual:[],sets:[]};UP.started=false;
       desktop.helm.updateCheck=async m=>{__ck.manual.push(!!m);return ${JSON.stringify(answer)};};
       desktop.helm.updateSettings=async v=>{if(v!=null){__ck.sets.push(v);window.__on=v;}return window.__on;};
       window.__on=${on};upHideNow();true`,
    );
  }
  const openAbout = async (page: Page) => {
    await js(page, "openPrefs();pfShow('about',false);true");
    await expect(page.locator('.prefs.on')).toBeVisible();
  };

  test('the start check is scheduled once after the board is ready and asks GitHub once', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'UP.scheduled'), { timeout: 30_000 }).toBe(true);
    await bridge(page, { state: 'same' });
    await js(page, 'upStartCheck();upStartCheck();true');
    await expect.poll(async () => (await js<boolean[]>(page, '__ck.manual')).length).toBe(1);
    expect(await js<boolean[]>(page, '__ck.manual')).toEqual([false]);
    await page.waitForTimeout(300);
    expect(await js<boolean[]>(page, '__ck.manual')).toEqual([false]);
  });

  test('with the switch off the start check asks nothing, but Check now still asks', async ({ app }) => {
    const { page } = app;
    await bridge(page, { state: 'same' }, false);
    await js(page, 'upStartCheck();true');
    await page.waitForTimeout(400);
    expect(await js<boolean[]>(page, '__ck.manual')).toEqual([]);
    await openAbout(page);
    await page.getByRole('button', { name: 'Check now', exact: true }).click();
    await expect.poll(() => js<boolean[]>(page, '__ck.manual')).toEqual([true]);
    await js(page, 'closePrefs(true);true');
  });

  test('the switch is saved through the bridge and shows its state', async ({ app }) => {
    const { page } = app;
    await bridge(page, { state: 'same' }, true);
    await js(page, 'upLoad().then(()=>true)');
    await js(page, "openPrefs();pfShow('general',false);true");
    const sw = page.locator('.prefs [data-sw=updateStart]');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect.poll(() => js<boolean[]>(page, '__ck.sets')).toEqual([false]);
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.prefs')).toContainText('Helm asks GitHub once at start. It downloads only after you click.');
    await js(page, 'closePrefs(true);true');
  });

  test('Check now says it is the latest, could not reach GitHub, or opens the popup', async ({ app }) => {
    const { page } = app;
    const line = () => page.locator('.prefs [data-out=updMsg]');
    for (const [answer, text] of [
      [{ state: 'same' }, 'Helm is up to date.'],
      [{ state: 'error' }, 'Could not reach GitHub. Try again later.'],
    ] as const) {
      await bridge(page, answer);
      await openAbout(page);
      await page.getByRole('button', { name: 'Check now', exact: true }).click();
      await expect(line()).toContainText(text);
      await js(page, 'closePrefs(true);true');
    }
    await bridge(page, { state: 'newer', offer: OFFER });
    await openAbout(page);
    await page.getByRole('button', { name: 'Check now', exact: true }).click();
    await expect(page.locator('#upd.in')).toBeVisible();
    await expect(page.locator('#upd')).toContainText('Found just now.');
    await expect(line()).toContainText('0.11.3 is ready');
    await js(page, 'upHideNow();closePrefs(true);true');
  });

  test('Settings search finds the update rows', async ({ app }) => {
    const { page } = app;
    await js(page, "openPrefs();true");
    await expect(page.locator('.prefs.on')).toBeVisible();
    const hits = await js<string>(page, "JSON.stringify(PF_SECTIONS.filter(s=>(s.k+' '+s.name).toLowerCase().includes('update')).map(s=>s.id))");
    expect(JSON.parse(hits)).toContain('about');
    await js(page, 'closePrefs(true);true');
  });
});

/* ---- the Rust side end to end: Helm runs against a fake GitHub and a fake installer ---- */

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const argsFile = (root: string) => path.join(root, 'installer-args.json');
const updatesDir = (root: string) => path.join(root, '.helm-e2e', 'updates');
const readArgs = (root: string) => JSON.parse(fs.readFileSync(argsFile(root), 'utf8')) as { file: string; args: string[]; pid: number };
const logText = (root: string) => logFiles(sandboxLogs(root)).map((f) => fs.readFileSync(f, 'utf8')).join('');

type Live = { app: HelmApp; root: string; gh: FakeGithub; stop: () => Promise<void> };

/** A sandbox, a fake GitHub and a fake installer; Helm started against them (the check runs 300 ms after the board is ready). */
async function start(opts: FakeGithubOptions = {}, o: { root?: string; hold?: number; gh?: FakeGithub; before?: (root: string) => void } = {}): Promise<Live> {
  const root = o.root ?? makeSandbox();
  const gh = o.gh ?? (await startFakeGithub(opts));
  const wrapper = path.join(root, 'fake-installer.cmd');
  fs.writeFileSync(wrapper, `@echo off\r\n"${process.execPath}" "${path.resolve(__dirname, '..', 'fixtures', 'fake-installer.mjs')}" %*\r\n`);
  o.before?.(root);
  const { app, stop } = await launchApp(root, { HELM_UPDATE_URL: gh.url, HELM_UPDATE_RUN: wrapper, FAKE_INSTALLER_HOLD_MS: String(o.hold ?? 0) });
  return {
    app,
    root,
    gh,
    stop: async () => {
      await stop();
      if (!o.gh) await gh.stop();
      if (!o.root) await removeSandbox(root);
    },
  };
}
/** A normal close of the window, as the close button does it. */
const quit = (app: HelmApp) => app.page.evaluate(() => (window as any).__TAURI__.window.getCurrentWindow().close()).catch(() => {});
const popupUp = (page: Page) => expect(page.locator('#upd.in')).toBeVisible({ timeout: 30_000 });
const ready = (page: Page) => expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);

test.describe('the update check against a fake GitHub', { tag: ['@app', '@update'] }, () => {
  test.setTimeout(180_000);

  test('a newer release shows the popup at start with its notes, and the log has outcomes only', async () => {
    const l = await start({ notes: ['Zebra crossing fixed', 'Quokka mode added'] });
    try {
      await popupUp(l.app.page);
      expect(await l.app.page.locator('#upd .upd-new li').allTextContents()).toEqual(['Zebra crossing fixed', 'Quokka mode added']);
      await expect(l.app.page.locator('#upd .upd-ver')).toContainText('0.99.0');
      expect(l.gh.requests).toEqual(['GET /release']);
      const log = logText(l.root);
      expect(log).toContain('update');
      for (const secret of ['Zebra', 'Quokka', '0.99.0', '127.0.0.1', 'Helm_0.99.0']) expect(log, secret).not.toContain(secret);
      expect(l.app.consoleErrors).toEqual([]);
    } finally {
      await l.stop();
    }
  });

  test('Update now downloads, runs the installer with /S /UPDATE /R, closes Helm, and the installer outlives it', async () => {
    const l = await start({}, { hold: 4000 });
    try {
      const { page } = l.app;
      await ready(page);
      await popupUp(page);
      await btn(page, 'Update now').click();
      await btn(page, 'Close and update').click(); // a terminal is open, so it asks first
      await expect.poll(() => alive(l.app.pid), { timeout: 60_000 }).toBe(false);
      await expect.poll(() => fs.existsSync(argsFile(l.root)), { timeout: 15_000 }).toBe(true);
      const got = readArgs(l.root);
      expect(got.args).toEqual(['/S', '/UPDATE', '/R']);
      expect(path.dirname(got.file).toLowerCase()).toBe(updatesDir(l.root).toLowerCase());
      expect(path.basename(got.file)).toBe('Helm_0.99.0_x64-setup.exe');
      expect(fs.readFileSync(got.file).equals(l.gh.asset)).toBe(true);
      // Helm is gone (and its kill-on-close job with it), the installer still runs
      expect(alive(got.pid)).toBe(true);
      await expect.poll(() => alive(got.pid), { timeout: 15_000 }).toBe(false);
    } finally {
      await l.stop();
    }
  });

  test('On next close runs nothing while Helm runs, then /S /UPDATE without /R when it quits', async () => {
    const l = await start();
    try {
      const { page } = l.app;
      await ready(page);
      await popupUp(page);
      await btn(page, 'On next close').click();
      await expect.poll(() => state(page), { timeout: 30_000 }).toBe('sched');
      expect(fs.existsSync(argsFile(l.root))).toBe(false);
      expect(fs.readdirSync(updatesDir(l.root)).some((f) => f.endsWith('.exe'))).toBe(true);
      await page.waitForTimeout(1000);
      expect(fs.existsSync(argsFile(l.root))).toBe(false);
      await quit(l.app);
      await expect.poll(() => alive(l.app.pid), { timeout: 60_000 }).toBe(false);
      await expect.poll(() => fs.existsSync(argsFile(l.root)), { timeout: 15_000 }).toBe(true);
      expect(readArgs(l.root).args).toEqual(['/S', '/UPDATE']);
    } finally {
      await l.stop();
    }
  });

  test('Cancel after On next close means nothing runs at quit', async () => {
    const l = await start();
    try {
      const { page } = l.app;
      await popupUp(page);
      await btn(page, 'On next close').click();
      await expect.poll(() => state(page), { timeout: 30_000 }).toBe('sched');
      await btn(page, 'Cancel').click();
      await expect.poll(() => state(page)).toBe('offer');
      await quit(l.app);
      await expect.poll(() => alive(l.app.pid), { timeout: 60_000 }).toBe(false);
      await new Promise((r) => setTimeout(r, 1500));
      expect(fs.existsSync(argsFile(l.root))).toBe(false);
    } finally {
      await l.stop();
    }
  });

  test('bad releases show no popup and no console errors; bad downloads run nothing and say so', async () => {
    const l = await start();
    try {
      const { page } = l.app;
      await popupUp(page);
      await js(page, 'upHideNow()');
      const clean = { status: undefined, html: false, brokenJson: false, noDigest: false, version: undefined, wrongDigest: false, wrongSize: false, truncate: false, otherHost: false };
      const noPopup = async (cfg: FakeGithubOptions, why: string) => {
        Object.assign(l.gh.cfg, clean, cfg);
        const r = await js<string>(page, 'upCheck(true).then(x=>x.state)');
        expect(['error', 'same'], why).toContain(r);
        await page.waitForTimeout(150);
        expect(await js<number>(page, "document.querySelectorAll('#upd.in').length"), why).toBe(0);
      };
      await noPopup({ status: 403 }, '403');
      await noPopup({ html: true }, 'html');
      await noPopup({ brokenJson: true }, 'broken json');
      await noPopup({ noDigest: true }, 'no digest');
      await noPopup({ version: '0.11.2' }, 'same version');
      await noPopup({ version: '0.1.0' }, 'older version');
      expect(l.gh.requests.includes('GET /asset')).toBe(false);

      const failing = async (cfg: FakeGithubOptions, text: string) => {
        Object.assign(l.gh.cfg, clean, cfg);
        await js(page, 'upCheck(true).then(()=>true)');
        await popupUp(page);
        await btn(page, 'Update now').click();
        if ((await state(page)) === 'confirm') await btn(page, 'Close and update').click();
        await expect.poll(() => state(page), { timeout: 30_000 }).toBe('fail');
        await expect(pop(page)).toContainText(text);
        await js(page, 'upHideNow()');
      };
      await failing({ wrongDigest: true }, 'did not match its checksum');
      await failing({ wrongSize: true }, 'not the size GitHub lists');
      await failing({ truncate: true }, 'did not');
      await failing({ otherHost: true }, 'could not use this download');
      await new Promise((r) => setTimeout(r, 500));
      expect(fs.existsSync(argsFile(l.root))).toBe(false);
      // nothing half-downloaded is left behind
      expect(fs.existsSync(updatesDir(l.root)) ? fs.readdirSync(updatesDir(l.root)) : []).toEqual([]);
      expect(l.app.consoleErrors).toEqual([]);
    } finally {
      await l.stop();
    }
  });

  test('Dismiss comes back at the next start, and the updates folder is emptied at start', async () => {
    const root = makeSandbox();
    const gh = await startFakeGithub();
    try {
      let l = await start({}, {
        root,
        gh,
        before: (r) => {
          fs.mkdirSync(updatesDir(r), { recursive: true });
          fs.writeFileSync(path.join(updatesDir(r), 'Helm_0.0.1_x64-setup.exe'), 'old');
          fs.writeFileSync(path.join(updatesDir(r), 'Helm_0.0.2_x64-setup.exe.part'), 'half');
        },
      });
      await popupUp(l.app.page);
      await expect.poll(() => fs.readdirSync(updatesDir(root))).toEqual([]);
      await btn(l.app.page, 'Dismiss').click();
      await expect(l.app.page.locator('#upd.in')).toHaveCount(0);
      await l.stop();
      l = await start({}, { root, gh });
      await popupUp(l.app.page);
      expect(gh.requests.filter((r) => r === 'GET /release').length).toBe(2);
      await l.stop();
    } finally {
      await gh.stop();
      await removeSandbox(root);
    }
  });

  test('no internet: the first window and a terminal work, the check ends quietly', async () => {
    const gh = await startFakeGithub();
    const url = gh.url;
    await gh.stop(); // nothing listens on that port any more
    const root = makeSandbox();
    const wrapper = path.join(root, 'fake-installer.cmd');
    fs.writeFileSync(wrapper, '@echo off\r\n');
    const { app, stop } = await launchApp(root, { HELM_UPDATE_URL: url, HELM_UPDATE_RUN: wrapper });
    try {
      await ready(app.page);
      await expect.poll(() => logText(root), { timeout: 30_000 }).toMatch(/update\s+check/);
      expect(await js<number>(app.page, "document.querySelectorAll('#upd.in').length")).toBe(0);
      expect(await js<boolean>(app.page, "document.getElementById('toast').classList.contains('on')")).toBe(false);
      expect(app.consoleErrors).toEqual([]);
    } finally {
      await stop();
      await removeSandbox(root);
    }
  });

  test('Cancel in the unsaved-files question downloads nothing and returns to the offer', async () => {
    const l = await start();
    try {
      const { page } = l.app;
      await ready(page);
      const file = path.join(l.root, 'alpha', 'src', 'app.js');
      await page.evaluate((p) => (globalThis as any).eval('openFileTile')(p), file);
      const ta = page.locator('section.tile textarea[aria-label="Edit app.js"]');
      await expect(ta).toHaveValue("console.log('alpha');\n");
      await ta.fill("console.log('unsaved');\n");
      await popupUp(page);
      await btn(page, 'Update now').click();
      await btn(page, 'Close and update').click();
      const dlg = page.locator('.dlg.on');
      await expect(dlg).toContainText('Save changes to app.js?');
      await dlg.locator('button', { hasText: 'Cancel' }).click();
      await expect.poll(() => state(page)).toBe('offer');
      await page.waitForTimeout(500);
      expect(l.gh.requests.includes('GET /asset')).toBe(false);
      expect(fs.readFileSync(file, 'utf8')).toBe("console.log('alpha');\n");
    } finally {
      await l.stop();
    }
  });
});

test.describe('the update popup in the demo', { tag: ['@demo', '@update'] }, () => {
  test('the demo never checks', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, "typeof upCheck==='function'")).toBe(true);
    const r = await js<string>(page, "upCheck(false).then(x=>JSON.stringify(x))");
    expect(JSON.parse(r).state).toBe('off');
    expect(await js<number>(page, "document.querySelectorAll('#upd').length")).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });
});
