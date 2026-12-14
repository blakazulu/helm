import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards, sideOpen } from '../fixtures/deck';

/*
 * The sidebar follows the front window (the Fleet Deck, question 7, 2026-12-13): in the deck view the window's project
 * card gets a subtle ring (.fol); with a drawer open, the drawer steps to the window's folder and selects it (a file
 * window: its file). The button in the deck head (#follow-btn) turns it off and on, and the choice is remembered.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const selected = (page: Page) => js<string[]>(page, `[...document.querySelectorAll('#tree .row.sel')].map(r=>r.dataset.path)`);
/** The drawer's project folder name, or '' in the deck view. */
const drawerTop = (page: Page) => js<string>(page, `DECK.view==='drawer'&&DECK.top?baseName(DECK.top):''`);
const ringed = (page: Page) => js<string[]>(page, `[...document.querySelectorAll('#deck-list .pcard.fol')].map(r=>r.dataset.name)`);

test.describe('the sidebar follows the focused window', { tag: ['@demo', '@sidebar'] }, () => {
  test('the deck rings the card; the drawer steps to the folder or file; the button switches it off and on', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    // windows made by a script never move the sidebar; the first real input arms it (as any click does)
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown')));
    const btn = page.locator('#follow-btn');
    const press = () => page.evaluate(() => (document.getElementById('follow-btn') as HTMLElement).click());
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    const sep = await js<string>(page, 'FS.sep');

    // the deck view: a terminal in a nested folder rings its project's card and stays on the cards
    const nebula = await js<string>(page, `dfull('nebula-app')`);
    const src = nebula + sep + 'src';
    const t1 = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(src)},x:60,y:70,link:front,type:'ls'});return tiles.indexOf(t);})()`);
    await expect.poll(() => ringed(page), { timeout: 8000 }).toEqual(['nebula-app']);
    expect(await drawerTop(page)).toBe('');

    // a drawer open: a terminal in a top-level project steps the drawer into it
    await sideOpen(page, nebula);
    const notes = await js<string>(page, `dfull('pixel-notes')`);
    const t2 = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(notes)},x:90,y:100,link:front,type:'ls'});return tiles.indexOf(t);})()`);
    await expect.poll(() => drawerTop(page), { timeout: 8000 }).toBe('pixel-notes');

    // the terminal in the nested folder again: the drawer steps there and selects the folder
    await js(page, `bringToFront(tiles[${t1}])`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([src]);
    expect(await drawerTop(page)).toBe('nebula-app');

    // a file window: the drawer steps to its folder and selects the file
    const file = notes + sep + 'mockups' + sep + 'v1-classic.html';
    await js(page, `openFileTile(${JSON.stringify(file)})`);
    await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([file]);

    // off: focusing another window leaves the sidebar alone
    await press();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(await js(page, `store.get('canvas-terminal-settings').follow`)).toBe(false);
    await js(page, `bringToFront(tiles[${t2}])`);
    await page.waitForTimeout(500);
    expect(await selected(page)).toEqual([file]);

    // on again: it jumps to the front window right away
    await press();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => js<string>(page, `DECK.view+':'+baseName(DECK.top||'')+':'+DECK.sub`), { timeout: 8000 }).toBe('drawer:pixel-notes:');
    expect(await js(page, `store.get('canvas-terminal-settings').follow`)).toBe(true);
    await sideCards(page);
  });
});

