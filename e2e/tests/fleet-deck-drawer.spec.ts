import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The Fleet Deck's step-in drawer (spec part 1.4 and 1.5): a card slides into its project, one folder level at a
 * time in #tree, with the crumb ("← Fleet", "← Up", the path), the changed files strip at the project's root, the
 * folders' change summaries; Back and Forward from the crumb, Backspace, Alt+Left, Alt+Right and the mouse's back and
 * forward buttons (which never navigate the page, the user's rule); a fast double-click steps once and opens nothing
 * in the new level; selection is per level; spring-loaded folders while dragging; empty drawer space stands for the
 * folder it shows.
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
  await unguarded(page);
}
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
      await expect(drawerRow(page, w.sub)).toBeVisible();
      expect(await js<string>(page, 'deckLevelPath()')).toBe(await js<string>(page, `rootPath+FS.sep+${JSON.stringify(w.proj)}`));
      expect(await js<boolean>(page, "document.querySelector('#view-deck').inert&&!document.querySelector('#view-drawer').inert")).toBe(true);
    },
  ],
  [
    'a click on a folder row steps in: "← Up", the path; the strip is gone below the root; "← Up" and "← Fleet" step out',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await expect(page.locator('#view-drawer .crumb-path')).toHaveText(`${w.proj}/${w.sub}`);
      await expect(page.locator('#view-drawer .back-btn')).toHaveText('← Up');
      await expect(page.locator('#view-drawer .chg-strip')).toBeHidden();
      await expect(drawerRow(page, w.file)).toBeVisible();
      expect(await js<string>(page, 'DECK.view')).toBe('drawer');
      await page.locator('#view-drawer .back-btn').click();
      await expect(page.locator('#view-drawer .crumb-path')).toHaveText(w.proj);
      await page.locator('#view-drawer .back-btn').click();
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
      await expect(card(page, w.proj)).toBeVisible();
    },
  ],
  [
    'the mouse back button over the sidebar is Back, the forward button Forward, and the page never navigates',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
      const href = await js<string>(page, "(history.pushState({t:1},''),window.__mark=1,location.href)");
      const r = (await page.locator('#view-drawer #tree').boundingBox())!;
      await mouseButton(page, 'back', r.x + r.width / 2, r.y + 10);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe('');
      expect(await js<string>(page, 'DECK.view')).toBe('drawer');
      await mouseButton(page, 'forward', r.x + r.width / 2, r.y + 10);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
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
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
      const href = await js<string>(page, "(history.pushState({t:2},''),window.__mark=2,location.href)");
      const b = await js<{ x: number; y: number }>(page, "(()=>{const r=board.getBoundingClientRect();return{x:r.right-30,y:r.top+30};})()");
      await mouseButton(page, 'back', b.x, b.y);
      await page.waitForTimeout(400);
      expect(await js<[number, string, string]>(page, '[window.__mark,location.href,DECK.sub]')).toEqual([2, href, w.sub]);
    },
  ],
  [
    'Backspace and Alt+Left with the sidebar focused go back; Alt+Right goes forward',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
      await drawerRow(page, w.file).focus();
      await page.keyboard.press('Backspace');
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe('');
      await page.locator('#view-drawer #tree').focus();
      await page.keyboard.press('Alt+ArrowRight');
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
      await page.locator('#view-drawer #tree').focus();
      await page.keyboard.press('Alt+ArrowLeft');
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe('');
      await page.locator('#view-drawer #tree').focus();
      await page.keyboard.press('Backspace');
      await expect.poll(() => js<string>(page, 'DECK.view')).toBe('deck');
    },
  ],
  [
    'a fast double-click on a folder row steps in once and opens nothing in the new level',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      const n0 = await js<number>(page, 'tiles.length');
      await drawerRow(page, w.sub).dblclick();
      await page.waitForTimeout(500);
      expect(await js<[string, number, boolean]>(page, '[DECK.sub,tiles.length,!!peek]')).toEqual([w.sub, n0, false]);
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
      expect(await js<[string, string, number, boolean]>(page, '[DECK.view,DECK.sub,tiles.length,!!peek]')).toEqual(['drawer', '', n0, false]);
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
    'selection is per level: stepping clears it',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click({ modifiers: ['Control'] });
      expect(await js<number>(page, 'SEL.size')).toBe(1);
      await page.waitForTimeout(350);
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
      expect(await js<number>(page, 'SEL.size')).toBe(0);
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
    'KEYS has side.back and side.forward, and each runs from HK_RUN; Nova may run them',
    async (page) => {
      await deckReady(page);
      expect(await js<boolean[]>(page, "['side.back','side.forward'].map(id=>!!KEYS.flatMap(g=>g.items).find(i=>i.id===id)&&typeof HK_RUN[id]==='function'&&novaActable(id))")).toEqual([true, true]);
      expect(await js<string>(page, "KEYS.flatMap(g=>g.items).find(i=>i.id==='side.open').d")).toBe('Step into a folder, peek a file');
    },
  ],
  [
    'the drawer comes back after a restart at the same project and level',
    async (page) => {
      await deckReady(page);
      const w = await W(page);
      await stepIn(page, w.proj);
      await drawerRow(page, w.sub).click();
      await unguarded(page);
      await expect.poll(() => js<string>(page, 'DECK.sub')).toBe(w.sub);
      const saved = await js<{ view: string; sub: string }>(page, "store.get('canvas-terminal-side').deck");
      expect(saved).toMatchObject({ view: 'drawer', sub: w.sub });
      await js(page, 'SET.deck=false,applySettings()');
      await expect.poll(() => js<boolean>(page, 'DECK.on')).toBe(false);
      await js(page, 'SET.deck=true,applySettings()');
      await expect.poll(() => js<string>(page, 'DECK.view+":"+DECK.sub')).toBe('drawer:' + w.sub);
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

  test('dragging a file onto a folder row and resting 600 ms steps into it; dropping there moves it', async ({ app, sandbox }) => {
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
    await expect.poll(() => js<string>(page, 'DECK.sub'), { timeout: 3000 }).toBe('src');
    await expect.poll(() => js<boolean>(page, "document.querySelectorAll('#tree .row').length>0")).toBe(true);
    await page.evaluate(() => {
      const w = globalThis as any;
      const tree = document.querySelector('#tree')!;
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

