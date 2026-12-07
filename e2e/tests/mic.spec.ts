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

  /* The user, 2026-12-07: "sometimes when I click the talk button it doesn't do anything ... then it suddenly worked". */
  test('one click on Talk in a window behind another starts dictation, a release at its edge counts, and a refused click says why', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    await js(page, `window.__mic=(()=>{const t=tiles.find(t=>t.term),typed=[];t.kind='agent';t.sess={...t.sess,write:s=>typed.push(s)};t.sl=slDemo(t.aid);slPaint(t);micAdd(t);return {t,typed};})()`);
    // another window in front, overlapping nothing of the button
    await js(page, `(()=>{const a=__mic.t,W=board.clientWidth;a.x=0;a.y=0;a.el.style.width=(W-360)+'px';place(a);
      const n=newTerm();n.el.style.width='320px';n.x=W-330;n.y=0;place(n);bringToFront(n);return true})()`);
    await expect.poll(() => js<boolean>(page, 'front!==__mic.t')).toBe(true);
    const mic = page.locator('.tile .mic');
    const ESC = String.fromCharCode(27);
    const screen = (s: string) => js(page, `new Promise(r=>__mic.t.term.write(${JSON.stringify(`${ESC}[2J${ESC}[H${s}`)},r))`);
    await mic.click();
    await expect(mic).toHaveAttribute('data-st', 'wait');
    expect(await js<string[]>(page, '__mic.typed')).toEqual([' ']);
    expect(await js<boolean>(page, 'front===__mic.t')).toBe(true);
    // a click while it starts is refused with a toast (never nothing)
    await mic.click();
    await expect(page.locator('#toast')).toHaveText('The microphone is still starting');
    expect(await js<string[]>(page, '__mic.typed')).toEqual([' ']);
    await screen(`REC ${String.fromCharCode(183)} tap to send`);
    await expect(mic).toHaveAttribute('data-st', 'rec');
    // pressed in the middle, released just past the (pressed, smaller) button's edge: it still sends
    const r = (await mic.boundingBox())!;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width + 3, r.y + r.height / 2);
    await page.mouse.up();
    await expect(mic).toHaveAttribute('data-st', 'busy');
    expect(await js<string[]>(page, '__mic.typed')).toEqual([' ', ' ']);
    await mic.click();
    await expect(page.locator('#toast')).toHaveText('Claude is still writing down what you said');
    // Claude's own spinner word is not dictation writing: the button is free again
    await screen(`${String.fromCharCode(0x273b)} Processing${String.fromCharCode(0x2026)} (3s ${String.fromCharCode(183)} esc to interrupt)`);
    await expect(mic).toHaveAttribute('data-st', 'idle', { timeout: 5000 });
    expect(await js<string>(page, 'micScreen(__mic.t)')).toBe('');
    await screen(`Transcribing${String.fromCharCode(0x2026)}`);
    expect(await js<string>(page, 'micScreen(__mic.t)')).toBe('busy');
  });
});
