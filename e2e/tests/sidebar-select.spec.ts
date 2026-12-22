import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { sideCards, sideList, sideOpen, sideRow } from '../fixtures/deck';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * Selecting many sidebar rows, as in Explorer: a click selects one row,
 * Ctrl+click adds or removes one, Shift+click and Shift+arrows take the visible
 * rows from the anchor, Ctrl+A the focused row's folder. The Fleet Deck shows one
 * folder level at a time (the drawer), so a selection is within that level; a step
 * to another level clears it.
 * Drag, Delete and Shift+Delete act on the whole selection (a folder's own
 * contents selected with it go with it, once), and a right-click on a selected
 * row gives the menu for all of them. Plain Delete asks first. Copy and Cut of
 * many are in clipboard.spec.ts, which owns the Windows clipboard.
 */

/** A row of the drawer or a card, in the Fleet Deck's showing view. */
const rowSel = (p: string) => sideRow(p);
const row = (page: Page, p: string) => page.locator(rowSel(p));
const menuItem = (page: Page, label: string) => page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) });
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
/** The selected rows, top to bottom. */
const selected = (page: Page) => page.evaluate((s) => [...document.querySelectorAll(s)].map((r) => (r as HTMLElement).dataset.path!), sideList + ' .row.sel');
const reload = (page: Page, dir: string) => page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), dir);
const clearSel = (page: Page) => read(page, 'selectRow(null)');
const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

/** A sidebar drag from one row to a row, dropped with or without Ctrl. */
const drag = (page: Page, from: string, to: string, ctrl = false) =>
  page.evaluate(
    ([f, t, ctrl]) => {
      const a = document.querySelector(f as string)!;
      const b = document.querySelector(t as string)!;
      const dt = new DataTransfer();
      a.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
      const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, ctrlKey: !!ctrl });
      b.dispatchEvent(over);
      const effect = (globalThis as any).eval('sideDropEffect');
      b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, ctrlKey: !!ctrl }));
      a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      return { accepted: over.defaultPrevented, effect };
    },
    [from, to, ctrl] as const,
  );

test.describe.configure({ mode: 'serial' });

