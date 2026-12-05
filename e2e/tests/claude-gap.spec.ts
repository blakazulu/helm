import { expect, test } from '../fixtures';

/**
 * Claude Code leaves blank rows under its input box after a `/` or `@` list closes in a long conversation; Helm asks it
 * to redraw (Ctrl+L). `claudeGap` decides from the screen alone; these are its cases, on screens as Claude draws them.
 */

const RULE = '─'.repeat(60);
const box = ['  some earlier output', '', RULE, '❯ hello', RULE, '  ⏵⏵ bypass permissions on (shift+tab to cycle)    /rc'];
const blank = (n: number) => Array<string>(n).fill('');

test.describe('blank space under Claude (demo)', { tag: ['@demo', '@terminal', '@cockpit'] }, () => {
  test('only blank rows under Claude\'s own input box count', async ({ preview }) => {
    const gap = (rows: string[]) => preview.page.evaluate((r) => (globalThis as any).eval('claudeGap')(r) as boolean, rows);
    expect(await gap([...box, ...blank(12)])).toBe(true);
    // the box sits at the bottom, as it should
    expect(await gap([...box, ...blank(1)])).toBe(false);
    // an open list fills the space
    expect(await gap([...box.slice(0, 5), '  /add-dir     Add a working directory', ...blank(2)])).toBe(false);
    // Claude has left: a shell's prompt under what it drew
    expect(await gap([...box, 'PS C:\\Code> ', ...blank(12)])).toBe(false);
    // no input box at all
    expect(await gap(['PS C:\\Code> dir', ...blank(12)])).toBe(false);
  });
});
