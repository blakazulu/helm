import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/* The mic button (the Talk zone at the left of a Claude window's status row): a click types the Space that starts Claude Code's voice dictation, the button follows
   what the screen says, and takes the space back when nothing starts. */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('the mic button', { tag: ['@app', '@cockpit'] }, () => {
  test('a click records, a second click sends, and a start that fails takes the space back', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    // a stand-in window: its session only notes what is typed
    await js(page, `window.__mic=(()=>{const t=tiles.find(t=>t.term),typed=[];t.kind='agent';t.sess={...t.sess,write:s=>typed.push(s)};t.sl=slDemo(t.aid);slPaint(t);micAdd(t);return {t,typed};})()`);
    const mic = page.locator('.tile .mic');
    // the button is the first thing in the Claude status row, and the row is taller to hold it
    await expect(page.locator('.tile .ck-row.has-mic > div > .mic:first-child')).toHaveCount(1);
    await expect(mic).toContainText('Talk');
    const screen = (s: string) => {
      const ESC = String.fromCharCode(27);
      return js(page, `new Promise(r=>__mic.t.term.write(${JSON.stringify(`${ESC}[2J${ESC}[H${s}`)},r))`);
    };
    await mic.click();
    await expect(mic).toHaveAttribute('data-st', 'wait');
    await screen(`REC ${String.fromCharCode(183)} tap to send`);
    await expect(mic).toHaveAttribute('data-st', 'rec');
    await mic.click();
    await screen('> hello');
    await expect(mic).toHaveAttribute('data-st', 'idle', { timeout: 5000 });
    expect(await js<string[]>(page, '__mic.typed')).toEqual([' ', ' ']);
    await mic.click();
    await expect(mic).toHaveAttribute('data-st', 'idle', { timeout: 8000 });
    expect(await js<number[]>(page, '__mic.typed.slice(2).map(s=>s.charCodeAt(0))')).toEqual([32, 127]);
  });
});