test.describe('selecting many sidebar rows in the app', { tag: ['@app', '@sidebar'] }, () => {
  test('Ctrl+click, Shift+click, Shift+arrows and Ctrl+A select like Explorer; a plain click selects one', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const [a, b, c, d] = ['sel-a.txt', 'sel-b.txt', 'sel-c.txt', 'sel-d.txt'].map((n) => path.join(notes, n));
    const todo = path.join(notes, 'todo.md');
    for (const p of [a, b, c, d]) write(p, 'x\n');
    await expect(row(page, notes)).toBeVisible({ timeout: 20_000 });
    await sideOpen(page, notes);
    await reload(page, notes);
    await expect(row(page, d)).toBeVisible();
    await clearSel(page);

    // Ctrl+click adds and removes, and never peeks
    await row(page, a).click({ modifiers: ['Control'] });
    await row(page, c).click({ modifiers: ['Control'] });
    expect(await selected(page)).toEqual([a, c]);
    await row(page, c).click({ modifiers: ['Control'] });
    expect(await selected(page)).toEqual([a]);
    await row(page, c).click({ modifiers: ['Control'] });
    // Shift+click: the range from the anchor (the last Ctrl+clicked row)
    await row(page, a).click({ modifiers: ['Shift'] });
    expect(await selected(page)).toEqual([a, b, c]);
    // to the end of the level, over the visible rows
    await row(page, todo).click({ modifiers: ['Shift'] });
    expect(await selected(page)).toEqual([c, d, todo]);
    await page.waitForTimeout(400);
    await expect(page.locator('.peek.on')).toHaveCount(0);

    // a plain click selects just that row (and peeks it, as before)
    await row(page, b).click();
    expect(await selected(page)).toEqual([b]);
    await expect(page.locator('.peek.on')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek.on')).toHaveCount(0);

    // Shift+arrows extend from the anchor, a plain arrow selects the row it reaches
    await row(page, b).focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    expect(await selected(page)).toEqual([b, c, d]);
    await page.keyboard.press('Shift+ArrowUp');
    expect(await selected(page)).toEqual([b, c]);
    await page.keyboard.press('ArrowDown');
    expect(await selected(page)).toEqual([d]);
    await expect(row(page, d)).toBeFocused();

    // Ctrl+A: the focused row's folder (that level only)
    await page.keyboard.press('Control+a');
    expect(await selected(page)).toEqual([a, b, c, d, todo]);

    // right-click on a selected row: the menu for all of them, without the one-item entries
    await row(page, b).click({ button: 'right' });
    await expect(page.locator('.menu.on .hd').first()).toHaveText('5 items');
    await expect(menuItem(page, 'Copy')).toBeVisible();
    await expect(menuItem(page, 'Cut')).toBeVisible();
    await expect(menuItem(page, 'Delete')).toBeVisible();
    for (const one of ['Rename', 'Peek', 'Pin to board', 'New folder', 'Paste']) await expect(menuItem(page, one)).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await selected(page)).toEqual([a, b, c, d, todo]);
    // right-click on an unselected row (a card, back on the projects): it alone is selected, with its own menu
    await sideCards(page);
    await row(page, path.join(sandbox, 'beta')).click({ button: 'right' });
    expect(await selected(page)).toEqual([path.join(sandbox, 'beta')]);
    await expect(page.locator('.menu.on .hd').first()).toHaveText('Open in beta');
    await page.keyboard.press('Escape');
    await sideOpen(page, notes);

    // the selection survives a listing sync; a path that went away leaves it
    await row(page, d).focus();
    await page.keyboard.press('Control+a');
    fs.rmSync(d);
    write(path.join(notes, 'sel-e.txt'), 'e\n');
    await read(page, 'syncListings()');
    await expect(row(page, d)).toHaveCount(0);
    await expect(row(page, path.join(notes, 'sel-e.txt'))).toBeVisible();
    expect(await selected(page)).toEqual([a, b, c, todo]);
    expect(await read<number>(page, 'SEL.size')).toBe(4);
    // a step out of the level (Back) drops its rows from the selection
    await read(page, 'deckBack()');
    expect(await read<number>(page, 'SEL.size')).toBe(0);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a drag of a selected row moves the whole selection; Ctrl copies; a folder takes its own file along once', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    // the drawer shows one level: the targets are folders of that level
    const beta = path.join(notes, 'box');
    let alpha = path.join(beta, 'inner');
    const [d1, d2, d3] = ['drag-1.txt', 'drag-2.txt', 'drag-3.txt'].map((n) => path.join(notes, n));
    for (const p of [d1, d2, d3]) write(p, path.basename(p) + '\n');
    write(path.join(notes, 'pack', 'in.txt'), 'in\n');
    fs.mkdirSync(alpha, { recursive: true });
    await expect(row(page, notes)).toBeVisible({ timeout: 20_000 });
    await sideOpen(page, notes);
    await reload(page, notes);
    await expect(row(page, d3)).toBeVisible();
    await clearSel(page);

    // two selected, the drag starts on one of them: both move
    await row(page, d1).click({ modifiers: ['Control'] });
    await row(page, d2).click({ modifiers: ['Control'] });
    expect(await drag(page, rowSel(d2), rowSel(beta))).toEqual({ accepted: true, effect: 'move' });
    await expect(page.locator('#toast')).toHaveText('Moved 2 items');
    for (const n of ['drag-1.txt', 'drag-2.txt']) {
      expect(fs.existsSync(path.join(beta, n))).toBe(true);
      expect(fs.existsSync(path.join(notes, n))).toBe(false);
    }
    expect(fs.existsSync(d3)).toBe(true);

    // Ctrl at the drop: both copied, the sources stay (in the box's own level)
    await sideOpen(page, beta);
    await clearSel(page);
    for (const n of ['drag-1.txt', 'drag-2.txt']) await row(page, path.join(beta, n)).click({ modifiers: ['Control'] });
    expect((await drag(page, rowSel(path.join(beta, 'drag-1.txt')), rowSel(alpha), true)).effect).toBe('copy');
    await expect(page.locator('#toast')).toHaveText('Copied 2 items');
    for (const n of ['drag-1.txt', 'drag-2.txt']) {
      expect(fs.existsSync(path.join(alpha, n))).toBe(true);
      expect(fs.existsSync(path.join(beta, n))).toBe(true);
    }

    // an unselected row drags alone, and becomes the selection
    await sideOpen(page, notes);
    expect((await drag(page, rowSel(d3), rowSel(beta))).accepted).toBe(true);
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    expect(fs.existsSync(path.join(beta, 'drag-3.txt'))).toBe(true);
    expect(fs.existsSync(path.join(alpha, 'drag-3.txt'))).toBe(false);

    // a folder and its own file: the folder moves, with the file inside it, once (the drawer shows one level, so
    // only a script selects both; the move still takes the file once)
    const pack = path.join(notes, 'pack');
    alpha = beta;
    await clearSel(page);
    await row(page, pack).click({ modifiers: ['Control'] });
    await read(page, `void SEL.set(FS.norm(${JSON.stringify(path.join(pack, 'in.txt'))}),${JSON.stringify(path.join(pack, 'in.txt'))})`);
    await read(page, "toast('')");
    await drag(page, rowSel(pack), rowSel(alpha));
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    await expect.poll(() => fs.existsSync(path.join(alpha, 'pack', 'in.txt'))).toBe(true);
    expect(fs.readFileSync(path.join(alpha, 'pack', 'in.txt'), 'utf8')).toBe('in\n');
    expect(fs.existsSync(path.join(alpha, 'in.txt'))).toBe(false);
    expect(fs.existsSync(pack)).toBe(false);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Delete of many asks once: Cancel keeps them all, Delete recycles them all; Shift+Delete deletes them for good', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const stem = 'helm-e2e-many-' + Date.now();
    const bin = [1, 2, 3].map((i) => path.join(notes, `${stem}-${i}.txt`));
    for (const p of bin) write(p, 'bin\n');
    await sideOpen(page, notes);
    await reload(page, notes);
    await expect(row(page, bin[2])).toBeVisible();
    await read(page, `selectRow(${JSON.stringify(bin[0])})`);
    await row(page, bin[2]).click({ modifiers: ['Shift'] });
    expect(await selected(page)).toEqual(bin);

    await page.keyboard.press('Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg.locator('h3')).toHaveText('Move 3 items to the Recycle Bin?');
    await expect(dlg).toContainText('You can restore them from the Recycle Bin.');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    for (const p of bin) expect(fs.existsSync(p)).toBe(true);
    expect(await selected(page)).toEqual(bin);

    await row(page, bin[2]).focus();
    await page.keyboard.press('Delete');
    await expect(dlg.locator('h3')).toHaveText('Move 3 items to the Recycle Bin?');
    await page.waitForTimeout(200); // a dialog ignores keys in its first 150 ms
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toHaveText('Moved 3 items to the Recycle Bin');
    for (const p of bin) expect(fs.existsSync(p)).toBe(false);
    for (const p of bin) await expect(row(page, p)).toHaveCount(0);
    expect(await read<number>(page, 'SEL.size')).toBe(0);
    expect(takeFromRecycleBin(notes, stem)).toBe(3);

    // from the right-click menu of the selection
    const menuStem = 'helm-e2e-menu-' + Date.now();
    const viaMenu = [1, 2].map((i) => path.join(notes, `${menuStem}-${i}.txt`));
    for (const p of viaMenu) write(p, 'menu\n');
    await reload(page, notes);
    await clearSel(page);
    for (const p of viaMenu) await row(page, p).click({ modifiers: ['Control'] });
    await row(page, viaMenu[0]).click({ button: 'right' });
    await expect(page.locator('.menu.on .hd').first()).toHaveText('2 items');
    await menuItem(page, 'Delete').click();
    await expect(dlg.locator('h3')).toHaveText('Move 2 items to the Recycle Bin?');
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('#toast')).toHaveText('Moved 2 items to the Recycle Bin');
    for (const p of viaMenu) expect(fs.existsSync(p)).toBe(false);
    expect(takeFromRecycleBin(notes, menuStem)).toBe(2);

    // Shift+Delete: its own question, worded for many; gone for good
    const goneStem = 'helm-e2e-gone-many-' + Date.now();
    const gone = [1, 2].map((i) => path.join(notes, `${goneStem}-${i}.txt`));
    for (const p of gone) write(p, 'gone\n');
    await reload(page, notes);
    await clearSel(page);
    for (const p of gone) await row(page, p).click({ modifiers: ['Control'] });
    await page.keyboard.press('Shift+Delete');
    await expect(dlg.locator('h3')).toHaveText('Delete 2 items permanently?');
    await expect(dlg).toContainText('They skip the Recycle Bin and cannot be undone.');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    for (const p of gone) expect(fs.existsSync(p)).toBe(true);
    await row(page, gone[1]).focus();
    await page.keyboard.press('Shift+Delete');
    await dlg.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.locator('#toast')).toHaveText('Deleted 2 items');
    for (const p of gone) expect(fs.existsSync(p)).toBe(false);
    expect(takeFromRecycleBin(notes, goneStem)).toBe(0);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the keys act on the selection only, never on a focused row that is not selected', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const [k1, k2, k3] = ['keys-1.txt', 'keys-2.txt', 'keys-3.txt'].map((n) => path.join(notes, n));
    for (const p of [k1, k2, k3]) write(p, 'k\n');
    await expect(row(page, notes)).toBeVisible({ timeout: 20_000 });
    await sideOpen(page, notes);
    await reload(page, notes);
    await expect(row(page, k3)).toBeVisible();
    const dlg = page.locator('.dlg.on');
    const noDialog = async () => {
      await page.waitForTimeout(400);
      await expect(page.locator('.dlg')).toHaveCount(0);
    };
    await clearSel(page);

    // Ctrl+click k1 and k2, then Ctrl+click k2 out again: k2 keeps the focus, Delete asks about k1 only
    await row(page, k1).click({ modifiers: ['Control'] });
    await row(page, k2).click({ modifiers: ['Control'] });
    await row(page, k2).click({ modifiers: ['Control'] });
    await expect(row(page, k2)).toBeFocused();
    expect(await selected(page)).toEqual([k1]);
    await page.keyboard.press('Delete');
    await expect(dlg.locator('h3')).toHaveText('Move keys-1.txt to the Recycle Bin?');
    await page.keyboard.press('Escape');
    // the last selected row taken out: nothing selected, Delete does nothing
    await row(page, k1).click({ modifiers: ['Control'] });
    expect(await selected(page)).toEqual([]);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Shift+Delete');
    await noDialog();
    // Ctrl+Down moves the focus only: Delete still asks about the selected row, not the focused one
    await read(page, `selectRow(${JSON.stringify(k1)})`);
    await row(page, k1).focus();
    await page.keyboard.press('Control+ArrowDown');
    await expect(row(page, k2)).toBeFocused();
    expect(await selected(page)).toEqual([k1]);
    await page.keyboard.press('Delete');
    await expect(dlg.locator('h3')).toHaveText('Move keys-1.txt to the Recycle Bin?');
    await page.keyboard.press('Escape');
    // Ctrl+A, then the focus on the drawer's list itself (empty space): Delete asks about the whole selection
    await row(page, k2).focus();
    await page.keyboard.press('Control+a');
    const n = (await selected(page)).length;
    expect(n).toBeGreaterThan(3);
    await page.locator('#tree').focus();
    await page.keyboard.press('Delete');
    await expect(dlg.locator('h3')).toHaveText(`Move ${n} items to the Recycle Bin?`);
    await page.keyboard.press('Escape');
    for (const p of [k1, k2, k3]) expect(fs.existsSync(p)).toBe(true);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a held Enter confirms one dialog only: the unsaved-changes question after it waits for a fresh key', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const p = path.join(notes, 'held-enter.txt');
    write(p, 'old\n');
    await sideOpen(page, notes);
    await reload(page, notes);
    await row(page, p).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'held-enter.txt' });
    await tile.locator('textarea').click();
    await typeText(page, 'more ');
    await read(page, `selectRow(${JSON.stringify(p)})`);
    await row(page, p).focus();
    await page.keyboard.press('Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg.locator('h3')).toHaveText('Move held-enter.txt to the Recycle Bin?');
    await page.waitForTimeout(250);
    // Enter goes down and stays down: it confirms the first question...
    await page.keyboard.down('Enter');
    await expect(dlg.locator('h3')).toHaveText('held-enter.txt has unsaved changes');
    // ...and its auto-repeat never answers the second
    for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await page.waitForTimeout(300);
    await expect(dlg.locator('h3')).toHaveText('held-enter.txt has unsaved changes');
    expect(fs.existsSync(p)).toBe(true);
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(p)).toBe(true);
    await tile.locator('.l-close').click();
    await page.locator('.dlg.on').getByRole('button', { name: /Don.t save/ }).click();
    await expect(tile).toHaveCount(0);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a big selection is narrowed to its top items fast', async ({ app, sandbox }) => {
    const { page } = app;
    const r = await page.evaluate((root) => {
      const g = globalThis as any;
      const sep = g.eval('FS.sep');
      const ps: string[] = [];
      for (let i = 0; i < 300; i++) {
        const d = root + sep + 'big' + sep + 'd' + i;
        ps.push(d);
        for (let j = 0; j < 20; j++) ps.push(d + sep + 'f' + j + '.txt');
      }
      for (let j = 0; j < 1000; j++) ps.push(root + sep + 'loose' + j + '.txt');
      const t0 = performance.now();
      const top = g.eval('topOnly')(ps);
      return { n: ps.length, top: top.length, ms: performance.now() - t0 };
    }, sandbox);
    expect(r.n).toBe(7300);
    expect(r.top).toBe(1300);
    expect(r.ms).toBeLessThan(250);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('selecting many sidebar rows in the demo', { tag: ['@demo', '@sidebar'] }, () => {
  test('Ctrl and Shift select, Shift+arrows extend, Ctrl+A takes the folder, and a drag of several moves them all', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const root: string = await read(page, 'DEMO_ROOT');
    const top: string = await read(page, 'DEMO_TOP');
    const src = root + '/src';
    const [components, routes] = [src + '/components', src + '/routes'];
    const [api, auth] = [routes + '/api.ts', routes + '/auth.ts'];
    const [idx, srv] = [src + '/index.ts', src + '/server.ts'];
    // the drawer at src (one level: routes is not open, so the target is components)
    const dest = components;
    void top;
    await sideOpen(page, src);
    await expect(row(page, srv)).toBeVisible();
    await clearSel(page);

    await row(page, idx).click({ modifiers: ['Control'] });
    await row(page, srv).click({ modifiers: ['Control'] });
    expect(await selected(page)).toEqual([idx, srv]);
    await row(page, idx).click({ modifiers: ['Control'] });
    expect(await selected(page)).toEqual([srv]);
    // Shift+click: from the anchor (the last Ctrl+clicked row, index.ts) up to the routes folder
    await row(page, routes).click({ modifiers: ['Shift'] });
    expect(await selected(page)).toEqual([routes, idx]);
    // Ctrl+Shift adds a range to what is selected
    await read(page, `selectRow(${JSON.stringify(srv)})`);
    await row(page, routes).click({ modifiers: ['Control', 'Shift'] });
    expect(await selected(page)).toEqual([routes, idx, srv]);
    void api;
    void auth;
    // Shift+arrows
    await row(page, idx).focus();
    await read(page, `selectRow(${JSON.stringify(idx)})`);
    await page.keyboard.press('Shift+ArrowDown');
    expect(await selected(page)).toEqual([idx, srv]);
    await page.keyboard.press('Shift+ArrowUp');
    expect(await selected(page)).toEqual([idx]);
    await page.keyboard.press('Shift+ArrowUp');
    expect(await selected(page)).toEqual([routes, idx]);
    await expect(row(page, routes)).toBeFocused();
    // Ctrl+A on a row of src: that folder's rows (not the ones inside its subfolders)
    await row(page, idx).focus();
    await page.keyboard.press('Control+a');
    expect(await selected(page)).toEqual([components, routes, idx, srv]);
    await row(page, components).click({ modifiers: ['Control'] });
    await row(page, routes).click({ modifiers: ['Control'] });
    expect(await selected(page)).toEqual([idx, srv]);
    await page.waitForTimeout(300);
    await expect(page.locator('.peek.on')).toHaveCount(0);

    // a drag of one of them moves both
    const r = await drag(page, rowSel(idx), rowSel(dest));
    expect(r).toEqual({ accepted: true, effect: 'move' });
    await expect(page.locator('#toast')).toHaveText('Moved 2 items');
    await expect(row(page, idx)).toHaveCount(0);
    await expect(row(page, srv)).toHaveCount(0);
    await sideOpen(page, dest);
    await expect(row(page, dest + '/index.ts')).toBeVisible();
    await expect(row(page, dest + '/server.ts')).toBeVisible();
    await sideCards(page);
    expect(consoleErrors).toEqual([]);
  });

  test('a drag of several onto the board opens each, and its text is quoted paths on one line', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const root: string = await read(page, 'DEMO_ROOT');
    const [main, theme] = [root + '/styles/main.css', root + '/styles/theme.css'];
    await sideOpen(page, root + '/styles');
    await expect(row(page, theme)).toBeVisible();
    await clearSel(page);
    await row(page, main).click({ modifiers: ['Control'] });
    await row(page, theme).click({ modifiers: ['Control'] });
    const text = await page.evaluate(([from]) => {
      const a = document.querySelector(from)!;
      const b = document.getElementById('board')!;
      const dt = new DataTransfer();
      a.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
      const r = b.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      b.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, ...at }));
      b.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, ...at }));
      a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      return dt.getData('text/plain');
    }, [rowSel(theme)] as const);
    expect(text).toBe(`"${main}" "${theme}"`);
    await expect(page.locator('section.tile.k-file')).toHaveCount(2);
    expect((await page.locator('section.tile.k-file .bar b').allTextContents()).map((t) => t.trim()).sort()).toEqual(['main.css', 'theme.css']);
    expect(consoleErrors).toEqual([]);
  });

  test('Enter on a focused row that is not selected selects it, then opens it; on a folder it opens and closes it', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const root: string = await read(page, 'DEMO_ROOT');
    const [main, theme] = [root + '/styles/main.css', root + '/styles/theme.css'];
    await sideOpen(page, root + '/styles');
    await expect(row(page, theme)).toBeVisible();
    await read(page, `selectRow(${JSON.stringify(main)})`);
    await row(page, theme).focus();
    await page.keyboard.press('Enter');
    expect(await selected(page)).toEqual([theme]);
    await expect(page.locator('.peek.on .peek-head b')).toHaveText('theme.css');
    await page.keyboard.press('Escape');
    // a folder: Enter closes it, and opens it again
    const styles = root + '/styles';
    await sideOpen(page, root);
    await read(page, 'selectRow(null)');
    await row(page, styles).focus();
    await page.keyboard.press('Enter');
    await expect(row(page, theme)).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(row(page, theme)).toBeVisible();
    await sideCards(page);
    expect(consoleErrors).toEqual([]);
  });
});
