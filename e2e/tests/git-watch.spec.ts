import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { cardBranch, cardChg, sideCards, sideOpen, sideRow } from '../fixtures/deck';

/**
 * The file watcher and the one-call project status in the Tauri app: changes
 * made outside Nova (an editor, the git CLI) show in the sidebar within about
 * a second, without waiting for the timer, which is a 60 s safety net here.
 * The tests share one app and one sandbox and run in order.
 */

/** git without the user's or the system's config, like the sandbox fixture. */
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: dir,
    stdio: 'pipe',
    windowsHide: true,
    env: { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' },
  });

/** The sidebar row for a path under the sandbox. */
const row = (page: Page, p: string) => page.locator(sideRow(p));
/** A project card's changed files pill and branch line. */
const chg = (page: Page, p: string) => page.locator(cardChg(p));
const branch = (page: Page, p: string) => page.locator(cardBranch(p));

/** Page state read through eval (the script's top-level names are not on window). */
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);

test.describe.configure({ mode: 'serial' });

test.describe('git watcher', { tag: ['@app', '@git'] }, () => {
  test('the watcher covers the visible projects and the timer is the slow safety net', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await expect(chg(page, alpha)).toHaveText('2 chg', { timeout: 20_000 });
    // watch_set has been called with both visible projects (alpha and beta; notes is not a project).
    await expect
      .poll(() => read<string>(page, 'watchKey'))
      .toBe([alpha, path.join(sandbox, 'beta')].map((p) => p.toLowerCase()).sort().join('|'));
    expect(await read<number>(page, 'pollMs()')).toBe(60_000);
    expect(app.consoleErrors).toEqual([]);
  });

  test('an edit from outside Nova shows within about a second', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    const hits = await read<number>(page, 'watchHits');
    fs.writeFileSync(path.join(alpha, 'src', 'app.js'), "console.log('changed outside Nova');\n");
    // README.md, notes.txt and now src/app.js. 2 s is far below the 60 s timer.
    await expect(chg(page, alpha)).toHaveText('3 chg', { timeout: 2_000 });
    // It was the watcher, not a timer or a focus refresh.
    expect(await read<number>(page, 'watchHits')).toBeGreaterThan(hits);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a commit from outside Nova clears the badges', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    git(alpha, 'add', '-A');
    git(alpha, 'commit', '--quiet', '--no-verify', '-m', 'commit from the e2e test');
    await expect(chg(page, alpha)).toHaveCount(0, { timeout: 3_000 });
    await expect(page.locator('#chg-count')).toHaveText('');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a checkout from outside Nova updates the branch pill', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await expect(branch(page, alpha)).toHaveText('⎇ main');
    git(alpha, 'checkout', '--quiet', '-b', 'e2e-branch');
    await expect(branch(page, alpha)).toHaveText('⎇ e2e-branch', { timeout: 2_000 });
    git(alpha, 'checkout', '--quiet', 'main');
    await expect(branch(page, alpha)).toHaveText('⎇ main', { timeout: 2_000 });
    expect(app.consoleErrors).toEqual([]);
  });

  test('every project is watched, so none needs the fast timer', async ({ app }) => {
    const { page } = app;
    // watch_set reported no project it could not watch.
    expect(await read<number>(page, 'watchFailed.size')).toBe(0);
    expect(await read<number>(page, 'watched.size')).toBe(2);
  });

  test('watch_set names a project it cannot watch', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    const missing = path.join(sandbox, 'no-such-project');
    const res = await page.evaluate(
      ([a, m]) => (globalThis as any).eval('desktop').nova.watchSet([a, m], () => {}),
      [alpha, missing],
    );
    expect(res).toMatchObject({ watching: 1, failed: [missing] });
    // Give the page its own watch back (a fresh sync always sends).
    await page.evaluate(() => (globalThis as any).eval('watchKey=null;syncWatch()'));
    await expect.poll(() => read<number>(page, 'watched.size')).toBe(2);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a file with a Hebrew name shows as untracked', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    const hebrew = path.join(alpha, 'שלום.txt');
    fs.writeFileSync(hebrew, 'shalom\n');
    await expect(chg(page, alpha)).toHaveText('1 chg', { timeout: 2_000 });
    await sideOpen(page, alpha); // the project's drawer
    await expect(row(page, hebrew)).toBeVisible();
    await expect(row(page, hebrew).locator('.badge')).toHaveText('U');
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('after a page reload the watcher reports to the new page', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await page.reload({ waitUntil: 'load' });
    await expect(chg(page, alpha)).toHaveText('1 chg', { timeout: 20_000 });
    // the watcher runs once watch_set has answered (`watched`); watchKey is set when it is asked
    await expect.poll(() => read<string>(page, `[...watched].join('|')`)).toContain(alpha.toLowerCase());
    fs.writeFileSync(path.join(alpha, 'after-reload.txt'), 'x\n');
    await expect(chg(page, alpha)).toHaveText('2 chg', { timeout: 2_000 });
    expect(app.consoleErrors).toEqual([]);
  });

  // Nova AI's ship status, run and push call refreshFor for "the state as of now": while a check of the project is
  // already running (at start, or one the watcher asked for), it must wait for the check after it, not answer at once
  // with the status from before (it said "nothing to push" right after start)
  test('refreshFor during a running check waits for a fresh one', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await expect.poll(() => read<boolean>(page, `!repoFor(${JSON.stringify(alpha)}).busy`)).toBe(true);
    // a check starts and reads git now, but its answer is held back until __gs.open()
    await read(page, `(()=>{const h=desktop.nova,o=h.gitStatus;let open;const gate=new Promise(r=>open=r);globalThis.__gs={open};
      h.gitStatus=async top=>{h.gitStatus=o;const s=await o(top);await gate;return s;};
      refreshFor(${JSON.stringify(alpha)});return repoFor(${JSON.stringify(alpha)}).busy})()`);
    fs.writeFileSync(path.join(alpha, 'late.txt'), 'x\n');
    const r = await read<{ early: number; has: boolean }>(page, `(async()=>{const A=${JSON.stringify(alpha)};let b=0;const p=refreshFor(A).then(()=>b=1);
      await new Promise(r=>setTimeout(r,300));const early=b;__gs.open();await p;
      return{early,has:repoChanges(repoFor(A)).some(c=>String(c.path).endsWith('late.txt'))}})()`);
    expect(r).toEqual({ early: 0, has: true });
    expect(app.consoleErrors).toEqual([]);
  });
});
