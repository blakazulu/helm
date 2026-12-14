import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards, sideOpen, sideRow } from '../fixtures/deck';
import {
  ClipKeeper,
  clearClip,
  getClipFiles,
  getClipImageAndHtml,
  setClipFiles,
  setClipImage,
  setClipImageAndHtml,
  setClipText,
} from '../fixtures/clipboard';
import { ExplorerVerb } from '../fixtures/explorer';

/**
 * The Explorer clipboard in the Tauri app: files copied or cut in Explorer paste
 * into a sidebar folder, sidebar items go to the clipboard for Explorer, name
 * clashes ask, a folder is never pasted into itself, and files on the clipboard
 * paste into a terminal as quoted paths. The Windows clipboard is shared with
 * the user, so all of it (text, images, HTML, files...) is kept by a helper
 * process before and put back after.
 * Pasting inside Explorer's own window stays a manual check.
 */

/** A row or card in the Fleet Deck's showing view (cards for the root, the drawer for one folder). */
const row = (page: Page, p: string) => page.locator(sideRow(p));
/** Selects a row alone and gives it the focus (the sidebar keys act on the selection, never on focus alone). */
const pick = async (page: Page, p: string) => {
  await page.evaluate((x) => (globalThis as any).eval('selectRow')(x), p);
  await row(page, p).focus();
};
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const clipRead = (page: Page) => read<{ paths: string[]; cut: boolean }>(page, 'desktop.helm.clipRead()');
const menuItem = (page: Page, label: string) => page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) });

const termText = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
    if (!t) return '';
    const b = t.term.buffer.active;
    const out: string[] = [];
    for (let y = 0; y < b.length; y++) {
      const line = b.getLine(y);
      if (!line) continue;
      if (line.isWrapped && out.length) out[out.length - 1] += line.translateToString(true);
      else out.push(line.translateToString(true));
    }
    return out.join('\n');
  }, i);

/** Everyone may not write or delete in `dir` (a read-only destination); `allow` undoes it. */
const icacls = (...args: string[]) => execFileSync('icacls', args, { stdio: 'pipe', windowsHide: true });
const deny = (dir: string) => icacls(dir, '/deny', '*S-1-1-0:(OI)(CI)(W,D,DC)');
const allow = (dir: string) => icacls(dir, '/remove:d', '*S-1-1-0', '/T', '/C', '/Q');

const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

let keeper: ClipKeeper;
/** Files "in Explorer": a folder outside the sandbox. */
let outside: string;
const denied: string[] = [];

test.describe.configure({ mode: 'serial' });

