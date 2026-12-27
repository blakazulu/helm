import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The Fleet Deck's order, folds and Open section (the user, 2026-12-14):
 * - below the Open section the cards are in the old tree's order (folders by name): a group folder (a folder that is no
 *   project and holds projects) sits among the root's own projects by its name, not after them; loose files stay last.
 *   A folder inside a group that is no project and holds none is a card of that group, as the root's own folders are.
 * - a group header folds and unfolds its cards (a click, Enter or Space, Left and Right on a focused header), remembered
 *   per group in canvas-terminal-deck-folds; the 300 ms step guard and the second click of a double-click do nothing.
 * - projects with a window open (terminal, Claude, file window) move up under "Open" (by name), never listed twice; the
 *   last window closed puts the card back in its place; a group whose cards are all open shows no header.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const card = (page: Page, name: string) => page.locator(`#deck-list .pcard[data-name="${name}"]`);
const header = (page: Page, name: string) => page.locator('#deck-list>li.deck-grp.fold', { hasText: name });

/** What the deck shows, in order, up to the Files section: '#Header · n' for headers, a card's name for a card. */
const shown = (page: Page) =>
  js<string[]>(
    page,
    `(()=>{const out=[];for(const li of document.querySelectorAll('#deck-list>li')){if(getComputedStyle(li).display==='none')continue;
      if(li.classList.contains('deck-grp')){if(li.textContent.startsWith('Files'))break;out.push('#'+li.textContent);}else out.push(li.querySelector('.row').dataset.name);}return out;})()`,
  );

async function deckReady(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await js(page, 'closeMenu(true),closePrefs?.(true),SET.deck=true,applySettings()');
  await expect.poll(() => js<boolean>(page, 'DECK.on&&!!document.querySelector("#side-full.deck #deck-list .pcard")'), { timeout: 20_000 }).toBe(true);
  await js(page, 'SIDE.collapsed&&setCollapsed(false),SIDE.hidden&&setHidden(false),selectRow(null)');
  // no window in a card's project, so every card starts in its place
  await js(page, 'for(const t of tiles.filter(t=>(t.cwd||t.path)&&deckTopOf(t.cwd||t.path)))closeTile(t)');
  await expect.poll(() => js<number>(page, 'tiles.filter(t=>(t.cwd||t.path)&&deckTopOf(t.cwd||t.path)).length')).toBe(0);
}

type World = {
  /** a project of the root itself (no group) */
  proj: string;
  /** the group folder and its cards in name order (the folder that is no project last but one: qwen) */
  group: string;
  inGroup: string[];
  /** the order with nothing open */
  order: string[];
  /** a file in a git project of the group */
  file: string;
};

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
function gitRepo(dir: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true, env: GIT_ENV });
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.name', 'Nova E2E');
  git('config', 'user.email', 'e2e@nova.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('add', '-A');
  git('commit', '--quiet', '--no-verify', '-m', 'first commit');
}

/** The app's sandbox: alpha, beta, a group "kit" (git project "repo", plain folder "qwen"), notes. */
async function appWorld(page: Page, sandbox: string): Promise<World> {
  const w = (rel: string, text: string) => {
    const p = path.join(sandbox, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!fs.existsSync(p)) fs.writeFileSync(p, text);
  };
  if (!fs.existsSync(path.join(sandbox, 'kit', 'repo', '.git'))) {
    w('kit/repo/readme.md', '# repo\n');
    w('kit/repo/src/main.js', "console.log('repo');\n");
    gitRepo(path.join(sandbox, 'kit', 'repo'));
  }
  w('kit/qwen/src/notes.txt', 'qwen\n');
  await deckReady(page);
  await js(page, 'deckLoad()');
  await expect(card(page, 'repo')).toBeAttached({ timeout: 15_000 });
  return {
    proj: 'notes',
    group: 'kit',
    inGroup: ['qwen', 'repo'],
    order: ['alpha', 'beta', '#kit · 2', 'qwen', 'repo', 'notes'],
    file: await js<string>(page, "rootPath+FS.sep+'kit'+FS.sep+'repo'+FS.sep+'readme.md'"),
  };
}

