import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { launchApp, type HelmApp } from '../fixtures/app';
import { REPO, logFiles, sandboxData, sandboxLogs } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * The machine strip, the Control center and dock windows (round 10, all three variants combined).
 *
 * App: sandbox mode never touches the real GPU, adb or Task Scheduler: the GPU is a fake one (Rust,
 * machine.rs), adb is e2e/fixtures/fake-adb.cmd (HELM_E2E_ADB), scheduled tasks are a fake list whose run
 * and pause calls land in <sandbox>\.helm-e2e\fake-tasks.log, and only Helm's own child processes are listed
 * or may be ended. The strip samples once a second while Helm has the focus and not at all while it is
 * minimized; the dropdown lists processes and applies a power preset after asking; End asks first and ends a
 * real child process of the sandbox Helm; the Control center opens with Ctrl+Shift+M; a section pops out into
 * a window and comes back when it closes; a watch runs a real command (exec) and its tile pings on a change.
 * Demo: the same with the simulated machine, and the cron calculator.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const FAKE_ADB = path.join(REPO, 'e2e', 'fixtures', 'fake-adb.cmd');

/** Records every ping (class "ping" added) on elements matching `sel` into window.__pings. */
async function watchPings(page: Page, sel: string) {
  await js(page, `window.__pings=[];new MutationObserver(ms=>{for(const m of ms){const t=m.target;if(t.classList?.contains('ping')&&t.matches(${JSON.stringify(sel)}))window.__pings.push(t.className);}}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});true`);
}
const pings = (page: Page) => js<number>(page, 'window.__pings.length');

/* ---------------- the app ---------------- */

