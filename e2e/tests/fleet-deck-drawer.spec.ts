import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The Fleet Deck's drawer (spec part 1.4 and 1.5; its folders open in place since round 84): a card slides into its
 * project, with "← Fleet", the project's name, the changed files strip and its folders as a tree. Folders open and close
 * under their row, several at once, and are open again next time (also after a restart); the rows of open folders stay at
 * the top while their files scroll. Back (the button, Backspace, Alt+Left, the mouse's back button) goes to the cards,
 * Forward into the project last left, and the page never navigates; a fast double-click opens a folder once; a drag
 * resting on a folder opens it.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const card = (page: Page, name: string) => page.locator(`#deck-list .pcard[data-name="${name}"]`);
const drawerRow = (page: Page, name: string) => page.locator('#view-drawer #tree .row', { has: page.locator(`.nm:text-is("${name}")`) });

async function deckReady(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await js(page, 'closeMenu(true),closePeek?.(true),SET.deck=true,applySettings()');
  await expect.poll(() => js<boolean>(page, 'DECK.on&&!!document.querySelector("#deck-list .pcard")'), { timeout: 20_000 }).toBe(true);
  await js(page, 'SIDE.collapsed&&setCollapsed(false),SIDE.hidden&&setHidden(false),selectRow(null)');
  /* back to the cards */
  for (let i = 0; i < 8 && (await js<boolean>(page, 'deckBack()')); i++);
  await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
  // open folders are remembered: every test starts with them closed
  await js(page, 'DECK.open.clear()');
  await unguarded(page);
}
/** the folders open in the drawer, relative to the project, with / */
const openDirs = (page: Page) => js<string[]>(page, "[...document.querySelectorAll('#tree .row.dir.open')].filter(r=>!r.closest('ul[hidden]')).map(r=>deckRel(DECK.top,r.dataset.path).replace(/\\\\/g,'/'))");
const W = (page: Page) => js<{ proj: string; sub: string; file: string; changes: number }>(page, "IN_TAURI?{proj:'alpha',sub:'src',file:'app.js',changes:2}:{proj:'nebula-app',sub:'src',file:'index.ts',changes:3}");
async function stepIn(page: Page, proj: string) {
  await card(page, proj).click();
  await expect.poll(() => js<string>(page, 'DECK.view')).toBe('drawer');
  await expect.poll(() => js<number>(page, 'document.querySelectorAll("#tree .row").length')).toBeGreaterThan(0);
  await unguarded(page);
}
/** Clicks within DECK_NAV_GUARD_MS (300 ms) of a step do nothing on purpose (a fast double-click); a test that steps and
 *  then clicks again waits that out, as a person's next click does. */
const unguarded = (page: Page) => expect.poll(() => js<boolean>(page, '!deckGuarded()')).toBe(true);
async function mouseButton(page: Page, button: 'back' | 'forward', x: number, y: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
  await cdp.detach();
}

type Body = (page: Page, errors: string[]) => Promise<void>;
const both: [string, Body][] = [
  [
    'a click on a card slides into its drawer: "← Fleet", the project name, the changed files strip, the rows of the root',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await expect(page.locator('#view-drawer .back-btn')).toHaveText('← Fleet');
      await expect(page.locator('#view-drawer .crumb-path')).toHaveText(w.proj);
      await expect(page.locator('#view-drawer .chg-strip')).toBeVisible();
      await expect(page.locator('#view-drawer .chg-strip .chg-file-chip')).toHaveCount(w.changes);
      for (const t of await page.locator('#view-drawer .chg-strip .chg-file-chip .st').allTextContents()) expect(t).toMatch(/^[MAD?]$/);
      // two boxes (the user, 2026-12-14): Changed files holds M, A and D, New files the untracked (?), each with its count
      for (const t of await page.locator('#view-drawer .chg-sec.chg .chg-file-chip .st').allTextContents()) expect(t).toMatch(/^[MAD]$/);
      for (const t of await page.locator('#view-drawer .chg-sec.new .chg-file-chip .st').allTextContents()) expect(t).toBe('?');
      for (const box of await page.locator('#view-drawer .chg-sec').all()) {
        const n = Number(await box.locator('.chg-strip-h span').nth(1).textContent());
        expect(await box.locator('.chg-file-chip:not(.chg-more)').count()).toBe(Math.min(n, 12));
      }
      expect(await page.locator('#view-drawer .chg-sec .chg-strip-h span:first-child').allTextContents()).toEqual(
        (await js<string[]>(page, `(()=>{const r=REPOS.get(FS.norm(DECK.top)),f=repoChanges(r);return [f.some(x=>x.st!=='U')&&'Changed files',f.some(x=>x.st==='U')&&'New files'].filter(Boolean)})()`)),
      );
      await expect(drawerRow(page, w.sub)).toBeVisible();
      expect(await js<string>(page, 'deckLevelPath()')).toBe(await js<string>(page, `rootPath+FS.sep+${JSON.stringify(w.proj)}`));
      expect(await js<boolean>(page, "document.querySelector('#view-deck').inert&&!document.querySelector('#view-drawer').inert")).toBe(true);
    },
  ],
  [
    'a click on a folder opens it in place, under its row; a second click closes it; the strip and "← Fleet" stay',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      const before = await page.locator('#tree>li>.row .nm').allTextContents();
      await drawerRow(page, w.sub).click();
      await expect(drawerRow(page, w.file)).toBeVisible();
      expect(await openDirs(page)).toEqual([w.sub]);
      await expect(drawerRow(page, w.sub)).toHaveAttribute('aria-expanded', 'true');
      // the project's own rows, its name, the button and the strip are as they were
      expect(await page.locator('#tree>li>.row .nm').allTextContents()).toEqual(before);
      await expect(page.locator('#view-drawer .crumb-path')).toHaveText(w.proj);
      await expect(page.locator('#view-drawer .back-btn')).toHaveText('← Fleet');
      await expect(page.locator('#view-drawer .chg-strip')).toBeVisible();
      await drawerRow(page, w.sub).click();
      await expect(drawerRow(page, w.file)).toBeHidden();
      expect(await openDirs(page)).toEqual([]);
      await page.locator('#view-drawer .back-btn').click();
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
      await expect(card(page, w.proj)).toBeVisible();
    },
  ],
  [
    'the rows of open folders stay at the top while their files scroll, and a row reached with the keys is not under them',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await expect(drawerRow(page, w.file)).toBeVisible();
      // the folder has slid open (its list is held to the sliding height until then)
      await expect.poll(() => js<boolean>(page, `!rowFor(DECK.top+FS.sep+${JSON.stringify(w.sub)}).parentElement.querySelector(':scope>ul')._fold`)).toBe(true);
      const r = await js<{ top: number; shift: number; under: number }>(
        page,
        `(()=>{const t=$('#tree'),row=rowFor(DECK.top+FS.sep+${JSON.stringify(w.sub)}),ul=row.parentElement.querySelector(':scope>ul'),names=[...Array(60)].map((_,i)=>'many-'+i+'.txt');
          patchDir(ul,names.map(n=>({name:n,dir:false,path:row.dataset.path+FS.sep+n})));
          t.scrollTop=600;const T=t.getBoundingClientRect().top,top=row.getBoundingClientRect().top-T;
          const f=rowFor(row.dataset.path+FS.sep+'many-3.txt');f.scrollIntoView({block:'nearest'});const under=f.getBoundingClientRect().top-row.getBoundingClientRect().bottom;
          t.scrollTop=600;const y=row.getBoundingClientRect().top;row.click();return{top,under,shift:row.getBoundingClientRect().top-y};})()`,
      );
      expect(Math.abs(r.top)).toBeLessThan(2);
      expect(r.under).toBeGreaterThan(-2);
      // closed from the top, it stays where it was clicked
      expect(Math.abs(r.shift)).toBeLessThan(40);
      await expect(drawerRow(page, w.sub)).toBeInViewport();
    },
  ],
  [
    'the mouse back button over the sidebar is Back, the forward button Forward, and the page never navigates',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await expect.poll(() => openDirs(page)).toEqual([w.sub]);
      const href = await js<string>(page, "(history.pushState({t:1},''),window.__mark=1,location.href)");
      const r = (await page.locator('#view-drawer #tree').boundingBox())!;
      await mouseButton(page, 'back', r.x + r.width / 2, r.y + 10);
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
      await mouseButton(page, 'forward', r.x + r.width / 2, r.y + 10);
      await expect.poll(() => js<string>(page, 'DECK.view+":"+baseName(DECK.top||"")')).toBe('drawer:' + w.proj);
      // with the folder that was open there open again
      await expect.poll(() => openDirs(page)).toEqual([w.sub]);
      await page.waitForTimeout(300);
      expect(await js<[number, string]>(page, '[window.__mark,location.href]')).toEqual([1, href]);
    },
  ],
  [
    'the mouse back button over the board does nothing and never navigates',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      const href = await js<string>(page, "(history.pushState({t:2},''),window.__mark=2,location.href)");
      const b = await js<{ x: number; y: number }>(page, "(()=>{const r=board.getBoundingClientRect();return{x:r.right-30,y:r.top+30};})()");
      await mouseButton(page, 'back', b.x, b.y);
      await page.waitForTimeout(400);
      expect(await js<[number, string, string]>(page, '[window.__mark,location.href,DECK.view]')).toEqual([2, href, 'drawer']);
    },
  ],
  [
    'Backspace and Alt+Left with the sidebar focused go back to the cards; Alt+Right goes forward',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await expect(drawerRow(page, w.file)).toBeVisible();
      await drawerRow(page, w.file).focus();
      await page.keyboard.press('Backspace');
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
      await card(page, w.proj).focus();
      await page.keyboard.press('Alt+ArrowRight');
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('drawer');
      await page.locator('#view-drawer #tree').focus();
      await page.keyboard.press('Alt+ArrowLeft');
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
    },
  ],
  [
    'a fast double-click on a folder row opens it once, leaves it open and opens no window',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      const n0 = await js<number>(page, 'tiles.length');
      await drawerRow(page, w.sub).dblclick();
      await page.waitForTimeout(500);
      expect(await openDirs(page)).toEqual([w.sub]);
      expect(await js<[number, boolean]>(page, '[tiles.length,!!peek]')).toEqual([n0, false]);
    },
  ],
  [
    'a fast double-click on a card steps into it once and opens nothing',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      const n0 = await js<number>(page, 'tiles.length');
      await card(page, w.proj).dblclick();
      await page.waitForTimeout(500);
      expect(await js<[string, number, boolean]>(page, '[DECK.view,tiles.length,!!peek]')).toEqual(['drawer', n0, false]);
    },
  ],
  [
    'a file row peeks after 220 ms, a double-click pins it',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await page.waitForTimeout(400);
      await drawerRow(page, w.file).click();
      await expect.poll(() => js<string>(page, 'peek?.path||""')).toMatch(new RegExp(w.file.replace('.', '\\.') + '$'));
      await js(page, 'closePeek(true)');
      const n0 = await js<number>(page, 'tiles.length');
      await drawerRow(page, w.file).dblclick();
      await expect.poll(() => js<number>(page, 'tiles.length')).toBe(n0 + 1);
      expect(await js<string>(page, 'tiles.at(-1).kind')).toBe('file');
      await js(page, 'closeTile(tiles.at(-1))');
    },
  ],
  [
    'closing a folder drops what was selected inside it',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await drawerRow(page, w.file).click({ modifiers: ['Control'] });
      expect(await js<number>(page, 'SEL.size')).toBe(2);
      await drawerRow(page, w.sub).focus();
      await js(page, `rowFor(DECK.top+FS.sep+${JSON.stringify(w.sub)})._close()`);
      expect(await js<string[]>(page, '[...SEL.values()].map(baseName)')).toEqual([w.sub]);
    },
  ],
  [
    'the changed files strip: a click peeks the file on its Diff tab',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      const chip = page.locator('#view-drawer .chg-strip .chg-file-chip').first();
      const p = await chip.getAttribute('data-path');
      await chip.click();
      await expect.poll(() => js<string>(page, 'peek?.path||""')).toBe(p);
      await js(page, 'closePeek(true)');
    },
  ],
  [
    'KEYS has side.back and side.forward, and each runs from HK_RUN; Nova AI may run them',
    async (page) => {
      await deckReady(page);
      expect(await js<boolean[]>(page, "['side.back','side.forward'].map(id=>!!KEYS.flatMap(g=>g.items).find(i=>i.id===id)&&typeof HK_RUN[id]==='function'&&novaActable(id))")).toEqual([true, true]);
      expect(await js<string>(page, "KEYS.flatMap(g=>g.items).find(i=>i.id==='side.open').d")).toBe('Open or close a folder, peek a file');
    },
  ],
  [
    'the drawer comes back after a restart at the same project with the same folders open; a place saved by an older Nova opens its folder',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await expect.poll(() => openDirs(page)).toEqual([w.sub]);
      const saved = await js<{ view: string; open: [string, string[]][] }>(page, "store.get('canvas-terminal-side').deck");
      expect(saved.view).toBe('drawer');
      expect(saved.open.map((x) => x[1])).toEqual([[w.sub]]);
      const restart = async (before: string) => {
        await js(page, 'SET.deck=false,applySettings()');
        await expect.poll(() => js<boolean>(page, 'DECK.on')).toBe(false);
        await js(page, before);
        await js(page, 'SET.deck=true,applySettings()');
        await expect.poll(() => js<string>(page, 'DECK.view+":"+baseName(DECK.top||"")')).toBe('drawer:' + w.proj);
        await expect.poll(() => openDirs(page)).toEqual([w.sub]);
      };
      await restart('1');
      await restart(`DECK.open.clear(),SIDE.deck={view:'drawer',top:rootPath+FS.sep+${JSON.stringify(w.proj)},sub:${JSON.stringify(w.sub)}},1`);
    },
  ],
];

