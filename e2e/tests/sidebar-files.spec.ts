import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { sideCards, sideOpen, sideRow } from '../fixtures/deck';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * The sidebar as a file manager, like Explorer: drag a file or folder onto a
 * folder to move it (Ctrl: copy), Delete to the Recycle Bin and Shift+Delete for
 * good (each after asking), F2 to rename, New folder, and "in use by" when a program
 * holds a file. Drags are dispatched DragEvents (real-mouse drags are a manual
 * check). The clipboard side (Explorer copy, cut and paste) is in
 * clipboard.spec.ts, which owns the Windows clipboard during the run.
 */

/**
 * A sidebar row by path in either Fleet Deck view: a card (always in the DOM) or a row of the drawer's level. The drags
 * below are dispatched by script, so a drawer row can be dropped on a card (a person reaches the cards with the
 * spring-loaded back button); what a person sees is checked with `row`, which looks only at the view that shows.
 */
const rowSel = (p: string) => `#side-full .row[data-path="${p.replace(/\\/g, '\\\\')}"]`;
const row = (page: Page, p: string) => page.locator(sideRow(p));
/** Selects a row alone and gives it the focus (the sidebar keys act on the selection, never on focus alone). */
const pick = async (page: Page, p: string) => {
  await page.evaluate((x) => (globalThis as any).eval('selectRow')(x), p);
  await row(page, p).focus();
};
const menuItem = (page: Page, label: string) => page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) });
const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

/**
 * A sidebar drag from one row to a row (or to a list's empty space), dropped with or without Ctrl. With `viaBack` the drag
 * first rests on the drawer's back button until the cards show (the spring-loaded back button, as a person reaches a
 * card from the drawer), then goes over the target, so what lights up is checked in the view that shows.
 */
async function drag(page: Page, from: string, to: string, ctrl = false, viaBack = false) {
  // each step is its own evaluate: the app's CSP refuses eval in a continuation after an await
  await page.evaluate((f) => {
    const g = globalThis as any;
    g.__dragA = document.querySelector(f)!;
    g.__dragDt = new DataTransfer();
    g.__dragA.dispatchEvent(new DragEvent('dragstart', { dataTransfer: g.__dragDt, bubbles: true, cancelable: true }));
  }, from);
  if (viaBack)
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const g = globalThis as any;
            if (g.eval('DECK.view') === 'deck') return true;
            document.querySelector('#view-drawer .back-btn')!.dispatchEvent(new DragEvent('dragover', { dataTransfer: g.__dragDt, bubbles: true, cancelable: true }));
            return false;
          }),
        { timeout: 5000, intervals: [100], message: 'the back button shows the cards' },
      )
      .toBe(true);
  return page.evaluate(
    ([t, ctrl]) => {
      const g = globalThis as any;
      const a = g.__dragA as Element, dt = g.__dragDt as DataTransfer;
      const b = document.querySelector(t as string)!;
      const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, ctrlKey: !!ctrl });
      b.dispatchEvent(over);
      const effect = g.eval('sideDropEffect');
      const lit = b.classList.contains('over');
      const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, ctrlKey: !!ctrl });
      b.dispatchEvent(drop);
      a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      return { accepted: over.defaultPrevented, effect, lit, litAfter: !!document.querySelector('#side-full .over') };
    },
    [to, ctrl] as const,
  );
}

/** Holds a file open without letting others delete or rename it, in a Windows PowerShell process. */
async function holdOpen(p: string): Promise<ChildProcess> {
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `$f=[IO.File]::Open($env:HELM_HOLD,'Open','Read','Read');'held';[Console]::In.ReadToEnd()|Out-Null;$f.Close()`],
    { env: { ...process.env, HELM_HOLD: p }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );
  let out = '';
  child.stdout!.on('data', (s) => (out += s));
  const end = Date.now() + 20_000;
  while (!out.includes('held')) {
    if (Date.now() > end || child.exitCode !== null) throw new Error('could not hold the file open');
    await new Promise((r) => setTimeout(r, 50));
  }
  return child;
}

test.describe.configure({ mode: 'serial' });

