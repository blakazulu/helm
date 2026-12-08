import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp, type HelmApp } from '../fixtures/app';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * Clone from GitHub (rounds 45 C and 46 B): a text row under a folder, a progress card, a button in the bottom
 * bar while it runs in the background, and the choice of Open Claude, Open terminal or Do nothing at the end.
 * The demo fakes the clone; the app clones from a local folder (HELM_E2E_CLONE_BASE stands in for github.com).
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const state = (page: Page) => js<string>(page, `[...CLONES.values()].map(c=>c.state).join(',')`);

/** What the parser must read, and what it must refuse (the same table as Rust's parse_spec tests). */
const GOOD = [
  'blakazulu/showcase',
  '  blakazulu/showcase\n',
  'https://github.com/blakazulu/showcase',
  'https://github.com/blakazulu/showcase.git',
  'https://github.com/blakazulu/showcase/',
  'http://www.github.com/blakazulu/showcase/tree/main/src',
  'git@github.com:blakazulu/showcase.git',
  'gh repo clone blakazulu/showcase',
  'gh repo clone blakazulu/showcase -- --depth 1',
  'git clone https://github.com/blakazulu/showcase.git',
];
const BAD = ['', 'showcase', 'https://gitlab.com/a/b', 'a/b/c', '../x', 'a/..', 'a b/c', 'a/b:c', 'a\\b', 'gh repo view a/b'];

async function parseTable(page: Page) {
  for (const t of GOOD) expect(await js(page, `cloneApi.parse(${JSON.stringify(t)})`), t).toEqual({ owner: 'blakazulu', repo: 'showcase' });
  for (const t of BAD) expect(await js(page, `cloneApi.parse(${JSON.stringify(t)})`), JSON.stringify(t)).toBeNull();
}

