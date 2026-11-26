import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * The sidebar as a file manager, like Explorer: drag a file or folder onto a
 * folder to move it (Ctrl: copy), Delete to the Recycle Bin, Shift+Delete for
 * good after asking, F2 to rename, New folder, and "in use by" when a program
 * holds a file. Drags are dispatched DragEvents (real-mouse drags are a manual
 * check, docs/TODO.md). The clipboard side (Explorer copy, cut and paste) is in
 * clipboard.spec.ts, which owns the Windows clipboard during the run.
 */

const rowSel = (p: string) => `#tree .row[data-path="${p.replace(/\\/g, '\\\\')}"]`;
const row = (page: Page, p: string) => page.locator(rowSel(p));
const menuItem = (page: Page, label: string) => page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) });
const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

/** A sidebar drag from one row to a row (or to '#tree', the empty space), dropped with or without Ctrl. */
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
      const lit = b.classList.contains('over');
      const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, ctrlKey: !!ctrl });
      b.dispatchEvent(drop);
      a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      return { accepted: over.defaultPrevented, effect, lit, litAfter: !!document.querySelector('#tree .over, #tree.over') };
    },
    [from, to, ctrl] as const,
  );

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

test.describe('sidebar file actions in the app', { tag: '@app' }, () => {
  test('dragging a file onto a folder moves it; Ctrl copies; a folder never goes into itself', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const beta = path.join(sandbox, 'beta');
    write(path.join(notes, 'drag-me.txt'), 'drag\n');
    write(path.join(notes, 'copy-me.txt'), 'copy\n');
    await row(page, notes).click();
    await expect(row(page, path.join(notes, 'drag-me.txt'))).toBeVisible();

    // Move (no Ctrl): the folder row lights up, the effect is move, the file leaves notes.
    const moved = await drag(page, rowSel(path.join(notes, 'drag-me.txt')), rowSel(beta));
    expect(moved).toEqual({ accepted: true, effect: 'move', lit: true, litAfter: false });
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    expect(fs.readFileSync(path.join(beta, 'drag-me.txt'), 'utf8')).toBe('drag\n');
    expect(fs.existsSync(path.join(notes, 'drag-me.txt'))).toBe(false);
    await expect(row(page, path.join(notes, 'drag-me.txt'))).toHaveCount(0);
    await expect(row(page, path.join(beta, 'drag-me.txt'))).toBeVisible();

    // Ctrl at the drop: a copy, the source stays.
    const copied = await drag(page, rowSel(path.join(notes, 'copy-me.txt')), rowSel(beta), true);
    expect(copied.effect).toBe('copy');
    await expect(page.locator('#toast')).toHaveText('Copied 1 item');
    expect(fs.readFileSync(path.join(beta, 'copy-me.txt'), 'utf8')).toBe('copy\n');
    expect(fs.existsSync(path.join(notes, 'copy-me.txt'))).toBe(true);

    // Onto empty sidebar space: the sidebar's own folder.
    const toRoot = await drag(page, rowSel(path.join(notes, 'copy-me.txt')), '#tree');
    expect(toRoot.accepted && toRoot.lit).toBe(true);
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    expect(fs.existsSync(path.join(sandbox, 'copy-me.txt'))).toBe(true);
    await expect(row(page, path.join(sandbox, 'copy-me.txt'))).toBeVisible();

    // A folder into itself or its own subfolder: refused, nothing moves.
    write(path.join(notes, 'inner', 'x.txt'), 'x\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    const self = await drag(page, rowSel(notes), rowSel(notes));
    expect(self).toMatchObject({ effect: 'none', lit: false });
    const sub = await drag(page, rowSel(notes), rowSel(path.join(notes, 'inner')));
    expect(sub).toMatchObject({ effect: 'none', lit: false });
    expect(fs.existsSync(path.join(notes, 'todo.md'))).toBe(true);
    expect(fs.existsSync(path.join(notes, 'inner', 'notes'))).toBe(false);
    // Into the folder it is already in: nothing to move.
    const same = await drag(page, rowSel(path.join(notes, 'todo.md')), rowSel(notes));
    expect(same.effect).toBe('none');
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

  test('Delete sends the selected item to the Recycle Bin, with no question', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const name = 'helm-e2e-bin-' + Date.now() + '.txt';
    write(path.join(notes, name), 'bin\n');
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await row(page, path.join(notes, name)).focus();
    await page.keyboard.press('Delete');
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
    await row(page, path.join(notes, name)).focus();
    await page.keyboard.press('Shift+Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText(`Delete ${name} permanently?`);
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(path.join(notes, name))).toBe(true);

    await row(page, path.join(notes, name)).focus();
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
    await page.keyboard.type('more ');
    await row(page, p).focus();
    await page.keyboard.press('Delete');
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('edited.txt has unsaved changes');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(p)).toBe(true);
    await row(page, p).focus();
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

    await row(page, p).focus();
    await page.keyboard.press('F2');
    const input = row(page, p).locator('input.ren');
    await expect(input).toBeFocused();
    // The name without its extension is selected, as in Explorer.
    expect(await input.evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([0, 'name-me'.length]);
    await page.keyboard.type('nope');
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    expect(fs.existsSync(p)).toBe(true);

    await row(page, p).focus();
    await page.keyboard.press('F2');
    await page.keyboard.type('taken');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toHaveText('taken.md is already there');
    await expect(row(page, p).locator('input.ren')).toBeFocused(); // still open to fix
    await page.keyboard.press('Control+a');
    await page.keyboard.type('bad|name.md');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toContainText('cannot contain');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('renamed.md');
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

    // The right-click Rename works on folders too.
    await row(page, path.join(sandbox, 'beta')).click({ button: 'right' });
    await menuItem(page, 'Rename').click();
    await page.keyboard.type('beta2');
    await page.keyboard.press('Enter');
    await expect(row(page, path.join(sandbox, 'beta2'))).toBeVisible();
    expect(fs.existsSync(path.join(sandbox, 'beta2', 'index.html'))).toBe(true);
    await moved.locator('.l-close').click();
    expect(app.consoleErrors).toEqual([]);
  });

  test('New folder makes "New folder" and starts naming it, in a folder and in the sidebar root', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    await row(page, notes).click({ button: 'right' });
    await menuItem(page, 'New folder').click();
    const nf = path.join(notes, 'New folder');
    await expect(row(page, nf).locator('input.ren')).toBeFocused();
    expect(fs.statSync(nf).isDirectory()).toBe(true);
    await page.keyboard.type('made');
    await page.keyboard.press('Enter');
    await expect(row(page, path.join(notes, 'made'))).toBeVisible();
    expect(fs.statSync(path.join(notes, 'made')).isDirectory()).toBe(true);

    // Empty sidebar space: the root. Escape keeps the name "New folder".
    // The tree's own padding, left of the rows: empty space.
    const tree = (await page.locator('#tree').boundingBox())!;
    await page.mouse.click(tree.x + 3, tree.y + tree.height - 4, { button: 'right' });
    await expect(page.locator('.menu.on .hd').first()).toHaveText('Open in ' + path.basename(sandbox));
    await menuItem(page, 'New folder').click();
    await expect(row(page, path.join(sandbox, 'New folder')).locator('input.ren')).toBeFocused();
    await page.keyboard.press('Escape');
    expect(fs.statSync(path.join(sandbox, 'New folder')).isDirectory()).toBe(true);
    // Ctrl+Shift+N on a selected folder: the next free name.
    await row(page, notes).focus();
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
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    const holder = await holdOpen(p);
    try {
      await row(page, p).focus();
      await page.keyboard.press('Delete');
      await expect(page.locator('#toast')).toHaveText(new RegExp(`^held\\.txt is in use by: .*powershell\\.exe \\(${holder.pid}\\)`), { timeout: 20_000 });
      expect(fs.existsSync(p)).toBe(true);
      await row(page, p).focus();
      await page.keyboard.press('F2');
      await page.keyboard.type('held2');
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

  test('changes made outside Helm show in the sidebar', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    await expect(row(page, path.join(notes, 'todo.md'))).toBeVisible();
    write(path.join(notes, 'from-outside.txt'), 'x\n');
    await expect(row(page, path.join(notes, 'from-outside.txt'))).toBeVisible({ timeout: 15_000 });
    fs.rmSync(path.join(notes, 'from-outside.txt'));
    await expect(row(page, path.join(notes, 'from-outside.txt'))).toHaveCount(0, { timeout: 15_000 });
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('sidebar drag in the demo', { tag: '@demo' }, () => {
  test('a demo file dragged onto a folder moves there', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    const top: string = await page.evaluate(() => (globalThis as any).eval('DEMO_TOP'));
    const src = top + '/scripts/notes.md';
    const dest = top + '/orbit-api';
    await page.locator(rowSel(top + '/scripts')).click();
    await expect(page.locator(rowSel(src))).toBeVisible();
    const r = await drag(page, rowSel(src), rowSel(dest));
    expect(r).toMatchObject({ accepted: true, effect: 'move', lit: true });
    await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    await expect(page.locator(rowSel(src))).toHaveCount(0);
    await expect(page.locator(rowSel(dest + '/notes.md'))).toBeVisible();
    // A folder never goes into itself.
    const self = await drag(page, rowSel(dest), rowSel(dest));
    expect(self.effect).toBe('none');
    expect(consoleErrors).toEqual([]);
  });
});
