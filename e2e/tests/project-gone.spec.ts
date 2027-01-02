import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';
import { cardChg, sideCards, sideOpen, sideRow } from '../fixtures/deck';

/*
 * A project whose folder went outside Nova (deleted, or moved away as the Recycle Bin does) leaves the rail. Only active
 * projects (a visible row, a window, the root's own) get a git status, so one without a row or a window was never looked
 * at again and kept its chip, with its last changes, until a restart. Now a listing that lost the folder's row, a watcher
 * event at or above its top, and the rail or the changes popover showing a project nothing has looked at for a minute each
 * ask once whether the folder is still there. "Gone" is only what Rust is sure of: a drive or share that does not answer
 * (a network drive that dropped) keeps the project, a drive that is not a fixed disk has to say "gone" twice, a minute
 * apart, and a folder Nova itself is moving is left to the move.
 *
 * The tests share one app and one sandbox and run in order.
 */

/** Page state read through eval (the script's top-level names are not on window). */
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const row = (page: Page, p: string) => page.locator(sideRow(p));
const chg = (page: Page, p: string) => page.locator(cardChg(p));
const chips = (page: Page) => page.locator('#rail-chips .chip');
/** The Fleet Deck: the cards show (every project card visible), or beta's drawer shows (no other card visible). */
const open = (page: Page) => sideCards(page);
const close = (page: Page, sandbox: string) => sideOpen(page, path.join(sandbox, 'beta'));
const known = (page: Page, top: string) => read<boolean>(page, `REPOS.has(FS.norm(${JSON.stringify(top)}))`);
/** Two frames of the page, then the rail's pass over stale projects has ended (it asks about one project a frame). */
const swept = async (page: Page) => {
  await read(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
  await expect.poll(() => read<boolean>(page, 'repoSweeping'), { timeout: 5_000 }).toBe(false);
};
/** The project's record, made a minute old for the rail (or fresh), as an expression. */
const repo = (top: string) => `REPOS.get(FS.norm(${JSON.stringify(top)}))`;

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
  git(dir, 'config', 'user.name', 'Nova E2E');
  git(dir, 'config', 'user.email', 'e2e@nova.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '--no-verify', '-m', 'first commit');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'not tracked\n');
}

/** Moves a folder out of the sandbox in one step, as a delete to the Recycle Bin does (no change inside it). */
function moveAway(dir: string) {
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-e2e-gone-'));
  fs.renameSync(dir, path.join(to, path.basename(dir)));
  return to;
}

test.describe.configure({ mode: 'serial' });

test.describe('a project deleted outside Nova leaves the rail', { tag: ['@app', '@rail', '@git'] }, () => {
  const away: string[] = [];
  test.afterAll(async () => {
    for (const d of away) await fs.promises.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  test('deleted while its row shows: the chip goes within a few seconds, with no window in it', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await expect(chg(page, alpha)).toHaveText('2 chg', { timeout: 20_000 });
    await expect(chips(page).locator('.rm')).toHaveText(['AL']);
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

  test('moved away while its card does not show (no row, no window, not watched): the rail asks once it is a minute old', async ({ app, sandbox }) => {
    const { page } = app;
    const group = path.join(sandbox, 'group');
    const gamma = path.join(group, 'gamma');
    project(gamma);
    // the new group folder shows its project's card (the sidebar follows outside changes)
    await read(page, 'syncListings()');
    await open(page);
    await expect(row(page, gamma)).toHaveCount(1, { timeout: 15_000 });
    await expect(chg(page, gamma)).toHaveText('1 chg', { timeout: 15_000 });
    await expect(chips(page).locator('.rm')).toHaveText(['GA']);
    // another project's drawer: the card does not show, so the project is no longer active or watched
    await close(page, sandbox);
    await expect.poll(() => read<boolean>(page, `watched.has(FS.norm(${JSON.stringify(gamma)}))`), { timeout: 5_000 }).toBe(false);
    expect(await read<boolean>(page, `activeRepos().some(r=>FS.norm(r.top)===FS.norm(${JSON.stringify(gamma)}))`)).toBe(false);
    away.push(moveAway(gamma));
    // a chip looked at a moment ago is not asked about: no exists call on every render
    const asks = `(window.__asks??=(()=>{const a=[],real=desktop.fs.state;desktop.fs.state=p=>{a.push(p);return real(p);};return a;})())`;
    await read(page, asks);
    await read(page, `(r=>{r.at=Date.now();r.seen=0;})(REPOS.get(FS.norm(${JSON.stringify(gamma)})))`);
    await read(page, 'renderRail();renderRail();renderRail()');
    await swept(page);
    const asked = () => read<string[]>(page, `${asks}.filter(p=>p===${JSON.stringify(gamma)})`);
    expect(await asked()).toEqual([]);
    await expect(chips(page).locator('.rm')).toHaveText(['GA']);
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
    await read(page, 'syncListings()');
    await open(page);
    await expect(chg(page, delta)).toHaveText('1 chg', { timeout: 15_000 });
    await close(page, sandbox);
    await expect.poll(() => read<boolean>(page, `watched.has(FS.norm(${JSON.stringify(delta)}))`), { timeout: 5_000 }).toBe(false);
    // on the rail, the pointer away from it
    await page.locator('#side-btn').click();
    await expect.poll(() => read<boolean>(page, 'sideBusy()'), { timeout: 5_000 }).toBe(false);
    await expect(chips(page).locator('.rm')).toHaveText(['DE']);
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

  test('Rust tells gone from cannot tell, and says whether the disk is a fixed one', async ({ app, sandbox }) => {
    const { page } = app;
    const state = (p: string) => read<{ state: string; fixed: boolean }>(page, `desktop.fs.state(${JSON.stringify(p)})`);
    expect((await state(path.join(sandbox, 'beta'))).state).toBe('there');
    expect((await state(path.join(sandbox, 'no-such-folder', 'x'))).state).toBe('gone');
    // a drive letter nothing is mounted on: nobody can tell
    const free = 'ZYXWVUTSRQPONMLKJIHGFED'.split('').find((l) => !fs.existsSync(`${l}:\\`));
    if (free) expect(await state(`${free}:\\nova-nope\\x`)).toEqual({ state: 'unknown', fixed: false });
    expect((await state('nope\\relative')).state).toBe('unknown');
  });

  test('a drive that does not answer keeps the project, and a drive that can come and go has to say gone twice', async ({ app, sandbox }) => {
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    expect(await known(page, beta)).toBe(true);
    // Rust's answer for beta is played; every other path gets the real one
    const play = (answer: string) =>
      read(page, `(()=>{window.__state??=desktop.fs.state;window.__betaAsks=0;desktop.fs.state=p=>FS.norm(p)===FS.norm(${JSON.stringify(beta)})?(window.__betaAsks++,Promise.resolve(${answer})):window.__state(p);return 1})()`);
    const ask = async () => {
      await read(page, `(r=>{r.at=Date.now()-61000;r.seen=0;})(${repo(beta)});renderRail()`);
      await swept(page);
      await expect.poll(() => read<number>(page, 'window.__betaAsks')).toBeGreaterThan(0);
      await expect.poll(() => read<boolean>(page, `!!${repo(beta)}?.asking`)).toBe(false);
    };
    try {
      await play("{state:'unknown',fixed:false}");
      await ask();
      expect(await known(page, beta)).toBe(true);
      await play('Promise.reject(new Error("no answer"))');
      await ask();
      expect(await known(page, beta)).toBe(true);
      // gone, on a drive that is no fixed disk: the first time only counts
      await play("{state:'gone',fixed:false}");
      await ask();
      expect(await known(page, beta)).toBe(true);
      expect(await read<boolean>(page, `${repo(beta)}.miss.top>0`)).toBe(true);
      // again at once: still within the minute
      await play("{state:'gone',fixed:false}");
      await ask();
      expect(await known(page, beta)).toBe(true);
      // the folder answers in between: the count starts over
      await play("{state:'there',fixed:false}");
      await ask();
      expect(await read<number>(page, `${repo(beta)}.miss.top`)).toBe(0);
      // Nova itself is moving the folder above it: left to the move, whatever Rust says
      await play("{state:'gone',fixed:true}");
      expect(await read<boolean>(page, `(async()=>{const op=deepOp(${JSON.stringify(sandbox)});busyOps.push(op);try{return await repoGone(${repo(beta)})}finally{busyOps.splice(busyOps.indexOf(op),1)}})()`)).toBe(false);
      expect(await known(page, beta)).toBe(true);
      // gone twice, a minute apart: now it leaves the rail
      await play("{state:'gone',fixed:false}");
      await ask();
      expect(await known(page, beta)).toBe(true);
      await read(page, `void(${repo(beta)}.miss.top=Date.now()-61000)`);
      await ask();
      expect(await known(page, beta)).toBe(false);
    } finally {
      await read(page, 'void(window.__state&&(desktop.fs.state=window.__state))');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('several projects that went are all found in one pass of the rail', async ({ app, sandbox }) => {
    const { page } = app;
    const group = path.join(sandbox, 'group');
    const tops = ['eta', 'theta', 'iota'].map((n) => path.join(group, n));
    // made outside the sandbox and each put in place whole: a project Nova finds while it is still being made has its
    // status read before the last file is there
    const made = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-e2e-made-'));
    away.push(made);
    for (const t of tops) project(path.join(made, path.basename(t)));
    fs.mkdirSync(group, { recursive: true });
    for (const t of tops) fs.renameSync(path.join(made, path.basename(t)), t);
    await read(page, 'syncListings()');
    await open(page);
    for (const t of tops) await expect(chg(page, t)).toHaveText('1 chg', { timeout: 15_000 });
    await close(page, sandbox);
    for (const t of tops) await expect.poll(() => read<boolean>(page, `watched.has(FS.norm(${JSON.stringify(t)}))`), { timeout: 5_000 }).toBe(false);
    for (const t of tops) away.push(moveAway(t));
    await read(page, `(${JSON.stringify(tops)}).forEach(t=>{const r=REPOS.get(FS.norm(t));r.at=Date.now()-61000;r.seen=0;});renderRail()`);
    await swept(page);
    for (const t of tops) await expect.poll(() => known(page, t), { timeout: 5_000 }).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});