test.describe('machine strip, Control center and dock windows (app)', { tag: ['@app', '@machine'] }, () => {
  test.describe.configure({ mode: 'serial' });
  let root = '';
  let app: HelmApp;
  let stop: () => Promise<void>;
  const children: number[] = [];

  test.beforeAll(async () => {
    root = makeSandbox();
    // an Android project with a built APK in the sandbox (alpha/android), for Build and install
    const a = path.join(root, 'alpha', 'android');
    fs.mkdirSync(path.join(a, 'app', 'build', 'outputs', 'apk', 'debug'), { recursive: true });
    fs.writeFileSync(path.join(a, 'gradlew.bat'), '@echo off\r\necho fake gradle\r\n');
    fs.writeFileSync(path.join(a, 'app', 'build.gradle'), 'android { defaultConfig { applicationId "com.helm.e2e" } }\n');
    fs.writeFileSync(path.join(a, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'), 'PK fake apk');
    fs.writeFileSync(path.join(root, 'notes', 'state.txt'), 'one\n');
    ({ app, stop } = await launchApp(root, { HELM_E2E_ADB: FAKE_ADB, FAKE_ADB_DIR: path.join(root, '.adb') }));
    await expect.poll(() => js<number>(app.page, 'tiles.filter(t=>t.term).length'), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(() => js<boolean>(app.page, '!!MC.info'), { timeout: 20_000 }).toBe(true);
  });
  test.afterAll(async () => {
    for (const pid of children) {
      try {
        process.kill(pid);
      } catch {}
    }
    await stop?.();
    if (root) await removeSandbox(root);
  });

  test('the strip shows CPU, GPU, VRAM and GPU temperature in the top bar and updates every second', async () => {
    const { page } = app;
    const order = await page.evaluate(() => [...document.getElementById('topbar')!.children].map((e) => e.id || e.className));
    expect(order).toEqual(['tb-brand', 'tb-admin', 'tb-sep', 'tb-set', 'tb-keys', 'tb-cc', 'ck-pills', 'nova-ai', 'tb-use', 'tb-web', 'tb-ctl']);
    // the fake GPU of sandbox mode: never NVML, never the real card
    expect(await js(page, 'MC.info.gpu.source')).toBe('test');
    expect(await page.locator('#ms .ms-l small').allTextContents()).toEqual(['CPU', 'GPU', 'VRAM', 'GPU TEMP']);
    const n0 = await js<number>(page, 'MC.hist.cpu.length');
    await expect.poll(() => js<number>(page, 'MC.hist.cpu.length'), { timeout: 6000 }).toBeGreaterThan(n0 + 1);
    await expect(page.locator('#ms [data-msv=gpu]')).toHaveText(/^\d+%$/);
    await expect(page.locator('#ms [data-msv=vram]')).toHaveText(/^\d+\.\d GB$/);
    await expect(page.locator('#ms [data-msv=gpuT]')).toHaveText(/^\d+°$/);
    // the sparklines are drawn on canvas
    const drawn = await page.evaluate(() => {
      const c = document.querySelector('#ms canvas') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i]) return true;
      return false;
    });
    expect(drawn).toBe(true);
    // the strip is a button, never part of the window's drag region
    expect(await page.locator('#ms').evaluate((e) => e.tagName)).toBe('BUTTON');
    // light sampling: no process list while only the strip shows
    expect(await js(page, 'MC.procCalls')).toBe(0);
  });

  test('a click opens the Machine dropdown with processes and the power presets; a preset applies only after asking', async () => {
    const { page } = app;
    await page.locator('#ms').click();
    const drop = page.locator('.mdrop');
    await expect(drop).toHaveClass(/\bon\b/);
    await expect(page.locator('#ms')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => drop.locator('.pr').count(), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect(drop.locator('.mc-h')).toHaveText([/CPU/, /Memory/, /GPU/, /VRAM/, /Power/, /Temps/]);
    await expect(drop).toContainText('CPU temperature not available');
    // Helm's own window processes can never be ended
    await drop.locator('[data-mx=procby][data-by=ram]').click();
    await expect.poll(() => drop.locator('.pr .kill:disabled').count()).toBeGreaterThan(0);
    // presets from the card's default limit: 60%, 90%, default
    await expect(drop.locator('.pw-card b')).toHaveText(['60%', '90%', '100%']);
    await expect(drop.locator('.pw-card[data-w="300"]')).toHaveAttribute('aria-pressed', 'true');
    await drop.locator('.pw-card[data-w="180"]').click();
    const dlg = page.locator('.dlg.top');
    await expect(dlg).toContainText('Set the GPU power limit to 180 W?');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toHaveCount(0);
    expect(await js(page, 'Math.round(MC.limit)')).toBe(300);
    await drop.locator('.pw-card[data-w="180"]').click();
    await page.locator('.dlg.top').getByRole('button', { name: 'Set 180 W' }).click();
    await expect(drop.locator('.pw-card[data-w="180"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await js(page, 'Math.round(MC.limit)')).toBe(180);
    // processes are listed only while the dropdown is open
    await expect.poll(() => js<number>(page, 'MC.procCalls')).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(drop).toHaveCount(0);
    const p = await js<number>(page, 'MC.procCalls');
    await page.waitForTimeout(2500);
    expect(await js<number>(page, 'MC.procCalls')).toBe(p);
    // back to the default (the fake card), and the log names watts only
    await page.locator('#ms').click();
    await page.locator('.mdrop .pw-card[data-w="300"]').click();
    await page.locator('.dlg.top').getByRole('button', { name: 'Set 300 W' }).click();
    await expect(page.locator('.mdrop .pw-card[data-w="300"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect.poll(() => logFiles(sandboxLogs(root)).map((f) => fs.readFileSync(f, 'utf8')).join('')).toMatch(/power limit.*watts=180/);
  });

  test('End asks first, then ends a child process of Helm; Cancel leaves it running', async () => {
    const { page } = app;
    // a process with a lot of memory, started from Helm's terminal so it is Helm's child
    const t = page.locator('.tile.k-term .xterm').first();
    await t.click();
    await typeText(page, `node -e "globalThis.b=Buffer.alloc(600e6,1);setInterval(()=>{},1000)"`);
    await page.keyboard.press('Enter');
    await page.locator('#ms').click();
    const drop = page.locator('.mdrop');
    await drop.locator('[data-mx=procby][data-by=ram]').click();
    const row = drop.locator('.pr', { hasText: 'node.exe' }).first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    const pid = Number(await row.getAttribute('data-pid'));
    children.push(pid);
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    await row.locator('.kill').click();
    await expect(page.locator('.dlg.top')).toContainText('End node.exe?');
    await page.locator('.dlg.top').getByRole('button', { name: 'Cancel' }).click();
    expect(alive()).toBe(true);
    await drop.locator(`.pr[data-pid="${pid}"] .kill`).click();
    await page.locator('.dlg.top').getByRole('button', { name: 'End process' }).click();
    await expect.poll(alive, { timeout: 10_000 }).toBe(false);
    await expect(drop.locator(`.pr[data-pid="${pid}"]`)).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('Ctrl+Shift+M opens the Control center at once: Machine, Android (fake adb), Scheduled jobs (fake tasks), Watches', async () => {
    const { page } = app;
    await page.locator('.tile.k-term .xterm').first().click();
    await page.keyboard.press('Control+Shift+KeyM');
    const cc = page.locator('.ccs');
    await expect(cc).toHaveClass(/\bon\b/);
    await expect(page.locator('#tb-cc')).toHaveAttribute('aria-expanded', 'true');
    await expect(cc.locator('.pf-it')).toHaveText([/Machine/, /Android/, /Scheduled jobs/, /Watches/]);
    await expect(cc.locator('.pf-head h2')).toHaveText('Machine');
    await expect.poll(() => cc.locator('.pf-body .pr').count(), { timeout: 10_000 }).toBeGreaterThan(0);
    // Android: the fake phone, its battery, the project's APK; Install latest goes through adb install
    await cc.locator('.pf-it[data-sec=android]').click();
    await expect(cc.locator('[data-ad=devices]')).toContainText('Pixel 8 Pro', { timeout: 10_000 });
    await expect(cc.locator('[data-ad=devices]')).toContainText('82%');
    await expect(cc.locator('.pf-head')).toContainText('adb 35.0.2');
    await expect(cc.locator('[data-ad=build]')).toContainText('app-debug.apk');
    await cc.locator('[data-mx=adb-install]').click();
    await expect(cc.locator('.toast')).toContainText('Installed app-debug.apk', { timeout: 10_000 });
    const calls = () => fs.readFileSync(path.join(root, '.adb', 'calls.log'), 'utf8');
    expect(calls()).toContain('"install","-r"');
    // pairing: the code goes to adb pair and is never kept
    await cc.locator('.pf-head [data-mx=pair-toggle]').click();
    const form = cc.locator('form[data-form=pair]');
    // the form gives its first field the focus 200 ms after it opens: a field filled before that loses its text to it
    await expect(form.locator('[name=name]')).toBeFocused();
    await form.locator('[name=name]').fill('Galaxy S23');
    await form.locator('[name=ip]').fill('192.168.1.57');
    await form.locator('[name=pport]').fill('42817');
    await form.locator('[name=code]').fill('482913');
    await form.locator('[name=cport]').fill('40211');
    await form.getByRole('button', { name: 'Pair and connect' }).click();
    await expect(cc.locator('[data-ad=devices]')).toContainText('192.168.1.57:40211', { timeout: 10_000 });
    const saved = await js<string>(page, `localStorage.getItem('canvas-terminal-adb-pairs')`);
    expect(saved).toContain('192.168.1.57');
    expect(saved).not.toContain('482913');
    expect(calls()).not.toContain('482913');
    // Scheduled jobs: the fake list; Pause asks, then goes to the fake Task Scheduler only
    await cc.locator('.pf-it[data-sec=jobs]').click();
    await expect(cc.locator('.job')).toHaveCount(3, { timeout: 10_000 });
    await expect(cc.locator('.job', { hasText: 'job-hunter scan' })).toContainText('Project bot');
    const row = cc.locator('.job', { hasText: 'Clean Downloads' });
    await row.locator('[data-mx=jb-pause]').click();
    await expect(page.locator('.dlg.top')).toContainText('Pause Clean Downloads?');
    await page.locator('.dlg.top').getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(row).toHaveClass(/paused/);
    expect(fs.readFileSync(path.join(sandboxData(root), 'fake-tasks.log'), 'utf8')).toContain('disable \\Helm test\\Clean Downloads');
    await cc.locator('.job', { hasText: 'job-hunter scan' }).locator('[data-mx=jb-log]').click();
    await expect(cc.locator('.jlogw.open .jlog')).toContainText('Fetched 12 posts');
    // Escape closes it at once
    await page.keyboard.press('Escape');
    await expect(cc).toHaveCount(0);
  });

  test('a section pops out into a window on the board, pins to a corner, and goes back when it closes', async () => {
    const { page } = app;
    await page.locator('#tb-cc').click();
    const cc = page.locator('.ccs');
    await expect(cc).toHaveClass(/\bon\b/);
    await cc.locator('.pf-it[data-sec=machine]').click();
    await cc.locator('.pf-head [data-mx=dock][data-sec=machine]').click();
    const win = page.locator('.tile.k-dock', { hasText: 'Machine' });
    await expect(win).toBeVisible();
    await expect(cc).toHaveCount(0);
    await expect(win.locator('.pw-seg button')).toHaveCount(3);
    // the bar lists it
    await expect(page.locator('#strip .items button', { hasText: 'Machine' })).toHaveCount(1);
    // pin to the bottom left corner
    await win.locator('.dk-pin').click();
    await page.locator('.pinpop [data-corner=bl]').click();
    await expect.poll(() => js<number>(page, 'Math.round(DK.t.machine.x)')).toBe(12);
    // the Control center shows where it went
    await page.locator('#tb-cc').click();
    await expect(cc.locator('.docked')).toContainText('Machine is a window on the board');
    await page.keyboard.press('Escape');
    // closing it puts it back
    await win.locator('.l-close').click();
    await expect(win).toHaveCount(0);
    await page.locator('#tb-cc').click();
    await expect(cc.locator('.mgrid')).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('a watch runs its command with exec and its tile pings when the output changes', async () => {
    const { page } = app;
    await page.locator('#tb-cc').click();
    const cc = page.locator('.ccs');
    await cc.locator('.pf-it[data-sec=watches]').click();
    await cc.locator('.pf-head [data-mx=wt-form]').click();
    const f = cc.locator('form[data-form=watch]');
    // the form gives its first field the focus 200 ms after it opens: a field filled before that loses its text to it
    await expect(f.locator('[name=name]')).toBeFocused();
    await f.locator('[name=name]').fill('state file');
    await f.locator('[name=cmd]').fill('type state.txt');
    await f.locator('[name=cwd]').fill(path.join(root, 'notes'));
    await f.getByRole('button', { name: 'Add watch' }).click();
    const card = cc.locator('.wc', { hasText: 'state file' });
    await expect(card.locator('.wout')).toHaveText('one', { timeout: 10_000 });
    await card.locator('[data-mx=wt-tile]').click();
    const tile = page.locator('.tile.k-watch');
    await expect(tile).toBeVisible();
    await watchPings(page, '.tile.k-watch,.ccbtn');
    fs.writeFileSync(path.join(root, 'notes', 'state.txt'), 'two\n');
    await tile.locator('[data-mx=wt-check]').click();
    await expect(tile.locator('.wout')).toHaveText('two', { timeout: 10_000 });
    await expect.poll(() => pings(page)).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#tb-cc .cc-badge')).toHaveText('1');
    // unchanged output: no ping
    const n = await pings(page);
    await tile.locator('[data-mx=wt-check]').click();
    await page.waitForTimeout(1500);
    expect(await pings(page)).toBe(n);
    // the definition is kept (no output), the output never reaches the log
    expect(await js<string>(page, `localStorage.getItem('canvas-terminal-watches')`)).toContain('type state.txt');
    const logs = logFiles(sandboxLogs(root)).map((x) => fs.readFileSync(x, 'utf8')).join('');
    expect(logs).toMatch(/output changed/);
    expect(logs).not.toMatch(/\btwo\b/);
    // seeing the Watches section clears the badge
    await page.locator('#tb-cc').click();
    await expect(page.locator('#tb-cc .cc-badge')).toHaveText('', { timeout: 5000 });
    await page.keyboard.press('Escape');
  });

  test('nothing is sampled while Helm is minimized; sampling comes back with the focus', async () => {
    const { page } = app;
    await expect.poll(() => js<number>(page, 'MC.calls')).toBeGreaterThan(0);
    // Playwright tells a page it has the focus; Helm has to see the real window's
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await page.evaluate(() => (window as any).__TAURI__.window.getCurrentWindow().minimize());
    // While many test apps run at once, WebView2 may keep reporting the focus for a minimized window (another
    // test app is in front anyway); the page is then told so, as the demo test does, and the count must still hold.
    const away = await expect
      .poll(() => js<boolean>(page, 'mxAway()'), { timeout: 5000 })
      .toBe(true)
      .then(() => true, () => false);
    if (!away) await js(page, `document.hasFocus=()=>false;dispatchEvent(new Event('blur'));true`);
    expect(await js<boolean>(page, 'mxAway()')).toBe(true);
    const a = await js<number>(page, 'MC.calls');
    await page.waitForTimeout(3500);
    const b = await js<number>(page, 'MC.calls');
    expect(b - a).toBeLessThanOrEqual(1);
    await page.evaluate(() => (window as any).__TAURI__.window.getCurrentWindow().unminimize());
    // a test window never takes the real focus: give the page Playwright's focus back, as the other tests have it
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await js(page, `delete document.hasFocus;dispatchEvent(new Event('focus'));true`);
    await expect.poll(() => js<number>(page, 'MC.calls'), { timeout: 10_000 }).toBeGreaterThan(b + 1);
  });
});

/* ---------------- the demo ---------------- */

test.describe('machine strip, Control center and dock windows (demo)', { tag: ['@demo', '@machine'] }, () => {
  const ready = (page: Page) => expect.poll(() => js<boolean>(page, '!!MC.info&&!!document.getElementById("ms")'), { timeout: 15_000 }).toBe(true);

  test('the strip sits in the sidebar foot and updates; the dropdown ends a process and sets a preset after asking', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await ready(page);
    expect(await page.locator('#ms .ms-l small').allTextContents()).toEqual(['CPU', 'GPU', 'VRAM', 'GPU TEMP']);
    const n0 = await js<number>(page, 'MC.calls');
    await expect.poll(() => js<number>(page, 'MC.calls'), { timeout: 6000 }).toBeGreaterThan(n0 + 1);
    await page.locator('#ms').click();
    const drop = page.locator('.mdrop');
    await expect(drop).toHaveClass(/\bon\b/);
    await expect(drop.locator('.pr').first()).toContainText('python.exe');
    await expect(drop.locator('.pr', { hasText: 'dwm.exe' }).locator('.kill')).toBeDisabled();
    await drop.locator('.pr', { hasText: 'python.exe' }).locator('.kill').click();
    await expect(page.locator('.dlg.top')).toContainText('End python.exe?');
    await page.locator('.dlg.top').getByRole('button', { name: 'End process' }).click();
    await expect(drop.locator('.pr', { hasText: 'python.exe' })).toHaveCount(0);
    await drop.locator('.pw-card[data-w="270"]').click();
    await page.locator('.dlg.top').getByRole('button', { name: 'Set 270 W' }).click();
    await expect(drop.locator('.pw-card[data-w="270"]')).toHaveAttribute('aria-pressed', 'true');
    await drop.getByRole('button', { name: 'Open Control center' }).click();
    await expect(page.locator('.ccs')).toHaveClass(/\bon\b/);
    await expect(drop).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test('the Control center button sits with Settings; sections, Ctrl+Shift+M, pop-out and back', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await ready(page);
    await expect(page.locator('#set-btn + #keys-btn + #cc-btn')).toHaveCount(1);
    await page.locator('#cc-btn').click();
    const cc = page.locator('.ccs');
    await expect(cc).toHaveClass(/\bon\b/);
    for (const [sec, text] of [
      ['android', 'Pixel 8 Pro'],
      ['jobs', 'job-hunter: LinkedIn scan'],
      ['watches', 'Netlify deploy'],
      ['machine', 'Top processes'],
    ]) {
      await cc.locator(`.pf-it[data-sec=${sec}]`).click();
      await expect(cc.locator('.pf-body')).toContainText(text);
    }
    await cc.locator('.pf-it[data-sec=jobs]').click();
    await cc.locator('.pf-head [data-mx=dock]').click();
    await expect(page.locator('.tile.k-dock', { hasText: 'Jobs' })).toBeVisible();
    await page.keyboard.press('Control+Shift+KeyM');
    await expect(cc).toHaveClass(/\bon\b/);
    await expect(cc.locator('.pf-head h2')).toHaveText('Scheduled jobs');
    await expect(cc.locator('.docked')).toBeVisible();
    await cc.locator('[data-mx=dock-back]').click();
    await expect(page.locator('.tile.k-dock')).toHaveCount(0);
    await expect(cc.locator('.job').first()).toBeVisible();
    await page.keyboard.press('Control+Shift+KeyM');
    await expect(cc).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test('a watch tile pings when the output changes', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await js(page, `wtTile(WT.list.find(w=>w.name==='Netlify deploy'))`);
    const tile = page.locator('.tile.k-watch', { hasText: 'Netlify deploy' });
    await expect(tile).toBeVisible();
    // the first check sets what counts as unchanged
    await tile.locator('[data-mx=wt-check]').click();
    await expect(tile.locator('.wout')).toHaveText('building', { timeout: 5000 });
    await watchPings(page, '.tile.k-watch,.ccbtn');
    await tile.locator('[data-mx=wt-check]').click();
    await expect(tile.locator('.wout')).toHaveText('ready', { timeout: 5000 });
    await expect.poll(() => pings(page)).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#cc-btn .cc-badge')).toHaveText('1');
  });

  test('closing the dropdown while a sample is on its way lists no processes after it', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await page.locator('#ms').click();
    await expect(page.locator('.mdrop')).toHaveClass(/\bon\b/);
    await expect.poll(() => js<number>(page, 'MC.procCalls')).toBeGreaterThan(0);
    // a slow sample (a busy machine), and the dropdown closes while it is on its way
    await js(page, `(()=>{const b=MC.b,s=b.sample;b.sample=(...a)=>new Promise(r=>setTimeout(()=>r(s.apply(b,a)),700));})()`);
    await expect.poll(() => js<boolean>(page, 'MC.inFlight'), { timeout: 5000 }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.mdrop')).toHaveCount(0);
    const p = await js<number>(page, 'MC.procCalls');
    await page.waitForTimeout(2000);
    expect(await js<number>(page, 'MC.procCalls')).toBe(p);
  });

  test('sampling stops while Helm does not have the focus', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // headless Chromium never loses the focus (Playwright tells every page it has it): the page is told so
    await js(page, `document.hasFocus=()=>false;dispatchEvent(new Event('blur'));true`);
    expect(await js<boolean>(page, 'mxAway()')).toBe(true);
    const a = await js<number>(page, 'MC.calls');
    await page.waitForTimeout(3000);
    expect((await js<number>(page, 'MC.calls')) - a).toBeLessThanOrEqual(1);
    expect(await js<number>(page, 'MC.timer')).toBe(0);
    await js(page, `delete document.hasFocus;dispatchEvent(new Event('focus'));true`);
    await expect.poll(() => js<number>(page, 'MC.calls'), { timeout: 8000 }).toBeGreaterThan(a + 1);
  });

  test('the next run of a Claude cron task', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    const next = (expr: string, from: string) => js<string | null>(page, `(()=>{const t=cronNext(${JSON.stringify(expr)},new Date(${JSON.stringify(from)}).getTime());if(t==null)return null;const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')})()`);
    // Fri 2026-11-27 11:47 local
    const from = '2026-11-27T11:47:30';
    expect(await next('*/10 * * * *', from)).toBe('2026-11-27 11:50');
    expect(await next('0 9 * * 1', from)).toBe('2026-11-30 09:00');
    expect(await next('30 22 * * *', from)).toBe('2026-11-27 22:30');
    expect(await next('0 3 * * 0', from)).toBe('2026-11-29 03:00');
    expect(await next('0 0 1 * *', from)).toBe('2026-12-01 00:00');
    expect(await next('15 8 1,15 * *', from)).toBe('2026-12-01 08:15');
    expect(await next('0 12 * 2 *', from)).toBe('2027-02-01 12:00');
    // day of month OR day of week when both are given (cron's rule)
    expect(await next('0 6 28 * 5', from)).toBe('2026-11-28 06:00');
    expect(await next('0 9-17/4 * * *', from)).toBe('2026-11-27 13:00');
    expect(await next('bad', from)).toBe(null);
    expect(await next('61 * * * *', from)).toBe(null);
  });
});
