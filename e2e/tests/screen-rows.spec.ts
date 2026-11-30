import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * How Helm reads a terminal's rows (ckLines), on a real xterm. A live Claude Code (2.1.332) fills its rows to the last
 * column, so xterm marks the row after each as wrapped. Joined, the rules, the prompt and the line under them were one
 * long line: the screen reader found no input box, and the window kept its last state. The samples in tui-samples.ts
 * are separate lines, so only a real terminal shows it.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

/** What Helm reads after `text` is written to a new terminal. */
const readRows = (page: Page, cols: number, text: string) =>
  page.evaluate(
    async ({ cols, text }) => {
      const ev = (globalThis as any).eval;
      const term = new (ev('Terminal'))({ cols, rows: 20 });
      await new Promise<void>((done) => term.write(text, done));
      const lines: string[] = ev('ckLines')({ term });
      const b = term.buffer.active;
      let wrapped = 0;
      for (let i = 0; i < b.length; i++) if (b.getLine(i).isWrapped) wrapped++;
      const p = ev('AGP').screen(lines);
      term.dispose();
      return { lines, wrapped, box: p.box as boolean, st: p.st as string, below: p.below as number };
    },
    { cols, text },
  );

test.describe('terminal rows as Helm reads them', { tag: ['@demo', '@cockpit', '@terminal'] }, () => {
  const ESC = String.fromCharCode(27);
  const pad = (s: string) => s.padEnd(60);
  const rule = '─'.repeat(60);
  const screen =
    pad('● Done.') + pad('') + rule + pad('❯ Try "fix the test"') + rule + pad('  status line') + '  auto mode on';

  for (const full of [true, false]) {
    test(`Claude Code's full-width rows stay rows (${full ? 'full screen' : 'normal'} buffer)`, async ({ preview }) => {
      const { page } = preview;
      await expect.poll(() => js(page, 'tiles.length')).toBe(3);
      const r = await readRows(page, 60, (full ? `${ESC}[?1049h${ESC}[H` : '') + screen);
      // the terminal does mark them as wrapped: that is the trap
      expect(r.wrapped).toBeGreaterThan(3);
      expect(r.lines.length).toBe(7);
      expect(r).toMatchObject({ box: true, st: 'idle', below: 2 });
    });
  }

  test('text the terminal itself wrapped is still one line', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, 'tiles.length')).toBe(3);
    const r = await readRows(page, 20, 'see http://localhost:5173/a/long/page');
    expect(r.wrapped).toBe(1);
    expect(r.lines).toEqual(['see http://localhost:5173/a/long/page']);
  });
});