test.describe('sidebar file actions in the app', { tag: ['@app', '@sidebar'] }, () => {
  test('dragging a file onto a folder moves it; Ctrl copies; a folder never goes into itself', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const beta = path.join(sandbox, 'beta');
    write(path.join(notes, 'drag-me.txt'), 'drag\n');
    write(path.join(notes, 'copy-me.txt'), 'copy\n');
    await sideOpen(page, notes);
    await expect(row(page, path.join(notes, 'drag-me.txt'))).toBeVisible();

    // Move (no Ctrl) onto beta's card, through the back button: it lights up, the effect is move, the file leaves notes.
    const moved = await drag(page, rowSel(path.join(notes, 'drag-me.txt')), rowSel(beta), false, true);
    expect(moved).toEqual({ accepted: true, effect: 'move', lit: true, litAfter: false });
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    expect(fs.readFileSync(path.join(beta, 'drag-me.txt'), 'utf8')).toBe('drag\n');
    expect(fs.existsSync(path.join(notes, 'drag-me.txt'))).toBe(false);
    await sideOpen(page, notes);
    await expect(row(page, path.join(notes, 'copy-me.txt'))).toBeVisible();
    await expect(row(page, path.join(notes, 'drag-me.txt'))).toHaveCount(0);

    // Ctrl at the drop: a copy, the source stays.
    const copied = await drag(page, rowSel(path.join(notes, 'copy-me.txt')), rowSel(beta), true, true);
    expect(copied.effect).toBe('copy');
    await expect(page.locator('#toast')).toHaveText('Copied 1 item');
    expect(fs.readFileSync(path.join(beta, 'copy-me.txt'), 'utf8')).toBe('copy\n');
    expect(fs.existsSync(path.join(notes, 'copy-me.txt'))).toBe(true);

    // Onto the cards' empty space: the sidebar's own folder.
    await sideOpen(page, notes);
    const toRoot = await drag(page, rowSel(path.join(notes, 'copy-me.txt')), '#deck-list', false, true);
    expect(toRoot.accepted && toRoot.lit).toBe(true);
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    expect(fs.existsSync(path.join(sandbox, 'copy-me.txt'))).toBe(true);
    await sideCards(page);
    await expect(row(page, path.join(sandbox, 'copy-me.txt'))).toBeVisible();

    // A folder into itself or its own subfolder: refused, nothing moves.
    write(path.join(notes, 'inner', 'x.txt'), 'x\n');
    await sideOpen(page, notes);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    const self = await drag(page, rowSel(notes), rowSel(notes));
    expect(self).toMatchObject({ effect: 'none', lit: false });
    const sub = await drag(page, rowSel(notes), rowSel(path.join(notes, 'inner')));
    expect(sub).toMatchObject({ effect: 'none', lit: false });
    expect(fs.existsSync(path.join(notes, 'todo.md'))).toBe(true);
    expect(fs.existsSync(path.join(notes, 'inner', 'notes'))).toBe(false);
    // Into the folder it is already in (its card, or the drawer's own empty space): nothing to move.
    const same = await drag(page, rowSel(path.join(notes, 'todo.md')), rowSel(notes));
    expect(same.effect).toBe('none');
    expect((await drag(page, rowSel(path.join(notes, 'todo.md')), '#tree')).effect).toBe('none');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a file open in a window follows it when it moves', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const alpha = path.join(sandbox, 'alpha');
    write(path.join(notes, 'open-me.md'), '# open\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await row(page, path.join(notes, 'open-me.md')).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'open-me.md' });
    await expect(tile).toBeVisible();
    await drag(page, rowSel(path.join(notes, 'open-me.md')), rowSel(alpha));
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    await expect(tile.locator('.path bdi')).toHaveText(path.join(alpha, 'open-me.md'));
    await tile.locator('.l-close').click();
    expect(app.consoleErrors).toEqual([]);
  });

  test('Delete asks first, then sends the selected item to the Recycle Bin', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const name = 'helm-e2e-bin-' + Date.now() + '.txt';
    write(path.join(notes, name), 'bin\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await pick(page, path.join(notes, name));
    // Escape (Cancel) keeps it
    await page.keyboard.press('Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText(`Move ${name} to the Recycle Bin?`);
    await expect(dlg.getByRole('button', { name: 'Delete', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(fs.existsSync(path.join(notes, name))).toBe(true);
    // Enter (Delete) recycles it
    await pick(page, path.join(notes, name));
    await page.keyboard.press('Delete');
    await expect(dlg.getByRole('button', { name: 'Delete', exact: true })).toBeFocused();
    await page.waitForTimeout(200); // a dialog ignores keys in its first 150 ms
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toHaveText(`Moved ${name} to the Recycle Bin`);
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(fs.existsSync(path.join(notes, name))).toBe(false);
    await expect(row(page, path.join(notes, name))).toHaveCount(0);
    // It is in the Recycle Bin (then taken out of it, so the test leaves nothing there).
    expect(takeFromRecycleBin(notes, name.replace('.txt', ''))).toBe(1);

    // A folder from the right-click menu.
    const dir = path.join(notes, 'helm-e2e-bindir-' + Date.now());
    write(path.join(dir, 'in.txt'), 'in\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await row(page, dir).click({ button: 'right' });
    await menuItem(page, 'Delete').click();
    await expect(dlg).toContainText(`Move ${path.basename(dir)} to the Recycle Bin?`);
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('#toast')).toHaveText(`Moved ${path.basename(dir)} to the Recycle Bin`);
    expect(fs.existsSync(dir)).toBe(false);
    expect(takeFromRecycleBin(notes, path.basename(dir))).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Shift+Delete asks, then deletes for good; Cancel keeps it', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const name = 'helm-e2e-gone-' + Date.now() + '.txt';
    write(path.join(notes, name), 'gone\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await pick(page, path.join(notes, name));
    await page.keyboard.press('Shift+Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText(`Delete ${name} permanently?`);
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(path.join(notes, name))).toBe(true);

    await pick(page, path.join(notes, name));
    await page.keyboard.press('Shift+Delete');
    await page.locator('.dlg.on').getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.locator('#toast')).toHaveText(`Deleted ${name}`);
    expect(fs.existsSync(path.join(notes, name))).toBe(false);
    expect(takeFromRecycleBin(notes, name.replace('.txt', ''))).toBe(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('deleting a file open with unsaved edits asks first, then closes its window', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const p = path.join(notes, 'edited.txt');
    write(p, 'old\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await row(page, p).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'edited.txt' });
    await tile.locator('textarea').click();
    await typeText(page, 'more ');
    await pick(page, p);
    await page.keyboard.press('Delete');
    const dlg = page.locator('.dlg.on');
    // first the confirm, then the unsaved changes
    await expect(dlg).toContainText('Move edited.txt to the Recycle Bin?');
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(dlg).toContainText('edited.txt has unsaved changes');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(p)).toBe(true);
    await pick(page, p);
    await page.keyboard.press('Shift+Delete');
    await expect(page.locator('.dlg.on')).toContainText('Unsaved changes in it are lost too');
    await page.locator('.dlg.on').getByRole('button', { name: 'Delete permanently' }).click();
    await expect(tile).toHaveCount(0);
    expect(fs.existsSync(p)).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('F2 renames in place; Escape keeps the name; a bad or taken name says why', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const p = path.join(notes, 'name-me.md');
    write(p, '# name\n');
    write(path.join(notes, 'taken.md'), 'taken\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    // Open in a window: it follows the rename.
    await row(page, p).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'name-me.md' });
    await expect(tile).toBeVisible();

    await pick(page, p);
    await page.keyboard.press('F2');
    const input = row(page, p).locator('input.ren');
    await expect(input).toBeFocused();
    // The name without its extension is selected, as in Explorer.
    expect(await input.evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([0, 'name-me'.length]);
    await typeText(page, 'nope');
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    expect(fs.existsSync(p)).toBe(true);

    await pick(page, p);
    await page.keyboard.press('F2');
    await typeText(page, 'taken');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toHaveText('taken.md is already there');
    await expect(row(page, p).locator('input.ren')).toBeFocused(); // still open to fix
    await page.keyboard.press('Control+a');
    await typeText(page, 'bad|name.md');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toContainText('cannot contain');
    await page.keyboard.press('Control+a');
    await typeText(page, 'renamed.md');
    await page.keyboard.press('Enter');
    const np = path.join(notes, 'renamed.md');
    await expect(row(page, np)).toBeVisible();
    await expect(row(page, np)).toHaveClass(/\bsel\b/);
    expect(fs.readFileSync(np, 'utf8')).toBe('# name\n');
    expect(fs.existsSync(p)).toBe(false);
    const moved = page.locator('section.tile.k-file', { hasText: 'renamed.md' });
    await expect(moved.locator('.path bdi')).toHaveText(np);
    await expect(moved.locator('.bar b')).toHaveText('renamed.md');
    await expect(tile).toHaveCount(0);

    // The right-click Rename works on folders too (a card).
    await sideCards(page);
    await row(page, path.join(sandbox, 'beta')).click({ button: 'right' });
    await menuItem(page, 'Rename').click();
    await typeText(page, 'beta2');
    await page.keyboard.press('Enter');
    await expect(row(page, path.join(sandbox, 'beta2'))).toBeVisible();
    expect(fs.existsSync(path.join(sandbox, 'beta2', 'index.html'))).toBe(true);
    await moved.locator('.l-close').click();
    expect(app.consoleErrors).toEqual([]);
  });

  test('New file makes an empty "New file" and starts naming it, in a folder and in the sidebar root', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    // a card's menu: the drawer steps into the folder to name the new file
    await sideCards(page);
    await row(page, notes).click({ button: 'right' });
    await menuItem(page, 'New file').click();
    const nf = path.join(notes, 'New file');
    await expect(row(page, nf).locator('input.ren')).toBeFocused();
    expect(fs.statSync(nf).isFile()).toBe(true);
    expect(fs.statSync(nf).size).toBe(0);
    // no extension, so the whole name is selected and the typed one replaces it, extension and all
    await typeText(page, 'todo.md');
    await page.keyboard.press('Enter');
    await expect(row(page, path.join(notes, 'todo.md'))).toBeVisible();
    expect(fs.statSync(path.join(notes, 'todo.md')).isFile()).toBe(true);

    // Empty space under the cards: the root.
    await page.keyboard.press('Escape');
    await sideCards(page);
    const tree = (await page.locator('#deck-list').boundingBox())!;
    await page.mouse.click(tree.x + 3, tree.y + tree.height - 4, { button: 'right' });
    await menuItem(page, 'New file').click();
    await expect(row(page, path.join(sandbox, 'New file')).locator('input.ren')).toBeFocused();
    await page.keyboard.press('Escape');
    expect(fs.statSync(path.join(sandbox, 'New file')).isFile()).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('New folder makes "New folder" and starts naming it, in a folder and in the sidebar root', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    await sideCards(page);
    await row(page, notes).click({ button: 'right' });
    await menuItem(page, 'New folder').click();
    const nf = path.join(notes, 'New folder');
    await expect(row(page, nf).locator('input.ren')).toBeFocused();
    expect(fs.statSync(nf).isDirectory()).toBe(true);
    await typeText(page, 'made');
    await page.keyboard.press('Enter');
    await expect(row(page, path.join(notes, 'made'))).toBeVisible();
    expect(fs.statSync(path.join(notes, 'made')).isDirectory()).toBe(true);

    // Empty space under the cards: the root. Escape keeps the name "New folder" (a new card).
    await sideCards(page);
    const tree = (await page.locator('#deck-list').boundingBox())!;
    await page.mouse.click(tree.x + 3, tree.y + tree.height - 4, { button: 'right' });
    await expect(page.locator('.menu.on .hd').first()).toHaveText('Open in ' + path.basename(sandbox));
    await menuItem(page, 'New folder').click();
    await expect(row(page, path.join(sandbox, 'New folder')).locator('input.ren')).toBeFocused();
    await page.keyboard.press('Escape');
    expect(fs.statSync(path.join(sandbox, 'New folder')).isDirectory()).toBe(true);
    // Ctrl+Shift+N on a selected folder (a card): the next free name, named in its drawer.
    await sideCards(page);
    await pick(page, notes);
    await page.keyboard.press('Control+Shift+N');
    await expect(row(page, path.join(notes, 'New folder')).locator('input.ren')).toBeFocused();
    await page.keyboard.press('Enter');
    expect(fs.existsSync(path.join(notes, 'New folder'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a file another program holds: the failure says which program', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const p = path.join(notes, 'held.txt');
    write(p, 'held\n');
    await sideOpen(page, notes);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    const holder = await holdOpen(p);
    try {
      await pick(page, p);
      await page.keyboard.press('Delete');
      await page.locator('.dlg.on').getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.locator('#toast')).toHaveText(new RegExp(`^held\\.txt is in use by: .*powershell\\.exe \\(${holder.pid}\\)`), { timeout: 20_000 });
      expect(fs.existsSync(p)).toBe(true);
      await pick(page, p);
      await page.keyboard.press('F2');
      await typeText(page, 'held2');
      await page.keyboard.press('Enter');
      await expect(page.locator('#toast')).toHaveText(new RegExp(`^held\\.txt is in use by: .*powershell\\.exe \\(${holder.pid}\\)`));
      await page.keyboard.press('Escape');
      expect(fs.existsSync(p)).toBe(true);
    } finally {
      holder.stdin!.end();
      await new Promise((r) => holder.on('exit', r));
    }
    // Nothing of it ended up in the Recycle Bin.
    expect(takeFromRecycleBin(notes, 'held')).toBe(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('changes made outside Helm show in the sidebar when Helm comes back, in place', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    await sideOpen(page, notes);
    await expect(row(page, path.join(notes, 'todo.md'))).toBeVisible();
    // Mark the rows, select one and give it the focus, then sync with nothing changed: the very same rows stay.
    await row(page, path.join(notes, 'todo.md')).click();
    await pick(page, path.join(notes, 'todo.md'));
    const n = await page.evaluate(() => {
      document.querySelectorAll('#tree .row').forEach((r: any) => (r.__mark = 1));
      return document.querySelectorAll('#tree .row').length;
    });
    const scroll = await page.evaluate(() => document.getElementById('tree')!.scrollTop);
    await page.evaluate(() => (globalThis as any).eval('syncListings')());
    expect(await page.evaluate(() => [...document.querySelectorAll('#tree .row')].every((r: any) => r.__mark === 1))).toBe(true);
    expect(await page.evaluate(() => document.querySelectorAll('#tree .row').length)).toBe(n);
    await expect(row(page, path.join(notes, 'todo.md'))).toBeFocused();

    // A file added outside: Helm getting the focus back lists it; the other rows, the selection and focus stay.
    write(path.join(notes, 'from-outside.txt'), 'x\n');
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(row(page, path.join(notes, 'from-outside.txt'))).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => [...document.querySelectorAll('#tree .row')].filter((r: any) => r.__mark !== 1).length)).toBe(1);
    await expect(row(page, path.join(notes, 'todo.md'))).toHaveClass(/\bsel\b/);
    await expect(row(page, path.join(notes, 'todo.md'))).toBeFocused();
    expect(await page.evaluate(() => document.getElementById('tree')!.scrollTop)).toBe(scroll);
    fs.rmSync(path.join(notes, 'from-outside.txt'));
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(row(page, path.join(notes, 'from-outside.txt'))).toHaveCount(0, { timeout: 10_000 });
    expect(app.consoleErrors).toEqual([]);
  });

  test('a drag that never ended (its row was replaced) cannot move anything later', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const beta = path.join(sandbox, 'beta2');
    const stale = path.join(notes, 'stale.txt');
    write(stale, 'stale\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    const r = await page.evaluate(
      ([from, to]) => {
        const tree = document.getElementById('tree')!;
        // A drag starts on a row, and the row is replaced before its dragend (a re-listing): no dragend ever comes.
        document.querySelector(from)!.dispatchEvent(new DragEvent('dragstart', { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true }));
        // Then files from Explorer are dragged over a folder: not a sidebar drag.
        const files = new DataTransfer();
        files.items.add(new File(['x'], 'report.txt', { type: 'text/plain' }));
        const target = document.querySelector(to)!;
        const over = new DragEvent('dragover', { dataTransfer: files, bubbles: true, cancelable: true });
        target.dispatchEvent(over);
        const lit = !!document.querySelector('#side-full .over') || tree.classList.contains('over');
        target.dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }));
        return { lit, left: (globalThis as any).eval('sideDrag') };
      },
      [rowSel(stale), rowSel(beta)] as const,
    );
    await page.waitForTimeout(500);
    expect(r.lit).toBe(false);
    expect(await page.evaluate(() => (globalThis as any).eval('sideDrag'))).toBe(null);
    expect(fs.existsSync(stale)).toBe(true);
    expect(fs.existsSync(path.join(beta, 'stale.txt'))).toBe(false);
    // A drop always moves what its own drag carries, never a remembered one.
    const todo = path.join(notes, 'todo.md');
    await page.evaluate(
      ([from, to, carried]) => {
        document.querySelector(from)!.dispatchEvent(new DragEvent('dragstart', { dataTransfer: new DataTransfer(), bubbles: true }));
        const dt = new DataTransfer();
        dt.setData('application/x-canvas-path', carried as string);
        dt.setData('application/x-canvas-dir', '0');
        const t = document.querySelector(to)!;
        t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
        t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      },
      [rowSel(todo), rowSel(beta), stale] as const,
    );
    await expect.poll(() => fs.existsSync(path.join(beta, 'stale.txt'))).toBe(true);
    expect(fs.existsSync(todo)).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a drag cancelled after its row went away ends after a second, and is picked up again if it comes back', async ({ app, sandbox }) => {
    const { page } = app;
    const todo = path.join(sandbox, 'notes', 'todo.md');
    await sideOpen(page, path.join(sandbox, 'notes'));
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), path.join(sandbox, 'notes'));
    await expect(row(page, todo)).toHaveCount(1);
    // A drag starts and never ends where the page can see it (Escape after its row was re-listed away).
    await page.evaluate((sel) => {
      (globalThis as any).__dt = new DataTransfer();
      document.querySelector(sel)!.dispatchEvent(new DragEvent('dragstart', { dataTransfer: (globalThis as any).__dt, bubbles: true, cancelable: true }));
    }, rowSel(todo));
    expect(await page.evaluate(() => !!(globalThis as any).eval('sideDrag'))).toBe(true);
    // no dragover anywhere for a second: the drag is over, so the listing sync runs again
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('sideDrag')), { timeout: 3_000 }).toBe(null);
    // the same drag back over Helm (it was only outside the window): picked up again
    await page.evaluate(() => {
      document.getElementById('tree')!.dispatchEvent(new DragEvent('dragover', { dataTransfer: (globalThis as any).__dt, bubbles: true, cancelable: true }));
    });
    expect(await page.evaluate(() => (globalThis as any).eval('sideDrag')?.path)).toBe(todo);
    // and a dragend ends it for good
    await page.evaluate(() => document.dispatchEvent(new DragEvent('dragend', { bubbles: true })));
    expect(await page.evaluate(() => (globalThis as any).eval('sideDrag'))).toBe(null);
    expect(app.consoleErrors).toEqual([]);
  });

  test("a drop on a card's foot goes into that card's folder, not the root", async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    write(path.join(sandbox, 'indent-me.txt'), 'i\n');
    await sideCards(page);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), sandbox);
    await expect(row(page, path.join(sandbox, 'indent-me.txt'))).toBeVisible();
    const r = await drag(page, rowSel(path.join(sandbox, 'indent-me.txt')), `${rowSel(notes)} .pcard-foot`);
    expect(r.accepted).toBe(true);
    await expect.poll(() => fs.existsSync(path.join(notes, 'indent-me.txt'))).toBe(true);
    expect(fs.existsSync(path.join(sandbox, 'indent-me.txt'))).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('holding Delete asks once and recycles one item; an item being worked on is not touched twice', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const a = path.join(notes, 'hold-a.txt');
    const b = path.join(notes, 'hold-b.txt');
    write(a, 'a\n');
    write(b, 'b\n');
    await sideOpen(page, notes);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await row(page, a).click();
    await pick(page, a);
    // The click's peek opens a moment later; it closes with the delete too.
    await expect(page.locator('.peek.on[aria-label="Preview of hold-a.txt"]')).toHaveCount(1);
    await pick(page, a);
    await page.keyboard.down('Delete');
    await page.keyboard.down('Delete'); // repeats while held
    await page.keyboard.down('Delete');
    await page.keyboard.up('Delete');
    await expect(page.locator('.dlg.on')).toHaveCount(1);
    await expect(page.locator('.dlg.on')).toContainText('Move hold-a.txt to the Recycle Bin?');
    await page.waitForTimeout(200); // a dialog ignores keys in its first 150 ms
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toHaveText('Moved hold-a.txt to the Recycle Bin');
    await expect(page.locator('.peek.on')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(fs.existsSync(a)).toBe(false);
    expect(fs.existsSync(b)).toBe(true);
    expect(takeFromRecycleBin(notes, 'hold-a')).toBe(1);
    // Two deletes of one item at once: the second is refused while the first runs (asking counts as running).
    const said = await page.evaluate(async (p) => {
      const del = (globalThis as any).eval('deleteItem');
      (globalThis as any).__first = del(p, false);
      await del(p, false);
      return document.getElementById('toast')!.textContent;
    }, b);
    expect(said).toBe('hold-b.txt is busy right now. Try again when it is done');
    await page.locator('.dlg.on').getByRole('button', { name: 'Delete', exact: true }).click();
    await page.evaluate(() => (globalThis as any).__first);
    await expect(page.locator('#toast')).toHaveText('Moved hold-b.txt to the Recycle Bin');
    expect(takeFromRecycleBin(notes, 'hold-b')).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Delete and F2 do nothing to files from a terminal or an editor; in the rename field Delete edits the text', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const p = path.join(notes, 'guard.txt');
    write(p, 'guard\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    // Selected in the sidebar (without the peek a click opens).
    await page.evaluate((x) => (globalThis as any).eval('selectRow')(x), p);
    // In a terminal.
    await page.locator('section.tile.k-term .term').first().click();
    await page.keyboard.press('Delete');
    await page.keyboard.press('F2');
    // In a file editor.
    await row(page, p).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'guard.txt' });
    await tile.locator('textarea').click();
    await page.keyboard.press('Delete');
    await page.keyboard.press('F2');
    await page.keyboard.press('Shift+Delete');
    await page.waitForTimeout(400);
    expect(fs.existsSync(p)).toBe(true);
    await expect(page.locator('.dlg.on')).toHaveCount(0);
    await expect(page.locator('#side-full input.ren')).toHaveCount(0);
    // In the rename field, Delete deletes a character of the name, not the file.
    await pick(page, p);
    await page.keyboard.press('F2');
    await page.keyboard.press('Home');
    await page.keyboard.press('Delete');
    await expect(row(page, p).locator('input.ren')).toHaveValue('uard.txt');
    await page.keyboard.press('Escape');
    expect(fs.existsSync(p)).toBe(true);
    await tile.locator('.l-close').click();
    const dlg = page.locator('.dlg.on');
    if (await dlg.count()) await dlg.getByRole('button', { name: /Don.t save/ }).click();
    expect(app.consoleErrors).toEqual([]);
  });

  test('deleting a folder that holds a file with unsaved edits asks first', async ({ app, sandbox }) => {
    const { page } = app;
    const dir = path.join(sandbox, 'notes', 'with-unsaved');
    const f = path.join(dir, 'draft.txt');
    write(f, 'draft\n');
    await sideOpen(page, dir);
    await row(page, f).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'draft.txt' });
    await tile.locator('textarea').click();
    await typeText(page, 'more ');
    await sideOpen(page, path.join(sandbox, 'notes'));
    await pick(page, dir);
    await page.keyboard.press('Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Move with-unsaved to the Recycle Bin?');
    await page.waitForTimeout(200); // a dialog ignores keys in its first 150 ms
    await page.keyboard.press('Enter');
    await expect(dlg).toContainText('Unsaved changes in with-unsaved');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(f)).toBe(true);
    await pick(page, dir);
    await page.keyboard.press('Delete');
    await expect(dlg).toContainText('Move with-unsaved to the Recycle Bin?');
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(dlg).toContainText('Unsaved changes in with-unsaved');
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('#toast')).toHaveText('Moved with-unsaved to the Recycle Bin');
    await expect(tile).toHaveCount(0);
    expect(takeFromRecycleBin(path.join(sandbox, 'notes'), 'with-unsaved')).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });

  test('renaming a folder: windows inside follow it without losing edits, its rows are there under the new name, a project follows', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    const src = path.join(alpha, 'src');
    await sideOpen(page, src);
    await row(page, path.join(src, 'app.js')).dblclick();
    const tile = page.locator('section.tile.k-file', { hasText: 'app.js' });
    const ta = tile.locator('textarea');
    await ta.click();
    await page.keyboard.press('End');
    await typeText(page, '// typed');
    await ta.evaluate((t: any) => (t.__mark = 1));
    await sideCards(page);
    await pick(page, alpha);
    await page.keyboard.press('F2');
    await typeText(page, 'alpha-renamed');
    await page.keyboard.press('Enter');
    const na = path.join(sandbox, 'alpha-renamed');
    await expect(row(page, na)).toBeVisible();
    expect(fs.existsSync(path.join(na, 'src', 'app.js'))).toBe(true);
    // The window points at the new place and is the same editor, with the typed text.
    await expect(tile.locator('.path bdi')).toHaveText(path.join(na, 'src', 'app.js'));
    expect(await ta.evaluate((t: any) => t.__mark === 1 && t.value.includes('// typed'))).toBe(true);
    // The folder's rows are there under the new name.
    await sideOpen(page, path.join(na, 'src'));
    await expect(row(page, path.join(na, 'src', 'app.js'))).toBeVisible();
    await sideCards(page);
    // The git project moved with it.
    const tops = await page.evaluate(() => [...(globalThis as any).eval('REPOS').values()].map((r: any) => r.top));
    expect(tops).toContain(na);
    expect(tops).not.toContain(alpha);
    await tile.locator('.l-close').click();
    await page.locator('.dlg.on').getByRole('button', { name: /Don.t save/ }).click();
    expect(app.consoleErrors).toEqual([]);
  });

  test('a case-only rename works for every letter (Ä.txt to ä.txt)', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const p = path.join(notes, 'Ä.txt');
    write(p, 'umlaut\n');
    await sideOpen(page, notes);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await pick(page, p);
    await page.keyboard.press('F2');
    await page.keyboard.press('Control+a');
    await typeText(page, 'ä.txt');
    await page.keyboard.press('Enter');
    await expect(row(page, path.join(notes, 'ä.txt'))).toBeVisible();
    expect(fs.readdirSync(notes)).toContain('ä.txt');
    expect(fs.readdirSync(notes)).not.toContain('Ä.txt');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a folder merged into the one in the drawer shows its new files at once', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const dest = path.join(notes, 'merge-me');
    // the source is a folder of the root (a card); the drawer shows the destination
    const src = path.join(sandbox, 'merge-me');
    write(path.join(dest, 'old.txt'), 'old\n');
    write(path.join(src, 'new.txt'), 'new\n');
    // No listing sync during this test: only the paste itself may bring the new file into view.
    await page.evaluate(() => {
      const g = globalThis as any;
      g.__realSync = g.eval('syncListings');
      g.eval('syncListings=()=>{}');
    });
    try {
      await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), sandbox);
      await expect(page.locator(rowSel(src))).toHaveCount(1);
      await sideOpen(page, dest);
      await expect(row(page, path.join(dest, 'old.txt'))).toBeVisible();
      await drag(page, rowSel(src), rowSel(notes));
      const dlg = page.locator('.dlg.on');
      await expect(dlg).toContainText('merge-me is already in notes');
      await dlg.getByRole('button', { name: 'Merge' }).click();
      await expect.poll(() => fs.existsSync(path.join(dest, 'new.txt'))).toBe(true);
      // the open subfolder was listed again with the paste, in place: the old file and the merged one
      await expect(row(page, path.join(dest, 'new.txt'))).toBeVisible({ timeout: 3_000 });
      await expect(row(page, path.join(dest, 'old.txt'))).toBeVisible();
      expect(await page.evaluate(() => (globalThis as any).eval('deckLevelPath()'))).toBe(dest);
    } finally {
      await page.evaluate(() => (globalThis as any).eval('syncListings=globalThis.__realSync'));
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('a folder a terminal works in cannot be renamed, and the message says which terminal', async ({ app, sandbox }) => {
    const { page } = app;
    const dir = path.join(sandbox, 'notes', 'busy-dir');
    fs.mkdirSync(dir, { recursive: true });
    await sideOpen(page, path.join(sandbox, 'notes'));
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), path.join(sandbox, 'notes'));
    const count = await page.evaluate((d) => {
      (globalThis as any).eval('createTerm')({ cwd: d, x: 60, y: 60 });
      return (globalThis as any).eval('tiles').filter((t: any) => t.kind !== 'file').length;
    }, dir);
    // Wait until the shell runs there (it holds the folder).
    await expect
      .poll(() => page.evaluate(() => ((globalThis as any).eval('tiles').filter((t: any) => t.term).at(-1)?.term.buffer.active.getLine(0)?.translateToString(true) ?? '').length), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await page.waitForTimeout(1500);
    await pick(page, dir);
    await page.keyboard.press('F2');
    await typeText(page, 'busy-dir2');
    await page.keyboard.press('Enter');
    // named the way the bar names it: by its folder
    expect(count).toBeGreaterThan(0);
    await expect(page.locator('#toast')).toContainText('Terminal busy-dir is in this folder', { timeout: 15_000 });
    await page.keyboard.press('Escape');
    expect(fs.existsSync(dir)).toBe(true);
    await page.evaluate(() => {
      const ts = (globalThis as any).eval('tiles');
      (globalThis as any).eval('closeTile')(ts.filter((t: any) => t.term).at(-1));
    });
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('sidebar drag in the demo', { tag: ['@demo', '@sidebar'] }, () => {
  test('a folder-in-use note names every window working there, as the bar does', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const notes = await page.evaluate(() => {
      const g = globalThis as any;
      const root = g.eval('DEMO_ROOT');
      // the demo's third window works in styles; a second one joins it
      g.eval('createTerm')({ cwd: root + '/styles', x: 60, y: 60 });
      return [g.eval('termsNote')([root + '/styles']), g.eval('termsNote')([root + '/src']), g.eval('termsNote')([root + '/assets'])];
    });
    expect(notes).toEqual(['. Terminal styles and terminal styles are in this folder', '. Claude · src is in this folder', '']);
    expect(consoleErrors).toEqual([]);
  });

  test('a demo file dragged onto a folder moves there', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    const top: string = await page.evaluate(() => (globalThis as any).eval('DEMO_TOP'));
    const src = top + '/scripts/notes.md';
    const dest = top + '/orbit-api';
    await sideOpen(page, top + '/scripts');
    await expect(page.locator(sideRow(src))).toBeVisible();
    // onto orbit-api's card, through the spring-loaded back button as a person reaches the cards
    const r = await drag(page, rowSel(src), rowSel(dest), false, true);
    expect(r).toMatchObject({ accepted: true, effect: 'move', lit: true });
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    await sideOpen(page, top + '/scripts');
    await expect(page.locator(sideRow(src))).toHaveCount(0);
    await sideOpen(page, dest);
    await expect(page.locator(sideRow(dest + '/notes.md'))).toBeVisible();
    await sideCards(page);
    // A folder never goes into itself.
    const self = await drag(page, rowSel(dest), rowSel(dest));
    expect(self.effect).toBe('none');
    expect(consoleErrors).toEqual([]);
  });
});
