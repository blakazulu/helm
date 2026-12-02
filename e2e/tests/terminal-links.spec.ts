import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/*
 * Paths in terminal output: only existing paths are links; a click on one gives a menu (Open, Pin, Show in sidebar,
 * Show in Explorer, Copy path, new terminal), never a drag, a double-click or a right-click; Ctrl+click opens it; a
 * program asks before it opens; Show in sidebar reveals it.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('paths in terminal output', { tag: ['@demo', '@terminal', '@sidebar'] }, () => {
  test('detection finds paths, drops flags and urls, strips :line suffixes', async ({ preview }) => {
    const { page } = preview;
    const BS = String.fromCharCode(92);
    const text = `Installer: C:${BS}Code${BS}x${BS}Helm_0.7.0_x64-setup.exe (3.86 MiB) see src/app.ts:42:7 and "~/Code/a b/c.txt" -rf --out=a/b https://x.io/a/b ok.`;
    const got = await page.evaluate((a) => (globalThis as any).pathsIn(a.text, a.cwd) as [number, number, string][], { text, cwd: '~/Code/proj' });
    const sep = await js<string>(page, 'FS.sep');
    const paths = got.map((g) => g[2]);
    expect(paths).toContain(`C:${BS}Code${BS}x${BS}Helm_0.7.0_x64-setup.exe`.split(BS).join(sep));
    expect(paths).toContain('~/Code/proj/src/app.ts'.split('/').join(sep));
    expect(paths).toContain('~/Code/a b/c.txt'.split('/').join(sep));
    expect(paths.some((p) => p.includes('io/a/b') || p.includes('--out'))).toBe(false);
  });

  test('a click on an existing path in a terminal: the menu; Show in sidebar selects it; a program asks first', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerdown')));
    const top = await js<string>(page, `dfull('nebula-app')`);
    const file = top + (await js<string>(page, 'FS.sep')) + 'src' + (await js<string>(page, 'FS.sep')) + 'index.ts';
    const idx = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(top)},x:60,y:70,w:760,h:420,link:front,type:null});return tiles.indexOf(t);})()`);
    // print a line with the path and one that does not exist, then find where they are on screen
    const NL = String.fromCharCode(13, 10);
    await js(page, `tiles[${idx}].term.write(${JSON.stringify(`${NL}built ${file} done${NL}missing ${top}/nope/none.ts${NL}`)})`);
    await expect.poll(() => js<boolean>(page, `(tiles[${idx}].term.buffer.active.getLine(tiles[${idx}].term.buffer.active.baseY+tiles[${idx}].term.buffer.active.cursorY-2)?.translateToString(true)||'').includes('built')`)).toBe(true);
    const spot = await js<{ x: number; y: number; bad: { x: number; y: number } }>(
      page,
      `(()=>{const t=tiles[${idx}],term=t.term,b=term.buffer.active,sc=term.element.querySelector('.xterm-screen').getBoundingClientRect(),cw=sc.width/term.cols,ch=sc.height/term.rows;
        const row=b.baseY+b.cursorY-2-b.viewportY,col=('built ').length+3;
        return {x:sc.left+(col+.5)*cw,y:sc.top+(row+.5)*ch,bad:{x:sc.left+(('missing ').length+3.5)*cw,y:sc.top+(row+1.5)*ch}};})()`,
    );
    // a path that does not exist is no link: no menu
    await page.mouse.move(spot.bad.x, spot.bad.y);
    await page.waitForTimeout(300);
    const item = page.locator('.menu .mi', { hasText: 'Show in Explorer' });
    /** Longer than the beat a click waits for a double-click. */
    const noMenu = async () => {
      await page.waitForTimeout(600);
      await expect(item).toHaveCount(0);
    };
    await page.mouse.click(spot.bad.x, spot.bad.y);
    await noMenu();
    // an existing one is
    await page.mouse.move(spot.x - 4, spot.y);
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => js(page, `tiles[${idx}].hoverLink&&tiles[${idx}].hoverLink.path`), { timeout: 5000 }).toBe(file);
    const term = `tiles[${idx}].term`;
    // right-click gives no path menu any more
    await page.mouse.click(spot.x, spot.y, { button: 'right' });
    await noMenu();
    await page.keyboard.press('Escape');
    // a drag selects text, and a double-click selects the word
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x + 60, spot.y, { steps: 4 });
    await page.mouse.up();
    await noMenu();
    expect(await js<boolean>(page, `${term}.hasSelection()`)).toBe(true);
    await page.mouse.dblclick(spot.x, spot.y);
    await noMenu();
    expect(await js<boolean>(page, `${term}.hasSelection()`)).toBe(true);
    await js(page, `${term}.clearSelection()`);
    // Shift+click (extends a selection) is the terminal's own
    await page.keyboard.down('Shift');
    await page.mouse.click(spot.x, spot.y);
    await page.keyboard.up('Shift');
    await noMenu();
    await js(page, `${term}.clearSelection()`);
    // Ctrl+click opens it at once, with no menu
    await page.keyboard.down('Control');
    await page.mouse.click(spot.x, spot.y);
    await page.keyboard.up('Control');
    await expect(page.locator('.peek')).toBeVisible();
    await noMenu();
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek')).toHaveCount(0);
    // a program that takes the mouse (a full-screen one) changes nothing: the click still gives the menu
    const hover = async () => {
      await page.mouse.move(spot.x - 4, spot.y);
      await page.mouse.move(spot.x, spot.y);
      await expect.poll(() => js(page, `tiles[${idx}].hoverLink&&tiles[${idx}].hoverLink.path`), { timeout: 5000 }).toBe(file);
    };
    const mouseMode = (on: boolean) => js(page, `new Promise(r=>${term}.write(String.fromCharCode(27)+'[?1000${on ? 'h' : 'l'}',r))`);
    await mouseMode(true);
    await hover();
    await page.mouse.click(spot.x, spot.y);
    await expect(item).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(item).toHaveCount(0);
    await mouseMode(false);
    // a plain click: the whole menu
    await hover();
    await page.mouse.click(spot.x, spot.y);
    for (const label of ['Open', 'Pin to board', 'Show in sidebar', 'Show in Explorer', 'Copy path', 'Open its folder in a new terminal']) {
      await expect(page.locator('.menu .mi', { hasText: label }).first()).toBeVisible();
    }
    // every item is one line, at the default text size and at a large one
    const lines = () =>
      page.locator('.menu .mi .nm').evaluateAll((els) =>
        els.map((e) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size;
        }),
      );
    expect(Math.max(...(await lines()))).toBe(1);
    const k = await js<string>(page, `document.documentElement.style.getPropertyValue('--k')`);
    await js(page, `document.documentElement.style.setProperty('--k','1.7')`);
    expect(Math.max(...(await lines()))).toBe(1);
    await js(page, `document.documentElement.style.setProperty('--k',${JSON.stringify(k)})`);
    await page.locator('.menu .mi', { hasText: 'Show in sidebar' }).click();
    await expect.poll(() => js<string[]>(page, `[...document.querySelectorAll('#tree .row.sel')].map(r=>r.dataset.path)`), { timeout: 8000 }).toEqual([file]);

    // a program: Open asks first, Cancel leaves everything alone
    await js(page, `void linkOpen(${JSON.stringify(top + '/setup.exe')})`);
    await expect(page.getByText('Opening it runs it with Windows')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Opening it runs it with Windows')).toHaveCount(0);
  });
});

