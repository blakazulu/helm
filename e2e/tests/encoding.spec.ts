import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideOpen, sideRow } from '../fixtures/deck';

/**
 * A text file that is not UTF-8 (Windows-1252 and other legacy encodings) opens
 * read-only: its odd bytes show as U+FFFD, and saving that text back would
 * replace them for good. The file view says "Not UTF-8: open it in its app to
 * edit", Save is gone, typing, Ctrl+S and pasting do nothing, and the bytes on
 * disk never change. UTF-8 files edit as before.
 */

const row = (page: Page, p: string) => page.locator(sideRow(p));
// Windows-1252: "café naïve", a dash (byte 0x96), "50" and a degree sign (0xB0), CRLF.
const CP1252 = Buffer.from([...Buffer.from('caf'), 0xe9, ...Buffer.from(' na'), 0xef, ...Buffer.from('ve '), 0x96, ...Buffer.from(' 50'), 0xb0, 0x0d, 0x0a]);

test.describe.configure({ mode: 'serial' });

test.describe('files that are not UTF-8', { tag: ['@app', '@files'] }, () => {
  test('the app says whether a file is UTF-8', async ({ app, sandbox }) => {
    const { page } = app;
    const legacy = path.join(sandbox, 'notes', 'legacy.txt');
    fs.writeFileSync(legacy, CP1252);
    // The page boots after load: wait for the app's desktop shim. Polled from here: a waitForFunction
    // predicate that is not true at once keeps polling inside the page, where the CSP forbids eval.
    await expect.poll(() => page.evaluate(() => !!(globalThis as any).eval('desktop')?.helm), { timeout: 30_000 }).toBe(true);
    const read = (p: string) => page.evaluate((p) => (globalThis as any).eval('desktop').helm.readText(p), p);
    expect(await read(legacy)).toEqual({ text: 'caf� na�ve � 50�\r\n', lossy: true });
    expect(await read(path.join(sandbox, 'notes', 'todo.md'))).toEqual({ text: '- write tests\n', lossy: false });
    expect(app.consoleErrors).toEqual([]);
  });

  test('a Windows-1252 file opens read-only, and nothing can change its bytes', async ({ app, sandbox }) => {
    const { page } = app;
    const notes = path.join(sandbox, 'notes');
    const legacy = path.join(notes, 'legacy.txt');
    await sideOpen(page, notes);
    await row(page, legacy).click();
    const peek = page.locator('.peek');
    await expect(peek).toBeVisible();
    await expect(peek.locator('.fv-stat')).toHaveText('Not UTF-8: open it in its app to edit');
    await expect(peek.locator('.fv-stat')).toHaveClass(/\bro\b/);
    await expect(peek.locator('.fv-save')).toBeHidden();
    const ta = peek.locator('textarea');
    await expect(ta).toHaveAttribute('readonly', '');
    await expect(ta).toHaveAttribute('aria-label', 'Read-only: legacy.txt');
    // Typing, Tab, Ctrl+S and a paste from another window all do nothing.
    await ta.click();
    await page.keyboard.type('typed');
    await ta.press('Tab');
    await ta.press('Control+s');
    expect(await page.evaluate(() => (globalThis as any).eval('peek').v.insertText('pasted'))).toBe(false);
    expect(await page.evaluate(() => (globalThis as any).eval('peek').v.save())).toBe(false);
    expect(await page.evaluate(() => (globalThis as any).eval('peek').v.dirty)).toBe(false);
    await page.waitForTimeout(500);
    expect(fs.readFileSync(legacy).equals(CP1252)).toBe(true);
    // Pinned to the board it stays read-only, and closing asks nothing.
    await peek.locator('.fv-pin').click();
    const tile = page.locator('section.tile', { has: page.locator('textarea[aria-label="Read-only: legacy.txt"]') });
    await expect(tile).toBeVisible();
    await expect(tile.locator('.fv-stat')).toHaveText('Not UTF-8: open it in its app to edit');
    await tile.locator('.l-close').click();
    await expect(tile).toHaveCount(0);
    expect(fs.readFileSync(legacy).equals(CP1252)).toBe(true);
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a UTF-8 file still edits and saves', async ({ app, sandbox }) => {
    const { page } = app;
    const todo = path.join(sandbox, 'notes', 'todo.md');
    await sideOpen(page, path.join(sandbox, 'notes'));
    await row(page, todo).click();
    const peek = page.locator('.peek');
    await peek.locator('.seg button', { hasText: 'Edit' }).click();
    const ta = peek.locator('textarea');
    await expect(ta).not.toHaveAttribute('readonly', '');
    await ta.fill('- write tests\n- café ✓\n');
    await ta.press('Control+s');
    await expect(page.locator('#toast')).toHaveText('Saved todo.md');
    expect(fs.readFileSync(todo, 'utf8')).toBe('- write tests\n- café ✓\n');
    expect(fs.readdirSync(path.dirname(todo)).filter((n) => n.includes('.helm-'))).toEqual([]);
    await page.keyboard.press('Escape');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('files that are not UTF-8 (demo)', { tag: ['@demo', '@files'] }, () => {
  test('a file the file system reports as not UTF-8 shows read-only', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    // The demo has no such file: make its file system report one, then open it.
    await page.evaluate(() => {
      const g = globalThis as any;
      const FS = g.eval('FS');
      const load = FS.load.bind(FS);
      const file = g.eval('dfull')(Object.keys(g.eval('FILES')).find((k: string) => k.endsWith('README.md')));
      FS.load = async (p: string) => {
        const r = await load(p);
        return p === file ? { ...r, lossy: true } : r;
      };
      g.eval('openPeek')(file);
    });
    const peek = page.locator('.peek');
    await expect(peek).toBeVisible();
    await peek.locator('.seg button', { hasText: 'Edit' }).click();
    await expect(peek.locator('.fv-stat')).toHaveText('Not UTF-8: open it in its app to edit');
    await expect(peek.locator('textarea')).toHaveAttribute('readonly', '');
    await expect(peek.locator('.fv-save')).toBeHidden();
    expect(consoleErrors).toEqual([]);
  });
});
