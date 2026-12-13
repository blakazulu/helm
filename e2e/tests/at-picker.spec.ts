import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * The @ picker: typing @ at the start of a word in a Claude window opens Spotlight's bar (names only, with a
 * preview) and adds the chosen file to the prompt as @path. The demo has the same Claude windows and the same bar,
 * so one set of checks covers the page; the picker's text goes to the window's session (`t.mnWrite`), which the
 * test records instead of reading the screen.
 */

const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const bar = (page: Page) => page.locator('.spot');
const isOpen = (page: Page) => page.evaluate(() => !!document.querySelector('.spot.on'));

/** A fresh Claude window with the keyboard in it, and every prompt text it is sent recorded in `__sent`. */
async function claudeWindow(page: Page) {
  await read(page, "(()=>{openAgent(rootPath);return 1})()");
  await expect.poll(() => read<number>(page, "tiles.filter(t=>t.kind==='agent'&&t.mnWrite).length")).toBeGreaterThan(0);
  await read(
    page,
    "(()=>{const t=tiles.filter(x=>x.kind==='agent').pop();window.__sent=[];const o=t.mnWrite;t.mnWrite=s=>{__sent.push(s);o(s)};t.term.focus();return 1})()",
  );
}
const sent = (page: Page) => read<string[]>(page, '__sent');

test.describe('@ picker (demo)', { tag: ['@demo', '@search'] }, () => {
  test('@ at the start of a Claude prompt opens the picker; Enter adds the file, Ctrl+Enter adds and stays, Esc and Space type it', async ({ preview }) => {
    const { page } = preview;
    await claudeWindow(page);
    await page.keyboard.press('@');
    await expect(bar(page)).toHaveClass(/\bmention\b/);
    await expect(bar(page)).toHaveClass(/\bon\b/);
    await expect(page.locator('.spot .sp-in')).toBeFocused();
    await expect(page.locator('.spot .sp-seg')).toBeHidden();

    await typeText(page, 'main');
    await expect(page.locator('.spot .sp-nr').first()).toContainText('main');
    await expect(page.locator('.spot .sp-mpv h4')).toBeVisible();

    // Ctrl+Enter adds and leaves the bar open and empty
    await page.keyboard.press('Control+Enter');
    await expect.poll(() => sent(page)).toHaveLength(1);
    expect((await sent(page))[0]).toMatch(/^@\S*main\.\S+ $/);
    await expect(page.locator('.spot .sp-in')).toHaveValue('');
    expect(await isOpen(page)).toBe(true);

    // Enter adds and closes; the keys go back to the terminal
    await typeText(page, 'main');
    await page.keyboard.press('Enter');
    await expect.poll(() => isOpen(page)).toBe(false);
    expect(await sent(page)).toHaveLength(2);
    await expect(page.locator('.xterm-helper-textarea:focus')).toHaveCount(1);

    // Esc types the @ as written; Space adds what was typed after it; Backspace in an empty box cancels
    for (const [typed, key, text] of [['', 'Escape', '@'], ['bob', 'Space', '@bob '], ['', 'Backspace', null]] as const) {
      await page.keyboard.press('Enter'); // a fresh line: @ opens again
      await page.keyboard.press('@');
      await expect(bar(page)).toHaveClass(/\bon\b/);
      if (typed) await typeText(page, typed);
      const before = (await sent(page)).length;
      await page.keyboard.press(key);
      await expect.poll(() => isOpen(page)).toBe(false);
      expect((await sent(page)).slice(before)).toEqual(text ? [text] : []);
    }
  });

  test('an @ in the middle of a word (an e-mail) types as usual and opens nothing', async ({ preview }) => {
    const { page } = preview;
    await claudeWindow(page);
    await typeText(page, 'mail');
    await page.keyboard.press('@');
    await page.waitForTimeout(200);
    expect(await isOpen(page)).toBe(false);
  });

  test('the normal search bar after the picker is the normal bar again', async ({ preview }) => {
    const { page } = preview;
    await claudeWindow(page);
    await page.keyboard.press('@');
    await expect(bar(page)).toHaveClass(/\bmention\b/);
    await page.keyboard.press('Escape');
    await expect.poll(() => isOpen(page)).toBe(false);
    await page.locator('#deck-list').focus();
    await page.keyboard.press('Shift');
    await page.keyboard.press('Shift');
    await expect(bar(page)).toHaveClass(/\bon\b/);
    await expect(bar(page)).not.toHaveClass(/\bmention\b/);
    await expect(page.locator('.spot .sp-seg')).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
