import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { sideCards, sideRow } from '../fixtures/deck';
import { launchApp, type HelmApp } from '../fixtures/app';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * Clone from GitHub (round 48 A, a popup wizard; round 46 B, the bar's button and its status card): the folder menu,
 * Ctrl+Shift+I and a pasted repo open the wizard (Repository, Destination, Clone, then Done or an error); "Do it in
 * background" hands the clone to the bar's button. The demo fakes the clone; the app clones from a local folder
 * (HELM_E2E_CLONE_BASE stands in for github.com and gh's repo list and lookup; HELM_E2E_PICK_FOLDER for the folder picker).
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const state = (page: Page) => js<string>(page, `[...CLONES.values()].map(c=>c.state).join(',')`);
const WZ_ = '#clone-wz';
const step = (page: Page) => js<string>(page, 'WZ.step');
/** Paste text outside a terminal or a field, as Ctrl+V on the board does. */
const paste = (page: Page, text: string) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);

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
const BAD = ['', 'showcase', 'a/b/c', '../x', 'a/..', 'a b/c', 'a/b:c', 'a\\b', 'gh repo view a/b'];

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

  test('the folder menu opens the wizard: repository, destination with its checks, clone, done', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBeGreaterThan(0);
    await js(page, 'CLONE_DEMO_MS=120');
    // a project card (a git project, so the warning shows below)
    const row = page.locator('#deck-list .pcard.repo').first();
    const dir = await row.getAttribute('data-path');
    await row.click({ button: 'right' });
    await page.locator('.menu .mi', { hasText: 'Clone a repository here...' }).click();
    const wz = page.locator(WZ_);
    await expect(wz).toBeVisible();
    await expect(wz.locator('.stp li.cur')).toHaveText('1Repository');
    const input = wz.locator('[data-in=repo]');
    await expect(input).toBeFocused();
    // with nothing typed: the user's repos (the demo's fake gh list) as suggestions, and Next is off
    await expect(wz.locator('.repos .repo')).toHaveCount(5);
    await expect(wz.locator('[data-act=next]')).toBeDisabled();
    // a bad text says why and keeps Next off
    await typeText(page, 'not a repo');
    await expect(wz.locator('[data-info=repo] .hint')).toContainText('Not a repository yet');
    // another host's address is taken too, with no question to GitHub about it
    await input.fill('git clone https://someone@bitbucket.org/octo-org/website.git');
    await expect(wz.locator('[data-info=repo] .hint')).toContainText('Read as octo-org/website on bitbucket.org.');
    await expect(wz.locator('.rcard')).toHaveCount(0);
    await expect(wz.locator('[data-act=next]')).toBeEnabled();
    // a link is read live, its extra part named, and the repo's card shows
    await input.fill('https://github.com/octo-org/website/tree/main/site');
    await expect(wz.locator('[data-info=repo] .hint')).toContainText('Read as octo-org/website. The /tree/main/site part is left out.');
    await expect(wz.locator('.rcard')).toContainText('octo-org/website');
    await expect(wz.locator('[data-act=next]')).toBeEnabled();
    // the footer says where it goes
    await expect(wz.locator('.ft .hint .mono')).toHaveText(await js<string>(page, `cloneWhere(${JSON.stringify(dir)})`));
    await page.keyboard.press('Enter');
    await expect.poll(() => step(page)).toBe('dest');
    // the full path it creates; the first folder is a git project, so the warning shows and Clone waits
    await expect(wz.locator('.dest .path')).toHaveText(await js<string>(page, `cloneWhere(${JSON.stringify(dir)},'website')`));
    await expect(wz.locator('.call.w')).toContainText('This is inside the git project');
    await expect(wz.locator('[data-act=anyway]')).toHaveText('Clone here anyway');
    await page.keyboard.press('Enter');
    expect(await step(page)).toBe('dest');
    // "Use ..." moves it beside the project: the checks pass and Enter clones
    await wz.locator('[data-act=up]').click();
    await expect(wz.locator('.checks')).toContainText('No folder named website there yet');
    const dest = await js<string>(page, 'WZ.d.dest');
    expect(dest).toBe(await js<string>(page, `FS.parent(${JSON.stringify(dir)})`));
    await page.keyboard.press('Enter');
    await expect(wz.locator('.wh h3')).toHaveText('Cloning octo-org/website');
    await expect.poll(() => js<number>(page, '[...CLONES.values()][0]?.pct||0')).toBeGreaterThan(0);
    // the bar is animated (stripes move) and the phases are listed
    expect(await wz.locator('.cbar i').evaluate((e) => getComputedStyle(e, '::after').animationName)).toBe('cstripe');
    await expect(wz.locator('.phases > div')).toHaveCount(5);
    await expect(wz.locator('.sub2 .mono')).toHaveText(await js<string>(page, `cloneWhere(${JSON.stringify(dest)},'website')`));
    // the end: calm, the path, the next steps
    await expect.poll(() => step(page), { timeout: 15_000 }).toBe('done');
    await expect(wz.locator('.ready h4')).toHaveText('website is ready');
    await expect(wz.locator('.where .path')).toHaveText(await js<string>(page, `cloneWhere(${JSON.stringify(dest)},'website')`));
    await expect(wz.locator('.next .btn')).toHaveText(['Open Claude here Enter', 'Open terminal']);
    await expect(page.locator('#clone-btn')).toBeHidden();
    await wz.locator('.ft [data-act=close]').click();
    await expect(wz).toHaveCount(0);
    expect(await js(page, 'CLONES.size')).toBe(0);
    expect(await js(page, 'dialogOpen')).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the git-project default stands for the folder it sits in; Change folder... lists folders in the demo', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBeGreaterThan(0);
    // a project's own folder (not the root) as the last destination: the clone goes beside it, not inside it
    const top = await js<string>(page, `[...REPOS.values()].map(r=>r.top).find(t=>!isRoot(t))||''`);
    test.skip(!top, 'the demo has no project below its root');
    const got = await js<string>(page, `(()=>{const s=selPath;selPath=null;lastCloneDest=${JSON.stringify(top)};try{return cloneDefaultDest();}finally{selPath=s;}})()`);
    expect(got).toBe(await js<string>(page, `FS.parent(${JSON.stringify(top)})`));
    await js(page, `cloneOpen(rootPath,{text:'octo-org/notes'})`);
    const wz = page.locator(WZ_);
    await expect(wz.locator('[data-act=next]')).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(wz.locator('.checks')).toBeVisible();
    await wz.locator('.drow [data-act=pick]').click();
    await expect(wz.locator('[data-act=dir]').first()).toBeVisible();
    // a folder of the list that is no git project (the root when every folder is one)
    const to = await js<string>(page, `[...document.querySelectorAll('#clone-wz [data-act=dir]')].map(b=>b.dataset.dir).find(d=>!isRoot(d)&&![...REPOS.values()].some(r=>within(d,r.top)))||rootPath`);
    await wz.locator(`[data-act=dir][data-dir="${to}"]`).click();
    await expect(wz.locator('.dest .path')).toHaveText(await js<string>(page, `cloneWhere(${JSON.stringify(to)},'notes')`));
    // a name of its own changes the path; a bad one turns Clone off
    await wz.locator('[data-in=name]').fill('my notes');
    await expect(wz.locator('.dest .path')).toHaveText(await js<string>(page, `cloneWhere(${JSON.stringify(to)},'my notes')`));
    await wz.locator('[data-in=name]').fill('a:b');
    await expect(wz.locator('.checks')).toContainText('That is not a name a folder can have');
    await expect(wz.locator('[data-act=clone]')).toBeDisabled();
    // Back keeps what was typed
    await wz.locator('[data-act=back]').click();
    await expect(wz.locator('[data-in=repo]')).toHaveValue('octo-org/notes');
    await page.keyboard.press('Escape');
    await expect(wz).toHaveCount(0);
  });

  test('do it in background: a button in the bar, a status card, the done step when it ends', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=150');
    await js(page, `cloneBegin(rootPath,'blakazulu/mytool',{show:true})`);
    const wz = page.locator(WZ_);
    await expect(wz.locator('.wh h3')).toHaveText('Cloning blakazulu/mytool');
    await wz.locator('[data-act=bg]').click();
    await expect(wz).toHaveCount(0);
    const btn = page.locator('#clone-btn');
    await expect(btn).toBeVisible();
    await expect(btn).toContainText('Cloning mytool');
    await expect(page.locator('#strip')).toBeVisible();
    await btn.click();
    await expect(page.locator('#clone-card [data-act]')).toHaveText(['Cancel', 'Open the dialog']);
    await expect.poll(() => state(page), { timeout: 15_000 }).toBe('done');
    await expect(btn).toContainText('Cloned mytool');
    // the open card turns into the finished clone's choice; its What next... opens the Done step
    await expect(page.locator('#clone-card [data-act]')).toHaveText(['What next...', 'Do nothing']);
    await page.locator('#clone-card [data-act=open]').click();
    await expect(wz.locator('.ready h4')).toHaveText('mytool is ready');
    await expect(page.locator('#clone-card')).toBeHidden();
    await expect(btn).toBeHidden();
    const before = await js<number>(page, 'tiles.length');
    await wz.locator('[data-act=term]').click();
    await expect.poll(() => js<number>(page, 'tiles.length')).toBe(before + 1);
    await expect(wz).toHaveCount(0);
    expect(await js(page, 'CLONES.size')).toBe(0);
  });

  test('Esc while it clones keeps it running in the background; Cancel removes it and its folder', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=400');
    await js(page, `cloneBegin(rootPath,'blakazulu/gone',{show:true})`);
    const wz = page.locator(WZ_);
    await expect(wz.locator('.wh h3')).toHaveText('Cloning blakazulu/gone');
    await page.keyboard.press('Escape');
    await expect(wz).toHaveCount(0);
    expect(await state(page)).toBe('running');
    await expect(page.locator('#clone-btn')).toContainText('Cloning gone');
    await page.locator('#clone-btn').click();
    await page.locator('#clone-card [data-act=open]').click();
    await expect(wz.locator('.wh h3')).toHaveText('Cloning blakazulu/gone');
    await wz.locator('[data-act=cancel]').click();
    await expect.poll(() => js<number>(page, 'CLONES.size')).toBe(0);
    await expect(wz).toHaveCount(0);
    expect(await js<number>(page, `Object.keys(FILES).filter(k=>k.includes('/gone/')).length`)).toBe(0);
  });

  test('a folder that is there already is refused before cloning, with a free name offered', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=40');
    await js(page, `cloneBegin(rootPath,'blakazulu/twice',{show:true})`);
    const wz = page.locator(WZ_);
    await expect.poll(() => step(page), { timeout: 15_000 }).toBe('done');
    await page.keyboard.press('Escape');
    await expect(wz).toHaveCount(0);
    expect(await js(page, 'CLONES.size')).toBe(0);
    await js(page, `cloneOpen(rootPath,{text:'blakazulu/twice'})`);
    await expect(wz.locator('[data-act=next]')).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(wz.locator('[data-lbl]')).toHaveText('It would create');
    await expect(wz.locator('.call.e')).toContainText('already exists. It is a clone of the same repo');
    await expect(wz.locator('.stp li.cur')).toHaveCount(1);
    await expect(wz.locator('[data-act=clone]')).toBeDisabled();
    await wz.locator('[data-act=rename]').click();
    await expect(wz.locator('.dest .path')).toHaveText(await js<string>(page, `cloneWhere(rootPath,'twice-2')`));
    await expect(wz.locator('[data-act=clone]')).toBeEnabled();
    await page.keyboard.press('Escape');
    // a clone started some other way into a folder that is there fails at once and says why
    await js(page, `cloneBegin(rootPath,'blakazulu/twice')`);
    await expect.poll(() => state(page)).toBe('error');
    await expect(page.locator('#clone-btn')).toContainText('Clone failed');
    await page.locator('#clone-btn').click();
    await expect(wz.locator('.call.e')).toContainText('twice already exists');
    await wz.locator('.ft [data-act=close]').click();
    expect(await js(page, 'CLONES.size')).toBe(0);
  });

  test('two clones at once keep separate bars and the button counts them', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=300');
    await js(page, `cloneBegin(rootPath,'a/one')`);
    await js(page, `cloneBegin(rootPath,'b/two')`);
    await expect(page.locator('#clone-btn')).toContainText('Cloning 2 repos');
    await page.locator('#clone-btn').click();
    await expect(page.locator('#clone-card .it')).toHaveCount(2);
    await js(page, 'cloneApi.cancel([...CLONES.keys()][0])');
    await expect.poll(() => js<number>(page, 'CLONES.size')).toBe(1);
    await expect(page.locator('#clone-card .it')).toHaveCount(1);
    await js(page, 'for(const c of [...CLONES.values()])cloneApi.cancel(c.id)');
    await expect.poll(() => js<number>(page, 'CLONES.size')).toBe(0);
    await expect(page.locator('#clone-btn')).toBeHidden();
  });

  test('a repo pasted outside a terminal opens the wizard with it; Enter, Enter clones', async ({ preview }) => {
    const { page } = preview;
    await js(page, 'CLONE_DEMO_MS=40');
    await js(page, 'selectRow(null);lastCloneDest=rootPath');
    await paste(page, 'https://github.com/blakazulu/pasted');
    const wz = page.locator(WZ_);
    await expect(wz.locator('[data-in=repo]')).toHaveValue('https://github.com/blakazulu/pasted');
    await expect(wz.locator('[data-info=repo] .hint')).toContainText('Read as blakazulu/pasted.');
    await page.keyboard.press('Enter');
    await expect(wz.locator('.checks')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect.poll(() => step(page), { timeout: 15_000 }).toBe('done');
    await wz.locator('.ft [data-act=close]').click();
    // plain text that is no repo does nothing
    await paste(page, 'hello world');
    await page.waitForTimeout(150);
    await expect(wz).toHaveCount(0);
  });

  test('gh not signed in: the wizard says so, and Not now hides it', async ({ preview }) => {
    const { page } = preview;
    await js(page, `CLONE_GH={state:'signed_out',data:null};CLONE_GH_AT=performance.now();cloneOpen(rootPath)`);
    const wz = page.locator(WZ_);
    await expect(wz.locator('.call.w')).toContainText('gh is not signed in.');
    await expect(wz.locator('.call.w .btn')).toHaveText(['Sign in (opens a terminal with gh auth login)', 'Not now']);
    await wz.locator('[data-act=later]').click();
    await expect(wz.locator('.call.w')).toHaveCount(0);
    await wz.locator('.wh [data-act=x]').click();
    await expect(wz).toHaveCount(0);
    await js(page, 'CLONE_GH=null');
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
    fs.mkdirSync(path.join(root, 'picked'));
    ({ app, stop } = await launchApp(root, { HELM_E2E_CLONE_BASE: base, HELM_E2E_PICK_FOLDER: path.join(root, 'picked') }));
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

  test('the wizard clones into the folder; a second time it says the same repo is there', async () => {
    const { page } = app;
    const dest = path.join(root, 'proj');
    await js(page, `cloneOpen(${JSON.stringify(dest)})`);
    const wz = page.locator(WZ_);
    // gh's repo list (here the base folder's repos) as suggestions; a click fills the field
    await expect(wz.locator('.repos .repo')).toHaveText([/blakazulu\/showcase/]);
    await wz.locator('.repos .repo').click();
    await expect(wz.locator('[data-in=repo]')).toHaveValue('blakazulu/showcase');
    await expect(wz.locator('.rcard')).toContainText('blakazulu/showcase');
    await page.keyboard.press('Enter');
    await expect(wz.locator('.dest .path')).toHaveText(path.join(dest, 'showcase'));
    await expect(wz.locator('.checks')).toContainText('proj is not inside a git project');
    await page.keyboard.press('Enter');
    await expect.poll(() => step(page), { timeout: 60_000 }).toBe('done');
    // (git's core.autocrlf, true in Git for Windows' own config, checks it out with CRLF)
    expect(fs.readFileSync(path.join(dest, 'showcase', 'README.md'), 'utf8').replace(/\r\n/g, '\n')).toBe('# showcase\n');
    await expect(wz.locator('.ready h4')).toHaveText('showcase is ready');
    await expect(wz.locator('.ready p')).toContainText('1 file');
    await expect(wz.locator('.where .path')).toHaveText(path.join(dest, 'showcase'));
    await expect(wz.locator('.ft .hint')).toHaveText('The new folder is selected in the sidebar.');
    await wz.locator('.ft [data-act=close]').click();
    await js(page, `cloneOpen(${JSON.stringify(dest)},{text:'gh repo clone blakazulu/showcase'})`);
    await expect(wz.locator('[data-act=next]')).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(wz.locator('.call.e')).toContainText(path.join(dest, 'showcase') + ' already exists. It is a clone of the same repo');
    await expect(wz.locator('[data-act=rename]')).toHaveText('Name it showcase-2');
    await expect(wz.locator('[data-act=clone]')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(wz).toHaveCount(0);
    expect(fs.existsSync(path.join(dest, 'showcase', 'README.md')), 'an existing folder is never touched').toBe(true);
  });

  test('inside a git project it warns; Change folder... takes the folder picker', async () => {
    const { page } = app;
    await js(page, `cloneOpen(${JSON.stringify(path.join(root, 'alpha'))},{text:'blakazulu/showcase'})`);
    const wz = page.locator(WZ_);
    await expect(wz.locator('[data-act=next]')).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(wz.locator('.call.w')).toContainText('This is inside the git project alpha.');
    await expect(wz.locator('[data-act=up]')).toHaveText('Use ' + path.join(root, 'showcase'));
    await wz.locator('.call.w [data-act=pick]').click();
    await expect(wz.locator('.dest .path')).toHaveText(path.join(root, 'picked', 'showcase'));
    await expect(wz.locator('.checks')).toContainText('picked is not inside a git project');
    await page.keyboard.press('Escape');
    await expect(wz).toHaveCount(0);
  });

  test('a repo GitHub does not know is caught before cloning; a failed clone says why and leaves no folder', async () => {
    const { page } = app;
    const dest = path.join(root, 'proj');
    await js(page, `cloneOpen(${JSON.stringify(dest)},{text:'blakazulu/missing'})`);
    const wz = page.locator(WZ_);
    await expect(wz.locator('.call.e')).toContainText('Not found on GitHub.', { timeout: 15_000 });
    await expect(wz.locator('[data-f=repo]')).toHaveClass(/\bbad\b/);
    await expect(wz.locator('[data-act=next]')).toBeDisabled();
    await page.keyboard.press('Escape');
    // started another way, git's own failure ends in the error step
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/missing')`);
    await expect.poll(() => state(page), { timeout: 60_000 }).toBe('error');
    await page.locator('#clone-btn').click();
    await expect(wz.locator('.call.e')).toContainText(/Could not clone blakazulu\/missing\..*(Clone failed|not found)/i);
    expect(fs.existsSync(path.join(dest, 'missing'))).toBe(false);
    await wz.locator('.ft [data-act=close]').click();
    expect(await js(page, 'CLONES.size')).toBe(0);
  });

  test('Open terminal opens a terminal in the new folder; Ctrl+Shift+I opens the wizard for the highlighted folder', async () => {
    const { page } = app;
    const dest = path.join(root, 'proj2');
    fs.mkdirSync(dest);
    await js(page, `cloneBegin(${JSON.stringify(dest)},'blakazulu/showcase',{show:true})`);
    const wz = page.locator(WZ_);
    await expect.poll(() => step(page), { timeout: 60_000 }).toBe('done');
    const before = await js<number>(page, 'tiles.length');
    await wz.locator('[data-act=term]').click();
    await expect.poll(() => js<number>(page, 'tiles.length')).toBe(before + 1);
    expect(await js(page, `tiles[tiles.length-1].cwd`)).toBe(path.join(dest, 'showcase'));
    // the Fleet Deck: proj2 holds a project now, so it is a group of cards (Q1) with the clone's card in it; the card has
    // the new terminal, so it stands under Open and proj2 shows no empty header (2026-12-14). That card, highlighted,
    // stands for the folder it sits in (side.clone), so the wizard opens for proj2
    await sideCards(page);
    await expect.poll(() => js<boolean>(page, "deckProjects().groups.some(g=>g.name==='proj2'&&g.items.some(x=>x.name==='showcase'))"), { timeout: 15_000 }).toBe(true);
    await expect(page.locator('#deck-list > li.deck-grp').first()).toHaveText(/^Open · /);
    await expect(page.locator('#deck-list > li.deck-grp', { hasText: 'proj2' })).toHaveCount(0);
    const card = path.join(dest, 'showcase');
    const r = page.locator(sideRow(card));
    await expect(r).toBeVisible();
    await js(page, `selectRow(${JSON.stringify(card)})`);
    await r.focus();
    // the key is WebView2's DevTools key too: Helm's handler takes it (its default prevented), so nothing but the wizard opens
    await js(page, `(()=>{globalThis.__ciKey=null;const f=e=>{if(e.ctrlKey&&e.shiftKey&&e.code==='KeyI'){globalThis.__ciKey=e.defaultPrevented;removeEventListener('keydown',f);}};addEventListener('keydown',f);return true})()`);
    await page.keyboard.press('Control+Shift+KeyI');
    expect(await js(page, 'globalThis.__ciKey')).toBe(true);
    await expect(wz.locator('[data-in=repo]')).toBeFocused();
    await expect(wz.locator('.ft .hint .mono')).toHaveText(dest);
    await page.keyboard.press('Escape');
    await expect(wz).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });
});
