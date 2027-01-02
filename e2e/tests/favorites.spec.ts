import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Favorite projects (the user, 2027-01-02):
 * - a star among a card's hover buttons, or its right-click menu, adds and removes one; kept in canvas-terminal-deck-favs;
 * - the deck's order is Open, Favorites, then the rest ("Other projects" heads the root's cards right after them); a card
 *   is never listed twice, and a favorite with a window is under Open;
 * - the rail always shows the favorites, under the open projects; a git project inside another card's folder shows there
 *   only while it has a window, under that card's name.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const card = (page: Page, name: string) => page.locator(`#deck-list .pcard[data-name="${name}"]`);
const unguarded = (page: Page) => expect.poll(() => js<boolean>(page, '!deckGuarded()')).toBe(true);
/** What the deck shows, in order, up to the Files section: '#Header' for headers, a card's name for a card. */
const shown = (page: Page) =>
  js<string[]>(
    page,
    `(()=>{const out=[];for(const li of document.querySelectorAll('#deck-list>li')){if(getComputedStyle(li).display==='none')continue;
      if(li.classList.contains('deck-grp')){if(li.textContent.startsWith('Files'))break;out.push('#'+li.textContent);}else out.push(li.querySelector('.row').dataset.name);}return out;})()`,
  );
const rail = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('#rail-chips .chip .rn')].map(x=>x.textContent)");
const line = (page: Page, name: string) => page.locator('#rail-chips .chip', { has: page.locator('.rn', { hasText: new RegExp(`^${name}$`) }) }).locator('.rt');
const closeAll = async (page: Page) => {
  await js(page, 'for(const t of tiles.filter(t=>(t.cwd||t.path)&&deckTopOf(t.cwd||t.path)))closeTile(t)');
  await expect.poll(() => js<number>(page, 'tiles.filter(t=>(t.cwd||t.path)&&deckTopOf(t.cwd||t.path)).length')).toBe(0);
};
async function star(page: Page, name: string) {
  await unguarded(page);
  await card(page, name).hover();
  await card(page, name).locator('.qa-btn.fav').click();
}
async function deckReady(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await js(page, 'closeMenu(true),closePrefs?.(true),SET.deck=true,applySettings()');
  await expect.poll(() => js<boolean>(page, 'DECK.on&&!!document.querySelector("#side-full.deck #deck-list .pcard")'), { timeout: 20_000 }).toBe(true);
  await js(page, "SIDE.collapsed&&setCollapsed(false),SIDE.hidden&&setHidden(false),selectRow(null),store.set('canvas-terminal-deck-favs',[]),DECK.favs=null,renderRail()");
  await closeAll(page);
}

/** root: a plain folder of the root; inGroup: a git project of the group; the order with nothing open, and with both as
 *  favorites; nested: the folder of the git project inside the group's plain folder qwen. */
type World = { root: string; inGroup: string; order: string[]; withFavs: string[]; nested: string };

async function appWorld(page: Page, sandbox: string): Promise<World> {
  for (const rel of ['kit/repo', 'kit/qwen/runtime']) {
    const dir = path.join(sandbox, rel);
    if (fs.existsSync(path.join(dir, '.git'))) continue;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'readme.md'), '# one\n');
    const env = { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true, env });
    git('init', '--quiet', '--initial-branch=main');
    git('add', '-A');
    git('-c', 'user.name=Nova E2E', '-c', 'user.email=e2e@nova.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '-m', 'first');
  }
  // the inner project has a change, which used to put it on the rail
  fs.writeFileSync(path.join(sandbox, 'kit', 'qwen', 'runtime', 'readme.md'), '# two\n');
  await deckReady(page);
  await js(page, 'deckLoad()');
  await expect(card(page, 'qwen')).toBeAttached({ timeout: 15_000 });
  const nested = path.join(sandbox, 'kit', 'qwen', 'runtime');
  await expect.poll(() => js<boolean>(page, `REPOS.has(FS.norm(${JSON.stringify(nested)}))`), { timeout: 15_000 }).toBe(true);
  await js(page, `refreshRepo(REPOS.get(FS.norm(${JSON.stringify(nested)})))`);
  await expect.poll(() => js<number>(page, `REPOS.get(FS.norm(${JSON.stringify(nested)})).chg.size`)).toBe(1);
  return {
    root: 'notes',
    inGroup: 'repo',
    order: ['alpha', 'beta', '#kit · 2', 'qwen', 'repo', 'notes'],
    withFavs: ['#Favorites · 2', 'notes', 'repo', '#Other projects', 'alpha', 'beta', '#kit · 1', 'qwen'],
    nested,
  };
}

