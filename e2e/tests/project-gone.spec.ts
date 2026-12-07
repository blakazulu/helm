import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';

/*
 * A project whose folder went outside Helm (deleted, or moved away as the Recycle Bin does) leaves the rail. Only active
 * projects (a visible row, a window, the root's own) get a git status, so one without a row or a window was never looked
 * at again and kept its chip, with its last changes, until a restart. Now a listing that lost the folder's row, a watcher
 * event at or above its top, and the rail or the changes popover showing a project nothing has looked at for a minute each
 * ask once whether the folder is still there.
 *
 * The tests share one app and one sandbox and run in order.
 */

/** Page state read through eval (the script's top-level names are not on window). */
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const row = (page: Page, p: string) => page.locator(`#tree .row[data-path="${p.replace(/\\/g, '\\\\')}"]`);
const chips = (page: Page) => page.locator('#rail-chips .chip');
/** Unfolds or folds a folder row. */
const open = (page: Page, dir: string) => read(page, `void rowFor(${JSON.stringify(dir)})._open()`);
const close = (page: Page, dir: string) => read(page, `void rowFor(${JSON.stringify(dir)})._close()`);
const known = (page: Page, top: string) => read<boolean>(page, `REPOS.has(FS.norm(${JSON.stringify(top)}))`);

/** git without the user's or the system's config, like the sandbox fixture. */
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: dir,
    stdio: 'pipe',
    windowsHide: true,
    env: { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' },
  });

/** A git project with one committed file and one untracked one (so it is on the rail without a window). */
function project(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git(dir, 'init', '--quiet', '--initial-branch=main');
  git(dir, 'config', 'user.name', 'Helm E2E');
  git(dir, 'config', 'user.email', 'e2e@helm.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '--no-verify', '-m', 'first commit');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'not tracked\n');
}

/** Moves a folder out of the sandbox in one step, as a delete to the Recycle Bin does (no change inside it). */
function moveAway(dir: string) {
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'helm-e2e-gone-'));
  fs.renameSync(dir, path.join(to, path.basename(dir)));
  return to;
}

test.describe.configure({ mode: 'serial' });

test.describe('a project deleted outside Helm leaves the rail', { tag: ['@app', '@rail', '@git'] }, () => {
  const away: string[] = [];
  test.afterAll(async () => {
    for (const d of away) await fs.promises.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  test('deleted while its row shows: the chip goes within a few seconds, with no window in it', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await expect(row(page, alpha).locator('.badge')).toHaveText('2', { timeout: 20_000 });
    await expect(chips(page)).toHaveText(['AL']);
    // no window is in the project: its changes alone keep it on the rail
    expect(await read<boolean>(page, `tiles.some(t=>inRepo(REPOS.get(FS.norm(${JSON.stringify(alpha)})),t.cwd||t.path))`)).toBe(false);
    await fs.promises.rm(alpha, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    await expect(chips(page)).toHaveCount(0, { timeout: 8_000 });
    expect(await known(page, alpha)).toBe(false);
    await expect(row(page, alpha)).toHaveCount(0);
    // beta, next to it, is untouched
    expect(await known(page, path.join(sandbox, 'beta'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('moved away while its folder is folded (no row, no window, not watched): the rail asks once it is a minute old', async ({ app, sandbox }) => {
    const { page } = app;
    const group = path.join(sandbox, 'group');
    const gamma = path.join(group, 'gamma');
    project(gamma);
    // the new folder shows (the sidebar follows outside changes), and opening it finds the project
    await read(page, 'syncListings()');
    await expect(row(page, group)).toHaveCount(1, { timeout: 10_000 });
    await open(page, group);
    await expect(row(page, gamma).locator('.badge')).toHaveText('1', { timeout: 15_000 });
    await expect(chips(page)).toHaveText(['GA']);
    // folded again: the project has no visible row, so it is no longer active or watched
    await close(page, group);
    await expect(row(page, group)).not.toHaveClass(/\bopen\b/);
    await expect.poll(() => read<boolean>(page, `watched.has(FS.norm(${JSON.stringify(gamma)}))`), { timeout: 5_000 }).toBe(false);
    expect(await read<boolean>(page, `activeRepos().some(r=>FS.norm(r.top)===FS.norm(${JSON.stringify(gamma)}))`)).toBe(false);
    away.push(moveAway(gamma));
    // a chip looked at a moment ago is not asked about: no exists call on every render
    const asks = `(window.__asks??=(()=>{const a=[],real=desktop.fs.exists;desktop.fs.exists=p=>{a.push(p);return real(p);};return a;})())`;
    await read(page, asks);
    await read(page, `(r=>{r.at=Date.now();r.seen=0;})(REPOS.get(FS.norm(${JSON.stringify(gamma)})))`);
    await read(page, 'renderRail();renderRail();renderRail()');
    await page.waitForTimeout(400);
    const asked = () => read<string[]>(page, `${asks}.filter(p=>p===${JSON.stringify(gamma)})`);
    expect(await asked()).toEqual([]);
    await expect(chips(page)).toHaveText(['GA']);
    // a minute old: the next render of the rail asks, once, and the chip goes
    await read(page, `(r=>{r.at=Date.now()-61000;})(REPOS.get(FS.norm(${JSON.stringify(gamma)})))`);
    await read(page, 'renderRail();renderRail();renderRail()');
    await expect(chips(page)).toHaveCount(0, { timeout: 5_000 });
    expect(await known(page, gamma)).toBe(false);
    expect(await asked()).toEqual([gamma]);
    expect(app.consoleErrors).toEqual([]);
  });

  test('its changes popover closes when the project turns out to be gone', async ({ app, sandbox }) => {
    const { page } = app;
    const delta = path.join(sandbox, 'group', 'delta');
    project(delta);
    await open(page, path.join(sandbox, 'group'));
    await expect(row(page, delta).locator('.badge')).toHaveText('1', { timeout: 15_000 });
    await close(page, path.join(sandbox, 'group'));
    await expect.poll(() => read<boolean>(page, `watched.has(FS.norm(${JSON.stringify(delta)}))`), { timeout: 5_000 }).toBe(false);
    // on the rail, the pointer away from it
    await page.locator('#side-btn').click();
    await expect.poll(() => read<boolean>(page, 'sideBusy()'), { timeout: 5_000 }).toBe(false);
    await expect(chips(page)).toHaveText(['DE']);
    away.push(moveAway(delta));
    // the rail is not rendered in between: the popover's own check is what finds it
    const box = (await chips(page).first().boundingBox())!;
    await read(page, `(r=>{r.at=Date.now()-61000;r.seen=0;})(REPOS.get(FS.norm(${JSON.stringify(delta)})))`);
    await page.mouse.move(box.x + box.width / 2 - 3, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(chips(page)).toHaveCount(0, { timeout: 5_000 });
    await expect(page.locator('#gpop')).not.toHaveClass(/\bon\b/);
    expect(await known(page, delta)).toBe(false);
    await page.locator('#rail-show').click();
    await expect.poll(() => read<boolean>(page, 'sideBusy()'), { timeout: 5_000 }).toBe(false);
    // the page's log line says a project went, never which
    const gone = () =>
      logFiles(sandboxLogs(sandbox))
        .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
        .filter((l) => l.includes('project folder gone'));
    await expect.poll(() => gone().length, { timeout: 10_000 }).toBeGreaterThan(0);
    for (const l of gone()) expect(l).not.toMatch(/alpha|gamma|delta/);
    expect(app.consoleErrors).toEqual([]);
  });
});