test.describe('@demo @clone clone from GitHub in the demo', () => {
  test('reads the same repo forms as the app', async ({ preview }) => {
    await expect.poll(() => js(preview.page, 'typeof cloneApi')).toBe('object');
    await parseTable(preview.page);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the folder menu asks for a repo in a row, the card shows progress, the end offers three choices', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBeGreaterThan(0);
    await js(page, 'CLONE_DEMO_MS=120');
    await page.locator('#tree .row.dir').first().click({ button: 'right' });
    await page.locator('.menu .mi', { hasText: 'Clone from GitHub here...' }).click();
    const input = page.locator('.clone-li input');
    await expect(input).toBeFocused();
    // a bad text keeps the row open and says why
    await input.fill('not a repo');
    await input.press('Enter');
    await expect(page.locator('.clone-hint')).toHaveText('Not a GitHub repository');
    await input.fill('gh repo clone blakazulu/showcase');
    await input.press('Enter');
    await expect(page.locator('#clone-card h5')).toContainText('Cloning blakazulu/showcase');
    await expect(page.locator('.clone-li .crow .nm')).toHaveText('showcase');
    await expect.poll(() => js<number>(page, '[...CLONES.values()][0].pct')).toBeGreaterThan(0);
    // the bar is animated (stripes move)
    expect(await page.locator('#clone-card .cbar i').evaluate((e) => getComputedStyle(e, '::after').animationName)).toBe('cstripe');
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
    await expect(page.locator('#clone-card h5')).toContainText('Cloned blakazulu/showcase');
    await expect(page.locator('#clone-card [data-act]')).toHaveText(['Open Claude here', 'Open terminal', 'Do nothing']);
    await expect(page.locator('.clone-li')).toHaveCount(0);
    await page.locator('#clone-card [data-act=none]').click();
    await expect(page.locator('#clone-card')).toBeHidden();
    expect(await js(page, 'CLONES.size')).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the asking row keeps its text and focus when the folder is listed again, and only one row asks at a time', async ({ preview }) => {
    const { page } = preview;
    const dir = await js<string>(page, `document.querySelector('#tree .row.dir').dataset.path`);
    await js(page, `cloneAskIn(${JSON.stringify(dir)})`);
    const input = page.locator('.clone-li input');
    await expect(input).toBeFocused();
    await input.fill('blakazulu/typed');
    await js(page, `renderDir(${JSON.stringify(dir)},document.querySelector('#tree .row.dir').parentElement.querySelector(':scope>ul'))`);
    await expect(input).toHaveValue('blakazulu/typed');
    await expect(input).toBeFocused();
    // asking in another folder drops the first row
    await js(page, `cloneAskIn(rootPath)`);
    await expect(page.locator('.clone-li')).toHaveCount(1);
    await expect(page.locator('.clone-li input')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.locator('.clone-li')).toHaveCount(0);
  });

  test('the row says where the clone goes, and a git project as the default stands for the folder it sits in', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBeGreaterThan(0);
    const dir = await js<string>(page, `document.querySelector('#tree .row.dir').dataset.path`);
    await js(page, `cloneAskIn(${JSON.stringify(dir)})`);
    const hint = page.locator('.clone-hint');
    await expect(hint).toHaveText('Into ' + (await js<string>(page, `cloneWhere(${JSON.stringify(dir)})`)));
    await expect(hint).toHaveClass(/\bwhere\b/);
    await page.keyboard.press('Escape');
    // a project's own folder (not the root) as the last destination: the clone goes beside it, not inside it
    const top = await js<string>(page, `[...REPOS.values()].map(r=>r.top).find(t=>!isRoot(t))||''`);
    test.skip(!top, 'the demo has no project below its root');
    const got = await js<string>(page, `(()=>{const s=selPath;selPath=null;lastCloneDest=${JSON.stringify(top)};try{return cloneDefaultDest();}finally{selPath=s;}})()`);
    expect(got).toBe(await js<string>(page, `FS.parent(${JSON.stringify(top)})`));
  });

  test('do it in background: a button in the bar, a status card, the choices when it ends', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=150');
    await js(page, `cloneBegin(cloneDefaultDest(),'blakazulu/mytool')`);
    await page.locator('#clone-card [data-act=bg]').click();
    await expect(page.locator('#clone-card')).toBeHidden();
    const btn = page.locator('#clone-btn');
    await expect(btn).toBeVisible();
    await expect(btn).toContainText('Cloning mytool');
    await expect(page.locator('#strip')).toBeVisible();
    await btn.click();
    await expect(page.locator('#clone-card')).toContainText('1 running');
    await expect(page.locator('#clone-card [data-act=show]')).toBeVisible();
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
    await expect(btn).toContainText('Cloned mytool');
    await expect(page.locator('#clone-card [data-act]')).toHaveText(['Open Claude here', 'Open terminal', 'Do nothing']);
    const before = await js<number>(page, 'tiles.length');
    await page.locator('#clone-card [data-act=term]').click();
    await expect.poll(() => js<number>(page, 'tiles.length')).toBe(before + 1);
    await expect(btn).toBeHidden();
  });

  test('cancel removes the clone and its folder; a second clone of a folder that exists is refused', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=400');
    await js(page, `cloneBegin(cloneDefaultDest(),'blakazulu/gone')`);
    await page.locator('#clone-card [data-act=cancel]').click();
    await expect.poll(() => js<number>(page, 'CLONES.size')).toBe(0);
    expect(await js<number>(page, `Object.keys(FILES).filter(k=>k.includes('/gone/')).length`)).toBe(0);
    await js(page, 'CLONE_DEMO_MS=40');
    // the same folder both times: a finished clone selects its new folder, which then is the default destination
    const dest = await js<string>(page, 'cloneDefaultDest()');
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/twice')`);
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
    await page.locator('#clone-card [data-act=none]').click();
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/twice')`);
    await expect(page.locator('#clone-card')).toContainText('twice already exists');
    await page.locator('#clone-card [data-act=close]').click();
    expect(await js(page, 'CLONES.size')).toBe(0);
  });

  test('two clones at once keep separate bars and the button counts them', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=300');
    await js(page, `cloneBegin(cloneDefaultDest(),'a/one')`);
    await js(page, `cloneBegin(cloneDefaultDest(),'b/two')`);
    await page.locator('#clone-card [data-act=bg]').click();
    await expect(page.locator('#clone-btn')).toContainText('Cloning 2 repos');
    await page.locator('#clone-btn').click();
    await expect(page.locator('#clone-card .it')).toHaveCount(2);
    await js(page, 'cloneApi.cancel([...CLONES.keys()][0])');
    await expect.poll(() => js<number>(page, 'CLONES.size')).toBe(1);
    await js(page, 'CLONE_DEMO_MS=40');
    await js(page, 'for(const c of [...CLONES.values()])cloneApi.cancel(c.id)');
    await expect.poll(() => js<number>(page, 'CLONES.size')).toBe(0);
  });

  test('a repo pasted outside a terminal is offered as a clone', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=40');
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'https://github.com/blakazulu/pasted');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(page.locator('.dlg h3')).toHaveText('Clone blakazulu/pasted?');
    await page.locator('.dlg .btn', { hasText: 'Clone' }).click();
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
    await page.locator('#clone-card [data-act=none]').click();
    // plain text that is no repo does nothing
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'hello world');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(page.locator('.dlg')).toHaveCount(0);
  });
});