test.describe('Fleet Deck drawer (app)', { tag: ['@app', '@sidebar', '@clipboard', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of both) test(name, async ({ app }) => body(app.page, app.consoleErrors));

  test('Backspace in the rename input deletes a character and does not go back', async ({ app }) => {
    const page = app.page;
    await deckReady(page);
    await stepIn(page, 'alpha');
    const r = drawerRow(page, 'src');
    await r.click({ modifiers: ['Control'] });
    await r.focus();
    await page.keyboard.press('F2');
    await expect(page.locator('#tree .row .ren')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await expect(page.locator('#tree .row .ren')).toHaveValue('sr');
    expect(await js<string>(page, 'DECK.view')).toBe('drawer');
    await page.keyboard.press('Escape');
    await expect(page.locator('#tree .row .ren')).toHaveCount(0);
  });

  test('dragging a file onto a folder row and resting 600 ms opens it; dropping in it moves it', async ({ app, sandbox }) => {
    const page = app.page;
    await deckReady(page);
    const f = path.join(sandbox, 'alpha', 'move-me.txt');
    fs.writeFileSync(f, 'x\n');
    await stepIn(page, 'alpha');
    await js(page, 'reloadDir(deckLevelPath())');
    await expect(drawerRow(page, 'move-me.txt')).toBeVisible();
    await page.evaluate(() => {
      const w = globalThis as any;
      const from = [...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.nm')!.textContent === 'move-me.txt')!;
      const to = [...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.nm')!.textContent === 'src')!;
      w.__dt = new DataTransfer();
      from.dispatchEvent(new DragEvent('dragstart', { dataTransfer: w.__dt, bubbles: true, cancelable: true }));
      to.dispatchEvent(new DragEvent('dragenter', { dataTransfer: w.__dt, bubbles: true, cancelable: true }));
      to.dispatchEvent(new DragEvent('dragover', { dataTransfer: w.__dt, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => openDirs(page), { timeout: 3000 }).toEqual(['src']);
    await expect(drawerRow(page, 'app.js')).toBeVisible();
    await page.evaluate(() => {
      const w = globalThis as any;
      const tree = [...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.nm')!.textContent === 'app.js')!;
      tree.dispatchEvent(new DragEvent('dragover', { dataTransfer: w.__dt, bubbles: true, cancelable: true }));
      tree.dispatchEvent(new DragEvent('drop', { dataTransfer: w.__dt, bubbles: true, cancelable: true }));
      document.dispatchEvent(new DragEvent('dragend', { dataTransfer: w.__dt, bubbles: true }));
    });
    await expect.poll(() => fs.existsSync(path.join(sandbox, 'alpha', 'src', 'move-me.txt')), { timeout: 10_000 }).toBe(true);
    expect(fs.existsSync(f)).toBe(false);
  });

  test('New folder on empty drawer space makes it in the folder the drawer shows', async ({ app, sandbox }) => {
    const page = app.page;
    await deckReady(page);
    await stepIn(page, 'beta');
    await page.locator('#view-drawer #tree').click({ position: { x: 20, y: 200 } });
    await page.keyboard.press('Control+Shift+N');
    await expect(page.locator('#tree .row .ren')).toBeFocused({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect.poll(() => fs.existsSync(path.join(sandbox, 'beta', 'New folder'))).toBe(true);
    expect(fs.existsSync(path.join(sandbox, 'New folder'))).toBe(false);
  });
});

test.describe('Fleet Deck drawer (demo)', { tag: ['@demo', '@sidebar', '@clipboard', '@hotkeys'] }, () => {
  for (const [name, body] of both) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));

  test('folder rows show their change summary', async ({ preview }) => {
    const page = preview.page;
    await deckReady(page);
    await stepIn(page, 'nebula-app');
    await expect(drawerRow(page, 'src').locator('.badge')).toHaveText('1 M');
    await expect(drawerRow(page, 'scripts').locator('.badge')).toHaveText('1 ?');
    await expect(drawerRow(page, 'assets').locator('.badge')).toHaveText('');
  });
});

/*
 * Everything that reaches into the sidebar, mapped onto the deck (spec 1.7, Q5, Q7): Show in sidebar opens the
 * folders down to the file and selects the row (a hidden sidebar comes back first); following the focused window rings its card
 * in the deck view and takes an open drawer there (not within 4 s of the user touching the sidebar); the rail's peek shows
 * the deck stepped into the chip's project; the folder filter filters cards and lists deeper folders that open there.
 */
const deep = (page: Page) =>
  js<{ file: string; level: string; proj: string; other: string; q: string; qDeep: string; deepRel: string }>(
    page,
    "IN_TAURI?{file:rootPath+'\\\\alpha\\\\src\\\\app.js',level:'src',proj:'alpha',other:'beta',q:'bet',qDeep:'src',deepRel:'src'}:{file:DEMO_ROOT+'/src/routes/auth.ts',level:'routes',proj:'nebula-app',other:'orbit-api',q:'orbit',qDeep:'routes',deepRel:'src/routes'}",
  );
const reachIn: [string, Body][] = [
  [
    'Show in sidebar on a deep file opens the folders down to it and selects it, and brings a hidden sidebar back first',
    async (page) => {
      await deckReady(page);
      const d = await deep(page);
      await js(page, 'setHidden(true)');
      await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
      expect(await js<boolean>(page, `sideShow(${JSON.stringify(d.file)})`)).toBe(true);
      await expect.poll(() => js<boolean>(page, `SEL.has(FS.norm(${JSON.stringify(d.file)}))`)).toBe(true);
      expect(await js<boolean>(page, 'SIDE.hidden')).toBe(false);
      expect(await js<string>(page, 'baseName(DECK.top)')).toBe(d.proj);
      expect((await openDirs(page)).at(-1)!.split('/').at(-1)).toBe(d.level);
      await expect(page.locator('#view-drawer #tree .row.sel')).toHaveCount(1);
      expect(await js<boolean>(page, `deckReveal(${JSON.stringify(d.file)})`)).toBe(true);
    },
  ],
  [
    "follow: the focused window's card gets a ring in the deck view; an open drawer steps to its project; not within 4 s of a touch",
    async (page) => {
      await deckReady(page);
      const d = await deep(page);
      const top = await js<string>(page, `rootPath+FS.sep+${JSON.stringify(d.other)}`);
      await js(page, `window.__ft=createTerm({cwd:${JSON.stringify(top)},x:80,y:80,type:REAL?null:'ls'});bringToFront(window.__ft);true`);
      await expect.poll(() => js<boolean>(page, 'front===window.__ft')).toBe(true);
      // (nothing in the sidebar has the keys: a test before leaves them on a card, and then nothing follows)
      await expect(async () => {
        await js(page, 'document.activeElement?.blur(),bringToFront(window.__ft),followArmed=true,treeTouch=0,sideFollow(window.__ft)');
        await expect(card(page, d.other)).toHaveClass(/\bfol\b/, { timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      expect(await js<string>(page, 'DECK.view')).toBe('deck');
      // a drawer open on another project steps to the window's project
      await js(page, `deckStep(rootPath+FS.sep+${JSON.stringify(d.proj)},'','click')`);
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('drawer');
      await js(page, 'followArmed=true;treeTouch=0;document.activeElement?.blur?.();sideFollow(window.__ft)');
      await expect.poll(() => js<string>(page, 'baseName(DECK.top||"")')).toBe(d.other);
      // touched 0 s ago: no step
      await js(page, `deckStep(rootPath+FS.sep+${JSON.stringify(d.proj)},'','click')`);
      await expect.poll(() => js<string>(page, 'baseName(DECK.top||"")')).toBe(d.proj);
      await js(page, 'followArmed=true;treeTouch=Date.now();sideFollow(window.__ft)');
      await page.waitForTimeout(400);
      expect(await js<string>(page, 'baseName(DECK.top||"")')).toBe(d.proj);
      await js(page, 'closeTile(window.__ft)');
    },
  ],
  [
    "a rail chip's peek shows the deck stepped into that project",
    async (page) => {
      await deckReady(page);
      const d = await deep(page);
      await js(page, 'setCollapsed(true)');
      await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(true);
      await js(page, `rp.show(rootPath+FS.sep+${JSON.stringify(d.proj)})`);
      await expect.poll(() => js<string>(page, 'DECK.view+":"+baseName(DECK.top||"")')).toBe('drawer:' + d.proj);
      expect(await js<boolean>(page, "!!document.querySelector('#rpeek #side-full #view-drawer')")).toBe(true);
      await js(page, 'rp.hide(true),setCollapsed(false)');
      await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(false);
    },
  ],
  [
    'the folder filter filters cards, lists a deeper folder match, and a pick opens it; Esc closes it',
    async (page) => {
      await deckReady(page);
      const d = await deep(page);
      await page.locator('#tsearch-btn').click();
      await expect(page.locator('#tsearch-in')).toBeFocused();
      await page.locator('#tsearch-in').fill(d.q);
      await expect.poll(() => page.locator('#deck-list .pcard:visible').evaluateAll((rs) => rs.map((r) => (r as HTMLElement).dataset.name))).toEqual([d.other]);
      await page.locator('#tsearch-in').press('Escape');
      await expect(page.locator('#tsearch')).toBeHidden();
      expect(await js<number>(page, "document.querySelectorAll('#deck-list>li.tf-off').length")).toBe(0);
      // a folder deeper in a project
      await page.locator('#tsearch-btn').click();
      await page.locator('#tsearch-in').fill(d.qDeep);
      const row = page.locator('#deck-list .tf-row', { hasText: `${d.proj}/${d.deepRel}` }).first();
      await expect(row).toBeVisible();
      await row.click();
      await expect.poll(async () => (await openDirs(page)).includes(d.deepRel)).toBe(true);
      expect(await js<string>(page, 'DECK.view')).toBe('drawer');
      await expect(page.locator('#tsearch')).toBeHidden();
    },
  ],
];

test.describe('Fleet Deck: reaching in (app)', { tag: ['@app', '@sidebar', '@rail'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of reachIn) test(name, async ({ app }) => body(app.page, app.consoleErrors));

  test('renaming the project whose drawer is open keeps the drawer on it; its folder gone returns to the deck', async ({ app, sandbox }) => {
    const page = app.page;
    await deckReady(page);
    const g = path.join(sandbox, 'gamma');
    fs.mkdirSync(path.join(g, 'inner'), { recursive: true });
    await js(page, 'deckSync()');
    await expect(card(page, 'gamma')).toBeVisible({ timeout: 10_000 });
    await stepIn(page, 'gamma');
    await drawerRow(page, 'inner').click();
    await unguarded(page);
    await expect.poll(() => openDirs(page)).toEqual(['inner']);
    await js(page, `(async()=>{const p=${JSON.stringify(g)},np=await desktop.nova.rename(p,'gamma2');followMove(p,np);await reloadDir(rootPath);return np})()`);
    await expect.poll(() => js<string>(page, 'baseName(DECK.top||"")+":"+DECK.view')).toBe('gamma2:drawer');
    await expect(page.locator('#view-drawer .crumb-path')).toHaveText('gamma2');
    await expect.poll(() => openDirs(page)).toEqual(['inner']);
    await fs.promises.rm(path.join(sandbox, 'gamma2'), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await js(page, 'deckSync()');
    await expect.poll(() => js<string>(page, 'DECK.view'), { timeout: 10_000 }).toBe('deck');
  });
});

test.describe('Fleet Deck: reaching in (demo)', { tag: ['@demo', '@sidebar', '@rail'] }, () => {
  for (const [name, body] of reachIn) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
