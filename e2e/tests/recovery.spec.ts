import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { logFiles, sandboxLogs } from '../fixtures/paths';

/**
 * Recovery in the Tauri app (found by the stress runs, e2e/stress):
 * - a project folder deleted outside Nova while a window is open in it is dropped,
 *   instead of a failing git check (and an error in the log) every minute;
 * - when WebView2's page process ends, Nova reloads the page and says so, instead of
 *   leaving an empty window. This one ends the page, so it runs last.
 */

const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe', windowsHide: true, env: GIT_ENV });
const statusErrors = (sandbox: string, top: string) =>
  logFiles(sandboxLogs(sandbox))
    .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
    .filter((l) => / ERROR git\s+status failed/.test(l) && l.includes(top)).length;

test.describe.configure({ mode: 'serial' });

test.describe('recovery', { tag: ['@app', '@boot', '@git'] }, () => {
  test('a project folder deleted while a window is open in it is no longer checked', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const gone = path.join(sandbox, 'gone');
    fs.mkdirSync(path.join(gone, 'src'), { recursive: true });
    fs.writeFileSync(path.join(gone, 'src', 'a.js'), 'export const a = 1;\n');
    git(gone, 'init', '--quiet', '--initial-branch=main');
    git(gone, '-c', 'user.name=Nova E2E', '-c', 'user.email=e2e@nova.invalid', '-c', 'commit.gpgsign=false', 'add', '-A');
    git(gone, '-c', 'user.name=Nova E2E', '-c', 'user.email=e2e@nova.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '-m', 'one');
    const key = gone.toLowerCase();
    await expect.poll(() => read<boolean>(page, `REPOS.has(${JSON.stringify(key)})`), { timeout: 30_000 }).toBe(true);
    await read(page, `openFileTile(${JSON.stringify(path.join(gone, 'src', 'a.js'))})`);
    await page.waitForTimeout(1500);
    fs.rmSync(gone, { recursive: true, force: true });
    // the watcher sees the folder go, the check fails once, and the project is dropped
    await expect.poll(() => read<boolean>(page, `REPOS.has(${JSON.stringify(key)})`), { timeout: 70_000 }).toBe(false);
    const n = statusErrors(sandbox, gone);
    await read(page, 'refreshChanges(true)');
    await page.waitForTimeout(3000);
    expect(statusErrors(sandbox, gone), 'no more failing checks').toBe(n);
    expect(n).toBeLessThanOrEqual(2);
  });

  test('the page is reloaded when its WebView2 process ends', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*--type=renderer*' -and $_.CommandLine.ToLower().Contains($env:SB.ToLower()) } | ForEach-Object { $_.ProcessId }`],
      { encoding: 'utf8', windowsHide: true, env: { ...process.env, SB: sandbox } },
    );
    const pids = out.split(/\r?\n/).filter(Boolean);
    expect(pids.length).toBeGreaterThan(0);
    // a program that runs on in a terminal of the page that ends
    const mark = `-n ${40_000 + (process.pid % 20_000)} 127.0.0.1`;
    await read(app.page, `void desktop.pty.spawn('ping.exe', ${JSON.stringify(mark.split(' '))}, {})`);
    const pings = () => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `@(Get-CimInstance Win32_Process -Filter "Name='ping.exe'" | Where-Object { $_.CommandLine -like '*${mark}*' }).Count`], { encoding: 'utf8', windowsHide: true }).trim();
    await expect.poll(pings).toBe('1');
    for (const p of pids) execFileSync('taskkill', ['/F', '/PID', p], { windowsHide: true, stdio: 'ignore' });
    // the crashed page object stays crashed for Playwright: connect again and find the new page
    let toast = '';
    const end = Date.now() + 45_000;
    while (Date.now() < end && !/reloaded/.test(toast)) {
      await new Promise((r) => setTimeout(r, 1000));
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${app.cdpPort}`).catch(() => null);
      if (!b) continue;
      const p = b.contexts().flatMap((c) => c.pages()).find((x) => x.url().includes('tauri.localhost'));
      toast = (await p?.evaluate(() => (globalThis as any).eval('REAL&&tiles.length>0') && (document.querySelector('#toast')?.textContent || '')).catch(() => '')) || '';
      await b.close().catch(() => {});
    }
    expect(toast).toMatch(/stopped working and was reloaded/);
    await expect.poll(pings, { message: 'the terminals of the page before are ended' }).toBe('0');
    const log = logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(log).toMatch(/ERROR window\s+page process ended, reloading the page/);
  });
});