test.describe('@app @clone clone from GitHub in the app', () => {
  let root: string;
  let base: string;
  let app: HelmApp;
  let stop: (() => Promise<void>) | undefined;

  test.beforeAll(async () => {
    root = makeSandbox();
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'helm-clone-src-'));
    const repo = path.join(base, 'blakazulu', 'showcase');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'README.md'), '# showcase\n');
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: repo, stdio: 'pipe', windowsHide: true });
    git('init', '-q');
    git('add', '.');
    git('commit', '-q', '-m', 'first');
    fs.mkdirSync(path.join(root, 'proj'));
    ({ app, stop } = await launchApp(root, { HELM_E2E_CLONE_BASE: base }));
    await expect.poll(() => js<boolean>(app.page, 'REAL_READY'), { timeout: 30_000 }).toBeTruthy();
  });
  test.afterAll(async () => {
    await stop?.();
    if (root) await removeSandbox(root);
    if (base) fs.rmSync(base, { recursive: true, force: true });
  });

  test('reads the same repo forms as the demo', async () => {
    await parseTable(app.page);
  });

  test('clones into the folder, lists it, and a second try says it exists', async () => {
    const { page } = app;
    const dest = path.join(root, 'proj');
    await js(page, `cloneBegin(${JSON.stringify(dest)},'gh repo clone blakazulu/showcase')`);
    await expect.poll(() => state(page), { timeout: 60_000 }).toBe('done');
    // (git's core.autocrlf, true in Git for Windows' own config, checks it out with CRLF)
    expect(fs.readFileSync(path.join(dest, 'showcase', 'README.md'), 'utf8').replace(/\r\n/g, '\n')).toBe('# showcase\n');
    await expect(page.locator('#clone-card h5')).toContainText('Cloned blakazulu/showcase');
    await page.locator('#clone-card [data-act=none]').click();
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/showcase')`);
    await expect(page.locator('#clone-card')).toContainText('showcase already exists in proj');
    await page.locator('#clone-card [data-act=close]').click();
    expect(fs.existsSync(path.join(dest, 'showcase', 'README.md')), 'an existing folder is never touched').toBe(true);
  });

  test('a repo that is not there fails with a plain message and leaves no folder', async () => {
    const { page } = app;
    const dest = path.join(root, 'proj');
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/missing')`);
    await expect.poll(() => state(page), { timeout: 60_000 }).toBe('error');
    await expect(page.locator('#clone-card')).toContainText(/Clone failed|not found/i);
    expect(fs.existsSync(path.join(dest, 'missing'))).toBe(false);
    await page.locator('#clone-card [data-act=close]').click();
  });

  test('Open terminal opens a terminal in the new folder; the sidebar key asks for a repo', async () => {
    const { page } = app;
    const dest = path.join(root, 'proj2');
    fs.mkdirSync(dest);
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/showcase')`);
    await expect.poll(() => state(page), { timeout: 60_000 }).toBe('done');
    const before = await js<number>(page, 'tiles.length');
    await page.locator('#clone-card [data-act=term]').click();
    await expect.poll(() => js<number>(page, 'tiles.length')).toBe(before + 1);
    expect(await js(page, `tiles[tiles.length-1].cwd`)).toBe(path.join(dest, 'showcase'));
    // Ctrl+Shift+I on a sidebar row asks in a row under the highlighted folder
    const r = page.locator('#tree .row.dir', { hasText: 'proj2' });
    await r.click();
    await r.focus();
    await page.keyboard.press('Control+Shift+KeyI');
    await expect(page.locator('.clone-li input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.clone-li')).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });
});