/*
 * The user's report (2026-12-14): a window in C:\Code\Tools\qwen (root C:\Code; Tools a group folder holding git projects,
 * qwen a plain folder in it) was not followed. The same shape: root > group folder > project, git and not, with windows at
 * the project's folder and in a subfolder of it.
 */
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
function gitRepo(dir: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true, env: GIT_ENV });
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.name', 'Helm E2E');
  git('config', 'user.email', 'e2e@helm.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('add', '-A');
  git('commit', '--quiet', '--no-verify', '-m', 'first commit');
}
type Shape = { qwen: string; repo: string; repoName: string; other: string };
/** follows a window in the group's plain folder and in its git project, at the folder and in a subfolder */
async function followInGroup(page: Page, s: Shape) {
  const sep = await js<string>(page, 'FS.sep');
  await js(page, 'closeMenu(true),closePrefs?.(true),SET.deck=true,applySettings(),SIDE.collapsed&&setCollapsed(false),SIDE.hidden&&setHidden(false)');
  await js(page, 'deckLoad()');
  await expect.poll(() => js<boolean>(page, `!!deckCard(${JSON.stringify(s.repo)})`), { timeout: 15_000 }).toBe(true);
  await sideCards(page);
  await expect(page.locator('#follow-btn')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown')));
  const term = (dir: string) => js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(dir)},x:60+tiles.length*20,y:70+tiles.length*20,link:front,type:REAL?null:'ls'});return tiles.indexOf(t);})()`);
  const front = (dir: string) => js(page, `bringToFront(tiles.find(t=>t.cwd===${JSON.stringify(dir)}))`);
  const qSrc = s.qwen + sep + 'src',
    rSrc = s.repo + sep + 'src';

  // the deck view: the card of the window's project gets the ring, at its folder and from a subfolder
  await term(s.qwen);
  await expect.poll(() => ringed(page), { timeout: 8000 }).toEqual(['qwen']);
  await term(rSrc);
  await expect.poll(() => ringed(page), { timeout: 8000 }).toEqual([s.repoName]);
  await term(qSrc);
  await expect.poll(() => ringed(page), { timeout: 8000 }).toEqual(['qwen']);
  expect(await drawerTop(page)).toBe('');

  // a drawer open elsewhere: it steps to the window's project, and into the subfolder with it selected
  await sideOpen(page, s.other);
  await front(s.qwen);
  await expect.poll(() => js<string>(page, `DECK.view+':'+baseName(DECK.top||'')+':'+DECK.sub`), { timeout: 8000 }).toBe('drawer:qwen:');
  await front(rSrc);
  await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([rSrc]);
  expect(await drawerTop(page)).toBe(s.repoName);
  await front(qSrc);
  await expect.poll(() => selected(page), { timeout: 8000 }).toEqual([qSrc]);
  expect(await drawerTop(page)).toBe('qwen');
  await sideCards(page);
}

test.describe('the sidebar follows a window in a group folder\'s project', { tag: ['@sidebar'] }, () => {
  test('app: root > group > project, git and plain, at its folder and in a subfolder', { tag: '@app' }, async ({ app, sandbox }) => {
    const page = app.page;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof DECK==="object"&&DECK.on'), { timeout: 30_000 }).toBe(true);
    const w = (rel: string, text: string) => {
      const p = path.join(sandbox, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
    };
    w('Tools/repo/readme.md', '# repo\n');
    w('Tools/repo/src/main.js', "console.log('repo');\n");
    gitRepo(path.join(sandbox, 'Tools', 'repo'));
    w('Tools/qwen/src/notes.txt', 'qwen\n');
    // the user's qwen holds a git project of its own (runtime): the group's card is still qwen, never runtime
    w('Tools/qwen/runtime/readme.md', '# runtime\n');
    gitRepo(path.join(sandbox, 'Tools', 'qwen', 'runtime'));
    const at = (rel: string) => js<string>(page, `rootPath+FS.sep+${JSON.stringify(rel)}.split('/').join(FS.sep)`);
    await followInGroup(page, { qwen: await at('Tools/qwen'), repo: await at('Tools/repo'), repoName: 'repo', other: await at('alpha') });
    const runtime = await at('Tools/qwen/runtime');
    await expect.poll(() => js<boolean>(page, `REPOS.has(FS.norm(${JSON.stringify(runtime)}))||(IDX.repos||[]).some(p=>FS.norm(p)===FS.norm(${JSON.stringify(runtime)}))`), { timeout: 15_000 }).toBe(true);
    const qwen = await at('Tools/qwen');
    await expect.poll(() => js<boolean>(page, `deckPaint(),!!deckCard(${JSON.stringify(qwen)})&&!deckCard(${JSON.stringify(runtime)})`), { timeout: 8000 }).toBe(true);
  });

  test('demo: root > group > project, git and plain, at its folder and in a subfolder', { tag: '@demo' }, async ({ preview }) => {
    const page = preview.page;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    await js(page, "FILES['Work/qwen/src/notes.md']='# qwen'");
    await followInGroup(page, { qwen: '~/Code/Work/qwen', repo: '~/Code/Work/ledger-cli', repoName: 'ledger-cli', other: '~/Code/nebula-app' });
  });
});

test.describe('the follow switch in the app', { tag: ['@app', '@sidebar'] }, () => {
  test('the switch sits in the deck head before the find button and +, is on by default and is remembered', async ({ app }) => {
    const { page } = app;
    const btn = page.locator('#follow-btn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    // in the deck head: follow, find, then +
    expect(await page.evaluate(() => [...document.querySelectorAll('.deck-head > [id]')].map((e) => e.id).slice(-3))).toEqual(['follow-btn', 'tsearch-btn', 'new-btn']);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('canvas-terminal-settings') || '{}').follow)).toBe(false);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(app.consoleErrors).toEqual([]);
  });
});