/** The demo: nebula-app, orbit-api, pixel-notes, scripts, Work (atlas-web, ledger-cli and a plain folder qwen), zeta. */
async function demoWorld(page: Page): Promise<World> {
  await deckReady(page);
  await js(page, "FILES['Work/qwen/src/notes.md']='# qwen';FILES['zeta/a.md']='a';deckLoad()");
  await expect(card(page, 'zeta')).toBeAttached({ timeout: 15_000 });
  return {
    proj: 'scripts',
    group: 'Work',
    inGroup: ['atlas-web', 'ledger-cli', 'qwen'],
    order: ['nebula-app', 'orbit-api', 'pixel-notes', 'scripts', '#Work · 3', 'atlas-web', 'ledger-cli', 'qwen', 'zeta'],
    file: '~/Code/Work/atlas-web/README.md',
  };
}

const topOf = (page: Page, name: string) => js<string>(page, `deckProjects().groups.flatMap(g=>g.items).find(x=>x.name===${JSON.stringify(name)}).top`);
const termAt = async (page: Page, dir: string) =>
  js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(dir)},x:40+tiles.length*28,y:56+tiles.length*28,type:REAL?null:'ls'});return tiles.indexOf(t);})()`);
const unguarded = (page: Page) => expect.poll(() => js<boolean>(page, '!deckGuarded()')).toBe(true);

type Body = (page: Page, w: World) => Promise<void>;
const bodies: [string, Body][] = [
  [
    'the cards are in the old tree\'s order: the group sits among the root\'s projects by its name; its plain folder is a card',
    async (page, w) => {
      await expect.poll(() => shown(page)).toEqual(w.order);
      // the Files section, when there is one, comes after every card and group
      const filesLast = await js<boolean>(
        page,
        "(()=>{const lis=[...document.querySelectorAll('#deck-list>li')],f=lis.findIndex(li=>li.classList.contains('deck-grp')&&li.textContent.startsWith('Files'));return f<0||lis.slice(f+1).every(li=>li.querySelector('.row.file'));})()",
      );
      expect(filesLast).toBe(true);
      expect(await js<boolean>(page, `(()=>{const it=deckProjects().groups.find(g=>g.name===${JSON.stringify(w.group)}).items.find(x=>x.name==='qwen');return !!it&&!it.git;})()`)).toBe(true);
    },
  ],
  [
    'a group header folds and unfolds its cards by click and keys; remembered per group; the step guard and a double-click\'s second click do nothing',
    async (page, w) => {
      const h = header(page, w.group);
      await expect(h).toHaveAttribute('aria-expanded', 'true');
      await expect(h).toContainText(`${w.group} · ${w.inGroup.length}`);
      await unguarded(page);
      await h.click();
      await expect(h).toHaveAttribute('aria-expanded', 'false');
      for (const n of w.inGroup) await expect(card(page, n)).toBeHidden();
      await expect(h).toContainText(`${w.group} · ${w.inGroup.length}`);
      expect(await js<string[]>(page, 'visRows().map(r=>r.dataset.name)')).not.toContain('qwen');
      expect(await js<string[]>(page, "store.get('canvas-terminal-deck-folds')")).toEqual([await js<string>(page, `FS.norm(${JSON.stringify(await js<string>(page, `deckProjects().groups.find(g=>g.name===${JSON.stringify(w.group)}).path`))})`)]);
      // kept across a fresh start of the deck (the remembered set read again)
      await js(page, 'DECK.folds=null;deckRootSet()');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'false', { timeout: 15_000 });
      await expect(card(page, w.inGroup[0])).toBeHidden();
      // keys on the focused header: Right unfolds, Left folds, Enter and Space toggle
      await header(page, w.group).focus();
      await page.keyboard.press('ArrowRight');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'true');
      await expect(card(page, w.inGroup[0])).toBeVisible();
      await page.keyboard.press('ArrowRight');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('ArrowLeft');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Enter');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press(' ');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Enter');
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'true');
      // within 300 ms of a step a click does nothing
      // (the step and the click in one go: on a busy PC a click from here can come after the 300 ms)
      await header(page, w.group).evaluate((h) => {
        (globalThis as any).eval('DECK.guard=Date.now()');
        (h as HTMLElement).click();
      });
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'true');
      // a double-click folds once
      await unguarded(page);
      await header(page, w.group).dblclick();
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'false');
      await unguarded(page);
      await header(page, w.group).click();
      await expect(header(page, w.group)).toHaveAttribute('aria-expanded', 'true');
      expect(await js<string[]>(page, "store.get('canvas-terminal-deck-folds')")).toEqual([]);
    },
  ],
  [
    'projects with a window open move up under Open by name, once; the last window closed puts them back; an all-open group shows no header',
    async (page, w) => {
      await expect.poll(() => shown(page)).toEqual(w.order);
      const pTop = await topOf(page, w.proj);
      const qTop = await topOf(page, 'qwen');
      const sep = await js<string>(page, 'FS.sep');
      await termAt(page, pTop);
      await termAt(page, qTop + sep + 'src');
      const closeAt = (dir: string) => js(page, `closeTile(tiles.find(t=>t.cwd===${JSON.stringify(dir)}))`);
      const without = (names: string[]) => w.order.filter((x) => !names.includes(x));
      const grpHdr = (n: number) => `#${w.group} · ${n}`;
      const left = (names: string[]) => w.inGroup.filter((g) => !names.includes(g)).length;
      const rest = (names: string[]) =>
        without(names)
          .filter((x) => !x.startsWith(`#${w.group}`) || left(names) > 0)
          .map((x) => (x.startsWith(`#${w.group}`) ? grpHdr(left(names)) : x));
      const open2 = ['qwen', w.proj].sort((a, b) => a.localeCompare(b));
      await expect.poll(() => shown(page)).toEqual(['#Open · 2', ...open2, ...rest([w.proj, 'qwen'])]);
      for (const n of open2) expect(await page.locator(`#deck-list .pcard[data-name="${n}"]`).count()).toBe(1);
      // a file window counts as open too
      await js(page, `openFileTile(${JSON.stringify(w.file)})`);
      const fileProj = w.inGroup.find((n) => n !== 'qwen')!;
      const open3 = [...open2, fileProj].sort((a, b) => a.localeCompare(b));
      await expect.poll(() => shown(page)).toEqual(['#Open · 3', ...open3, ...rest([w.proj, 'qwen', fileProj])]);
      // every card of the group open: no empty header
      const others = w.inGroup.filter((n) => n !== 'qwen' && n !== fileProj);
      for (const n of others) await termAt(page, await topOf(page, n));
      const allOpen = [w.proj, ...w.inGroup].sort((a, b) => a.localeCompare(b));
      await expect.poll(() => shown(page)).toEqual([`#Open · ${allOpen.length}`, ...allOpen, ...without([w.proj, ...w.inGroup, `#${w.group} · ${w.inGroup.length}`])]);
      expect(await header(page, w.group).count()).toBe(0);
      // the last window of qwen closed: it goes back into its group
      await closeAt(qTop + sep + 'src');
      const stillOpen = allOpen.filter((n) => n !== 'qwen');
      await expect.poll(() => shown(page)).toEqual([`#Open · ${stillOpen.length}`, ...stillOpen, ...rest(stillOpen)]);
      expect(rest(stillOpen)).toContain(grpHdr(1));
      // the root project's last window closed: back in its place too
      await closeAt(pTop);
      const open4 = stillOpen.filter((n) => n !== w.proj);
      await expect.poll(() => shown(page)).toEqual([`#Open · ${open4.length}`, ...open4, ...rest(open4)]);
      // everything closed: the order with nothing open
      await js(page, 'for(const t of tiles.filter(t=>(t.cwd||t.path)&&deckTopOf(t.cwd||t.path)))closeTile(t)');
      await expect.poll(() => shown(page)).toEqual(w.order);
    },
  ],
];

test.describe('Fleet Deck order, folds and Open (app)', { tag: ['@app', '@sidebar', '@rail'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, await appWorld(app.page, sandbox)));
});

test.describe('Fleet Deck order, folds and Open (demo)', { tag: ['@demo', '@sidebar', '@rail'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, await demoWorld(preview.page)));
});