async function demoWorld(page: Page): Promise<World> {
  await deckReady(page);
  const nested = '~/Code/Work/qwen/runtime';
  await js(page, `FILES['Work/qwen/runtime/a.md']='# a',addRepo(${JSON.stringify(nested)},'main').ahead=1,deckLoad()`);
  await expect(card(page, 'qwen')).toBeAttached({ timeout: 15_000 });
  return {
    root: 'scripts',
    inGroup: 'atlas-web',
    order: ['nebula-app', 'orbit-api', 'pixel-notes', 'scripts', '#Work · 3', 'atlas-web', 'ledger-cli', 'qwen'],
    withFavs: ['#Favorites · 2', 'atlas-web', 'scripts', '#Other projects', 'nebula-app', 'orbit-api', 'pixel-notes', '#Work · 2', 'ledger-cli', 'qwen'],
    nested,
  };
}

const termAt = (page: Page, dir: string) => js(page, `(createTerm({cwd:${JSON.stringify(dir)},x:60,y:60,type:REAL?null:'ls'}),1)`);
const topOf = (page: Page, name: string) => js<string>(page, `deckProjects().groups.flatMap(g=>g.items).find(x=>x.name===${JSON.stringify(name)}).top`);

type Body = (page: Page, w: World) => Promise<void>;
const bodies: [string, Body][] = [
  [
    'the star and the right-click menu add and remove a favorite; Open, Favorites, then the rest; remembered',
    async (page, w) => {
      await expect.poll(() => shown(page)).toEqual(w.order);
      // the star shows only under the pointer
      await page.mouse.move(900, 500);
      await expect(card(page, w.root).locator('.qa-btn.fav')).toBeHidden();
      await star(page, w.root);
      await expect.poll(() => shown(page)).toContain('#Favorites · 1');
      // a second click right after it does nothing to the card that took its place
      await js(page, `DECK.guard=Date.now(),document.querySelector('#deck-list .pcard[data-name="${w.inGroup}"] .qa-btn.fav').click()`);
      expect(await js<number>(page, 'deckFavs().size')).toBe(1);
      await card(page, w.inGroup).click({ button: 'right' });
      await page.locator('.menu .mi', { hasText: 'Add to favorites' }).click();
      await expect.poll(() => shown(page)).toEqual(w.withFavs);
      // read again from the store
      await js(page, 'DECK.favs=null,deckRootSet()');
      await expect.poll(() => shown(page), { timeout: 15_000 }).toEqual(w.withFavs);
      // a window: under Open, once, and back when it closes
      await termAt(page, await topOf(page, w.root));
      await expect.poll(async () => (await shown(page)).slice(0, 4)).toEqual(['#Open · 1', w.root, '#Favorites · 1', w.inGroup]);
      await expect(card(page, w.root)).toHaveCount(1);
      await closeAll(page);
      await expect.poll(() => shown(page)).toEqual(w.withFavs);
      // removed: both ways
      await star(page, w.root);
      await unguarded(page);
      await card(page, w.inGroup).click({ button: 'right' });
      await page.locator('.menu .mi', { hasText: 'Remove from favorites' }).click();
      await expect.poll(() => shown(page)).toEqual(w.order);
      expect(await js<string[]>(page, "store.get('canvas-terminal-deck-favs')")).toEqual([]);
    },
  ],
  [
    'a favorite follows a rename of its folder or of one above it',
    async (page) => {
      const r = await js<string[]>(
        page,
        "(()=>{const s=FS.sep,a=rootPath+s+'grp'+s+'one';DECK.favs=new Set([FS.norm(a)]);deckFavMoved(rootPath+s+'grp',rootPath+s+'grp2');const out=[...DECK.favs,FS.norm(rootPath+s+'grp2'+s+'one')];DECK.favs=new Set();deckFavSave();return out;})()",
      );
      expect(r).toHaveLength(2);
      expect(r[0]).toBe(r[1]);
    },
  ],
  [
    'the rail: favorites always, under the open ones; a project inside another card only with a window, by that card\'s name',
    async (page, w) => {
      await star(page, w.root);
      await expect.poll(() => rail(page)).toContain(w.root);
      await expect(line(page, w.root)).toHaveText('Folder');
      const names = await rail(page);
      // first, as nothing is open; the inner project's change does not list it
      expect(names[0]).toBe(w.root);
      expect(names).not.toContain('runtime');
      expect(names).not.toContain('qwen');
      await termAt(page, w.nested);
      await expect.poll(async () => (await rail(page)).slice(0, 2)).toEqual(['qwen', w.root]);
      await expect(line(page, 'qwen')).toHaveText('1 open');
      expect(await rail(page)).not.toContain('runtime');
      await closeAll(page);
      await expect.poll(() => rail(page)).not.toContain('qwen');
      await star(page, w.root);
      await expect.poll(() => rail(page)).not.toContain(w.root);
    },
  ],
];

test.describe('Favorite projects (app)', { tag: ['@app', '@sidebar', '@rail'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, await appWorld(app.page, sandbox)));
});

test.describe('Favorite projects (demo)', { tag: ['@demo', '@sidebar', '@rail'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, await demoWorld(preview.page)));
});