test.describe('Explorer clipboard', { tag: ['@app', '@clipboard', '@sidebar'] }, () => {
  test.beforeAll(async () => {
    keeper = await ClipKeeper.start();
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'helm-e2e-clip-'));
  });
  test.afterAll(async () => {
    for (const d of denied) {
      try {
        allow(d);
      } catch {
        // already gone
      }
    }
    await keeper.restore();
    fs.rmSync(outside, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  test('files copied in Explorer paste into a selected folder with Ctrl+V; the originals stay', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const src = [path.join(outside, 'one.txt'), path.join(outside, 'my notes.txt'), path.join(outside, 'pics')];
    write(src[0], 'one\n');
    write(src[1], 'two\n');
    write(path.join(src[2], 'deep', 'a.txt'), 'a\n');
    setClipFiles(src);
    // The drawer shows notes; with nothing selected, the keys act on the folder it shows while the sidebar has the focus.
    await sideOpen(page, notes);
    await read(page, 'selectRow(null)');
    await page.locator('#tree').focus();
    await expect(row(page, path.join(notes, 'todo.md'))).toBeVisible();
    await page.keyboard.press('Control+v');
    await expect(page.locator('#toast')).toHaveText('Copied 3 items');
    expect(fs.readFileSync(path.join(notes, 'one.txt'), 'utf8')).toBe('one\n');
    expect(fs.readFileSync(path.join(notes, 'my notes.txt'), 'utf8')).toBe('two\n');
    expect(fs.readFileSync(path.join(notes, 'pics', 'deep', 'a.txt'), 'utf8')).toBe('a\n');
    for (const s of src) expect(fs.existsSync(s)).toBe(true);
    // The folder lists the pasted files, and stays open.
    await expect(row(page, path.join(notes, 'my notes.txt'))).toBeVisible();
    await expect(row(page, path.join(notes, 'pics'))).toBeVisible();
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('files cut in Explorer move with right-click Paste, and leave the clipboard', async ({ app, sandbox }) => {
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    const src = [path.join(outside, 'cut-me.txt'), path.join(outside, 'cut-folder')];
    write(src[0], 'cut\n');
    write(path.join(src[1], 'inner.txt'), 'inner\n');
    setClipFiles(src, true);
    expect(await clipRead(page)).toEqual({ paths: src, cut: true });
    await row(page, beta).click({ button: 'right' });
    await expect(menuItem(page, 'Paste')).toContainText('2 items');
    await menuItem(page, 'Paste').click();
    await expect(page.locator('#toast')).toHaveText('Moved 2 items');
    expect(fs.readFileSync(path.join(beta, 'cut-me.txt'), 'utf8')).toBe('cut\n');
    expect(fs.readFileSync(path.join(beta, 'cut-folder', 'inner.txt'), 'utf8')).toBe('inner\n');
    for (const s of src) expect(fs.existsSync(s)).toBe(false);
    // Like Explorer: moved files leave the clipboard, and Paste is gone from the menu.
    await expect.poll(async () => (await clipRead(page)).paths.length).toBe(0);
    await row(page, beta).click({ button: 'right' });
    await expect(menuItem(page, 'Copy')).toBeVisible();
    await expect(menuItem(page, 'Paste')).toBeDisabled();
    await page.keyboard.press('Escape');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Copy and Cut put sidebar items on the clipboard for Explorer', async ({ app, sandbox }) => {
    const { page } = app;
    const readme = path.join(sandbox, 'alpha', 'README.md');
    const todo = path.join(sandbox, 'notes', 'todo.md');
    await sideOpen(page, path.join(sandbox, 'alpha'));
    await row(page, readme).click({ button: 'right' });
    await menuItem(page, 'Copy').click();
    await expect(page.locator('#toast')).toHaveText('Copied README.md');
    expect(await clipRead(page)).toEqual({ paths: [readme], cut: false });
    expect(getClipFiles()).toEqual({ paths: [readme], cut: false });

    // Ctrl+X on the selected sidebar row (it has the focus).
    await sideOpen(page, path.join(sandbox, 'notes'));
    await pick(page, todo);
    await page.keyboard.press('Control+x');
    await expect(page.locator('#toast')).toHaveText('Cut todo.md');
    expect(await clipRead(page)).toEqual({ paths: [todo], cut: true });
    expect(getClipFiles()).toEqual({ paths: [todo], cut: true });

    // Ctrl+C on a selected folder (a card: a click would step into it).
    await sideCards(page);
    await pick(page, path.join(sandbox, 'beta'));
    await page.keyboard.press('Control+c');
    expect(await clipRead(page)).toEqual({ paths: [path.join(sandbox, 'beta')], cut: false });
    expect(app.consoleErrors).toEqual([]);
  });

  test('Copy and Cut of many selected rows put them all on the clipboard; Paste still goes into one folder', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const beta = path.join(sandbox, 'beta');
    const many = ['many-1.txt', 'many-2.txt', 'many-3.txt'].map((n) => path.join(notes, n));
    for (const p of many) write(p, path.basename(p) + '\n');
    await sideOpen(page, notes);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);
    await expect(row(page, many[2])).toBeVisible();
    await read(page, 'selectRow(null)');
    // Ctrl+click two, Ctrl+C: both, in the sidebar's order
    await row(page, many[1]).click({ modifiers: ['Control'] });
    await row(page, many[0]).click({ modifiers: ['Control'] });
    await page.keyboard.press('Control+c');
    await expect(page.locator('#toast')).toHaveText('Copied 2 items');
    expect(await clipRead(page)).toEqual({ paths: [many[0], many[1]], cut: false });
    expect(getClipFiles()).toEqual({ paths: [many[0], many[1]], cut: false });
    // the right-click menu of a selection of three: Cut
    await row(page, many[2]).click({ modifiers: ['Control'] });
    await row(page, many[1]).click({ button: 'right' });
    await expect(page.locator('.menu.on .hd').first()).toHaveText('3 items');
    await menuItem(page, 'Cut').click();
    await expect(page.locator('#toast')).toHaveText('Cut 3 items');
    expect(await clipRead(page)).toEqual({ paths: many, cut: true });
    // Paste into one folder (the selected card): all three move there
    await sideCards(page);
    await pick(page, beta);
    await page.keyboard.press('Control+v');
    await expect(page.locator('#toast')).toHaveText('Moved 3 items');
    for (const p of many) {
      expect(fs.existsSync(p)).toBe(false);
      expect(fs.readFileSync(path.join(beta, path.basename(p)), 'utf8')).toBe(path.basename(p) + '\n');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('Ctrl+V pastes into a highlighted folder only, never into a folder that only has the focus', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const beta = path.join(sandbox, 'beta');
    const src = path.join(outside, 'target-check.txt');
    write(src, 't\n');
    setClipFiles([src]);
    await read(page, 'selectRow(null)');
    // notes and beta selected, then beta Ctrl+clicked out: beta keeps the focus, the paste goes into notes
    await row(page, notes).click({ modifiers: ['Control'] });
    await row(page, beta).click({ modifiers: ['Control'] });
    await row(page, beta).click({ modifiers: ['Control'] });
    await expect(row(page, beta)).toBeFocused();
    await page.keyboard.press('Control+v');
    await expect.poll(() => fs.existsSync(path.join(notes, 'target-check.txt'))).toBe(true);
    expect(fs.existsSync(path.join(beta, 'target-check.txt'))).toBe(false);
    // nothing selected any more (notes Ctrl+clicked out too): the sidebar's own folder
    await row(page, notes).click({ modifiers: ['Control'] });
    await expect(row(page, notes)).toBeFocused();
    await page.keyboard.press('Control+v');
    await expect.poll(() => fs.existsSync(path.join(sandbox, 'target-check.txt'))).toBe(true);
    expect(fs.existsSync(path.join(beta, 'target-check.txt'))).toBe(false);
    // Ctrl+Down moves the focus only: no row becomes the lead
    await read(page, `selectRow(null)`);
    await row(page, notes).focus();
    await page.keyboard.press('Control+ArrowDown');
    expect(await read<string | null>(page, 'selPath')).toBe(null);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a clash asks Replace, Keep both or Skip, and each answer does what it says', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const one = path.join(outside, 'one.txt');
    write(one, 'one, newer\n');
    setClipFiles([one]);
    const dlg = page.locator('.dlg');
    const paste = async () => {
      await row(page, notes).click({ button: 'right' });
      await menuItem(page, 'Paste').click();
      await expect(dlg).toContainText('one.txt is already in notes');
    };

    await paste();
    await expect(dlg.locator('.chk')).toHaveCount(0); // one clash: no Apply to all
    await dlg.getByRole('button', { name: 'Skip' }).click();
    await expect(page.locator('#toast')).toHaveText('1 skipped');
    expect(fs.readFileSync(path.join(notes, 'one.txt'), 'utf8')).toBe('one\n');

    await paste();
    await dlg.getByRole('button', { name: 'Keep both' }).click();
    await expect(page.locator('#toast')).toHaveText('Copied 1 item');
    expect(fs.readFileSync(path.join(notes, 'one (2).txt'), 'utf8')).toBe('one, newer\n');
    expect(fs.readFileSync(path.join(notes, 'one.txt'), 'utf8')).toBe('one\n');
    await sideOpen(page, notes);
    await expect(row(page, path.join(notes, 'one (2).txt'))).toBeVisible();
    await sideCards(page);

    await paste();
    await dlg.getByRole('button', { name: 'Replace' }).click();
    await expect(page.locator('#toast')).toHaveText('Copied 1 item');
    expect(fs.readFileSync(path.join(notes, 'one.txt'), 'utf8')).toBe('one, newer\n');

    // Cancel stops the whole paste.
    await paste();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    expect(fs.existsSync(path.join(notes, 'one (3).txt'))).toBe(false);

    // Two clashes: Apply to all answers both at once.
    setClipFiles([one, path.join(outside, 'my notes.txt')]);
    await row(page, notes).click({ button: 'right' });
    await menuItem(page, 'Paste').click();
    await expect(dlg.locator('.chk')).toContainText('Apply to all (2)');
    await dlg.locator('.chk input').check();
    await dlg.getByRole('button', { name: 'Keep both' }).click();
    await expect(page.locator('#toast')).toHaveText('Copied 2 items');
    expect(fs.existsSync(path.join(notes, 'one (3).txt'))).toBe(true);
    expect(fs.existsSync(path.join(notes, 'my notes (2).txt'))).toBe(true);
    // No temporary files left behind.
    expect(fs.readdirSync(notes).filter((n) => n.includes('.helm-'))).toEqual([]);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Apply to all covers clashes of the same kind: a Merge for folders never replaces files', async ({ app, sandbox }) => {
    const { page } = app;
    const dest = path.join(sandbox, 'beta');
    const src = path.join(outside, 'kinds');
    for (const f of ['fa', 'fb']) {
      write(path.join(src, f, 'new.txt'), 'new\n');
      write(path.join(dest, f, 'old.txt'), 'old\n');
    }
    for (const f of ['x.txt', 'y.txt']) {
      write(path.join(src, f), 'pasted\n');
      write(path.join(dest, f), 'old\n');
    }
    // Folders and files interleaved on the clipboard.
    setClipFiles(['fa', 'x.txt', 'fb', 'y.txt'].map((n) => path.join(src, n)));
    await row(page, dest).click({ button: 'right' });
    await menuItem(page, 'Paste').click();
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('fa is already in beta');
    await expect(dlg.locator('.chk')).toContainText('Apply to all folders (2)');
    await dlg.locator('.chk input').check();
    await dlg.getByRole('button', { name: 'Merge' }).click();
    // The file clash still asks: the folders' answer is not used for it.
    await expect(page.locator('.dlg.on')).toContainText('x.txt is already in beta');
    await expect(page.locator('.dlg.on .chk')).toContainText('Apply to all files (2)');
    await page.locator('.dlg.on .chk input').check();
    await page.locator('.dlg.on').getByRole('button', { name: 'Keep both' }).click();
    await expect(page.locator('#toast')).toHaveText('Copied 4 items');
    await expect(page.locator('.dlg')).toHaveCount(0);
    for (const f of ['fa', 'fb']) {
      expect(fs.readFileSync(path.join(dest, f, 'old.txt'), 'utf8')).toBe('old\n');
      expect(fs.readFileSync(path.join(dest, f, 'new.txt'), 'utf8')).toBe('new\n');
    }
    for (const f of ['x', 'y']) {
      expect(fs.readFileSync(path.join(dest, `${f}.txt`), 'utf8')).toBe('old\n');
      expect(fs.readFileSync(path.join(dest, `${f} (2).txt`), 'utf8')).toBe('pasted\n');
    }
    expect(fs.existsSync(path.join(dest, 'fa (2)'))).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a folder pasted into itself is refused', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const pics = path.join(notes, 'pics');
    setClipFiles([notes]);
    await sideOpen(page, notes);
    await row(page, pics).click({ button: 'right' });
    await menuItem(page, 'Paste').click();
    await expect(page.locator('#toast')).toHaveText('Cannot paste notes into itself');
    // Into the same folder too (Ctrl+V on the folder itself).
    await sideCards(page);
    await pick(page, notes);
    await page.keyboard.press('Control+v');
    await expect(page.locator('#toast')).toHaveText('Cannot paste notes into itself');
    expect(fs.existsSync(path.join(pics, 'notes'))).toBe(false);
    expect(fs.existsSync(path.join(notes, 'notes'))).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Ctrl+V in a terminal types the quoted paths of files on the clipboard; text pastes as before', async ({ app, sandbox }) => {
    const { page } = app;
    const tile = page.locator('section.tile').first();
    await expect.poll(() => termText(page, 0), { timeout: 20_000 }).toContain(sandbox);
    const files = [path.join(outside, 'my notes.txt'), path.join(outside, 'one.txt')];
    setClipFiles(files);
    // A sidebar row is selected, but the terminal has the focus: Ctrl+X and Ctrl+C stay the terminal's.
    await pick(page, path.join(sandbox, 'notes'));
    await tile.locator('.term').click();
    await page.keyboard.press('Control+x');
    await page.keyboard.press('Control+c');
    expect(await clipRead(page)).toEqual({ paths: files, cut: false });
    await page.keyboard.press('Control+v');
    // Quoted for PowerShell (single quotes: nothing in a name expands or runs).
    await expect.poll(() => termText(page, 0), { timeout: 10_000 }).toContain(`'${files[0]}' ${files[1]}`);
    await page.keyboard.press('Escape'); // PowerShell clears the line
    // Text: the browser's own paste puts it in (bracketed paste), whatever the shell or layout.
    setClipText('plain-text-e2e');
    await page.keyboard.press('Control+v');
    await expect.poll(() => termText(page, 0), { timeout: 10_000 }).toContain('plain-text-e2e');
    await page.keyboard.press('Escape');
    expect(app.consoleErrors).toEqual([]);
  });

  test('right-click in a terminal pastes the clipboard text', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => termText(page, 0), { timeout: 20_000 }).toContain(sandbox);
    setClipText('right-click-e2e');
    await page.locator('section.tile').first().locator('.term').click({ button: 'right' });
    await expect.poll(() => termText(page, 0), { timeout: 10_000 }).toContain('right-click-e2e');
    await page.keyboard.press('Escape');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Ctrl+V of a picture types its saved PNG path in a Claude window only; text wins over a picture', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    const dir = path.join(sandbox, '.helm-e2e', 'paste');
    const pasted = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^paste-\d+\.png$/.test(f)) : []);
    await expect.poll(() => termText(page, 0), { timeout: 20_000 }).toContain(sandbox);
    // a Claude window (here a plain shell as its command: what is typed shows on its screen)
    await read(page, `openAgent(${JSON.stringify(sandbox)},{cmd:'pwsh -NoLogo -NoProfile'})`);
    await expect.poll(() => read<number>(page, `tiles.filter(t=>t.kind==='agent'&&t.term).length`)).toBe(1);
    const agentIdx = await read<number>(page, `tiles.filter(t=>t.term).findIndex(t=>t.kind==='agent')`);
    const agent = page.locator('section.tile.k-agent, section.tile', { has: page.locator('.ck-bell') }).first();
    await expect.poll(() => termText(page, agentIdx), { timeout: 20_000 }).toContain('PS ');

    // a picture alone: the agent window gets the quoted path of a PNG Helm saved
    setClipImage();
    await agent.locator('.term').click();
    await page.keyboard.press('Control+v');
    await expect.poll(pasted, { timeout: 10_000 }).toHaveLength(1);
    const file = path.join(dir, pasted()[0]);
    await expect.poll(() => termText(page, agentIdx), { timeout: 10_000 }).toContain(file);
    expect(fs.readFileSync(file).subarray(0, 4).toString('hex')).toBe('89504e47');
    // and it shows in the window's strip of pictures, as a thumbnail of the saved file
    await expect(agent.locator('.pic-ps .pic-th')).toHaveCount(1);
    await expect(agent.locator('.pic-ps .pic-th img')).toHaveCount(1);
    expect(await agent.locator('.pic-ps .pic-th').getAttribute('data-tip')).toBe(pasted()[0]);
    await page.keyboard.press('Escape');

    // a plain terminal gets nothing of it
    await read(page, `(()=>{const t=tiles.find(x=>x.kind==='term');bringToFront(t);t.term.focus();})()`);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(1500);
    expect(await termText(page, 0)).not.toContain('paste-');
    expect(pasted()).toHaveLength(1);

    // a picture with text (a spreadsheet, a web page): the text is what pastes
    setClipImageAndHtml('text-wins-e2e');
    await read(page, `(()=>{const t=tiles.find(x=>x.kind==='agent');bringToFront(t);t.term.focus();})()`);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(2000);
    expect(pasted()).toHaveLength(1); // no second picture was saved
    expect((await termText(page, agentIdx)).split(file).length - 1).toBeLessThanOrEqual(1); // and no second path was typed (Escape cleared the first)
    expect(app.consoleErrors).toEqual([]);
  });

  test('a destination without write access fails that item only', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const locked = path.join(notes, 'locked');
    fs.mkdirSync(locked);
    deny(locked);
    denied.push(locked);
    const src = [path.join(outside, 'x.txt'), path.join(outside, 'locked'), path.join(outside, 'y.txt')];
    write(src[0], 'x\n');
    write(path.join(src[1], 'in.txt'), 'in\n');
    write(src[2], 'y\n');
    setClipFiles(src, true);
    await row(page, notes).click({ button: 'right' });
    await menuItem(page, 'Paste').click();
    const dlg = page.locator('.dlg');
    await expect(dlg).toContainText('locked is already in notes');
    await expect(dlg).toContainText('Merge: files with the same name are replaced, others are kept');
    await dlg.getByRole('button', { name: 'Merge' }).click();
    await expect(page.locator('#toast')).toContainText('Moved 2 items. 1 could not be pasted: locked:');
    expect(fs.readFileSync(path.join(notes, 'x.txt'), 'utf8')).toBe('x\n');
    expect(fs.readFileSync(path.join(notes, 'y.txt'), 'utf8')).toBe('y\n');
    // The item that failed keeps its source, and stays on the clipboard.
    expect(fs.readFileSync(path.join(src[1], 'in.txt'), 'utf8')).toBe('in\n');
    expect((await clipRead(page)).paths).toEqual(src);
    allow(locked);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a big folder pastes with progress while Helm stays responsive', async ({ app, sandbox }) => {
    const { page } = app;
    const many = path.join(outside, 'many');
    fs.mkdirSync(many);
    for (let i = 0; i < 2000; i++) fs.writeFileSync(path.join(many, `f${i}.txt`), `file ${i}\n`);
    setClipFiles([many]);
    const beta = path.join(sandbox, 'beta');
    // Every text the toast shows, to see the progress.
    await page.evaluate(() => {
      const w = globalThis as any;
      w.__toasts = [];
      new MutationObserver(() => w.__toasts.push(document.getElementById('toast')!.textContent)).observe(document.getElementById('toast')!, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await row(page, beta).click({ button: 'right' });
    await menuItem(page, 'Paste').click();
    // The page answers while the copy runs on a worker thread.
    const t0 = Date.now();
    await page.evaluate(() => 1);
    expect(Date.now() - t0).toBeLessThan(1000);
    await expect(page.locator('#toast')).toHaveText('Copied 1 item', { timeout: 60_000 });
    const seen = await page.evaluate(() => (globalThis as any).__toasts as string[]);
    expect(seen.some((t) => /^Copying \d+ of 2001: many$/.test(t))).toBe(true);
    expect(fs.readdirSync(path.join(beta, 'many')).length).toBe(2000);
    expect(app.consoleErrors).toEqual([]);
    clearClip();
  });

  test('a folder over the folder that holds it is refused, and nothing is lost', async ({ app, sandbox }) => {
    const { page } = app;
    // p/x/x/x/b.txt: cut p/x/x and paste it into p, where x is already there.
    const p = path.join(sandbox, 'notes', 'p');
    const b = path.join(p, 'x', 'x', 'x', 'b.txt');
    write(b, 'B\n');
    await sideOpen(page, path.join(sandbox, 'notes'));
    await page.evaluate((n) => (globalThis as any).eval('showPasted')(n), path.join(sandbox, 'notes'));
    setClipFiles([path.join(p, 'x', 'x')], true);
    await row(page, p).click({ button: 'right' });
    await menuItem(page, 'Paste').click();
    await expect(page.locator('#toast')).toHaveText('Cannot paste x over a folder that contains it');
    expect(fs.readFileSync(b, 'utf8')).toBe('B\n');
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the right-click menu opens at once; Paste turns on when the clipboard answers', async ({ app, sandbox }) => {
    const { page } = app;
    setClipFiles([path.join(outside, 'one.txt')]);
    // Hold the clipboard answer back, to see the menu before it.
    await page.evaluate(() => {
      const h = (globalThis as any).eval('desktop').helm;
      const real = h.clipRead;
      (globalThis as any).__releaseClip = null;
      h.clipRead = () => new Promise((res) => ((globalThis as any).__releaseClip = () => res(real())));
      (globalThis as any).__restoreClipRead = () => (h.clipRead = real);
    });
    await row(page, path.join(sandbox, 'beta')).click({ button: 'right' });
    await expect(menuItem(page, 'Copy')).toBeVisible();
    await expect(menuItem(page, 'Paste')).toBeDisabled();
    await page.evaluate(() => (globalThis as any).__releaseClip());
    await expect(menuItem(page, 'Paste')).toBeEnabled();
    await expect(menuItem(page, 'Paste')).toContainText('1 item');
    await page.evaluate(() => (globalThis as any).__restoreClipRead());
    await page.keyboard.press('Escape');
    expect(app.consoleErrors).toEqual([]);
  });

  test("Explorer's own Copy pastes into a selected folder, and with nothing selected into the sidebar's folder", async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const src = path.join(outside, 'ex-copy.txt');
    write(src, 'ex\n');
    // The shell's real data object (delay-rendered), owned by a live process as Explorer would own it.
    const ex = await ExplorerVerb.run('copy', [src]);
    try {
      expect(await clipRead(page)).toEqual({ paths: [src], cut: false });
      await sideCards(page);
      await pick(page, notes);
      await page.keyboard.press('Control+v');
      await expect(page.locator('#toast')).toHaveText('Copied 1 item');
      expect(fs.readFileSync(path.join(notes, 'ex-copy.txt'), 'utf8')).toBe('ex\n');

      // A click on empty sidebar space selects nothing; Ctrl+V then pastes into the sidebar's own folder.
      // The cards list's own space below the cards: empty space.
      const tree = (await page.locator('#deck-list').boundingBox())!;
      await page.mouse.click(tree.x + 3, tree.y + tree.height - 4);
      await expect(page.locator('#deck-list .row.sel')).toHaveCount(0);
      await expect(page.locator('#deck-list')).toBeFocused();
      await page.keyboard.press('Control+v');
      await expect.poll(() => fs.existsSync(path.join(sandbox, 'ex-copy.txt'))).toBe(true);
      expect(fs.readFileSync(path.join(sandbox, 'ex-copy.txt'), 'utf8')).toBe('ex\n');
      await expect(row(page, path.join(sandbox, 'ex-copy.txt'))).toBeVisible();

      // Right-click on empty space: Paste there too (the name is taken now, so it asks).
      await page.mouse.click(tree.x + 3, tree.y + tree.height - 4, { button: 'right' });
      await expect(menuItem(page, 'Paste')).toContainText('1 item');
      await menuItem(page, 'Paste').click();
      await page.locator('.dlg.on').getByRole('button', { name: 'Keep both' }).click();
      await expect.poll(() => fs.existsSync(path.join(sandbox, 'ex-copy (2).txt'))).toBe(true);
    } finally {
      await ex.end();
    }
    expect(fs.existsSync(src)).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test("Explorer's own Cut moves into a folder with right-click Paste", async ({ app, sandbox }) => {
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    const src = path.join(outside, 'ex-cut.txt');
    write(src, 'cut by explorer\n');
    const ex = await ExplorerVerb.run('cut', [src]);
    try {
      expect(await clipRead(page)).toEqual({ paths: [src], cut: true });
      await row(page, beta).click({ button: 'right' });
      await expect(menuItem(page, 'Paste')).toContainText('1 item');
      await menuItem(page, 'Paste').click();
      await expect(page.locator('#toast')).toHaveText('Moved 1 item');
    } finally {
      await ex.end();
    }
    expect(fs.readFileSync(path.join(beta, 'ex-cut.txt'), 'utf8')).toBe('cut by explorer\n');
    expect(fs.existsSync(src)).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test("Helm's Copy and Cut paste with Explorer's own Paste: copy keeps the source, cut moves it", async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const dest = fs.mkdtempSync(path.join(outside, 'explorer-dest-'));
    const a = path.join(notes, 'to-explorer.txt');
    const b = path.join(notes, 'cut-to-explorer.txt');
    write(a, 'copy me\n');
    write(b, 'move me\n');
    await sideOpen(page, notes);
    await page.evaluate((n) => (globalThis as any).eval('reloadDir')(n), notes);

    await row(page, a).click({ button: 'right' });
    await menuItem(page, 'Copy').click();
    let ex = await ExplorerVerb.run('paste', [dest]);
    await expect.poll(() => fs.existsSync(path.join(dest, 'to-explorer.txt')), { timeout: 20_000 }).toBe(true);
    await ex.end();
    expect(fs.readFileSync(path.join(dest, 'to-explorer.txt'), 'utf8')).toBe('copy me\n');
    expect(fs.existsSync(a)).toBe(true);

    await pick(page, b);
    await page.keyboard.press('Control+x');
    await expect(page.locator('#toast')).toHaveText('Cut cut-to-explorer.txt');
    ex = await ExplorerVerb.run('paste', [dest]);
    await expect.poll(() => fs.existsSync(path.join(dest, 'cut-to-explorer.txt')), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => fs.existsSync(b), { timeout: 20_000 }).toBe(false);
    await ex.end();
    expect(fs.readFileSync(path.join(dest, 'cut-to-explorer.txt'), 'utf8')).toBe('move me\n');
    // The sidebar shows the move made outside Helm once Helm has the focus again.
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(row(page, b)).toHaveCount(0, { timeout: 10_000 });
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the clipboard keeper puts back an image and HTML, not just text and files', async () => {
    const marker = 'helm-e2e-keep-' + Date.now();
    setClipImageAndHtml(marker);
    const before = getClipImageAndHtml(marker);
    expect(before).toEqual({ image: '3x2 ffff0000', html: true, text: marker });
    // A clipboard test inside a keeper, like this whole file.
    const inner = await ClipKeeper.start();
    setClipFiles([path.join(outside, 'one.txt')]);
    expect(getClipFiles().paths.length).toBe(1);
    await inner.restore();
    expect(getClipImageAndHtml(marker)).toEqual(before);
    expect(getClipFiles().paths).toEqual([]);
  });
});