test.describe('wrapped paths in terminal output', { tag: ['@demo', '@terminal'] }, () => {
  test('a path wrapped by the program or by the terminal is one link on both rows', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const top = await js<string>(page, `dfull('nebula-app')`);
    const sep = await js<string>(page, 'FS.sep');
    const file = `${top}${sep}src${sep}index.ts`;
    const idx = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(top)},x:60,y:70,w:520,h:420,link:front,type:null});return tiles.indexOf(t);})()`);
    const cols = await js<number>(page, `tiles[${idx}].term.cols`);
    /** Writes the lines on a clear screen and returns the paths linked on screen row y (1-based). */
    const links = async (lines: string[], y: number) => {
      const ESC = String.fromCharCode(27);
      const NL = String.fromCharCode(13, 10);
      const out = `${ESC}[2J${ESC}[3J${ESC}[H${lines.join(NL)}${NL}`;
      return js<string[]>(
        page,
        `new Promise(done=>{const t=tiles[${idx}],term=t.term;term.write(${JSON.stringify(out)},()=>{
          let p;const real=term.registerLinkProvider;term.registerLinkProvider=x=>{p=x;};termLinks({cwd:t.cwd},term,document.createElement('div'));term.registerLinkProvider=real;
          p.provideLinks(${y},ls=>done((ls||[]).map(l=>l.text)));});})`,
      );
    };
    const cut = file.length - 6;
    // wrapped by the program, which indents the rest (as Claude Code does)
    const hard = ['  ' + 'x'.repeat(cols - 5 - cut) + ' : ' + file.slice(0, cut), '  ' + file.slice(cut)];
    expect(await links(hard, 1)).toEqual([file]);
    expect(await links(hard, 2)).toEqual([file]);
    // wrapped by the terminal itself
    const soft = ['y'.repeat(cols - 10) + ' ' + file];
    expect(await links(soft, 1)).toEqual([file]);
    expect(await links(soft, 2)).toEqual([file]);
    // a full row of prose, then a path on its own row
    expect(await links(['z'.repeat(cols - 1), '  ' + file], 2)).toEqual([file]);
  });
});

test.describe('paths in terminal output (app)', { tag: ['@app', '@terminal'] }, () => {
  test('a click on a real Windows path gives the menu, a right-click does not (it pastes); Open peeks at the file', async ({ app, sandbox }) => {
    const { page } = app;
    const file = path.join(sandbox, 'notes', 'todo.md');
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    const t = `tiles.find(t=>t.term)`;
    // printed by the shell itself, so it is ready and nothing redraws the line afterwards
    await expect.poll(() => js<string>(page, `ckLines(${t},20).join(' ')`), { timeout: 20_000 }).toContain('>');
    await page.locator('section.tile .term').first().click();
    await typeText(page, `echo "see ${file}"`);
    await page.keyboard.press('Enter');
    const row = `(()=>{const b=${t}.term.buffer.active;for(let i=b.length-1;i>=0;i--)if(b.getLine(i).translateToString(true).startsWith('see '))return i;return -1;})()`;
    await expect.poll(() => js<number>(page, row), { timeout: 15_000 }).toBeGreaterThan(-1);
    const spot = await js<{ x: number; y: number }>(
      page,
      `(()=>{const term=${t}.term,sc=term.element.querySelector('.xterm-screen').getBoundingClientRect();
        return {x:sc.left+7.5*sc.width/term.cols,y:sc.top+(${row}-term.buffer.active.viewportY+.5)*sc.height/term.rows};})()`,
    );
    await page.mouse.move(spot.x - 4, spot.y);
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => js(page, `${t}.hoverLink?.path`), { timeout: 5000 }).toBe(file);
    const item = page.locator('.menu .mi', { hasText: 'Show in Explorer' });
    // a right-click pastes the clipboard: an empty one here, so the user's clipboard never reaches the test's shell
    await js(page, "desktop.helm.clipText=()=>Promise.resolve(null);desktop.helm.clipRead=()=>Promise.resolve({paths:[],cut:false});desktop.helm.clipImage=()=>Promise.resolve(null)");
    await page.mouse.click(spot.x, spot.y, { button: 'right' });
    await page.waitForTimeout(600);
    await expect(item).toHaveCount(0);
    await page.mouse.click(spot.x, spot.y);
    await expect(item).toBeVisible();
    await page.locator('.menu .mi', { hasText: 'Open' }).first().click();
    await expect(page.locator('.peek')).toContainText('todo.md');
    expect(app.consoleErrors).toEqual([]);
  });
});
