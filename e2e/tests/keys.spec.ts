import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test, typeText } from '../fixtures';

/**
 * Browser keys in the app: F5, Ctrl+R, Ctrl+Shift+R and Ctrl+F5 would reload the
 * page, which ends every shell and loses unsaved edits. The page blocks their
 * default (and Rust turns WebView2's browser keys off), but the keys still reach
 * a terminal, where Ctrl+R is PowerShell's reverse search. The browser's own
 * right-click menu does not show either, except in text fields.
 */

const termText = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
    if (!t) return '';
    const b = t.term.buffer.active;
    const out: string[] = [];
    for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? '');
    return out.join('\n');
  }, i);

/** Fires a key on an element the way the browser does, and says whether its default was blocked. */
const keyBlocked = (page: Page, selector: string, init: KeyboardEventInit) =>
  page.evaluate(
    ([selector, init]) => {
      const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      document.querySelector(selector)!.dispatchEvent(e);
      return e.defaultPrevented;
    },
    [selector, init] as const,
  );

test.describe.configure({ mode: 'serial' });

test.describe('browser keys in the app', { tag: ['@app', '@hotkeys', '@terminal'] }, () => {
  test('F5 and Ctrl+R on the board do not reload Helm', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => termText(page, 0), { timeout: 20_000 }).toContain(sandbox);
    await page.evaluate(() => ((window as any).__helmMarker = 'still here'));
    // The board has the focus (an empty spot clicked).
    const board = (await page.locator('#board').boundingBox())!;
    await page.mouse.click(board.x + board.width * 0.8, board.y + board.height * 0.8);
    for (const key of ['F5', 'Control+r', 'Control+Shift+R', 'Control+F5', 'Shift+F5']) await page.keyboard.press(key);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as any).__helmMarker)).toBe('still here');
    // The page's own guard, checked directly: every reload key has its default blocked.
    for (const init of [
      { key: 'F5', code: 'F5' },
      { key: 'r', code: 'KeyR', ctrlKey: true },
      { key: 'R', code: 'KeyR', ctrlKey: true, shiftKey: true },
      { key: 'F5', code: 'F5', ctrlKey: true },
      // Ctrl+R on the Hebrew layout: the key's position counts.
      { key: 'ר', code: 'KeyR', ctrlKey: true },
    ])
      expect(await keyBlocked(page, '#board', init), JSON.stringify(init)).toBe(true);
    // Other keys are left alone.
    expect(await keyBlocked(page, '#board', { key: 'r', code: 'KeyR' })).toBe(false);
    // Rust turned WebView2's browser keys off as well.
    const log = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('');
    await expect.poll(log).toContain('browser keys turned off');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Ctrl+R in a terminal still reaches the shell (reverse search)', async ({ app }) => {
    const { page } = app;
    const tile = page.locator('section.tile').first();
    await tile.locator('.term').click();
    // the test before this one pressed Ctrl+R: with a Hebrew layout it left a letter at the prompt, so clear the line
    await page.keyboard.press('Escape');
    await typeText(page, 'echo keys-e2e');
    await page.keyboard.press('Enter');
    await expect.poll(() => termText(page, 0), { timeout: 15_000 }).toMatch(/^keys-e2e\s*$/m);
    await page.keyboard.press('Control+r');
    // PSReadLine's reverse search prompt. When the console's layout is Hebrew during the run, ConPTY turns the
    // injected Ctrl+R into the letter on that key; real key presses work (checked by hand, see hebrew-keys.spec.ts,
    // which checks the bytes Helm sends), so the test says so instead of failing.
    const RESH = String.fromCharCode(0x5e8);
    await expect.poll(async () => { const t = await termText(page, 0); return /bck-i-search/.test(t) || t.includes(RESH); }, { timeout: 10_000 }).toBe(true);
    test.skip(!/bck-i-search/.test(await termText(page, 0)), 'console layout is Hebrew in this run: injected Ctrl+R arrives as the letter on that key');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => (window as any).__helmMarker)).toBe('still here');
    expect(app.consoleErrors).toEqual([]);
  });

  test("the browser's right-click menu is off, except in text fields", async ({ app }) => {
    const { page } = app;
    const menuBlocked = (selector: string) =>
      page.evaluate((selector) => {
        const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
        document.querySelector(selector)!.dispatchEvent(e);
        return e.defaultPrevented;
      }, selector);
    expect(await menuBlocked('#topbar')).toBe(true);
    expect(await menuBlocked('#claude-drop')).toBe(true);
    // The sidebar's folder box is a text field: its Cut, Copy and Paste menu stays.
    expect(await menuBlocked('#root-in')).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});
