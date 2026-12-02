import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/* The mic button in a Claude window: a click types the Space that starts Claude Code's voice dictation, the button follows
   what the screen says, and takes the space back when nothing starts. */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('the mic button', { tag: ['@app', '@cockpit'] }, () => {
  test('a click records, a second click sends, and a start that fails takes the space back', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    // a stand-in window: its session only notes what is typed
    await js(page, `window.__mic=(()=>{const t=tiles.find(t=>t.term),typed=[];t.kind='agent';t.sess={...t.sess,write:s=>typed.push(s)};micAdd(t);return {t,typed};})()`);
    const mic = page.locator('.tile .mic');
    // the terminal's text ends before the button's column
    await expect
      .poll(() => js<boolean>(page, `__mic.t.el.querySelector('.xterm-screen').getBoundingClientRect().right<=__mic.t.el.querySelector('.mic').getBoundingClientRect().left`))
      .toBe(true);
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
